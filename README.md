# seanduncan.dev

Personal site for Sean Duncan: a landing page for my projects and an archive of my photographs. Plain HTML, CSS and JavaScript in `public/`, served by Cloudflare Workers as static assets. No build step.

## Image policy

Every photograph on this site is my own. Nothing is taken from other photographers, magazines, album covers, Pinterest or anywhere else. The hero corridor and the project drawings are drawn in code. Type is Archivo (SIL Open Font License), loaded from Google Fonts.

## Adding photographs

1. Put full-size originals in `photos/originals/` (folders are fine). This folder is not committed.
2. Optionally describe them in `photos/details.csv`, one row per file:
   `file, title, alt, caption, place, country, series, tags, medium, date, camera, lens, featured`.
   Tags are separated by semicolons. `medium` is `Film` or `Digital`. A `date` here overrides the camera's date, which helps with film scans. `featured` = `yes` puts a photo first on the home page.
3. Run `python3 tools/ingest.py` (needs Pillow and NumPy).
4. Commit `public/photos/`.

The script makes three WebP sizes of each photo, reads date, camera, lens, focal length, aperture, shutter and ISO, works out its colours, and writes `public/photos/manifest.json`. GPS location and every other piece of embedded metadata are dropped: the published files carry no EXIF at all.

## Archive features

- **Light table**: a contact sheet of every frame.
- **Spectrum**: photos placed on a colour wheel by hue and saturation.
- **Timeline**: a month-by-month calendar tinted with each month's average colour.
- **Play**: a full-screen slideshow of whatever is currently filtered.
- Search plus filters for year, place, country, series, tags, colour, tone, shape, medium, camera, lens, focal length, aperture, shutter and ISO. Every view is a shareable URL.
- Optional treatments (fluorescent, cross-processed, bleach bypass) for viewing only. The files are never changed.

## Deploying

`wrangler.jsonc` deploys `public/` as a Worker named `website` and attaches the custom domain `seanduncan.dev`. Connect this repository in the Cloudflare dashboard (Workers & Pages, Create, Import a repository) and each push to `main` deploys. Without that connection, run `npx wrangler deploy`.

## Local preview

    cd public && python3 -m http.server 8000
