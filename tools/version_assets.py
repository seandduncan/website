#!/usr/bin/env python3
"""Stamps every /assets/ link in the site's HTML with a short hash of the file it points to.

/assets/* is served with a one-year immutable cache (public/_headers), so a changed file must get a new URL.
Run after any change under public/assets/ and before committing:
    python3 tools/version_assets.py          rewrite the HTML files
    python3 tools/version_assets.py --check  exit 1 if any link is missing or out of date
"""
import hashlib, pathlib, re, sys

PUBLIC = pathlib.Path(__file__).resolve().parent.parent / "public"
PAGES = ["index.html", "404.html", "photos/index.html"]
LINK = re.compile(r'((?:href|src)=")(/assets/[^"?#]+)(?:\?v=[0-9a-f]*)?(")')


def stamp(text: str) -> str:
    def sub(m):
        f = PUBLIC / m.group(2).lstrip("/")
        if not f.is_file():
            raise SystemExit(f"missing asset: {m.group(2)}")
        h = hashlib.sha256(f.read_bytes()).hexdigest()[:10]
        return f"{m.group(1)}{m.group(2)}?v={h}{m.group(3)}"
    return LINK.sub(sub, text)


def main() -> int:
    check = "--check" in sys.argv
    stale = []
    for name in PAGES:
        p = PUBLIC / name
        old = p.read_text()
        new = stamp(old)
        if new != old:
            stale.append(name)
            if not check:
                p.write_text(new)
    if check and stale:
        print("out of date:", ", ".join(stale))
        return 1
    print(("checked" if check else "stamped"), len(PAGES), "pages", f"({len(stale)} changed)" if not check else "")
    return 0


if __name__ == "__main__":
    sys.exit(main())
