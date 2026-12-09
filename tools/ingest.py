#!/usr/bin/env python3
"""Prepare photographs for the archive.

Reads originals from photos/originals/ (kept out of git), plus optional details
from photos/details.csv, and writes web-sized copies and a manifest to
public/photos/.

    python3 tools/ingest.py            # process new or changed photos
    python3 tools/ingest.py --rebuild  # regenerate every image

What it keeps from each photo's metadata: date taken, camera, lens, focal
length, aperture, shutter speed and ISO. What it never publishes: GPS
location, serial numbers, or any other embedded metadata. Output images carry
no EXIF at all.

details.csv columns (all optional except file):
    file, title, alt, caption, place, country, series, tags, medium, date,
    camera, lens, featured
`tags` is separated by semicolons. `medium` is Film or Digital. `date` is
YYYY-MM-DD (or with a time) and overrides the camera date, which is useful for
film scans. `featured` = yes marks a selected photo (shown first); `cover` = yes picks the
one photo the site opens on.
"""

from __future__ import annotations

import argparse
import colorsys
import csv
import hashlib
import json
import sys
from datetime import datetime, timezone
from fractions import Fraction
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "photos" / "originals"
DETAILS = ROOT / "photos" / "details.csv"
OUT = ROOT / "public" / "photos"
IMG = OUT / "img"
SIZES = {"s": 480, "m": 1400, "l": 2048}
EXTS = {".jpg", ".jpeg", ".png", ".tif", ".tiff", ".webp"}
SCANNERS = ("noritsu", "fuji frontier", "frontier", "epson", "plustek", "nikon scan", "pakon", "imacon", "hasselblad flextight")

try:  # HEIC support if pillow-heif happens to be installed.
    from pillow_heif import register_heif_opener  # type: ignore

    register_heif_opener()
    EXTS |= {".heic", ".heif"}
except Exception:
    pass


def ratio(v):
    try:
        if isinstance(v, tuple):
            return v[0] / v[1] if v[1] else None
        return float(v)
    except Exception:
        return None


def read_exif(img: Image.Image) -> dict:
    ex = img.getexif()
    sub = ex.get_ifd(0x8769) if ex else {}
    def s(v):
        if v is None:
            return None
        v = str(v).replace("\x00", "").strip()
        return v or None
    make, model = s(ex.get(271)), s(ex.get(272))
    camera = None
    if model:
        camera = model if (make and model.lower().startswith(make.split()[0].lower())) else " ".join(x for x in (make, model) if x)
        camera = camera.replace("CORPORATION", "").replace("Corporation", "").replace("  ", " ").strip()
    date = s(sub.get(36867)) or s(ex.get(306))
    iso_date = None
    if date:
        try:
            iso_date = datetime.strptime(date[:19], "%Y:%m:%d %H:%M:%S").isoformat()
        except ValueError:
            pass
    exposure = ratio(sub.get(33434))
    shutter = None
    if exposure:
        shutter = f"{exposure:g} s" if exposure >= 0.3 else f"1/{round(1 / exposure)} s"
    iso = sub.get(34855)
    if isinstance(iso, (tuple, list)):
        iso = iso[0] if iso else None
    focal = ratio(sub.get(37386))
    focal35 = sub.get(41989)
    fnum = ratio(sub.get(33437))
    lens = s(sub.get(42036))
    lens_make = s(sub.get(42035))
    if lens and lens_make and not lens.lower().startswith(lens_make.split()[0].lower()):
        lens = f"{lens_make} {lens}"
    return {
        "camera": camera,
        "make": make,
        "date": iso_date,
        "lens": lens,
        "focal": round(focal) if focal else None,
        "focal35": int(focal35) if focal35 else None,
        "aperture": round(fnum, 1) if fnum else None,
        "shutter": shutter,
        "iso": int(iso) if iso else None,
    }


FAMILIES = [
    (15, "Red"), (45, "Orange"), (70, "Yellow"), (160, "Green"),
    (200, "Cyan"), (255, "Blue"), (290, "Purple"), (345, "Pink"), (360, "Red"),
]


def colour_info(img: Image.Image) -> dict:
    small = img.convert("RGB").resize((72, 72), Image.Resampling.BILINEAR)
    a = np.asarray(small, dtype=np.float32).reshape(-1, 3) / 255.0
    avg = a.mean(0)
    mx, mn = a.max(1), a.min(1)
    light = (mx + mn) / 2
    chroma = mx - mn
    sat = np.where(chroma == 0, 0, chroma / (1 - np.abs(2 * light - 1) + 1e-6))
    r, g, b = a[:, 0], a[:, 1], a[:, 2]
    hue = np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)) % 360
    w = sat * (1 - np.abs(2 * light - 1))  # weight vivid mid-tones
    mean_sat = float(sat.mean())
    mean_light = float(light.mean())
    if w.sum() > 1e-3:
        ang = np.radians(hue)
        h = float(np.degrees(np.arctan2((np.sin(ang) * w).sum(), (np.cos(ang) * w).sum())) % 360)
    else:
        h = 0.0
    # The most common colour, by quantising to a small palette.
    q = small.quantize(colors=6, method=Image.Quantize.MEDIANCUT)
    pal = q.getpalette()[:18]
    counts = sorted(q.getcolors(), reverse=True)
    palette = []
    for _, idx in counts[:5]:
        palette.append("#%02x%02x%02x" % tuple(pal[idx * 3: idx * 3 + 3]))
    mono = float(chroma.mean()) < 0.035
    if mono or mean_sat < 0.1:
        family = "Black" if mean_light < 0.22 else "White" if mean_light > 0.8 else "Grey"
    else:
        family = next(name for limit, name in FAMILIES if h < limit)
    return {
        "avg": "#%02x%02x%02x" % tuple(int(round(v * 255)) for v in avg),
        "palette": palette,
        "hue": round(h, 1),
        "sat": round(mean_sat, 3),
        "light": round(mean_light, 3),
        "family": family,
        "tone": "Black and white" if mono else "Colour",
    }


def features(img: Image.Image) -> np.ndarray:
    """A small description of how a photo looks: colour, light and structure.

    Used only to place similar photos near each other in the archive and to
    suggest related frames. Nothing here leaves the build.
    """
    small = img.convert("RGB").resize((128, 128), Image.Resampling.BILINEAR)
    a = np.asarray(small, dtype=np.float32) / 255.0
    # Colour: a coarse 3D histogram in RGB, softened with a square root.
    q = np.clip((a * 4).astype(int), 0, 3)
    idx = q[..., 0] * 16 + q[..., 1] * 4 + q[..., 2]
    hist = np.bincount(idx.ravel(), minlength=64).astype(np.float32)
    hist = np.sqrt(hist / hist.sum())
    # Light: luminance distribution.
    lum = a @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    lhist = np.histogram(lum, bins=8, range=(0, 1))[0].astype(np.float32)
    lhist = np.sqrt(lhist / lhist.sum())
    # Structure: gradient orientation histogram weighted by edge strength.
    gy, gx = np.gradient(lum)
    mag = np.hypot(gx, gy)
    ang = (np.degrees(np.arctan2(gy, gx)) + 180) % 180
    ohist = np.histogram(ang, bins=8, range=(0, 180), weights=mag)[0].astype(np.float32)
    ohist = ohist / (ohist.sum() + 1e-6)
    edge = np.array([mag.mean() * 8, lum.std() * 2], dtype=np.float32)
    return np.concatenate([hist * 1.0, lhist * 0.9, ohist * 0.8, edge])


def layout(feats: np.ndarray):
    """2D positions (0..1) that keep look-alike photos together, plus neighbours."""
    n = len(feats)
    if n == 0:
        return [], []
    x = feats - feats.mean(0)
    x /= (x.std(0) + 1e-6)
    d = np.linalg.norm(x[:, None, :] - x[None, :, :], axis=-1)
    np.fill_diagonal(d, np.inf)
    near = [list(np.argsort(row)[: min(6, n - 1)]) for row in d]
    if n < 5:
        side = int(np.ceil(np.sqrt(n)))
        pos = np.array([[(i % side + 0.5) / side, (i // side + 0.5) / side] for i in range(n)])
        return pos, near
    try:
        from sklearn.decomposition import PCA
        from sklearn.manifold import TSNE

        k = min(20, x.shape[1], n - 1)
        z = PCA(n_components=k, random_state=0).fit_transform(x)
        y = TSNE(n_components=2, perplexity=max(2.0, min(30.0, (n - 1) / 3)), init="pca", random_state=0).fit_transform(z)
    except Exception:
        # Fallback without scikit-learn: first two principal axes.
        u, sv, _ = np.linalg.svd(x, full_matrices=False)
        y = u[:, :2] * sv[:2]
    y = y - y.min(0)
    y = y / (y.max(0) + 1e-9)
    return 0.06 + 0.88 * y, near


def load_details() -> dict:
    if not DETAILS.exists():
        return {}
    out = {}
    with DETAILS.open(newline="", encoding="utf-8-sig") as fh:
        for row in csv.DictReader(fh):
            name = (row.get("file") or "").strip()
            if name:
                out[name] = {k: (v or "").strip() for k, v in row.items() if k}
    return out


def save_sizes(img: Image.Image, pid: str, rebuild: bool) -> dict:
    out = {}
    icc = img.info.get("icc_profile")
    for key, edge in SIZES.items():
        path = IMG / f"{pid}-{key}.webp"
        out[key] = f"/photos/img/{path.name}"
        if path.exists() and not rebuild:
            continue
        im = img.copy()
        im.thumbnail((edge, edge), Image.Resampling.LANCZOS)
        kwargs = {"quality": 80 if key != "s" else 74, "method": 6}
        if icc:
            kwargs["icc_profile"] = icc
        im.save(path, "WEBP", **kwargs)  # no exif= argument: nothing embedded
    return out


def main() -> int:
    global OUT, IMG, DETAILS
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--src", type=Path, default=SRC)
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--rebuild", action="store_true")
    args = ap.parse_args()

    OUT = args.out
    IMG = OUT / "img"
    if args.src != SRC:
        DETAILS = args.src.parent / "details.csv"
    IMG.mkdir(parents=True, exist_ok=True)

    details = load_details()
    files = sorted(p for p in args.src.rglob("*") if p.suffix.lower() in EXTS and not p.name.startswith("."))
    if not files:
        print(f"No photographs found in {args.src}", file=sys.stderr)

    photos, used, feats = [], set(), []
    for n, path in enumerate(files, 1):
        rel = path.relative_to(args.src).as_posix()
        d = details.get(rel) or details.get(path.name) or {}
        pid = hashlib.sha1(path.read_bytes()).hexdigest()[:10]
        used.add(pid)
        with Image.open(path) as raw:
            meta = read_exif(raw)
            img = ImageOps.exif_transpose(raw)
            if img.mode not in ("RGB", "L"):
                img = img.convert("RGB")
            img.load()
        w, h = img.size
        colours = colour_info(img)
        feats.append(features(img))
        src = save_sizes(img, pid, args.rebuild)
        tw, th = (w, h)
        scale = min(1, SIZES["s"] / max(w, h))
        thumb = [round(tw * scale), round(th * scale)]

        make = (meta.get("make") or "").lower()
        medium = d.get("medium") or ("Film" if any(sc in make for sc in SCANNERS) else "Digital" if meta.get("camera") else None)
        date = d.get("date") or meta.get("date")
        # Time of day: from the clock when it is known (not for film, whose
        # date is the scan), cross-checked against how dark the frame is.
        hour = int(date[11:13]) if date and len(date) >= 13 and not (d.get("medium") or "").lower().startswith("film") else None
        dark = colours["light"] < 0.2
        if hour is None:
            light = "night" if dark else None
        elif hour >= 20 or hour < 5 or (dark and hour >= 17):
            light = "night"
        elif hour >= 17:
            light = "evening"
        else:
            light = "night" if dark and colours["light"] < 0.12 else "day"
        tags = [t.strip() for t in (d.get("tags") or "").split(";") if t.strip()]
        ratio_ = w / h
        orientation = "Square" if 0.9 <= ratio_ <= 1.1 else "Landscape" if ratio_ > 1 else "Portrait"
        camera = d.get("camera") or meta.get("camera")
        if medium == "Film" and any(sc in make for sc in SCANNERS) and not d.get("camera"):
            camera = None  # the scanner is not the camera
        photo = {
            "id": pid,
            "file": rel,
            "frame": d.get("frame") or Path(rel).stem,
            "time": light,
            "title": d.get("title") or None,
            "alt": d.get("alt") or None,
            "caption": d.get("caption") or None,
            "date": date,
            "year": int(date[:4]) if date else None,
            "month": int(date[5:7]) if date else None,
            "place": d.get("place") or None,
            "country": d.get("country") or None,
            "series": d.get("series") or None,
            "tags": tags,
            "medium": medium,
            "camera": camera,
            "lens": d.get("lens") or meta.get("lens"),
            "focal": meta.get("focal35") or meta.get("focal"),
            "aperture": meta.get("aperture"),
            "shutter": meta.get("shutter"),
            "iso": meta.get("iso"),
            "w": w,
            "h": h,
            "thumb": thumb,
            "orientation": orientation,
            "featured": (d.get("featured") or "").lower() in ("yes", "y", "true", "1"),
            "cover": (d.get("cover") or "").lower() in ("yes", "y", "true", "1"),
            "src": src,
            **colours,
        }
        photos.append({k: v for k, v in photo.items() if v not in (None, [], False)})
        print(f"[{n}/{len(files)}] {rel} -> {pid}")

    # Remove images whose originals are gone.
    for f in IMG.glob("*.webp"):
        if f.name.split("-")[0] not in used:
            f.unlink()

    pos, near = layout(np.array(feats)) if feats else ([], [])
    for i, p in enumerate(photos):
        p["xy"] = [round(float(pos[i][0]), 4), round(float(pos[i][1]), 4)]
        p["near"] = [photos[j]["id"] for j in near[i]]

    photos.sort(key=lambda p: p.get("date") or "", reverse=True)

    # The cover, cropped for link previews (Open Graph wants 1200x630 JPEG).
    cover = next((p for p in photos if p.get("cover")), next((p for p in photos if p.get("featured")), photos[0] if photos else None))
    if cover:
        with Image.open(IMG / Path(cover["src"]["l"]).name) as im:
            im = ImageOps.fit(im.convert("RGB"), (1200, 630), Image.Resampling.LANCZOS)
            im.save(OUT / "cover.jpg", "JPEG", quality=84, optimize=True, progressive=True)

    manifest = {
        "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "count": len(photos),
        "photos": photos,
    }
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(photos)} photographs to {OUT / 'manifest.json'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
