// Photograph archive: one manifest, four ways to look at it.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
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
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const FAMILY = {
    Red: "#c4544a", Orange: "#d98b4a", Yellow: "#dbc261", Green: "#6f9a6a", Cyan: "#5fb3bd",
    Blue: "#2e6590", Purple: "#7a68a8", Pink: "#c98aa6", Grey: "#9aa5a8", Black: "#1d2326", White: "#f4f6f6",
  };

  const shutterSeconds = (s) => {
    if (!s) return null;
    const m = String(s).match(/^1\/(\d+)/);
    return m ? 1 / Number(m[1]) : parseFloat(s);
  };
  const bucket = (v, ranges) => {
    if (v == null || Number.isNaN(v)) return [];
    for (const [max, label] of ranges) if (v <= max) return [label];
    return [];
  };

  // Every facet: how to read it from a photo, and in what order to list values.
  const FACETS = [
    { key: "year", label: "Year", get: (p) => (p.year ? [String(p.year)] : []), order: (a, b) => b.value - a.value },
    { key: "place", label: "Place", get: (p) => (p.place ? [p.place] : []) },
    { key: "country", label: "Country", get: (p) => (p.country ? [p.country] : []) },
    { key: "series", label: "Series", get: (p) => (p.series ? [p.series] : []) },
    { key: "tag", label: "Tags", get: (p) => p.tags || [] },
    { key: "colour", label: "Colour", get: (p) => (p.family ? [p.family] : []), fixed: Object.keys(FAMILY), swatch: true },
    { key: "tone", label: "Tone", get: (p) => (p.tone ? [p.tone] : []) },
    { key: "shape", label: "Shape", get: (p) => (p.orientation ? [p.orientation] : []), fixed: ["Landscape", "Portrait", "Square"] },
    { key: "medium", label: "Medium", get: (p) => (p.medium ? [p.medium] : []) },
    { key: "camera", label: "Camera", get: (p) => (p.camera ? [p.camera] : []) },
    { key: "lens", label: "Lens", get: (p) => (p.lens ? [p.lens] : []) },
    { key: "focal", label: "Focal length", get: (p) => bucket(p.focal, [[23, "Under 24 mm"], [34, "24 to 34 mm"], [70, "35 to 70 mm"], [Infinity, "Over 70 mm"]]), fixed: ["Under 24 mm", "24 to 34 mm", "35 to 70 mm", "Over 70 mm"] },
    { key: "aperture", label: "Aperture", get: (p) => bucket(p.aperture, [[2, "f/2 and wider"], [4, "f/2.2 to f/4"], [8, "f/4.5 to f/8"], [Infinity, "f/9 and narrower"]]), fixed: ["f/2 and wider", "f/2.2 to f/4", "f/4.5 to f/8", "f/9 and narrower"] },
    { key: "shutter", label: "Shutter", get: (p) => bucket(shutterSeconds(p.shutter), [[1 / 500, "1/500 s or faster"], [1 / 30, "1/30 to 1/400 s"], [Infinity, "1/15 s or slower"]]), fixed: ["1/500 s or faster", "1/30 to 1/400 s", "1/15 s or slower"] },
    { key: "iso", label: "ISO", get: (p) => bucket(p.iso, [[200, "200 and under"], [800, "250 to 800"], [3200, "1000 to 3200"], [Infinity, "Over 3200"]]), fixed: ["200 and under", "250 to 800", "1000 to 3200", "Over 3200"] },
  ];
  const OPEN_BY_DEFAULT = new Set(["year", "place", "series", "tag", "colour", "medium"]);

  const state = {
    q: "",
    view: "table",
    sort: "new",
    fx: "none",
    month: null,
    sel: Object.fromEntries(FACETS.map((f) => [f.key, new Set()])),
    photo: null,
  };

  let all = [];
  let list = [];
  let shuffleSeed = Math.floor(Math.random() * 1e9);
  const facetOpen = {};
  const facetExpanded = {};

  // ---------- URL state ----------
  function readURL() {
    const u = new URLSearchParams(location.search);
    state.q = u.get("q") || "";
    state.view = ["table", "spectrum", "timeline"].includes(u.get("view")) ? u.get("view") : "table";
    state.sort = ["new", "old", "colour", "shuffle"].includes(u.get("sort")) ? u.get("sort") : "new";
    state.fx = ["none", "fluorescent", "cross", "bleach"].includes(u.get("fx")) ? u.get("fx") : "none";
    state.month = /^\d{4}-\d{2}$/.test(u.get("month") || "") ? u.get("month") : null;
    state.photo = u.get("photo");
    for (const f of FACETS) state.sel[f.key] = new Set(u.getAll(f.key));
  }
  function writeURL() {
    const u = new URLSearchParams();
    if (state.q) u.set("q", state.q);
    if (state.view !== "table") u.set("view", state.view);
    if (state.sort !== "new") u.set("sort", state.sort);
    if (state.fx !== "none") u.set("fx", state.fx);
    if (state.month) u.set("month", state.month);
    for (const f of FACETS) for (const v of state.sel[f.key]) u.append(f.key, v);
    if (state.photo) u.set("photo", state.photo);
    const qs = u.toString();
    history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
  }

  // ---------- Filtering ----------
  const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  function prepare(p, i) {
    p._frame = i + 1;
    p._values = Object.fromEntries(FACETS.map((f) => [f.key, f.get(p)]));
    p._month = p.year && p.month ? `${p.year}-${String(p.month).padStart(2, "0")}` : null;
    p._text = norm([
      p.title, p.caption, p.alt, p.place, p.country, p.series, ...(p.tags || []), p.camera, p.lens,
      p.year, p.month ? MONTHS[p.month - 1] : "", p.family, p.medium, p.tone, p.orientation,
    ].filter(Boolean).join(" "));
    let hash = 0;
    for (const c of p.id) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
    p._hash = hash;
    return p;
  }
  function matchesText(p) {
    if (!state.q.trim()) return true;
    const words = norm(state.q).split(/\s+/).filter(Boolean);
    return words.every((w) => p._text.split(/[\s,./()-]+/).some((t) => t.startsWith(w)) || p._text.includes(w));
  }
  function matches(p, skipKey) {
    if (state.month && p._month !== state.month) return false;
    for (const f of FACETS) {
      if (f.key === skipKey) continue;
      const sel = state.sel[f.key];
      if (sel.size && !p._values[f.key].some((v) => sel.has(v))) return false;
    }
    return true;
  }
  function sortList(arr) {
    const by = {
      new: (a, b) => String(b.date || "").localeCompare(String(a.date || "")),
      old: (a, b) => String(a.date || "9999").localeCompare(String(b.date || "9999")),
      colour: (a, b) => colourKey(a) - colourKey(b),
      shuffle: (a, b) => ((a._hash ^ shuffleSeed) >>> 0) - ((b._hash ^ shuffleSeed) >>> 0),
    }[state.sort];
    return arr.sort(by);
  }
  const isNeutral = (p) => ["Grey", "Black", "White"].includes(p.family);
  const colourKey = (p) => (isNeutral(p) ? 1000 + (1 - (p.light || 0)) * 100 : ((p.hue || 0) + 345) % 360);

  function compute() {
    const textHits = all.filter(matchesText);
    list = sortList(textHits.filter((p) => matches(p)));
    return textHits;
  }

  // ---------- Facet rail ----------
  function renderFacets(textHits) {
    const host = $("#facets");
    const keepFocus = document.activeElement?.dataset?.focusKey;
    host.replaceChildren();
    for (const f of FACETS) {
      const counts = new Map();
      const pool = textHits.filter((p) => matches(p, f.key));
      for (const p of pool) for (const v of p._values[f.key]) counts.set(v, (counts.get(v) || 0) + 1);
      const everything = new Set(all.flatMap((p) => p._values[f.key]));
      if (everything.size < 2 && !state.sel[f.key].size) continue;
      let values = f.fixed ? f.fixed.filter((v) => everything.has(v)) : [...everything];
      if (!f.fixed) {
        values = values.map((v) => ({ value: v, n: counts.get(v) || 0 }));
        values.sort(f.order || ((a, b) => b.n - a.n || String(a.value).localeCompare(String(b.value))));
        values = values.map((x) => x.value);
      }
      const sel = state.sel[f.key];
      const limit = 8;
      const expanded = facetExpanded[f.key];
      const shown = expanded ? values : values.slice(0, limit).concat(values.slice(limit).filter((v) => sel.has(v)));
      const open = facetOpen[f.key] ?? (OPEN_BY_DEFAULT.has(f.key) || sel.size > 0);
      const details = h("details", { class: "facet", open, ontoggle: (e) => (facetOpen[f.key] = e.target.open) },
        h("summary", {}, h("span", { text: f.label }), sel.size ? h("span", { class: "facet-n", text: `${sel.size} selected` }) : null));
      const ul = h("ul", { class: f.swatch ? "facet-list swatches" : "facet-list" });
      for (const v of shown) {
        const n = counts.get(v) || 0;
        const id = `f-${f.key}-${String(v).replace(/[^a-z0-9]+/gi, "-")}`;
        const input = h("input", {
          type: "checkbox", id, checked: sel.has(v), disabled: !n && !sel.has(v),
          "data-focus-key": id,
          onchange: (e) => {
            e.target.checked ? sel.add(v) : sel.delete(v);
            update();
          },
        });
        ul.append(h("li", { class: n || sel.has(v) ? "" : "is-empty" },
          input,
          h("label", { for: id },
            f.swatch ? h("span", { class: "swatch", style: `background:${FAMILY[v]}` }) : null,
            h("span", { class: "facet-value", text: v }),
            h("span", { class: "facet-count", text: String(n) }))));
      }
      details.append(ul);
      if (values.length > limit) {
        details.append(h("button", {
          type: "button", class: "quiet-button facet-more",
          text: expanded ? "Show fewer" : `Show all ${values.length}`,
          onclick: () => { facetExpanded[f.key] = !expanded; renderFacets(textHits); },
        }));
      }
      host.append(details);
    }
    if (keepFocus) document.getElementById(keepFocus)?.focus();
  }

  function activeCount() {
    let n = state.month ? 1 : 0;
    for (const f of FACETS) n += state.sel[f.key].size;
    return n;
  }

  function renderChips() {
    const ul = $("#chips");
    ul.replaceChildren();
    const chip = (label, remove) => ul.append(h("li", {}, h("button", { type: "button", class: "chip", onclick: remove, "aria-label": `Remove filter ${label}` }, h("span", { text: label }), h("span", { class: "chip-x", "aria-hidden": "true", text: "×" }))));
    if (state.q.trim()) chip(`“${state.q.trim()}”`, () => { state.q = ""; $("#q").value = ""; update(); });
    if (state.month) {
      const [y, m] = state.month.split("-");
      chip(`${MONTHS[Number(m) - 1]} ${y}`, () => { state.month = null; update(); });
    }
    for (const f of FACETS) for (const v of state.sel[f.key]) chip(v, () => { state.sel[f.key].delete(v); update(); });
    const n = activeCount();
    $("#clear-all").hidden = !n && !state.q;
    $("#filters-open").textContent = n ? `Filters (${n})` : "Filters";
  }

  function clearAll() {
    state.q = "";
    $("#q").value = "";
    state.month = null;
    for (const f of FACETS) state.sel[f.key].clear();
    update();
  }

  // ---------- Views ----------
  const label = (p) => p.title || [p.place, p.year].filter(Boolean).join(", ") || `Frame ${p._frame}`;
  const altText = (p) => p.alt || p.title || [p.caption, p.place, p.year].filter(Boolean).join(", ") || "Photograph";

  function thumb(p, extra = {}) {
    return h("img", {
      src: p.src.s, alt: altText(p), loading: "lazy", decoding: "async",
      width: p.thumb ? p.thumb[0] : 520, height: p.thumb ? p.thumb[1] : 347,
      style: `background-color:${p.avg || "transparent"}`, ...extra,
    });
  }

  let tableObserver = null;
  function renderTable(host) {
    const grid = h("ol", { class: "table" });
    host.append(grid);
    let shown = 0;
    const batch = 90;
    const more = () => {
      const next = list.slice(shown, shown + batch);
      for (const p of next) {
        grid.append(h("li", {},
          h("button", { type: "button", class: "slide", "data-id": p.id, onclick: () => openViewer(p.id), "aria-label": `Open ${label(p)}` },
            h("span", { class: "slide-window" }, thumb(p)),
            h("span", { class: "slide-label" },
              h("span", { class: "frame", text: String(p._frame).padStart(4, "0") }),
              h("span", { class: "slide-where", text: [p.place, p.year].filter(Boolean).join(", ") })))));
      }
      shown += next.length;
      sentinel.hidden = shown >= list.length;
    };
    const sentinel = h("button", { type: "button", class: "text-button load-more", text: "Show more", onclick: more });
    host.append(sentinel);
    more();
    tableObserver?.disconnect();
    if ("IntersectionObserver" in window) {
      tableObserver = new IntersectionObserver((e) => { if (e[0].isIntersecting && !sentinel.hidden) more(); }, { rootMargin: "800px" });
      tableObserver.observe(sentinel);
    }
  }

  function renderSpectrum(host) {
    const n = list.length;
    const size = Math.max(4.2, Math.min(13, 42 / Math.sqrt(n + 1)));
    const wheel = h("div", { class: "spectrum", style: `--thumb:${size}%` });
    const ordered = list.slice().sort((a, b) => colourKey(a) - colourKey(b));
    const neutrals = ordered.filter(isNeutral);
    const spiral = new Map(neutrals.map((p, i) => [p.id, i]));
    for (const p of ordered) {
      const j1 = ((p._hash % 1000) / 1000 - 0.5), j2 = (((p._hash >>> 10) % 1000) / 1000 - 0.5);
      let x, y;
      if (isNeutral(p)) {
        const i = spiral.get(p.id);
        const a = i * 2.39996;
        const r = 0.235 * Math.sqrt((i + 0.5) / neutrals.length);
        x = 50 + 50 * r * Math.cos(a);
        y = 50 + 50 * r * Math.sin(a);
      } else {
        const a = ((p.hue || 0) - 90 + j1 * 8) * Math.PI / 180;
        const r = 0.34 + 0.56 * Math.min(1, (p.sat || 0) / 0.7) + j2 * 0.06;
        x = 50 + 50 * r * Math.cos(a);
        y = 50 + 50 * r * Math.sin(a);
      }
      wheel.append(h("button", {
        type: "button", class: "dot", "aria-label": `Open ${label(p)}`,
        style: `left:${x.toFixed(2)}%;top:${y.toFixed(2)}%`,
        onclick: () => openViewer(p.id),
      }, thumb(p)));
    }
    host.append(
      h("div", { class: "spectrum-wrap" }, wheel),
      h("p", { class: "view-note", text: "Placed by colour: hue runs around the circle and saturation outward. Greys, blacks and whites gather in the middle." }),
    );
  }

  function renderTimeline(host) {
    const byMonth = new Map();
    for (const p of list) {
      if (!p._month) continue;
      const e = byMonth.get(p._month) || { n: 0, r: 0, g: 0, b: 0 };
      const c = parseInt((p.avg || "#888888").slice(1), 16);
      e.n++; e.r += c >> 16; e.g += (c >> 8) & 255; e.b += c & 255;
      byMonth.set(p._month, e);
    }
    const years = [...new Set(all.filter((p) => p.year).map((p) => p.year))].sort((a, b) => b - a);
    const table = h("table", { class: "timeline" },
      h("caption", { class: "visually-hidden", text: "Photographs per month. Choose a month to see its photographs." }),
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, h("span", { class: "visually-hidden", text: "Year" })),
        ...MONTHS.map((m) => h("th", { scope: "col", abbr: m }, h("span", { "aria-hidden": "true", text: m.slice(0, 3) }), h("span", { class: "visually-hidden", text: m }))))));
    const tbody = h("tbody");
    for (const y of years) {
      const tr = h("tr", {}, h("th", { scope: "row", text: String(y) }));
      for (let m = 1; m <= 12; m++) {
        const key = `${y}-${String(m).padStart(2, "0")}`;
        const e = byMonth.get(key);
        if (!e) { tr.append(h("td", { class: "empty" })); continue; }
        const r = Math.round(e.r / e.n), g = Math.round(e.g / e.n), b = Math.round(e.b / e.n);
        const lum = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
        const L = 0.2126 * lum(r) + 0.7152 * lum(g) + 0.0722 * lum(b);
        const dark = (1.05 / (L + 0.05)) > ((L + 0.05) / (0.0436 + 0.05)); // light text wins
        tr.append(h("td", {}, h("button", {
          type: "button", class: dark ? "month dark" : "month",
          style: `background:rgb(${r} ${g} ${b})`,
          "aria-label": `${MONTHS[m - 1]} ${y}, ${e.n} photograph${e.n === 1 ? "" : "s"}`,
          onclick: () => { state.month = key; state.view = "table"; update(); $("#results").focus(); },
        }, h("span", { text: String(e.n) }))));
      }
      tbody.append(tr);
    }
    table.append(tbody);
    host.append(h("div", { class: "timeline-wrap" }, table),
      h("p", { class: "view-note", text: "Each square is a month, tinted with the average colour of its photographs. Choose one to lay it out on the light table." }));
  }

  function renderView() {
    const host = $("#view");
    host.replaceChildren();
    tableObserver?.disconnect();
    document.querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === state.view)));
    $("#sort").closest("label").hidden = state.view !== "table";
    document.body.classList.toggle("archive-empty", !all.length);
    if (!all.length) {
      host.append(h("div", { class: "empty-state" },
        h("p", { class: "empty-title", text: "No photographs yet." }),
        h("p", { text: "The archive fills in as rolls are added." })));
      return;
    }
    if (!list.length) {
      host.append(h("div", { class: "empty-state" },
        h("p", { class: "empty-title", text: "No photographs match these filters." }),
        h("button", { type: "button", class: "text-button", text: "Clear all filters", onclick: clearAll })));
      return;
    }
    ({ table: renderTable, spectrum: renderSpectrum, timeline: renderTimeline })[state.view](host);
  }

  function applyFx() {
    document.body.classList.remove("process-fluorescent", "process-cross", "process-bleach");
    if (state.fx !== "none") document.body.classList.add(`process-${state.fx}`);
    $("#fx").value = state.fx;
  }

  function update({ keepView = false } = {}) {
    const textHits = compute();
    const total = all.length;
    $("#count").textContent = total
      ? (list.length === total ? `${total} photograph${total === 1 ? "" : "s"}` : `${list.length} of ${total} photographs`)
      : "";
    $("#filters-done").textContent = list.length ? `Show ${list.length} photograph${list.length === 1 ? "" : "s"}` : "Show photographs";
    $("#play").disabled = !list.length;
    renderFacets(textHits);
    renderChips();
    if (!keepView) renderView();
    applyFx();
    writeURL();
  }

  // ---------- Viewer ----------
  const viewer = $("#viewer");
  let current = -1;
  function exposure(p) {
    return [p.focal ? `${p.focal} mm` : null, p.aperture ? `f/${p.aperture}` : null, p.shutter, p.iso ? `ISO ${p.iso}` : null].filter(Boolean).join(", ");
  }
  function when(p) {
    if (!p.date) return "";
    const d = new Date(p.date);
    if (Number.isNaN(+d)) return "";
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }
  function filterTo(key, value) {
    state.sel[key].add(value);
    closeViewer();
    update();
  }
  function showPhoto(i) {
    if (!list.length) return;
    current = (i + list.length) % list.length;
    const p = list[current];
    state.photo = p.id;
    const img = $("#viewer-img");
    img.style.backgroundColor = p.avg || "";
    img.src = p.src.m;
    img.srcset = `${p.src.m} 1400w, ${p.src.l} 2200w`;
    img.sizes = "(max-width: 900px) 100vw, 70vw";
    img.alt = altText(p);
    $("#viewer-pos").textContent = `${current + 1} of ${list.length}`;
    $("#viewer-title").textContent = label(p);
    $("#viewer-when").textContent = [p.title ? [p.place, p.country].filter(Boolean).join(", ") : p.country, when(p)].filter(Boolean).join(". ");
    $("#viewer-caption").textContent = p.caption || "";
    $("#viewer-caption").hidden = !p.caption;
    const spec = $("#viewer-spec");
    spec.replaceChildren();
    const row = (k, v) => v && spec.append(h("div", {}, h("dt", { text: k }), h("dd", { text: v })));
    row("Camera", p.camera);
    row("Lens", p.lens);
    row("Exposure", exposure(p));
    row("Medium", p.medium);
    row("Frame", String(p._frame).padStart(4, "0"));
    const pal = $("#viewer-palette");
    pal.replaceChildren(...(p.palette || []).map((c) => h("span", { class: "chip-swatch", style: `background:${c}`, title: c })));
    const more = $("#viewer-more");
    more.replaceChildren();
    const link = (text, key, value) => more.append(h("button", { type: "button", class: "chip", text, onclick: () => filterTo(key, value) }));
    if (p.place) link(`More from ${p.place}`, "place", p.place);
    if (p.series) link(`Series: ${p.series}`, "series", p.series);
    for (const t of p.tags || []) link(t, "tag", t);
    if (p.family) link(`More ${p.family.toLowerCase()}`, "colour", p.family);
    writeURL();
    // Warm the next image.
    const nx = list[(current + 1) % list.length];
    if (nx) new Image().src = nx.src.m;
  }
  function openViewer(id) {
    const i = list.findIndex((p) => p.id === id);
    if (i < 0) return;
    showPhoto(i);
    if (!viewer.open) viewer.showModal();
    $("#viewer-close").focus();
  }
  function closeViewer() {
    if (viewer.open) viewer.close();
  }
  viewer.addEventListener("close", () => {
    const id = state.photo;
    state.photo = null;
    writeURL();
    document.querySelector(`[data-id="${CSS.escape(id || "")}"]`)?.focus();
  });
  viewer.addEventListener("click", (e) => { if (e.target === viewer || e.target.classList.contains("viewer-stage")) closeViewer(); });
  viewer.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") { e.preventDefault(); showPhoto(current + 1); }
    if (e.key === "ArrowLeft") { e.preventDefault(); showPhoto(current - 1); }
  });
  $("#viewer-prev").addEventListener("click", () => showPhoto(current - 1));
  $("#viewer-next").addEventListener("click", () => showPhoto(current + 1));
  $("#viewer-close").addEventListener("click", closeViewer);

  // ---------- Ambient slideshow ----------
  const amb = $("#ambient");
  const ambImgs = amb.querySelectorAll(".ambient-img");
  let ambIndex = 0, ambLayer = 0, ambTimer = 0, ambPaused = false, ambReturn = null;
  function ambShow(i) {
    if (!list.length) return;
    ambIndex = (i + list.length) % list.length;
    const p = list[ambIndex];
    ambLayer ^= 1;
    const img = ambImgs[ambLayer], other = ambImgs[ambLayer ^ 1];
    img.onload = () => {
      img.classList.add("on");
      other.classList.remove("on");
    };
    img.src = p.src.l;
    img.alt = altText(p);
    other.alt = "";
    $("#ambient-meta").textContent = [label(p), when(p), p.camera, exposure(p)].filter(Boolean).join("   /   ");
    new Image().src = list[(ambIndex + 1) % list.length].src.l;
    ambSchedule();
  }
  function ambSchedule() {
    clearTimeout(ambTimer);
    if (!ambPaused) ambTimer = setTimeout(() => ambShow(ambIndex + 1), 7000);
  }
  function ambOpen() {
    if (!list.length) return;
    ambReturn = document.activeElement;
    amb.hidden = false;
    document.body.classList.add("ambient-on");
    ambPaused = reduceMotion.matches;
    $("#ambient-pause").setAttribute("aria-pressed", String(ambPaused));
    $("#ambient-pause").textContent = ambPaused ? "Play" : "Pause";
    amb.requestFullscreen?.().catch(() => {});
    ambShow(0);
    $("#ambient-close").focus();
  }
  function ambClose() {
    clearTimeout(ambTimer);
    amb.hidden = true;
    document.body.classList.remove("ambient-on");
    ambImgs.forEach((i) => { i.classList.remove("on"); i.removeAttribute("src"); });
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    ambReturn?.focus?.();
  }
  $("#play").addEventListener("click", ambOpen);
  $("#ambient-close").addEventListener("click", ambClose);
  $("#ambient-next").addEventListener("click", () => ambShow(ambIndex + 1));
  $("#ambient-prev").addEventListener("click", () => ambShow(ambIndex - 1));
  $("#ambient-pause").addEventListener("click", (e) => {
    ambPaused = !ambPaused;
    e.currentTarget.setAttribute("aria-pressed", String(ambPaused));
    e.currentTarget.textContent = ambPaused ? "Play" : "Pause";
    ambSchedule();
  });
  amb.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); ambClose(); }
    if (e.key === "ArrowRight") ambShow(ambIndex + 1);
    if (e.key === "ArrowLeft") ambShow(ambIndex - 1);
    if (e.key === "Tab") { // keep focus inside
      const f = [...amb.querySelectorAll("button")];
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  });
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && !amb.hidden) ambClose(); });

  // ---------- Controls ----------
  let qTimer = 0;
  $("#q").addEventListener("input", (e) => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { state.q = e.target.value; update(); }, 120);
  });
  document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => { state.view = b.dataset.view; update(); }));
  $("#sort").addEventListener("change", (e) => {
    state.sort = e.target.value;
    if (state.sort === "shuffle") shuffleSeed = Math.floor(Math.random() * 1e9);
    update();
  });
  $("#fx").addEventListener("change", (e) => { state.fx = e.target.value; applyFx(); writeURL(); });
  $("#clear-all").addEventListener("click", clearAll);

  const filtersPanel = $("#filters");
  const openBtn = $("#filters-open");
  function setFilters(open) {
    document.body.classList.toggle("filters-open", open);
    openBtn.setAttribute("aria-expanded", String(open));
    if (open) filtersPanel.querySelector("summary, input, button")?.focus();
    else openBtn.focus();
  }
  openBtn.addEventListener("click", () => setFilters(!document.body.classList.contains("filters-open")));
  $("#filters-done").addEventListener("click", () => setFilters(false));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.body.classList.contains("filters-open")) setFilters(false);
    if (e.key === "/" && !/input|select|textarea/i.test(document.activeElement.tagName) && !viewer.open && amb.hidden) {
      e.preventDefault();
      $("#q").focus();
    }
  });

  // ---------- Start ----------
  const bar = $(".bar");
  const setBar = () => document.documentElement.style.setProperty("--bar-offset", `${bar.offsetHeight}px`);
  if ("ResizeObserver" in window) new ResizeObserver(setBar).observe(bar);
  setBar();
  readURL();
  $("#q").value = state.q;
  $("#sort").value = state.sort;
  fetch("/photos/manifest.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : { photos: [] }))
    .catch(() => ({ photos: [] }))
    .then((data) => {
      const photos = (data.photos || []).slice().sort((a, b) => String(a.date || "9999").localeCompare(String(b.date || "9999")));
      all = photos.map(prepare);
      update();
      if (state.photo) openViewer(state.photo);
    });
})();
