// Shared by every page. Loaded in <head> (not deferred) so the room's light is
// set before the first paint.
//
// One number drives the whole site: a camera's white balance, in kelvin. Low
// settings render the world cold and blue, as photos from around 2000 did;
// high settings bring in sodium. It behaves like a camera, not a colour wash:
// per-channel gains with clipped highlights, and shadows that stay teal.
(() => {
  const KEY = "sd-kelvin";
  const MIN = 2700, MAX = 7000, DEFAULT = 3200;
  const PRESETS = [2700, 3200, 4000, 5600, 7000];

  // Interface palettes: five places along the dial (ultramarine, fluorescent
  // cyan, office white, tungsten, sodium night), mixed in OKLab. Even at the warm
  // end the room stays dark and cool: sodium lamps in a cold night, never sepia.
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const STOPS = [
    [2700, { bg: "#0b1a30", bg2: "#132744", ink: "#dfeaff", ink2: "#93a9cc", light: "#8ab8ff", accent: "#6aa0ff", exposure: 0.9 }],
    [3600, { bg: "#081a1f", bg2: "#0f2a2e", ink: "#dcf3f1", ink2: "#8fb7b4", light: "#a4e8e1", accent: "#5fd0c8", exposure: 1.0 }],
    [4600, { bg: "#0e1416", bg2: "#1a2326", ink: "#eef3f1", ink2: "#a3b0ad", light: "#e8f3ef", accent: "#b8d8d0", exposure: 0.95 }],
    [5800, { bg: "#121214", bg2: "#201e1d", ink: "#f5ede2", ink2: "#b4a898", light: "#ffe0b0", accent: "#f3c27e", exposure: 0.75 }],
    [7000, { bg: "#110e12", bg2: "#211a1c", ink: "#ffe9d2", ink2: "#c4a68c", light: "#ffad55", accent: "#ff9640", exposure: 0.55 }],
  ];
  const toLin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const toSrgb = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  function oklab([r, g, b]) {
    [r, g, b] = [r, g, b].map(toLin);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  }
  function rgb([L, A, B]) {
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
      .map((c) => Math.max(0, Math.min(255, Math.round(toSrgb(Math.max(0, c))))));
  }

  // Camera gains (normalised to green) and a teal lift for the shadows.
  const GAINS = [
    [2700, [0.68, 0.965, 1.36]],
    [2900, [0.72, 0.97, 1.3]],
    [4000, [0.86, 1.02, 1.12]],
    [4900, [0.98, 1.04, 0.97]],
    [6500, [1.18, 1.0, 0.8]],
    [7000, [1.26, 0.97, 0.7]],
  ];
  const LIFT = [0, 4, 8]; // added to every channel value (0-255): shadows lean teal

  const clamp = (k) => Math.min(MAX, Math.max(MIN, Math.round(Number(k) || DEFAULT)));
  function lerpStops(stops, k) {
    let i = 1;
    while (i < stops.length - 1 && k > stops[i][0]) i++;
    const [k0, a] = stops[i - 1], [k1, b] = stops[i];
    const t = Math.min(1, Math.max(0, (k - k0) / (k1 - k0)));
    return [a, b, t];
  }
  function palette(k) {
    const [a, b, t] = lerpStops(STOPS, clamp(k));
    const out = {};
    for (const key in a) {
      if (key === "exposure") { out.exposure = a.exposure + (b.exposure - a.exposure) * t; continue; }
      const A = oklab(hex(a[key])), B = oklab(hex(b[key]));
      out[key] = rgb(A.map((v, j) => v + (B[j] - v) * t));
    }
    return out;
  }
  function gains(k) {
    const [a, b, t] = lerpStops(GAINS, clamp(k));
    return a.map((v, j) => v + (b[j] - v) * t);
  }
  // Pass a neutral scene colour through the camera.
  function shoot(rgb, k = current) {
    const g = gains(k);
    return rgb.map((v, j) => Math.max(0, Math.min(255, Math.round(v * g[j] + LIFT[j] * (1 - v / 255)))));
  }

  let current = DEFAULT;
  try { current = clamp(localStorage.getItem(KEY) || DEFAULT); } catch (e) {}

  function apply(k, persist) {
    current = clamp(k);
    const p = palette(current);
    const s = document.documentElement.style;
    for (const key in p) if (key !== "exposure") s.setProperty(`--${key}-rgb`, p[key].join(" "));
    s.setProperty("--exposure", p.exposure.toFixed(3));
    s.setProperty("--kelvin", String(current));
    s.setProperty("--warmth", ((current - MIN) / (MAX - MIN)).toFixed(3));
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = `rgb(${p.bg.join(",")})`;
    if (persist) { try { localStorage.setItem(KEY, String(current)); } catch (e) {} }
    document.querySelectorAll(".kelvin input").forEach((el) => {
      if (Number(el.value) !== current) el.value = current;
      el.setAttribute("aria-valuetext", `${current} kelvin`);
    });
    document.querySelectorAll(".kelvin output").forEach((el) => (el.textContent = `${current}K`));
    window.dispatchEvent(new CustomEvent("kelvin", { detail: { kelvin: current, palette: p } }));
  }

  window.machine = { get kelvin() { return current; }, palette, gains, shoot, set: (k) => apply(k, true), MIN, MAX, PRESETS };
  apply(current, false);

  // The dial is a camera's white balance ruler: ticks every 100K, preset
  // glyphs at the classic settings, and a track painted with the palette.
  const GLYPHS = {
    2700: '<circle cx="6" cy="5" r="3.2"/><path d="M4.5 9.5h3M5 11h2"/>',                 // bulb
    3200: '<path d="M1.5 4h9M1.5 7h9" /><path d="M1.5 2.5v6M10.5 2.5v6"/>',                // tube
    4000: '<rect x="1.5" y="3" width="9" height="5"/><path d="M1.5 5.5h9"/>',               // fluorescent panel
    5600: '<circle cx="6" cy="6" r="2.4"/><path d="M6 .8v1.6M6 9.6v1.6M.8 6h1.6M9.6 6h1.6"/>', // sun
    7000: '<path d="M2 9h8a2.6 2.6 0 0 0-1-5 3.2 3.2 0 0 0-6 1A2 2 0 0 0 2 9z"/>',          // cloud
  };
  function buildDial(el) {
    if (el.querySelector(".kelvin-scale")) return;
    const span = MAX - MIN;
    let svg = `<svg class="kelvin-scale" viewBox="0 0 180 22" aria-hidden="true" preserveAspectRatio="none">`;
    for (let k = MIN; k <= MAX; k += 100) {
      const x = ((k - MIN) / span) * 176 + 2;
      const major = PRESETS.includes(k);
      svg += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${major ? 12 : 16}" y2="22"/>`;
      if (major) svg += `<g transform="translate(${(x - 6).toFixed(1)} 0)">${GLYPHS[k]}</g>`;
    }
    el.insertAdjacentHTML("afterbegin", svg + "</svg>");
    const stops = [];
    for (let i = 0; i <= 11; i++) stops.push(`rgb(${palette(MIN + (span * i) / 11).light.join(" ")})`);
    el.style.setProperty("--track", `linear-gradient(90deg, ${stops.join(", ")})`);
  }
  // Letting go of the dial makes the light hunt and settle, like auto white balance.
  let hunt = 0;
  function settle(target) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    cancelAnimationFrame(hunt);
    const t0 = performance.now();
    const step = (now) => {
      const t = (now - t0) / 520;
      if (t >= 1) { apply(target, true); return; }
      apply(target + 150 * Math.exp(-4 * t) * Math.cos(t * Math.PI * 3), false);
      hunt = requestAnimationFrame(step);
    };
    hunt = requestAnimationFrame(step);
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(".kelvin").forEach(buildDial);
    apply(current, false);
    document.querySelectorAll(".kelvin input").forEach((el) => {
      el.addEventListener("change", () => { settle(current); try { navigator.vibrate?.(8); } catch (e) {} });
      // Detents: the dial settles on the classic camera presets.
      el.addEventListener("input", () => {
        let k = Number(el.value);
        for (const p of PRESETS) if (Math.abs(k - p) <= 70) k = p;
        apply(k, true);
      });
    });
    window.addEventListener("storage", (e) => { if (e.key === KEY && e.newValue) apply(e.newValue, false); });
  });
})();
