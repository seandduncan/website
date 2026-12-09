// Bundles the small part of d3 the archive uses (pan, pinch and wheel zoom) into
// public/assets/vendor/d3-zoom.js. d3 is ISC-licensed; each module's copyright
// notice is kept at the top of the bundle and in public/licenses.txt.
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
const root = new URL("../../node_modules/", import.meta.url).pathname;
const mods = ["d3-zoom", "d3-selection", "d3-dispatch", "d3-drag", "d3-interpolate", "d3-transition", "d3-timer", "d3-ease", "d3-color"];
const banner = mods.map((m) => {
  const dir = `${root}${m}/`;
  const v = JSON.parse(readFileSync(dir + "package.json", "utf8")).version;
  const lic = readFileSync(dir + "LICENSE", "utf8").trim().split("\n")[0];
  return ` * ${m} ${v}: ${lic} (ISC License)`;
}).join("\n");
const isc = readFileSync(`${root}d3-zoom/LICENSE`, "utf8").split("\n").slice(2).join("\n").trim().split("\n").map((l) => ` * ${l}`).join("\n");

// public/licenses.txt: every third-party component the site ships, with full license text.
const notices = mods.map((m) => {
  const dir = `${root}${m}/`;
  const v = JSON.parse(readFileSync(dir + "package.json", "utf8")).version;
  return `${m} ${v}\nhttps://github.com/d3/${m}\n\n${readFileSync(dir + "LICENSE", "utf8").trim()}\n`;
}).join("\n----------------------------------------------------------------\n\n");
writeFileSync(new URL("../../public/licenses.txt", import.meta.url).pathname,
`Third-party software and fonts used on seanduncan.dev
================================================================

Archivo (typeface), by Omnibus-Type. SIL Open Font License 1.1.
Served by Google Fonts: https://fonts.google.com/specimen/Archivo
License: https://openfontlicense.org

----------------------------------------------------------------

The photo archive's pan and zoom use parts of d3 (ISC License),
bundled into /assets/vendor/d3-zoom.js.

${notices}`);

await build({
  entryPoints: [new URL("./d3-zoom-entry.js", import.meta.url).pathname],
  bundle: true, format: "esm", minify: true, legalComments: "none",
  outfile: new URL("../../public/assets/vendor/d3-zoom.js", import.meta.url).pathname,
  banner: { js: `/*!\n${banner}\n *\n${isc}\n */` },
});
console.log("built public/assets/vendor/d3-zoom.js");
