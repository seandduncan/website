// Photograph archive: one manifest, three ways to move through it.

const $ = (s, el = document) => el.querySelector(s);
const NS = "http://www.w3.org/2000/svg";
const h = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k === "style") n.style.cssText = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null) n.append(kid);
  return n;
};
const icon = (d) => { const s = document.createElementNS(NS, "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.innerHTML = d; return s; };
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
const coarse = window.matchMedia("(pointer: coarse)");
// The compact layout (the deck at the thumb, the dial behind a lamp): narrow screens,
// and any touch screen too short for the desktop chrome (large phones on their side).
const mqPhone = window.matchMedia("(max-width: 900px), (max-height: 500px) and (pointer: coarse)");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const lc = (s) => String(s ?? "").toLowerCase();
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const mon = (i) => lc(MONTHS[i]).slice(0, 3);
const plural = (n) => `${n} photograph${n === 1 ? "" : "s"}`;
const BW = "b&w";
const URL_BW_IN = { bw: 1, "black-and-white": 1, "black and white": 1, mono: 1 };
// Colours as gels: one lightness and chroma for every hue (OKLCH), so no family
// shouts louder than another and the wheel reads as a filter head, not a chart.
// At rest a gel is L 0.62 / C 0.10; chosen (and as a swatch) C 0.16.
const OK_HUE = { red: 25, orange: 58, yellow: 95, green: 145, cyan: 200, blue: 255, purple: 305, pink: 350 };
function oklch(L, C, hdeg) {
  const hr = (hdeg * Math.PI) / 180, a = C * Math.cos(hr), b = C * Math.sin(hr);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const enc = (x) => { x = Math.max(0, Math.min(1, x)); return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)); };
  return [enc(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), enc(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), enc(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}
const rgbCss = (c) => `rgb(${c.join(",")})`;
// Colour families as swatches. Black-and-white frames are one family of their own.
const FAMILY = {
  [BW]: "linear-gradient(135deg, #0d0d0d 0 50%, #ededed 50% 100%)",
  // Yellow is lifted (at the others' lightness it read mustard beside orange).
  ...Object.fromEntries(Object.entries(OK_HUE).map(([g, hh]) => [g, rgbCss(oklch(g === "yellow" ? 0.76 : 0.64, 0.16, hh))])),
  grey: "#9aa5a8", black: "#1d2326", white: "#f4f6f6",
};
const VIEWS = ["drift", "index", "spectrum"];
// URL names match what the buttons say; the internal names still work.
const URL_NAME = { drift: "drift", index: "index", spectrum: "colour" };
// Views that are gone land on the nearest one left: likeness on the room (it is
// arranged by likeness), the calendar and the log on the table, newest first.
const RETIRED = { similar: "drift", constellation: "drift", time: "index", timeline: "index", log: "index", departures: "index", places: "index", days: "index" };
const BY_DATE = new Set(["time", "timeline", "log", "departures", "places", "days"]);
const FROM_URL = { ...Object.fromEntries(Object.entries(URL_NAME).map(([k, v]) => [v, k])), color: "spectrum", ...RETIRED, ...Object.fromEntries(VIEWS.map((v) => [v, v])) };

// ---------- what a photograph is ----------
const isFilm = (p) => !!p.scanned || lc(p.medium) === "film";
// Colour families, measured (tools/ingest.py): a colour frame belongs to every family
// that holds at least 30% of its colour, largest first; a frame with almost no colour
// is "muted" and belongs to none; a black-and-white frame is "b&w".
const famsOf = (p) => {
  const one = (f) => { f = lc(f); return f === "black and white" || f === "bw" ? BW : f; };
  if (lc(p.tone) === BW) return [BW];
  if (p.muted) return [];
  return Array.isArray(p.families) ? p.families.map(one).filter(Boolean) : [];
};
const family = (p) => (p._fams ? p._fams[0] : famsOf(p)[0]) || "";
const neutral = (p) => [BW, "grey", "black", "white"].includes(family(p));

// ---------- facets: only what is measured from the photograph itself ----------
// Pixels: colour, light (the brightness key: tools/ingest.py measures each frame's
// log-average luminance), shape. The file's capture data: year, camera, film.
// Nothing written by hand (tags, places, picks) and no clock-based day or night.
const SHAPES = { landscape: '<rect x="3" y="7" width="18" height="10"/>', portrait: '<rect x="7" y="3" width="10" height="18"/>', square: '<rect x="5" y="5" width="14" height="14"/>' };
const KEYS = ["dark", "dim", "bright"];
const FACETS = [
  { key: "colour", label: "colour", get: (p) => p._fams, fixed: Object.keys(FAMILY), swatch: true },
  { key: "light", label: "light", get: (p) => (KEYS.includes(p.key) ? [p.key] : []), fixed: KEYS, tone: true },
  // A film frame's date is the day it was scanned, so it has no year of its own.
  { key: "year", label: "year", get: (p) => (p.year && !isFilm(p) ? [String(p.year)] : []), order: (a, b) => b.value - a.value },
  { key: "shape", label: "shape", get: (p) => (p.orientation ? [lc(p.orientation)] : []), fixed: Object.keys(SHAPES), glyph: true },
  { key: "medium", label: "medium", get: (p) => (p.medium ? [lc(p.medium)] : []) },
  { key: "camera", label: "camera", get: (p) => (p.camera ? [lc(p.camera)] : []) },
];
const OPEN = new Set(["colour", "light", "year", "shape", "medium", "camera"]);
// The brightness key drawn as a tone patch with its histogram: the mound sits
// left for a dark frame, in the middle for a dim one, right for a bright one.
const TONE = {
  dark: { fill: "#121212", ink: "#cfcfcf", d: "M4 20V8.5C6 7 7.6 8 9 12.5S13 19 20 19.6V20z" },
  dim: { fill: "#6a6a6a", ink: "#ececec", d: "M4 20C8 19.5 9 10 12 10S16 19.5 20 20z" },
  bright: { fill: "#e4e4e4", ink: "#2a2a2a", d: "M4 20C11 19.6 13.6 17 15 12.5S18 7 20 8.5V20z" },
};
const toneIcon = (v) => { const t = TONE[v]; return icon(`<rect x="3.5" y="3.5" width="17" height="17" style="fill:${t.fill};stroke:rgb(255 255 255 / 0.28);stroke-width:1"/><path d="${t.d}" style="fill:${t.ink};stroke:none"/>`); };
// What a value is called where people read it. A shape is "vertical", never "portrait":
// in a photo archive "portrait" promises pictures of people.
const SHAPE_WORDS = { landscape: "horizontal", portrait: "vertical", square: "square" };
const valueWords = (key, v) => (key === "shape" ? SHAPE_WORDS[v] || v : v === BW ? "black & white" : v);

// likeness: a walk through look-alike frames (measured), the default order.
const SORTS = ["likeness", "newest", "oldest", "colour"];
const DEFAULT_SORT = "likeness";
const state = {
  q: "", view: "drift", sort: DEFAULT_SORT, month: null, day: null, photo: null,
  sel: Object.fromEntries(FACETS.map((f) => [f.key, new Set()])),
};
// The hand-made "picks" order is gone: its old links land on the default.
const SORT_ALIAS = { picks: DEFAULT_SORT, selected: DEFAULT_SORT };
// Motion tokens, shared with the CSS --dur-*.
const DUR = window.machine?.DUR || { 1: 120, 2: 240, 3: 700, 4: 1600 };
let all = [], list = [], byId = new Map();
const facetOpen = {}, facetMore = {};

// ---------- URL: lower case, typeable by hand ----------
function readURL() {
  const u = new URLSearchParams(location.search);
  state.q = u.get("q") || "";
  state.view = FROM_URL[lc(u.get("view"))] || "drift";
  { const s = SORT_ALIAS[lc(u.get("sort"))] || lc(u.get("sort")); state.sort = SORTS.includes(s) ? s : BY_DATE.has(lc(u.get("view"))) ? "newest" : DEFAULT_SORT; }
  state.month = /^\d{4}-\d{2}$/.test(u.get("month") || "") ? u.get("month") : null;
  state.day = /^\d{4}-\d{2}-\d{2}$/.test(u.get("day") || "") ? u.get("day") : null;
  state.photo = u.get("photo");
  // Old links may name filters that are gone (tag, place, series, time, the clock's
  // light=day|evening|night): those are simply not read, and pruned below.
  for (const f of FACETS) state.sel[f.key] = new Set(u.getAll(f.key).map(lc));
  if (u.get("color")) u.getAll("color").forEach((v) => state.sel.colour.add(lc(v)));
  // Black and white is written "bw" so a link stays typeable; the old "b&w" (b%26w) still works.
  for (const v of [...state.sel.colour]) if (URL_BW_IN[v]) { state.sel.colour.delete(v); state.sel.colour.add(BW); }
  prune();
}
// A value no photograph carries (a dropped filter, a typo) is let go rather than
// showing an empty archive.
function prune() {
  if (!all.length) return;
  for (const f of FACETS) {
    const every = new Set(all.flatMap((p) => p._values[f.key]));
    for (const v of [...state.sel[f.key]]) if (!every.has(v)) state.sel[f.key].delete(v);
  }
}
function urlFor() {
  const u = new URLSearchParams();
  if (state.q) u.set("q", state.q);
  if (state.view !== "drift") u.set("view", URL_NAME[state.view]);
  if (state.sort !== DEFAULT_SORT) u.set("sort", state.sort);
  if (state.month) u.set("month", state.month);
  if (state.day) u.set("day", state.day);
  for (const f of FACETS) for (const v of state.sel[f.key]) u.append(f.key, f.key === "colour" && v === BW ? "bw" : v);
  if (state.photo) u.set("photo", state.photo);
  const qs = u.toString();
  return qs ? `?${qs}` : location.pathname;
}
const here = () => location.pathname + location.search;
const writeURL = () => { if (urlFor() !== here() && urlFor() !== location.search) history.replaceState(history.state, "", urlFor()); };
// Drill-downs (a filter, a search, a day) are places you can go Back to. A move to
// another view only replaces the address: Back leaves the archive, not each view seen.
const pushURL = () => { if (urlFor() !== here() && urlFor() !== location.search) pushState(null, urlFor()); };
function go(mutate, { drill = false } = {}) {
  const view = state.view, was = urlFor();
  mutate();
  const now = state.view; state.view = view;
  const onlyView = urlFor() === was;
  state.view = now;
  if (onlyView) writeURL(); else pushURL();
  update();
  // A new place starts at its top, with the station line and the filter in sight.
  if (drill || state.view !== view) {
    window.scrollTo(0, 0);
    if (drill) stage.focus({ preventScroll: true });
  }
}

// ---------- data ----------
const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
// Search matches measured values only: colour, light, shape, camera, year, month,
// film or digital (and a film frame's scan year), and a camera's own file name.
// Never the alt text (that is for screen readers), nothing written by hand (a file
// someone named, like "mirror_photo"), and words match from their start only.
const SHAPE_SEARCH = { portrait: "vertical tall upright portrait", landscape: "horizontal wide landscape", square: "square" };
const SYNONYMS = { [BW]: "b&w bw mono monochrome black white", colour: "colour color", dark: "dark low-key lowkey", dim: "dim midtone", bright: "bright light high-key highkey", film: "film analogue analog scan scanned", digital: "digital" };
// Words that carry no measure: "black and white", "photos of the dark".
const STOP = new Set(["and", "&", "+", "of", "the", "a", "an", "in", "on", "with", "or", "photo", "photos", "photograph", "photographs", "picture", "pictures", "pic", "pics", "image", "images", "shot", "shots"]);
// A camera's or a scanner's own numbering (DSC01234, IMG_0318, 000270530014), never a name typed by hand.
const CAMERA_FILE = /^(dsc|dscf|dscn|img|_dsc|_mg|pxl|p)_?\d{3,}$|^\d{9,}$/i;
const queryWords = (q) => norm(q).split(/[\s,;]+/).map((w) => w.replace(/^[^a-z0-9&]+|[^a-z0-9&-]+$/g, "")).filter((w) => w && !STOP.has(w));
function prepare(p) {
  p._fams = famsOf(p);
  // How much of the frame each of its families covers with vivid pixels (measured; ingest.py).
  p._vivid = Object.fromEntries((Array.isArray(p.families) ? p.families : []).map((f, i) => [lc(f), Array.isArray(p.vivid) ? +p.vivid[i] || 0 : 0]));
  p._values = Object.fromEntries(FACETS.map((f) => [f.key, f.get(p)]));
  p._month = !isFilm(p) && p.year && p.month ? `${p.year}-${String(p.month).padStart(2, "0")}` : null;
  p._day = !isFilm(p) && p.date ? p.date.slice(0, 10) : null;
  const bw = p._fams[0] === BW;
  const scanYear = isFilm(p) ? p.scan_year || (p.scanned && p.date ? p.date.slice(0, 4) : "") : "";
  p._toks = norm([p.camera, CAMERA_FILE.test(String(p.frame || "")) ? p.frame : "", isFilm(p) ? scanYear : p.year, !isFilm(p) && p.month ? MONTHS[p.month - 1] : "",
    ...p._fams, bw ? SYNONYMS[BW] : SYNONYMS.colour, p.muted && !bw ? "muted" : "",
    isFilm(p) ? SYNONYMS.film : lc(p.medium) === "digital" ? SYNONYMS.digital : "", SHAPE_SEARCH[lc(p.orientation)], SYNONYMS[p.key]].filter(Boolean).join(" ")).split(/[\s,]+/).filter(Boolean);
  let hash = 2166136261;
  for (const c of p.id) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
  p._hash = hash;
  return p;
}
const rnd = (p, salt) => (((p._hash ^ Math.imul(salt, 2654435761)) >>> 0) % 10000) / 10000;
// How light a frame is, 0-1: its measured key (log-average L*), else its mean lightness.
const lightness = (p) => (p.lum != null ? p.lum / 100 : p.light ?? 0.3);
// By colour: the hues round the wheel, then the muted frames, then black and white, each dark to light where it has no hue.
// Black and white first (as on the rail, the wheel and the drawer), then each gel in
// the wheel's order (red ... pink), then the muted frames; within each, dark to light.
const colourKey = (p) => {
  if (neutral(p)) return lightness(p);
  const g = GELS.indexOf(p._fams[0]);
  return g >= 0 ? 10 + g * 10 + lightness(p) : 200 + lightness(p);
};
const dist = (a, b) => (a.xy && b.xy ? Math.hypot(a.xy[0] - b.xy[0], a.xy[1] - b.xy[1]) : 0.5);

// The default order opens on the archive's strongest frames: it starts at the frame
// ingest measured strongest (manifest.start: colourfulness x contrast) and, for its
// first OPEN_N steps, leans toward strong frames (p.strong, 0-1). Measured, never picked.
const OPEN_N = 18, PULL = 0.25;
let startId = null;
// The frame the others gather round: nearest the middle of the likeness map.
function medoid(arr) {
  let best = arr[0], bs = Infinity;
  for (const p of arr) { let s = 0; for (const q of arr) s += dist(p, q); if (s < bs) { bs = s; best = p; } }
  return best;
}
// "likeness": a sequence that reads like an edit, from the frame at the middle of
// the likeness map: step to a frame that is related but not repetitive, never the
// same shape three times running. Measured from the pixels only.
function sequence(arr, from, lead) {
  if (!arr.length) return [];
  if (arr.length < 3 && !from) return arr.slice();
  const left = new Set(arr);
  let cur = from || lead || medoid(arr);
  const out = [];
  if (!from) { out.push(cur); left.delete(cur); }
  while (left.size) {
    const cands = [...left];
    const ds = cands.map((p) => dist(cur, p)).sort((a, b) => a - b);
    const target = ds[Math.floor(ds.length * 0.4)];
    const last2 = out.slice(-2).map((p) => p.orientation);
    let best = null, bestScore = Infinity;
    for (const p of cands) {
      let s = Math.abs(dist(cur, p) - target);
      if (last2.length === 2 && last2[0] === last2[1] && p.orientation === last2[0]) s += 0.3;
      if (lead && out.length < OPEN_N) s -= PULL * (p.strong || 0);
      if (s < bestScore) { bestScore = s; best = p; }
    }
    out.push(best); left.delete(best); cur = best;
  }
  return out;
}
// Two frames of one run never play back to back.
function spaceBursts(arr) {
  const out = arr.slice();
  for (let i = 1; i < out.length; i++) {
    if (!out[i].burst || out[i].burst !== out[i - 1].burst) continue;
    const j = out.findIndex((q, k) => k > i && q.burst !== out[i].burst && (!out[k + 1] || out[k + 1].burst !== out[i].burst));
    if (j > 0) [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const matchesText = (p) => matchesQuery(p, state.q);
// A search of only stop words ("an", "the") measures nothing: it is not a filter.
const hasQuery = () => queryWords(state.q).length > 0;
function matchesQuery(p, q) {
  const words = queryWords(q);
  if (!words.length) return true;
  return words.every((w) => p._toks.some((t) => t.startsWith(w)));
}
function matches(p, skip) {
  if (state.month && skip !== "month" && p._month !== state.month) return false;
  if (state.day && skip !== "day" && p._day !== state.day) return false;
  for (const f of FACETS) {
    if (f.key === skip) continue;
    const sel = state.sel[f.key];
    if (sel.size && !p._values[f.key].some((v) => sel.has(v))) return false;
  }
  return true;
}
// The whole archive, nothing filtered or searched: only then does the order open on the strongest frame.
const whole = (arr) => arr.length === all.length && !hasQuery() && !activeCount();
const startOf = (arr) => (startId && whole(arr) ? byId.get(startId) || null : null);
function sortList(arr) {
  if (state.sort === "likeness") return sequence(arr, null, startOf(arr));
  // Film dates are scan dates, so film goes to the end of a date sort.
  const d = (p) => (isFilm(p) ? "" : String(p.date || ""));
  const by = {
    newest: (a, b) => isFilm(a) - isFilm(b) || d(b).localeCompare(d(a)),
    oldest: (a, b) => isFilm(a) - isFilm(b) || d(a).localeCompare(d(b)),
    colour: (a, b) => colourKey(a) - colourKey(b),
  }[state.sort];
  return arr.sort(by);
}
// A view never filters by its own dimension: the time view shows every month,
// with the chosen one lit, so a drill-down is never a dead end.
const listSkipping = (key) => all.filter((p) => matchesText(p) && matches(p, key));
function compute() {
  const hits = all.filter(matchesText);
  list = sortList(hits.filter((p) => matches(p)));
  return hits;
}

// ---------- words for a photograph ----------
const dayWords = (iso, pad) => { const [y, m, d] = iso.split("-").map(Number); return `${pad ? String(d).padStart(2, "0") : d} ${mon(m - 1)} ${y}`; };
const shortDate = (p) => (p.date && !isFilm(p) ? dayWords(p.date.slice(0, 10)) : "");
const scanWords = (p) => (p.date ? `scanned ${mon(Number(p.date.slice(5, 7)) - 1)} ${p.date.slice(0, 4)}` : "scanned");
const clock = (p) => (p.date && p.date.length >= 16 && !isFilm(p) ? p.date.slice(11, 16) : "");
const label = (p) => p.title || (isFilm(p) ? "film" : shortDate(p)) || lc(p.frame || "photograph");
// Spoken dates use whole month names: "mar" is read as a word.
const spokenDay = (p) => { const [y, m, d] = p.date.slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const spokenScan = (p) => (p.date ? `scanned ${MONTHS[Number(p.date.slice(5, 7)) - 1]} ${p.date.slice(0, 4)}` : "scanned");
// Film frames have no date of their own, so each is numbered among the film.
let filmNo = new Map();
const spokenWhen = (p) => (isFilm(p) ? `Film, ${filmNo.get(p.id) || 1} of ${filmNo.size || 1}, ${spokenScan(p)}${p.rollframe ? `, frame ${p.rollframe}` : ""}`
  : [p.date ? spokenDay(p) : "", clock(p)].filter(Boolean).join(", ") || "Photograph");
// What a screen reader hears for a frame: what it shows if written (the alt text is
// for screen readers only; it never filters or searches), else when it was taken.
const altText = (p) => cap(p.alt || p.title || spokenWhen(p));
const ariaName = altText;
const ratio = (p) => (p.w && p.h ? p.w / p.h : 1.5);
const focusPos = (p) => (Array.isArray(p.focus) ? `${(p.focus[0] * 100).toFixed(1)}% ${(p.focus[1] * 100).toFixed(1)}%` : "50% 50%");
// A file that won't load leaves its plain mount (never the broken-image icon), and is tried again when the network is back.
const broke = (e) => e.target.classList.add("is-broken");
addEventListener("online", () => document.querySelectorAll("img.is-broken").forEach((im) => { im.classList.remove("is-broken"); const u = im.src; im.src = ""; im.src = u; }));
function img(p, size = "s", extra = {}) {
  return h("img", {
    src: p.src[size] || p.src.s, alt: "", loading: "lazy", decoding: "async", onerror: broke,
    width: p.thumb ? p.thumb[0] : 480, height: p.thumb ? p.thumb[1] : 320,
    style: `background-color:${p.avg || "transparent"};object-position:${focusPos(p)}`, draggable: "false", ...extra,
  });
}

// ---------- facet panel ----------
// The drawer draws every value as the rail draws it: a lamp key (a gel, a tone patch,
// a shape, a word), lit when it is on, with how many it would show printed under it.
function renderFacets(hits) {
  const host = $("#facets");
  const keep = document.activeElement?.id;
  host.replaceChildren();
  // A search is a filter too: it shows here as a lit chip with its own way out.
  if (state.q) {
    host.append(h("div", { class: "facet-q" }, h("button", { type: "button", class: "key key-chip", id: "facet-q", "aria-label": `Remove search ${state.q}`, title: "remove search",
      onclick: () => { state.q = ""; $("#q").value = ""; update(); $("#facets").querySelector("summary")?.focus(); } }, h("span", { text: `“${state.q}”` }), icon(GLYPH.close))));
  }
  for (const f of FACETS) {
    const counts = new Map();
    for (const p of hits) if (matches(p, f.key)) for (const v of p._values[f.key]) counts.set(v, (counts.get(v) || 0) + 1);
    const every = new Set(all.flatMap((p) => p._values[f.key]));
    const sel = state.sel[f.key];
    if (every.size < 2 && !sel.size) continue;
    let values = f.fixed ? f.fixed.filter((v) => every.has(v)) : [...every];
    if (!f.fixed) {
      values = values.map((v) => ({ value: v, n: counts.get(v) || 0 }))
        .sort(f.order || ((a, b) => b.n - a.n || String(a.value).localeCompare(String(b.value))))
        .map((x) => x.value);
    }
    const more = facetMore[f.key];
    const shown = more || f.swatch ? values : values.slice(0, 8).concat(values.slice(8).filter((v) => sel.has(v)));
    const open = facetOpen[f.key] ?? (OPEN.has(f.key) || sel.size > 0);
    const det = h("details", { class: "facet", open, ontoggle: (e) => (facetOpen[f.key] = e.target.open) },
      h("summary", {}, h("span", { id: `fh-${f.key}`, text: f.label }), sel.size ? h("span", { class: "num-cell", "aria-hidden": "true", text: String(sel.size) }) : null));
    const kind = f.swatch ? "swatch" : f.tone ? "tone" : f.glyph ? "glyph" : "text";
    const ul = h("ul", { class: `facet-list facet-${kind}`, style: f.swatch ? `--n:${shown.length}` : null });
    for (const v of shown) {
      const n = counts.get(v) || 0;
      const id = `f-${f.key}-${String(v).replace(/[^a-z0-9]+/gi, "-")}`;
      const words = valueWords(f.key, v);
      const input = h("input", { type: "checkbox", id, "data-press": "", checked: sel.has(v), disabled: !n && !sel.has(v), "aria-label": `${cap(words)}, ${plural(n)}`,
        onchange: (e) => { e.target.checked ? sel.add(v) : sel.delete(v); update(); } });
      const face = kind === "swatch" ? h("span", { class: "key-gel", style: `background:${FAMILY[v]}` })
        : kind === "tone" ? [toneIcon(v), h("span", { text: words })] : kind === "glyph" ? icon(SHAPES[v]) : h("span", { text: words });
      ul.append(h("li", { class: n || sel.has(v) ? "" : "is-empty" }, input,
        h("label", { for: id, class: `key key-${kind}`, title: `${words}, ${n}`, "aria-hidden": "true" }, ...[face].flat()),
        h("span", { class: "facet-count", "aria-hidden": "true", text: String(n) })));
    }
    det.append(ul);
    if (!f.swatch && !f.tone && values.length > 8) {
      det.append(h("button", { type: "button", class: "link-btn facet-more", text: more ? "fewer" : `all ${values.length}`,
        onclick: () => { facetMore[f.key] = !more; renderFacets(hits); } }));
    }
    host.append(det);
  }
  if (keep) document.getElementById(keep)?.focus();
}
const activeCount = () => FACETS.reduce((n, f) => n + state.sel[f.key].size, (state.month ? 1 : 0) + (state.day ? 1 : 0));
// ---------- the rail: every way in, in sight, next to the photographs ----------
// The counter, then (phones) every filter that is on as a lit chip with its own way
// out, then lamp keys in banks (colour, light, year and film, shape). A lit key is
// a filter that is on; a dark key with nothing behind it is out. On a desktop the
// whole rail is in sight, so a key lights in place and only a filter with no key
// of its own (a camera, a month, a day) gets a chip.
const GLYPH = {
  close: '<path d="M7 7l10 10M17 7 7 17"/>',
  // "every filter": a bank of three lamp keys, the middle one lit (the bar's filters button wears it too).
  more: '<rect x="2.5" y="8.5" width="5" height="7"/><rect class="lit" x="9.5" y="8.5" width="5" height="7"/><rect x="16.5" y="8.5" width="5" height="7"/>',
};
const RAIL = {
  colour: { values: () => [BW, "red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink", "grey", "black", "white"], kind: "swatch" },
  light: { values: () => KEYS, kind: "tone" },
  year: { values: (every) => [...every].sort((a, b) => b - a), kind: "text", then: ["medium", "film"] },
  shape: { values: () => ["landscape", "portrait", "square"], kind: "glyph" },
};
// The colour swatches step aside in the colour view, where the wheel is the control.
// Colour leads everywhere: it is the archive's signature measure.
const railOrder = () => ["colour", "light", "year", "shape"]
  .filter((k) => !(k === "colour" && state.view === "spectrum"));
const GROUP_NAME = { colour: "Colour", light: "Light", year: "Year", shape: "Shape" };
// Chips keep one order in every view.
const CHIP_ORDER = ["colour", "light", "year", "medium", "shape", "camera"];
let railReveal = true, railSig = null, railAnchor = null;
const activeSig = () => JSON.stringify([state.q, state.month, state.day, FACETS.map((f) => [...state.sel[f.key]])]);
// Scroll the rail itself (scrollIntoView would also scroll the page sideways).
function railShow(el) {
  const s = $("#rail-scroll");
  const r = el.getBoundingClientRect(), sr = s.getBoundingClientRect();
  if (r.left < sr.left + 8) s.scrollLeft += r.left - sr.left - 24;
  else if (r.right > sr.right - 8) s.scrollLeft += r.right - sr.right + 40;
}
function renderRail(hits) {
  const ul = $("#rail-keys"), scroller = $("#rail-scroll");
  const act = document.activeElement;
  const had = act?.closest?.("#rail") ? act.dataset.k || act.id : null;
  const byKeys = !!had && act.matches(":focus-visible");
  const left = scroller.scrollLeft;
  ul.replaceChildren();
  const counts = {};
  const countOf = (key, v) => {
    if (!counts[key]) {
      const c = counts[key] = new Map();
      for (const p of hits) if (matches(p, key)) for (const x of p._values[key]) c.set(x, (c.get(x) || 0) + 1);
    }
    return counts[key].get(v) || 0;
  };
  const face = (fkey, v, kind) => {
    if (kind === "swatch") return [h("span", { class: "key-gel", style: `background:${FAMILY[v]}` })];
    // The light keys say what they are: the tone patch and its word ("dark", "dim", "bright").
    if (kind === "tone") return [toneIcon(v), h("span", { text: v })];
    if (kind === "glyph" && SHAPES[v]) return [icon(SHAPES[v])];
    return [h("span", { text: fkey === "shape" ? SHAPE_WORDS[v] || v : v })];
  };
  const kindOf = (fkey) => (fkey === "colour" ? "swatch" : fkey === "light" ? "tone" : fkey === "shape" ? "glyph" : "text");
  const key = (fkey, v, kind) => {
    const on = state.sel[fkey].has(v), n = countOf(fkey, v);
    const words = valueWords(fkey, v);
    const b = h("button", { type: "button", class: `key key-${kind}`, "data-k": `${fkey}:${v}`, "aria-pressed": String(on),
      "aria-label": `${cap(words)}, ${plural(n)}`, title: `${words}, ${n}`, disabled: !n && !on,
      onclick: (e) => {
        // The key stays under the finger: the rail scrolls by whatever the chips add or take away.
        railAnchor = { k: `${fkey}:${v}`, x: e.currentTarget.getBoundingClientRect().left };
        on ? state.sel[fkey].delete(v) : state.sel[fkey].add(v); update();
      } }, ...face(fkey, v, kind));
    return h("li", {}, b);
  };
  const groups = [], keyed = new Set();
  for (const gk of railOrder()) {
    const g = RAIL[gk];
    const every = new Set(all.flatMap((p) => p._values[gk]));
    const values = g.values(every).filter((v) => every.has(v));
    if (values.length < 2) continue;
    const lis = values.map((v) => { keyed.add(`${gk}:${v}`); return key(gk, v, g.kind); });
    if (g.then && all.some((p) => p._values[g.then[0]].includes(g.then[1]))) { keyed.add(g.then.join(":")); lis.push(key(g.then[0], g.then[1], "text")); }
    groups.push(h("li", { class: `rail-group rail-${gk}`, role: "group", "aria-label": GROUP_NAME[gk] }, h("ul", {}, ...lis)));
  }
  // What is on, gathered at the start as lit chips, each with its own way out. On a
  // phone every filter, as keys scroll out of sight; on a desktop only those with no key.
  const phone = mqPhone.matches;
  const chips = [];
  const chip = (k, content, spoken, remove, cls = "") => chips.push(h("li", {}, h("button", { type: "button", class: `key key-chip ${cls}`,
    "data-k": `x:${k}`, "aria-label": `Remove ${spoken}`, title: `remove ${spoken.toLowerCase()}`, onclick: () => { remove(); update(); } }, ...content, icon(GLYPH.close))));
  if (state.month) { const [y, m] = state.month.split("-"); chip(`month:${state.month}`, [h("span", { text: `${mon(m - 1)} ${y}` })], `${MONTHS[m - 1]} ${y}`, () => { state.month = null; }); }
  if (state.day) chip(`day:${state.day}`, [h("span", { text: dayWords(state.day) })], spokenDay({ date: state.day }), () => { state.day = null; });
  for (const fk of CHIP_ORDER) {
    for (const v of state.sel[fk]) {
      if (!phone && keyed.has(`${fk}:${v}`)) continue;
      const kind = kindOf(fk);
      chip(`${fk}:${v}`, face(fk, v, kind), valueWords(fk, v), () => state.sel[fk].delete(v), kind === "swatch" ? "key-chip-swatch" : kind === "tone" ? "key-chip-tone" : "");
    }
  }
  if (chips.length) ul.append(h("li", { class: "rail-group rail-on", role: "group", "aria-label": "On" }, h("ul", {}, ...chips)));
  ul.append(...groups);
  ul.append(h("li", { class: "rail-group rail-more" }, h("button", { type: "button", class: "key key-glyph", id: "rail-more", "aria-label": "All filters", title: "all filters",
    "aria-controls": "filters", onclick: () => setFilters(true) }, icon(GLYPH.more))));
  // The counter: how many are showing, and the one way to put everything back.
  // Its width never changes, so nothing after it moves when it lights.
  const n = activeCount(), total = all.length, filtered = n > 0 || hasQuery();
  const box = $("#rail-count");
  box.replaceChildren(filtered
    ? h("button", { type: "button", class: "key counter is-on", id: "rail-clear", "aria-label": `Clear all, ${list.length} of ${plural(total)} showing`, title: "clear all",
        onclick: () => { clearAll(); $("#rail-scroll").scrollLeft = 0; $("#rail-count button, #rail-scroll button")?.focus(); } },
        h("span", { class: "num-cell is-lit" }, h("span", { class: "counter-n", text: String(list.length) }), h("span", { class: "num-cell-of", text: `/${total}` })), icon(GLYPH.close))
    : h("span", { class: "counter", "aria-hidden": "true" }, h("span", { class: "num-cell" }, h("span", { class: "counter-n", text: String(total) }))));
  $("#clear-all").hidden = !filtered;
  // The drawer button's badge counts everything that is on, the search included.
  const badge = $("#filter-count");
  const on = n + (hasQuery() ? 1 : 0);
  badge.hidden = !on;
  badge.textContent = String(on);
  $("#filters-open").setAttribute("aria-label", on ? `Filters, ${on} on` : "Filters");
  // One tab stop for the whole rail; arrow keys move along it.
  const keys = [...ul.querySelectorAll(".key:not(:disabled)")];
  const stop = keys.find((k) => k.dataset.k === had) || keys[0];
  keys.forEach((k) => (k.tabIndex = k === stop ? 0 : -1));
  const back = had ? (ul.querySelector(`[data-k="${CSS.escape(had)}"]`) || document.getElementById(had) || box.querySelector("button") || ul.querySelector("button:not(:disabled)")) : null;
  back?.focus({ preventScroll: true });
  // A key tapped on the rail stays where it was under the finger (the rail scrolls
  // by whatever the chips added or took away). Any other change (a link, the viewer,
  // the wheel, Back, clear, a chip) takes the rail back to its start, where the lit
  // chips are; otherwise it stays where it was. Keys keep the focused key in sight.
  const sig = activeSig();
  const anchor = railAnchor && ul.querySelector(`[data-k="${CSS.escape(railAnchor.k)}"]`);
  if (anchor) { scroller.scrollLeft = left; scroller.scrollLeft += anchor.getBoundingClientRect().left - railAnchor.x; railSig = sig; railReveal = false; }
  else if (sig !== railSig || railReveal) { scroller.scrollLeft = 0; railSig = sig; railReveal = false; }
  else scroller.scrollLeft = left;
  railAnchor = null;
  if (byKeys && back && scroller.contains(back)) railShow(back);
  railEdges();
}
function railEdges() {
  const s = $("#rail-scroll");
  $("#rail").classList.toggle("more-left", s.scrollLeft > 2);
  $("#rail").classList.toggle("more-right", s.scrollLeft + s.clientWidth < s.scrollWidth - 2);
}
const SORT_SPOKEN = { likeness: "by likeness", newest: "newest first", oldest: "oldest first", colour: "by colour" };
function renderSort() {
  // A split-flap readout: it turns once when the order changes.
  const flap = $("#sort-label");
  if (flap.textContent !== state.sort) { if (window.machine?.flip && document.body.classList.contains("is-ready")) window.machine.flip(flap, state.sort); else flap.textContent = state.sort; }
  $("#sort").setAttribute("aria-label", `Sort: ${SORT_SPOKEN[state.sort]}`);
  const seg = $("#sort-seg");
  if (!seg.childElementCount) {
    for (const s of SORTS) seg.append(h("button", { type: "button", "data-sort": s, "data-press": "", text: s, onclick: () => { state.sort = s; update(); } }));
  }
  seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.sort === state.sort)));
}
function clearAll() {
  state.q = ""; $("#q").value = ""; state.month = null; state.day = null;
  for (const f of FACETS) state.sel[f.key].clear();
  update();
}

// Every new history entry goes through here.
function pushState(st, url) { history.pushState(st, "", url); }

// ---------- keyboard: one tab stop per field, arrows move between frames ----------
function rove(host, els, xy, onMove) {
  let cur = null;
  const set = (el) => { if (cur && cur !== el) cur.tabIndex = -1; cur = el; if (el) el.tabIndex = 0; };
  els.forEach((el) => (el.tabIndex = -1));
  set(els[0]);
  host.dataset.rove = "";
  host.addEventListener("focusin", (e) => { if (els.includes(e.target)) set(e.target); });
  host.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const from = document.activeElement;
    if (!d || !els.includes(from)) return;
    e.preventDefault();
    const [x0, y0] = xy(from);
    let best = null, bs = Infinity;
    for (const el of els) {
      if (el === from) continue;
      const [x, y] = xy(el);
      const dx = x - x0, dy = y - y0, along = dx * d[0] + dy * d[1];
      if (along <= 1) continue;
      const s = along + Math.abs(dx * d[1] + dy * d[0]) * 2;
      if (s < bs) { bs = s; best = el; }
    }
    if (best) { set(best); best.focus({ preventScroll: true }); onMove?.(best); }
  });
  const api = { set };
  host._rove = api;
  return api;
}

let teardown = null, deepPhoto = null;
const stage = $("#stage");
// Through the door: the photograph that was on the door's slide, if any. Read once, then cleared.
const fromDoor = document.documentElement.classList.contains("from-door");
let doorPhoto = null, doorFrame = null;
try {
  doorPhoto = fromDoor ? sessionStorage.getItem("sd-door-photo") : null;
  const fr = fromDoor ? sessionStorage.getItem("sd-door-frame") : null;
  // Cleared before the frame is read: a broken one must not leave the hand-off behind.
  sessionStorage.removeItem("sd-door-photo"); sessionStorage.removeItem("sd-door-frame");
  try { doorFrame = fr ? JSON.parse(fr) : null; } catch (e) { doorFrame = null; }
} catch (e) { /* storage off */ }
if (doorPhoto && !/^[0-9a-f]{6,16}$/.test(doorPhoto)) doorPhoto = null;
// ---------- the door's match cut ----------
// The hallway's push-in ends with part of the door's photograph filling the screen
// (sd-door-frame: which part, as fractions of the image). The archive opens on
// exactly that: a layer over the black holding the same crop, at the same size.
// When the room is hung, it flies into the photograph's own place there (one FLIP,
// the crop opening to the whole frame) while the lights come up round it. The
// lights wait for it (html.hero-up), at most 600 ms after the page began.
const SINE = "cubic-bezier(0.37, 0, 0.63, 1)";
const doorCut = (() => {
  if (!fromDoor || !doorPhoto || reduce.matches) { document.documentElement.classList.add("hero-up"); return null; }
  const id = doorPhoto, fr = doorFrame && doorFrame.id === id && Array.isArray(doorFrame.crop) && doorFrame.crop.length === 4 ? doorFrame : null;
  const lay = h("div", { class: "door-cut", "aria-hidden": "true" });
  document.body.append(lay);
  const cut = { el: lay, up: false, dead: false, flying: false, claimed: false };
  let done;
  cut.ready = new Promise((r) => (done = r));
  const lightsUp = () => document.documentElement.classList.add("hero-up");
  // Where the image sits so that the crop fills the screen (one scale, never stretched).
  const place = (im) => {
    const r = im.naturalWidth / Math.max(1, im.naturalHeight), vw = innerWidth, vh = innerHeight;
    let left, top, w;
    if (fr) {
      const [x0, y0, x1, y1] = fr.crop;
      w = Math.max(vw / Math.max(0.01, x1 - x0), (vh * r) / Math.max(0.01, y1 - y0));
      left = vw / 2 - ((x0 + x1) / 2) * w; top = vh / 2 - ((y0 + y1) / 2) * (w / r);
    } else {
      // No framing handed over: the photograph covers the screen at its focus, as the slide did.
      const [fx, fy] = Array.isArray(doorFrame?.focus) ? doorFrame.focus : [0.5, 0.5];
      w = Math.max(vw, vh * r); left = (vw - w) * fx; top = (vh - w / r) * fy;
    }
    return { left, top, width: w, height: w / r };
  };
  const put = (im, g) => Object.assign(im.style, { left: `${g.left}px`, top: `${g.top}px`, width: `${g.width}px`, height: `${g.height}px` });
  // The sharp file (the one the door's slide showed) comes up out of the black; the small
  // one stands in only if the sharp one is late (past 450 ms of the page), and is
  // replaced the moment it arrives. The decoded pictures are handed to the room (cut.pic),
  // so the photograph never goes softer when it lands.
  cut.pic = {};
  const show = (im) => {
    if (cut.dead || cut.flying || !lay.isConnected) return;
    put(im, place(im));
    lay.append(im); lay.querySelectorAll(".door-cut-img").forEach((x) => x !== im && x.remove());
    // It comes up out of the black over about d1, as the hallway went down into it.
    if (!cut.up) { cut.up = true; lay.classList.add("is-up"); lay.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: "ease-out" }); lightsUp(); done(true); }
  };
  for (const size of ["m", "s"]) {
    const im = new Image();
    im.alt = ""; im.className = "door-cut-img"; im.decoding = "async";
    im.src = `/photos/img/${id}-${size}.webp`;
    im.decode().then(() => {
      cut.pic[size] = im;
      if (size === "m") show(im);
      else setTimeout(() => { if (!cut.pic.m && !cut.up) show(im); }, Math.max(0, 450 - performance.now()));
    }, () => {});
  }
  // Not decoded in time: the lights come up anyway, and the room arrives without it.
  setTimeout(() => { if (!cut.up) { cut.dead = true; lay.remove(); lightsUp(); done(false); } }, Math.max(150, 600 - performance.now()));
  // Into the photograph's place in the room (rect, in page pixels).
  cut.fly = (rect, onEnd) => {
    const ims = [...lay.querySelectorAll(".door-cut-img")];
    if (!cut.up || !ims.length || !rect) { cut.drop(); onEnd?.(); return; }
    cut.flying = true;
    const vw = innerWidth, vh = innerHeight, opt = { duration: DUR[3], easing: SINE, fill: "forwards" };
    for (const im of ims) {
      const g = place(im);
      put(im, rect);
      im.animate([{ transform: `translate(${g.left - rect.left}px, ${g.top - rect.top}px) scale(${g.width / Math.max(1, rect.width)})` }, { transform: "none" }], opt);
    }
    const a = lay.animate([{ clipPath: "inset(0px 0px 0px 0px)" }, { clipPath: `inset(${rect.top}px ${vw - rect.right}px ${vh - rect.bottom}px ${rect.left}px)` }], opt);
    a.finished.then(() => { onEnd?.(); requestAnimationFrame(() => requestAnimationFrame(() => lay.remove())); }, () => { onEnd?.(); lay.remove(); });
  };
  // Nobody took it (the photograph isn't in the room): it fades into the room's arrival.
  cut.drop = () => {
    if (!lay.isConnected) return;
    cut.dead = true; lightsUp(); done(false);
    lay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DUR[2], fill: "forwards" }).finished.then(() => lay.remove(), () => lay.remove());
  };
  return cut;
})();
let driftLast = null, driftRestore = null;

// ---------- view: drift ----------
// Photographs float in a fogged room, arranged so that look-alikes sit
// together (measured from the pixels). Drag to turn, scroll or pinch
// to move closer. Arrow keys move between frames.
// The room is painted on one canvas. A DOM element per photograph meant a
// compositing layer per photograph, and on phones that ran the tab out of
// memory (iOS reloads the page when that happens).
// Every frame is drawn opaque, and the fog is a neutral black veil laid over it:
// the room's colour never shows through a photograph, whatever the dial says.
// A filter changes the room in place: frames that leave sink back into the fog,
// frames that stay glide to their new places, newcomers come out of the fog.
const FOG_RGB = "12,12,12";
// The room's forty nearest small pictures, kept decoded while another view is up, so
// coming back to the room never shows empty mounts (forty -s files: about 25 MB at most).
const keepPics = new Map();
const MOUNT = "rgb(14,14,14)";
let driftOpened = false;
// Whether the viewer or the slideshow covers the stage.
const covered = () => !!(document.querySelector("#viewer")?.open || !document.querySelector("#ambient")?.hidden);
const uncover = () => window.dispatchEvent(new Event("archive-uncover"));
function renderDrift() {
  const field = h("div", { class: "drift", tabindex: "0", role: "group", "aria-label": "Photographs. Arrow keys move between them, Enter opens one" });
  const canvas = h("canvas", { class: "drift-canvas", "aria-hidden": "true" });
  // Screen readers get a plain list of buttons; it is never drawn.
  const names = h("ul", { class: "visually-hidden" });
  field.append(canvas, names);
  stage.append(field);
  const ctx = canvas.getContext("2d", { alpha: true });
  const cache = new Map();
  let loaded = 0, arrived = false, bigCount = 0;
  const now0 = () => performance.now();
  // instant: shown whole the moment it arrives, without the fade (the door's photograph).
  const picture = (p, size, instant) => {
    const key = `${p.id}|${size}`;
    let im = cache.get(key);
    if (!im && keepPics.has(key)) { im = keepPics.get(key); keepPics.delete(key); im.t = 0; cache.set(key, im); if (!im.counted) { im.counted = true; loaded++; } }
    if (!im) {
      im = new Image();
      im.decoding = "async";
      // Drawn only once decoded off the main thread: drawing a fresh one decodes it in the
      // frame (forty at once on arrival was a half-second stall on a slow phone).
      im.onload = () => {
        const go = () => { if (!im.src) return; im.ok = true; im.okAt = now0(); im.t = reduce.matches || instant ? 0 : now0(); loaded++; if (!arrived && ready()) arrive(); kick(); };
        (im.decode ? im.decode() : Promise.resolve()).then(go, go);
      };
      im.onerror = () => { im.bad = true; loaded++; };
      im.src = p.src[size];
      cache.set(key, im);
    }
    return im;
  };
  // The hero: the photograph you walked through the door with, if any. It hangs
  // nearest, largest and in the middle when the room comes to rest.
  const first = !driftOpened;
  driftOpened = true;
  // The door's photograph; else a shared photograph's; else, with nothing filtered,
  // the order's first (the strongest frame) hangs nearest, largest and in the middle.
  const deep = first && !doorPhoto && deepPhoto ? list.find((p) => p.id === deepPhoto) || null : null;
  const heroP = (first && doorPhoto && list.find((p) => p.id === doorPhoto)) || deep || (first && !fromDoor && startOf(list) && list[0] === startOf(list) ? list[0] : null);
  doorPhoto = null; deepPhoto = null;

  let W = 1, H = 1, F = 1, dpr = 1, raf = 0, last = null, idleSince = now0(), vx = 0;
  const FADE = 48;
  let fadeTop = null, fadeBottom = null, moved2x = false;
  const size = () => {
    W = field.clientWidth; H = field.clientHeight; F = Math.min(W, H) * 1.25;
    // The phone's own density (3x) at rest: at 2x the whole room was stretched half again
    // and soft. While a finger moves it, 2x (2.25 times fewer pixels a frame on a slow phone).
    dpr = Math.min(moved2x ? 2 : 3, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(W * dpr)); canvas.height = Math.max(1, Math.round(H * dpr));
    // The edges under the bars darken (neutral black, on the frames only), never thin out.
    fadeTop = ctx.createLinearGradient(0, 0, 0, FADE);
    fadeTop.addColorStop(0, `rgba(${FOG_RGB},1)`); fadeTop.addColorStop(1, `rgba(${FOG_RGB},0)`);
    fadeBottom = ctx.createLinearGradient(0, H - FADE, 0, H);
    fadeBottom.addColorStop(0, `rgba(${FOG_RGB},0)`); fadeBottom.addColorStop(1, `rgba(${FOG_RGB},1)`);
  };
  size();

  // ---------- where the frames hang ----------
  // Up to this many, every frame is seen whole (hung as a wall): none tucked, none off the stage.
  const SMALL = 48;
  // How large the nearest frames read at rest: a third of a desktop stage, half a phone's.
  const nearFrac = () => (W < 700 ? 0.55 : W < 1100 ? 0.42 : 0.33);
  const sizeOf = (p, big) => { const r = ratio(p), base = big ? 360 : 220; return [r >= 1 ? base : base * r, r >= 1 ? base / r : base]; };
  const pose = (th, ph) => ({ ct: Math.cos(th), st: Math.sin(th), cp: Math.cos(ph), sp: Math.sin(ph) });
  const view = (q, o, D) => {
    const x1 = q.x * o.ct - q.z * o.st, z1 = q.x * o.st + q.z * o.ct;
    return { x1, y1: q.y * o.cp - z1 * o.sp, depth: q.y * o.sp + z1 * o.cp + D };
  };
  // At rest nothing hides anything: frames are pushed apart on screen, for the
  // pose the room is seen from, and the push is carried back into the room.
  function relax(L, th, ph, D, Rn, hq0, centreOnHero) {
    const o = pose(th, ph);
    const P = L.map((q) => {
      const v = view(q, o, D), s = F / Math.max(120, v.depth), turn = Math.cos((v.x1 / Rn) * 0.28);
      return { q, s, x: v.x1 * s, y: v.y1 * s, ox: v.x1 * s, oy: v.y1 * s, hw: (q.w * s * turn) / 2, hh: (q.h * s) / 2, m: q === hq0 ? 0.001 : 1 };
    });
    // The largest frames on (or at the edge of) the stage never tuck behind anything:
    // they are the photographs you see first. Frames off to the sides don't count.
    const onStage = (x) => Math.abs(x.x) < W / 2 + x.hw && Math.abs(x.y) < H / 2 + x.hh;
    const near = new Set(P.filter(onStage).sort((a, b) => b.hw * b.hh - a.hw * a.hh).slice(0, 16));
    const gap = Math.max(8, Math.min(14, W / 70));
    const S = P.slice();
    const maxHw = Math.max(...P.map((x) => x.hw));
    for (let k = 0; k < 140; k++) {
      let worst = 0;
      // A sweep from left to right: only frames close enough sideways can overlap.
      S.sort((a, b) => a.x - b.x);
      for (let i = 0; i < S.length; i++) {
        const a = S[i];
        for (let j = i + 1; j < S.length; j++) {
          const b = S[j];
          if (b.x - a.x > a.hw + maxHw + gap) break;
          const dx = b.x - a.x, dy = b.y - a.y;
          // Frames at very different depths, far from the eye, may tuck a little behind
          // one another, which keeps the room deep; never in a small set.
          // Two near frames keep a little more room, so the room's slow sway (parallax) never crosses them.
          const g = S.length > SMALL && !near.has(a) && !near.has(b) && Math.max(a.s, b.s) / Math.min(a.s, b.s) > 1.35 ? -0.16 * Math.min(a.hw, a.hh, b.hw, b.hh) * 2
            : near.has(a) && near.has(b) && S.length > SMALL ? gap + 0.12 * Math.min(a.hw, b.hw, a.hh, b.hh) : gap;
          const ox = a.hw + b.hw + g - Math.abs(dx), oy = a.hh + b.hh + g - Math.abs(dy);
          if (ox <= 0 || oy <= 0) continue;
          worst = Math.max(worst, Math.min(ox, oy));
          const wa = a.m / (a.m + b.m), wb = 1 - wa;
          if (ox / (a.hw + b.hw) < oy / (a.hh + b.hh)) {
            const sg = dx > 0 ? 1 : dx < 0 ? -1 : (i % 2 ? 1 : -1);
            a.x -= sg * ox * wa * 0.5; b.x += sg * ox * wb * 0.5;
          } else {
            const sg = dy > 0 ? 1 : dy < 0 ? -1 : (j % 2 ? 1 : -1);
            a.y -= sg * oy * wa * 0.5; b.y += sg * oy * wb * 0.5;
          }
        }
      }
      if (worst < 0.5) break;
    }
    // Recentre on screen (on the hero, so it stays in the middle; a handful on its
    // own extent, so it can fill the stage both ways), then move each frame in the
    // room by its screen push.
    const hq = centreOnHero && P.find((x) => x.q === hq0);
    const ext = (k, r) => [Math.min(...P.map((x) => x[k] - x[r])), Math.max(...P.map((x) => x[k] + x[r]))];
    const [xa, xb] = ext("x", "hw"), [ya, yb] = ext("y", "hh");
    const cx = hq ? hq.x : P.length <= SMALL ? (xa + xb) / 2 : P.reduce((s, x) => s + x.x, 0) / P.length;
    const cy = hq ? hq.y : P.length <= SMALL ? (ya + yb) / 2 : P.reduce((s, x) => s + x.y, 0) / P.length;
    for (const x of P) {
      x.x -= cx; x.y -= cy;
      const dx1 = (x.x - x.ox) / x.s, dy1 = (x.y - x.oy) / x.s, dz1 = -dy1 * o.sp;
      x.q.y += dy1 * o.cp;
      x.q.x += dx1 * o.ct + dz1 * o.st;
      x.q.z += -dx1 * o.st + dz1 * o.ct;
      x.q.rest = Math.hypot(x.x, x.y * 1.4);
    }
  }
  // How far a set spills past the stage from distance D (1 = it just fits).
  function extent(L, th, ph, D, Rn) {
    const o = pose(th, ph);
    let ex = 0, ey = 0;
    for (const q of L) {
      const v = view(q, o, D);
      if (v.depth < 160) return Infinity;
      const s = F / v.depth, turn = Math.cos((v.x1 / Rn) * 0.28);
      ex = Math.max(ex, (Math.abs(v.x1 * s) + (q.w * s * turn) / 2) / (W * 0.46));
      ey = Math.max(ey, (Math.abs(v.y1 * s) + (q.h * s) / 2) / ((H - FADE * 1.6) * 0.5));
    }
    return Math.max(ex, ey);
  }
  // How large the nearest frame may read (1 = at the limit): its width a third of a
  // desktop stage, half a phone's, and never more than 0.6 of the stage's short side;
  // its height at most 0.55 of the stage (0.85 on a phone on its side, where the
  // stage is a strip and a frame sized on the width was a sliver in the fog).
  const capW = () => (H < 320 ? nearFrac() * W : Math.min(nearFrac() * W, 0.6 * Math.min(W, H)));
  const capH = () => (H < 320 ? 0.85 : 0.55) * H;
  // The largest frame on the stage from distance D, against those limits (frames behind the eye don't count).
  // The hero (hq) always counts, and behind the eye it is too large (Infinity): on a
  // short stage a landscape hero used to drop out of the measure as the camera came
  // in, so nothing "counted" and the fit ran to its floor, inside the room (N1).
  function nearest(L, th, ph, D, Rn, hq) {
    const o = pose(th, ph);
    let m = 0;
    for (const q of L) {
      const v = view(q, o, D);
      if (v.depth < 60) { if (q === hq) return Infinity; continue; }
      const s = F / v.depth, w = q.w * s * Math.cos((v.x1 / Rn) * 0.28), hh = q.h * s;
      const x = W / 2 + v.x1 * s, y = H / 2 + v.y1 * s;
      // Any frame on the stage counts (a near one hanging in from an edge too).
      if (q !== hq && (x + w / 2 < 0 || x - w / 2 > W || y + hh / 2 < 0 || y - hh / 2 > H)) continue;
      m = Math.max(m, Math.max(w, hh) / capW(), hh / capH());
    }
    return m;
  }
  function layout(ps, th, ph, heroOf) {
    const n = ps.length, Rn = 560 + Math.sqrt(n) * 52;
    // A small set is hung shallow and shaped to the stage, so it reads as a wall of
    // photographs of one size rather than a few frames lost in a deep room.
    const small = n <= SMALL;
    // Drawn in close (the push-apart below opens it into a wall, keeping look-alikes together).
    const A = W / Math.max(1, H - FADE * 1.6), ax = small ? Math.sqrt(A / 1.82) : 1, az = small ? 0.3 : 1;
    const k = 1;
    const L = ps.map((p) => {
      const [ux, uy] = p.xy || [rnd(p, 1), rnd(p, 2)];
      const [w, hh] = sizeOf(p, p === heroOf);
      // Spread in depth: some hang near, the rest recede through the fog.
      return { p, w, h: hh, x: (ux - 0.5) * 2 * Rn * ax * k, y: ((uy - 0.5) * 1.1 * Rn * k) / ax, z: (rnd(p, 3) - 0.35) * 1.7 * Rn * az, rest: 0 };
    });
    // A small set: a wall in rows shaped to the stage, look-alikes together (rows by
    // the likeness map's y, left to right by its x), hung with a little depth.
    if (small && n > 1) {
      const G = 34, byY = L.slice().sort((a, b) => (a.p.xy?.[1] ?? 0.5) - (b.p.xy?.[1] ?? 0.5));
      let best = null;
      for (let r = 1; r <= n; r++) {
        const rows = Array.from({ length: r }, (_, i) => byY.slice(Math.round((i * n) / r), Math.round(((i + 1) * n) / r)).sort((a, b) => (a.p.xy?.[0] ?? 0.5) - (b.p.xy?.[0] ?? 0.5)));
        const rw = rows.map((row) => row.reduce((s, q) => s + q.w, 0) + G * (row.length - 1)), rh = rows.map((row) => Math.max(...row.map((q) => q.h)));
        const tw = Math.max(...rw), th2 = rh.reduce((s, x) => s + x, 0) + G * (r - 1);
        const score = Math.abs(Math.log(tw / th2 / A));
        if (!best || score < best.score) best = { score, rows, rw, rh, th: th2 };
      }
      let y = -best.th / 2;
      best.rows.forEach((row, i) => {
        let x = -best.rw[i] / 2;
        for (const q of row) { q.x = x + q.w / 2; q.y = y + best.rh[i] / 2; q.z = (rnd(q.p, 3) - 0.5) * 0.12 * Rn; x += q.w + G; }
        y += best.rh[i] + G;
      });
    }
    // Centre the room on whatever is showing.
    const mx = L.reduce((s, q) => s + q.x, 0) / n, my = L.reduce((s, q) => s + q.y, 0) / n, mz = L.reduce((s, q) => s + q.z, 0) / n;
    let spread = 0;
    for (const q of L) { q.x -= mx; q.y -= my; q.z -= mz; spread = Math.max(spread, Math.hypot(q.x, q.y, q.z)); }
    const hq = L.find((q) => q.p === heroOf) || null;
    if (hq) { hq.x = 0; hq.y = 0; hq.z = Math.min(...L.map((q) => q.z)) - Rn * 0.12; }
    let D = Math.max(Rn * 0.8, Math.min(Rn * 1.5, spread * 1.6 + 400));
    // A large room is entered close enough that its nearest frames read as photographs;
    // the rest is found by turning.
    const D0 = D;
    // Come in from far away and stop at the FIRST distance where the largest frame on the
    // stage would read too large (then refine between the last two steps). Closer in, the
    // measure can fall again (near frames pass the eye or the stage's edge), and a plain
    // bisection could settle there, inside the room with nothing on the stage (N1).
    const fit = () => {
      const too = (d) => nearest(L, th, ph, d, Rn, hq) > 1;
      let hi = Rn * 2.2;
      if (too(hi)) return hi;
      for (let d = hi * 0.94; d > Rn * 0.3; d *= 0.94) {
        if (too(d)) {
          let lo = d;
          for (let k = 0; k < 12; k++) { const mid = (lo + hi) / 2; if (too(mid)) lo = mid; else hi = mid; }
          return hi;
        }
        hi = d;
      }
      // Nothing ever read too large: keep the first estimate (never the floor, inside the room).
      return D0;
    };
    if (n > SMALL) D = fit();
    relax(L, th, ph, D, Rn, hq, !!hq);
    // The push-apart moves frames outward (the nearest can leave the stage): measure
    // again on the hung room and come closer until the nearest frame reads as asked.
    if (n > SMALL) {
      for (let pass = 0; pass < 2; pass++) {
        const D2 = fit();
        if (Math.abs(D2 - D) < D * 0.03) break;
        D = D2; relax(L, th, ph, D, Rn, hq, !!hq);
      }
      // Once more at the final distance, so nothing near tucks after the last move closer;
      // and if that brought a large frame in, step back and push apart again.
      relax(L, th, ph, D, Rn, hq, !!hq);
      for (let pass = 0; pass < 2 && nearest(L, th, ph, D, Rn, hq) > 1.15; pass++) { D = fit(); relax(L, th, ph, D, Rn, hq, !!hq); }
    }
    // A small set fills the stage exactly: a handful comes closer instead of floating
    // small in the middle, and a couple of dozen steps back until none is off the
    // edge (twice, as the distance changes the perspective the frames were spread for).
    if (n <= SMALL) {
      for (let pass = 0; pass < 2; pass++) {
        const e = extent(L, th, ph, D, Rn);
        if (e < 1.02 && e >= 0.98) break;
        let lo = e > 1 ? D : D * 0.25, hi = e > 1 ? D * 3 : D;
        for (let k = 0; k < 24; k++) { const mid = (lo + hi) / 2; if (extent(L, th, ph, mid, Rn) > 1) lo = mid; else hi = mid; }
        if (Math.abs(hi - D) < D * 0.02) break;
        D = hi;
        relax(L, th, ph, D, Rn, hq, !!hq);
      }
    }
    return { L, Rn, D };
  }

  // ---------- the frames, and how they move ----------
  // Each frame glides between where it was and where it is going (ease-out), and
  // its veil (the fog it sits in, beyond the room's own) eases with it.
  let R = 1, restD = 1, NEAR = 1, FAR = 1;
  let items = [], order = [], byNear = [], hero = null, cover = null;
  let theta = 0.2, phi = -0.06, camD = 1, target = 1, centringY = false;
  let hover = null, focused = null, dragging = false, moved = 0, lastX = 0, lastY = 0, captured = false, turnGlide = null;
  const ease = (k) => 1 - (1 - k) ** 3;
  const smooth = (k) => k * k * (3 - 2 * k);
  const easeIn = (k) => k * k * k;
  function aim(it, q, veil, { dur = DUR[3], vdur = dur, from = null, vfrom = null, at = now0() } = {}) {
    const f = from || it;
    it.fx = f.x; it.fy = f.y; it.fz = f.z; it.fw = it.w ?? q.w; it.fh = it.h ?? q.h;
    it.tx = q.x; it.ty = q.y; it.tz = q.z; it.tw = q.w; it.th = q.h;
    it.vf = vfrom ?? it.veil ?? 0; it.vt = veil;
    it.t0 = at; it.dur = dur; it.vdur = vdur;
  }
  function settle(it, q) {
    it.x = it.tx = q.x; it.y = it.ty = q.y; it.z = it.tz = q.z; it.w = it.tw = q.w; it.h = it.th = q.h;
    it.veil = it.vt = 0; it.t0 = null;
  }
  function step(it, now) {
    if (it.t0 == null) return false;
    const k = Math.min(1, Math.max(0, (now - it.t0) / it.dur)), kv = Math.min(1, Math.max(0, (now - it.t0) / it.vdur));
    // Leavers fall away (ease-in, --ease-in's shape); survivors move on the camera's sine; newcomers ease out.
    const e = it.leaving ? easeIn(k) : it.sine ? 0.5 - Math.cos(Math.PI * k) / 2 : ease(k), v = smooth(kv);
    it.x = it.fx + (it.tx - it.fx) * e; it.y = it.fy + (it.ty - it.fy) * e; it.z = it.fz + (it.tz - it.fz) * e;
    it.w = it.fw + (it.tw - it.fw) * e; it.h = it.fh + (it.th - it.fh) * e;
    it.veil = it.vf + (it.vt - it.vf) * v;
    if (k >= 1 && kv >= 1) { it.t0 = null; it.born = false; if (it.leaving) it.gone = true; }
    return true;
  }
  const button = (p) => h("button", { type: "button", class: "slab", "data-id": p.id, tabindex: "-1", "aria-label": ariaName(p), onclick: () => openViewer(p.id) });
  function adopt(L, animate) {
    const old = new Map(items.filter((it) => !it.gone).map((it) => [it.p.id, it]));
    const next = L.map((q) => {
      let it = old.get(q.p.id);
      if (it) {
        old.delete(q.p.id);
        it.leaving = false;
        if (animate) { aim(it, q, 0, { vdur: DUR[2] }); it.sine = true; } else { settle(it, q); it.sine = false; }
      } else {
        it = { p: q.p, el: button(q.p), sx: 0, sy: 0, depth: 0, s: 0, small: null, big: null, rest: 0 };
        // A newcomer comes out of the fog, from deeper in the room.
        if (animate) { it.born = true; aim(it, q, 0, { from: { x: q.x, y: q.y, z: q.z + R * 0.6 }, vfrom: 1 }); it.x = q.x; it.y = q.y; it.z = q.z + R * 0.6; it.w = q.w; it.h = q.h; it.veil = 1; }
        else settle(it, q);
      }
      it.rest = q.rest;
      return it;
    });
    // Those that leave sink back into the fog and go.
    const leavers = [...old.values()];
    for (const it of leavers) {
      it.leaving = true;
      if (!animate) { it.gone = true; continue; }
      // It recedes deep into the room and the fog of distance takes it (a photograph, never a dark slab), then goes.
      aim(it, { x: it.x, y: it.y, z: it.z + 0.6 * FAR, w: it.w, h: it.h }, 0, { dur: DUR[2], vdur: DUR[2] });
      if (it === hover) hover = null;
      if (it === focused) focused = null;
    }
    items = next.concat(leavers.filter((it) => !it.gone));
    order = items.slice();
    names.replaceChildren(...next.map((it) => h("li", {}, it.el)));
    byNear = next.slice().sort((a, b) => ((b === hero) - (a === hero)) || (a.rest - b.rest));
    cover = hero && !hero.leaving ? hero : next.find((it) => it.p === list[0]) || next[0] || null;
    NEAR = Math.min(R * 0.55, restD * 0.6); FAR = Math.max(R * 3.4, restD * 1.6);
  }

  // First hang: facing the hero (straight ahead, on the room's axis), else the
  // first frame of the order (by likeness: the middle of the map), turned to where it hangs.
  {
    if (!heroP && list.length) {
      const n = list.length, Rn = 560 + Math.sqrt(n) * 52;
      const raw = (p) => { const [ux, uy] = p.xy || [rnd(p, 1), rnd(p, 2)]; return [(ux - 0.5) * 2 * Rn, (rnd(p, 3) - 0.35) * 1.7 * Rn]; };
      const ms = list.map(raw), mx = ms.reduce((s, m) => s + m[0], 0) / n, mz = ms.reduce((s, m) => s + m[1], 0) / n;
      const [x0, z0] = raw(list[0]);
      theta = -Math.atan2(x0 - mx, -(z0 - mz));
    } else if (heroP) theta = 0;
    const { L, Rn, D } = layout(list, theta, phi, heroP);
    R = Rn; restD = D;
    adopt(L, false);
    hero = items.find((it) => it.p === heroP) || null;
    cover = hero || items.find((it) => it.p === list[0]) || items[0];
    byNear = items.slice().sort((a, b) => ((b === hero) - (a === hero)) || (a.rest - b.rest));
  }
  camD = target = restD;

  // Through the door you arrive facing the door's photograph exactly as the door
  // left it (cropped to fill the screen), and it un-crops into its place as the
  // room comes out of the fog round it: a match cut. Otherwise the room arrives
  // from further back, once the frames nearest the eye have loaded.
  // Through the door the camera is already where it rests; the door's photograph
  // (the match-cut layer, over everything) flies into its place, and the other
  // frames come out of the fog round it.
  const door = fromDoor && first && !!hero && !reduce.matches;
  const cut = door && doorCut && !doorCut.dead ? doorCut : null;
  if (cut) cut.claimed = true;
  let open = door ? 0 : 1, openAt = null, heroHidden = !!cut;
  if (!reduce.matches) {
    if (door) {
      camD = target = restD;
      for (const it of items) if (it !== hero) { it.vf = 1; it.vt = 0; it.veil = 1; it.fx = it.tx = it.x; it.fy = it.ty = it.y; it.fz = it.tz = it.z; it.fw = it.tw = it.w; it.fh = it.th = it.h; it.t0 = Infinity; it.dur = it.vdur = DUR[3]; }
    } else if (deep) camD = target = restD;
    else camD = target = restD * (first ? 2.8 : 1.4);
  }
  // The hero's small file first (the hallway has it already, decoded), then the larger one over it.
  if (hero) { hero.small = picture(hero.p, "s", true); hero.big = picture(hero.p, "m", door); bigCount++; }
  byNear.slice(0, 40).forEach((it) => (it.small = it.small || picture(it.p, "s")));
  const t0 = now0();
  const heroUp = () => !!(hero && (hero.small?.ok || hero.big?.ok));
  // Through the door the room opens as soon as the cut is up (or known not to be coming).
  const ready = () => (door ? false : (!hero || heroUp()) && (loaded >= Math.min(40, items.length) || now0() - t0 > DUR[4]));
  function arrive() {
    if (arrived) return;
    arrived = true;
    target = restD;
    if (door) {
      openAt = now0();
      // The room's other frames come up as the door's photograph lands: each once its
      // picture is decoded (never an empty mount), mount and picture together over d2,
      // the nearest to the photograph first (0-200 ms later for the farthest).
      placeAll();
      const hx = hero.sx ?? W / 2, hy = hero.sy ?? H / 2, diag = Math.hypot(W, H) / 2 || 1;
      for (const it of items) if (it !== hero && it.t0 === Infinity) { it.doorAt = openAt + (cut ? DUR[3] - DUR[2] : 0) + 200 * Math.min(1, Math.hypot((it.sx ?? hx) - hx, (it.sy ?? hy) - hy) / diag); it.born = false; }
    }
    byNear.slice(40).forEach((it) => (it.small = it.small || picture(it.p, "s")));
    // The four nearest will be shown large: their sharp files are asked for now, not when first drawn.
    placeAll();
    for (const it of byNear.slice(0, 4)) if (!it.big && it.s && Math.max(it.w * it.s * (it.turn || 1), it.h * it.s) * dpr > 1.1 * 480 && bigCount < 12) { it.big = picture(it.p, "m"); bigCount++; }
    wake();
  }
  if (door) {
    const go = (up) => requestAnimationFrame(() => {
      if (!field.isConnected) return;
      arrive();
      // The hero's place is known once a frame has been worked out (the tick above).
      if (up && cut) placeAll();
      if (up && cut && hero.s) cut.fly(rectOf(hero), () => {
        // The pictures the door's layer decoded become the hero's own: the same sharpness, no swap.
        for (const [k, im] of Object.entries(cut.pic || {})) { const own = k === "m" ? hero.big : hero.small; if (!own?.ok) { im.ok = true; im.t = 0; im.okAt = now0(); if (k === "m") hero.big = im; else hero.small = im; } }
        heroHidden = false; open = 1; wake();
      });
      else { cut?.drop(); heroHidden = false; open = 1; wake(); }
    });
    if (cut) cut.ready.then(go); else go(false);
  }
  const arriveTimer = setTimeout(() => { if (!arrived) { heroHidden = false; open = 1; cut?.drop(); arrive(); } }, DUR[4] + (door ? DUR[3] : 0));

  const ro = new ResizeObserver(() => { size(); kick(); });
  ro.observe(field);
  // Soft shadow: a rectangle with a smooth falloff, worked out pixel by pixel once
  // (no canvas filter, which iOS Safari ignores), then stretched under the near frames.
  const shadow = document.createElement("canvas");
  shadow.width = shadow.height = 64;
  {
    const g = shadow.getContext("2d"), id = g.createImageData(64, 64);
    const fall = (u) => { const d = Math.max(0, Math.abs(u - 0.5) - 0.18) / 0.32; const t = Math.max(0, 1 - d); return t * t * (3 - 2 * t); };
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) id.data[(y * 64 + x) * 4 + 3] = Math.round(255 * 0.55 * fall((x + 0.5) / 64) * fall((y + 0.5) / 64));
    g.putImageData(id, 0, 0);
  }
  // Shadows rest only on near frames, and are left out while the room moves
  // under a finger (107 large blits a frame halved the frame rate on phones).
  let shadowA = 0, revealed = false, still = true, wasBusy = true;
  let lightCol = "";
  const readLight = () => { lightCol = `rgb(${getComputedStyle(document.documentElement).getPropertyValue("--light-rgb").trim().split(/\s+/).join(",")})`; };
  readLight();
  let lightDirty = false;
  function project(it, th, ph) { return view(it, pose(th, ph), camD); }
  // Where every frame falls on the screen now (also asked for while the room is covered and not drawing).
  function placeAll() {
    for (const it of items) {
      const { x1, y1, depth } = project(it, theta, phi);
      it.depth = depth;
      if (depth < 60) { it.s = 0; continue; }
      const s = F / depth;
      it.sx = W / 2 + x1 * s; it.sy = H / 2 + y1 * s; it.s = s;
      it.turn = Math.cos((x1 / R) * 0.28);
      it.fog = Math.min(1, Math.max(0, (depth - camD * 0.55) / (camD * 1.5)));
    }
  }
  function draw(now) {
    let busy = false;
    for (const it of items) if (step(it, now)) busy = true;
    if (items.some((it) => it.gone)) { items = items.filter((it) => !it.gone); order = order.filter((it) => !it.gone); }
    const settledRoom = arrived && Math.abs(target - camD) < 2;
    const allowed = settledRoom || revealed ? null : new Set(byNear.slice(0, 40));
    // Once the room is in, the frames further back come out of the fog (they were not drawn while it came in).
    if (settledRoom && !revealed) {
      revealed = true;
      for (const it of byNear.slice(40)) if (it.t0 == null && !it.leaving) { aim(it, { x: it.x, y: it.y, z: it.z, w: it.w, h: it.h }, 0, { vfrom: 1, at: now }); it.born = true; }
      busy = true;
    }
    placeAll();
    // Far to near; whatever is hovered or focused comes to the front.
    const front = (it) => (it === hover || it === focused) + 0;
    order.sort((a, b) => (front(a) - front(b)) || (b.depth - a.depth));
    // The forty nearest are seen through thin fog at most; only the deep room goes dark.
    // On a phone on its side (a stage under 320 px) the 24 nearest are clearer still.
    const thin = new Set(), clear = new Set(), short = H < 320;
    for (let i = order.length - 1; i >= 0 && thin.size < 40; i--) if (order[i].s && !order[i].leaving) { thin.add(order[i]); if (short && clear.size < 24) clear.add(order[i]); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, W, H);
    // Full-quality scaling once the room rests; a cheaper one while it moves (low-end phones).
    ctx.imageSmoothingQuality = still ? "high" : "low";
    for (const it of order) {
      if (!it.s) continue;
      // The door's photograph is the match-cut layer until it lands here.
      if (it === hero && heroHidden) continue;
      // Through the door, a frame waits unseen (not a dark slab, and no cost under the
      // layer) until it is due and its picture is decoded; then it fades up whole.
      if (it.t0 === Infinity) {
        if (it.doorAt != null && now >= it.doorAt && (it.small?.ok || it.small?.bad || now > it.doorAt + 1500)) { it.t0 = now; it.dur = it.vdur = DUR[2]; it.vf = 0.35; it.veil = 0.35; it.fadeIn = true; }
        else { if (it.doorAt != null || !arrived) busy = true; continue; }
      }
      // While the room comes in, only the frames nearest the eye are drawn (low-end phones).
      if (allowed && !allowed.has(it) && it !== hero) continue;
      const w = it.w * it.s * it.turn, hh = it.h * it.s;
      const x = it.sx - w / 2, y = it.sy - hh / 2;
      if (x > W || y > H || x + w < 0 || y + hh < 0) continue;
      const lit = (it === hover || it === focused) && !it.leaving;
      // The fog: a neutral black veil over an opaque frame.
      const fogA = lit ? 0 : Math.min(clear.has(it) ? 0.3 : thin.has(it) ? 0.6 : 0.82, it.fog * 0.82);
      const veil = 1 - (1 - fogA) * (1 - (it.veil || 0));
      // Fog itself may thin: a frame that has sunk wholly into it fades out as fog, and a
      // newcomer's fog gathers before its photograph shows. The photograph is never see-through.
      let solid = 1;
      if (it.t0 != null && it.t0 !== Infinity) {
        const age = now - it.t0;
        if (it.leaving) solid = 1;
        else if (it.born) solid = Math.min(1, Math.max(0, age / DUR[1]));
      }
      if (solid <= 0.003) continue;
      // Fading up through the door: the whole frame (mount and picture) at once, eased.
      const up = it.fadeIn ? (it.t0 == null ? (it.fadeIn = false, 1) : ease(Math.min(1, Math.max(0, (now - it.t0) / DUR[2])))) : 1;
      if (up < 1) busy = true;
      ctx.globalAlpha = up;
      if (veil > 0.995) { ctx.globalAlpha = (solid) * up; ctx.fillStyle = `rgb(${FOG_RGB})`; ctx.fillRect(x, y, w, hh); ctx.globalAlpha = up; continue; }
      if (solid < 1) {
        // Only ever under a veil of 90% or more: draw the fogged frame as fog.
        ctx.globalAlpha = (solid) * up; ctx.fillStyle = `rgb(${FOG_RGB})`; ctx.fillRect(x, y, w, hh); ctx.globalAlpha = up;
        busy = true; continue;
      }
      // Big on screen: swap in the larger file, keeping only a handful decoded.
      // Once the small file would be stretched (by a tenth or more) on this screen.
      if (!it.big && it.small?.ok && Math.max(w, hh) * dpr > 1.1 * Math.max(it.small.naturalWidth, it.small.naturalHeight) && bigCount < 12) { it.big = picture(it.p, "m"); bigCount++; }
      if (!it.small && arrived) it.small = picture(it.p, "s");
      const fa = (im) => (im?.ok ? Math.min(1, (now - im.t) / DUR[2]) : 0);
      const fs = fa(it.small), fb = fa(it.big);
      if (shadowA > 0.01 && settledRoom && (lit || it.fog < 0.35) && veil < 0.5) { ctx.globalAlpha = (shadowA * (1 - veil)) * up; ctx.drawImage(shadow, x - w * 0.3, y - hh * 0.18, w * 1.6, hh * 1.6); ctx.globalAlpha = up; }
      // Before its picture arrives a frame is a dark, neutral slide mount holding the photo's average colour.
      if (fs < 1 && fb < 1) {
        ctx.fillStyle = MOUNT; ctx.fillRect(x, y, w, hh);
        const i = Math.min(w, hh) * 0.08;
        ctx.globalAlpha = (0.25) * up; ctx.fillStyle = it.p.avg || "#444"; ctx.fillRect(x + i, y + i, w - 2 * i, hh - 2 * i); ctx.globalAlpha = up;
      }
      if (fs > 0) { ctx.globalAlpha = (fs) * up; ctx.drawImage(it.small, x, y, w, hh); }
      if (fb > 0) { ctx.globalAlpha = (fb) * up; ctx.drawImage(it.big, x, y, w, hh); }
      ctx.globalAlpha = up;
      if ((fs > 0 && fs < 1) || (fb > 0 && fb < 1)) busy = true;
      if (veil > 0.003) { ctx.fillStyle = `rgba(${FOG_RGB},${veil})`; ctx.fillRect(x, y, w, hh); }
      // The mount's faint edge only where it can be seen (deep in the fog it was a third of
      // the room's drawing time on a software canvas, for a line no one could see).
      if (lit || (veil < 0.6 && w > 20)) {
        ctx.lineWidth = lit ? 3 : 1;
        ctx.strokeStyle = lit ? lightCol : `rgba(255,255,255,${0.1 * (1 - veil)})`;
        ctx.strokeRect(x - (lit ? 1.5 : 0.5), y - (lit ? 1.5 : 0.5), w + (lit ? 3 : 1), hh + (lit ? 3 : 1));
      }
    }
    // Frames darken into the fog under the bars instead of being cut off by them.
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-atop";
    ctx.fillStyle = fadeTop; ctx.fillRect(0, 0, W, FADE);
    ctx.fillStyle = fadeBottom; ctx.fillRect(0, H - FADE, W, FADE);
    ctx.globalCompositeOperation = "source-over";
    return busy;
  }
  function tick(now) {
    raf = 0;
    // Under the viewer or the slideshow the room isn't seen: it stops drawing (on a 3x
    // phone it cost every viewer frame double) and picks up where it was when uncovered.
    if (covered()) { last = null; return; }
    const dt = last == null ? 1 / 60 : Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    let moving = false;
    camD += (target - camD) * Math.min(1, dt * 3.2);
    if (Math.abs(target - camD) > 1) moving = true;
    if (turnGlide && !dragging) {
      const k = Math.min(1, (now - turnGlide.t0) / turnGlide.dur);
      theta = turnGlide.from + (turnGlide.to - turnGlide.from) * (0.5 - Math.cos(Math.PI * k) / 2);
      if (k >= 1) turnGlide = null;
      moving = true;
    } else if (!dragging) { theta += vx; vx *= 0.93; if (Math.abs(vx) > 0.0002) moving = true; }
    // Shadows out while a finger turns or pinches the room (or it coasts), back once it settles.
    const busy = (dragging && captured) || pinch0 > 0 || Math.abs(vx) > 0.002 || !arrived;
    const hand = (dragging && captured) || pinch0 > 0 || Math.abs(vx) > 0.002;
    if (hand !== moved2x && (window.devicePixelRatio || 1) > 2) { moved2x = hand; size(); }
    const sa = busy ? 0 : Math.min(1, shadowA + dt * 4);
    if (sa !== shadowA) { shadowA = sa; moving = true; }
    // Keep the focused frame in the middle band of the screen.
    if (focused && !dragging && focused.s) {
      const sy = focused.sy;
      if (sy < H * 0.2 || sy > H * 0.8) centringY = true;
      if (centringY) {
        if (Math.abs(sy - H / 2) < H * 0.12) centringY = false;
        else {
          const p2 = project(focused, theta, phi + 0.01);
          const sy2 = H / 2 + p2.y1 * (F / Math.max(60, p2.depth));
          const d = (sy2 - sy) / 0.01;
          if (Math.abs(d) > 1) {
            const stp = Math.max(-0.03, Math.min(0.03, ((H / 2 - sy) / d) * Math.min(1, dt * 5)));
            const np = Math.max(-0.6, Math.min(0.6, phi + stp));
            if (np === phi) centringY = false;
            phi = np; moving = true;
          } else centringY = false;
        }
      }
    }
    // Left alone, the room sways a little, like air moving through it.
    const idle = now - idleSince;
    if (!reduce.matches && arrived && !dragging && !hover && !focused && idle > 2500 && idle < 24000) {
      // ±0.018 rad: enough to feel the air, too little for near frames to cross by parallax.
      theta += 0.018 * 0.45 * Math.cos(((idle - 2500) / 1000) * 0.45) * dt;
      moving = true;
    }
    if (lightDirty) { lightDirty = false; readLight(); }
    still = !(moving || dragging || wasBusy);
    const animating = draw(now);
    wasBusy = animating;
    if ((moving || dragging || animating) && !document.hidden) raf = requestAnimationFrame(tick);
    // The last frame of a movement is drawn again at full quality.
    else if (!still && !document.hidden) { wasBusy = false; raf = requestAnimationFrame(tick); }
    // The run is over: the next one starts from a 60th of a second.
    if (!raf) last = null;
  }
  // A new run of frames starts from a 60th of a second (never a time read before the frame's own).
  function kick() { if (!raf && !covered()) raf = requestAnimationFrame(tick); }
  function wake() { idleSince = now0(); kick(); }
  const onUncover = () => wake();
  window.addEventListener("archive-uncover", onUncover);
  wake();
  // The frontmost frame under a point.
  function hit(cx, cy) {
    const r = canvas.getBoundingClientRect();
    const px = cx - r.left, py = cy - r.top;
    for (let i = order.length - 1; i >= 0; i--) {
      const it = order[i];
      if (!it.s || it.leaving || (it.veil || 0) > 0.8) continue;
      const w = it.w * it.s * it.turn, hh = it.h * it.s;
      if (Math.abs(px - it.sx) <= w / 2 && Math.abs(py - it.sy) <= hh / 2) return it;
    }
    return null;
  }
  const rectOf = (it) => {
    const r = canvas.getBoundingClientRect(), w = it.w * it.s * it.turn, hh = it.h * it.s, left = r.left + it.sx - w / 2, top = r.top + it.sy - hh / 2;
    return { left, top, width: w, height: hh, right: left + w, bottom: top + hh };
  };
  // How much of a frame's width is on the stage (0-1). Turning only moves frames
  // sideways; a frame low or high on the stage is brought in by the pitch (centringY).
  const inView = (it) => {
    if (!it.s) return 0;
    const w = it.w * it.s * it.turn;
    return Math.max(0, Math.min(W, it.sx + w / 2) - Math.max(0, it.sx - w / 2)) / Math.max(1, w);
  };
  // Pointer: a press that doesn't travel is a click on the frame under it.
  const touches = new Map(); let pinch0 = 0, target0 = target;
  field.addEventListener("pointerdown", (e) => {
    touches.set(e.pointerId, e);
    if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch0 = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); target0 = target; }
    dragging = true; moved = 0; captured = false; lastX = e.clientX; lastY = e.clientY; vx = 0; turnGlide = null; centringY = false; wake();
  });
  field.addEventListener("pointermove", (e) => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, e);
    if (touches.size === 2 && pinch0) {
      const [a, b] = [...touches.values()];
      target = Math.max(NEAR, Math.min(FAR, target0 * (pinch0 / Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))));
      moved = 99; wake(); return;
    }
    if (!dragging) {
      const nh = e.pointerType === "mouse" ? hit(e.clientX, e.clientY) : null;
      field.classList.toggle("is-over", !!nh);
      if (nh !== hover) { hover = nh; wake(); }
      return;
    }
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 6 && !captured) { field.setPointerCapture(e.pointerId); captured = true; field.classList.add("is-dragging"); }
    if (captured) { theta += dx * 0.004; vx = dx * 0.004; phi = Math.max(-0.6, Math.min(0.6, phi + dy * 0.003)); }
    lastX = e.clientX; lastY = e.clientY; wake();
  });
  const up = (e) => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch0 = 0;
    if (touches.size) return;
    dragging = false; field.classList.remove("is-dragging");
    wake();
  };
  // Open on click, not pointerup: a viewer opened on pointerup would receive
  // the tap's click and close again.
  field.addEventListener("click", (e) => {
    if (e.target !== canvas || moved > 6) return;
    const it = hit(e.clientX, e.clientY);
    // One rule everywhere: a tap or a click opens the photograph (a mouse gets the hover first).
    if (it) openViewer(it.p.id, { from: rectOf(it) });
  });
  field.addEventListener("pointerup", up);
  field.addEventListener("pointercancel", up);
  field.addEventListener("pointerleave", () => { field.classList.remove("is-over"); if (hover) { hover = null; wake(); } });
  field.addEventListener("wheel", (e) => {
    e.preventDefault();
    target = Math.max(NEAR, Math.min(FAR, target * Math.exp(e.deltaY * 0.0012)));
    wake();
  }, { passive: false });
  // Keyboard: one tab stop; arrows move to the nearest frame in that direction.
  function focusItem(it, turn = true) {
    focused = it;
    if (it) {
      driftLast = it.p.id;
      $("#announce").textContent = ariaName(it.p);
      if (turn) faceItem(it);
      centringY = it.s ? it.sy < H * 0.2 || it.sy > H * 0.8 : true;
    }
    wake();
  }
  // Turn to face a frame: one glide along a sine over d3, never a shove that
  // overshoots (the room used to swing past and leave the photograph off the edge).
  function faceItem(it) {
    const want = -Math.atan2(it.x, -it.z);
    const d = ((want - theta + Math.PI * 3) % (2 * Math.PI)) - Math.PI;
    vx = 0;
    if (Math.abs(d) < 0.002) { turnGlide = null; return; }
    if (reduce.matches) { theta += d; turnGlide = null; return; }
    turnGlide = { from: theta, to: theta + d, t0: now0(), dur: DUR[3] };
  }
  const live = () => items.filter((it) => !it.leaving);
  const find = (id) => (id ? live().find((it) => it.p.id === id) : null);
  field.addEventListener("focus", (e) => {
    if (e.target !== field || focused || !field.matches(":focus-visible")) return;
    const back = find(driftRestore) || find(driftLast);
    driftRestore = null;
    focusItem(back || cover);
  });
  field.addEventListener("blur", () => focusItem(null));
  // After the viewer: face the last photograph seen there.
  // A frame that is at least half on the stage stays where it is (the viewer flew
  // back into it there); otherwise the room glides round until it is in the middle.
  field._restore = (id) => { const it = find(id); if (!it) return; driftLast = id; driftRestore = id; focusItem(it, inView(it) < 0.5); };
  // Where a photograph is drawn now (for the viewer's flight back into it).
  field._rectOf = (id) => { const it = find(id); if (it && covered()) placeAll(); return it && it.s ? rectOf(it) : null; };
  // Where the frames are drawn (page coordinates, far to near), for tests; read-only.
  field._frames = () => order.filter((it) => it.s && !it.leaving).map((it) => { const r = rectOf(it); return { id: it.p.id, x: r.left, y: r.top, w: r.width, h: r.height, veil: it.veil || 0, fog: it.fog, pic: !!(it.small?.ok || it.big?.ok), big: !!it.big?.ok, waiting: it.t0 === Infinity || (it === hero && heroHidden) }; });
  field._state = () => ({ camD, target, restD, theta, phi, n: live().length, leaving: items.length - live().length, arrived, open, t0: Math.round(t0), openAt: openAt && Math.round(openAt), heroAt: hero?.small?.ok ? Math.round(hero.small.okAt || 0) : null });
  field.addEventListener("keydown", (e) => {
    if (e.target !== field) return;
    const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (e.key === "Enter" && focused) { e.preventDefault(); openViewer(focused.p.id, { from: focused.s ? rectOf(focused) : null }); return; }
    if (e.key === "+" || e.key === "=") { target = Math.max(NEAR, target * 0.8); wake(); return; }
    if (e.key === "-") { target = Math.min(FAR, target * 1.25); wake(); return; }
    const d = dirs[e.key];
    if (!d) return;
    e.preventDefault();
    if (!focused) { focusItem(find(driftLast) || cover); return; }
    let best = null, bs = Infinity;
    for (const it of live()) {
      if (it === focused || !it.s) continue;
      const dx = it.sx - focused.sx, dy = it.sy - focused.sy;
      const along = dx * d[0] + dy * d[1];
      if (along <= 4) continue;
      const score = along + Math.abs(dx * d[1] + dy * d[0]) * 2;
      if (score < bs) { bs = score; best = it; }
    }
    if (best) focusItem(best);
  });
  // A new set (a filter, a search, Back): the room changes in place. The camera
  // keeps its heading; the frames are hung again for it and glide there.
  function relist() {
    if (!list.length) return;
    if (hero) { hero = null; open = 1; openAt = null; heroHidden = false; }
    const { L, Rn, D } = layout(list, theta, phi, null);
    R = Rn; restD = D;
    adopt(L, !reduce.matches);
    arrived = true; revealed = true;
    target = restD;
    for (const it of byNear.slice(0, 40)) it.small = it.small || picture(it.p, "s");
    if (focused && focused.leaving) focused = null;
    wake();
  }
  const onVis = () => { if (!document.hidden) kick(); };
  // The dial fires this up to 120 times a second while it is dragged: note it, read the colours once per frame.
  const onKelvin = () => { lightDirty = true; kick(); };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("kelvin", onKelvin);
  return {
    relist,
    teardown: () => {
      cancelAnimationFrame(raf); ro.disconnect(); clearTimeout(arriveTimer);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("kelvin", onKelvin);
      window.removeEventListener("archive-uncover", onUncover);
      for (const im of keepPics.values()) im.src = "";
      keepPics.clear();
      const keep = new Set(byNear.slice(0, 40).map((it) => it.small).filter((im) => im?.ok));
      for (const [k, im] of cache) { if (keep.has(im)) { im.onload = null; keepPics.set(k, im); } else { im.onload = null; im.src = ""; } }
      cache.clear();
      canvas.width = canvas.height = 0;
    },
  };
}

// ---------- justified rows ----------
// Every item in a row shares one height and the row runs edge to edge; a row is
// closed as soon as its height would drop under the target, so heights stay near
// it. The last row keeps the target height and sits left. Sets each item's width
// (its height follows its aspect ratio, --ar); nothing is ever cropped.
function justify(els, width, rowH, gap, grow = 1.6) {
  let row = [], sum = 0;
  const close = (last) => {
    if (!row.length) return;
    const free = width - gap * (row.length - 1);
    let hh = free / sum;
    if (last && hh > rowH) hh = rowH;
    hh = Math.min(hh, rowH * grow);
    for (const [el, ar] of row) el.style.width = `${Math.floor(ar * hh * 100) / 100}px`;
    row = []; sum = 0;
  };
  for (const el of els) {
    const ar = parseFloat(el.style.getPropertyValue("--ar")) || 1.5;
    const without = row.length ? (width - gap * (row.length - 1)) / sum : Infinity;
    const withIt = (width - gap * row.length) / (sum + ar);
    // Break before this one when the row without it is nearer the target height than with it.
    if (withIt <= rowH && row.length && without <= rowH * grow && without - rowH < rowH - withIt) { close(false); row.push([el, ar]); sum = ar; continue; }
    row.push([el, ar]); sum += ar;
    if (withIt <= rowH) close(false);
  }
  close(true);
}

// ---------- view: index (a light table) ----------
// Slides in justified rows: every slide in a row shares one height, and its
// date sits right under it.
function renderIndex() {
  const table = h("div", { class: "lighttable" });
  const grid = h("ol", { class: "index" });
  table.append(grid);
  stage.append(table);
  let shown = 0;
  // The slides' height on this screen, so a sharp screen gets the larger file where the small one would be upscaled.
  const row = parseFloat(getComputedStyle(grid).getPropertyValue("--row")) || 210;
  const more = () => {
    for (const p of list.slice(shown, shown + 96)) {
      const r = ratio(p);
      grid.append(h("li", { style: `--ar:${r.toFixed(3)}` },
        h("button", { type: "button", class: "mount", "data-id": p.id, "aria-label": ariaName(p), onclick: () => openViewer(p.id) },
          h("span", { class: "slide", style: `--avg:${p.avg || "#0e0e0e"}` }, img(p, "s", { srcset: srcsetOf(p, false), sizes: `${Math.round(r * row)}px` })),
          h("span", { class: "mount-label", "aria-hidden": "true", text: isFilm(p) ? "film" : shortDate(p) || label(p) }))));
    }
    shown = Math.min(list.length, shown + 96);
    sentinel.hidden = shown >= list.length;
    pack();
  };
  // Rows edge to edge. A handful of results is set larger, so a few slides never sit tiny on a big table.
  const pack = () => {
    const cs = getComputedStyle(grid), width = grid.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    if (width <= 0) return;
    const gap = parseFloat(cs.columnGap) || 20;
    const few = list.length <= 6 ? Math.min(row * 2, Math.max(row, (stage.clientHeight || innerHeight) / 2)) : row;
    const lis = [...grid.children];
    justify(lis, Math.floor(width) - 1, few, gap, list.length <= 6 ? 1.4 : 1.6);
    // Each slide asks for the file its laid-out width needs on this screen.
    // Off-screen slides skip layout and paint (one long table was one huge layer on phones);
    // each keeps its real size, so the page never jumps.
    const lab = lis[0]?.querySelector(".mount-label"), labH = lab && getComputedStyle(lab).display !== "none" ? lab.offsetHeight + parseFloat(getComputedStyle(lab).marginTop) : 0;
    for (const li of lis) {
      const w = parseFloat(li.style.width) || row, ar = parseFloat(li.style.getPropertyValue("--ar")) || 1.5;
      li.style.containIntrinsicSize = `auto ${Math.round(w)}px auto ${Math.round(w / ar + labH)}px`;
      const im = li.querySelector("img"); if (im) im.sizes = `${Math.ceil(w)}px`;
    }
  };
  const sentinel = h("button", { type: "button", class: "key key-text load-more", onclick: more }, h("span", { text: "more" }));
  table.append(sentinel);
  more();
  const io = new IntersectionObserver((e) => { if (e[0].isIntersecting && !sentinel.hidden) more(); }, { rootMargin: "900px" });
  io.observe(sentinel);
  let lastW = 0;
  const ro = new ResizeObserver(() => { if (grid.clientWidth !== lastW) { lastW = grid.clientWidth; pack(); } });
  ro.observe(grid);
  return () => { io.disconnect(); ro.disconnect(); };
}

// ---------- view: colour ----------
// A filter wheel, like the colour head of an enlarger: a ring of gels round a
// plate. The photographs sit on the plate by colour (round) and lightness (dark
// inside, light outside); a dozen black-and-white ones fill the hub. Every hue
// has the same share of the ring (a gel, not a pie chart); how many photographs
// it holds is a row of ticks on the steel inside it, like the ruler of the K dial.
// Turn the ring, or tap a gel, to bring a colour into the gate: that colour's
// photographs come out on the strip beside it, dark to light. Turning the wheel
// is the colour filter, so the rail and the other views follow it. Tapping a
// photograph opens it. The colours and the lightness are measured from the pixels.
const GELS = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"];
// Where each family sits in the manifest's hue (for ordering frames within a gel).
const GEL_HUE = { red: 0, orange: 30, yellow: 55, green: 120, cyan: 185, blue: 225, purple: 275, pink: 320 };
const NEUTRALS = [BW, "grey", "black", "white"];
// The gels a photograph sits under: each of its colour families (a frame with two
// strong colours sits under both), or the hub for black and white. A muted frame
// (almost no colour) has no gel, so it is not on the wheel.
function gelsOf(p) {
  if (neutral(p)) return [BW];
  const g = p._fams.filter((f) => GELS.includes(f));
  if (g.length || p.muted || p._fams.length) return g;
  if (p.hue == null) return [];
  const u = p.hue;
  return [u < 15 || u >= 345 ? "red" : u < 45 ? "orange" : u < 70 ? "yellow" : u < 160 ? "green" : u < 200 ? "cyan" : u < 255 ? "blue" : u < 295 ? "purple" : "pink"];
}
const wrap180 = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
const HUB_MAX = 12;
// Phones and tablets held upright: the wheel spans the screen, gate at the bottom.
const mqUpright = window.matchMedia("(max-width: 900px) and (min-height: 501px)");
// Phones on their side: the wheel takes the full height, the strip the rest of the width.
const mqShort = window.matchMedia("(max-width: 900px) and (max-height: 500px), (max-height: 500px) and (pointer: coarse)");
function renderSpectrum() {
  const box = h("div", { class: "dial-box" });
  const canvas = h("canvas", { class: "dial-canvas", "aria-hidden": "true" });
  const dial = h("div", { class: "dial", tabindex: "0", role: "slider", "aria-label": "Colour wheel" }, canvas);
  // The plate (the photographs and the hub) lets a finger scroll the view up and
  // down; only the ring turns the wheel. A tap on the plate still opens a photograph.
  // It sits beside the dial, not in it: touch-action is the intersection with every
  // ancestor, and the dial's own is none.
  const inner = h("div", { class: "dial-inner", "aria-hidden": "true" });
  box.append(dial, inner);
  const strip = h("div", { class: "hue-strip" });
  const wrap = h("div", { class: "spectrum" }, box, strip);
  stage.append(wrap);
  const ctx = canvas.getContext("2d");
  const pool = listSkipping("colour");

  // The gels: every hue the same share of the ring. Counted over every photograph,
  // so the wheel keeps its shape under filters.
  const total = new Map(GELS.map((g) => [g, 0]));
  let hubAll = 0;
  for (const p of all) for (const g of gelsOf(p)) { if (g === BW) hubAll++; else total.set(g, total.get(g) + 1); }
  // Every gel keeps its equal share of the ring; one that holds nothing stays dark and can't be chosen.
  const present = GELS;
  const span0 = 360 / present.length;
  const sectors = present.map((g, i) => ({ g, a0: i * span0 - span0 / 2, a1: i * span0 + span0 / 2, mid: i * span0, n: 0 }));
  const neutralFams = NEUTRALS.filter((f) => all.some((p) => family(p) === f));
  // Each colour's photographs, dark to light: the strip's order and the viewer's.
  const setOf = new Map([BW, ...GELS].map((g) => [g, pool.filter((p) => gelsOf(p).includes(g)).sort((a, b) => lightness(a) - lightness(b))]));
  // A muted frame (almost no colour) belongs to no gel; it is only placed on the plate
  // where its faint colour leans, never lit with that gel, never counted in it.
  const mutedOf = new Map(GELS.map((g) => [g, pool.filter((p) => !gelsOf(p).length && lc(p.lean) === g)]));
  const runOf = new Map(GELS.map((g) => [g, setOf.get(g).concat(mutedOf.get(g)).sort((a, b) => lightness(a) - lightness(b))]));
  const onWheelN = pool.filter((p) => gelsOf(p).length || GELS.includes(lc(p.lean))).length;

  // Where each photograph sits, in fractions of the wheel's radius. The ring's
  // inner edge (GEL0) follows its width in pixels: 18 on a desktop, 14 on a phone.
  const HUB = 0.37, BAND0 = 0.43, BAND1 = 0.79, GEL1 = 0.97;
  let GEL0 = 0.89;
  const tiles = [];
  for (const s of sectors) {
    const ps = runOf.get(s.g), members = new Set(setOf.get(s.g));
    s.n = members.size;
    s.total = total.get(s.g);
    if (!ps.length) continue;
    const gap = Math.min(3, (s.a1 - s.a0) * 0.12);
    const span = ((s.a1 - s.a0 - gap) * Math.PI) / 180, D = BAND1 - BAND0, A = span * (BAND0 + BAND1) / 2;
    let rows = Math.max(1, Math.min(ps.length, Math.round(Math.sqrt((ps.length * D) / A))));
    const per = Math.ceil(ps.length / rows);
    rows = Math.ceil(ps.length / per);
    for (let r = 0; r < rows; r++) {
      const row = ps.slice(r * per, (r + 1) * per).sort((a, b) => wrap180((a.hue || 0) - GEL_HUE[s.g]) - wrap180((b.hue || 0) - GEL_HUE[s.g]));
      const rr = BAND0 + (D * (r + 0.5)) / rows;
      const size = Math.min((span * rr) / per, D / rows) * 0.9;
      row.forEach((p, i) => tiles.push({ p, g: s.g, muted: !members.has(p), a: s.a0 + gap / 2 + ((s.a1 - s.a0 - gap) * (i + 0.5 + (per - row.length) / 2)) / per, r: rr, size }));
    }
  }
  // A lone frame in a gel must not dwarf the rest (it is the least representative): at most 1.6 x the median tile.
  {
    const sz = tiles.map((t) => t.size).sort((a, b) => a - b), med = sz[Math.floor(sz.length / 2)] || 0;
    if (med) for (const t of tiles) t.size = Math.min(t.size, med * 1.6);
  }
  // The hub holds at most a dozen, spread from light to dark, large enough to read;
  // the rest come out on the strip when black and white is chosen.
  const bwAll = setOf.get(BW).slice().reverse();
  const hubPs = bwAll.length <= HUB_MAX ? bwAll : Array.from({ length: HUB_MAX }, (_, i) => bwAll[Math.round((i * (bwAll.length - 1)) / (HUB_MAX - 1))]);
  // Laid out as a tidy cross of squares (a 4 x 4 grid without its corners), filled from the middle.
  {
    const cellR = (HUB - 0.03) / Math.sqrt(5);
    const slots = [];
    for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 4; gx++) {
      if ((gx === 0 || gx === 3) && (gy === 0 || gy === 3)) continue;
      slots.push([(gx - 1.5) * cellR, (gy - 1.5) * cellR]);
    }
    slots.sort((a, b) => Math.hypot(...a) - Math.hypot(...b) || Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]));
    hubPs.forEach((p, i) => {
      const [x, y] = slots[i];
      tiles.push({ p, g: BW, a: (Math.atan2(x, -y) * 180) / Math.PI, r: Math.hypot(x, y), size: cellR * 0.9 });
    });
  }

  // ---------- pictures: one small atlas, not a hundred decoded thumbnails ----------
  // Frames on the wheel are drawn 12-60px across, so each thumbnail is decoded
  // once, cropped square around its focus into a cell of one small canvas
  // (about 5-8 MB for the lot, where the decoded thumbnails took about 66), and
  // let go. Only the frame under a mouse (the lens) keeps a larger picture.
  const DPR0 = Math.min(2, window.devicePixelRatio || 1);
  const T = DPR0 >= 1.5 ? 160 : 128;
  const onWheel = [...new Set(tiles.map((t) => t.p))];
  const cols = Math.max(1, Math.ceil(Math.sqrt(onWheel.length)));
  const atlas = document.createElement("canvas");
  atlas.width = cols * T; atlas.height = Math.max(1, Math.ceil(onWheel.length / cols)) * T;
  const actx = atlas.getContext("2d");
  const cell = new Map();
  const loading = new Set();
  let artDirty = false;
  const square = (im, p, g, x, y, d) => {
    const iw = im.naturalWidth, ih = im.naturalHeight, side = Math.min(iw, ih);
    const [fx, fy] = Array.isArray(p.focus) ? p.focus : [0.5, 0.5];
    const sx = Math.max(0, Math.min(iw - side, iw * fx - side / 2)), sy = Math.max(0, Math.min(ih - side, ih * fy - side / 2));
    g.drawImage(im, sx, sy, side, side, x, y, d, d);
  };
  onWheel.forEach((p, i) => {
    const c = { x: (i % cols) * T, y: Math.floor(i / cols) * T, ok: false };
    cell.set(p.id, c);
    const im = new Image();
    im.decoding = "async";
    loading.add(im);
    im.onload = () => {
      loading.delete(im);
      actx.imageSmoothingQuality = "high";
      square(im, p, actx, c.x, c.y, T);
      c.ok = true; im.onload = im.onerror = null; im.src = "";
      artDirty = true; kick();
    };
    // A frame that fails still counts as settled, so the cards get their last paint.
    im.onerror = () => { loading.delete(im); im.onload = im.onerror = null; artDirty = true; kick(); };
    im.src = p.src.s;
  });
  // The lens: the frame under the mouse, drawn about three times larger from its own file.
  const lens = new Map();
  const lensPic = (p) => {
    let im = lens.get(p.id);
    if (!im) {
      if (lens.size >= 3) { const [k, old] = lens.entries().next().value; old.onload = null; old.src = ""; lens.delete(k); }
      im = new Image(); im.decoding = "async";
      im.onload = () => { im.ok = true; kick(); };
      im.src = p.src.s;
      lens.set(p.id, im);
    }
    return im;
  };

  // ---------- state of the wheel ----------
  const chosen = () => [...state.sel.colour];
  const gelsOn = () => new Set(chosen().filter((f) => GELS.includes(f)));
  const hubOn = () => chosen().some((f) => NEUTRALS.includes(f));
  const lastGel = () => chosen().filter((f) => GELS.includes(f)).at(-1) || null;
  let W = 1, H = 1, dpr = 1, cx = 0, cy = 0, R = 1, N = 90;
  // last: the time of the last frame drawn by tick (null: the next frame is the first of a run).
  // glide: a release in flight (a cubic from the finger's speed to rest on a gel).
  let rho = 0, target = 0, raf = 0, last = null, wantMore = false, inTick = false, glide = null;
  let hover = null;
  let steel = "", steelHi = "", voidC = "", light = "", exposure = 1;
  // The ring takes the room's exposure (it dims and brightens with the dial like
  // the rest of the chrome); its hues never shift. Photographs ignore it.
  const gelCol = new Map();
  // A gel that steps back darkens in lightness only (L x 0.6), so it still reads as its colour, never mud.
  const gel = (g, lit, back = 0) => {
    const b = Math.round(back * 20) / 20;
    const k = `${g}|${lit ? 1 : 0}|${b}`;
    let c = gelCol.get(k);
    if (!c) {
      const f = Math.max(0.7, Math.min(1.2, Math.sqrt(exposure))) * (1 - 0.4 * b);
      c = rgbCss(oklch((lit ? 0.68 : 0.62) * (g === "yellow" ? 1.14 : 1) * f, (lit ? 0.16 : 0.1) * (1 - 0.25 * b), OK_HUE[g]));
      gelCol.set(k, c);
    }
    return c;
  };
  const readColours = () => {
    const cs = getComputedStyle(document.documentElement);
    const rgb = (n) => `rgb(${cs.getPropertyValue(n).trim().split(/\s+/).join(",")})`;
    steel = rgb("--steel2-rgb"); steelHi = rgb("--steel-hi-rgb"); voidC = rgb("--void-rgb"); light = rgb("--light-rgb");
    const ex = parseFloat(cs.getPropertyValue("--exposure"));
    exposure = Number.isFinite(ex) && ex > 0 ? ex : 1;
    gelCol.clear();
  };
  readColours();
  const toGate = (g, from = rho) => { const s = sectors.find((x) => x.g === g); return s ? from + wrap180(N - s.mid - from) : from; };
  const sectorAt = (screenDeg) => { const a = wrap180(screenDeg - rho); return sectors.find((s) => wrap180(a - s.a0) >= 0 && wrap180(a - s.a0) < s.a1 - s.a0) || null; };
  // Upright phones: the wheel runs gutter to gutter, its gate at the bottom over
  // the strip, and the view scrolls down through the strip. On a short phone the
  // wheel gives up a little height so the strip's first row always peeks under the
  // gate. Phones on their side: a square box the full height, the strip beside it.
  // Elsewhere: the wheel fills its box, gate to the right.
  const MARK = 20, PEEK = 44;
  function layout() {
    const upright = mqUpright.matches;
    if (upright) {
      const g = parseFloat(getComputedStyle(box).marginLeft) || 16;
      const full = wrap.clientWidth - 2 * g;
      let d = Math.min(full, Math.max(Math.min(full, 420), wrap.clientHeight * 0.74 - MARK));
      // With no colour chosen, enough of the first row of colour cards shows under the gate to read (about 60%).
      const peek = chosen().length ? PEEK : Math.max(PEEK, Math.round(((full - 20) / 3 + 26) * 0.62 + 26));
      d = Math.max(Math.min(220, full), Math.min(d, wrap.clientHeight - MARK - 4 - peek));
      box.style.height = `${Math.round(d + MARK + 4)}px`;
      box.style.width = "";
    } else {
      box.style.height = "";
      box.style.width = mqShort.matches ? `${Math.round(box.clientHeight + 36)}px` : "";
    }
    return upright;
  }
  function size() {
    const upright = layout();
    W = box.clientWidth; H = box.clientHeight;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(W * dpr)); canvas.height = Math.max(1, Math.round(H * dpr));
    const was = N;
    N = upright ? 180 : 90;
    if (upright) { R = Math.max(40, Math.min(W / 2 - 1, (H - MARK - 4) / 2)); cx = W / 2; cy = R + 2; }
    else { R = Math.max(40, Math.min(W, H) / 2 - 18); cx = W / 2; cy = H / 2; }
    GEL0 = GEL1 - (mqPhone.matches ? 14 : 18) / R;
    const pr = R * (BAND1 + 0.03);
    inner.style.cssText = `left:${(cx - pr).toFixed(1)}px;top:${(cy - pr).toFixed(1)}px;width:${(2 * pr).toFixed(1)}px;height:${(2 * pr).toFixed(1)}px`;
    if (was !== N) { const g = lastGel(); if (g) rho = target = toGate(g); }
    fitStrip();
    draw();
  }
  // Beside the wheel (desktop, phones on their side): tiles sized to how many there
  // are, two across for a handful, three for up to nine, then as many as fit, and
  // never smaller than the colour cards they came out of. Phones upright: CSS, three across.
  // A chosen colour's photographs: justified rows at their own shapes, never cropped square.
  // A lone one (or a pair) grows to fill the strip's width.
  function packStrip() {
    const ol = strip.querySelector(".hue-tiles:not(.hue-cards)");
    if (!ol) return;
    const lis = [...ol.children].filter((li) => li.style.getPropertyValue("--ar"));
    const cs = getComputedStyle(strip), width = strip.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2;
    if (!lis.length || width <= 0) return;
    const rowH = N === 180 ? 104 : 128;
    const few = lis.length <= 2 ? Math.min(360, width / lis.reduce((s2, li) => s2 + parseFloat(li.style.getPropertyValue("--ar")), 0)) : rowH;
    justify(lis, Math.floor(width), Math.max(rowH, few), 8, lis.length <= 2 ? 1 : 1.5);
    // Beside the wheel, a few rows don't leave the panel mostly empty: they grow (up to twice) to fill it.
    if (N !== 180 && lis.length > 2) {
      const avail = strip.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom), used = lis.at(-1).getBoundingClientRect().bottom - lis[0].getBoundingClientRect().top;
      if (used > 0 && used < avail * 0.85) justify(lis, Math.floor(width), rowH * Math.min(2, (avail * 0.92) / used), 8, 1.5);
    }
  }
  function fitStrip() {
    packStrip();
    if (N === 180) { strip.style.removeProperty("--cols"); return; }
    const n = chosen().length ? list.length : 0;
    const w = strip.clientWidth - 28;
    const fit = Math.max(2, Math.floor((w + 8) / (148 + 8)));
    const byN = n <= 4 ? 2 : n <= 9 ? 3 : 4;
    strip.style.setProperty("--cols", String(Math.min(byN, fit)));
  }
  // The hub is the axle: its dozen frames stay upright and still while the ring turns.
  const pos = (t) => {
    const a = ((t.a + (t.g === BW ? 0 : rho)) * Math.PI) / 180;
    return [cx + t.r * R * Math.sin(a), cy - t.r * R * Math.cos(a), t.size * R];
  };
  const arc = (r0, r1, a0, a1) => {
    const s = ((a0 - 90) * Math.PI) / 180, e = ((a1 - 90) * Math.PI) / 180;
    ctx.beginPath(); ctx.arc(cx, cy, r1, s, e); ctx.arc(cx, cy, r0, e, s, true); ctx.closePath();
  };
  const radial = (a, r0, r1) => {
    const t = (a * Math.PI) / 180, sn = Math.sin(t), cs = -Math.cos(t);
    ctx.moveTo(cx + r0 * sn, cy + r0 * cs); ctx.lineTo(cx + r1 * sn, cy + r1 * cs);
  };
  // A frame is never tinted: a dimmed one is darkened with neutral black, not washed with the room.
  function drawTile(t, x, y, d, dim, big) {
    const c = cell.get(t.p.id);
    const hi = big ? lensPic(t.p) : null;
    if (hi?.ok) square(hi, t.p, ctx, x - d / 2, y - d / 2, d);
    else if (c?.ok) ctx.drawImage(atlas, c.x, c.y, T, T, x - d / 2, y - d / 2, d, d);
    else { ctx.fillStyle = t.p.avg || "#333"; ctx.fillRect(x - d / 2, y - d / 2, d, d); }
    if (dim > 0.01) { ctx.fillStyle = `rgba(0,0,0,${0.62 * dim})`; ctx.fillRect(x - d / 2, y - d / 2, d, d); }
  }
  let dragging = false, rotating = false;
  // How far each gel (and the hub) has stepped back: eased over about 150 ms, never a pop.
  let backT = performance.now(), hubBack = 0;
  function draw() {
    const nowD = performance.now(), kb = reduce.matches ? 1 : 1 - Math.exp(-(nowD - backT) / 70);
    backT = nowD;
    let more = false;
    const ease1 = (cur, want) => { const v = cur + (want - cur) * kb; if (Math.abs(want - v) > 0.01) { more = true; return v; } return want; };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const on = gelsOn(), any = chosen().length > 0, hub = hubOn();
    // While the wheel turns under a finger, the gel in the gate lights up.
    // While a release glides to a gel, that gel is the one lit (it is chosen as it lands).
    const preview = rotating ? sectorAt(N)?.g : glide ? glide.g : null;
    const lit = (g) => (preview ? g === preview : on.has(g));
    const dimGels = any || !!preview;
    // The housing: a steel disc.
    ctx.fillStyle = steel; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    // The gels: a thin ring of equal sectors, quiet at rest; the chosen one deepens and lights.
    for (const s of sectors) {
      s.back = ease1(s.back ?? 0, !s.n ? 1.35 : dimGels && !lit(s.g) ? 1 : 0);
      arc(R * GEL0, R * GEL1, s.a0 + rho, s.a1 + rho);
      // An unlit gel goes darker in its own colour; it never turns see-through.
      ctx.fillStyle = gel(s.g, lit(s.g), s.back); ctx.fill();
    }
    hubBack = ease1(hubBack, (any || preview) && !(!preview && hub) ? 1 : 0);
    const backOf = new Map(sectors.map((s) => [s.g, Math.min(1, s.back)]));
    // Machined edges: fine steel lines round the ring, and 1px steel between the gels.
    ctx.lineWidth = 1;
    ctx.strokeStyle = steelHi;
    ctx.beginPath(); ctx.arc(cx, cy, R * GEL1 + 0.5, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = steel;
    ctx.beginPath();
    for (const s of sectors) radial(s.a0 + rho, R * GEL0, R * GEL1 + 1);
    ctx.stroke();
    // A chosen gel glows on the rim.
    for (const s of sectors) {
      if (!lit(s.g)) continue;
      ctx.save(); ctx.shadowColor = gel(s.g, true); ctx.shadowBlur = 10;
      arc(R * GEL1 + 1, R * GEL1 + 3, s.a0 + rho + 0.8, s.a1 + rho - 0.8); ctx.fillStyle = gel(s.g, true); ctx.fill(); ctx.restore();
    }
    // The steel collar inside the ring, the plate the photographs sit on, and the hub.
    ctx.fillStyle = steel; ctx.beginPath(); ctx.arc(cx, cy, R * GEL0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = steelHi; ctx.beginPath(); ctx.arc(cx, cy, R * GEL0 - 0.5, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = voidC; ctx.beginPath(); ctx.arc(cx, cy, R * (BAND1 + 0.012), 0, Math.PI * 2); ctx.fill();
    // How many photographs each colour holds: one tick each on the collar inside its
    // gel, every fifth a little longer, like the ruler of the K dial. Lit with its gel.
    const tr = R * GEL0 - 2, tl = Math.max(4, Math.min(8, R * 0.028));
    for (const s of sectors) {
      if (!s.n) continue;
      const step = Math.min(3.2, ((s.a1 - s.a0) * 0.8) / s.n), first = s.mid - (step * (s.n - 1)) / 2;
      ctx.strokeStyle = lit(s.g) ? light : steelHi;
      ctx.globalAlpha = lit(s.g) ? 0.95 : dimGels ? 0.35 : 0.75;
      ctx.beginPath();
      for (let i = 0; i < s.n; i++) radial(first + i * step + rho, tr, tr - (i % 5 === 4 ? tl * 1.6 : tl));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = hub ? light : steelHi; ctx.beginPath(); ctx.arc(cx, cy, R * (HUB + 0.035), 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#181a1b"; ctx.beginPath(); ctx.arc(cx, cy, R * (HUB + 0.02), 0, Math.PI * 2); ctx.fill();
    ctx.imageSmoothingQuality = "high";
    for (const t of tiles) {
      const [x, y, d] = pos(t);
      t.x = x; t.y = y; t.d = d;
      if (t === hover) continue;
      // A muted frame is only placed by its lean: it never lights with that gel.
      const dim = t.g === BW ? hubBack : t.muted ? ((any || preview) ? Math.max(backOf.get(t.g), hubBack) : 0) : backOf.get(t.g) * (any || preview ? 1 : 0);
      drawTile(t, x, y, d, dim, false);
    }
    // The gate: a window over the gel ring and an index mark outside the rim. Dark
    // (a closed shutter) until a colour is chosen, so it never implies a choice.
    const gs = 7, open = any || !!preview;
    const na = (N * Math.PI) / 180, nx = Math.sin(na), ny = -Math.cos(na), px = -ny, py = nx;
    if (!open) {
      arc(R * (GEL0 - 0.012), R * 1.0, N - gs, N + gs);
      ctx.fillStyle = "rgba(0,0,0,0.78)"; ctx.fill();
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = open ? light : steelHi;
    arc(R * (GEL0 - 0.012), R * 1.0, N - gs, N + gs); ctx.stroke();
    ctx.fillStyle = open ? light : steelHi;
    ctx.beginPath();
    ctx.moveTo(cx + nx * (R + 3), cy + ny * (R + 3));
    ctx.lineTo(cx + nx * (R + 15) + px * 8, cy + ny * (R + 15) + py * 8);
    ctx.lineTo(cx + nx * (R + 15) - px * 8, cy + ny * (R + 15) - py * 8);
    ctx.closePath(); ctx.fill();
    // The frame under the mouse, larger, on top: a lens. It never moves the wheel.
    if (hover) {
      const t = hover, d = Math.max(t.d * 2.8, R * 0.32);
      const x = Math.max(d / 2 + 4, Math.min(W - d / 2 - 4, t.x)), y = Math.max(d / 2 + 4, Math.min(H - d / 2 - 4, t.y));
      ctx.fillStyle = "rgba(0,0,0,0.5)"; ctx.fillRect(x - d / 2 - 2, y - d / 2 + 4, d + 4, d + 4);
      drawTile(t, x, y, d, 0, true);
      ctx.strokeStyle = light; ctx.lineWidth = 2; ctx.strokeRect(x - d / 2 - 1, y - d / 2 - 1, d + 2, d + 2);
    }
    // Glows still easing: one more frame (asked of tick, never a second loop beside it).
    if (more) { wantMore = true; if (!inTick) kick(); }
    return more;
  }
  // One frame at a time: never a second tick queued beside the first, and time only
  // runs forward (a step of 0-50 ms), so a slow frame can never throw the wheel away.
  // The wheel's angle stays a small, finite number: whole turns are taken off as it
  // rests or glides (the picture is the same), and a non-finite angle (never expected)
  // puts it back on the chosen gel. At 1e17 degrees and more every gel and frame
  // rounded to one angle: the ring went dark and the frames piled onto one spot.
  function tidy() {
    if (!Number.isFinite(rho) || !Number.isFinite(target) || (glide && !(Number.isFinite(glide.from) && Number.isFinite(glide.to)))) {
      const g = lastGel(); glide = null; rho = target = g ? toGate(g, 0) : 0; return;
    }
    if (Math.abs(rho) > 720) {
      const k = 360 * Math.round(rho / 360);
      rho -= k; target -= k; if (glide) { glide.from -= k; glide.to -= k; }
    }
  }
  function tick(now) {
    raf = 0;
    const dt = last == null ? 1 / 60 : Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    let moving = false;
    wantMore = false;
    if (!dragging) tidy();
    if (!dragging && glide) {
      // The release: a cubic that leaves at the finger's own speed and lands still on the gel.
      // Its clock starts on its first frame, so it never jumps ahead of what was drawn.
      if (glide.t0 == null) glide.t0 = now - 1000 / 60;
      const u = Math.min(1, Math.max(0, (now - glide.t0) / glide.T));
      const h01 = u * u * (3 - 2 * u), h10 = u * (1 - u) * (1 - u);
      rho = glide.from + glide.d * (h01 + glide.m * h10);
      if (u >= 1) {
        // Landed: now the gel is chosen (the strip, the rail and the views follow it at rest).
        const g = glide.g; rho = target = glide.to; glide = null;
        if (!chosen().includes(g) || chosen().length !== 1) choose(g, false);
      } else moving = true;
    } else if (!dragging) {
      const d = target - rho;
      if (Math.abs(d) > 0.05) { rho += reduce.matches ? d : d * (1 - Math.exp(-dt * 9)); moving = true; } else rho = target;
    }
    if (coloursDirty) { coloursDirty = false; readColours(); }
    // The cards are painted from the atlas: once early, at most once more while it
    // loads, and once when it has settled (each paint swaps every card's picture).
    if (artDirty && cards.length && !cardsDone && (!loading.size || (cardPaints < 2 && now - cardPainted > 900))) { artDirty = false; paintCards(); }
    inTick = true;
    draw();
    inTick = false;
    if ((moving || wantMore) && !document.hidden && !raf) raf = requestAnimationFrame(tick);
    else if (!moving && !wantMore) last = null;
  }
  function kick() { if (!raf) { raf = requestAnimationFrame(tick); } }

  // ---------- choosing ----------
  function choose(g, toggle) {
    const fams = g === BW ? neutralFams : [g];
    const same = fams.every((f) => state.sel.colour.has(f)) && state.sel.colour.size === fams.length;
    state.sel.colour.clear();
    if (!(toggle && same)) fams.forEach((f) => state.sel.colour.add(f));
    railReveal = true;
    update();
  }
  const stops = [...sectors.filter((s) => s.total).map((s) => s.g), ...(hubAll ? [BW] : [])];
  const nameOf = (g) => (g === BW ? "black & white" : g);
  function describe() {
    const c = chosen();
    const g = hubOn() && !lastGel() ? BW : lastGel();
    const i = g ? stops.indexOf(g) : -1;
    dial.setAttribute("aria-valuemin", "0");
    dial.setAttribute("aria-valuemax", String(stops.length));
    dial.setAttribute("aria-valuenow", String(i + 1));
    dial.setAttribute("aria-valuetext", c.length ? `${c.map(nameOf).join(", ")}, ${plural(list.length)}` : `every colour, ${plural(onWheelN)}`);
  }
  // The strip. With a colour chosen: its photographs, dark to light; a tap opens
  // one. With none: a card per colour, its gel and how many, over four of its
  // frames; a tap chooses it.
  let cards = [], cardUrls = [], cardsDone = false, cardPaints = 0, cardPainted = 0;
  // Painted offscreen, then each card gets a plain picture: a canvas in the page
  // would be a compositing layer of its own (nine more on a phone).
  function paintCards() {
    if (!cards.length || cardsDone) return;
    const settled = !loading.size;
    cardPaints++; cardPainted = performance.now();
    // Each card shows frames of its own colour first (the frame's leading family), and a
    // frame on an earlier card isn't repeated unless the colour has nothing else.
    const used = new Set();
    for (const { g, art, el } of cards) {
      const all0 = tiles.filter((t) => t.g === g && !t.muted).map((t) => t.p);
      const own = all0.filter((p) => g === BW || p._fams[0] === g), rest = all0.filter((p) => !own.includes(p));
      let ps = [...own, ...rest].filter((p) => !used.has(p));
      if (ps.length < Math.min(4, all0.length)) ps = ps.concat(all0.filter((p) => !ps.includes(p))).slice(0, Math.max(ps.length, Math.min(4, all0.length)));
      const pick = ps.length <= 4 ? ps : [0, 1, 2, 3].map((i) => ps[Math.round((i * (ps.length - 1)) / 3)]);
      pick.forEach((p) => used.add(p));
      const S = art.width, half = S / 2, gc = art.getContext("2d");
      gc.fillStyle = "#0b0b0b"; gc.fillRect(0, 0, S, S);
      // Four frames in quarters; fewer share the card (one whole, two in bands, three: a band and two quarters).
      const boxes = { 1: [[0, 0, S, S]], 2: [[0, 0, S, half], [0, half, S, half]], 3: [[0, 0, S, half], [0, half, half, half], [half, half, half, half]] }[pick.length]
        || [[0, 0, half, half], [half, 0, half, half], [0, half, half, half], [half, half, half, half]];
      pick.forEach((p, i) => {
        const c = cell.get(p.id), [x, y, w, hh] = boxes[i];
        const k = Math.min(w, hh) / Math.max(w, hh), sw = w >= hh ? T : T * k, sh = hh >= w ? T : T * k;
        if (c?.ok) gc.drawImage(atlas, c.x + (T - sw) / 2, c.y + (T - sh) / 2, sw, sh, x + 1, y + 1, w - 2, hh - 2);
        else { gc.fillStyle = p.avg || "#333"; gc.fillRect(x + 1, y + 1, w - 2, hh - 2); }
      });
      art.toBlob((blob) => {
        if (!blob || !el.isConnected) return;
        const u = URL.createObjectURL(blob);
        cardUrls.push(u);
        // Never swap a picture that is still loading (that aborts it): the newest waits for it.
        const put = (v) => { const old = el.dataset.u; el.dataset.u = v; el.src = v; if (old) el.addEventListener("load", () => URL.revokeObjectURL(old), { once: true }); };
        if (el.dataset.u && !el.complete) {
          if (el._next) URL.revokeObjectURL(el._next);
          el._next = u;
          if (!el._waiting) { el._waiting = true; el.addEventListener("load", () => { el._waiting = false; const v = el._next; el._next = null; if (v && el.isConnected) put(v); }, { once: true }); }
        } else put(u);
      }, "image/webp", 0.9);
    }
    if (settled) cardsDone = true;
  }
  function fill() {
    const c = chosen().length > 0;
    const gl = lastGel() || (hubOn() ? BW : null);
    strip.style.setProperty("--gel", gl ? (gl === BW ? "#d9d9d9" : gel(gl, true)) : "transparent");
    strip.classList.toggle("is-chosen", c);
    strip.classList.toggle("is-cards", !c);
    cards = [];
    if (!c) {
      const ol = h("ol", { class: "hue-tiles hue-cards", role: "group", "aria-label": "Colours" });
      const S = Math.round(Math.min(320, 160 * DPR0));
      // Only colours that hold photographs here get a card (an empty gel is dark on the ring).
      for (const g of [...(hubAll ? [BW] : []), ...sectors.map((s) => s.g)].filter((g) => setOf.get(g).length)) {
        const n = setOf.get(g).length;
        const art = document.createElement("canvas");
        art.width = art.height = S;
        const el = h("img", { class: "hue-card-art", alt: "", width: S, height: S, draggable: "false" });
        cards.push({ g, art, el });
        ol.append(h("li", {}, h("button", { type: "button", class: "hue-card", "data-g": g, disabled: !n, "aria-label": `${cap(nameOf(g))}, ${plural(n)}`,
          onclick: () => { choose(g, false); strip.querySelector(".hue-tile")?.focus({ preventScroll: true }); } }, el,
          h("span", { class: "hue-card-foot" }, h("span", { class: "hue-bar", style: `background:${FAMILY[g]}` }), h("span", { class: "hue-card-n", text: String(n) })))));
      }
      strip.replaceChildren(ol);
      cardsDone = false; cardPaints = 0; paintCards();
    } else {
      // One colour: its strongest first (the share of the frame its vivid pixels cover);
      // black and white, or several colours: dark to light.
      const one = chosen().length === 1 && GELS.includes(chosen()[0]) ? chosen()[0] : null;
      const shown = list.slice().sort(one ? (a, b) => (b._vivid[one] || 0) - (a._vivid[one] || 0) || lightness(a) - lightness(b) : (a, b) => lightness(a) - lightness(b));
      const ol = h("ol", { class: "hue-tiles", role: "group", "aria-label": `${chosen().map(nameOf).join(", ")}, ${one ? "strongest first" : "dark to light"}` });
      for (const p of shown) {
        ol.append(h("li", { style: `--ar:${ratio(p).toFixed(3)}` }, h("button", { type: "button", class: "hue-tile", "data-id": p.id, "aria-label": ariaName(p),
          onclick: () => openViewer(p.id, { set: shown }) }, img(p))));
      }
      if (!shown.length) ol.append(h("li", { class: "hue-none" }, h("p", { text: "nothing matches" })));
      strip.replaceChildren(ol);
    }
    strip.scrollTo({ left: 0, top: 0 });
    const btns = [...strip.querySelectorAll(".hue-tile, .hue-card:not(:disabled)")];
    if (btns.length) rove(strip.firstChild, btns, (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  }
  // On a phone the strip comes out of the gate: with a colour chosen, the view
  // scrolls down until the strip's top sits just under the gate's mark; with none,
  // it goes back to the wheel.
  let shownFor = null;
  function reveal() {
    const key = chosen().join();
    if (key === shownFor || N !== 180) { shownFor = key; return; }
    shownFor = key;
    const max = Math.max(0, wrap.scrollHeight - wrap.clientHeight);
    // The strip's lit edge at the top of the view, the wheel wholly scrolled away (no sliver of it).
    const want = key ? Math.max(0, Math.min(max, strip.offsetTop)) : 0;
    if (Math.abs(wrap.scrollTop - want) > 2) wrap.scrollTo({ top: want, behavior: reduce.matches ? "auto" : "smooth" });
  }
  function refresh() {
    const g = lastGel();
    // A release already gliding to this gel keeps its course (it may go round the long way, with the throw).
    if (g && !(glide && glide.g === g)) { glide = null; target = toGate(g); }
    if (reduce.matches) rho = target;
    describe(); fill(); fitStrip(); kick(); reveal();
  }

  // ---------- touch, mouse, keys ----------
  const angleAt = (e) => { const r = canvas.getBoundingClientRect(); return (Math.atan2(e.clientX - r.left - cx, -(e.clientY - r.top - cy)) * 180) / Math.PI; };
  const radiusAt = (e) => { const r = canvas.getBoundingClientRect(); return Math.hypot(e.clientX - r.left - cx, e.clientY - r.top - cy) / R; };
  function hitTile(e, slop = 0) {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = Infinity;
    for (const t of tiles) {
      const dd = Math.max(Math.abs(x - t.x), Math.abs(y - t.y));
      if (dd <= Math.max(t.d / 2 + slop, 6) && dd < bd) { bd = dd; best = t; }
    }
    return best;
  }
  const setOver = (v) => { dial.classList.toggle("is-over", v); inner.classList.toggle("is-over", v); };
  // samples: [time, angle] of the last moves, for the finger's speed as it lets go.
  let a0 = 0, x0 = 0, y0 = 0, moved = 0, tPrev = 0, pid = null, tapOnly = false, samples = [];
  function down(e, onPlate) {
    if (e.button > 0 || pid != null) return;
    pid = e.pointerId; dragging = true; rotating = false; moved = 0; samples = [];
    if (glide) { glide = null; target = rho; }
    // On the plate a finger only taps (or scrolls the view); a mouse may turn the wheel from anywhere.
    tapOnly = onPlate && e.pointerType !== "mouse";
    a0 = angleAt(e); x0 = e.clientX; y0 = e.clientY; tPrev = e.timeStamp;
  }
  function move(e) {
    if (!dragging || e.pointerId !== pid) {
      if (e.pointerType !== "mouse" || dragging) return;
      const t = radiusAt(e) < BAND1 + 0.02 ? hitTile(e) : null;
      setOver(!!t || radiusAt(e) <= 1);
      if (t !== hover) { hover = t; kick(); }
      return;
    }
    moved = Math.max(moved, Math.hypot(e.clientX - x0, e.clientY - y0));
    if (tapOnly) return;
    if (moved > 8 && !rotating) { rotating = true; try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ } dial.classList.add("is-turning"); hover = null; a0 = angleAt(e); }
    if (!rotating) return;
    if (radiusAt(e) < 0.12) return;
    const a = angleAt(e), d = wrap180(a - a0);
    rho += d; target = rho; a0 = a; tPrev = e.timeStamp;
    samples.push([e.timeStamp, rho]);
    while (samples.length > 2 && e.timeStamp - samples[0][0] > 120) samples.shift();
    // Drawn in this frame's tick (pointer moves arrive just before it): one draw a frame.
    kick();
  }
  const end = (e) => {
    if (e.pointerId !== pid) return;
    pid = null; dragging = false;
    dial.classList.remove("is-turning");
    if (rotating) {
      rotating = false;
      // Let go. The finger's speed over its last ~120 ms (deg/s); it fades if the finger
      // rested before lifting (gone after a fifth of a second still).
      let v0 = 0;
      if (!reduce.matches && samples.length > 1) {
        const [ta, ra] = samples[0], [tb, rb] = samples.at(-1);
        v0 = ((rb - ra) / Math.max(8, tb - ta)) * 1000 * Math.max(0, Math.min(1, (200 - (e.timeStamp - tPrev)) / 100));
      }
      // Slow: the gel nearest the gate. Thrown: the gel nearest where the throw would
      // carry it (a quarter of a second on), and never one behind where it was let go.
      // It never rests on an empty gel.
      const full = sectors.filter((x) => x.total);
      if (!full.length) { kick(); return; }
      const dir = Math.abs(v0) < 90 ? 0 : Math.sign(v0);
      const rest = rho + v0 * 0.25 * (dir ? 1 : 0);
      let best = null;
      for (const x of full) {
        let to = toGate(x.g, rest);
        if (dir && (to - rho) * dir < 0) to += 360 * dir;
        if (!best || Math.abs(to - rest) < Math.abs(best.to - rest)) best = { g: x.g, to };
      }
      const d = best.to - rho;
      if (reduce.matches || Math.abs(d) < 0.05) { glide = null; rho = target = best.to; }
      else {
        // T = 2|d|/|v0| (220-600 ms); the start slope is the finger's speed, capped so it never overshoots.
        const sp = Math.abs(v0), T = Math.max(220, Math.min(600, sp > 1 ? (2 * Math.abs(d) / sp) * 1000 : 600));
        const m = dir && Math.sign(d) === dir ? Math.min(2.5, (sp * T) / 1000 / Math.abs(d)) : 0;
        glide = { g: best.g, from: rho, to: best.to, d, T, m, t0: null };
        target = best.to;
        kick();
        return;
      }
      choose(best.g, false);
      kick();
      return;
    }
    // A scroll (the browser took the finger) or a drag on the plate is not a tap.
    if (e.type !== "pointerup" || moved > 10) return;
    // A tap: a gel, or the hub's rim, chooses it (again puts it back); a photograph
    // opens, and the wheel stays where it is under the finger.
    const r = radiusAt(e);
    if (r > BAND1 + 0.02 && r <= 1.1) { const s = sectorAt(angleAt(e)); if (s && s.total) choose(s.g, true); return; }
    if (hubAll && r >= HUB - 0.03 && r <= HUB + 0.05 && !hitTile(e, 0)) { choose(BW, true); return; }
    const t = hitTile(e, e.pointerType === "mouse" ? 0 : 4);
    // Opened on the tap's click, not here: a viewer opened on pointerup would take
    // the click that follows a touch, on its backdrop, and close again.
    if (t) { hover = null; tapOpen = t; clearTimeout(tapTimer); tapTimer = setTimeout(openTapped, 450); return; }
    if (r < HUB + 0.04 && hubAll) choose(BW, true);
  };
  let tapOpen = null, tapTimer = 0;
  function openTapped() {
    clearTimeout(tapTimer);
    const t = tapOpen; tapOpen = null;
    if (t) openViewer(t.p.id, { set: t.muted || t.g === BW ? (t.g === BW ? setOf.get(BW) : runOf.get(t.g)) : setOf.get(t.g), from: { left: canvas.getBoundingClientRect().left + t.x - t.d / 2, top: canvas.getBoundingClientRect().top + t.y - t.d / 2, width: t.d, height: t.d } });
  }
  for (const [el, onPlate] of [[dial, false], [inner, true]]) {
    el.addEventListener("pointerdown", (e) => down(e, onPlate));
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("click", () => { if (tapOpen) openTapped(); });
    el.addEventListener("pointerleave", (e) => {
      if (e.relatedTarget === dial || e.relatedTarget === inner || dial.contains(e.relatedTarget)) return;
      setOver(false); if (hover) { hover = null; kick(); }
    });
  }
  dial.addEventListener("keydown", (e) => {
    const cur = stops.indexOf(hubOn() && !lastGel() ? BW : lastGel());
    let next = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = stops[(cur + 1) % stops.length];
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = stops[(cur <= 0 ? stops.length : cur) - 1];
    else if (e.key === "Home") next = stops[0];
    else if (e.key === "End") next = stops.at(-1);
    else if ((e.key === "Delete" || e.key === "Backspace" || e.key === "Escape") && chosen().length) { e.preventDefault(); e.stopPropagation(); state.sel.colour.clear(); update(); return; }
    else if (e.key === "Enter") { e.preventDefault(); strip.querySelector("[tabindex='0']")?.focus(); return; }
    if (next == null) return;
    e.preventDefault();
    choose(next, false);
  });
  // Where the frames are drawn (page coordinates), for tests; read-only.
  dial._frames = () => { const r = canvas.getBoundingClientRect(); return tiles.map((t) => ({ id: t.p.id, g: t.g, x: r.left + t.x, y: r.top + t.y, d: t.d })); };
  dial._wheel = () => ({ rho, target, glide: glide && { g: glide.g, T: glide.T, m: glide.m, d: glide.d } });
  dial._geom = () => { const r = canvas.getBoundingClientRect(); return { cx: r.left + cx, cy: r.top + cy, R, GEL0, GEL1, BAND1, HUB, N, sectors: sectors.map((s) => ({ g: s.g, mid: s.mid + rho, n: s.n })) }; };
  const ro = new ResizeObserver(() => size());
  ro.observe(wrap); ro.observe(strip);
  // Fired continuously while the dial is dragged: read the colours once per frame, in tick.
  let coloursDirty = false;
  const onKelvin = () => { coloursDirty = true; kick(); };
  window.addEventListener("kelvin", onKelvin);
  const onVis = () => { if (!document.hidden) kick(); };
  document.addEventListener("visibilitychange", onVis);
  // Arrive with the chosen gel already in the gate.
  size();
  { const g = lastGel(); if (g) rho = target = toGate(g); }
  refresh();
  return {
    refresh,
    teardown: () => {
      cancelAnimationFrame(raf); ro.disconnect(); clearTimeout(tapTimer); tapOpen = null;
      window.removeEventListener("kelvin", onKelvin);
      document.removeEventListener("visibilitychange", onVis);
      for (const im of loading) { im.onload = im.onerror = null; im.src = ""; }
      for (const im of lens.values()) { im.onload = null; im.src = ""; }
      loading.clear(); lens.clear();
      atlas.width = atlas.height = 0;
      for (const c of cards) c.art.width = c.art.height = 0;
      for (const u of cardUrls) URL.revokeObjectURL(u);
      canvas.width = canvas.height = 0;
    },
  };
}

// Nothing matches: it says so, and offers a few ways on, built from what the
// photographs themselves measure and drawn as the rail's keys. A tap replaces the search.
function nothingMatches() {
  // The shared departures board (portal.css, flapboard.js), as on the 404 and an app that didn't load.
  const board = window.flapboard ? window.flapboard.make(["nothing", "matches"], { label: "nothing matches" }) : h("p", { class: "flapboard board-housing", text: "nothing matches" });
  board.classList.add("nothing-board");
  const box = h("div", { class: "nothing" }, board);
  if (state.q) {
    const base = all.filter((p) => matches(p));
    const count = (w) => base.filter((p) => matchesQuery(p, w)).length;
    const groups = [
      KEYS.map((k) => [k, k]),
      [BW, ...GELS].map((g) => [g === BW ? "bw" : g, g === BW ? "b&w" : g]),
      [["film", "film"]],
      [...new Set(all.filter((p) => !isFilm(p) && p.year).map((p) => String(p.year)))].sort().reverse().map((y) => [y, y]),
      ["portrait", "landscape", "square"].map((o) => [SHAPE_WORDS[o], SHAPE_WORDS[o]]),
      [...new Set(all.map((p) => lc(p.camera)).filter(Boolean))].map((c) => [c, c]),
    ];
    const offers = [];
    for (const g of groups) {
      const best = g.map(([w, text]) => ({ w, text, n: count(w) })).filter((o) => o.n > 0).sort((a, b) => b.n - a.n)[0];
      if (best && offers.length < 6) offers.push(best);
    }
    if (offers.length) {
      box.append(h("ul", { class: "nothing-keys", role: "group", "aria-label": "Try" }, ...offers.map((o) => h("li", {},
        h("button", { type: "button", class: "key key-text", "aria-label": `${o.text === "b&w" ? "black & white" : o.text}, ${plural(o.n)}`, title: `${o.text}, ${o.n}`,
          onclick: () => { state.q = o.w; $("#q").value = o.w; searchEntry = false; pushURL(); update(); focusView(); } }, h("span", { text: o.text }))))));
    }
  }
  box.append(h("button", { type: "button", class: "lit-plate", onclick: () => { clearAll(); $("#q").focus(); } }, h("span", { class: "num-cell", "aria-hidden": "true" }, icon(GLYPH.close)), h("span", { text: "clear" })));
  return box;
}
let refresh = null, relist = null, viewFade = null, focusAfter = false, railLater = null;
// A move to another view dips the stage through the room's colour (150 ms each way)
// instead of cutting onto empty mounts.
function renderView() {
  const from = stage.dataset.view;
  if (viewFade) { const a = viewFade; viewFade = null; a.cancel(); if (railLater) { const hh = railLater; railLater = null; renderRail(hh); } }
  if (from && from !== state.view && stage.childElementCount && !reduce.matches && document.body.classList.contains("is-ready")) {
    document.querySelectorAll(".views [data-view]").forEach((b) => b.setAttribute("aria-current", b.dataset.view === state.view ? "true" : "false"));
    const a = stage.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: "ease-in", fill: "forwards" });
    viewFade = a;
    a.finished.then(() => {
      if (viewFade !== a) return;
      viewFade = null;
      if (railLater) { const hh = railLater; railLater = null; renderRail(hh); }
      buildView(); a.cancel();
      stage.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: "ease-out" });
      if (focusAfter) { focusAfter = false; focusView(); }
    }, () => {});
    return;
  }
  if (railLater) { const hh = railLater; railLater = null; renderRail(hh); }
  buildView();
}
function buildView() {
  teardown?.(); teardown = null; refresh = null; relist = null;
  stage.replaceChildren();
  stage.dataset.view = state.view;
  document.body.dataset.view = state.view;
  document.body.classList.toggle("fixed-view", ["drift", "spectrum"].includes(state.view));
  document.querySelectorAll(".views [data-view]").forEach((b) => b.setAttribute("aria-current", b.dataset.view === state.view ? "true" : "false"));
  document.body.classList.toggle("archive-empty", !all.length);
  if (!all.length) { stage.append(h("div", { class: "nothing" }, h("p", { text: "no photographs yet" }))); return; }
  // The colour wheel never filters itself away: it shows every colour, the chosen ones lit.
  if (!list.length && !(state.view === "spectrum" && listSkipping("colour").length)) { stage.append(nothingMatches()); return; }
  const fn = { drift: renderDrift, index: renderIndex, spectrum: renderSpectrum }[state.view];
  const out = fn() || null;
  if (typeof out === "function") teardown = out;
  else if (out) { teardown = out.teardown; refresh = out.refresh || null; relist = out.relist || null; }
}

let lastKey = "";
function update() {
  const hits = compute();
  const total = all.length;
  $("#announce").textContent = total ? `${list.length} of ${plural(total)}` : "";
  const done = $("#filters-done");
  done.replaceChildren(...(list.length ? [h("span", { text: "show" }), h("span", { class: "num-cell", text: String(list.length) })] : [h("span", { text: "nothing matches" })]));
  done.disabled = !list.length;
  $("#play").disabled = !list.length;
  renderFacets(hits);
  // Changing view, the rail's banks change in the middle of the stage's dip (when it is dark), not before it.
  const dipping = stage.dataset.view && stage.dataset.view !== state.view && stage.childElementCount && !reduce.matches && document.body.classList.contains("is-ready");
  if (dipping) railLater = hits; else { railLater = null; renderRail(hits); }
  renderSort();
  // The colour view keeps its wheel while colours are chosen on it; only what it shows changes.
  // The room (drift) is hung by likeness, whatever the order: a new set changes it in place.
  const spec = state.view === "spectrum", drift = state.view === "drift";
  const ids = (spec ? listSkipping("colour") : list).map((p) => p.id);
  if (drift) ids.sort();
  const key = `${state.view}|${drift ? "" : state.sort}|${ids.join(",")}|${state.month}|${state.day}|${[...state.sel.medium].join()}|${spec || drift ? "" : [...state.sel.colour].join()}`;
  const was = lastKey;
  if (key !== lastKey) {
    lastKey = key;
    if (drift && relist && was.startsWith("drift|") && list.length) relist();
    else renderView();
  } else refresh?.();
  writeURL();
}

// ---------- viewer ----------
const viewer = $("#viewer");
let current = -1, viewList = [];
const exposure = (p) => [p.focal ? `${p.focal} mm` : null, p.aperture ? `f/${p.aperture}` : null, p.shutter, p.iso ? `iso ${p.iso}` : null].filter(Boolean).join("  ");
// Choosing a fact in the viewer filters the archive by it. The filtered archive
// takes the viewer's place in history, so Back doesn't land on a closed viewer.
let afterPop = null;
function viewerFilter(mutate) {
  // Step back past the viewer (and the details) first, then add the filtered
  // archive as a new place: Back returns to the archive, and nothing stale is left ahead.
  const L = history.state?.layer;
  if (L === "details" || L === "viewer") { afterPop = () => viewerFilter(mutate); history.go(L === "details" ? -2 : -1); return; }
  quietClose = "filter";
  railReveal = true;
  viewer.close();
  state.photo = null;
  mutate();
  history.pushState(null, "", urlFor());
  update();
  window.scrollTo(0, 0);
  ($("#rail-keys").querySelector('[aria-pressed="true"]') || $("#rail-count button") || stage).focus({ preventScroll: true });
}
// Every value starts after one fixed 16px slot (its swatch or glyph, or empty), so the column is straight.
const slot = (g) => h("span", { class: "spec-slot", "aria-hidden": "true" }, g || null);
const specLink = (text, spoken, mutate, extra, slotted = true) => h("button", { type: "button", class: "spec-link", "aria-label": spoken, onclick: () => viewerFilter(mutate) }, slotted ? slot(extra) : extra || null, text);
function showPhoto(i) {
  if (!viewList.length) return;
  zoomTo(1);
  current = (i + viewList.length) % viewList.length;
  const p = viewList[current];
  state.photo = p.id;
  lastSeen = p.id;
  const im = $("#viewer-img");
  const frame = $("#viewer-frame");
  im.classList.remove("in");
  frame.classList.remove("is-broken");
  frame.style.setProperty("--ar", ratio(p).toFixed(4));
  // While the sharp file comes, the small one (already decoded for the grid) holds
  // the frame: the photograph is there at once and sharpens. Never a flat colour.
  frame.style.setProperty("--thumb", `url("${p.src.s}")`);
  // Shown once decoded, so the swap never lands on a half-drawn picture.
  im.onload = () => { const was = im.src; (im.decode ? im.decode() : Promise.resolve()).then(() => { if (im.src === was) im.classList.add("in"); }, () => im.classList.add("in")); };
  im.onerror = () => { if (!im.currentSrc || im.currentSrc.includes(p.id)) frame.classList.add("is-broken"); };
  frame.style.setProperty("--avg", p.avg || "#0e0e0e");
  im.removeAttribute("srcset");
  im.sizes = viewerSizes(p);
  im.srcset = srcsetOf(p);
  im.src = p.src.m;
  im.alt = altText(p);
  if (im.complete && im.naturalWidth) im.classList.add("in");
  $("#viewer-pos").replaceChildren(h("span", { text: String(current + 1) }), h("span", { class: "num-cell-of", text: `/${viewList.length}` }));
  const film = isFilm(p);
  const when = film ? `film · ${scanWords(p)}` : [shortDate(p), clock(p)].filter(Boolean).join(" · ");
  // Under the photo: one line. In the details: each fact once, each one a way in.
  $("#viewer-line").textContent = [p.title, when, p.camera && lc(p.camera)].filter(Boolean).join("  ·  ");
  const title = $("#viewer-title");
  title.replaceChildren();
  if (p.title) title.append(p.title);
  else if (film) title.append(specLink("film", null, () => { state.sel.medium.clear(); state.sel.medium.add("film"); }, null, false), `, ${scanWords(p)}`);
  // The date in the heading is a link, named by its own text, so the heading reads as a title.
  else if (p._day) title.append(specLink(shortDate(p), null, () => { state.day = p._day; state.view = "index"; }, null, false), clock(p) ? `, ${clock(p)}` : "");
  else title.append(label(p));
  $("#viewer-caption").textContent = p.caption || "";
  $("#viewer-caption").hidden = !p.caption;
  const spec = $("#viewer-spec");
  spec.replaceChildren();
  const row = (k, v) => v && spec.append(h("div", {}, h("dt", { text: k }), h("dd", {}, v)));
  if (p.title && !film && p._day) row("date", specLink(`${shortDate(p)}${clock(p) ? `, ${clock(p)}` : ""}`, `Show photographs from ${spokenDay(p)}`, () => { state.day = p._day; state.view = "index"; }));
  // Colour: each family the frame belongs to (a frame can hold two strong colours), or "muted" when it has almost none.
  if (p._fams.length) {
    const links = p._fams.map((f) => specLink(f === BW ? "black & white" : f, `Show ${f === BW ? "black & white" : f} photographs`, () => state.sel.colour.add(f), h("span", { class: "spec-swatch", style: `background:${FAMILY[f] || p.avg}` })));
    row("colour", links.length > 1 ? h("span", { class: "spec-many" }, ...links) : links[0]);
  } else if (p.muted) {
    // Muted, and the colour it leans to (measured): "muted · blue", a way to every muted frame.
    const lean = GELS.includes(lc(p.lean)) ? lc(p.lean) : "";
    row("colour", specLink(lean ? `muted · ${lean}` : "muted", "Show muted photographs", () => { state.q = "muted"; $("#q").value = "muted"; },
      h("span", { class: "spec-swatch is-muted", style: lean ? `background:linear-gradient(135deg, #5e5e5e 50%, ${FAMILY[lean]} 50%)` : null })));
  }
  // Each fact is measured (pixels or the file's capture data), and each is a way in.
  if (KEYS.includes(p.key)) row("light", specLink(p.key, `Show ${p.key} photographs`, () => state.sel.light.add(p.key), toneIcon(p.key)));
  if (p.camera) row("camera", specLink(lc(p.camera), `Show ${cap(lc(p.camera))} photographs`, () => state.sel.camera.add(lc(p.camera))));
  if (p.medium && !(film && !p.title)) row("medium", specLink(lc(p.medium), `Show ${lc(p.medium)} photographs`, () => state.sel.medium.add(lc(p.medium))));
  { const sh = lc(p.orientation); if (SHAPES[sh]) row("shape", specLink(SHAPE_WORDS[sh], `Show ${SHAPE_WORDS[sh]} photographs`, () => state.sel.shape.add(sh), icon(SHAPES[sh]))); }
  if (p.lens) row("lens", h("span", { class: "spec-plain" }, slot(), p.lens));
  if (exposure(p)) row("exposure", h("span", { class: "spec-plain" }, slot(), exposure(p)));
  // The palette strip is for colour; a black and white frame shows nothing there (five near-blacks said nothing).
  $("#viewer-palette").replaceChildren(...(p._fams[0] === BW ? [] : p.palette || []).map((col) => h("span", { style: `background:${col}` })));
  const near = $("#viewer-near");
  near.replaceChildren(...(p.near || []).map((id) => byId.get(id)).filter(Boolean).map((q) =>
    h("button", { type: "button", class: "near-thumb", "aria-label": ariaName(q), onclick: () => {
      jumpTo(q.id);
      // The new photograph's details start at their top, and focus stays in the sheet.
      $("#viewer-panel").scrollTop = 0;
      $("#viewer-info").focus({ preventScroll: true });
    } }, img(q))));
  $("#announce").textContent = `${current + 1} of ${viewList.length}, ${ariaName(p)}`;
  writeURL();
  measureSheet();
  // The neighbours, at the size this screen will ask for (the same srcset and sizes).
  for (const d of [1, -1]) {
    const q = viewList[(current + d + viewList.length) % viewList.length];
    if (!q || q === p) continue;
    const pre = new Image();
    pre.decoding = "async"; pre.sizes = viewerSizes(q); pre.srcset = srcsetOf(q); pre.src = q.src.m;
  }
}
// The viewer's files: the browser picks the one this frame needs at this screen's density.
// Real widths (the files are sized by their long edge: -s 480, -m 1400, -l 2048), so a
// vertical photograph is never fetched a size too small.
const fileW = (p, long) => { const r = ratio(p); return r >= 1 ? long : Math.round(long * r); };
const srcsetOf = (p, large = true) => `${p.src.s} ${p.thumb ? p.thumb[0] : fileW(p, 480)}w, ${p.src.m} ${fileW(p, 1400)}w${large ? `, ${p.src.l} ${p.w || fileW(p, 2048)}w` : ""}`;
function viewerSizes(p) {
  const cs = getComputedStyle(vStage);
  const aw = vStage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const ah = vStage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const w = Math.max(120, Math.min(aw || innerWidth, (ah || innerHeight) * ratio(p)));
  return `${Math.round(w * (zoomK > 1 ? 2 : 1))}px`;
}
// Phones: the details sheet's height, so the photograph fits above it (never under it).
function measureSheet() {
  const panel = $("#viewer-panel");
  viewer.style.setProperty("--sheet", `${Math.ceil(panel.offsetHeight)}px`);
}
addEventListener("resize", () => { if (viewer.open) measureSheet(); });
// Back online: a photograph that failed in the viewer is asked for again.
addEventListener("online", () => { if (viewer.open && vFrame.classList.contains("is-broken")) showPhoto(current); });
function jumpTo(id) {
  let i = viewList.findIndex((p) => p.id === id);
  if (i < 0) { viewList = all.slice(); i = viewList.findIndex((p) => p.id === id); }
  if (i >= 0) showPhoto(i);
}
// Every layer (filters, photograph, details) is a history entry: Back folds
// away the top one, Forward brings it back.
// set: the run of photographs the viewer swipes through (the filtered list, unless
// the photograph was opened from a run of its own, like one colour dark to light).
function openViewer(id, { push = true, set = null, from } = {}) {
  viewList = set?.length ? set.slice() : list.length ? list.slice() : all.slice();
  let i = viewList.findIndex((p) => p.id === id);
  if (i < 0) { viewList = all.slice(); i = viewList.findIndex((p) => p.id === id); }
  if (i < 0) return;
  const fresh = !viewer.open || closing;
  if (closing) finishClose();
  const rect = fresh ? (from === undefined ? sourceRect(id) : from) : null;
  if (!viewer.open) {
    setInfo(false, true);
    viewer.showModal();
    if (push) { state.photo = id; pushState({ layer: "viewer" }, urlFor()); }
  }
  showPhoto(i);
  // A finger gets the photograph, not a lit Close (which read as the thing to do);
  // a keyboard starts on Close, and Close stays the first Tab stop either way.
  if (coarse.matches) viewer.focus({ preventScroll: true }); else $("#viewer-close").focus();
  if (fresh) flyIn(rect);
}
// ---------- the viewer's motion ----------
// It opens out of the photograph you chose (the frame grows from the tile, the
// surround fades in) and closes back into it; a step slides the way you swiped.
let closing = false, closeT = 0, flyT = 0, stepT = 0, stepPending = null;
const shown = (r) => r && r.width > 2 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
function sourceRect(id) {
  if (!id) return null;
  const drift = stage.querySelector(".drift");
  if (drift?._rectOf) { const r = drift._rectOf(id); return shown(r) ? r : null; }
  for (const el of stage.querySelectorAll(`[data-id="${CSS.escape(id)}"]`)) {
    const r = (el.querySelector(".slide") || el.querySelector("img") || el).getBoundingClientRect();
    if (shown(r)) return r;
  }
  return null;
}
// The transform that puts the frame (laid out at box) over rect: one scale, so the photograph never stretches.
function onto(rect, box) {
  const k = Math.sqrt((rect.width * rect.height) / Math.max(1, box.width * box.height));
  const dx = rect.left + rect.width / 2 - (box.left + box.width / 2), dy = rect.top + rect.height / 2 - (box.top + box.height / 2);
  return `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${k.toFixed(4)})`;
}
function flyIn(rect) {
  if (!rect || reduce.matches) return;
  const box = vFrame.getBoundingClientRect();
  if (!box.width) return;
  vFrame.style.transition = "none";
  vFrame.style.transform = onto(rect, box);
  viewer.classList.add("is-flying");
  void vFrame.offsetWidth;
  requestAnimationFrame(() => {
    vFrame.style.transition = `transform ${DUR[2] + 60}ms var(--ease)`;
    vFrame.style.transform = "";
    viewer.classList.remove("is-flying");
    clearTimeout(flyT); flyT = setTimeout(() => { vFrame.style.transition = ""; }, DUR[2] + 90);
  });
}
function finishClose() {
  clearTimeout(closeT);
  closing = false;
  viewer.classList.remove("is-closing");
  dragFade(0);
  vFrame.style.transition = vFrame.style.transform = vFrame.style.opacity = "";
  if (viewer.open) viewer.close();
}
// Put the viewer away, flying the photograph back into its place in the archive.
function hideViewer() {
  if (!viewer.open || closing) return;
  if (stepPending) { clearTimeout(stepT); stepPending(); }
  const id = viewList[current]?.id || state.photo;
  if (reduce.matches || !id) { viewer.close(); return; }
  closing = true;
  setInfo(false, true);
  zoomTo(1);
  let rect = sourceRect(id);
  if (!rect && !stage.querySelector(".drift")) {
    const el = stage.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (el && !document.body.classList.contains("fixed-view")) { el.scrollIntoView({ block: "nearest" }); rect = sourceRect(id); }
  }
  const now = vFrame.getBoundingClientRect();
  const t = vFrame.style.transform, o = vFrame.style.opacity;
  vFrame.style.transition = "none"; vFrame.style.transform = "";
  const box = vFrame.getBoundingClientRect();
  vFrame.style.transform = t ? onto(now, box) : ""; vFrame.style.opacity = o;
  void vFrame.offsetWidth;
  viewer.classList.add("is-closing");
  vFrame.style.transition = `transform ${DUR[2] + 40}ms var(--ease), opacity ${DUR[2]}ms`;
  if (rect) { vFrame.style.transform = onto(rect, box); vFrame.style.opacity = "1"; }
  else { vFrame.style.transform = `${t ? onto(now, box) : ""} scale(0.94)`; vFrame.style.opacity = "0"; }
  closeT = setTimeout(finishClose, DUR[2] + 60);
}
// Next or previous: the photograph leaves the way it was pushed and the next comes in from the other side.
function stepViewer(d, dragged = false, speed = 0) {
  if (stepPending) { clearTimeout(stepT); stepPending(); }
  if (!viewList.length) return;
  if (reduce.matches || closing) { vFrame.style.transform = vFrame.style.opacity = ""; showPhoto(current + d); return; }
  const W = vStage.clientWidth || innerWidth;
  // A swipe carries on at the speed the finger let go (decelerating), never stopping first.
  let out = DUR[1], curve = "cubic-bezier(.4,0,1,1)", leaveX = W * 0.8;
  if (dragged) {
    const at = new DOMMatrixReadOnly(getComputedStyle(vFrame).transform).m41 || 0;
    // All the way out: past the stage's edge by the photograph's own width and a gap.
    leaveX = (W + vFrame.offsetWidth) / 2 + 16;
    const left = Math.abs(-d * leaveX - at);
    // This curve starts at 1.6 times its mean speed: over 1.6 x left / v it leaves at the finger's own speed.
    out = Math.round(Math.max(160, Math.min(360, (1.6 * left) / Math.max(0.3, speed))));
    curve = "cubic-bezier(0.3, 0.48, 0.6, 1)";
  }
  // A swipe's photograph is gone by 0.7 of its way out, and the next comes in right then (no empty beat).
  const fadeOut = dragged ? Math.round(out * 0.7) : out;
  vFrame.style.transition = `transform ${out}ms ${curve}, opacity ${fadeOut}ms linear`;
  vFrame.style.transform = `translateX(${(-d * (dragged ? leaveX : W * 0.05)).toFixed(0)}px)`;
  vFrame.style.opacity = "0";
  stepPending = () => {
    stepPending = null;
    showPhoto(current + d);
    vFrame.style.transition = "none";
    vFrame.style.transform = `translateX(${(d * (dragged ? W * 0.4 : W * 0.05)).toFixed(0)}px)`;
    vFrame.style.opacity = "0";
    void vFrame.offsetWidth;
    vFrame.style.transition = `transform ${DUR[2]}ms var(--ease), opacity ${DUR[2]}ms`;
    vFrame.style.transform = ""; vFrame.style.opacity = "";
    stepT = setTimeout(() => { vFrame.style.transition = ""; }, DUR[2] + 30);
  };
  stepT = setTimeout(() => stepPending?.(), fadeOut);
}
function closeViewer() {
  if (!viewer.open) return;
  const L = history.state?.layer;
  if (L === "details") { history.go(-2); return; }
  if (L === "viewer") { history.back(); return; }
  hideViewer();
}
function setInfo(open, quiet) {
  if (!quiet && open !== viewer.classList.contains("info-open")) {
    if (open) pushState({ layer: "details" }, urlFor());
    else if (history.state?.layer === "details") { history.back(); return; }
  }
  const panel = $("#viewer-panel");
  // A closed panel is out of reach: no Tab, no screen reader swipe into it.
  const inside = panel.contains(document.activeElement);
  if (open) measureSheet();
  viewer.classList.toggle("info-open", open);
  panel.inert = !open;
  $("#viewer-info").setAttribute("aria-expanded", String(open));
  panel.style.transform = "";
  if (!open && inside) $("#viewer-info").focus({ preventScroll: true });
}
$("#viewer-panel").inert = true;
// How the viewer was closed: by a filter chosen in it, by history, or by hand.
let quietClose = "";
let drawerFrom = null, searchEntry = false;
window.addEventListener("popstate", (e) => {
  searchEntry = false;
  if (afterPop) { const f = afterPop; afterPop = null; f(); return; }
  const L = e.state?.layer || null;
  if (!amb.hidden && L !== "play") { ambClose(true); return; }
  // Back from the drawer folds it away and keeps what was chosen there, as a
  // new place after the unfiltered one (which stays Back-able).
  if (drawerOpen() && L !== "drawer") {
    const changed = urlFor() !== drawerFrom;
    setFilters(false, true);
    if (changed) history.pushState(null, "", urlFor());
    return;
  }
  if (viewer.open && !closing) {
    if (L === "details") { setInfo(true, true); return; }
    if (L === "viewer") { setInfo(false, true); history.replaceState(e.state, "", urlFor()); return; }
    quietClose = "history";
    hideViewer();
    state.photo = null;
    history.replaceState(e.state, "", urlFor());
    if (L === "drawer") setFilters(true, true);
    return;
  }
  // Otherwise this is a move between places, or Forward into a layer.
  readURL(); $("#q").value = state.q; railReveal = true;
  const photo = state.photo;
  if (!(L === "viewer" || L === "details")) state.photo = null;
  update();
  if ((L === "viewer" || L === "details") && photo && byId.has(photo)) {
    openViewer(photo, { push: false });
    if (L === "details") setInfo(true, true);
  } else if (L === "drawer") setFilters(true, true);
  else if (L === "play" || L === "peek") history.replaceState(null, "", here());
});
viewer.addEventListener("cancel", (e) => {
  e.preventDefault();
  if (zoomK > 1) { zoomTo(1); return; }
  if (viewer.classList.contains("info-open")) setInfo(false); else closeViewer();
});
viewer.addEventListener("close", () => {
  uncover();
  const id = viewList[current]?.id || state.photo;
  const how = quietClose;
  quietClose = "";
  state.photo = null;
  zoomTo(1);
  if (how === "filter") return;
  if (!how) writeURL();
  // Back in the room, face the last photograph seen, not the one first opened.
  const drift = stage.querySelector(".drift");
  if (drift) { drift._restore?.(id); drift.focus({ preventScroll: true }); return; }
  const el = id && stage.querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (el) {
    el.closest("[data-rove]")?._rove?.set(el);
    el.focus({ preventScroll: true });
    if (!document.body.classList.contains("fixed-view")) el.scrollIntoView({ block: "nearest" });
  } else (stage.querySelector(".dial") || stage).focus({ preventScroll: true });
});
viewer.addEventListener("keydown", (e) => {
  if (e.target.closest?.(".viewer-panel") && /^Arrow/.test(e.key) && e.target.matches("input, textarea")) return;
  if (zoomK > 1 && /^Arrow/.test(e.key)) {
    e.preventDefault();
    const d = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }[e.key];
    panBy(d[0], d[1]); return;
  }
  if (e.key === "ArrowRight") { e.preventDefault(); stepViewer(1); }
  if (e.key === "ArrowLeft") { e.preventDefault(); stepViewer(-1); }
  if (e.key === "i") setInfo(!viewer.classList.contains("info-open"));
  if (e.key === "z") zoomTo(zoomK > 1 ? 1 : 2);
});
// Share: the photograph's own page (/photos/p/<id>/: its own link preview, then on to
// the archive open on that photograph).
// The system's share sheet where there is one (phones), else the link is copied.
$("#viewer-share").addEventListener("click", async (e) => {
  const p = viewList[current];
  if (!p) return;
  const url = new URL(`/photos/p/${encodeURIComponent(p.id)}/`, location.origin).href;
  const btn = e.currentTarget;
  if (navigator.share) {
    try { await navigator.share({ title: "photograph | sean duncan", url }); return; } catch (err) { if (err?.name === "AbortError") return; }
  }
  let ok = false;
  try { await navigator.clipboard.writeText(url); ok = true; } catch (err) {
    const t = h("textarea", { style: "position:fixed;opacity:0;top:0;left:0" }); t.value = url; viewer.append(t); t.select();
    try { ok = document.execCommand("copy"); } catch (err2) { /* nothing more to try */ }
    t.remove(); btn.focus({ preventScroll: true });
  }
  $("#announce").textContent = ok ? "Link copied" : url;
  if (!ok) return;
  btn.classList.add("is-copied");
  clearTimeout(btn._t); btn._t = setTimeout(() => btn.classList.remove("is-copied"), 1600);
});
$("#viewer-prev").addEventListener("click", () => stepViewer(-1));
$("#viewer-next").addEventListener("click", () => stepViewer(1));
$("#viewer-close").addEventListener("click", closeViewer);
$("#viewer-info").addEventListener("click", () => setInfo(!viewer.classList.contains("info-open")));

// Zoom: double-tap (or double-click) for 2x at that point, drag to look
// around, double-tap again to fit. Swipes are off while zoomed in.
const vFrame = $("#viewer-frame"), vStage = $("#viewer-stage");
let zoomK = 1, zx = 0, zy = 0;
function clampPan() {
  const fw = vFrame.offsetWidth, fh = vFrame.offsetHeight;
  const mx = Math.max(0, (fw * zoomK - vStage.clientWidth) / 2), my = Math.max(0, (fh * zoomK - vStage.clientHeight) / 2);
  zx = Math.max(-mx, Math.min(mx, zx)); zy = Math.max(-my, Math.min(my, zy));
  // The frame sits off the stage's centre by its padding; pan around the frame's own centre.
  vFrame.style.transform = zoomK > 1 ? `translate(${zx}px, ${zy}px) scale(${zoomK})` : "";
}
function zoomTo(k, cx, cy) {
  if (k === zoomK && k === 1) return;
  const r = vFrame.getBoundingClientRect();
  if (k > 1 && cx != null) {
    // Keep the point under the finger where it is.
    const px = (cx - (r.left + r.width / 2)) / zoomK, py = (cy - (r.top + r.height / 2)) / zoomK;
    zx = -px * (k - 1); zy = -py * (k - 1);
  } else if (k === 1) { zx = 0; zy = 0; }
  zoomK = k;
  viewer.classList.toggle("is-zoomed", k > 1);
  const im = $("#viewer-img");
  // Close up, the larger file.
  im.sizes = k > 1 ? "200vw" : "100vw";
  clampPan();
}
function panBy(dx, dy) { zx += dx; zy += dy; clampPan(); }
{
  let lastTap = 0, lx = 0, ly = 0, drag = null;
  vStage.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    if (zoomK > 1 && e.isPrimary) { drag = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: 0 }; vStage.setPointerCapture(e.pointerId); vFrame.style.transition = "none"; }
  });
  vStage.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
    panBy(dx, dy);
  });
  const end = (e) => {
    if (drag && e.pointerId === drag.id) { vFrame.style.transition = ""; if (drag.moved > 8) lastTap = 0; drag = null; }
    if (e.type !== "pointerup" || e.pointerType === "mouse" || e.target.closest("button")) return;
    // Two taps close together in time and place: zoom.
    const t = e.timeStamp;
    if (t - lastTap < 320 && Math.hypot(e.clientX - lx, e.clientY - ly) < 30) { lastTap = 0; zoomTo(zoomK > 1 ? 1 : 2, e.clientX, e.clientY); vStage._noClose = true; }
    else { lastTap = t; lx = e.clientX; ly = e.clientY; }
  };
  vStage.addEventListener("pointerup", end);
  vStage.addEventListener("pointercancel", end);
  // A mouse double-click; a finger's double tap is handled above (it also fires dblclick).
  let lastKind = "mouse";
  vStage.addEventListener("pointerdown", (e) => { lastKind = e.pointerType; }, true);
  vFrame.addEventListener("dblclick", (e) => { if (lastKind === "mouse") zoomTo(zoomK > 1 ? 1 : 2, e.clientX, e.clientY); });
}

// Swipe: the photograph follows the finger; sideways for the next, down to close.
// Never while zoomed in (ours or the page's pinch zoom), and never with two fingers.
const pageZoomed = () => (window.visualViewport?.scale || 1) > 1.01;
function swipe(el, { next, prev, close, follow, off, onDrag }) {
  let x0 = 0, y0 = 0, active = false, dirty = false, vxs = [];
  const fingers = new Set();
  // Only undo what the swipe itself did (the frame's transform also carries the zoom).
  const reset = () => { if (follow && dirty) { follow.style.transition = ""; follow.style.transform = ""; follow.style.opacity = ""; onDrag?.(0); } dirty = false; };
  const abort = () => { if (active) { active = false; reset(); } };
  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return;
    fingers.add(e.pointerId);
    if (fingers.size > 1 || pageZoomed() || off?.()) { abort(); return; }
    if (e.target.closest("button")) return;
    active = true; x0 = e.clientX; y0 = e.clientY; vxs = [];
  });
  el.addEventListener("pointermove", (e) => {
    if (!active) return;
    if (fingers.size > 1 || pageZoomed() || off?.()) { abort(); return; }
    if (!follow) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    if (!dirty) follow.style.transition = "none";
    dirty = true;
    if (Math.abs(dx) > Math.abs(dy)) follow.style.transform = `translateX(${dx}px)`;
    else if (dy > 0) { follow.style.transform = `translateY(${dy}px) scale(${1 - Math.min(0.15, dy / 2000)})`; onDrag?.(Math.min(1, dy / 320)); }
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) { const t = e.timeStamp; vxs.push([t, dx]); while (vxs.length > 2 && t - vxs[0][0] > 90) vxs.shift(); }
  });
  const up = (e) => {
    fingers.delete(e.pointerId);
    if (!active) return; active = false;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    const side = e.type === "pointerup" && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.2;
    const down = e.type === "pointerup" && !side && dy > 90 && Math.abs(dy) > Math.abs(dx) && close;
    // A committed swipe carries on from where the finger left the photograph.
    if (follow && dirty && (side || down)) dirty = false; else reset();
    // How fast the finger was going sideways as it let go (px per ms).
    const v = vxs.length > 1 ? (vxs.at(-1)[1] - vxs[0][1]) / Math.max(1, vxs.at(-1)[0] - vxs[0][0]) : 0;
    if (side) (dx < 0 ? next : prev)(true, Math.abs(v));
    else if (down) close(true);
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
}
// Pulled down, the surround and the room's dimming give way under the photograph (it stays whole).
const dragFade = (k) => { viewer.style.setProperty("--pull", String(k)); viewer.classList.toggle("is-pulled", k > 0); };
swipe(vStage, { next: (dragged, v) => stepViewer(1, dragged, v), prev: (dragged, v) => stepViewer(-1, dragged, v), close: () => closeViewer(), follow: vFrame, off: () => zoomK > 1, onDrag: dragFade });
// When the page itself is pinch-zoomed, let a finger pan it.
window.visualViewport?.addEventListener("resize", () => { vStage.style.touchAction = pageZoomed() ? "auto" : ""; });
vStage.addEventListener("click", (e) => {
  if (vStage._noClose) { vStage._noClose = false; return; }
  if (e.target.id === "viewer-stage" && zoomK === 1) closeViewer();
});
// The details sheet's handle: drag it down to put the sheet away.
{
  const panel = $("#viewer-panel"), grip = $("#viewer-handle");
  let y0 = null, dy = 0;
  grip.addEventListener("pointerdown", (e) => { if (!mqPhone.matches) return; y0 = e.clientY; dy = 0; grip.setPointerCapture(e.pointerId); panel.style.transition = "none"; });
  grip.addEventListener("pointermove", (e) => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); panel.style.transform = `translateY(${dy}px)`; });
  const end = () => {
    if (y0 == null) return;
    y0 = null; panel.style.transition = "";
    if (dy > 60) setInfo(false); else panel.style.transform = "";
  };
  grip.addEventListener("pointerup", end);
  grip.addEventListener("pointercancel", end);
}

// ---------- slideshow ----------
// A projection room: the photograph uncropped and unmoved, the words and
// controls in the dark band under it, and they fade away when left alone.
// It plays what is showing, in the order chosen (by likeness unless sorted otherwise).
const amb = $("#ambient");
const ambImgs = amb.querySelectorAll(".ambient-img");
let ai = 0, layer = 0, timer = 0, paused = false, ambList = [], idleT = 0, ambToken = 0, ambFirst = true;
// A photograph that is narrower than its room sits in the middle of the screen, not
// pushed up by the band of words under it (phones held upright).
function ambBox(im, p) {
  im.style.top = im.style.height = "";
  const W = amb.clientWidth, H = amb.clientHeight, band = parseFloat(getComputedStyle(amb).getPropertyValue("--band")) || 72;
  const side = parseFloat(getComputedStyle(im).left) || 0, top = parseFloat(getComputedStyle(im).top) || 0;
  const h0 = (W - 2 * side) / ratio(p);
  if (H - 2 * band >= h0 && band > top) { im.style.top = `${band}px`; im.style.height = `${H - 2 * band}px`; }
}
// manual: a step asked for (a key, a button, a swipe) cross-fades quicker than the show's own.
function ambShow(i, manual) {
  if (!ambList.length) return;
  ai = (i + ambList.length) % ambList.length;
  const p = ambList[ai];
  const incoming = ambImgs[layer ^ 1], outgoing = ambImgs[layer];
  // Never change the picture on a layer that can still be seen: a quick second step
  // first takes that layer away, then loads into it.
  // A layer still in sight fades out quickly (d1) before it takes the next picture.
  const busy = incoming.classList.contains("on") || parseFloat(getComputedStyle(incoming).opacity) > 0.01;
  if (busy) { incoming.style.setProperty("--fade", `${DUR[1]}ms`); incoming.classList.remove("on"); }
  layer ^= 1;
  const fade = ambFirst || manual ? DUR[3] : DUR[4];
  ambFirst = false;
  const token = ++ambToken;
  outgoing.style.setProperty("--fade", `${fade}ms`);
  incoming.alt = altText(p); outgoing.alt = "";
  // Decoded before it fades in, so the fade never stalls on a half-drawn picture.
  const swap = () => { if (token !== ambToken || amb.hidden) return; incoming.style.setProperty("--fade", `${fade}ms`); ambBox(incoming, p); incoming.classList.add("on"); outgoing.classList.remove("on"); };
  const load = () => {
    if (token !== ambToken || amb.hidden) return;
    incoming.onload = null;
    incoming.src = p.src.l;
    (incoming.decode ? incoming.decode() : Promise.resolve()).then(swap, swap);
  };
  // Never change the picture on a layer that can still be seen: wait for its quick fade.
  if (busy && !reduce.matches) setTimeout(load, DUR[1]); else load();
  const when = isFilm(p) ? `film · ${scanWords(p)}` : [shortDate(p), clock(p)].filter(Boolean).join(" · ");
  $("#ambient-meta").textContent = [p.title, when, p.camera && lc(p.camera)].filter(Boolean).join("   ·   ");
  $("#ambient-pos").replaceChildren(h("span", { text: String(ai + 1) }), h("span", { class: "num-cell-of", text: `/${ambList.length}` }));
  const nx = ambList[(ai + 1) % ambList.length];
  if (nx && nx !== p) new Image().src = nx.src.l;
  schedule();
}
function schedule() { clearTimeout(timer); if (!paused) timer = setTimeout(() => ambShow(ai + 1), 7000); }
// The controls come back on any pointer move or key, and go after 2.5s alone.
function ambAwake() {
  amb.classList.remove("is-idle");
  clearTimeout(idleT);
  idleT = setTimeout(() => { if (!amb.hidden) amb.classList.add("is-idle"); }, 2500);
}
["pointermove", "pointerdown", "keydown"].forEach((t) => amb.addEventListener(t, ambAwake));
function ambOpen() {
  if (!list.length || !amb.hidden) return;
  ambList = spaceBursts(list);
  // The slideshow is a layer: Back (or an edge swipe on a phone) ends it, not the visit.
  pushState({ layer: "play" }, here());
  amb.hidden = false;
  // Nothing behind the show can be reached (VoiceOver swipes too, where there is no full screen).
  behind().forEach((el) => (el.inert = true));
  // The projection room fades up (d2), never cuts in.
  if (!reduce.matches) amb.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DUR[2], easing: "ease-out" });
  document.body.classList.add("ambient-on");
  paused = reduce.matches;
  ambFirst = true;
  setPause();
  amb.requestFullscreen?.().catch(() => {});
  ambShow(0);
  ambAwake();
  // Focus starts on pause: Space, the pause key everywhere, pauses (it never closes the show).
  $("#ambient-pause").focus();
}
// fromHistory: history already moved, so only put the slideshow away.
function ambClose(fromHistory) {
  if (amb.hidden || !document.body.classList.contains("ambient-on")) return;
  if (!fromHistory && history.state?.layer === "play") { history.back(); return; }
  clearTimeout(timer); clearTimeout(idleT); ambToken++;
  // It fades away over the archive (d2), never cuts out.
  const gone = () => {
    amb.hidden = true;
    uncover();
    amb.classList.remove("is-idle");
    ambImgs.forEach((x) => { x.classList.remove("on"); x.removeAttribute("src"); x.style.top = x.style.height = ""; });
  };
  document.body.classList.remove("ambient-on");
  behind().forEach((el) => (el.inert = false));
  if (reduce.matches || !amb.animate) gone();
  else { const a = amb.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DUR[2], easing: "ease-in", fill: "forwards" }); a.finished.then(() => { gone(); a.cancel(); }, () => { gone(); }); }
  const back = () => $("#play").focus();
  // Leaving full screen steals focus, so give it back once that has happened.
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}).finally(back);
  else back();
}
// The button keeps its name ("Pause"); whether it is held down says whether the show is paused.
function setPause() {
  const b = $("#ambient-pause");
  b.setAttribute("aria-pressed", String(paused));
  b.setAttribute("aria-label", "Pause");
  b.title = paused ? "play (space)" : "pause (space)";
  b.replaceChildren(icon(paused ? '<path d="M8 5.5v13l10.5-6.5z"/>' : '<path d="M8 5v14M16 5v14"/>'));
}
const togglePause = () => { paused = !paused; setPause(); schedule(); };
$("#play").addEventListener("click", ambOpen);
$("#ambient-close").addEventListener("click", () => ambClose());
$("#ambient-next").addEventListener("click", () => ambShow(ai + 1, true));
$("#ambient-prev").addEventListener("click", () => ambShow(ai - 1, true));
$("#ambient-pause").addEventListener("click", togglePause);
swipe(amb, { next: () => ambShow(ai + 1, true), prev: () => ambShow(ai - 1, true), close: () => ambClose() });
amb.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.preventDefault(); ambClose(); }
  if (e.key === "ArrowRight") ambShow(ai + 1, true);
  if (e.key === "ArrowLeft") ambShow(ai - 1, true);
  // Space pauses and plays whatever has focus (it never presses the focused button).
  if (e.key === " " || e.key === "k") { e.preventDefault(); togglePause(); }
  if (e.key === "Tab") {
    const f = [...amb.querySelectorAll("button:not([hidden])")];
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1).focus(); }
    else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
  }
});
// A button's own Space (keyup) must not press it after the dialog took the key.
amb.addEventListener("keyup", (e) => { if (e.key === " ") e.preventDefault(); });
document.addEventListener("fullscreenchange", () => {
  if (document.fullscreenElement) return;
  if (!amb.hidden) ambClose(); else if (document.activeElement === document.body) $("#play").focus();
});

const q = $("#q");

// ---------- controls ----------
let qt = 0;
q.addEventListener("input", (e) => {
  clearTimeout(qt); qt = setTimeout(() => {
    const was = state.q;
    state.q = e.target.value;
    // Each search is one place in history: the first change of a query adds an
    // entry, later keystrokes refine it, Enter or leaving the box ends it.
    if (!searchEntry && state.q !== was) { searchEntry = true; pushURL(); }
    update();
  }, 140);
});
q.addEventListener("change", () => { searchEntry = false; });
q.addEventListener("keydown", (e) => {
  if (e.key === "Enter") searchEntry = false;
  // Escape clears the box (the browser's own); on an empty box it leaves it, for the
  // photographs, so 1/2/3, p and / work again.
  if (e.key === "Escape" && !q.value) { e.preventDefault(); searchEntry = false; q.blur(); focusView(); }
});
document.querySelectorAll(".views [data-view]").forEach((b, i) => {
  b.dataset.key = String(i + 1);
  b.setAttribute("aria-keyshortcuts", String(i + 1));
  b.addEventListener("click", () => go(() => { state.view = b.dataset.view; }));
});
$("#sort").addEventListener("click", () => { state.sort = SORTS[(SORTS.indexOf(state.sort) + 1) % SORTS.length]; update(); });
$("#clear-all").addEventListener("click", () => { clearAll(); $("#facets").querySelector("summary")?.focus(); });
// "photographs" in the route, from inside the archive: back to the start, no reload.
$("#route-here").addEventListener("click", (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault();
  go(() => { state.q = ""; q.value = ""; state.month = null; state.day = null; state.sort = DEFAULT_SORT; for (const f of FACETS) state.sel[f.key].clear(); state.view = "drift"; });
  window.scrollTo(0, 0);
});
// To the hallway ("sean duncan", "projects"): the lights go out here, and the
// corridor backs out of the black entryway to the stop asked for. The page is
// left on black, never cross-faded through light (no view transition either).
document.querySelectorAll(".route a.route-stop:not([aria-current])").forEach((a) => a.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const to = new URL(a.href, location.href);
  if (to.origin !== location.origin || to.pathname !== "/") return;
  e.preventDefault();
  if (navigator.onLine === false) { refuseRoute(a); return; }
  try {
    sessionStorage.setItem("sd-from-photos", to.hash);
    // When it was written: the hallway honours the hand-off only while it is fresh.
    sessionStorage.setItem("sd-from-photos-at", String(Date.now()));
    // The hallway backs out of the entryway facing the photograph you were just looking at.
    const id = currentPhoto();
    if (id) sessionStorage.setItem("sd-from-photos-photo", id); else sessionStorage.removeItem("sd-from-photos-photo");
  } catch (err) { /* storage off: a plain walk home */ }
  document.documentElement.classList.add("leaving");
  leavingTo = to.href;
  leaveT = setTimeout(() => { leftOnPurpose = true; location.assign(to.href); }, reduce.matches ? 0 : DUR[2] + 20);
}));
// The hand-off to the hallway is for the very next page only. Anything else (Back
// pressed during the lights-out, a later visit, a return to this page) drops it.
let leavingTo = null, leftOnPurpose = false, leaveT = 0;
const dropHandOff = () => { try { for (const k of ["sd-from-photos", "sd-from-photos-photo", "sd-from-photos-at"]) sessionStorage.removeItem(k); } catch (err) { /* storage off */ } };
addEventListener("pagehide", () => { if (leavingTo && !leftOnPurpose) dropHandOff(); });
// Back during the lights-out means stay: the lights come back on.
addEventListener("popstate", () => {
  dropHandOff();
  if (leavingTo && !leftOnPurpose) { clearTimeout(leaveT); leavingTo = null; document.documentElement.classList.remove("leaving"); }
});
// Offline, the hallway can't be reached: the route refuses at once (as the door does), and you stay.
function refuseRoute(a) {
  a.classList.remove("is-refused"); void a.offsetWidth; a.classList.add("is-refused");
  a.addEventListener("animationend", () => a.classList.remove("is-refused"), { once: true });
  $("#announce").textContent = "No connection";
}
addEventListener("pageswap", (e) => {
  const vt = e.viewTransition;
  let handOff = document.documentElement.classList.contains("leaving");
  try { handOff = handOff || sessionStorage.getItem("sd-from-photos") !== null; } catch (err) { /* storage off */ }
  if (!vt || !handOff) return;
  // Skipping rejects these promises; nobody awaits them, so quiet them first.
  vt.ready?.catch(() => {}); vt.finished?.catch(() => {}); vt.updateCallbackDone?.catch(() => {});
  try { vt.skipTransition(); } catch (err) { /* already over */ }
});
// Back to this page from the bfcache: the lights are on again.
addEventListener("pageshow", (e) => {
  dropHandOff(); leavingTo = null; leftOnPurpose = false;
  if (e.persisted) document.documentElement.classList.remove("leaving");
});

const panel = $("#filters"), veil = $("#veil"), openBtn = $("#filters-open");
const behind = () => [$(".skip"), $(".bar"), $(".deck"), $("#rail"), stage];
function setFilters(open, fromHistory) {
  if (open === drawerOpen()) return;
  if (!fromHistory) {
    if (open) { searchEntry = false; pushState({ layer: "drawer" }, urlFor()); }
    else if (history.state?.layer === "drawer") {
      // Closed by hand: with nothing changed, the drawer's entry simply goes.
      // With filters changed, that entry becomes the filtered place, so Back
      // still reaches the set as it was before the drawer.
      if (urlFor() === drawerFrom) { history.back(); return; }
      history.replaceState(null, "", urlFor());
    }
  }
  if (open) drawerFrom = urlFor();
  // The drawer and its veil move in this frame (two small layers); the page-wide work
  // (the scroll lock, inert behind, focus) waits until that frame is out, so it is quick.
  panel.classList.toggle("is-open", open);
  veil.classList.toggle("is-open", open);
  openBtn.setAttribute("aria-expanded", String(open));
  panel.inert = !open;
  cancelAnimationFrame(drawerRaf);
  drawerRaf = requestAnimationFrame(() => (drawerRaf = requestAnimationFrame(() => {
    document.body.classList.toggle("filters-open", open);
    behind().forEach((el) => (el.inert = open));
    if (open) panel.querySelector(":is(summary, input, button):not([hidden]):not(:disabled)")?.focus();
    else if (panel.contains(document.activeElement) || document.activeElement === document.body) openBtn.focus({ preventScroll: true });
  })));
}
let drawerRaf = 0;
const drawerOpen = () => panel.classList.contains("is-open");
panel.inert = true;
openBtn.addEventListener("click", () => setFilters(!drawerOpen()));
$("#filters-close").addEventListener("click", () => setFilters(false));
$("#filters-done").addEventListener("click", () => setFilters(false));
veil.addEventListener("click", () => setFilters(false));
// A sideways swipe puts the drawer back, following the finger: towards the edge it
// came from (the right on a phone, the left on a desktop). Vertical moves scroll it.
{
  let x0 = 0, y0 = 0, id = null, dx = 0, lock = "";
  panel.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse" || id != null) return; id = e.pointerId; x0 = e.clientX; y0 = e.clientY; dx = 0; lock = ""; }, true);
  panel.addEventListener("pointermove", (e) => {
    if (e.pointerId !== id) return;
    const mx = e.clientX - x0, my = e.clientY - y0;
    if (!lock && Math.hypot(mx, my) > 10) lock = Math.abs(mx) > Math.abs(my) * 1.2 ? "x" : "y";
    if (lock !== "x") return;
    const out = getComputedStyle(panel).right === "0px" ? 1 : -1;
    dx = Math.max(0, mx * out);
    panel.style.transition = "none";
    panel.style.transform = `translateX(${out * dx}px)`;
  }, true);
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    if (lock !== "x") return;
    panel.style.transition = ""; panel.style.transform = "";
    if (e.type === "pointerup" && dx > 60) setFilters(false);
  };
  panel.addEventListener("pointerup", end, true);
  panel.addEventListener("pointercancel", end, true);
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && drawerOpen()) setFilters(false);
  // Typing is typing in a box; a slider (the dial) or a checkbox leaves the shortcuts on.
  const typing = !!document.activeElement?.matches?.("textarea, select, input:not([type=range]):not([type=checkbox]):not([type=radio])");
  if (typing || viewer.open || !amb.hidden || e.metaKey || e.ctrlKey || e.altKey) return;
  if (drawerOpen()) return;
  if (e.key === "/") { e.preventDefault(); q.focus(); }
  if (e.key === "p") ambOpen();
  const n = Number(e.key);
  if (n >= 1 && n <= VIEWS.length) {
    // Focus moves into the new view rather than falling to the page.
    const was = document.activeElement;
    const inside = !was || was === document.body || stage.contains(was);
    go(() => { state.view = VIEWS[n - 1]; });
    if (inside) focusView();
  }
});
function focusView() {
  if (viewFade) { focusAfter = true; return; }
  const t = stage.querySelector(".drift, .dial, .mount") || stage;
  t.focus({ preventScroll: true });
}

// Phones: the dial waits in a sheet over the views, behind a lamp in the bar, so the
// stage keeps its height and the light is one tap away (it is not a filter).
const dialBtn = $("#dial-open"), dialSheet = $("#dial-sheet");
function placeDial() {
  const dial = document.querySelector(".kelvin");
  const target = mqPhone.matches ? dialSheet : $(".bar-tools");
  if (dial && dial.parentElement !== target) target.append(dial);
  if (!mqPhone.matches) setDialSheet(false);
}
function setDialSheet(open, focusBack) {
  if (open === dialSheet.classList.contains("is-open")) return;
  dialSheet.classList.toggle("is-open", open);
  dialSheet.inert = !open;
  dialBtn.setAttribute("aria-expanded", String(open));
  if (open) dialSheet.querySelector(".kelvin-in, input, button")?.focus({ preventScroll: true });
  else if (focusBack && dialSheet.contains(document.activeElement)) dialBtn.focus({ preventScroll: true });
}
dialSheet.inert = true;
// The lighting key reads what the dial is set to, in hundreds of kelvin.
{
  const k = $("#dial-k");
  const put = (v) => { const t = `${Math.round(v / 100) * 100}K`; if (k.textContent !== t) k.textContent = t; };
  const out = document.querySelector(".kelvin output"), inp = document.querySelector(".kelvin input[type=range]");
  put(parseFloat(inp?.value) || parseFloat(out?.textContent) || 3200);
  window.addEventListener("kelvin", (e) => { if (e.detail?.kelvin) put(e.detail.kelvin); });
}
dialBtn.addEventListener("click", () => setDialSheet(!dialSheet.classList.contains("is-open"), true));
// Anything else touched puts it away (the dial itself and the lamp don't). A tap
// that puts it away does nothing else: the whole gesture (down, up and its click)
// is kept from whatever lies under it, so it never opens a photograph or presses a key.
// A drag still scrolls (nothing here cancels the browser's own panning).
let swallowId = null, swallowUntil = 0;
document.addEventListener("pointerdown", (e) => {
  if (!dialSheet.classList.contains("is-open") || dialSheet.contains(e.target) || dialBtn.contains(e.target)) return;
  setDialSheet(false);
  swallowId = e.pointerId; swallowUntil = Infinity;
  e.preventDefault(); e.stopPropagation();
}, true);
for (const t of ["pointermove", "pointerup", "pointercancel"]) {
  document.addEventListener(t, (e) => {
    if (swallowId == null || e.pointerId !== swallowId) return;
    e.stopPropagation();
    if (t !== "pointermove") { swallowId = null; swallowUntil = performance.now() + 600; }
  }, true);
}
document.addEventListener("click", (e) => { if (performance.now() < swallowUntil) { swallowUntil = 0; e.preventDefault(); e.stopPropagation(); } }, true);
dialSheet.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setDialSheet(false, true); } });
// The rail's order follows the layout (phones lead with light and year).
const onLayout = () => { placeDial(); if (all.length) renderRail(all.filter(matchesText)); };
mqPhone.addEventListener?.("change", onLayout);
placeDial();
// The rail scrolls sideways; a mouse wheel scrolls it too, and its ends fade when there is more.
{
  const s = $("#rail-scroll");
  s.addEventListener("scroll", railEdges, { passive: true });
  s.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || s.scrollWidth <= s.clientWidth) return;
    e.preventDefault(); s.scrollLeft += e.deltaY;
  }, { passive: false });
  window.addEventListener("resize", railEdges);
  s.addEventListener("keydown", (e) => {
    const keys = [...s.querySelectorAll(".key:not(:disabled)")], i = keys.indexOf(document.activeElement);
    if (i < 0) return;
    const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: keys.length - 1 }[e.key];
    if (j == null || !keys[j]) return;
    e.preventDefault();
    keys.forEach((k) => (k.tabIndex = -1));
    keys[j].tabIndex = 0;
    keys[j].focus({ preventScroll: true });
    railShow(keys[j]);
  });
  s.addEventListener("focusin", (e) => {
    if (!e.target.matches?.(".key")) return;
    s.querySelectorAll(".key").forEach((k) => (k.tabIndex = k === e.target ? 0 : -1));
  });
}

// The photograph the archive is facing now: the last one seen in the viewer or
// focused in the room, else the frame nearest the middle of the room, else the first.
let lastSeen = null;
function currentPhoto() {
  if (lastSeen && byId.has(lastSeen) && list.some((p) => p.id === lastSeen)) return lastSeen;
  const drift = stage.querySelector(".drift");
  if (drift?._frames) {
    const r = drift.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let best = null, bd = Infinity;
    for (const f of drift._frames()) {
      if (f.veil > 0.5) continue;
      const d = Math.hypot(f.x + f.w / 2 - cx, f.y + f.h / 2 - cy) / Math.sqrt(f.w * f.h);
      if (d < bd) { bd = d; best = f.id; }
    }
    if (best) return best;
  }
  const el = [...stage.querySelectorAll("[data-id]")].find((e) => { const b = e.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight && b.width; });
  return el?.dataset.id || list[0]?.id || null;
}

// ---------- start ----------
// Through the door the page was black from its first paint; the arrival veil (archive.css) holds it now.
document.documentElement.classList.remove("door-black");
const bar = $(".bar");
// --bar-offset: the bar's height; --ceiling: where the room's ceiling starts, under the rail.
const setBar = () => {
  const root = document.documentElement.style;
  root.setProperty("--bar-offset", `${bar.offsetHeight}px`);
  const r = $("#rail");
  if (r) root.setProperty("--ceiling", `${Math.round(r.offsetTop + r.offsetHeight)}px`);
};
if ("ResizeObserver" in window) { const ro = new ResizeObserver(setBar); ro.observe(bar); ro.observe($("#rail")); }
setBar();
readURL();
q.value = state.q;
fetch("/photos/manifest.json", { cache: "no-cache" })
  .then((r) => (r.ok ? r.json() : { photos: [] }))
  .catch(() => ({ photos: [] }))
  .then((data) => {
    all = (data.photos || []).map(prepare);
    byId = new Map(all.map((p) => [p.id, p]));
    startId = typeof data.start === "string" && byId.has(data.start) ? data.start : null;
    prune();
    filmNo = new Map(all.filter(isFilm).sort((a, b) => String(a.frame || a.id).localeCompare(String(b.frame || b.id))).map((p, i) => [p.id, i + 1]));
    // A photograph in the address opens over the archive; Back returns to the archive.
    const photo = state.photo && byId.has(state.photo) ? state.photo : null;
    state.photo = null;
    // A shared photograph: the room arrives already facing it (it hangs nearest, in the
    // middle), so closing the viewer lands on it with nothing left to move.
    deepPhoto = photo;
    update();
    deepPhoto = null;
    history.replaceState(null, "", urlFor());
    document.body.classList.add("is-ready");
    if (photo) openViewer(photo);
    // The door's photograph isn't in this room (or the room isn't drift): the cut fades away.
    if (doorCut && !doorCut.claimed) doorCut.drop();
  });
