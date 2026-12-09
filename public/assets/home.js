// Home page: project drawings and the photograph strip.
(() => {
  const NS = "http://www.w3.org/2000/svg";
  const el = (name, attrs) => {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  };

  // Krisha Mapper: a pixel globe, land from smooth deterministic noise.
  const globe = document.querySelector("svg.globe");
  if (globe) {
    const n = 23, cell = 220 / n, r = n / 2 - 0.4;
    const noise = (x, y) =>
      Math.sin(x * 0.55 + 1.3) * Math.cos(y * 0.42 - 0.6) +
      0.6 * Math.sin((x + y) * 0.33 + 2.1) +
      0.35 * Math.cos(x * 1.1 - y * 0.7);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dx = x - n / 2 + 0.5, dy = y - n / 2 + 0.5;
        if (Math.hypot(dx, dy) > r) continue;
        const land = noise(x, y) > 0.3;
        const inset = land ? 0.6 : cell * 0.34;
        globe.append(el("rect", {
          x: (x * cell + inset).toFixed(2),
          y: (y * cell + inset).toFixed(2),
          width: (cell - inset * 2).toFixed(2),
          height: (cell - inset * 2).toFixed(2),
          class: land ? "land" : "sea",
        }));
      }
    }
  }

  // Listening History Explorer: plays per week across a year.
  const bars = document.querySelector("svg.bars");
  if (bars) {
    const count = 52, w = 200 / count, peak = 37;
    for (let i = 0; i < count; i++) {
      const v = 0.42 + 0.22 * Math.sin(i / 5.5) + 0.16 * Math.sin(i * 1.7 + 0.4) + 0.12 * Math.cos(i * 0.61);
      const h = Math.max(6, Math.min(1, i === peak ? 0.96 : v) * 170);
      bars.append(el("rect", {
        x: (10 + i * w + 0.5).toFixed(2),
        y: (195 - h).toFixed(2),
        width: (w - 1.2).toFixed(2),
        height: h.toFixed(2),
        class: i === peak ? "peak" : "bar",
      }));
    }
    bars.append(el("rect", { x: 10, y: 196, width: 200, height: 1, class: "axis" }));
  }

  // Recent photographs.
  const strip = document.getElementById("strip");
  if (!strip) return;
  const empty = () => {
    const p = document.createElement("p");
    p.className = "strip-empty";
    p.textContent = "The first photographs are on their way. The archive opens when they land.";
    strip.replaceWith(p);
  };
  fetch("/photos/manifest.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((data) => {
      const photos = (data.photos || []).slice();
      if (!photos.length) return empty();
      photos.sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || String(b.date || "").localeCompare(String(a.date || "")));
      for (const p of photos.slice(0, 12)) {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = `/photos/?photo=${encodeURIComponent(p.id)}`;
        const img = new Image();
        img.src = p.src.s;
        img.width = p.thumb ? p.thumb[0] : 480;
        img.height = p.thumb ? p.thumb[1] : 320;
        img.loading = "lazy";
        img.decoding = "async";
        img.alt = p.alt || p.title || [p.place, p.year].filter(Boolean).join(", ") || "Photograph";
        img.style.backgroundColor = p.avg || "";
        const cap = document.createElement("span");
        cap.className = "cap";
        cap.textContent = [p.place, p.year].filter(Boolean).join(", ");
        a.append(img, cap);
        li.append(a);
        strip.append(li);
      }
    })
    .catch(empty);
})();
