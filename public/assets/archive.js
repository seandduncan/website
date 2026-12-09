// Photograph archive: one manifest, six ways to move through it.
import { zoom as d3zoom, zoomIdentity, select } from "/assets/vendor/d3-zoom.js";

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
const mqPhone = window.matchMedia("(max-width: 900px)");
const mqNarrow = window.matchMedia("(max-width: 430px)");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const lc = (s) => String(s ?? "").toLowerCase();
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const mon = (i) => lc(MONTHS[i]).slice(0, 3);
const plural = (n) => `${n} photograph${n === 1 ? "" : "s"}`;
const BW = "b&w";
// Colour families as swatches. Black-and-white frames are one family of their own.
const FAMILY = {
  [BW]: "linear-gradient(135deg, #0d0d0d 0 50%, #ededed 50% 100%)",
  red: "#c4544a", orange: "#d98b4a", yellow: "#dbc261", green: "#6f9a6a", cyan: "#5fb3bd",
  blue: "#2e6590", purple: "#7a68a8", pink: "#c98aa6", grey: "#9aa5a8", black: "#1d2326", white: "#f4f6f6",
};
const VIEWS = ["drift", "index", "constellation", "spectrum", "timeline", "departures"];
// URL names match what the buttons say; the internal names still work.
const URL_NAME = { drift: "drift", index: "index", constellation: "similar", spectrum: "colour", timeline: "time", departures: "log" };
const FROM_URL = { ...Object.fromEntries(Object.entries(URL_NAME).map(([k, v]) => [v, k])), places: "departures", days: "departures", color: "spectrum", ...Object.fromEntries(VIEWS.map((v) => [v, v])) };

// ---------- what a photograph is ----------
const isFilm = (p) => !!p.scanned || lc(p.medium) === "film";
const family = (p) => { const f = lc(p.family); return f === "black and white" || lc(p.tone) === BW ? BW : f; };
const neutral = (p) => [BW, "grey", "black", "white"].includes(family(p));

// ---------- facets: only what the photographs really carry ----------
const SHAPES = { landscape: '<rect x="3" y="7" width="18" height="10"/>', portrait: '<rect x="7" y="3" width="10" height="18"/>', square: '<rect x="5" y="5" width="14" height="14"/>' };
const FACETS = [
  // A film frame's date is the day it was scanned, so it has no year of its own.
  { key: "year", label: "year", get: (p) => (p.year && !isFilm(p) ? [String(p.year)] : []), order: (a, b) => b.value - a.value },
  { key: "light", label: "light", get: (p) => (p.time && !isFilm(p) ? [lc(p.time)] : []), fixed: ["day", "evening", "night"] },
  { key: "colour", label: "colour", get: (p) => (p.family ? [family(p)] : []), fixed: Object.keys(FAMILY), swatch: true },
  { key: "shape", label: "shape", get: (p) => (p.orientation ? [lc(p.orientation)] : []), fixed: Object.keys(SHAPES), glyph: true },
  { key: "medium", label: "medium", get: (p) => (p.medium ? [lc(p.medium)] : []) },
  { key: "camera", label: "camera", get: (p) => (p.camera ? [lc(p.camera)] : []) },
  { key: "place", label: "place", get: (p) => (p.place ? [lc(p.place)] : []) },
  { key: "series", label: "series", get: (p) => (p.series ? [lc(p.series)] : []) },
  { key: "tag", label: "tags", get: (p) => (p.tags || []).map(lc) },
];
const OPEN = new Set(["year", "light", "colour", "medium", "place"]);
// What a value is called where people read it. A shape is "vertical", never "portrait":
// in a photo archive "portrait" promises pictures of people.
const SHAPE_WORDS = { landscape: "horizontal", portrait: "vertical", square: "square" };
const valueWords = (key, v) => (key === "shape" ? SHAPE_WORDS[v] || v : v === BW ? "black & white" : v);
const LEGACY = { light: ["time"] };

const state = {
  q: "", view: "drift", sort: "picks", month: null, day: null, photo: null,
  sel: Object.fromEntries(FACETS.map((f) => [f.key, new Set()])),
};
const SORTS = ["picks", "newest", "oldest", "colour"];
// "selected" was the old name for picks; old links still work.
const SORT_ALIAS = { selected: "picks" };
// Motion tokens, shared with the CSS --dur-*.
const DUR = window.machine?.DUR || { 1: 120, 2: 240, 3: 700, 4: 1600 };
let all = [], list = [], byId = new Map(), rank = new Map();
const facetOpen = {}, facetMore = {};

// ---------- URL: lower case, typeable by hand ----------
function readURL() {
  const u = new URLSearchParams(location.search);
  state.q = u.get("q") || "";
  state.view = FROM_URL[lc(u.get("view"))] || "drift";
  { const s = SORT_ALIAS[lc(u.get("sort"))] || lc(u.get("sort")); state.sort = SORTS.includes(s) ? s : "picks"; }
  state.month = /^\d{4}-\d{2}$/.test(u.get("month") || "") ? u.get("month") : null;
  state.day = /^\d{4}-\d{2}-\d{2}$/.test(u.get("day") || "") ? u.get("day") : null;
  state.photo = u.get("photo");
  for (const f of FACETS) state.sel[f.key] = new Set([f.key, ...(LEGACY[f.key] || [])].flatMap((k) => u.getAll(k)).map(lc));
  if (u.get("color")) u.getAll("color").forEach((v) => state.sel.colour.add(lc(v)));
}
function urlFor() {
  const u = new URLSearchParams();
  if (state.q) u.set("q", state.q);
  if (state.view !== "drift") u.set("view", URL_NAME[state.view]);
  if (state.sort !== "picks") u.set("sort", state.sort);
  if (state.month) u.set("month", state.month);
  if (state.day) u.set("day", state.day);
  for (const f of FACETS) for (const v of state.sel[f.key]) u.append(f.key, v);
  if (state.photo) u.set("photo", state.photo);
  const qs = u.toString();
  return qs ? `?${qs}` : location.pathname;
}
const here = () => location.pathname + location.search;
const writeURL = () => { if (urlFor() !== here() && urlFor() !== location.search) history.replaceState(history.state, "", urlFor()); };
// Moves between views and drill-downs are places you can go Back to.
const pushURL = () => { if (urlFor() !== here() && urlFor() !== location.search) pushState(null, urlFor()); };
function go(mutate, { drill = false } = {}) {
  const view = state.view;
  mutate(); pushURL(); update();
  // A new place starts at its top, with the station line and the filter in sight.
  if (drill || state.view !== view) {
    window.scrollTo(0, 0);
    if (drill) stage.focus({ preventScroll: true });
  }
}

// ---------- data ----------
const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const SEASON = (m) => (m ? ["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter"][m - 1] : "");
// Words a visitor might type that the data doesn't carry literally.
// A shape is searched as a shape: "portrait" belongs to the portrait tag (pictures of people).
const SHAPE_SEARCH = { portrait: "vertical tall upright", landscape: "horizontal wide", square: "square" };
const SYNONYMS = { [BW]: "b&w bw mono monochrome black white", colour: "colour color", evening: "evening dusk twilight", night: "night dark", day: "day daylight", film: "film analogue analog scan" };
function prepare(p) {
  p._values = Object.fromEntries(FACETS.map((f) => [f.key, f.get(p)]));
  p._month = !isFilm(p) && p.year && p.month ? `${p.year}-${String(p.month).padStart(2, "0")}` : null;
  p._day = !isFilm(p) && p.date ? p.date.slice(0, 10) : null;
  const tone = lc(p.tone) === BW || family(p) === BW ? BW : "colour";
  p._text = norm([p.title, p.caption, p.alt, p.place, p.country, p.series, ...(p.tags || []), p.camera, p.frame,
    isFilm(p) ? "" : p.year, p.month ? MONTHS[p.month - 1] : "", SEASON(p.month), family(p), p.medium, SYNONYMS[tone],
    isFilm(p) ? SYNONYMS.film : "", SHAPE_SEARCH[lc(p.orientation)], p.time, SYNONYMS[lc(p.time)]].filter(Boolean).join(" "));
  let hash = 2166136261;
  for (const c of p.id) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
  p._hash = hash;
  return p;
}
const rnd = (p, salt) => (((p._hash ^ Math.imul(salt, 2654435761)) >>> 0) % 10000) / 10000;
const colourKey = (p) => (neutral(p) ? 1000 + (1 - (p.light || 0)) * 100 : ((p.hue || 0) + 345) % 360);
const dist = (a, b) => (a.xy && b.xy ? Math.hypot(a.xy[0] - b.xy[0], a.xy[1] - b.xy[1]) : 0.5);

// A sequence that reads like an edit: step to a frame that is related but not
// repetitive, never the same shape three times running.
function sequence(arr, from) {
  if (!arr.length) return [];
  if (arr.length < 3 && !from) return arr.slice();
  const left = new Set(arr);
  let cur = from || arr.find((p) => p.cover) || arr.find((p) => p.featured) || arr[0];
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
      if (s < bestScore) { bestScore = s; best = p; }
    }
    out.push(best); left.delete(best); cur = best;
  }
  return out;
}
// "picks": the edit Sean chose, in his order, then everything else as a sequence.
function picksOrder(arr) {
  const feat = arr.filter((p) => p.featured);
  const f = feat.some((p) => p.seq != null) ? feat.sort((a, b) => (a.seq ?? 99) - (b.seq ?? 99)) : sequence(feat);
  return f.concat(sequence(arr.filter((p) => !p.featured), f.at(-1)));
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

function matchesText(p) {
  const words = norm(state.q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const toks = p._text.split(/[\s,./()-]+/);
  return words.every((w) => toks.some((t) => t.startsWith(w)) || p._text.includes(w));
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
function sortList(arr) {
  if (state.sort === "picks") return picksOrder(arr);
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
  rank = new Map();
  if (state.sort === "picks") list.filter((p) => p.featured).forEach((p, i) => rank.set(p.id, i + 1));
  return hits;
}

// ---------- words for a photograph ----------
const dayWords = (iso, pad) => { const [y, m, d] = iso.split("-").map(Number); return `${pad ? String(d).padStart(2, "0") : d} ${mon(m - 1)} ${y}`; };
const shortDate = (p) => (p.date && !isFilm(p) ? dayWords(p.date.slice(0, 10)) : "");
const scanWords = (p) => (p.date ? `scanned ${mon(Number(p.date.slice(5, 7)) - 1)} ${p.date.slice(0, 4)}` : "scanned");
const clock = (p) => (p.date && p.date.length >= 16 && !isFilm(p) ? p.date.slice(11, 16) : "");
const label = (p) => p.title || p.place || (isFilm(p) ? "film" : shortDate(p)) || lc(p.frame || "photograph");
// Spoken dates use whole month names: "mar" is read as a word.
const spokenDay = (p) => { const [y, m, d] = p.date.slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const spokenScan = (p) => (p.date ? `scanned ${MONTHS[Number(p.date.slice(5, 7)) - 1]} ${p.date.slice(0, 4)}` : "scanned");
// Film frames have no date of their own, so each is numbered among the film.
let filmNo = new Map();
const spokenWhen = (p) => (isFilm(p) ? `Film, ${filmNo.get(p.id) || 1} of ${filmNo.size || 1}, ${spokenScan(p)}${p.rollframe ? `, frame ${p.rollframe}` : ""}`
  : [p.date ? spokenDay(p) : "", clock(p), p.time].filter(Boolean).join(", ") || "Photograph");
const altText = (p) => cap(p.alt || p.title || [p.place, spokenWhen(p)].filter(Boolean).join(", "));
// What a screen reader hears for a frame: what it shows if written, else when and in what light.
const ariaName = (p) => cap(p.alt || p.title || [p.place, spokenWhen(p)].filter(Boolean).join(", "));
const ratio = (p) => (p.w && p.h ? p.w / p.h : 1.5);
const focusPos = (p) => (Array.isArray(p.focus) ? `${(p.focus[0] * 100).toFixed(1)}% ${(p.focus[1] * 100).toFixed(1)}%` : "50% 50%");
function img(p, size = "s", extra = {}) {
  return h("img", {
    src: p.src[size] || p.src.s, alt: "", loading: "lazy", decoding: "async",
    width: p.thumb ? p.thumb[0] : 480, height: p.thumb ? p.thumb[1] : 320,
    style: `background-color:${p.avg || "transparent"};object-position:${focusPos(p)}`, draggable: "false", ...extra,
  });
}

// ---------- facet panel ----------
function renderFacets(hits) {
  const host = $("#facets");
  const keep = document.activeElement?.id;
  host.replaceChildren();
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
      h("summary", {}, h("span", { id: `fh-${f.key}`, text: f.label }), sel.size ? h("span", { class: "badge", "aria-hidden": "true", text: String(sel.size) }) : null));
    const ul = h("ul", { class: f.swatch ? "facet-list swatches" : f.glyph ? "facet-list glyphs" : "facet-list", role: "group", "aria-labelledby": `fh-${f.key}` });
    const width = String(Math.max(...values.map((v) => counts.get(v) || 0), 0)).length;
    for (const v of shown) {
      const n = counts.get(v) || 0;
      const id = `f-${f.key}-${String(v).replace(/[^a-z0-9]+/gi, "-")}`;
      const name = `${cap(valueWords(f.key, v))}, ${plural(n)}`;
      const input = h("input", { type: "checkbox", id, checked: sel.has(v), disabled: !n && !sel.has(v), "aria-label": name,
        onchange: (e) => { e.target.checked ? sel.add(v) : sel.delete(v); update(); } });
      let lab;
      if (f.swatch) lab = h("label", { for: id, title: `${valueWords(f.key, v)}, ${n}` }, h("span", { class: "swatch", style: `background:${FAMILY[v]}` }));
      else if (f.glyph) lab = h("label", { for: id, title: `${valueWords(f.key, v)}, ${n}` }, icon(SHAPES[v]), h("span", { class: "facet-count", text: String(n) }));
      else lab = h("label", { for: id }, h("span", { class: "facet-value", text: v }), h("span", { class: "facet-count", text: String(n).padStart(width, " ") }));
      ul.append(h("li", { class: n || sel.has(v) ? "" : "is-empty" }, input, lab));
    }
    det.append(ul);
    if (!f.swatch && values.length > 8) {
      det.append(h("button", { type: "button", class: "link-btn facet-more", text: more ? "fewer" : `all ${values.length}`,
        onclick: () => { facetMore[f.key] = !more; renderFacets(hits); } }));
    }
    host.append(det);
  }
  if (keep) document.getElementById(keep)?.focus();
}
const activeCount = () => FACETS.reduce((n, f) => n + state.sel[f.key].size, (state.month ? 1 : 0) + (state.day ? 1 : 0));
function renderChips() {
  const ul = $("#chips");
  ul.replaceChildren();
  const chips = [];
  const chip = (text, remove) => chips.push({ text, remove });
  if (state.month) { const [y, m] = state.month.split("-"); chip(`${mon(m - 1)} ${y}`, () => { state.month = null; }); }
  if (state.day) chip(dayWords(state.day), () => { state.day = null; });
  for (const f of FACETS) for (const v of state.sel[f.key]) chips.push({ text: f.key === "shape" ? SHAPE_WORDS[v] || v : v, spoken: valueWords(f.key, v), glyph: f.key === "shape" ? SHAPES[v] : null, remove: () => state.sel[f.key].delete(v) });
  chips.forEach((c, i) => ul.append(h("li", {}, h("button", { type: "button", class: "chip", "aria-label": `Remove ${c.spoken || c.text}`,
    onclick: () => {
      c.remove(); update();
      const next = $("#chips").querySelectorAll(".chip")[Math.min(i, chips.length - 2)];
      (next || $("#q")).focus();
    } }, c.glyph ? h("span", { class: "chip-glyph" }, icon(c.glyph)) : null, h("span", { text: c.text }), icon('<path d="M7 7l10 10M17 7 7 17"/>')))));
  const n = activeCount();
  $("#clear-all").hidden = !n && !state.q;
  const badge = $("#filter-count");
  badge.hidden = !n;
  badge.textContent = String(n);
  $("#status").hidden = !chips.length;
}
const SORT_SPOKEN = { picks: "picks first", newest: "newest first", oldest: "oldest first", colour: "by colour" };
function renderSort() {
  $("#sort-label").textContent = state.sort;
  $("#sort").setAttribute("aria-label", `Sort: ${SORT_SPOKEN[state.sort]}`);
  const seg = $("#sort-seg");
  if (!seg.childElementCount) {
    for (const s of SORTS) seg.append(h("button", { type: "button", "data-sort": s, text: s, onclick: () => { state.sort = s; update(); } }));
  }
  seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.sort === state.sort)));
}
function clearAll() {
  state.q = ""; $("#q").value = ""; state.month = null; state.day = null;
  for (const f of FACETS) state.sel[f.key].clear();
  update();
}

// ---------- selection for touch: first tap peeks, second opens ----------
let peeked = null;
const peek = $("#peek");
function select1(p, el, e) {
  // A mouse, a key or a screen reader's double tap (detail 0) opens straight away.
  if (!coarse.matches || (e && e.detail === 0)) { openViewer(p.id); return; }
  if (peeked === p.id) { hidePeek(true); openViewer(p.id); return; }
  // The strip is a layer: Back puts it away instead of leaving the archive.
  if (peeked == null && history.state?.layer !== "peek") history.pushState({ layer: "peek" }, "", here());
  peeked = p.id;
  stage.querySelectorAll(".is-picked").forEach((x) => x.classList.remove("is-picked"));
  el?.classList.add("is-picked");
  $("#peek-img").src = p.src.s;
  $("#peek-img").style.objectPosition = focusPos(p);
  $("#peek-text").textContent = [label(p), p.time].filter(Boolean).join(" · ");
  peek.hidden = false;
  document.body.classList.add("peeking");
  stage.dispatchEvent(new CustomEvent("pick", { detail: p.id }));
}
// quiet: put away without touching history (the next layer takes the strip's entry,
// or history already moved).
function hidePeek(quiet) {
  if (peeked == null && peek.hidden) return;
  peeked = null; peek.hidden = true;
  document.body.classList.remove("peeking");
  stage.querySelectorAll(".is-picked").forEach((x) => x.classList.remove("is-picked"));
  stage.dispatchEvent(new CustomEvent("pick", { detail: null }));
  if (!quiet && history.state?.layer === "peek") history.back();
}
// Every new history entry goes through here: a passing peek strip gives up its entry.
function pushState(st, url) {
  if (history.state?.layer === "peek") { hidePeek(true); history.replaceState(st, "", url); }
  else history.pushState(st, "", url);
}
$("#peek-open").addEventListener("click", () => { const id = peeked; hidePeek(true); if (id) openViewer(id); });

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

let teardown = null;
const stage = $("#stage");
// Through the door: the photograph that was on the door's slide, if any. Read once, then cleared.
const fromDoor = document.documentElement.classList.contains("from-door");
let doorPhoto = null;
try { doorPhoto = fromDoor ? sessionStorage.getItem("sd-door-photo") : null; sessionStorage.removeItem("sd-door-photo"); } catch (e) { /* storage off */ }
let driftLast = null, driftRestore = null;

// ---------- view: drift ----------
// Photographs float in a fogged room, arranged so that look-alikes sit
// together; the picks hang nearest. Drag to turn, scroll or pinch
// to move closer. Arrow keys move between frames.
// The room is painted on one canvas. A DOM element per photograph meant a
// compositing layer per photograph, and on phones that ran the tab out of
// memory (iOS reloads the page when that happens).
function renderDrift() {
  const field = h("div", { class: "drift", tabindex: "0", role: "group", "aria-label": "Photographs. Arrow keys move between them, Enter opens one" });
  const canvas = h("canvas", { class: "drift-canvas", "aria-hidden": "true" });
  // Screen readers get a plain list of buttons; it is never drawn.
  const names = h("ul", { class: "visually-hidden" });
  field.append(canvas, names);
  stage.append(field);
  const ctx = canvas.getContext("2d");
  const n = list.length;
  const R = 560 + Math.sqrt(n) * 52;
  const cache = new Map();
  let loaded = 0, arrived = false, bigCount = 0;
  const now0 = () => performance.now();
  const picture = (p, size) => {
    const key = `${p.id}|${size}`;
    let im = cache.get(key);
    if (!im) {
      im = new Image();
      im.decoding = "async";
      im.onload = () => { im.ok = true; im.t = reduce.matches ? 0 : now0(); loaded++; if (!arrived && ready()) arrive(); kick(); };
      im.onerror = () => { loaded++; };
      im.src = p.src[size];
      cache.set(key, im);
    }
    return im;
  };
  // The hero: the photograph you walked through the door with, else the cover.
  // It hangs nearest, largest and in the middle when the room comes to rest.
  const heroP = (doorPhoto && list.find((p) => p.id === doorPhoto)) || list.find((p) => p.cover) || null;
  doorPhoto = null;
  const items = list.map((p) => {
    const [ux, uy] = p.xy || [rnd(p, 1), rnd(p, 2)];
    const el = h("button", { type: "button", class: "slab", "data-id": p.id, tabindex: "-1", "aria-label": ariaName(p),
      onclick: () => openViewer(p.id) });
    names.append(h("li", {}, el));
    const r = ratio(p), base = p === heroP ? 360 : p.featured ? 300 : 200;
    // Spread in depth: the picks hang near, the rest recede through the fog.
    const z = p.featured ? -R * (0.3 + rnd(p, 3) * 0.35) : (rnd(p, 3) - 0.35) * 1.7 * R;
    return { el, p, w: r >= 1 ? base : base * r, h: r >= 1 ? base / r : base, x: (ux - 0.5) * 2 * R, y: (uy - 0.5) * 1.1 * R, z,
      sx: 0, sy: 0, depth: 0, s: 0, small: null, big: null, rest: 0 };
  });
  // Centre the room on whatever is showing.
  const mx = items.reduce((s, it) => s + it.x, 0) / n, my = items.reduce((s, it) => s + it.y, 0) / n, mz = items.reduce((s, it) => s + it.z, 0) / n;
  let spread = 0;
  for (const it of items) { it.x -= mx; it.y -= my; it.z -= mz; spread = Math.max(spread, Math.hypot(it.x, it.y, it.z)); }
  const hero = items.find((it) => it.p === heroP) || null;
  if (hero) { hero.x = 0; hero.y = 0; hero.z = Math.min(...items.map((it) => it.z)) - R * 0.12; }
  const cover = hero || items.find((it) => it.p.featured) || items[0];
  // Face the hero (straight ahead: it sits on the room's axis).
  const theta0 = cover ? -Math.atan2(cover.x, -cover.z) : 0.2, phi0 = -0.06;
  const restD = Math.max(R * 0.8, Math.min(R * 1.5, spread * 1.6 + 400));
  let theta = theta0, phi = phi0, camD = restD, target = restD, centringY = false;
  let W = 1, H = 1, F = 1, dpr = 1, raf = 0, last = now0(), idleSince = now0(), vx = 0;
  let hover = null, focused = null, picked = null, dragging = false, moved = 0, lastX = 0, lastY = 0, captured = false;
  let fadeTop = null, fadeBottom = null;
  let lightCol = "", mountCol = "";
  const readLight = () => {
    const cs = getComputedStyle(document.documentElement);
    lightCol = `rgb(${cs.getPropertyValue("--light-rgb").trim().split(/\s+/).join(",")})`;
    mountCol = `rgb(${cs.getPropertyValue("--steel3-rgb").trim().split(/\s+/).join(",")})`;
  };
  readLight();
  const FADE = 48;
  const size = () => {
    W = field.clientWidth; H = field.clientHeight; F = Math.min(W, H) * 1.25;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(W * dpr)); canvas.height = Math.max(1, Math.round(H * dpr));
    fadeTop = ctx.createLinearGradient(0, 0, 0, FADE);
    fadeTop.addColorStop(0, "rgba(0,0,0,1)"); fadeTop.addColorStop(1, "rgba(0,0,0,0)");
    fadeBottom = ctx.createLinearGradient(0, H - FADE, 0, H);
    fadeBottom.addColorStop(0, "rgba(0,0,0,0)"); fadeBottom.addColorStop(1, "rgba(0,0,0,1)");
  };
  size();

  // At rest nothing hides anything: frames are pushed apart on screen, for the
  // pose the room arrives at, and the push is carried back into the room.
  (function relax() {
    const ct = Math.cos(theta0), st = Math.sin(theta0), cp = Math.cos(phi0), sp = Math.sin(phi0);
    const P = items.map((it) => {
      const x1 = it.x * ct - it.z * st, z1 = it.x * st + it.z * ct;
      const y1 = it.y * cp - z1 * sp, z2 = it.y * sp + z1 * cp;
      const s = F / Math.max(120, z2 + restD);
      const turn = Math.cos((x1 / R) * 0.28);
      return { it, s, x: x1 * s, y: y1 * s, ox: x1 * s, oy: y1 * s, hw: (it.w * s * turn) / 2, hh: (it.h * s) / 2, m: it === hero ? 0.001 : it.p.featured ? 0.3 : 1 };
    });
    const gap = Math.max(8, Math.min(14, W / 70));
    for (let k = 0; k < 140; k++) {
      let worst = 0;
      for (let i = 0; i < P.length; i++) {
        const a = P[i];
        for (let j = i + 1; j < P.length; j++) {
          const b = P[j];
          const dx = b.x - a.x, dy = b.y - a.y;
          // Frames at very different depths may tuck a little behind one another, which keeps the room deep.
          const g = Math.max(a.s, b.s) / Math.min(a.s, b.s) > 1.35 ? -0.16 * Math.min(a.hw, a.hh, b.hw, b.hh) * 2 : gap;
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
    // Recentre on screen (on the hero, so it stays in the middle), then move
    // each frame in the room by its screen push.
    const hq = hero && P.find((q) => q.it === hero);
    const cx = hq ? hq.x : P.reduce((s, q) => s + q.x, 0) / P.length, cy = hq ? hq.y : P.reduce((s, q) => s + q.y, 0) / P.length;
    for (const q of P) {
      q.x -= cx; q.y -= cy;
      const dx1 = (q.x - q.ox) / q.s, dy1 = (q.y - q.oy) / q.s;
      const dz1 = -dy1 * sp;
      q.it.y += dy1 * cp;
      q.it.x += dx1 * ct + dz1 * st;
      q.it.z += -dx1 * st + dz1 * ct;
      q.it.rest = Math.hypot(q.x, q.y * 1.4);
    }
  })();

  // Through the door you arrive with the door's photograph filling the view
  // (a match cut), and the room opens out around it. Otherwise the room
  // arrives from far away, once the frames nearest the eye have loaded.
  const door = fromDoor && !renderDrift.done && !!hero;
  if (!reduce.matches) {
    if (door) {
      // Close enough that the hero fills about nine tenths of the screen.
      const want = 0.9 * Math.min(W / hero.w, H / hero.h);
      camD = target = Math.max(80, F / want - (hero.z * Math.cos(theta0) * Math.cos(phi0)) - hero.y * Math.sin(phi0));
    } else camD = target = restD * 2.8;
  }
  renderDrift.done = true;
  const byNear = items.slice().sort((a, b) => ((b === hero) - (a === hero)) || (b.p.featured - a.p.featured) || (a.rest - b.rest));
  if (hero) { hero.big = picture(hero.p, "m"); bigCount++; }
  byNear.slice(0, 40).forEach((it) => (it.small = picture(it.p, "s")));
  const t0 = now0();
  // Ready to open out: the hero is up, and so are the nearest frames (or the wait is over).
  // Through the door the photograph holds the view for a beat before the room opens out.
  const ready = () => (!hero || hero.small?.ok || hero.big?.ok) && (!door || now0() - t0 >= DUR[2] * 2) && (loaded >= Math.min(40, n) || now0() - t0 > (door ? DUR[3] : DUR[4]));
  const holdTimer = door ? setTimeout(() => { if (!arrived && ready()) arrive(); }, DUR[2] * 2 + 20) : 0;
  function arrive() {
    if (arrived) return;
    arrived = true;
    target = restD;
    byNear.slice(40).forEach((it) => (it.small = picture(it.p, "s")));
    wake();
  }
  const arriveTimer = setTimeout(arrive, DUR[4] + (door ? DUR[3] : 0));

  const ro = new ResizeObserver(() => { size(); kick(); });
  ro.observe(field);
  // Soft shadow: a rectangle with a smooth falloff, worked out pixel by pixel once
  // (no canvas filter, which iOS Safari ignores), then stretched under the near frames.
  const shadow = document.createElement("canvas");
  shadow.width = shadow.height = 64;
  {
    const g = shadow.getContext("2d"), id = g.createImageData(64, 64);
    // Coverage across one axis: solid over the middle, easing to nothing at the edge.
    const fall = (u) => { const d = Math.max(0, Math.abs(u - 0.5) - 0.18) / 0.32; const t = Math.max(0, 1 - d); return t * t * (3 - 2 * t); };
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      id.data[(y * 64 + x) * 4 + 3] = Math.round(255 * 0.55 * fall((x + 0.5) / 64) * fall((y + 0.5) / 64));
    }
    g.putImageData(id, 0, 0);
  }
  // Shadows rest only on near frames, and are left out while the room moves
  // under a finger (107 large blits a frame halved the frame rate on phones).
  let shadowA = 1;
  const order = items.slice();
  function project(it, th, ph) {
    const ct = Math.cos(th), st = Math.sin(th), cp = Math.cos(ph), sp = Math.sin(ph);
    const x1 = it.x * ct - it.z * st, z1 = it.x * st + it.z * ct;
    const y1 = it.y * cp - z1 * sp, z2 = it.y * sp + z1 * cp;
    return { x1, y1, depth: z2 + camD };
  }
  // Before its picture arrives a frame is a dark slide mount holding the photo's average colour.
  function mount(it, x, y, w, hh, a) {
    ctx.fillStyle = mountCol;
    ctx.fillRect(x, y, w, hh);
    const i = Math.min(w, hh) * 0.08;
    ctx.globalAlpha = a * 0.25;
    ctx.fillStyle = it.p.avg || "#445";
    ctx.fillRect(x + i, y + i, w - 2 * i, hh - 2 * i);
    ctx.globalAlpha = a;
  }
  function draw(now) {
    let fading = false;
    for (const it of items) {
      const { x1, y1, depth } = project(it, theta, phi);
      it.depth = depth;
      if (depth < 60) { it.s = 0; continue; }
      const s = F / depth;
      it.sx = W / 2 + x1 * s; it.sy = H / 2 + y1 * s; it.s = s;
      it.turn = Math.cos((x1 / R) * 0.28);
      it.fog = Math.min(1, Math.max(0, (depth - camD * 0.55) / (camD * 1.5)));
    }
    // Far to near; whatever is picked, hovered or focused comes to the front.
    const front = (it) => it === hover || it === focused || it === picked;
    order.sort((a, b) => (front(a) - front(b)) || (b.depth - a.depth));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingQuality = "high";
    for (const it of order) {
      if (!it.s) continue;
      const w = it.w * it.s * it.turn, hh = it.h * it.s;
      const x = it.sx - w / 2, y = it.sy - hh / 2;
      if (x > W || y > H || x + w < 0 || y + hh < 0) continue;
      const lit = front(it);
      const a = lit ? 1 : 1 - it.fog * 0.82;
      ctx.globalAlpha = a;
      if (shadowA > 0.01 && (lit || it.fog < 0.35)) { ctx.globalAlpha = a * shadowA; ctx.drawImage(shadow, x - w * 0.3, y - hh * 0.18, w * 1.6, hh * 1.6); ctx.globalAlpha = a; }
      // Big on screen: swap in the larger file, keeping only a handful decoded.
      if (!it.big && it.small?.ok && w * dpr > 700 && bigCount < 10) { it.big = picture(it.p, "m"); bigCount++; }
      const fa = (im) => (im?.ok ? Math.min(1, (now - im.t) / DUR[2]) : 0);
      const fs = fa(it.small), fb = fa(it.big);
      if (fs < 1 && fb < 1) mount(it, x, y, w, hh, a);
      if (fs > 0) { ctx.globalAlpha = a * fs; ctx.drawImage(it.small, x, y, w, hh); }
      if (fb > 0) { ctx.globalAlpha = a * fb; ctx.drawImage(it.big, x, y, w, hh); }
      if ((fs > 0 && fs < 1) || (fb > 0 && fb < 1)) fading = true;
      ctx.globalAlpha = a;
      ctx.lineWidth = lit ? 3 : 1;
      ctx.strokeStyle = lit ? lightCol : "rgba(255,255,255,0.1)";
      ctx.strokeRect(x - (lit ? 1.5 : 0.5), y - (lit ? 1.5 : 0.5), w + (lit ? 3 : 1), hh + (lit ? 3 : 1));
    }
    ctx.globalAlpha = 1;
    // Frames fade out under the bars instead of being cut off by them.
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = fadeTop; ctx.fillRect(0, 0, W, FADE);
    ctx.fillStyle = fadeBottom; ctx.fillRect(0, H - FADE, W, FADE);
    ctx.globalCompositeOperation = "source-over";
    return fading;
  }
  function tick(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    let moving = false;
    camD += (target - camD) * Math.min(1, dt * 3.2);
    if (Math.abs(target - camD) > 1) moving = true;
    if (!dragging) { theta += vx; vx *= 0.93; if (Math.abs(vx) > 0.0002) moving = true; }
    // Shadows out while a finger turns or pinches the room (or it coasts), back once it settles.
    const busy = (dragging && captured) || pinch0 > 0 || Math.abs(vx) > 0.002;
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
            const step = Math.max(-0.03, Math.min(0.03, ((H / 2 - sy) / d) * Math.min(1, dt * 5)));
            const np = Math.max(-0.6, Math.min(0.6, phi + step));
            if (np === phi) centringY = false;
            phi = np; moving = true;
          } else centringY = false;
        }
      }
    }
    // Left alone, the room sways a little, like air moving through it.
    const idle = now - idleSince;
    if (!reduce.matches && arrived && !dragging && !hover && !focused && !picked && idle > 2500 && idle < 24000) {
      theta += 0.035 * 0.45 * Math.cos(((idle - 2500) / 1000) * 0.45) * dt;
      moving = true;
    }
    const fading = draw(now);
    if ((moving || dragging || fading) && !document.hidden) raf = requestAnimationFrame(tick);
  }
  function kick() { if (!raf) { last = now0(); raf = requestAnimationFrame(tick); } }
  function wake() { idleSince = now0(); kick(); }
  wake();
  // The frontmost frame under a point.
  function hit(cx, cy) {
    const r = canvas.getBoundingClientRect();
    const px = cx - r.left, py = cy - r.top;
    for (let i = order.length - 1; i >= 0; i--) {
      const it = order[i];
      if (!it.s) continue;
      const w = it.w * it.s * it.turn, hh = it.h * it.s;
      if (Math.abs(px - it.sx) <= w / 2 && Math.abs(py - it.sy) <= hh / 2) return it;
    }
    return null;
  }
  // Pointer: a press that doesn't travel is a click on the frame under it.
  const touches = new Map(); let pinch0 = 0, target0 = target;
  field.addEventListener("pointerdown", (e) => {
    touches.set(e.pointerId, e);
    if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch0 = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); target0 = target; }
    dragging = true; moved = 0; captured = false; lastX = e.clientX; lastY = e.clientY; vx = 0; centringY = false; wake();
  });
  field.addEventListener("pointermove", (e) => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, e);
    if (touches.size === 2 && pinch0) {
      const [a, b] = [...touches.values()];
      target = Math.max(R * 0.55, Math.min(R * 3.4, target0 * (pinch0 / Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))));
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
    if (it) select1(it.p, it.el, e);
  });
  field.addEventListener("pointerup", up);
  field.addEventListener("pointercancel", up);
  field.addEventListener("pointerleave", () => { field.classList.remove("is-over"); if (hover) { hover = null; wake(); } });
  field.addEventListener("wheel", (e) => {
    e.preventDefault();
    target = Math.max(R * 0.55, Math.min(R * 3.4, target * Math.exp(e.deltaY * 0.0012)));
    wake();
  }, { passive: false });
  const onPick = (e) => { picked = items.find((it) => it.p.id === e.detail) || null; wake(); };
  stage.addEventListener("pick", onPick);
  // Keyboard: one tab stop; arrows move to the nearest frame in that direction.
  function focusItem(it) {
    focused = it;
    if (it) {
      driftLast = it.p.id;
      $("#announce").textContent = ariaName(it.p);
      const want = -Math.atan2(it.x, -it.z);
      const d = ((want - theta + Math.PI * 3) % (2 * Math.PI)) - Math.PI;
      vx = d * 0.08;
      centringY = it.s ? it.sy < H * 0.2 || it.sy > H * 0.8 : true;
    }
    wake();
  }
  const find = (id) => (id ? items.find((it) => it.p.id === id) : null);
  field.addEventListener("focus", (e) => {
    if (e.target !== field || focused || !field.matches(":focus-visible")) return;
    const back = find(driftRestore) || find(driftLast);
    driftRestore = null;
    focusItem(back || cover);
  });
  field.addEventListener("blur", () => focusItem(null));
  // After the viewer: face the last photograph seen there.
  field._restore = (id) => { const it = find(id); if (!it) return; driftLast = id; driftRestore = id; focusItem(it); };
  field.addEventListener("keydown", (e) => {
    if (e.target !== field) return;
    const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (e.key === "Enter" && focused) { e.preventDefault(); openViewer(focused.p.id); return; }
    if (e.key === "+" || e.key === "=") { target = Math.max(R * 0.55, target * 0.8); wake(); return; }
    if (e.key === "-") { target = Math.min(R * 3.4, target * 1.25); wake(); return; }
    const d = dirs[e.key];
    if (!d) return;
    e.preventDefault();
    if (!focused) { focusItem(find(driftLast) || cover); return; }
    let best = null, bs = Infinity;
    for (const it of items) {
      if (it === focused || !it.s) continue;
      const dx = it.sx - focused.sx, dy = it.sy - focused.sy;
      const along = dx * d[0] + dy * d[1];
      if (along <= 4) continue;
      const score = along + Math.abs(dx * d[1] + dy * d[0]) * 2;
      if (score < bs) { bs = score; best = it; }
    }
    if (best) focusItem(best);
  });
  const onVis = () => { if (!document.hidden) kick(); };
  const onKelvin = () => { readLight(); kick(); };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("kelvin", onKelvin);
  return () => {
    cancelAnimationFrame(raf); ro.disconnect(); clearTimeout(arriveTimer); clearTimeout(holdTimer);
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("kelvin", onKelvin);
    stage.removeEventListener("pick", onPick);
    for (const im of cache.values()) { im.onload = null; im.src = ""; }
    cache.clear();
    canvas.width = canvas.height = 0;
  };
}

// ---------- view: index (a light table) ----------
// Slides in justified rows: every slide in a row shares one height, and its
// date sits right under it. The picks carry a numbered tab.
function renderIndex() {
  const table = h("div", { class: "lighttable" });
  const grid = h("ol", { class: "index" });
  table.append(grid);
  stage.append(table);
  // The picks get their tabs and rule only when they make at least a whole row:
  // one pick alone on its row would read as the only result.
  let block = state.sort === "picks" && rank.size > 0;
  if (block && (activeCount() || state.q) && rank.size < list.length) {
    const cs = getComputedStyle(grid);
    const row = parseFloat(cs.getPropertyValue("--row")) || 210, gap = parseFloat(cs.columnGap) || 0;
    const width = list.filter((p) => rank.has(p.id)).reduce((s, p) => s + ratio(p) * row + gap, -gap);
    block = width >= grid.clientWidth - 2 * (parseFloat(cs.paddingLeft) || 0);
  }
  const lastFeat = block ? Math.max(0, ...rank.values()) : 0;
  let shown = 0;
  const more = () => {
    for (const p of list.slice(shown, shown + 96)) {
      const r = ratio(p), k = block ? rank.get(p.id) : 0;
      grid.append(h("li", { style: `flex:${r.toFixed(3)} 1 calc(${r.toFixed(3)} * var(--row));--ar:${r.toFixed(3)}` },
        h("button", { type: "button", class: k ? "mount is-featured" : "mount", "data-id": p.id, "aria-label": ariaName(p), onclick: () => openViewer(p.id) },
          h("span", { class: "slide" }, img(p), k ? h("span", { class: "tab", "aria-hidden": "true", text: String(p.seq ?? k).padStart(2, "0") }) : null),
          // The date, not the camera's file name; that lives in the viewer's "frame" row.
          h("span", { class: "mount-label", "aria-hidden": "true", text: isFilm(p) ? "film" : shortDate(p) || label(p) }))));
      if (k && k === lastFeat && list.length > lastFeat) grid.append(h("li", { class: "rule", "aria-hidden": "true" }));
    }
    shown = Math.min(list.length, shown + 96);
    sentinel.hidden = shown >= list.length;
  };
  const sentinel = h("button", { type: "button", class: "btn load-more", text: "more", onclick: more });
  table.append(sentinel);
  more();
  const io = new IntersectionObserver((e) => { if (e[0].isIntersecting && !sentinel.hidden) more(); }, { rootMargin: "900px" });
  io.observe(sentinel);
  return () => io.disconnect();
}

// ---------- view: similar ----------
// The build lays photographs out by how they look; each is joined to its two
// nearest look-alikes by a faint line.
function renderConstellation() {
  const wrap = h("div", { class: "constellation", role: "group", "aria-label": "Photographs by likeness. Arrow keys move between them" });
  const plane = h("div", { class: "plane" });
  const n = list.length;
  const S = Math.max(1400, Math.sqrt(n) * 330);
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "links");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", S); svg.setAttribute("height", S);
  svg.setAttribute("viewBox", `0 0 ${S} ${S}`);
  plane.style.width = plane.style.height = `${S}px`;
  plane.append(svg);
  wrap.append(plane);
  const zoomBar = h("div", { class: "zoom-bar" },
    h("button", { type: "button", class: "icon-btn", "aria-label": "Zoom in", onclick: () => sel.transition().duration(DUR[2]).call(z.scaleBy, 1.5) }, icon('<path d="M12 5v14M5 12h14"/>')),
    h("button", { type: "button", class: "icon-btn", "aria-label": "Zoom out", onclick: () => sel.transition().duration(DUR[2]).call(z.scaleBy, 1 / 1.5) }, icon('<path d="M5 12h14"/>')),
    h("button", { type: "button", class: "icon-btn", "aria-label": "Fit", onclick: () => fit(true) }, icon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')));
  stage.append(wrap, zoomBar);
  const pos = new Map();
  const ids = new Set(list.map((p) => p.id));
  for (const p of list) { const [ux, uy] = p.xy || [rnd(p, 1), rnd(p, 2)]; pos.set(p.id, [ux * S, uy * S]); }
  const seen = new Set();
  for (const p of list) {
    for (const q of (p.near || []).filter((id) => ids.has(id)).slice(0, 2)) {
      const key = p.id < q ? `${p.id}|${q}` : `${q}|${p.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const [x1, y1] = pos.get(p.id), [x2, y2] = pos.get(q);
      // Long lines across the field read as a network diagram; only near neighbours are joined.
      if (Math.hypot(x2 - x1, y2 - y1) > S * 0.16) continue;
      const l = document.createElementNS(NS, "line");
      l.setAttribute("x1", x1); l.setAttribute("y1", y1); l.setAttribute("x2", x2); l.setAttribute("y2", y2);
      l.dataset.a = p.id; l.dataset.b = q;
      svg.append(l);
    }
  }
  const stars = [];
  for (const p of list) {
    const [x, y] = pos.get(p.id);
    const r = ratio(p), base = p.featured ? 200 : 150;
    const w = r >= 1 ? base : base * r, hh = r >= 1 ? base / r : base;
    const b = h("button", {
      type: "button", class: "star", "data-id": p.id, "aria-label": ariaName(p),
      style: `left:${(x - w / 2).toFixed(0)}px;top:${(y - hh / 2).toFixed(0)}px;width:${w.toFixed(0)}px;height:${hh.toFixed(0)}px`,
      onclick: (e) => { if (!wrap._dragged) select1(p, e.currentTarget, e); },
      onpointerenter: (e) => { if (e.pointerType === "mouse") light(p.id); }, onpointerleave: (e) => { if (e.pointerType === "mouse") light(null); },
      onfocus: (e) => { light(p.id); if (e.currentTarget.matches(":focus-visible")) show(e.currentTarget); }, onblur: () => light(null),
    }, img(p));
    stars.push(b);
    plane.append(b);
  }
  function light(id) {
    plane.classList.toggle("is-tracing", !!id);
    svg.querySelectorAll("line.on").forEach((l) => l.classList.remove("on"));
    plane.querySelectorAll(".star.near").forEach((b) => b.classList.remove("near"));
    if (!id) return;
    plane.querySelector(`.star[data-id="${id}"]`)?.classList.add("near");
    svg.querySelectorAll(`line[data-a="${id}"], line[data-b="${id}"]`).forEach((l) => {
      l.classList.add("on");
      plane.querySelector(`.star[data-id="${l.dataset.a === id ? l.dataset.b : l.dataset.a}"]`)?.classList.add("near");
    });
  }
  const onPick = (e) => {
    light(e.detail);
    // The peek strip must never sit on the zoom buttons.
    zoomBar.style.transform = "";
    if (e.detail && !peek.hidden) {
      const over = zoomBar.getBoundingClientRect().bottom - peek.getBoundingClientRect().top + 12;
      if (over > 0) zoomBar.style.transform = `translateY(${-over}px)`;
    }
  };
  stage.addEventListener("pick", onPick);
  let kNow = 1;
  const z = d3zoom().scaleExtent([0.1, 3]).on("zoom", (e) => {
    kNow = e.transform.k;
    plane.style.transform = `translate(${e.transform.x}px, ${e.transform.y}px) scale(${e.transform.k})`;
    wrap.style.setProperty("--k", e.transform.k);
    // Close up, the lines have done their job: they fade above 1.5x.
    wrap.style.setProperty("--edge", String(Math.max(0, Math.min(1, (2 - e.transform.k) / 0.5))));
    if (e.sourceEvent && /move/.test(e.sourceEvent.type)) wrap._dragged = true;
  }).on("start", () => { wrap._dragged = false; });
  const sel = select(wrap).call(z).on("dblclick.zoom", null);
  // Keep a keyboard-focused frame on screen.
  function show(el) {
    const [x, y] = pos.get(el.dataset.id);
    const r = el.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    if (r.left < wr.left + 40 || r.right > wr.right - 40 || r.top < wr.top + 40 || r.bottom > wr.bottom - 40) {
      (reduce.matches ? sel : sel.transition().duration(DUR[2])).call(z.translateTo, x, y);
    }
  }
  // Open close enough that frames are big enough to pick, centred on the densest cluster.
  let centre = list[0]?.id;
  function fit(whole) {
    const W = wrap.clientWidth, H = wrap.clientHeight;
    const kFit = Math.min(W / S, H / S) * 0.98;
    let k = kFit, cx = S / 2, cy = S / 2;
    if (!whole) {
      k = Math.max(kFit, 64 / 150);
      let best = 0;
      for (const p of list) {
        const [x, y] = pos.get(p.id);
        let c = 0;
        for (const q of list) { const [x2, y2] = pos.get(q.id); if (Math.abs(x - x2) < W / k / 2 && Math.abs(y - y2) < H / k / 2) c++; }
        if (c > best) { best = c; cx = x; cy = y; centre = p.id; }
      }
    }
    const t = zoomIdentity.translate(W / 2 - cx * k, H / 2 - cy * k).scale(k);
    (whole && !reduce.matches ? sel.transition().duration(DUR[3]) : sel).call(z.transform, t);
  }
  fit(false);
  const rv = rove(wrap, stars, (el) => pos.get(el.dataset.id));
  rv.set(stars.find((b) => b.dataset.id === centre) || stars[0]);
  wrap.addEventListener("keydown", (e) => {
    if (e.key === "+" || e.key === "=") sel.transition().duration(DUR[2]).call(z.scaleBy, 1.4);
    if (e.key === "-") sel.transition().duration(DUR[2]).call(z.scaleBy, 1 / 1.4);
  });
  return () => { sel.on(".zoom", null); stage.removeEventListener("pick", onPick); void kNow; };
}

// ---------- view: colour wheel ----------
function renderSpectrum() {
  const n = list.length;
  const size = Math.max(4.6, Math.min(13, 44 / Math.sqrt(n + 1)));
  const wheel = h("div", { class: "spectrum", style: `--thumb:${size}%`, role: "group", "aria-label": "Photographs by colour. Arrow keys move between them" });
  const ordered = list.slice().sort((a, b) => colourKey(a) - colourKey(b));
  const neutrals = ordered.filter(neutral);
  const spiral = new Map(neutrals.map((p, i) => [p.id, i]));
  const at = new Map(), dots = [];
  for (const p of ordered) {
    let x, y;
    if (neutral(p)) {
      const i = spiral.get(p.id), a = i * 2.39996, r = 0.25 * Math.sqrt((i + 0.5) / neutrals.length);
      x = 50 + 50 * r * Math.cos(a); y = 50 + 50 * r * Math.sin(a);
    } else {
      const a = ((p.hue || 0) - 90 + (rnd(p, 4) - 0.5) * 10) * Math.PI / 180;
      const r = 0.36 + 0.55 * Math.min(1, (p.sat || 0) / 0.6) + (rnd(p, 5) - 0.5) * 0.08;
      x = 50 + 50 * r * Math.cos(a); y = 50 + 50 * r * Math.sin(a);
    }
    const b = h("button", { type: "button", class: "hue-dot", "data-id": p.id, "aria-label": ariaName(p),
      style: `left:${x.toFixed(2)}%;top:${y.toFixed(2)}%`, onclick: (e) => select1(p, e.currentTarget, e) }, img(p));
    at.set(b, [x, y]);
    dots.push(b);
    wheel.append(b);
  }
  stage.append(h("div", { class: "spectrum-wrap" }, wheel));
  rove(wheel, dots, (el) => at.get(el));
}

// ---------- view: time ----------
// A calendar of months, sized to fill the screen. Film has its own row: a
// scan date is not the day a frame was taken.
function renderTimeline() {
  const pool = listSkipping("month");
  const byMonth = new Map();
  for (const p of pool) {
    if (!p._month) continue;
    const e = byMonth.get(p._month) || { n: 0, ps: [] };
    e.n++; e.ps.push(p);
    byMonth.set(p._month, e);
  }
  const film = listSkipping("medium").filter((p) => isFilm(p) && matches(p, "month"));
  const hasFilm = all.some(isFilm);
  const years = [...new Set(all.filter((p) => p.year && !isFilm(p) && p._month).map((p) => p.year))].sort((a, b) => b - a);
  const wrap = h("div", { class: "time" });
  wrap.append(h("div", { class: "time-head", "aria-hidden": "true" }, h("span"), ...MONTHS.map((m, i) => h("span", { text: String(i + 1).padStart(2, "0") }))));
  const central = (ps) => ps.slice().sort((a, b) => ps.reduce((s, q) => s + dist(a, q), 0) - ps.reduce((s, q) => s + dist(b, q), 0))[0];
  // Up to three frames of a month, as a contact strip: the cover or the picks first.
  const reps = (ps) => {
    const first = ps.find((p) => p.cover) || ps.slice().sort((a, b) => (a.seq ?? 99) - (b.seq ?? 99)).find((p) => p.featured) || central(ps);
    const rest = sequence(ps.filter((p) => p !== first), first).slice(0, 2);
    return [first, ...rest];
  };
  const cell = (ps, n, on, aria, num, onclick) => h("li", {}, h("button", { type: "button", class: on ? "month is-on" : "month", style: `--c:${ps[0].avg || "#888"}`,
    "aria-label": aria, "aria-pressed": on ? "true" : "false", onclick },
    ...reps(ps).map((p) => h("img", { src: p.src.s, alt: "", loading: "lazy", decoding: "async", style: `object-position:${focusPos(p)}` })),
    num ? h("span", { class: "m-num", "aria-hidden": "true", text: num }) : null,
    h("span", { class: "m-n", "aria-hidden": "true", text: String(n) })));
  for (const y of years) {
    const row = h("ol", { class: "time-row", "aria-label": String(y) });
    for (let m = 1; m <= 12; m++) {
      const key = `${y}-${String(m).padStart(2, "0")}`;
      const e = byMonth.get(key);
      const num = String(m).padStart(2, "0");
      if (!e) { row.append(h("li", { class: "m-none", "aria-hidden": "true" }, h("span", { class: "m-num", text: num }))); continue; }
      row.append(cell(e.ps, e.n, state.month === key, `${MONTHS[m - 1]} ${y}, ${plural(e.n)}`, num,
        () => go(() => { state.month = key; state.view = "index"; }, { drill: true })));
    }
    wrap.append(h("section", { class: "time-year" }, h("h2", { text: String(y) }), row));
  }
  if (hasFilm) {
    const on = state.sel.medium.has("film") && state.sel.medium.size === 1;
    const row = h("ol", { class: "time-row", "aria-label": "Film" });
    if (film.length) row.append(cell(film, film.length, on, `Film, ${plural(film.length)}`, "",
      () => go(() => { state.sel.medium.clear(); state.sel.medium.add("film"); state.view = "index"; }, { drill: true })));
    else row.append(h("li", { class: "m-none", "aria-hidden": "true" }));
    wrap.append(h("section", { class: "time-year time-film" }, h("h2", { text: "film" }), row));
  }
  stage.append(wrap);
  // The calendar fills the room: cells as wide as the screen allows, rows as tall
  // as the height allows (up to 1.5 times their width), the block centred. A tall
  // cell shows its month as a strip of up to three frames.
  const fitCells = () => {
    // A phone on its side has the width for a whole year per row.
    const phone = mqPhone.matches, half = phone && !(window.innerWidth >= 640 && window.innerWidth > window.innerHeight);
    const cols = half ? 6 : 12, gap = phone ? 4 : 6, labelW = phone ? 44 : 64;
    const rows = years.length * (half ? 2 : 1) + (hasFilm ? 1 : 0);
    const top = stage.getBoundingClientRect().top + window.scrollY;
    const avW = wrap.clientWidth - parseFloat(getComputedStyle(wrap).paddingLeft) * 2 - labelW;
    const chrome = (phone ? 24 : 40) + (phone ? 0 : 24) + (years.length + 1) * (phone ? 10 : 8) + (phone ? 80 : 0);
    const avH = window.innerHeight - top - chrome;
    const cw = Math.floor(Math.max(phone ? 40 : 44, Math.min((avW - gap * (cols - 1)) / cols, 160)));
    const ch = Math.floor(Math.max(Math.min(cw, phone ? 40 : 44), Math.min(cw * 1.5, (avH - gap * rows) / rows)));
    wrap.style.setProperty("--cell", `${cw}px`);
    wrap.style.setProperty("--cell-h", `${ch}px`);
    wrap.style.setProperty("--cols", String(cols));
    wrap.classList.toggle("is-strip", ch >= cw * 1.25);
    wrap.style.paddingTop = "";
    const used = wrap.scrollHeight;
    const room = window.innerHeight - top - (phone ? 80 : 0);
    if (room > used) wrap.style.paddingTop = `${Math.floor((room - used) / 2) + (phone ? 12 : 16)}px`;
  };
  fitCells();
  const ro = new ResizeObserver(fitCells);
  ro.observe(stage);
  return () => ro.disconnect();
}

// ---------- view: log (a departures board) ----------
// By place when places are known; until then one row per month out shooting.
function boardKey() { return all.length && all.filter((p) => p.place).length >= all.length * 0.6 ? "place" : "month"; }
function renderDepartures() {
  const key = boardKey();
  const rows = new Map();
  const add = (v, p, extra) => {
    const r = rows.get(v) || { v, n: 0, ps: [], years: new Set(), days: new Set(), ...extra };
    r.n++; r.ps.push(p); if (p.year) r.years.add(p.year); if (p._day) r.days.add(p._day);
    rows.set(v, r);
  };
  if (key === "place") for (const p of listSkipping("place")) { if (p.place) add(lc(p.place), p); }
  else {
    for (const p of listSkipping("month")) if (p._month) add(p._month, p);
    for (const p of listSkipping("medium").filter((q) => isFilm(q) && matches(q, "month"))) add("film", p, { film: true });
  }
  const sorted = [...rows.values()].sort(key === "place" ? (a, b) => b.n - a.n || a.v.localeCompare(b.v) : (a, b) => (!!a.film - !!b.film) || b.v.localeCompare(a.v));
  const wrap = h("div", { class: "board-wrap" });
  stage.append(wrap);
  const phone = window.innerWidth <= 640;
  // Flaps stay readable on a phone: 14px everywhere, and fewer columns instead.
  const flapPx = 14;
  const nw = Math.max(2, String(Math.max(0, ...sorted.map((r) => r.n))).length);
  const pad = (n) => String(n).padStart(nw, "0");
  const lightOf = (r) => { const c = {}; r.ps.forEach((p) => p.time && (c[p.time] = (c[p.time] || 0) + 1)); return Object.keys(c).sort((a, b) => c[b] - c[a])[0] || ""; };
  const camerasOf = (r) => { const c = [...new Set(r.ps.map((p) => lc(p.camera)).filter(Boolean))].sort(); return c.length ? c.join("/") : "—"; };
  // [name, value, width, right-aligned]
  const cols = key === "place"
    ? [["place", (r) => r.v, 18], ["years", (r) => { const y = [...r.years].sort(); return y.length ? (y[0] === y.at(-1) ? `${y[0]}` : `${y[0]}-${String(y.at(-1)).slice(2)}`) : ""; }, 7], ["frames", (r) => pad(r.n), nw, true]]
    : [["month", (r) => (r.film ? "film" : `${mon(Number(r.v.slice(5)) - 1)} ${r.v.slice(0, 4)}`), 8],
       ["frames", (r) => pad(r.n), nw, true],
       ["days", (r) => (r.film ? "" : String(r.days.size).padStart(2, "0")), 2, true],
       ["camera", (r) => (r.film ? "—" : camerasOf(r)), Math.max(1, ...sorted.map((r) => (r.film ? 1 : camerasOf(r).length)))],
       ["light", (r) => (r.film ? "" : lightOf(r)), 7]];
  // Fit the board to the screen: drop the least useful columns first.
  // The board's own frame and padding, and the page gutters, come off the width.
  const gutter = parseFloat(getComputedStyle(wrap).paddingLeft) || 16;
  const avail = Math.min((wrap.clientWidth || window.innerWidth) - 2 * gutter, 980) - (phone ? 34 : 54);
  const per = flapPx * 1.05 + 2, colGap = phone ? 10 : 18;
  const width = () => cols.reduce((s, c) => s + Math.max(c[2] * per, c[0].length * 7), 0) + (cols.length - 1) * colGap;
  // On a phone: month · frames · days. Camera and light stay in the filters and the viewer.
  if (phone) for (const drop of ["camera", "light"]) { const i = cols.findIndex((c) => c[0] === drop); if (i > 0) cols.splice(i, 1); }
  for (const drop of ["light", "days", "years", "camera"]) {
    if (width() <= avail) break;
    const i = cols.findIndex((c) => c[0] === drop);
    if (i > 0) cols.splice(i, 1);
  }
  const GLYPH = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const timers = [];
  const flaps = (text, w, seed, right) => {
    const t = String(text).toUpperCase();
    const s = (right ? t.padStart(w) : t.padEnd(w)).slice(0, w);
    return h("span", { class: "flaps", "aria-hidden": "true" }, [...s].map((ch, i) => {
      const el = h("span", { class: "flap", text: ch === " " ? " " : ch });
      if (!reduce.matches && ch !== " ") {
        let k = 3 + ((i + seed) % 4);
        el.textContent = GLYPH[(i * 11 + seed) % GLYPH.length];
        const t = setInterval(() => { if (--k <= 0) { el.textContent = ch; clearInterval(t); } else el.textContent = GLYPH[(k * 13 + i + seed) % GLYPH.length]; }, 42);
        timers.push(t);
      }
      return el;
    }));
  };
  const board = h("table", { class: "board board-housing" },
    h("caption", { class: "visually-hidden", text: key === "place" ? "Places" : "Months out shooting" }),
    h("thead", {}, h("tr", {}, ...cols.map(([name, , , right]) => h("th", { scope: "col", class: right ? "c-n" : "", text: name })))));
  const tb = h("tbody");
  sorted.slice(0, 80).forEach((r, ri) => {
    const pick = () => go(() => {
      if (key === "place") { state.sel.place.clear(); state.sel.place.add(r.v); }
      else if (r.film) { state.sel.medium.clear(); state.sel.medium.add("film"); }
      else state.month = r.v;
      state.view = "index";
    }, { drill: true });
    const on = key === "place" ? state.sel.place.has(r.v) : r.film ? state.sel.medium.has("film") && state.sel.medium.size === 1 : state.month === r.v;
    const cells = cols.map(([, fn, w, right], i) => {
      const text = fn(r);
      if (i === 0) {
        const spoken = r.film ? "Film" : key === "place" ? cap(text) : `${MONTHS[Number(r.v.slice(5)) - 1]} ${r.v.slice(0, 4)}`;
        return h("th", { scope: "row" }, h("button", { type: "button", class: on ? "board-go is-on" : "board-go", onclick: pick, "aria-pressed": on ? "true" : "false", "aria-label": `${spoken}, ${plural(r.n)}` }, flaps(text, w, ri * 3)));
      }
      return h("td", { class: right ? "c-n" : "" }, flaps(text, w, ri * 3 + i, right), h("span", { class: "visually-hidden", text }));
    });
    tb.append(h("tr", { class: on ? "is-on" : "", onclick: (e) => { if (!e.target.closest("button")) pick(); } }, ...cells));
  });
  board.append(tb);
  wrap.append(board);
  return () => timers.forEach(clearInterval);
}

function renderView() {
  teardown?.(); teardown = null;
  if (!peek.hidden) { hidePeek(true); if (history.state?.layer === "peek") history.replaceState(null, "", here()); }
  stage.replaceChildren();
  stage.dataset.view = state.view;
  document.body.dataset.view = state.view;
  document.body.classList.toggle("fixed-view", ["drift", "constellation", "spectrum"].includes(state.view));
  document.querySelectorAll(".views [data-view]").forEach((b) => b.setAttribute("aria-current", b.dataset.view === state.view ? "true" : "false"));
  fitViews();
  document.body.classList.toggle("archive-empty", !all.length);
  if (!all.length) { stage.append(h("div", { class: "nothing" }, h("p", { text: "no photographs yet" }))); return; }
  if (!list.length) {
    stage.append(h("div", { class: "nothing" }, h("p", { text: "nothing matches" }),
      h("button", { type: "button", class: "btn", text: "clear", onclick: () => { clearAll(); $("#q").focus(); } })));
    return;
  }
  const fn = { drift: renderDrift, index: renderIndex, constellation: renderConstellation, spectrum: renderSpectrum, timeline: renderTimeline, departures: renderDepartures }[state.view];
  teardown = fn() || null;
}

let lastKey = "";
function update() {
  const hits = compute();
  const total = all.length;
  const count = total ? (list.length === total ? `${total}` : `${list.length}/${total}`) : "";
  $("#count").textContent = count;
  $("#status-count").textContent = list.length === total ? "" : count;
  $("#q").placeholder = mqNarrow.matches && total ? `search ${total}` : "search";
  $("#announce").textContent = total ? `${list.length} of ${plural(total)}` : "";
  const done = $("#filters-done");
  done.textContent = list.length ? `show ${list.length}` : "nothing matches";
  done.disabled = !list.length;
  $("#play").disabled = !list.length;
  renderFacets(hits);
  renderChips();
  renderSort();
  const key = `${state.view}|${state.sort}|${list.map((p) => p.id).join(",")}|${state.month}|${state.day}|${[...state.sel.medium].join()}`;
  if (key !== lastKey) { lastKey = key; renderView(); }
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
  viewer.close();
  state.photo = null;
  mutate();
  history.pushState(null, "", urlFor());
  update();
  window.scrollTo(0, 0);
  ($("#chips").querySelector(".chip") || stage).focus({ preventScroll: true });
}
const specLink = (text, spoken, mutate, extra) => h("button", { type: "button", class: "spec-link", "aria-label": spoken, onclick: () => viewerFilter(mutate) }, extra || null, text);
function showPhoto(i) {
  if (!viewList.length) return;
  zoomTo(1);
  current = (i + viewList.length) % viewList.length;
  const p = viewList[current];
  state.photo = p.id;
  const im = $("#viewer-img");
  const frame = $("#viewer-frame");
  im.classList.remove("in");
  frame.style.setProperty("--ar", ratio(p).toFixed(4));
  frame.style.setProperty("--avg", p.avg || "transparent");
  im.onload = () => im.classList.add("in");
  im.src = p.src.m;
  im.srcset = `${p.src.m} 1400w, ${p.src.l} 2048w`;
  im.sizes = "100vw";
  im.alt = altText(p);
  if (im.complete) im.classList.add("in");
  $("#viewer-pos").textContent = `${current + 1}/${viewList.length}`;
  const film = isFilm(p);
  const when = film ? `film · ${scanWords(p)}` : [shortDate(p), clock(p)].filter(Boolean).join(" · ");
  // Under the photo: one line. In the details: each fact once, each one a way in.
  $("#viewer-line").textContent = [p.title || p.place, when, p.time, p.camera && lc(p.camera)].filter(Boolean).join("  ·  ");
  const title = $("#viewer-title");
  title.replaceChildren();
  if (p.title || p.place) title.append(p.title || p.place);
  else if (film) title.append(specLink("film", null, () => { state.sel.medium.clear(); state.sel.medium.add("film"); }), `, ${scanWords(p)}`);
  // The date in the heading is a link, named by its own text, so the heading reads as a title.
  else if (p._day) title.append(specLink(shortDate(p), null, () => { state.day = p._day; state.view = "index"; }), clock(p) ? `, ${clock(p)}` : "");
  else title.append(label(p));
  $("#viewer-caption").textContent = p.caption || "";
  $("#viewer-caption").hidden = !p.caption;
  const spec = $("#viewer-spec");
  spec.replaceChildren();
  const row = (k, v) => v && spec.append(h("div", {}, h("dt", { text: k }), h("dd", {}, v)));
  const fam = family(p);
  if ((p.title || p.place) && !film && p._day) row("date", specLink(`${shortDate(p)}${clock(p) ? `, ${clock(p)}` : ""}`, `Show photographs from ${spokenDay(p)}`, () => { state.day = p._day; state.view = "index"; }));
  if (p.place && p.title) row("place", specLink(lc(p.place), `Show photographs from ${p.place}`, () => state.sel.place.add(lc(p.place))));
  if (p.time && !film) row("light", specLink(lc(p.time), `Show ${lc(p.time)} photographs`, () => state.sel.light.add(lc(p.time))));
  if (fam) row("colour", specLink(fam, `Show ${fam === BW ? "black & white" : fam} photographs`, () => state.sel.colour.add(fam), h("span", { class: "spec-swatch", style: `background:${FAMILY[fam] || p.avg}` })));
  if (p.camera) row("camera", specLink(lc(p.camera), `Show ${cap(lc(p.camera))} photographs`, () => state.sel.camera.add(lc(p.camera))));
  if (p.medium && !(film && !(p.title || p.place))) row("medium", specLink(lc(p.medium), `Show ${lc(p.medium)} photographs`, () => state.sel.medium.add(lc(p.medium))));
  if (p.series) row("series", specLink(lc(p.series), `Show the series ${p.series}`, () => state.sel.series.add(lc(p.series))));
  if (p.tags?.length) row("tags", h("span", { class: "spec-tags" }, ...p.tags.map((t) => specLink(lc(t), `Show photographs tagged ${t}`, () => state.sel.tag.add(lc(t))))));
  row("lens", p.lens); row("exposure", exposure(p));
  row("frame", p.frame);
  $("#viewer-palette").replaceChildren(...(p.palette || []).map((col) => h("span", { style: `background:${col}` })));
  const near = $("#viewer-near");
  near.replaceChildren(...(p.near || []).map((id) => byId.get(id)).filter(Boolean).map((q) =>
    h("button", { type: "button", class: "near-thumb", "aria-label": ariaName(q), onclick: () => jumpTo(q.id) }, img(q))));
  $("#announce").textContent = `${current + 1} of ${viewList.length}, ${ariaName(p)}`;
  writeURL();
  const nx = viewList[(current + 1) % viewList.length];
  if (nx) new Image().src = nx.src.m;
}
function jumpTo(id) {
  let i = viewList.findIndex((p) => p.id === id);
  if (i < 0) { viewList = all.slice(); i = viewList.findIndex((p) => p.id === id); }
  if (i >= 0) showPhoto(i);
}
// Every layer (filters, photograph, details) is a history entry: Back folds
// away the top one, Forward brings it back.
function openViewer(id, { push = true } = {}) {
  viewList = list.length ? list.slice() : all.slice();
  let i = viewList.findIndex((p) => p.id === id);
  if (i < 0) { viewList = all.slice(); i = viewList.findIndex((p) => p.id === id); }
  if (i < 0) return;
  if (!viewer.open) {
    setInfo(false, true);
    viewer.showModal();
    if (push) { state.photo = id; pushState({ layer: "viewer" }, urlFor()); }
  }
  showPhoto(i);
  $("#viewer-close").focus();
}
function closeViewer() {
  if (!viewer.open) return;
  const L = history.state?.layer;
  if (L === "details") { history.go(-2); return; }
  if (L === "viewer") { history.back(); return; }
  viewer.close();
}
function setInfo(open, quiet) {
  if (!quiet && open !== viewer.classList.contains("info-open")) {
    if (open) pushState({ layer: "details" }, urlFor());
    else if (history.state?.layer === "details") { history.back(); return; }
  }
  const panel = $("#viewer-panel");
  // A closed panel is out of reach: no Tab, no screen reader swipe into it.
  const inside = panel.contains(document.activeElement);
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
  // Back with the peek strip up just puts it away.
  if (!peek.hidden && L !== "peek") { hidePeek(true); if (urlFor() === here() || urlFor() === location.search) return; }
  if (!amb.hidden && L !== "play") { ambClose(true); return; }
  const drawerOpen = document.body.classList.contains("filters-open");
  // Back from the drawer folds it away and keeps what was chosen there, as a
  // new place after the unfiltered one (which stays Back-able).
  if (drawerOpen && L !== "drawer") {
    const changed = urlFor() !== drawerFrom;
    setFilters(false, true);
    if (changed) history.pushState(null, "", urlFor());
    return;
  }
  if (viewer.open) {
    if (L === "details") { setInfo(true, true); return; }
    if (L === "viewer") { setInfo(false, true); history.replaceState(e.state, "", urlFor()); return; }
    quietClose = "history";
    viewer.close();
    state.photo = null;
    history.replaceState(e.state, "", urlFor());
    if (L === "drawer") setFilters(true, true);
    return;
  }
  // Otherwise this is a move between places, or Forward into a layer.
  readURL(); $("#q").value = state.q;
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
  } else stage.focus({ preventScroll: true });
});
viewer.addEventListener("keydown", (e) => {
  if (e.target.closest?.(".viewer-panel") && /^Arrow/.test(e.key) && e.target.matches("input, textarea")) return;
  if (zoomK > 1 && /^Arrow/.test(e.key)) {
    e.preventDefault();
    const d = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }[e.key];
    panBy(d[0], d[1]); return;
  }
  if (e.key === "ArrowRight") { e.preventDefault(); showPhoto(current + 1); }
  if (e.key === "ArrowLeft") { e.preventDefault(); showPhoto(current - 1); }
  if (e.key === "i") setInfo(!viewer.classList.contains("info-open"));
  if (e.key === "z") zoomTo(zoomK > 1 ? 1 : 2);
});
$("#viewer-prev").addEventListener("click", () => showPhoto(current - 1));
$("#viewer-next").addEventListener("click", () => showPhoto(current + 1));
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
function swipe(el, { next, prev, close, follow, off }) {
  let x0 = 0, y0 = 0, active = false, dirty = false;
  const fingers = new Set();
  // Only undo what the swipe itself did (the frame's transform also carries the zoom).
  const reset = () => { if (follow && dirty) { follow.style.transform = ""; follow.style.opacity = ""; } dirty = false; };
  const abort = () => { if (active) { active = false; reset(); } };
  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return;
    fingers.add(e.pointerId);
    if (fingers.size > 1 || pageZoomed() || off?.()) { abort(); return; }
    if (e.target.closest("button")) return;
    active = true; x0 = e.clientX; y0 = e.clientY;
  });
  el.addEventListener("pointermove", (e) => {
    if (!active) return;
    if (fingers.size > 1 || pageZoomed() || off?.()) { abort(); return; }
    if (!follow) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    dirty = true;
    if (Math.abs(dx) > Math.abs(dy)) follow.style.transform = `translateX(${dx}px)`;
    else if (dy > 0) { follow.style.transform = `translateY(${dy}px) scale(${1 - Math.min(0.15, dy / 2000)})`; follow.style.opacity = String(1 - Math.min(0.6, dy / 400)); }
  });
  const up = (e) => {
    fingers.delete(e.pointerId);
    if (!active) return; active = false;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    reset();
    if (e.type !== "pointerup") return;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.2) (dx < 0 ? next : prev)();
    else if (dy > 90 && Math.abs(dy) > Math.abs(dx) && close) close();
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
}
swipe(vStage, { next: () => showPhoto(current + 1), prev: () => showPhoto(current - 1), close: closeViewer, follow: vFrame, off: () => zoomK > 1 });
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
// In "picks" it plays the twelve, then offers the rest.
const amb = $("#ambient");
const ambImgs = amb.querySelectorAll(".ambient-img");
let ai = 0, layer = 0, timer = 0, paused = false, ambList = [], ambRest = [], idleT = 0;
function ambShow(i) {
  if (!ambList.length) return;
  if (i >= ambList.length && ambRest.length) { offerRest(); return; }
  ai = (i + ambList.length) % ambList.length;
  $("#ambient-more").hidden = true;
  const p = ambList[ai];
  layer ^= 1;
  const a = ambImgs[layer], b = ambImgs[layer ^ 1];
  a.onload = () => { a.classList.add("on"); b.classList.remove("on"); };
  a.src = p.src.l; a.alt = altText(p); b.alt = "";
  const when = isFilm(p) ? `film · ${scanWords(p)}` : [shortDate(p), clock(p)].filter(Boolean).join(" · ");
  $("#ambient-meta").textContent = [p.title || p.place, when, p.time, p.camera && lc(p.camera)].filter(Boolean).join("   ·   ");
  const nx = ambList[ai + 1] || ambRest[0] || ambList[0];
  if (nx) new Image().src = nx.src.l;
  schedule();
}
function offerRest() {
  clearTimeout(timer);
  const more = $("#ambient-more");
  more.textContent = `all ${ambList.length + ambRest.length}`;
  more.hidden = false;
  ambAwake();
  more.focus();
}
$("#ambient-more").addEventListener("click", () => {
  const at = ambList.length;
  ambList = ambList.concat(ambRest); ambRest = [];
  ambShow(at);
  $("#ambient-next").focus();
});
function schedule() { clearTimeout(timer); if (!paused) timer = setTimeout(() => ambShow(ai + 1), 7000); }
// The controls come back on any pointer move or key, and go after 2.5s alone.
function ambAwake() {
  amb.classList.remove("is-idle");
  clearTimeout(idleT);
  idleT = setTimeout(() => { if (!amb.hidden && $("#ambient-more").hidden) amb.classList.add("is-idle"); }, 2500);
}
["pointermove", "pointerdown", "keydown"].forEach((t) => amb.addEventListener(t, ambAwake));
function ambOpen() {
  if (!list.length) return;
  const feat = state.sort === "picks" ? list.filter((p) => p.featured) : [];
  if (feat.length && feat.length < list.length) { ambList = feat.slice(); ambRest = spaceBursts(list.filter((p) => !p.featured)); }
  else { ambList = spaceBursts(list); ambRest = []; }
  // The slideshow is a layer: Back (or an edge swipe on a phone) ends it, not the visit.
  pushState({ layer: "play" }, here());
  amb.hidden = false;
  document.body.classList.add("ambient-on");
  paused = reduce.matches;
  setPause();
  amb.requestFullscreen?.().catch(() => {});
  ambShow(0);
  ambAwake();
  $("#ambient-close").focus();
}
// fromHistory: history already moved, so only put the slideshow away.
function ambClose(fromHistory) {
  if (amb.hidden) return;
  if (!fromHistory && history.state?.layer === "play") { history.back(); return; }
  clearTimeout(timer); clearTimeout(idleT);
  amb.hidden = true;
  amb.classList.remove("is-idle");
  document.body.classList.remove("ambient-on");
  $("#ambient-more").hidden = true;
  ambImgs.forEach((x) => { x.classList.remove("on"); x.removeAttribute("src"); });
  const back = () => $("#play").focus();
  // Leaving full screen steals focus, so give it back once that has happened.
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}).finally(back);
  else back();
}
function setPause() {
  const b = $("#ambient-pause");
  b.setAttribute("aria-pressed", String(paused));
  b.setAttribute("aria-label", paused ? "Play" : "Pause");
  b.replaceChildren(icon(paused ? '<path d="M8 5.5v13l10.5-6.5z"/>' : '<path d="M8 5v14M16 5v14"/>'));
}
$("#play").addEventListener("click", ambOpen);
$("#ambient-close").addEventListener("click", () => ambClose());
$("#ambient-next").addEventListener("click", () => ambShow(ai + 1));
$("#ambient-prev").addEventListener("click", () => ambShow(ai - 1));
$("#ambient-pause").addEventListener("click", () => { paused = !paused; setPause(); schedule(); });
swipe(amb, { next: () => ambShow(ai + 1), prev: () => ambShow(ai - 1), close: () => ambClose() });
amb.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.preventDefault(); ambClose(); }
  if (e.key === "ArrowRight") ambShow(ai + 1);
  if (e.key === "ArrowLeft") ambShow(ai - 1);
  if (e.key === " " && !e.target.closest("button")) { e.preventDefault(); paused = !paused; setPause(); schedule(); }
  if (e.key === "Tab") {
    const f = [...amb.querySelectorAll("button:not([hidden])")];
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1).focus(); }
    else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
  }
});
document.addEventListener("fullscreenchange", () => {
  if (document.fullscreenElement) return;
  if (!amb.hidden) ambClose(); else if (document.activeElement === document.body) $("#play").focus();
});

// ---------- search: an empty box offers a few ways in ----------
const sugg = $("#suggest");
function suggestions() {
  const have = (key, v) => all.some((p) => p._values[key].includes(v));
  const years = [...new Set(all.flatMap((p) => p._values.year))].sort();
  const picks = [["light", "night"], ["medium", "film"], ["camera", "canon"], ["year", years[0]], ["colour", BW], ["light", "evening"]]
    .filter(([k, v]) => v && have(k, v) && !state.sel[k].has(v)).slice(0, 6);
  sugg.replaceChildren(...picks.map(([k, v]) => h("button", { type: "button", class: "chip", text: v, "aria-label": `Show ${v === BW ? "black & white" : v} photographs`,
    onpointerdown: (e) => e.preventDefault(),
    onclick: () => { hideSuggest(); go(() => state.sel[k].add(v)); } })));
  return picks.length;
}
function hideSuggest() { sugg.hidden = true; }
const q = $("#q");
q.addEventListener("focus", () => { if (!q.value && all.length && suggestions()) sugg.hidden = false; });
q.addEventListener("blur", () => setTimeout(() => { if (!sugg.contains(document.activeElement)) hideSuggest(); }, 0));
sugg.addEventListener("focusout", (e) => { if (!sugg.contains(e.relatedTarget) && e.relatedTarget !== q) hideSuggest(); });
q.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !sugg.hidden) { e.preventDefault(); e.stopPropagation(); hideSuggest(); }
  if (e.key === "ArrowDown" && !sugg.hidden) { e.preventDefault(); sugg.querySelector("button")?.focus(); }
});
sugg.addEventListener("keydown", (e) => {
  const bs = [...sugg.querySelectorAll("button")], i = bs.indexOf(document.activeElement);
  if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); bs[(i + 1) % bs.length]?.focus(); }
  if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); (i <= 0 ? q : bs[i - 1]).focus(); }
  if (e.key === "Escape") { hideSuggest(); q.focus(); }
});

// ---------- controls ----------
let qt = 0;
q.addEventListener("input", (e) => {
  if (e.target.value) hideSuggest(); else if (suggestions()) sugg.hidden = false;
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
q.addEventListener("keydown", (e) => { if (e.key === "Enter") searchEntry = false; });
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
  go(() => { state.q = ""; q.value = ""; state.month = null; state.day = null; state.sort = "picks"; for (const f of FACETS) state.sel[f.key].clear(); state.view = "drift"; });
  window.scrollTo(0, 0);
});
const panel = $("#filters"), veil = $("#veil"), openBtn = $("#filters-open");
const behind = () => [$(".skip"), $(".bar"), $(".deck"), $("#status"), stage];
function setFilters(open, fromHistory) {
  if (open === document.body.classList.contains("filters-open")) return;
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
  document.body.classList.toggle("filters-open", open);
  openBtn.setAttribute("aria-expanded", String(open));
  veil.hidden = !open;
  panel.inert = !open;
  behind().forEach((el) => (el.inert = open));
  if (open) panel.querySelector(":is(summary, input, button):not([hidden]):not(:disabled)")?.focus();
  else openBtn.focus({ preventScroll: true });
}
panel.inert = true;
openBtn.addEventListener("click", () => setFilters(!document.body.classList.contains("filters-open")));
$("#filters-close").addEventListener("click", () => setFilters(false));
$("#filters-done").addEventListener("click", () => setFilters(false));
veil.addEventListener("click", () => setFilters(false));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.body.classList.contains("filters-open")) setFilters(false);
  if (e.key === "Escape" && !peek.hidden) hidePeek();
  const typing = /input|select|textarea/i.test(document.activeElement?.tagName || "");
  if (typing || viewer.open || !amb.hidden || e.metaKey || e.ctrlKey || e.altKey) return;
  if (document.body.classList.contains("filters-open")) return;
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
  const t = stage.querySelector(".drift, [data-rove] [tabindex='0'], .mount, .month, .board-go") || stage;
  t.focus({ preventScroll: true });
}
stage.addEventListener("click", (e) => { if (!peek.hidden && !e.target.closest("button, .drift")) hidePeek(); });

// Phones: the dial lives in the filters drawer, so the stage keeps its height.
function placeDial() {
  const dial = document.querySelector(".kelvin");
  const target = mqPhone.matches ? $(".drawer-kelvin") : $(".bar-tools");
  if (dial && dial.parentElement !== target) target.append(dial);
}
// Phones: when every station's name can't fit, only the current one is named.
const views = $(".views");
function fitViews() {
  views.classList.remove("compact");
  if (mqPhone.matches && views.scrollWidth > views.clientWidth + 1) views.classList.add("compact");
}
const onLayout = () => { placeDial(); fitViews(); if (all.length) $("#q").placeholder = mqNarrow.matches ? `search ${all.length}` : "search"; };
mqPhone.addEventListener?.("change", onLayout);
mqNarrow.addEventListener?.("change", onLayout);
window.addEventListener("resize", fitViews);
document.fonts?.ready.then(fitViews);
placeDial();

// ---------- start ----------
const bar = $(".bar");
const setBar = () => document.documentElement.style.setProperty("--bar-offset", `${bar.offsetHeight}px`);
if ("ResizeObserver" in window) new ResizeObserver(setBar).observe(bar);
setBar();
readURL();
q.value = state.q;
fetch("/photos/manifest.json", { cache: "no-cache" })
  .then((r) => (r.ok ? r.json() : { photos: [] }))
  .catch(() => ({ photos: [] }))
  .then((data) => {
    all = (data.photos || []).map(prepare);
    byId = new Map(all.map((p) => [p.id, p]));
    filmNo = new Map(all.filter(isFilm).sort((a, b) => String(a.frame || a.id).localeCompare(String(b.frame || b.id))).map((p, i) => [p.id, i + 1]));
    $("#log-label").textContent = boardKey() === "place" ? "places" : "log";
    // A photograph in the address opens over the archive; Back returns to the archive.
    const photo = state.photo && byId.has(state.photo) ? state.photo : null;
    state.photo = null;
    update();
    history.replaceState(null, "", urlFor());
    document.body.classList.add("is-ready");
    if (photo) openViewer(photo);
  });
