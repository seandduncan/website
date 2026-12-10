# seanduncan.dev

Personal site for Sean Duncan: a landing page for my projects and an archive of my photographs. Plain HTML, CSS and JavaScript in `public/`, served by Cloudflare Workers as static assets. No build step.

## Image policy

Every photograph on this site is my own. Nothing is taken from other photographers, magazines, album covers, Pinterest or anywhere else. The hero corridor and the project drawings are drawn in code. Type is Archivo (SIL Open Font License), loaded from Google Fonts.

## Adding photographs

1. Put full-size originals in `photos/originals/` (folders are fine). This folder is not committed.
   `tools/lightroom_import.py` fills it from a Lightroom album and records each file's capture date, camera and
   original file name in `photos/details.csv`.
2. Run `python3 tools/ingest.py` (needs Pillow and NumPy). Its docstring lists every field it writes and where each
   one comes from.
3. Run `python3 tools/version_assets.py` if anything under `public/assets/` changed.
4. Commit `public/photos/`.

The script makes three WebP sizes of each photo and writes `public/photos/manifest.json`. Every filter, sort and
search on the archive uses only values measured from the photo itself (colour, black and white, brightness, shape,
likeness) or its capture record (date, camera, film or digital). Nothing is hand-labelled. GPS location and every
other piece of embedded metadata are dropped: the published files carry no EXIF at all.

## Archive

- **Drift**: every photograph floating in one room, arranged by likeness.
- **Index**: a contact sheet of every frame.
- **Colour**: a colour wheel; choose a colour to see its photographs from dark to light.
- Filters for colour, brightness, year, shape, camera and film, plus search over the same values. Every view is a
  shareable URL. The white-balance dial changes the room, never the photographs.

## Projects

`/krisha-mapper` and `/spotify-explorer` open each app inside the site (from `public/_redirects`). The app runs in
a frame from its own subdomain, so it keeps the same saved data as when you visit the subdomain directly. Each app
tells the site when its first screen is up (`{sd: "ready"}`), which is when the site shows it.

## Caching

`/assets/*` is cached for a year, so links to it carry a content hash. After changing any file in
`public/assets/`, run `python3 tools/version_assets.py` (`--check` verifies).

## Deploying

`wrangler.jsonc` deploys `public/` as a Worker named `website` and attaches the custom domain `seanduncan.dev`. Connect this repository in the Cloudflare dashboard (Workers & Pages, Create, Import a repository) and each push to `main` deploys. Without that connection, run `npx wrangler deploy`.

## Local preview

    cd public && python3 -m http.server 8000
