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
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const FAMILY = {
  Red: "#c4544a", Orange: "#d98b4a", Yellow: "#dbc261", Green: "#6f9a6a", Cyan: "#5fb3bd",
  Blue: "#2e6590", Purple: "#7a68a8", Pink: "#c98aa6", Grey: "#9aa5a8", Black: "#1d2326", White: "#f4f6f6",
};
const VIEWS = ["drift", "index", "constellation", "spectrum", "timeline", "departures"];
// URL names match what the buttons say; the internal names still work.
const URL_NAME = { drift: "drift", index: "index", constellation: "similar", spectrum: "colour", timeline: "time", departures: "log" };
const FROM_URL = { ...Object.fromEntries(Object.entries(URL_NAME).map(([k, v]) => [v, k])), places: "departures", ...Object.fromEntries(VIEWS.map((v) => [v, v])) };
const lc = (s) => String(s).toLowerCase();

// ---------- facets: only what the photographs really carry ----------
const SHAPES = { Landscape: '<rect x="3" y="7" width="18" height="10"/>', Portrait: '<rect x="7" y="3" width="10" height="18"/>', Square: '<rect x="5" y="5" width="14" height="14"/>' };
const FACETS = [
  { key: "year", label: "year", get: (p) => (p.year ? [String(p.year)] : []), order: (a, b) => b.value - a.value },
  { key: "time", label: "light", get: (p) => (p.time ? [p.time] : []), fixed: ["day", "evening", "night"] },
  { key: "colour", label: "colour", get: (p) => (p.family ? [p.family] : []), fixed: Object.keys(FAMILY), swatch: true },
  { key: "shape", label: "shape", get: (p) => (p.orientation ? [p.orientation] : []), fixed: ["Landscape", "Portrait", "Square"], glyph: true },
  { key: "medium", label: "medium", get: (p) => (p.medium ? [lc(p.medium)] : []) },
  { key: "camera", label: "camera", get: (p) => (p.camera ? [lc(p.camera)] : []) },
  { key: "place", label: "place", get: (p) => (p.place ? [p.place] : []) },
  { key: "series", label: "series", get: (p) => (p.series ? [p.series] : []) },
  { key: "tag", label: "tags", get: (p) => p.tags || [] },
  { key: "tone", label: "tone", get: (p) => (p.tone ? [lc(p.tone)] : []) },
];
const OPEN = new Set(["year", "time", "colour", "medium", "place"]);

const state = {
  q: "", view: "drift", sort: "selected", month: null, day: null, photo: null,
  sel: Object.fromEntries(FACETS.map((f) => [f.key, new Set()])),
};
const SORTS = ["selected", "newest", "oldest", "colour"];
let all = [], list = [], byId = new Map();
const facetOpen = {}, facetMore = {};

// ---------- URL ----------
function readURL() {
  const u = new URLSearchParams(location.search);
  state.q = u.get("q") || "";
  state.view = FROM_URL[u.get("view")] || "drift";
  state.sort = SORTS.includes(u.get("sort")) ? u.get("sort") : "selected";
  state.month = /^\d{4}-\d{2}$/.test(u.get("month") || "") ? u.get("month") : null;
  state.day = /^\d{4}-\d{2}-\d{2}$/.test(u.get("day") || "") ? u.get("day") : null;
  state.photo = u.get("photo");
  for (const f of FACETS) state.sel[f.key] = new Set(u.getAll(f.key));
}
function urlFor() {
  const u = new URLSearchParams();
  if (state.q) u.set("q", state.q);
  if (state.view !== "drift") u.set("view", URL_NAME[state.view]);
  if (state.sort !== "selected") u.set("sort", state.sort);
  if (state.month) u.set("month", state.month);
  if (state.day) u.set("day", state.day);
  for (const f of FACETS) for (const v of state.sel[f.key]) u.append(f.key, v);
  if (state.photo) u.set("photo", state.photo);
  const qs = u.toString();
  return qs ? `?${qs}` : location.pathname;
}
const writeURL = () => history.replaceState(history.state, "", urlFor());
// Moves between views and drill-downs are places you can go Back to.
const pushURL = () => { if (urlFor() !== location.pathname + location.search) history.pushState(null, "", urlFor()); };
function go(mutate) { mutate(); pushURL(); update(); }

// ---------- data ----------
const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const SEASON = (m) => (m ? ["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter"][m - 1] : "");
function prepare(p) {
  p._values = Object.fromEntries(FACETS.map((f) => [f.key, f.get(p)]));
  p._month = p.year && p.month ? `${p.year}-${String(p.month).padStart(2, "0")}` : null;
  p._day = p.date ? p.date.slice(0, 10) : null;
  p._text = norm([p.title, p.caption, p.alt, p.place, p.country, p.series, ...(p.tags || []), p.camera, p.frame,
    p.year, p.month ? MONTHS[p.month - 1] : "", SEASON(p.month), p.family, p.medium, p.tone, p.orientation, p.time].filter(Boolean).join(" "));
  let hash = 2166136261;
  for (const c of p.id) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
  p._hash = hash;
  return p;
}
const rnd = (p, salt) => (((p._hash ^ Math.imul(salt, 2654435761)) >>> 0) % 10000) / 10000;
const neutral = (p) => ["Grey", "Black", "White"].includes(p.family);
const colourKey = (p) => (neutral(p) ? 1000 + (1 - (p.light || 0)) * 100 : ((p.hue || 0) + 345) % 360);
const dist = (a, b) => (a.xy && b.xy ? Math.hypot(a.xy[0] - b.xy[0], a.xy[1] - b.xy[1]) : 0.5);

// A sequence that reads like an edit: start at the cover, then step to a frame
// that is related but not repetitive, never two of the same shape three times running.
function sequence(arr) {
  if (arr.length < 3) return arr.slice();
  const left = new Set(arr);
  let cur = arr.find((p) => p.cover) || arr.find((p) => p.featured) || arr[0];
  const out = [cur];
  left.delete(cur);
  while (left.size) {
    const cands = [...left];
    const ds = cands.map((p) => dist(cur, p)).sort((a, b) => a - b);
    const target = ds[Math.floor(ds.length * 0.4)];
    const last2 = out.slice(-2).map((p) => p.orientation);
    let best = null, bestScore = Infinity;
    for (const p of cands) {
      let s = Math.abs(dist(cur, p) - target);
      if (last2.length === 2 && last2[0] === last2[1] && p.orientation === last2[0]) s += 0.3;
      if (p.featured) s -= 0.08;
      if (s < bestScore) { bestScore = s; best = p; }
    }
    out.push(best); left.delete(best); cur = best;
  }
  return out;
}

function matchesText(p) {
  const words = norm(state.q).split(/\s+/).filter(Boolean);
  return words.every((w) => p._text.split(/[\s,./()-]+/).some((t) => t.startsWith(w)) || p._text.includes(w));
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
  if (state.sort === "selected") return sequence(arr);
  const by = {
    newest: (a, b) => String(b.date || "").localeCompare(String(a.date || "")),
    oldest: (a, b) => String(a.date || "9999").localeCompare(String(b.date || "9999")),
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
const shortDate = (p) => {
  if (!p.date) return "";
  const d = new Date(p.date);
  return Number.isNaN(+d) ? "" : `${d.getDate()} ${lc(MONTHS[d.getMonth()]).slice(0, 3)} ${d.getFullYear()}`;
};
const clock = (p) => (p.date && p.date.length >= 16 && lc(p.medium || "") !== "film" ? p.date.slice(11, 16) : "");
const label = (p) => p.title || p.place || shortDate(p) || lc(p.frame || "photograph");
const altText = (p) => p.alt || p.title || ["Photograph", p.place, shortDate(p), p.time].filter(Boolean).join(", ");
const ariaName = (p) => [label(p), p.time, p.frame].filter(Boolean).join(", ");
const ratio = (p) => (p.w && p.h ? p.w / p.h : 1.5);
function img(p, size = "s", extra = {}) {
  return h("img", {
    src: p.src[size] || p.src.s, alt: "", loading: "lazy", decoding: "async",
    width: p.thumb ? p.thumb[0] : 480, height: p.thumb ? p.thumb[1] : 320,
    style: `background-color:${p.avg || "transparent"}`, draggable: "false", ...extra,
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
      h("summary", {}, h("span", { text: f.label }), sel.size ? h("span", { class: "badge", text: String(sel.size) }) : null));
    const ul = h("ul", { class: f.swatch ? "facet-list swatches" : f.glyph ? "facet-list glyphs" : "facet-list" });
    for (const v of shown) {
      const n = counts.get(v) || 0;
      const id = `f-${f.key}-${String(v).replace(/[^a-z0-9]+/gi, "-")}`;
      const name = `${lc(v)}, ${n} photograph${n === 1 ? "" : "s"}`;
      const input = h("input", { type: "checkbox", id, checked: sel.has(v), disabled: !n && !sel.has(v), "aria-label": f.swatch || f.glyph ? name : null,
        onchange: (e) => { e.target.checked ? sel.add(v) : sel.delete(v); update(); } });
      let lab;
      if (f.swatch) lab = h("label", { for: id, title: name }, h("span", { class: "swatch", style: `background:${FAMILY[v]}` }));
      else if (f.glyph) lab = h("label", { for: id, title: name }, icon(SHAPES[v]), h("span", { class: "facet-count", text: String(n) }));
      else lab = h("label", { for: id }, h("span", { class: "facet-value", text: v }), h("span", { class: "facet-count", text: String(n) }));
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
  if (state.month) { const [y, m] = state.month.split("-"); chip(`${lc(MONTHS[m - 1])} ${y}`, () => { state.month = null; }); }
  if (state.day) chip(state.day, () => { state.day = null; });
  for (const f of FACETS) for (const v of state.sel[f.key]) chip(lc(v), () => state.sel[f.key].delete(v));
  chips.forEach((c, i) => ul.append(h("li", {}, h("button", { type: "button", class: "chip", "aria-label": `Remove ${c.text}`,
    onclick: () => {
      c.remove(); update();
      const next = $("#chips").querySelectorAll(".chip")[Math.min(i, chips.length - 2)];
      (next || $("#q")).focus();
    } }, h("span", { text: c.text }), icon('<path d="M7 7l10 10M17 7 7 17"/>')))));
  const n = activeCount();
  $("#clear-all").hidden = !n && !state.q;
  const badge = $("#filter-count");
  badge.hidden = !n;
  badge.textContent = String(n);
  const sortBtn = $("#sort");
  sortBtn.hidden = state.view !== "index";
  sortBtn.textContent = state.sort;
  $("#status").hidden = !chips.length && sortBtn.hidden;
}
function clearAll() {
  state.q = ""; $("#q").value = ""; state.month = null; state.day = null;
  for (const f of FACETS) state.sel[f.key].clear();
  update();
}

// ---------- selection for touch: first tap peeks, second opens ----------
let peeked = null;
const peek = $("#peek");
function select1(p, el) {
  if (!coarse.matches) { openViewer(p.id); return; }
  if (peeked === p.id) { hidePeek(); openViewer(p.id); return; }
  peeked = p.id;
  stage.querySelectorAll(".is-picked").forEach((x) => x.classList.remove("is-picked"));
  el?.classList.add("is-picked");
  $("#peek-img").src = p.src.s;
  $("#peek-text").textContent = [label(p), p.time].filter(Boolean).join(" · ");
  peek.hidden = false;
  stage.dispatchEvent(new CustomEvent("pick", { detail: p.id }));
}
function hidePeek() {
  peeked = null; peek.hidden = true;
  stage.querySelectorAll(".is-picked").forEach((x) => x.classList.remove("is-picked"));
  stage.dispatchEvent(new CustomEvent("pick", { detail: null }));
}
$("#peek-open").addEventListener("click", () => { const id = peeked; hidePeek(); if (id) openViewer(id); });

let teardown = null;
const stage = $("#stage");

// ---------- view: drift ----------
// Photographs float in a fogged room, arranged so that look-alikes sit
// together; the selected ones hang nearest. Drag to turn, scroll or pinch
// to move closer. Arrow keys move between frames.
// The room is painted on one canvas. A DOM element per photograph meant a
// compositing layer per photograph, and on phones that ran the tab out of
// memory (iOS reloads the page when that happens).
function renderDrift() {
  const field = h("div", { class: "drift", tabindex: "0", role: "group", "aria-label": "Photographs, use arrow keys to move between them and Enter to open" });
  const canvas = h("canvas", { class: "drift-canvas", "aria-hidden": "true" });
  // Screen readers get a plain list of buttons; it is never drawn.
  const names = h("ul", { class: "visually-hidden" });
  field.append(canvas, names);
  stage.append(field);
  const ctx = canvas.getContext("2d");
  const n = list.length;
  const R = 560 + Math.sqrt(n) * 52;
  const cache = new Map();
  const picture = (p, size) => {
    const key = `${p.id}|${size}`;
    let im = cache.get(key);
    if (!im) {
      im = new Image();
      im.decoding = "async";
      im.onload = () => { im.ok = true; wake(); };
      im.src = p.src[size];
      cache.set(key, im);
    }
    return im;
  };
  const items = list.map((p) => {
    const [ux, uy] = p.xy || [rnd(p, 1), rnd(p, 2)];
    const el = h("button", { type: "button", class: "slab", "data-id": p.id, tabindex: "-1", "aria-label": ariaName(p),
      onclick: () => openViewer(p.id) });
    names.append(h("li", {}, el));
    const r = ratio(p), base = p.featured ? 300 : 200;
    const z = p.featured ? -R * (0.35 + rnd(p, 3) * 0.3) : (rnd(p, 3) - 0.4) * 1.5 * R;
    return { el, p, w: r >= 1 ? base : base * r, h: r >= 1 ? base / r : base, x: (ux - 0.5) * 2 * R, y: (uy - 0.5) * 1.1 * R, z,
      sx: 0, sy: 0, depth: 0, s: 0, small: picture(p, "s"), big: null };
  });
  // Centre the room on whatever is showing.
  const mx = items.reduce((s, it) => s + it.x, 0) / items.length, my = items.reduce((s, it) => s + it.y, 0) / items.length, mz = items.reduce((s, it) => s + it.z, 0) / items.length;
  let spread = 0;
  for (const it of items) { it.x -= mx; it.y -= my; it.z -= mz; spread = Math.max(spread, Math.hypot(it.x, it.y, it.z)); }
  const cover = items.find((it) => it.p.cover) || items.find((it) => it.p.featured) || items[0];
  // Face the cover photograph.
  let theta = cover ? -Math.atan2(cover.x, -cover.z) : 0.2;
  let phi = -0.06, target = Math.max(R * 0.8, Math.min(R * 1.5, spread * 1.6 + 400)), dist = target;
  let W = 1, H = 1, F = 1, dpr = 1, raf = 0, last = performance.now(), idleSince = performance.now(), vx = 0;
  let hover = null, focused = null, picked = null, dragging = false, moved = 0, lastX = 0, lastY = 0, captured = false;
  // Through the door you step in close; otherwise the room arrives from far away.
  if (!reduce.matches) dist = document.documentElement.classList.contains("from-door") && !renderDrift.done ? target * 0.45 : target * 2.8;
  renderDrift.done = true;
  let lightCol = "#8ab8ff";
  const readLight = () => { lightCol = getComputedStyle(document.documentElement).getPropertyValue("--light").trim() || lightCol; };
  readLight();
  const size = () => {
    W = field.clientWidth; H = field.clientHeight; F = Math.min(W, H) * 1.25;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(W * dpr)); canvas.height = Math.max(1, Math.round(H * dpr));
  };
  size();
  const ro = new ResizeObserver(() => { size(); wake(); });
  ro.observe(field);
  // Soft shadow, blurred once and stretched under every frame.
  const shadow = document.createElement("canvas");
  shadow.width = shadow.height = 64;
  { const g = shadow.getContext("2d"); g.filter = "blur(9px)"; g.fillStyle = "rgba(0,0,0,0.55)"; g.fillRect(16, 18, 32, 32); }
  const order = items.slice();
  let bigCount = 0;
  function draw() {
    const ct = Math.cos(theta), st = Math.sin(theta), cp = Math.cos(phi), sp = Math.sin(phi);
    for (const it of items) {
      const x1 = it.x * ct - it.z * st, z1 = it.x * st + it.z * ct;
      const y1 = it.y * cp - z1 * sp, z2 = it.y * sp + z1 * cp;
      const depth = z2 + dist;
      it.depth = depth;
      if (depth < 60) { it.s = 0; continue; }
      const s = F / depth;
      it.sx = W / 2 + x1 * s; it.sy = H / 2 + y1 * s; it.s = s;
      it.turn = Math.cos((x1 / R) * 0.28);
      it.fog = Math.min(1, Math.max(0, (depth - dist * 0.55) / (dist * 1.5)));
    }
    // Far to near; whatever is picked, hovered or focused comes to the front.
    const front = (it) => it === hover || it === focused || it === picked;
    order.sort((a, b) => (front(a) - front(b)) || (b.depth - a.depth));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingQuality = "high";
    for (const it of order) {
      if (!it.s) continue;
      const w = it.w * it.s * it.turn, hh = it.h * it.s;
      const x = it.sx - w / 2, y = it.sy - hh / 2;
      if (x > W || y > H || x + w < 0 || y + hh < 0) continue;
      const lit = it === hover || it === focused || it === picked;
      ctx.globalAlpha = lit ? 1 : 1 - it.fog * 0.82;
      ctx.drawImage(shadow, x - w * 0.35, y - hh * 0.2, w * 1.7, hh * 1.7);
      // Big on screen: swap in the larger file, keeping only a handful decoded.
      if (!it.big && w * dpr > 700 && bigCount < 10) { it.big = picture(it.p, "m"); bigCount++; }
      const im = it.big?.ok ? it.big : it.small.ok ? it.small : null;
      if (im) ctx.drawImage(im, x, y, w, hh);
      else { ctx.fillStyle = it.p.avg || "#1a2326"; ctx.fillRect(x, y, w, hh); }
      ctx.lineWidth = lit ? 3 : 1;
      ctx.strokeStyle = lit ? lightCol : "rgba(255,255,255,0.08)";
      ctx.strokeRect(x - (lit ? 1.5 : 0.5), y - (lit ? 1.5 : 0.5), w + (lit ? 3 : 1), hh + (lit ? 3 : 1));
    }
    ctx.globalAlpha = 1;
  }
  function tick(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    let moving = false;
    dist += (target - dist) * Math.min(1, dt * 3.2);
    if (Math.abs(target - dist) > 1) moving = true;
    if (!dragging) { theta += vx; vx *= 0.93; if (Math.abs(vx) > 0.0002) moving = true; }
    const idle = now - idleSince;
    if (!reduce.matches && !dragging && !hover && !focused && !picked && idle > 2500 && idle < 22000) { theta += 0.03 * dt; moving = true; }
    draw();
    if ((moving || dragging) && !document.hidden) raf = requestAnimationFrame(tick);
  }
  function wake() { idleSince = performance.now(); if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } }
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
    dragging = true; moved = 0; captured = false; lastX = e.clientX; lastY = e.clientY; vx = 0; wake();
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
    if (it) select1(it.p, it.el);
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
      $("#announce").textContent = ariaName(it.p);
      const want = -Math.atan2(it.x, -it.z);
      const d = ((want - theta + Math.PI * 3) % (2 * Math.PI)) - Math.PI;
      vx = d * 0.08;
    }
    wake();
  }
  field.addEventListener("focus", (e) => { if (e.target === field && !focused && field.matches(":focus-visible")) focusItem(cover); });
  field.addEventListener("blur", () => focusItem(null));
  field.addEventListener("keydown", (e) => {
    if (e.target !== field) return;
    const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (e.key === "Enter" && focused) { e.preventDefault(); openViewer(focused.p.id); return; }
    if (e.key === "+" || e.key === "=") { target = Math.max(R * 0.55, target * 0.8); wake(); return; }
    if (e.key === "-") { target = Math.min(R * 3.4, target * 1.25); wake(); return; }
    const d = dirs[e.key];
    if (!d) return;
    e.preventDefault();
    if (!focused) { focusItem(cover); return; }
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
  const onVis = () => { if (!document.hidden) wake(); };
  const onKelvin = () => { readLight(); wake(); };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("kelvin", onKelvin);
  return () => {
    cancelAnimationFrame(raf); ro.disconnect();
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("kelvin", onKelvin);
    stage.removeEventListener("pick", onPick);
    for (const im of cache.values()) { im.onload = null; im.src = ""; }
    cache.clear();
    canvas.width = canvas.height = 0;
  };
}

// ---------- view: index (a light table) ----------
function renderIndex() {
  const table = h("div", { class: "lighttable" });
  const grid = h("ol", { class: "index" });
  table.append(grid);
  stage.append(table);
  let shown = 0;
  const more = () => {
    for (const p of list.slice(shown, shown + 96)) {
      const r = ratio(p);
      grid.append(h("li", {}, h("button", { type: "button", class: "mount", "data-id": p.id, "aria-label": ariaName(p), onclick: () => openViewer(p.id) },
        h("span", { class: "slot" }, h("span", { class: "slide", style: `aspect-ratio:${r.toFixed(3)};${r >= 1 ? "width:100%" : "height:100%"}` }, img(p))),
        h("span", { class: "mount-label" },
          h("span", { class: "frame", text: p.frame || "" }),
          h("span", { class: "where", text: label(p) })))));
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
// The build lays photographs out by how they look; neighbours are joined.
function renderConstellation() {
  const wrap = h("div", { class: "constellation" });
  const plane = h("div", { class: "plane" });
  const n = list.length;
  const S = Math.max(1400, Math.sqrt(n) * 330);
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "links");
  svg.setAttribute("width", S); svg.setAttribute("height", S);
  svg.setAttribute("viewBox", `0 0 ${S} ${S}`);
  plane.style.width = plane.style.height = `${S}px`;
  plane.append(svg);
  wrap.append(plane);
  const zoomBar = h("div", { class: "zoom-bar" },
    h("button", { type: "button", class: "icon-btn", "aria-label": "Zoom in", onclick: () => sel.transition().duration(250).call(z.scaleBy, 1.5) }, icon('<path d="M12 5v14M5 12h14"/>')),
    h("button", { type: "button", class: "icon-btn", "aria-label": "Zoom out", onclick: () => sel.transition().duration(250).call(z.scaleBy, 1 / 1.5) }, icon('<path d="M5 12h14"/>')),
    h("button", { type: "button", class: "icon-btn", "aria-label": "Fit", onclick: () => fit(true) }, icon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')));
  stage.append(wrap, zoomBar);
  const pos = new Map();
  const ids = new Set(list.map((p) => p.id));
  for (const p of list) { const [ux, uy] = p.xy || [rnd(p, 1), rnd(p, 2)]; pos.set(p.id, [ux * S, uy * S]); }
  const seen = new Set();
  for (const p of list) {
    for (const q of (p.near || []).slice(0, 3)) {
      const key = p.id < q ? `${p.id}|${q}` : `${q}|${p.id}`;
      if (!ids.has(q) || seen.has(key)) continue;
      seen.add(key);
      const [x1, y1] = pos.get(p.id), [x2, y2] = pos.get(q);
      const l = document.createElementNS(NS, "line");
      l.setAttribute("x1", x1); l.setAttribute("y1", y1); l.setAttribute("x2", x2); l.setAttribute("y2", y2);
      l.dataset.a = p.id; l.dataset.b = q;
      svg.append(l);
    }
  }
  for (const p of list) {
    const [x, y] = pos.get(p.id);
    const r = ratio(p), base = p.featured ? 200 : 150;
    const w = r >= 1 ? base : base * r, hh = r >= 1 ? base / r : base;
    plane.append(h("button", {
      type: "button", class: "star", "data-id": p.id, "aria-label": ariaName(p),
      style: `left:${(x - w / 2).toFixed(0)}px;top:${(y - hh / 2).toFixed(0)}px;width:${w.toFixed(0)}px;height:${hh.toFixed(0)}px`,
      onclick: (e) => { if (!wrap._dragged) select1(p, e.currentTarget); },
      onpointerenter: (e) => { if (e.pointerType === "mouse") light(p.id); }, onpointerleave: (e) => { if (e.pointerType === "mouse") light(null); },
      onfocus: () => light(p.id), onblur: () => light(null),
    }, img(p)));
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
  const onPick = (e) => light(e.detail);
  stage.addEventListener("pick", onPick);
  const z = d3zoom().scaleExtent([0.1, 3]).on("zoom", (e) => {
    plane.style.transform = `translate(${e.transform.x}px, ${e.transform.y}px) scale(${e.transform.k})`;
    wrap.style.setProperty("--k", e.transform.k);
    if (e.sourceEvent && /move/.test(e.sourceEvent.type)) wrap._dragged = true;
  }).on("start", () => { wrap._dragged = false; });
  const sel = select(wrap).call(z).on("dblclick.zoom", null);
  // Open close enough that frames are big enough to pick, centred on the densest cluster.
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
        if (c > best) { best = c; cx = x; cy = y; }
      }
    }
    const t = zoomIdentity.translate(W / 2 - cx * k, H / 2 - cy * k).scale(k);
    (whole && !reduce.matches ? sel.transition().duration(350) : sel).call(z.transform, t);
  }
  fit(false);
  return () => { sel.on(".zoom", null); stage.removeEventListener("pick", onPick); };
}

// ---------- view: colour wheel ----------
function renderSpectrum() {
  const n = list.length;
  const size = Math.max(4.6, Math.min(13, 44 / Math.sqrt(n + 1)));
  const wheel = h("div", { class: "spectrum", style: `--thumb:${size}%` });
  const ordered = list.slice().sort((a, b) => colourKey(a) - colourKey(b));
  const neutrals = ordered.filter(neutral);
  const spiral = new Map(neutrals.map((p, i) => [p.id, i]));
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
    wheel.append(h("button", { type: "button", class: "hue-dot", "data-id": p.id, "aria-label": ariaName(p),
      style: `left:${x.toFixed(2)}%;top:${y.toFixed(2)}%`, onclick: (e) => select1(p, e.currentTarget) }, img(p)));
  }
  stage.append(h("div", { class: "spectrum-wrap" }, wheel));
}

// ---------- view: time ----------
function renderTimeline() {
  const byMonth = new Map();
  for (const p of listSkipping("month")) {
    if (!p._month) continue;
    const e = byMonth.get(p._month) || { n: 0, ps: [] };
    e.n++; e.ps.push(p);
    byMonth.set(p._month, e);
  }
  const years = [...new Set(all.filter((p) => p.year).map((p) => p.year))].sort((a, b) => b - a);
  const wrap = h("div", { class: "time" });
  wrap.append(h("div", { class: "time-head", "aria-hidden": "true" }, h("span"), ...MONTHS.map((m, i) => h("span", { text: String(i + 1).padStart(2, "0") }))));
  const central = (ps) => ps.slice().sort((a, b) => ps.reduce((s, q) => s + dist(a, q), 0) - ps.reduce((s, q) => s + dist(b, q), 0))[0];
  for (const y of years) {
    const row = h("ol", { class: "time-row", "aria-label": String(y) });
    for (let m = 1; m <= 12; m++) {
      const key = `${y}-${String(m).padStart(2, "0")}`;
      const e = byMonth.get(key);
      if (!e) { row.append(h("li", { class: "m-none" })); continue; }
      // Represent the month by its selected frame, or its most central one.
      const rep = e.ps.find((p) => p.cover) || e.ps.find((p) => p.featured) || central(e.ps);
      row.append(h("li", {}, h("button", { type: "button", class: state.month === key ? "month is-on" : "month", style: `--c:${rep.avg || "#888"}`,
        "aria-label": `${MONTHS[m - 1]} ${y}, ${e.n} photograph${e.n === 1 ? "" : "s"}`, "aria-pressed": state.month === key ? "true" : "false",
        onclick: () => { go(() => { state.month = key; state.view = "index"; }); stage.focus(); } },
        h("img", { src: rep.src.s, alt: "", loading: "lazy", decoding: "async" }),
        h("span", { text: String(e.n) }))));
    }
    wrap.append(h("div", { class: "time-year" }, h("h3", { text: String(y) }), row));
  }
  stage.append(wrap);
}

// ---------- view: log (a departures board) ----------
// By place when places are known; otherwise one row per day out shooting.
function boardKey() { return all.length && all.filter((p) => p.place).length >= all.length * 0.6 ? "place" : "day"; }
function renderDepartures() {
  const key = boardKey();
  const rows = new Map();
  for (const p of listSkipping(key === "place" ? "place" : "day")) {
    const v = key === "place" ? p.place : p._day;
    if (!v) continue;
    const r = rows.get(v) || { v, n: 0, ps: [], years: new Set() };
    r.n++; r.ps.push(p); if (p.year) r.years.add(p.year);
    rows.set(v, r);
  }
  const sorted = [...rows.values()].sort(key === "place" ? (a, b) => b.n - a.n || a.v.localeCompare(b.v) : (a, b) => b.v.localeCompare(a.v));
  const wrap = h("div", { class: "board-wrap" });
  stage.append(wrap);
  const avail = Math.min(wrap.clientWidth || window.innerWidth, 980) - 40;
  const flapPx = window.innerWidth < 600 ? 13 : 16;
  const lightOf = (r) => { const c = {}; r.ps.forEach((p) => p.time && (c[p.time] = (c[p.time] || 0) + 1)); return Object.keys(c).sort((a, b) => c[b] - c[a])[0] || ""; };
  const cols = key === "place"
    ? [["place", (r) => r.v, 18], ["years", (r) => { const y = [...r.years].sort(); return y.length ? (y[0] === y.at(-1) ? `${y[0]}` : `${y[0]}-${String(y.at(-1)).slice(2)}`) : ""; }, 7], ["frames", (r) => String(r.n), 3]]
    : [["date", (r) => { const d = new Date(`${r.v}T12:00`); return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`; }, 11],
       ["light", lightOf, 7],
       ["camera", (r) => r.ps[0].camera || (lc(r.ps[0].medium || "") === "film" ? "film" : ""), 8], ["frames", (r) => String(r.n), 3]];
  // Fit the board to the screen: shorten columns, then drop the least useful.
  const per = flapPx * 0.82 + 2;
  const width = () => cols.reduce((s, c) => s + c[2], 0) * per + cols.length * 14 + 60;
  while (width() > avail) {
    const c = cols.filter((x) => x[0] !== "frames" && x !== cols[0]).sort((a, b) => b[2] - a[2])[0];
    if (!c) break;
    if (c[2] > 6) c[2]--; else cols.splice(cols.indexOf(c), 1);
  }
  const GLYPH = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const flaps = (text, w, seed) => {
    const s = String(text).toUpperCase().padEnd(w).slice(0, w);
    return h("span", { class: "flaps", "aria-hidden": "true" }, [...s].map((ch, i) => {
      const el = h("span", { class: "flap", text: ch === " " ? " " : ch });
      if (!reduce.matches && ch !== " ") {
        let k = 3 + ((i + seed) % 4);
        el.textContent = GLYPH[(i * 11 + seed) % GLYPH.length];
        const t = setInterval(() => { if (--k <= 0) { el.textContent = ch; clearInterval(t); } else el.textContent = GLYPH[(k * 13 + i + seed) % GLYPH.length]; }, 42);
      }
      return el;
    }));
  };
  const board = h("table", { class: "board" },
    h("caption", { class: "visually-hidden", text: key === "place" ? "Places" : "Days out shooting" }),
    h("thead", {}, h("tr", {}, ...cols.map(([name], i) => h("th", { scope: "col", class: i === cols.length - 1 ? "c-n" : "", text: name })))));
  const tb = h("tbody");
  sorted.slice(0, 80).forEach((r, ri) => {
    const pick = () => {
      go(() => { if (key === "place") { state.sel.place.clear(); state.sel.place.add(r.v); } else state.day = r.v; state.view = "index"; });
      stage.focus();
    };
    const on = key === "place" ? state.sel.place.has(r.v) : state.day === r.v;
    const cells = cols.map(([, fn, w], i) => {
      const text = fn(r);
      if (i === 0) return h("th", { scope: "row" }, h("button", { type: "button", class: on ? "board-go is-on" : "board-go", onclick: pick, "aria-pressed": on ? "true" : "false", "aria-label": `${text}, ${r.n} photograph${r.n === 1 ? "" : "s"}` }, flaps(text, w, ri * 3)));
      return h("td", { class: i === cols.length - 1 ? "c-n" : "" }, flaps(text, w, ri * 3 + i), h("span", { class: "visually-hidden", text }));
    });
    tb.append(h("tr", {}, ...cells));
  });
  board.append(tb);
  wrap.append(board);
}

function renderView() {
  teardown?.(); teardown = null;
  hidePeek();
  stage.replaceChildren();
  stage.dataset.view = state.view;
  document.body.dataset.view = state.view;
  document.body.classList.toggle("fixed-view", ["drift", "constellation", "spectrum"].includes(state.view));
  document.querySelectorAll(".views [data-view]").forEach((b) => b.setAttribute("aria-current", b.dataset.view === state.view ? "true" : "false"));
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
  $("#count").textContent = total ? (list.length === total ? `${total}` : `${list.length}/${total}`) : "";
  $("#announce").textContent = total ? `${list.length} of ${total} photographs` : "";
  const done = $("#filters-done");
  done.textContent = list.length ? `show ${list.length}` : "no matches";
  done.disabled = !list.length;
  $("#play").disabled = !list.length;
  renderFacets(hits);
  renderChips();
  const key = `${state.view}|${state.sort}|${list.map((p) => p.id).join(",")}`;
  if (key !== lastKey) { lastKey = key; renderView(); }
  writeURL();
}

// ---------- viewer ----------
const viewer = $("#viewer");
let current = -1, viewList = [], pushed = false;
const exposure = (p) => [p.focal ? `${p.focal} mm` : null, p.aperture ? `f/${p.aperture}` : null, p.shutter, p.iso ? `iso ${p.iso}` : null].filter(Boolean).join("  ");
function showPhoto(i) {
  if (!viewList.length) return;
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
  const line = [shortDate(p), clock(p), p.time, p.camera && lc(p.camera), lc(p.medium || "") === "film" ? "film" : null].filter(Boolean);
  $("#viewer-line").textContent = [p.title || p.place, ...line].filter(Boolean).join("  ·  ");
  $("#viewer-title").textContent = label(p);
  $("#viewer-when").textContent = [p.place && p.title ? p.place : null, p.country, p.title || p.place ? shortDate(p) : null, clock(p)].filter(Boolean).join("  ·  ");
  $("#viewer-caption").textContent = p.caption || "";
  $("#viewer-caption").hidden = !p.caption;
  const spec = $("#viewer-spec");
  spec.replaceChildren();
  const row = (k, v) => v && spec.append(h("div", {}, h("dt", { text: k }), h("dd", { text: v })));
  row("frame", p.frame); row("light", p.time); row("camera", p.camera && lc(p.camera)); row("lens", p.lens); row("exposure", exposure(p)); row("medium", p.medium && lc(p.medium));
  $("#viewer-palette").replaceChildren(...(p.palette || []).map((col) => h("span", { style: `background:${col}` })));
  const tags = $("#viewer-tags");
  tags.replaceChildren();
  const tag = (text, apply) => tags.append(h("button", { type: "button", class: "chip", text: lc(text), onclick: () => {
    viewer.close(); pushed = false; apply(); pushURL(); update(); $("#chips").querySelector(".chip")?.focus();
  } }));
  if (p.place) tag(p.place, () => state.sel.place.add(p.place));
  if (p.series) tag(p.series, () => state.sel.series.add(p.series));
  for (const t of p.tags || []) tag(t, () => state.sel.tag.add(t));
  if (p.time) tag(p.time, () => state.sel.time.add(p.time));
  if (p.family) tag(p.family, () => state.sel.colour.add(p.family));
  if (p._day) tag(shortDate(p), () => { state.day = p._day; state.view = "index"; });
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
function openViewer(id) {
  viewList = list.length ? list.slice() : all.slice();
  let i = viewList.findIndex((p) => p.id === id);
  if (i < 0) { viewList = all.slice(); i = viewList.findIndex((p) => p.id === id); }
  if (i < 0) return;
  if (!viewer.open) {
    viewer.classList.remove("info-open");
    $("#viewer-info").setAttribute("aria-expanded", "false");
    viewer.showModal();
    // Back closes the photograph rather than leaving the archive.
    history.pushState({ viewer: true }, "", location.href);
    pushed = true;
  }
  showPhoto(i);
  $("#viewer-close").focus();
}
function closeViewer() {
  if (!viewer.open) return;
  if (pushed && history.state?.viewer) { history.back(); return; }
  viewer.close();
}
window.addEventListener("popstate", () => {
  if (viewer.open) { pushed = false; viewer.close(); return; }
  if (document.body.classList.contains("filters-open")) setFilters(false);
  readURL(); $("#q").value = state.q; update();
});
viewer.addEventListener("cancel", (e) => { e.preventDefault(); closeViewer(); });
viewer.addEventListener("close", () => {
  const id = state.photo;
  state.photo = null;
  if (pushed && history.state?.viewer) { pushed = false; history.back(); }
  writeURL();
  const el = stage.querySelector(`[data-id="${CSS.escape(id || "")}"]`);
  if (el && el.tabIndex >= 0) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: "nearest" }); }
  else (stage.querySelector(".drift") || stage).focus({ preventScroll: true });
});
viewer.addEventListener("keydown", (e) => {
  if (e.key === "ArrowRight") { e.preventDefault(); showPhoto(current + 1); }
  if (e.key === "ArrowLeft") { e.preventDefault(); showPhoto(current - 1); }
  if (e.key === "i") $("#viewer-info").click();
});
$("#viewer-prev").addEventListener("click", () => showPhoto(current - 1));
$("#viewer-next").addEventListener("click", () => showPhoto(current + 1));
$("#viewer-close").addEventListener("click", closeViewer);
$("#viewer-info").addEventListener("click", (e) => {
  const open = viewer.classList.toggle("info-open");
  e.currentTarget.setAttribute("aria-expanded", String(open));
});
// Swipe: the photograph follows the finger; sideways for the next, down to close.
function swipe(el, { next, prev, close, follow }) {
  let x0 = 0, y0 = 0, active = false;
  const reset = () => { if (follow) { follow.style.transform = ""; follow.style.opacity = ""; } };
  el.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse" || e.target.closest("button")) return; active = true; x0 = e.clientX; y0 = e.clientY; });
  el.addEventListener("pointermove", (e) => {
    if (!active || !follow) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    if (Math.abs(dx) > Math.abs(dy)) follow.style.transform = `translateX(${dx}px)`;
    else if (dy > 0) { follow.style.transform = `translateY(${dy}px) scale(${1 - Math.min(0.15, dy / 2000)})`; follow.style.opacity = String(1 - Math.min(0.6, dy / 400)); }
  });
  el.addEventListener("pointerup", (e) => {
    if (!active) return; active = false;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    reset();
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.2) (dx < 0 ? next : prev)();
    else if (dy > 90 && Math.abs(dy) > Math.abs(dx) && close) close();
  });
  el.addEventListener("pointercancel", () => { active = false; reset(); });
}
swipe($("#viewer-stage"), { next: () => showPhoto(current + 1), prev: () => showPhoto(current - 1), close: closeViewer, follow: $("#viewer-frame") });
$("#viewer-stage").addEventListener("click", (e) => { if (e.target.id === "viewer-stage") closeViewer(); });

// ---------- slideshow ----------
const amb = $("#ambient");
const ambImgs = amb.querySelectorAll(".ambient-img");
let ai = 0, layer = 0, timer = 0, paused = false, ambList = [];
function ambShow(i) {
  if (!ambList.length) return;
  ai = (i + ambList.length) % ambList.length;
  const p = ambList[ai];
  layer ^= 1;
  const a = ambImgs[layer], b = ambImgs[layer ^ 1];
  a.onload = () => { a.classList.add("on"); b.classList.remove("on"); };
  a.src = p.src.l; a.alt = altText(p); b.alt = "";
  $("#ambient-meta").textContent = [label(p), clock(p), p.time, p.camera && lc(p.camera)].filter(Boolean).join("   ·   ");
  new Image().src = ambList[(ai + 1) % ambList.length].src.l;
  schedule();
}
function schedule() { clearTimeout(timer); if (!paused) timer = setTimeout(() => ambShow(ai + 1), 7000); }
function ambOpen() {
  if (!list.length) return;
  ambList = state.sort === "selected" ? list.slice() : sequence(list.slice());
  amb.hidden = false;
  document.body.classList.add("ambient-on");
  paused = reduce.matches;
  setPause();
  amb.requestFullscreen?.().catch(() => {});
  ambShow(0);
  $("#ambient-close").focus();
}
function ambClose() {
  clearTimeout(timer);
  amb.hidden = true;
  document.body.classList.remove("ambient-on");
  ambImgs.forEach((x) => { x.classList.remove("on"); x.removeAttribute("src"); });
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  $("#play").focus();
}
function setPause() {
  const b = $("#ambient-pause");
  b.setAttribute("aria-pressed", String(paused));
  b.setAttribute("aria-label", paused ? "Play" : "Pause");
  b.replaceChildren(icon(paused ? '<path d="M8 5.5v13l10.5-6.5z"/>' : '<path d="M8 5v14M16 5v14"/>'));
}
$("#play").addEventListener("click", ambOpen);
$("#ambient-close").addEventListener("click", ambClose);
$("#ambient-next").addEventListener("click", () => ambShow(ai + 1));
$("#ambient-prev").addEventListener("click", () => ambShow(ai - 1));
$("#ambient-pause").addEventListener("click", () => { paused = !paused; setPause(); schedule(); });
swipe(amb, { next: () => ambShow(ai + 1), prev: () => ambShow(ai - 1), close: ambClose });
amb.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.preventDefault(); ambClose(); }
  if (e.key === "ArrowRight") ambShow(ai + 1);
  if (e.key === "ArrowLeft") ambShow(ai - 1);
  if (e.key === " ") { e.preventDefault(); paused = !paused; setPause(); schedule(); }
  if (e.key === "Tab") {
    const f = [...amb.querySelectorAll("button")];
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1).focus(); }
    else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
  }
});
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && !amb.hidden) ambClose(); });

// ---------- controls ----------
let qt = 0;
$("#q").addEventListener("input", (e) => { clearTimeout(qt); qt = setTimeout(() => { state.q = e.target.value; update(); }, 140); });
document.querySelectorAll(".views [data-view]").forEach((b, i) => {
  b.dataset.key = String(i + 1);
  b.addEventListener("click", () => go(() => { state.view = b.dataset.view; }));
});
$("#sort").addEventListener("click", () => { state.sort = SORTS[(SORTS.indexOf(state.sort) + 1) % SORTS.length]; update(); });
$("#clear-all").addEventListener("click", () => { clearAll(); $("#facets").querySelector("summary")?.focus(); });
const panel = $("#filters"), veil = $("#veil"), openBtn = $("#filters-open");
const behind = () => [$(".bar"), $(".deck"), $("#status"), stage];
function setFilters(open) {
  document.body.classList.toggle("filters-open", open);
  openBtn.setAttribute("aria-expanded", String(open));
  veil.hidden = !open;
  panel.inert = !open;
  behind().forEach((el) => (el.inert = open));
  if (open) panel.querySelector(":is(summary, input, button):not([hidden]):not(:disabled)")?.focus();
  else openBtn.focus();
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
  if (e.key === "/") { e.preventDefault(); $("#q").focus(); }
  if (e.key === "p") ambOpen();
  const n = Number(e.key);
  if (n >= 1 && n <= VIEWS.length) go(() => { state.view = VIEWS[n - 1]; });
});
stage.addEventListener("click", (e) => { if (!peek.hidden && !e.target.closest("button, .drift")) hidePeek(); });
// On phones the dial lives in the filters drawer, so the stage keeps its height.
const mqPhone = window.matchMedia("(max-width: 900px)");
function placeDial() {
  const dial = document.querySelector(".kelvin");
  const target = mqPhone.matches ? $(".drawer-kelvin") : $(".bar-tools");
  if (dial && dial.parentElement !== target) target.append(dial);
}
mqPhone.addEventListener?.("change", placeDial);
placeDial();

// ---------- start ----------
const bar = $(".bar");
const setBar = () => document.documentElement.style.setProperty("--bar-offset", `${bar.offsetHeight}px`);
if ("ResizeObserver" in window) new ResizeObserver(setBar).observe(bar);
setBar();
readURL();
$("#q").value = state.q;
fetch("/photos/manifest.json", { cache: "no-cache" })
  .then((r) => (r.ok ? r.json() : { photos: [] }))
  .catch(() => ({ photos: [] }))
  .then((data) => {
    all = (data.photos || []).map(prepare);
    byId = new Map(all.map((p) => [p.id, p]));
    $("#log-label").textContent = boardKey() === "place" ? "places" : "log";
    update();
    document.body.classList.add("is-ready");
    if (state.photo) openViewer(state.photo);
  });
