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
film scans. `featured` = yes puts the photo first on the home page.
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
SIZES = {"s": 520, "m": 1400, "l": 2200}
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

    photos, used = [], set()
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
        src = save_sizes(img, pid, args.rebuild)
        tw, th = (w, h)
        scale = min(1, SIZES["s"] / max(w, h))
        thumb = [round(tw * scale), round(th * scale)]

        make = (meta.get("make") or "").lower()
        medium = d.get("medium") or ("Film" if any(sc in make for sc in SCANNERS) else "Digital" if meta.get("camera") else None)
        date = d.get("date") or meta.get("date")
        if date and len(date) == 10:
            date += "T12:00:00"
        tags = [t.strip() for t in (d.get("tags") or "").split(";") if t.strip()]
        ratio_ = w / h
        orientation = "Square" if 0.9 <= ratio_ <= 1.1 else "Landscape" if ratio_ > 1 else "Portrait"
        camera = d.get("camera") or meta.get("camera")
        if medium == "Film" and any(sc in make for sc in SCANNERS) and not d.get("camera"):
            camera = None  # the scanner is not the camera
        photo = {
            "id": pid,
            "file": rel,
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
            "src": src,
            **colours,
        }
        photos.append({k: v for k, v in photo.items() if v not in (None, [], False)})
        print(f"[{n}/{len(files)}] {rel} -> {pid}")

    # Remove images whose originals are gone.
    for f in IMG.glob("*.webp"):
        if f.name.split("-")[0] not in used:
            f.unlink()

    photos.sort(key=lambda p: p.get("date") or "", reverse=True)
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
