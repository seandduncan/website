#!/usr/bin/env python3
"""Bring the "Best Work" album from Lightroom into the site.

    python3 tools/lightroom_import.py --share https://adobe.ly/4BqKUsA
    python3 tools/ingest.py

The first command reads the public share of the album, downloads each photo's
2048 px edited rendition into photos/originals/, and adds a row per photo to
photos/details.csv (date, camera make, film or digital). Rows you have already
edited are left alone. Then ingest.py makes the web copies and the manifest.

It needs network access. Offline, point it at a downloaded listing instead:

    python3 tools/lightroom_import.py --album album.json --images raw/

Only public, already-shared renditions are fetched. Lightroom's share does not
include GPS, and nothing here asks for it.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import shutil
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ORIGINALS = ROOT / "photos" / "originals"
DETAILS = ROOT / "photos" / "details.csv"
BASE = "https://lightroom.adobe.com/v2/"
FIELDS = ["file", "frame", "title", "alt", "caption", "place", "country", "series", "tags", "medium", "date", "camera", "lens", "featured", "cover", "seq", "focus", "light", "og_focus"]


def get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "seanduncan.dev photo import"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def get_json(url: str) -> dict:
    text = get(url).decode("utf-8")
    text = re.sub(r"^\s*while\s*\(1\)\s*\{\s*\}\s*", "", text)
    return json.loads(text)


def find_2048(links: dict) -> str | None:
    for key, val in (links or {}).items():
        if key.endswith("/2048") and isinstance(val, dict) and val.get("href"):
            return val["href"]
    return None


def list_album(share: str) -> dict:
    """Resolve a share link to {space, album, assets[]} using the public API."""
    req = urllib.request.Request(share, headers={"User-Agent": "seanduncan.dev photo import"})
    with urllib.request.urlopen(req, timeout=60) as r:
        final = r.geturl()
    m = re.search(r"/shares/([0-9a-f]{32})", final)
    if not m:
        sys.exit(f"Not a Lightroom share link: {final}")
    space = m.group(1)
    res = get_json(f"{BASE}spaces/{space}/resources")
    albums = [x for x in res.get("resources", []) if x.get("type") == "album"]
    if not albums:
        sys.exit("The share has no album.")
    album = albums[0]["id"]
    assets, url = [], f"{BASE}spaces/{space}/albums/{album}/assets?embed=asset&subtype=image"
    while url:
        page = get_json(url)
        for r in page.get("resources", []):
            a = r.get("asset", r)
            pay = a.get("payload", {})
            href = find_2048(a.get("links", {}))
            if not href:
                continue
            assets.append({
                "id": a["id"],
                "captureDate": pay.get("captureDate"),
                "fileName": (pay.get("importSource") or {}).get("fileName"),
                "rendition": href,
            })
        nxt = (page.get("links") or {}).get("next", {}).get("href")
        url = f"{BASE}spaces/{space}/{nxt}" if nxt else None
    return {"space": space, "album": album, "assets": assets}


def camera_make(name: str) -> str | None:
    """Camera make from the file name, only where the name makes it certain."""
    n = name or ""
    if re.match(r"^DSCF\d", n) or n.upper().endswith(".RAF"):
        return "Fujifilm"
    if re.match(r"^DSC\d", n) or n.upper().endswith(".ARW"):
        return "Sony"
    if n.upper().endswith(".CR3") or (re.match(r"^IMG_\d", n) and ".CR3" in n.upper()):
        return "Canon"
    if re.match(r"^IMG_\d+(-Enhanced-(NR|SR))?\.dng$", n, re.I):
        return None  # could be several cameras
    return None


def medium(name: str) -> str:
    # Lab scans are named with long frame numbers, e.g. 000270530014.jpg.
    return "Film" if re.match(r"^\d{10,}", name or "") else "Digital"


def dedupe(assets: list[dict]) -> list[dict]:
    """Lightroom keeps an Enhanced copy beside the original. Keep one per shot."""
    groups: dict[str, list[dict]] = {}
    for a in assets:
        stem = re.sub(r"\.[^.]+$", "", a.get("fileName") or a["id"])
        base = re.sub(r"-Enhanced-(NR|SR)$", "", stem)
        groups.setdefault(base, []).append(a)
    out = []
    for xs in groups.values():
        enh = [x for x in xs if "Enhanced" in (x.get("fileName") or "")]
        out.append((enh or xs)[0])
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--share", help="Lightroom share link for the album")
    src.add_argument("--album", type=Path, help="album listing JSON (offline)")
    ap.add_argument("--images", type=Path, help="with --album: folder of <asset id>.jpg files")
    ap.add_argument("--prune", action="store_true", help="remove originals that are no longer in the album")
    args = ap.parse_args()

    listing = list_album(args.share) if args.share else json.loads(args.album.read_text())
    assets = dedupe(listing["assets"])
    ORIGINALS.mkdir(parents=True, exist_ok=True)

    rows: dict[str, dict] = {}
    if DETAILS.exists():
        with DETAILS.open(newline="", encoding="utf-8-sig") as fh:
            for row in csv.DictReader(fh):
                if row.get("file"):
                    rows[row["file"]] = row

    wanted = set()
    for i, a in enumerate(assets, 1):
        name = f"lr-{a['id']}.jpg"
        wanted.add(name)
        dest = ORIGINALS / name
        if not dest.exists():
            if args.share:
                dest.write_bytes(get(f"{BASE}spaces/{listing['space']}/{a['rendition']}"))
            else:
                src_file = (args.images or Path(".")) / f"{a['id']}.jpg"
                if not src_file.exists():
                    print(f"missing image for {a['id']}", file=sys.stderr)
                    continue
                shutil.copyfile(src_file, dest)
        row = rows.get(name, {k: "" for k in FIELDS})
        row["file"] = name
        # Fill only what is empty, so hand edits survive re-imports.
        date = (a.get("captureDate") or "")[:19]
        row["date"] = row.get("date") or date
        row["camera"] = row.get("camera") or (camera_make(a.get("fileName")) or "")
        row["medium"] = row.get("medium") or medium(a.get("fileName"))
        stem = re.sub(r"\.[^.]+$", "", a.get("fileName") or "")
        row["frame"] = row.get("frame") or re.sub(r"-Enhanced-(NR|SR)$", "", stem)
        rows[name] = row
        print(f"[{i}/{len(assets)}] {a.get('fileName')} -> {name}")

    if args.prune:
        for f in ORIGINALS.glob("lr-*.jpg"):
            if f.name not in wanted:
                f.unlink()
                rows.pop(f.name, None)

    with DETAILS.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=FIELDS, extrasaction="ignore")
        w.writeheader()
        for row in sorted(rows.values(), key=lambda r: r.get("date") or ""):
            w.writerow({k: row.get(k, "") for k in FIELDS})
    print(f"{len(wanted)} photographs in photos/originals; details in {DETAILS.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
