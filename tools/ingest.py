#!/usr/bin/env python3
"""Prepare photographs for the archive.

Reads originals from photos/originals/ (kept out of git), plus the capture
record in photos/details.csv, and writes web-sized copies and a manifest to
public/photos/.

    python3 tools/ingest.py            # process new or changed photos
    python3 tools/ingest.py --rebuild  # regenerate every image

Photo pixels are never altered beyond resizing (existing web copies are kept
as they are unless --rebuild). Output images carry no EXIF at all: GPS
location, serial numbers and every other embedded tag are dropped.

Every value the archive can filter, sort or search by is measured from the
photograph itself, never written by hand (Sean's rule):

From the pixels
- `tone` (colour / b&w): colour when the 98th-percentile saturation of
  pixels brighter than 40/255 is above 60/255.
- `families`: the colour families a frame belongs to, largest first, from
  red orange yellow green cyan blue purple pink, or ["b&w"] for a b&w frame.
  A chroma-weighted histogram over the coloured pixels (OKLCH chroma > 0.05),
  each pixel binned by its OKLCH hue (bands in OK_FAMILIES; a yellow pixel
  darker than L 0.65 reads as olive green, or ochre orange below hue 90). The
  frame is in every family with >= 30% of that colour weight (the largest if
  none has). `shares`: each listed family's share (0-1), parallel to
  `families`. `coloured`: the fraction of the frame's pixels that are
  coloured. Validated by eye on per-family contact sheets of all 107
  photographs (Dec 2026).
- `muted` (true): a colour frame whose coloured pixels cover < 5% of it.
  It has no `families` and matches no colour. `lean`: the family its faint
  colour (chroma > 0.02) leans to, only for placing it; not a membership.
- `hue`: the mean sRGB colour-wheel hue (0-360) of the pixels of the first
  family (of `lean` when muted), so always a hue the frame has.
- `family` (deprecated, kept while archive.js moves to `families`): the first
  family, capitalised ("Orange"), "b&w", or the `lean` of a muted frame.
- `key` (dark / dim / bright) and `lum`: the brightness key. `lum` is the
  log-average luminance (the photographic "key" of an image, as in Reinhard's
  tone mapping), as CIE L* 0-100, on a 512 px copy. dark below 18, bright from
  38, dim between. Validated by eye on contact sheets of all 107 photographs
  (Dec 2026): 36 dark, 38 dim, 33 bright.
- `orientation`, `w`, `h`: the shape.
- `xy` and `near`: where look-alike photos sit together (colour, luminance
  and edge histograms, t-SNE), for drift and "likeness".
- `avg`, `palette`, `sat`, `light`: average colour, main colours, mean
  saturation and lightness.

From the file's own capture data
- `date`, `year`, `month`, `camera`, lens and exposure: the embedded EXIF
  when the file has it. Lightroom's 2048 px renditions carry none, so for
  them the capture record that tools/lightroom_import.py wrote from
  Lightroom's data for the original file is used instead: `date` (the
  capture date), `camera` (from the original raw file's name and format:
  DSC -> Sony, .CR3 -> Canon) and `frame` (the original file name).
  Nothing is guessed: a frame whose record names no camera has none.
- film: a scan is recognised from the file, not a column: a scanner make in
  its EXIF, or the lab scanner's frame numbering in the original file name
  (000270530014: roll 00027053, frame 14). Its recorded date is the day the
  lab scanned it (a scan carries no EXIF; Lightroom's captureDate is the scan
  file's date), so it is published with `scanned: true`, `scan_year` (the
  year of that scan, never the year it was shot), `date` (the scan date) and
  no `year` or `month`: those mean when a frame was shot, which a scan does
  not record. `medium` is "Film" for scans,
  "Digital" when the record names a camera file (DSC, DSCF, IMG_) or a
  camera, otherwise absent.
- `burst`: frames from the same camera (film: the same roll, neighbouring
  frame numbers) shot within 2 minutes of the previous one share the id of
  the run's first frame. Used only to keep them apart in the slideshow.

Not published (hand or AI written, or assumed): tags, place, country,
series, the clock-based day / evening / night (it assumed New York), the
`medium` and `light` columns. Kept for display only, never filterable or
searchable: `alt` (read by screen readers), `title`, `caption`, `focus`
("x,y" 0-1, keeps the subject in view when a photo is cropped).
`cover`, `featured` and `seq` stay in the manifest only for the hallway's
door projector (corridor.js) and the link-preview crop; the archive itself
ignores them. `og_focus` positions the cover's 1200x630 link-preview crop
(default: `focus`).
"""

from __future__ import annotations

import argparse
import colorsys
import csv
import hashlib
import json
import re
import sys
from datetime import datetime, timezone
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
BURST_SECONDS = 120
# The brightness key: log-average luminance as L*. Thresholds checked by eye
# on contact sheets of every photograph in the archive (see the docstring).
KEY_DARK_BELOW, KEY_BRIGHT_FROM = 18.0, 38.0
# A lab scanner names its files by roll and frame: 000270530014 (and -2 copies).
LAB_SCAN = re.compile(r"^(\d{8})(\d{4})(?:\D|$)")
# Camera makers' own file names.
CAMERA_FILE = re.compile(r"^(DSCF?\d|IMG_\d|_DSC\d|DSC_\d|P\d{7}|GOPR\d|PXL_\d)", re.I)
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


def colour_info(img: Image.Image) -> dict:
    """Average colour, main colours, mean saturation and lightness (display and sorting aids)."""
    small = img.convert("RGB").resize((72, 72), Image.Resampling.BILINEAR)
    a = np.asarray(small, dtype=np.float32).reshape(-1, 3) / 255.0
    avg = a.mean(0)
    mx, mn = a.max(1), a.min(1)
    light = (mx + mn) / 2
    chroma = mx - mn
    sat = np.where(chroma == 0, 0, chroma / (1 - np.abs(2 * light - 1) + 1e-6))
    # The most common colour, by quantising to a small palette.
    q = small.quantize(colors=6, method=Image.Quantize.MEDIANCUT)
    pal = q.getpalette()[:18]
    counts = sorted(q.getcolors(), reverse=True)
    palette = []
    for _, idx in counts[:5]:
        palette.append("#%02x%02x%02x" % tuple(pal[idx * 3: idx * 3 + 3]))
    return {
        "avg": "#%02x%02x%02x" % tuple(int(round(v * 255)) for v in avg),
        "palette": palette,
        "sat": round(float(sat.mean()), 3),
        "light": round(float(light.mean()), 3),
    }


# Colour families, decided pixel by pixel in OKLCH (a perceptual space; the
# archive draws its gels in OKLCH too, archive.js OK_HUE). Upper hue limits in
# OKLCH degrees; red wraps round. Set by eye on contact sheets (Dec 2026).
OK_FAMILIES = [
    (40, "red"), (75, "orange"), (105, "yellow"), (170, "green"),
    (225, "cyan"), (290, "blue"), (320, "purple"), (355, "pink"), (360, "red"),
]
CHROMA_MIN = 0.05      # OKLCH chroma above which a pixel counts as coloured
MEMBER_SHARE = 0.30    # a frame is in every family with >= 30% of its colour weight
MUTED_BELOW = 0.05     # coloured pixels cover < 5% of the frame: muted, no family
YELLOW_L_MIN = 0.65    # yellow is only seen when light: darker yellow pixels read
OLIVE_FROM = 90        # as olive (green) from this OKLCH hue, below it as ochre (orange)
LEAN_CHROMA = 0.02     # muted frames: the faint colour they lean to, for placement only


def oklab(rgb: np.ndarray) -> np.ndarray:
    """sRGB 0-1 (N x 3) -> OKLab (N x 3: L, a, b)."""
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    m1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929],
                   [0.2119034982, 0.6806995451, 0.1073969566],
                   [0.0883024619, 0.2817188376, 0.6299787005]], dtype=np.float32)
    m2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468],
                   [1.9779984951, -2.4285922050, 0.4505937099],
                   [0.0259040371, 0.7827717662, -0.8086757660]], dtype=np.float32)
    return np.cbrt(lin @ m1.T) @ m2.T


def family_info(img: Image.Image) -> dict:
    """Colour families from a chroma-weighted histogram of the coloured pixels.

    Each pixel with OKLCH chroma above CHROMA_MIN votes for the family of its
    hue, weighted by its chroma. The frame belongs to every family holding at
    least MEMBER_SHARE of the votes (to the largest one if none does). If the
    coloured pixels cover less than MUTED_BELOW of the frame it is muted and
    belongs to none. `hue` is the mean sRGB colour-wheel hue (as before, 0-360)
    of the pixels of the first family only, so it is a hue the frame has.
    """
    small = img.convert("RGB")
    small.thumbnail((320, 320), Image.Resampling.BILINEAR)
    a = np.asarray(small, dtype=np.float32).reshape(-1, 3) / 255.0
    lab = oklab(a)
    L = lab[:, 0]
    C = np.hypot(lab[:, 1], lab[:, 2])
    okh = np.degrees(np.arctan2(lab[:, 2], lab[:, 1])) % 360
    names = np.array([n for _, n in OK_FAMILIES])
    fam = names[np.searchsorted(np.array([l for l, _ in OK_FAMILIES]), okh, side="right").clip(0, len(names) - 1)]
    dark_yellow = (fam == "yellow") & (L < YELLOW_L_MIN)
    fam[dark_yellow & (okh >= OLIVE_FROM)] = "green"
    fam[dark_yellow & (okh < OLIVE_FROM)] = "orange"
    r, g, b = a[:, 0], a[:, 1], a[:, 2]
    wheel = np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)) % 360

    def votes(cmin):
        w = np.where(C > cmin, C, 0.0)
        tot = float(w.sum())
        share = {n: float(w[fam == n].sum()) / tot for n in dict.fromkeys(names)} if tot > 0 else {}
        return w, sorted(((v, n) for n, v in share.items() if v > 0), reverse=True)

    def mean_hue(w, name):
        w = w * (fam == name)
        ang = np.radians(wheel)
        return round(float(np.degrees(np.arctan2((np.sin(ang) * w).sum(), (np.cos(ang) * w).sum())) % 360), 1)

    coloured = float((C > CHROMA_MIN).mean())
    w, ranked = votes(CHROMA_MIN)
    out: dict = {"coloured": round(coloured, 3)}
    if coloured < MUTED_BELOW or not ranked:
        out["muted"] = True
        w, ranked = votes(LEAN_CHROMA)
        if ranked:
            out["lean"] = ranked[0][1]
            out["hue"] = mean_hue(w, ranked[0][1])
        return out
    members = [(v, n) for v, n in ranked if v >= MEMBER_SHARE] or ranked[:1]
    out["families"] = [n for _, n in members]
    out["shares"] = [round(v, 2) for v, _ in members]
    out["hue"] = mean_hue(w, members[0][1])
    return out


def key_info(img: Image.Image) -> dict:
    """The brightness key, from the luminance of every pixel.

    The log-average (geometric mean) of relative luminance weighs a frame the
    way the eye reads it: a night street with a few bright signs stays dark,
    where the plain average would call it dim. Returned as CIE L* (0-100).
    """
    small = img.convert("RGB")
    small.thumbnail((512, 512), Image.Resampling.BILINEAR)
    a = np.asarray(small, dtype=np.float32) / 255.0
    lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
    y = lin @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    lav = float(np.exp(np.mean(np.log(1e-4 + y))))
    lum = 116 * np.cbrt(lav) - 16 if lav > 0.008856 else 903.3 * lav
    key = "dark" if lum < KEY_DARK_BELOW else "bright" if lum >= KEY_BRIGHT_FROM else "dim"
    return {"key": key, "lum": round(float(lum), 1)}


def is_scan(meta: dict, name: str) -> bool:
    """Film, recognised from the file: a scanner's make in its EXIF, or a lab
    scanner's roll-and-frame numbering as the original file's name."""
    make = (meta.get("make") or "").lower()
    if any(sc in make for sc in SCANNERS):
        return True
    return not meta.get("camera") and bool(LAB_SCAN.match(name or ""))


def tone_info(img: Image.Image) -> str:
    """Colour or b&w, from the most saturated lit pixels (not the average, so dark
    colour frames stay colour)."""
    small = img.convert("RGB")
    small.thumbnail((400, 400), Image.Resampling.BILINEAR)
    hsv = np.asarray(small.convert("HSV"), dtype=np.float32).reshape(-1, 3)
    lit = hsv[:, 2] > 40
    p98 = float(np.percentile(hsv[lit, 1], 98)) if lit.any() else 0.0
    return "colour" if p98 > 60 else "b&w"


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


def parse_focus(v: str | None) -> list[float] | None:
    """"x,y" in 0-1 -> [x, y], or None."""
    try:
        x, y = (float(t) for t in (v or "").split(","))
    except ValueError:
        return None
    return [round(min(1.0, max(0.0, x)), 3), round(min(1.0, max(0.0, y)), 3)]


def mark_bursts(photos: list[dict]) -> None:
    """Group frames shot moments apart so a slideshow can show one of them.

    Digital: same camera, each frame within BURST_SECONDS of the one before.
    Film (scan times mean nothing): same roll, frame numbers at most 2 apart.
    Every frame of a group of two or more gets `burst` = the first frame's id.
    """
    def key(p):
        if p.get("scanned"):
            m = re.match(r"^(\d{8})(\d{4})", p.get("frame", ""))
            return ("film", m.group(1)) if m else None
        return ("camera", p["camera"]) if p.get("camera") and p.get("date") else None

    groups: dict[tuple, list[dict]] = {}
    for p in photos:
        k = key(p)
        if k:
            groups.setdefault(k, []).append(p)
    for k, ps in groups.items():
        if k[0] == "film":
            ps.sort(key=lambda p: int(p["frame"][8:12]))
            near = lambda a, b: int(b["frame"][8:12]) - int(a["frame"][8:12]) <= 2
        else:
            ps.sort(key=lambda p: p["date"])
            t = lambda p: datetime.fromisoformat(p["date"][:19])
            near = lambda a, b: (t(b) - t(a)).total_seconds() <= BURST_SECONDS
        run = [ps[0]]
        for a, b in zip(ps, ps[1:]):
            if near(a, b):
                run.append(b)
                continue
            if len(run) > 1:
                for q in run:
                    q["burst"] = run[0]["id"]
            run = [b]
        if len(run) > 1:
            for q in run:
                q["burst"] = run[0]["id"]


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
        colours.update(key_info(img))
        colours["tone"] = tone_info(img)
        if colours["tone"] == "b&w":
            colours["families"] = ["b&w"]
        else:
            colours.update(family_info(img))
        # Deprecated (R4): the first family, as archive.js read it before `families`.
        # Drop once nothing reads it.
        first = (colours.get("families") or [colours.get("lean")])[0]
        colours["family"] = first if first in (None, "b&w") else first.capitalize()
        feats.append(features(img))
        src = save_sizes(img, pid, args.rebuild)
        tw, th = (w, h)
        scale = min(1, SIZES["s"] / max(w, h))
        thumb = [round(tw * scale), round(th * scale)]

        frame = d.get("frame") or Path(rel).stem
        # The capture record: the file's own EXIF first; Lightroom renditions have none,
        # so the record lightroom_import.py wrote for the original file (date, camera).
        date = meta.get("date") or d.get("date") or None
        film = is_scan(meta, frame)
        camera = None if film and not meta.get("camera") else meta.get("camera") or d.get("camera") or None
        if camera and camera.lower() in ("unknown", "?", "-"):
            camera = None
        medium = "Film" if film else "Digital" if (camera or CAMERA_FILE.match(frame)) else None
        roll = LAB_SCAN.match(frame) if film else None
        ratio_ = w / h
        orientation = "Square" if 0.9 <= ratio_ <= 1.1 else "Landscape" if ratio_ > 1 else "Portrait"
        photo = {
            "id": pid,
            "file": rel,
            "frame": frame,
            "title": d.get("title") or None,
            "alt": d.get("alt") or None,
            "caption": d.get("caption") or None,
            "date": date,
            # A scan's recorded date is the day the lab scanned it, not when it was shot.
            "year": int(date[:4]) if date and not film else None,
            "month": int(date[5:7]) if date and not film else None,
            "scanned": film and bool(date),
            "scan_year": int(date[:4]) if date and film else None,
            "medium": medium,
            "camera": camera,
            "lens": meta.get("lens") or d.get("lens") or None,
            "focal": meta.get("focal35") or meta.get("focal"),
            "aperture": meta.get("aperture"),
            "shutter": meta.get("shutter"),
            "iso": meta.get("iso"),
            "w": w,
            "h": h,
            "thumb": thumb,
            "orientation": orientation,
            # For the hallway's door projector and the link preview only; the archive ignores these.
            "featured": (d.get("featured") or "").lower() in ("yes", "y", "true", "1"),
            "cover": (d.get("cover") or "").lower() in ("yes", "y", "true", "1"),
            "seq": int(d["seq"]) if (d.get("seq") or "").isdigit() else None,
            "focus": parse_focus(d.get("focus")),
            "og_focus": parse_focus(d.get("og_focus")),
            "roll": roll.group(1) if roll else None,
            "rollframe": int(roll.group(2)) if roll else None,
            "src": src,
            **colours,
        }
        photos.append({k: v for k, v in photo.items() if not (v is None or v is False or v == [])})
        print(f"[{n}/{len(files)}] {rel} -> {pid}")

    # Remove images whose originals are gone.
    for f in IMG.glob("*.webp"):
        if f.name.split("-")[0] not in used:
            f.unlink()

    mark_bursts(photos)

    pos, near = layout(np.array(feats)) if feats else ([], [])
    for i, p in enumerate(photos):
        p["xy"] = [round(float(pos[i][0]), 4), round(float(pos[i][1]), 4)]
        p["near"] = [photos[j]["id"] for j in near[i]]

    photos.sort(key=lambda p: p.get("date") or "", reverse=True)

    # The cover, cropped for link previews (Open Graph wants 1200x630 JPEG).
    cover = next((p for p in photos if p.get("cover")), next((p for p in photos if p.get("featured")), photos[0] if photos else None))
    if cover:
        with Image.open(IMG / Path(cover["src"]["l"]).name) as im:
            at = tuple(cover.get("og_focus") or cover.get("focus") or (0.5, 0.5))
            im = ImageOps.fit(im.convert("RGB"), (1200, 630), Image.Resampling.LANCZOS, centering=at)
            im.save(OUT / "cover.jpg", "JPEG", quality=84, optimize=True, progressive=True)

    for p in photos:
        p.pop("og_focus", None)  # only for the link-preview crop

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
