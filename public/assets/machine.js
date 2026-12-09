// Shared by every page. Loaded in <head> (not deferred) so the room's light is
// set before the first paint.
//
// One number drives the whole site: a camera's white balance, in kelvin. Low
// settings render the world cold and blue, as photos from around 2000 did;
// high settings bring in sodium. It behaves like a camera, not a colour wash:
// per-channel gains with clipped highlights, and shadows that stay teal.
//
// Public API (window.machine):
//   kelvin     the white balance on screen now (moves during the auto-WB hunt)
//   target     the white balance the visitor chose
//   palette(k) interface palette {bg,bg2,ink,ink2,light,exposure}
//   gains(k), shoot(rgb,k)   camera gains; shoot = full gains (lights, emitters)
//   surface(rgb,k,{split,lift})  split-tone: gains fade out in the shadows, which stay teal.
//                            split (0-1, default 1) gates the split-tone; lift is the teal floor.
//   set(k), MIN, MAX, PRESETS, DUR (motion tokens in ms, same as the CSS --dur-*)
//   dialHeld   true when the latest touch on a dial was taken by the dial (a tap
//              or a horizontal drag); false once it handed a vertical swipe back
//              to the page. Touch walkers check it on touchend.
// Every change fires a window "kelvin" event: detail {kelvin, target, palette}.
(() => {
  const KEY = "sd-kelvin";
  const MIN = 2700, MAX = 7000, DEFAULT = 3200;
  const PRESETS = [2700, 3200, 4000, 5600, 7000];
  // Motion tokens. Keep in step with --dur-* in machine.css.
  const DUR = Object.freeze({ 1: 120, 2: 240, 3: 700, 4: 1600 });

  // Interface palettes along the dial, mixed in OKLab: ultramarine (2700), cyan
  // fluorescent (3200), green-white fluorescent office (4000), tungsten lobby
  // (5600), sodium street at night (7000). Even at the warm end the room stays
  // dark: sodium lamps in a cold night, never sepia. The stops sit on the
  // ruler's presets, so a drag that snaps to a glyph lands on an authored look.
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const STOPS = [
    [2700, { bg: "#070e2c", bg2: "#101a46", ink: "#e0e6ff", ink2: "#9ba8de", light: "#7b98ff", exposure: 0.8 }],
    [3200, { bg: "#041625", bg2: "#0a2739", ink: "#d8f1fb", ink2: "#8cbad0", light: "#80d4f8", exposure: 1.0 }],
    [4000, { bg: "#0b1512", bg2: "#15221e", ink: "#e8f4ec", ink2: "#a1b3aa", light: "#dcf5e4", exposure: 0.95 }],
    [5600, { bg: "#15110d", bg2: "#241d17", ink: "#f5ebdd", ink2: "#b8a894", light: "#ffdcaa", exposure: 0.75 }],
    [7000, { bg: "#110e12", bg2: "#211a1c", ink: "#ffe9d2", ink2: "#c4a68c", light: "#ffad55", exposure: 0.55 }],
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
  const mixLab = (A, B, t) => A.map((v, j) => v + (B[j] - v) * t);

  // Camera gains (normalised to green) and a teal lift for the shadows.
  const GAINS = [
    [2700, [0.68, 0.965, 1.36]],
    [2900, [0.72, 0.97, 1.3]],
    [4000, [0.86, 1.02, 1.12]],
    [4900, [0.98, 1.0, 0.97]],
    [6500, [1.18, 1.0, 0.8]],
    [7000, [1.26, 0.97, 0.7]],
  ];
  const LIFT = [0, 4, 8]; // added to every channel value (0-255): shadows lean teal
  const SHADOW_LIFT = [0, 8, 14]; // the split-tone's teal floor for diffuse surfaces

  const clamp = (k) => Math.min(MAX, Math.max(MIN, Math.round(Number(k) || DEFAULT)));
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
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
      out[key] = rgb(mixLab(oklab(hex(a[key])), oklab(hex(b[key])), t));
    }
    return out;
  }
  function gains(k) {
    const [a, b, t] = lerpStops(GAINS, clamp(k));
    return a.map((v, j) => v + (b[j] - v) * t);
  }
  // Pass a neutral scene colour through the camera: lights and emitters.
  function shoot(c, k = shown) {
    const g = gains(k);
    return c.map((v, j) => byte(v * g[j] + LIFT[j] * (1 - v / 255)));
  }
  // Diffuse surfaces: the gains fade out with luminance (g' = 1 + (g-1)*lum^1.5)
  // so the light carries the warmth and the room stays cold. split (0-1) gates
  // the effect: 0 is a plain camera (full gains), 1 the full split-tone.
  function surface(c, k = shown, { split = 1, lift = SHADOW_LIFT } = {}) {
    const g = gains(k);
    const lum = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
    const w = 1 - split * (1 - lum ** 1.5);
    return c.map((v, j) => byte(v * (1 + (g[j] - 1) * w) + lift[j] * (1 - lum)));
  }

  // Painted steel, glass and ink, written as CSS variables so every sign
  // frame, flap and mount sits under the same camera. Neutral values are the
  // round-1 hex codes; each is split-toned, then pulled halfway to the room's hue.
  const MATERIALS = {
    "steel-hi": [90, 100, 105], // bevel highlight, sign tab
    steel: [58, 66, 71],        // sign frame
    steel2: [29, 35, 38],       // cap, flap top half
    steel3: [18, 23, 26],       // plate, flap bottom half
    void: [8, 10, 12],          // deepest recess: board, ambient
    screen: [7, 16, 22],        // dark LCD glass
  };
  const FLAP_PAPER = [241, 239, 230];
  const SURROUND = [13, 14, 15];
  const OPAL = [238, 240, 238];
  function materials(p, k) {
    const room = oklab(p.bg2);
    const out = {};
    for (const name in MATERIALS) {
      const lab = oklab(surface(MATERIALS[name], k));
      out[name] = rgb([lab[0], (lab[1] + room[1]) / 2, (lab[2] + room[2]) / 2]);
    }
    // Photo surround: almost neutral (chroma <= 0.01) so black and white frames
    // never pick up a cast by simultaneous contrast.
    const s = mixLab(oklab(SURROUND), oklab(p.bg), 0.2);
    const c = Math.hypot(s[1], s[2]);
    if (c > 0.01) { s[1] *= 0.01 / c; s[2] *= 0.01 / c; }
    out.surround = rgb(s);
    // Ink printed on lit faces: near-black, carrying the room and a little of the lamp.
    const bg2 = oklab(p.bg2), li = oklab(p.light);
    out["sign-ink"] = rgb([0.15, bg2[1] * 0.6 + li[1] * 0.25, bg2[2] * 0.6 + li[2] * 0.25]);
    out["flap-ink"] = rgb(mixLab(oklab(FLAP_PAPER), oklab(p.ink), 0.35));
    // Light table: a backlit opal that leans toward the room's lamp but stays
    // near-neutral (chroma <= 0.02; the art review's cap, inside the 0.03
    // contract), and dims with the scene's exposure.
    const t = mixLab(oklab(OPAL), oklab(p.light), 0.2);
    const tc = Math.hypot(t[1], t[2]);
    if (tc > 0.02) { t[1] *= 0.02 / tc; t[2] *= 0.02 / tc; }
    t[0] = 0.62 + 0.3 * p.exposure;
    out.table = rgb(t);
    return out;
  }

  let current = DEFAULT; // what the visitor chose
  let shown = DEFAULT;   // what is on screen (differs only during the hunt)
  try { current = shown = clamp(localStorage.getItem(KEY) || DEFAULT); } catch (e) {}

  const root = document.documentElement.style;
  function paint(k) {
    shown = Math.min(MAX, Math.max(MIN, k));
    const p = palette(shown);
    for (const key in p) if (key !== "exposure") root.setProperty(`--${key}-rgb`, p[key].join(" "));
    const m = materials(p, shown);
    for (const key in m) root.setProperty(`--${key}-rgb`, m[key].join(" "));
    root.setProperty("--exposure", p.exposure.toFixed(3));
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = `rgb(${p.bg.join(",")})`;
    window.dispatchEvent(new CustomEvent("kelvin", { detail: { kelvin: shown, target: current, palette: p } }));
  }
  function syncControls() {
    document.querySelectorAll(".kelvin input").forEach((el) => {
      // The input holds whole 100K steps; a drag may sit between them.
      if (Math.abs(Number(el.value) - current) >= 50) el.value = current;
      el.setAttribute("aria-valuetext", `${current} kelvin`);
    });
    document.querySelectorAll(".kelvin output").forEach((el) => (el.textContent = `${current}K`));
  }
  function apply(k, persist) {
    cancelAnimationFrame(hunt);
    current = clamp(k);
    if (persist) { try { localStorage.setItem(KEY, String(current)); } catch (e) {} }
    syncControls();
    paint(current);
  }

  window.machine = {
    get kelvin() { return shown; },
    get target() { return current; },
    palette, gains, shoot, surface,
    set: (k) => apply(k, true),
    MIN, MAX, PRESETS, DUR,
  };

  // Letting go of the dial makes the light hunt and settle, like auto white
  // balance. Only the palette moves; the dial and its value stay put.
  let hunt = 0;
  const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function settle(target) {
    if (still()) return;
    cancelAnimationFrame(hunt);
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.max(0, (now - t0) / DUR[3]);
      if (t >= 1) { paint(target); return; }
      paint(target + 150 * Math.exp(-4 * t) * Math.cos(t * Math.PI * 3));
      hunt = requestAnimationFrame(step);
    };
    hunt = requestAnimationFrame(step);
  }

  paint(current);

  // The dial is a camera's white balance ruler: ticks every 100K, preset
  // glyphs at the classic settings (y 0-9), ticks below them (from y 13), and a
  // track painted with the palette.
  const ray = (i, r0, r1) => {
    const a = (i * Math.PI) / 4, c = Math.cos(a), s = Math.sin(a);
    return `M${(6 + c * r0).toFixed(2)} ${(4.5 + s * r0).toFixed(2)}L${(6 + c * r1).toFixed(2)} ${(4.5 + s * r1).toFixed(2)}`;
  };
  const GLYPHS = {
    2700: '<circle cx="6" cy="3.5" r="3"/><path d="M4.5 7.5h3M5 9h2"/>', // household bulb
    3200: '<rect x="2" y="3" width="8" height="3" rx="1.5"/><path d="M.5 3.8h1.5M.5 5.2h1.5M10 3.8h1.5M10 5.2h1.5"/>', // one tube, end pins
    4000: '<rect x="1" y="1.5" width="10" height="6"/><path d="M1 4.5h10M4.33 1.5v6M7.67 1.5v6"/>', // louvred ceiling panel
    5600: `<circle cx="6" cy="4.5" r="2"/><path d="${Array.from({ length: 8 }, (_, i) => ray(i, 3.5, 4.8)).join("")}"/>`, // sun
    7000: '<path d="M2 8.5h8a2.6 2.6 0 0 0-1-5 3.2 3.2 0 0 0-6 1A2 2 0 0 0 2 8.5z"/>', // cloud
  };
  function buildDial(el) {
    if (el.querySelector(".kelvin-scale")) return;
    const span = MAX - MIN;
    let svg = `<svg class="kelvin-scale" viewBox="0 0 180 22" aria-hidden="true" preserveAspectRatio="none">`;
    for (let k = MIN; k <= MAX; k += 100) {
      const x = ((k - MIN) / span) * 176 + 2;
      const major = PRESETS.includes(k);
      svg += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${major ? 13 : 16}" y2="22"/>`;
      if (major) svg += `<g transform="translate(${(x - 6).toFixed(1)} 0)">${GLYPHS[k]}</g>`;
    }
    el.insertAdjacentHTML("afterbegin", svg + "</svg>");
    const stops = [];
    for (let i = 0; i <= 11; i++) stops.push(`rgb(${palette(MIN + (span * i) / 11).light.join(" ")})`);
    el.style.setProperty("--track", `linear-gradient(90deg, ${stops.join(", ")})`);
    const input = el.querySelector("input");
    const out = el.querySelector("output");
    if (out) out.setAttribute("aria-hidden", "true"); // the input's valuetext already speaks
    if (input) wireDial(el, input);
  }

  // Keys: 100K a press, no detents and no hunt. Pointers (mouse, finger, pen):
  // the whole box is the handle, the value comes from x, presets have detents
  // and letting go hunts. Native range dragging is replaced so iOS, where only
  // the thumb can be grabbed, behaves like everywhere else.
  // Touch waits 8px before it decides: a mostly vertical swipe is handed back
  // to the page (walk the corridor, scroll the drawer) and never changes the
  // value; only horizontal movement sets it. A tap with no movement jumps.
  const DETENT = 80;
  const SLOP = 8;
  const buzz = (ms) => { try { navigator.vibrate?.(ms); } catch (e) {} };
  let held = false; // see machine.dialHeld
  window.addEventListener("pointerdown", () => { held = false; }, { capture: true, passive: true });
  Object.defineProperty(window.machine, "dialHeld", { get: () => held });
  function wireDial(el, input) {
    input.step = "100";
    input.min = String(MIN);
    input.max = String(MAX);
    let drag = null;
    const track = () => {
      const r = input.getBoundingClientRect();
      return { left: r.left + 1.5, width: Math.max(1, r.width - 3) }; // thumb is 3px
    };
    const fromX = (x) => {
      const t = track();
      if (drag.abs) return MIN + ((x - t.left) / t.width) * (MAX - MIN);
      return drag.k0 + ((x - drag.x0) / t.width) * (MAX - MIN);
    };
    const detent = (k) => {
      for (const p of PRESETS) if (Math.abs(k - p) <= DETENT) return p;
      return null;
    };
    const move = (x) => {
      let k = Math.min(MAX, Math.max(MIN, fromX(x)));
      const d = detent(k);
      if (d !== null) k = d; else k = Math.round(k / 50) * 50;
      if (d !== null && d !== drag.detent) buzz(8);
      drag.detent = d;
      if (k !== current) { drag.moved = true; apply(k, false); }
    };
    const take = () => { // the dial owns this gesture
      drag.pending = false;
      held = true;
      input.focus({ preventScroll: true });
      el.classList.add("is-dragging");
    };
    el.addEventListener("pointerdown", (e) => {
      if (e.button > 0 || drag) return;
      e.preventDefault(); // no native thumb drag or text selection
      const t = track();
      drag = {
        id: e.pointerId, x0: e.clientX, y0: e.clientY, k0: current,
        abs: e.clientX >= t.left - 8 && e.clientX <= t.left + t.width + 8,
        detent: detent(current), moved: false, pending: e.pointerType === "touch",
      };
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      if (drag.pending) { held = true; return; } // a tap belongs to the dial until it moves
      take();
      if (drag.abs) move(e.clientX);
    });
    el.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.pending) {
        const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
        if (Math.abs(dy) > Math.abs(dx)) { // vertical: hand the swipe back
          const id = drag.id;
          drag = null;
          held = false;
          try { el.releasePointerCapture(id); } catch (err) {}
          return;
        }
        take();
      }
      move(e.clientX);
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.pending) {
        // A tap that never moved: jump there, if it landed on the track.
        // A cancel means the browser took the gesture (a scroll): no change.
        const tap = e.type === "pointerup" && drag.abs;
        if (tap) { take(); move(drag.x0); }
        else { drag = null; held = false; return; }
      }
      const moved = drag.moved || current !== drag.k0;
      drag = null;
      el.classList.remove("is-dragging");
      if (moved) {
        try { localStorage.setItem(KEY, String(current)); } catch (err) {}
        buzz(6);
        settle(current);
      }
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("lostpointercapture", end);
    // Keyboard and assistive tech (VoiceOver swipes) arrive here as plain steps.
    input.addEventListener("input", () => { if (!drag) apply(Number(input.value), true); });
  }

  // The film grain rests after 15s without input (html[data-idle]), so an idle
  // laptop's compositor and GPU can sleep. Any input wakes it.
  const IDLE = 15000;
  const de = document.documentElement;
  let lastInput = 0, idleTimer = 0;
  const checkIdle = () => {
    const left = IDLE - (performance.now() - lastInput);
    if (left > 0) { idleTimer = setTimeout(checkIdle, left + 50); return; }
    idleTimer = 0;
    de.setAttribute("data-idle", "");
  };
  const wake = () => {
    lastInput = performance.now();
    if (de.hasAttribute("data-idle")) de.removeAttribute("data-idle");
    if (!idleTimer) idleTimer = setTimeout(checkIdle, IDLE);
  };
  ["pointermove", "pointerdown", "keydown", "wheel", "scroll", "touchstart"].forEach((ev) => window.addEventListener(ev, wake, { capture: true, passive: true }));
  wake();

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(".kelvin").forEach(buildDial);
    syncControls();
    paint(shown);
    window.addEventListener("storage", (e) => { if (e.key === KEY && e.newValue) apply(e.newValue, false); });
  });
})();
