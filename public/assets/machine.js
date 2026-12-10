// Shared by every page. Loaded in <head> (not deferred) so the room's light is
// set before the first paint.
//
// Two numbers drive the whole site, like a camera: white balance, in kelvin,
// and exposure compensation, in stops. The white balance split-tones the
// world, as film or fluorescent light does, never a flat colour wash: at 2700
// ultramarine shadows, steel-blue midtones and near-white blue lamps; at 7000
// brown-black shadows, amber midtones and sodium-yellow lamps. Exposure
// brightens or darkens the room (0.5x to 1.45x) within limits that keep every
// text pairing readable. Photographs are never touched by either.
//
// Public API (window.machine):
//   kelvin     the white balance on screen now (moves during the auto-WB hunt)
//   target     the white balance the visitor chose
//   ev         the visitor's exposure compensation, EV_MIN..EV_MAX stops (0 = as authored)
//   compensation  ev as a plain multiplier: 0.5 at -1, 1 at 0, 1.45 at +1
//   exposure   scene exposure multiplier on screen now: the palette's own exposure
//              for this kelvin times compensation (= palette(kelvin).exposure)
//   palette(k, ev = current ev)  interface palette {bg,bg2,ink,ink2,light (rgb arrays),
//              exposure, compensation (numbers)}
//   gains(k, lum?)   the camera's per-channel gains: the midtone's, or the band at lum (0-1)
//   shoot(rgb,k)     the split-toning camera, for lights and emitters
//   surface(rgb,k,{split,lift,ev})  the same camera for diffuse surfaces. split (0-1,
//              default 1) gates the shadows' own tone (0: they take the midtone cast);
//              lift (rgb, default the film base of k) is added in the shadows; below
//              ev 0 (default the visitor's) the surface loses chroma, as film does.
//   shade(rgb,k)     deep shadow (the crowd's ink): the camera's colour held at OKLCH
//              L <= 0.15, C <= 0.025, warm-end hues pulled to 40 degrees
//   swatch(k)    a saturated swatch of k's midtone hue (the dial's track)
//   set(k)       choose a white balance (no animation)
//   snap(k)      glide to a white balance and let it hunt, as a tap on a ruler icon does
//   setEv(v)     choose an exposure compensation
//   snapEv(v)    glide to an exposure compensation, as a tap on the level does (to 0)
//   flip(el, text)  set a .num-cell's text with one split-flap turn (machine.css)
//   MIN, MAX, PRESETS, EV_MIN, EV_MAX, DUR (motion tokens in ms, same as the CSS --dur-*)
//   LAMP, SODIUM  rgb of a lit sodium panel's face and of the light it throws (7000K)
//   dialHeld   true when the latest pointer gesture that started on a dial was
//              taken by the dial: sideways anywhere sets white balance; up/down
//              sets exposure (by mouse anywhere; by touch only from the 40px
//              column at the level, after 12px, 96px per stop). Any other touch
//              that goes up or down is let go (false), so it walks. Touch
//              walkers check it on touchend.
// Every change of either number fires a window "kelvin" event:
//   detail {kelvin, target, ev, exposure, compensation, palette}.
// CSS gets --*-rgb triplets, --exposure (scene multiplier), --compensation and --ev (-1..1).
(() => {
  const KEY = "sd-kelvin", EV_KEY = "sd-exposure";
  const MIN = 2700, MAX = 7000, DEFAULT = 3200;
  const PRESETS = [2700, 3200, 4000, 5600, 7000];
  const EV_MIN = -1, EV_MAX = 1;
  // Motion tokens. Keep in step with --dur-* in machine.css.
  const DUR = Object.freeze({ 1: 120, 2: 240, 3: 700, 4: 1600 });

  // Interface palettes along the dial, mixed in OKLab. Each is split-toned like
  // the camera below: the room (bg, bg2) is the shadow tone, ink2 the midtone,
  // ink and the lamp the highlight. 2700 is cold fluorescent film: ultramarine
  // shadows, steel-blue midtones, near-white blue lamps. 3200 is cyan
  // fluorescent, 4000 the green-white office with cyan-steel shadows (the same
  // building as the corridor), 5600 amber tungsten, 7000 sodium vapour: amber
  // midtones, yellow lamps, brown-black shadows. The stops sit on the ruler's
  // presets, so a drag that snaps to a glyph (or a tap on one) lands on an
  // authored look.
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const STOPS = [
    [2700, { bg: "#060b26", bg2: "#0f1a40", ink: "#e6eeff", ink2: "#a2b6dc", light: "#d6e4ff", exposure: 0.85 }],
    [3200, { bg: "#0a1822", bg2: "#132a37", ink: "#d8f1fb", ink2: "#8fbacd", light: "#9cdcf8", exposure: 1.0 }],
    [4000, { bg: "#0e1b21", bg2: "#16272e", ink: "#e8f4ec", ink2: "#a0b5b7", light: "#dcf5e4", exposure: 0.95 }],
    [5600, { bg: "#1c1209", bg2: "#302010", ink: "#fdebd0", ink2: "#d8ad74", light: "#ffc980", exposure: 0.95 }],
    [7000, { bg: "#1a1309", bg2: "#35270d", ink: "#fff1c6", ink2: "#e2bf62", light: "#ffcb4a", exposure: 1.0 }],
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

  // The camera is split-toned, not a flat cast. For each white balance, three
  // authored colours say what a neutral grey becomes in the shadows (grey 32),
  // the midtones (grey 110) and the highlights (grey 235); the per-channel
  // gains between them follow the input's luminance. So at 2700 a dark wall is
  // deep ultramarine, a lit wall steel blue (about 215 degrees, under 55%
  // saturation) and a lamp near-white blue; at 5600 tungsten: orange-amber walls
  // (about 36 degrees, HSL saturation above 40%) under orange lamps; at 7000
  // sodium vapour: brown-black shadows, yellow-amber walls (#8c763e, about 43
  // degrees) and yellow lamps. From the neutral pivot (4900) to 7000 the hue
  // only climbs, from orange-amber toward yellow, and never past 46 degrees at
  // any band, so nothing it lights can read green or khaki.
  // FLOOR is what black lifts to (the film base), per white balance.
  const TONE_AT = [32, 110, 235];
  const TONES = [
    //      shadow (32)      midtone (110)     highlight (235)   floor
    [2700, [[12, 18, 60], [68, 102, 146], [200, 214, 246], [2, 4, 14]]],
    [3200, [[8, 24, 36], [72, 108, 132], [205, 236, 250], [0, 6, 10]]],
    [4000, [[24, 32, 36], [95, 112, 123], [204, 238, 250], [0, 5, 7]]],
    [4900, [[31, 30, 29], [118, 108, 103], [237, 232, 227], [2, 2, 1]]],
    [5600, [[42, 28, 12], [158, 112, 50], [255, 206, 112], [6, 3, 0]]],
    [7000, [[40, 27, 8], [146, 116, 46], [255, 216, 112], [6, 3, 0]]],
  ];
  // Gains (output / input) of each band, normalised per band.
  const BANDS = TONES.map(([k, t]) => [k, [0, 1, 2].map((i) => t[i].map((c) => c / TONE_AT[i])).concat([t[3]])]);
  const BAND_LUM = TONE_AT.map((v) => v / 255);

  const clamp = (k) => Math.min(MAX, Math.max(MIN, Math.round(Number(k) || DEFAULT)));
  const clampEv = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(EV_MAX, Math.max(EV_MIN, Math.round(n * 100) / 100)) : 0;
  };
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
  function lerpStops(stops, k) {
    let i = 1;
    while (i < stops.length - 1 && k > stops[i][0]) i++;
    const [k0, a] = stops[i - 1], [k1, b] = stops[i];
    const t = Math.min(1, Math.max(0, (k - k0) / (k1 - k0)));
    return [a, b, t];
  }
  const lerp3 = (a, b, t) => a.map((v, j) => v + (b[j] - v) * t);
  // The three bands' gains and the floor at a white balance (not rounded to
  // the dial's 50K steps, so the hunt moves smoothly). Cached per kelvin.
  let bandsK = NaN, bandsV = null;
  function bandsAt(k) {
    k = Math.min(MAX, Math.max(MIN, Number(k) || DEFAULT));
    if (k === bandsK) return bandsV;
    const [a, b, t] = lerpStops(BANDS, k);
    bandsK = k;
    bandsV = a.map((g, i) => lerp3(g, b[i], t));
    return bandsV;
  }
  // Gains for a luminance (0-1). split (0-1) is how far the shadows take their
  // own tone: 1 the authored split-tone, 0 the midtone's cast all the way down.
  function gainsAt(k, lum, split = 1) {
    const [s0, m, h] = bandsAt(k);
    const s = split >= 1 ? s0 : lerp3(m, s0, Math.max(0, split));
    if (lum <= BAND_LUM[0]) return s;
    if (lum <= BAND_LUM[1]) return lerp3(s, m, (lum - BAND_LUM[0]) / (BAND_LUM[1] - BAND_LUM[0]));
    if (lum <= BAND_LUM[2]) return lerp3(m, h, (lum - BAND_LUM[1]) / (BAND_LUM[2] - BAND_LUM[1]));
    return h;
  }
  // A saturated swatch of the midtone hue (brightest channel at 255, the
  // others pushed 30% further from it): the dial's track, from deep blue at
  // 2700 to sodium yellow (#ffcb46) at 7000.
  function swatch(k) {
    const m = bandsAt(k)[1], top = Math.max(...m);
    return m.map((g) => byte(255 - (255 - (255 * g) / top) * 1.3));
  }

  // Exposure compensation on the interface palette, in OKLab lightness. Down
  // to -1: the room and the lamps sink toward black and the ink dims a
  // little. Up to +1: the room lifts toward a lit grey of its own hue and the
  // ink lifts with it. The limits were set by the contrast sweep (ink on bg
  // stays above 7:1, ink2 on bg2 above 4.5:1, sign ink on the lamp above
  // 4.5:1) and by clipping: the lamp never reaches white.
  const EXPOSE = {
    //       [L scale down, L shift up, chroma scale down, chroma scale up]
    bg:    [0.5, 0.115, 0.7, 1.05],
    bg2:   [0.56, 0.125, 0.75, 1.05],
    ink:   [0.9, 0.03, 1.0, 1.0],
    ink2:  [0.86, 0.085, 0.95, 1.0],
    light: [0.86, 0.04, 0.9, 1.0],
  };
  function exposeLab(lab, [down, up, cDown, cUp], e) {
    const [L, A, B] = lab;
    if (e >= 0) {
      const c = 1 + (cUp - 1) * e;
      return [Math.min(0.96, L + up * e), A * c, B * c];
    }
    const d = -e, s = 1 + (down - 1) * d, c = 1 + (cDown - 1) * d;
    return [L * s, A * c, B * c];
  }
  // The visitor's compensation as a plain multiplier: 0.5x at -1, 1.45x at +1.
  const evGain = (e) => (e < 0 ? 2 ** e : 2 ** (0.536 * e));

  let ev = 0; // the visitor's exposure compensation
  try { ev = clampEv(localStorage.getItem(EV_KEY) || 0); } catch (e) {}

  function palette(k, e = ev) {
    e = clampEv(e);
    const [a, b, t] = lerpStops(STOPS, clamp(k));
    const out = {};
    for (const key in a) {
      if (key === "exposure") continue;
      const lab = mixLab(oklab(hex(a[key])), oklab(hex(b[key])), t);
      out[key] = rgb(e ? exposeLab(lab, EXPOSE[key], e) : lab);
    }
    out.compensation = evGain(e);
    out.exposure = (a.exposure + (b.exposure - a.exposure) * t) * out.compensation;
    return out;
  }
  // The camera's midtone gains (normalised to green), or a band's with lum (0-1).
  function gains(k, lum = BAND_LUM[1]) {
    return gainsAt(k, lum).slice();
  }
  const luma = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  // Out of range, a colour is scaled down whole rather than clipped per
  // channel: clipping red alone would push the warm end's ambers toward green.
  const fit = (o) => {
    const top = Math.max(o[0], o[1], o[2]);
    return (top > 255 ? o.map((v) => (v * 255) / top) : o).map(byte);
  };
  // Pass a neutral scene colour through the camera: lights and emitters.
  function shoot(c, k = shown) {
    const g = gainsAt(k, luma(c)), fl = bandsAt(k)[3];
    return fit(c.map((v, j) => v * g[j] + fl[j] * (1 - v / 255)));
  }
  // Diffuse surfaces: the same split-toning camera. split (0-1, default 1)
  // gates the shadows' own tone (0: they take the midtone cast); lift
  // (default: the film base of this white balance) is added in the shadows.
  // Underexposed, a surface also loses colour, as film and sensors do: below
  // EV 0 its OKLab chroma falls by up to half at the cold end (a quarter from
  // 5600K, where the authored amber already holds). Without this, a darker
  // wall slides into the ultramarine shadow band and reads as navy paint
  // (2700K at EV -1). Hue and lightness are untouched.
  // (At 7000 only an eighth: a sodium wall that loses its colour reads khaki.)
  const ramp = (k, a, b) => Math.min(1, Math.max(0, (k - a) / (b - a)));
  const desat = (k, e) => (e >= 0 ? 1 : 1 + (0.5 - 0.25 * ramp(k, 4000, 5600) - 0.13 * ramp(k, 5600, 7000)) * e);
  // Overexposed at the warm end, a lit surface also gets a lightness lift: the
  // sodium light screens onto the walls (it can't add, or red clips toward
  // green), and a screen lifts a bright wall less than an add does, so without
  // this +1 lifted the 7000K hall half as much as the 2700K hall. The lift
  // peaks at mid-grey and fades toward black and white; out of gamut the
  // colour gives up chroma, never hue.
  const WARM_LIFT = 0.15;
  const warmLift = (k) => ramp(k, 4900, 5600);
  function inGamut(lab) {
    const [L, A, B] = lab;
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].every((v) => v >= -1e-4 && v <= 1.0001);
  }
  function rgbHue(lab) {
    if (inGamut(lab)) return rgb(lab);
    let lo = 0, hi = 1;
    for (let i = 0; i < 14; i++) { const t = (lo + hi) / 2; if (inGamut([lab[0], lab[1] * t, lab[2] * t])) lo = t; else hi = t; }
    return rgb([lab[0], lab[1] * lo, lab[2] * lo]);
  }
  // Sodium light is nearly one wavelength: under it a surface keeps its
  // lightness but not its own colour, so the warm end first pulls the input
  // toward its grey. (The hall's greenish greys and plants would otherwise turn
  // olive under the yellow gains.)
  const mono = (k) => 0.85 * ramp(k, 4900, 5600);
  function surface(c, k = shown, { split = 1, lift, ev: e = ev, warm = true } = {}) {
    const lum = luma(c);
    const mo = warm ? mono(k) : 0;
    if (mo) c = c.map((v) => v + (lum * 255 - v) * mo);
    const g = gainsAt(k, lum, split), fl = lift || bandsAt(k)[3];
    const out = fit(c.map((v, j) => v * g[j] + fl[j] * (1 - lum)));
    const f = desat(k, e), w = warm && e > 0 ? warmLift(k) : 0;
    if (f >= 1 && !w) return out;
    let [L, A, B] = oklab(out);
    if (w) {
      // Chroma rises with the lightness, so a brighter sodium wall stays as yellow, not beige.
      const L1 = Math.min(0.97, L + WARM_LIFT * e * w * 4 * L * (1 - L));
      if (L > 0) { A *= L1 / L; B *= L1 / L; }
      L = L1;
    }
    return rgbHue([L, A * f, B * f]);
  }

  // Deep shadow: what a figure against the light becomes. The darkest tone of
  // a film image crushes toward neutral, so a colour through the camera is
  // held at OKLCH L <= 0.15 and chroma <= 0.025 (no "blue paper" crowd at
  // 2700K). It keeps the white balance's hue, except that the warm end's
  // shadows turn from olive (about 95 degrees) to a brown-black at 40 degrees,
  // over 4300-5600K. Pass the camera's output (surface or shoot).
  const SHADE_L = 0.146, SHADE_C = 0.023, SHADE_WARM_H = 40; // a hair inside 0.15 / 0.025, for 8-bit rounding
  function shade(c, k = shown) {
    const [L, A, B] = oklab(c);
    let C = Math.hypot(A, B), h = Math.atan2(B, A) * 180 / Math.PI;
    const w = Math.min(1, Math.max(0, (k - 4300) / 1300));
    if (w > 0) {
      const d = ((SHADE_WARM_H - h + 540) % 360) - 180; // shortest way round
      h += d * w;
    }
    C = Math.min(C, SHADE_C);
    const r = (h * Math.PI) / 180;
    return rgb([Math.min(L, SHADE_L), C * Math.cos(r), C * Math.sin(r)]);
  }

  // Painted steel, glass and ink, written as CSS variables so every sign
  // frame, flap and mount sits under the same camera. Neutral values are the
  // round-1 hex codes; each is split-toned, then pulled halfway to the room's
  // hue (with 70% of its own chroma, so paint stays steel, not coloured glass).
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
  function materials(p, k, e = ev) {
    const room = oklab(p.bg2);
    const out = {};
    // Painted surfaces follow the exposure like the room (a little less).
    const ls = e < 0 ? 1 - 0.45 * -e : 1 + 0.38 * e;
    for (const name in MATERIALS) {
      const lab = oklab(surface(MATERIALS[name], k, { warm: false }));
      out[name] = rgb([lab[0] * ls, (lab[1] * 0.7 + room[1]) / 2, (lab[2] * 0.7 + room[2]) / 2]);
    }
    // Photo surround: almost neutral (chroma <= 0.01) so black and white frames
    // never pick up a cast by simultaneous contrast. It ignores the exposure:
    // what sits right around a photograph never changes its brightness.
    const s = mixLab(oklab(SURROUND), oklab(palette(k, 0).bg), 0.2);
    const c = Math.hypot(s[1], s[2]);
    if (c > 0.01) { s[1] *= 0.01 / c; s[2] *= 0.01 / c; }
    out.surround = rgb(s);
    // Ink printed on lit faces: near-black, carrying the room and a little of the lamp.
    const bg2 = oklab(p.bg2), li = oklab(p.light);
    out["sign-ink"] = rgb([0.15, bg2[1] * 0.6 + li[1] * 0.25, bg2[2] * 0.6 + li[2] * 0.25]);
    out["flap-ink"] = rgb(mixLab(oklab(FLAP_PAPER), oklab(p.ink), 0.35));
    // Light table: a backlit opal that leans toward the room's lamp but stays
    // near-neutral (chroma <= 0.02; the art review's cap, inside the 0.03
    // contract), and dims with the scene's exposure. Capped below white.
    const t = mixLab(oklab(OPAL), oklab(p.light), 0.2);
    const tc = Math.hypot(t[1], t[2]);
    if (tc > 0.02) { t[1] *= 0.02 / tc; t[2] *= 0.02 / tc; }
    t[0] = Math.min(0.94, 0.62 + 0.3 * p.exposure);
    out.table = rgb(t);
    return out;
  }

  let current = DEFAULT; // what the visitor chose
  let shown = DEFAULT;   // what is on screen (differs only during the hunt)
  try { current = shown = clamp(localStorage.getItem(KEY) || DEFAULT); } catch (e) {}

  // Control edges (--line-strong: key, button, search and dial borders) are ink
  // at the least alpha that keeps 3:1 against every ground a control sits on
  // (the room, the panel, a key's steel face, a button's face), so the boundary
  // is always visible and never brighter than it needs to be. With
  // prefers-contrast: more, 4.5:1, and ink2 moves halfway to ink.
  const lumW = (c) => 0.2126 * toLin(c[0]) + 0.7152 * toLin(c[1]) + 0.0722 * toLin(c[2]);
  const ratio = (a, b) => { const x = lumW(a), y = lumW(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const over = (fg, a, bg) => fg.map((v, j) => v * a + bg[j] * (1 - a));
  const moreQ = window.matchMedia ? window.matchMedia("(prefers-contrast: more)") : null;
  // Grounds: the room, the panel, a button's face, and the darkest faces a
  // boundary can sit on or enclose: a key's steel (both halves of its
  // gradient), the inset well's void, the photo surround (viewer) and black
  // (the door's black, the projection room). The
  // alpha is rounded up, never to nearest, and solved with a margin over the
  // target, so a rendered edge never lands under it (R4: 2.93:1 against a
  // key's dark face at 4500K / -0.5).
  function edgeAlpha(p, m, target) {
    const grounds = [p.bg, p.bg2, over(p.bg2, 0.6, p.bg), m.steel2, m.steel3, m.void, m.surround, [0, 0, 0]];
    for (let i = 30; i < 80; i++) {
      const a = i / 100;
      if (grounds.every((g) => ratio(over(p.ink, a, g), g) >= target)) return a;
    }
    return 0.8;
  }

  const root = document.documentElement.style;
  function paint(k) {
    shown = Math.min(MAX, Math.max(MIN, k));
    const p = palette(shown);
    const more = !!moreQ?.matches;
    if (more) p.ink2 = rgb(mixLab(oklab(p.ink2), oklab(p.ink), 0.5));
    for (const key in p) if (Array.isArray(p[key])) root.setProperty(`--${key}-rgb`, p[key].join(" "));
    const m = materials(p, shown);
    for (const key in m) root.setProperty(`--${key}-rgb`, m[key].join(" "));
    root.setProperty("--edge-a", edgeAlpha(p, m, more ? 4.6 : 3.15).toFixed(2));
    root.setProperty("--exposure", p.exposure.toFixed(3));
    root.setProperty("--ev", String(ev));
    root.setProperty("--compensation", p.compensation.toFixed(3));
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = `rgb(${p.bg.join(",")})`;
    window.dispatchEvent(new CustomEvent("kelvin", { detail: { kelvin: shown, target: current, ev, exposure: p.exposure, compensation: p.compensation, palette: p } }));
  }

  // The ruler is not linear in kelvin: each preset is a quarter of it, so the
  // glyphs sit evenly (and each is a 44px target) and each quarter is one
  // authored transition. Like a lens's distance scale, the ticks tighten.
  const SEG = PRESETS.length - 1;
  function posOf(k) {
    k = Math.min(MAX, Math.max(MIN, k));
    let i = 0;
    while (i < SEG - 1 && k > PRESETS[i + 1]) i++;
    return (i + (k - PRESETS[i]) / (PRESETS[i + 1] - PRESETS[i])) / SEG;
  }
  function kAt(pos) {
    const t = Math.min(1, Math.max(0, pos)) * SEG;
    const i = Math.min(SEG - 1, Math.floor(t));
    return PRESETS[i] + (PRESETS[i + 1] - PRESETS[i]) * (t - i);
  }

  const fmtEv = (v) => (Math.abs(v) < 0.05 ? "±0.0" : (v > 0 ? "+" : "−") + Math.abs(v).toFixed(1));
  const speakEv = (v) => (Math.abs(v) < 0.05 ? "0" : (v > 0 ? "+" : "-") + Math.abs(v).toFixed(1));
  function syncControls() {
    document.querySelectorAll(".kelvin").forEach((el) => {
      el.style.setProperty("--kx", posOf(current).toFixed(4));
      el.style.setProperty("--ev", String(ev));
      const kIn = el.querySelector("input.kelvin-k, input:not(.kelvin-ev)");
      if (kIn) {
        // The input holds whole 100K steps; a drag may sit between them.
        if (Math.abs(Number(kIn.value) - current) >= 50) kIn.value = current;
        kIn.setAttribute("aria-valuetext", `${current} kelvin`);
      }
      const eIn = el.querySelector("input.kelvin-ev");
      if (eIn) {
        eIn.value = String(Math.round(ev * 10));
        eIn.setAttribute("aria-valuetext", speakEv(ev));
      }
      el.querySelectorAll(".kelvin-preset").forEach((b) => b.classList.toggle("is-at", Number(b.dataset.k) === current));
      const out = el.querySelector("output");
      if (out) {
        const k = out.querySelector(".kelvin-read-k"), e = out.querySelector(".kelvin-read-ev");
        if (k) {
          k.textContent = `${current}K`; e.textContent = fmtEv(ev);
          // Only the two lines: anything else (the markup's own "3200K", if the
          // parser added it after the dial was built) goes.
          [...out.childNodes].forEach((n) => { if (n !== k && n !== e) n.remove(); });
        } else out.textContent = `${current}K`;
      }
    });
  }
  function apply(k, persist) {
    cancelAnimationFrame(hunt);
    current = clamp(k);
    if (persist) { try { localStorage.setItem(KEY, String(current)); } catch (e) {} }
    syncControls();
    paint(current);
  }
  function applyEv(v, persist) {
    const next = clampEv(v);
    if (persist) { try { localStorage.setItem(EV_KEY, String(next)); } catch (e) {} }
    if (next === ev) return;
    ev = next;
    syncControls();
    paint(shown);
  }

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
      paint(hunted(target, 150 * Math.exp(-4 * t) * Math.cos(t * Math.PI * 3)));
      hunt = requestAnimationFrame(step);
    };
    hunt = requestAnimationFrame(step);
  }
  // A preset: the light travels there with the thumb (the same sine ease and
  // duration, 360-700ms by ruler distance), then overshoots and hunts. The
  // thumb eases along the ruler; the room eases along what you see: the path
  // is measured as colour distance (the hall's wall where the hall is on
  // screen, else the page ground, then the panel, ink and lamp), and each
  // frame shows the ruler
  // position whose share of that distance matches the thumb's share of its
  // travel. Without this the room barely moves for the first third and then
  // changes two-thirds of its colour in 130ms (the palette changes fastest
  // between 4000 and 5600K).
  const sineInOut = (u) => (1 - Math.cos(Math.PI * u)) / 2;
  // The room's share of the change over the glide: the thumb's sine, but never
  // faster than 1.3x the mean rate (the sine peaks at 1.57x, which read as a
  // lurch mid-glide). A sine-shaped ramp up to 1.3x, a steady run, a ramp down.
  const PACE_V = 1.3, PACE_R = 1 - 1 / PACE_V;
  const paceShare = (u) => {
    u = Math.min(1, Math.max(0, u));
    const ramp = (x) => PACE_V * (x / 2 - (PACE_R / (2 * Math.PI)) * Math.sin((Math.PI * x) / PACE_R));
    if (u <= PACE_R) return ramp(u);
    if (u >= 1 - PACE_R) return 1 - ramp(1 - u);
    return PACE_V * (PACE_R / 2 + u - PACE_R);
  };
  const PACE_WALL = [100, 110, 107]; // the corridor's mid wall, neutral
  // Distance is OKLab delta E summed over every role on screen: the page's
  // ground, panel, inks, lamp and steel, and, where the hall is on screen, its
  // wall (most of that picture).
  function pacer(p0, p1) {
    const N = 64, cum = [0];
    const hall = !!document.getElementById("corridor");
    let prev = null, total = 0;
    for (let i = 0; i <= N; i++) {
      const k = kAt(p0 + ((p1 - p0) * i) / N), pal = palette(k);
      const v = [pal.bg, pal.bg2, pal.ink, pal.ink2, pal.light, surface(MATERIALS.steel, k, { warm: false })].map(oklab);
      if (hall) { const w = oklab(surface(PACE_WALL, k)); v.push(w, w, w); }
      if (prev) {
        let d = 0;
        v.forEach((c, j) => { d += Math.hypot(c[0] - prev[j][0], c[1] - prev[j][1], c[2] - prev[j][2]); });
        total += d;
        cum.push(total);
      }
      prev = v;
    }
    return (share) => {
      if (!(total > 0)) return p0 + (p1 - p0) * share;
      const want = share * total;
      let i = 1;
      while (i < N && cum[i] < want) i++;
      const f = Math.min(1, Math.max(0, (want - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1)));
      return p0 + ((p1 - p0) * (i - 1 + f)) / N;
    };
  }
  // The hunt overshoots and swings back; at either end of the ruler there is
  // nothing past it, so the swing folds back into the range (a bounce off the
  // stop) instead of holding flat against it.
  const hunted = (target, off) => (target + off > MAX || target + off < MIN ? target - off : target + off);
  function snap(k) {
    const target = clamp(k), from = shown;
    current = target;
    try { localStorage.setItem(KEY, String(current)); } catch (e) {}
    cancelAnimationFrame(hunt);
    const G = Math.round(1.5 * DUR[2] + (DUR[3] - 1.5 * DUR[2]) * Math.abs(posOf(target) - posOf(from)));
    document.querySelectorAll(".kelvin").forEach((el) => {
      el.style.setProperty("--glide", `${G}ms`);
      el.classList.add("is-gliding");
      clearTimeout(el._glide);
      el._glide = setTimeout(() => el.classList.remove("is-gliding"), G + 50);
    });
    syncControls();
    if (still() || from === target) { paint(target); if (!still()) settle(target); return; }
    const dir = Math.sign(target - from);
    const p0 = posOf(from), p1 = posOf(target);
    const at = pacer(p0, p1); // the room's share of the change = the thumb's share of its travel
    const t0 = performance.now();
    const step = (now) => {
      const e = now - t0;
      if (e < G) {
        paint(kAt(at(paceShare(e / G))));
      } else {
        const t = (e - G) / DUR[3];
        if (t >= 1) { paint(target); return; }
        paint(hunted(target, dir * 160 * Math.exp(-4 * t) * Math.sin(t * Math.PI * 3)));
      }
      hunt = requestAnimationFrame(step);
    };
    hunt = requestAnimationFrame(step);
  }

  // A tap on the brightness level or the readout: the exposure glides back to 0.
  let evAnim = 0;
  function snapEv(v) {
    const to = clampEv(v), from = ev;
    cancelAnimationFrame(evAnim);
    try { localStorage.setItem(EV_KEY, String(to)); } catch (e) {}
    if (still() || from === to) { applyEv(to, false); return; }
    const t0 = performance.now(), D = DUR[2] + 120;
    const step = (now) => {
      const u = Math.min(1, (now - t0) / D), ease = 1 - (1 - u) ** 3;
      applyEv(u >= 1 ? to : from + (to - from) * ease, false);
      if (u < 1) evAnim = requestAnimationFrame(step);
    };
    evAnim = requestAnimationFrame(step);
  }

  // A split flap turns once to show new text (machine.css .num-cell.is-flap):
  // the old top half falls about the seam (darkening as it turns away), then
  // the new bottom half lands over the old one. The cell's own text changes at
  // once (so its accessible name is right at once); the leaves are copies,
  // hidden from assistive tech. Reduced motion or forced colours: a plain swap.
  const flipping = new WeakMap();
  function flip(el, text) {
    if (!el) return;
    text = String(text);
    const busy = flipping.get(el);
    if (busy) { busy.forEach((a) => a.cancel()); el.querySelectorAll(":scope > .flip-leaf").forEach((n) => n.remove()); flipping.delete(el); }
    const before = el.innerHTML;
    if (el.textContent === text) return;
    el.textContent = text;
    if (still() || !el.animate || window.matchMedia?.("(forced-colors: active)").matches || !el.isConnected) return;
    const after = el.innerHTML;
    const leaf = (html, half) => {
      const n = document.createElement("span");
      n.className = `flip-leaf is-${half}`;
      n.setAttribute("aria-hidden", "true");
      n.innerHTML = html;
      el.appendChild(n);
      return n;
    };
    const hold = leaf(before, "bottom");  // the old bottom half, until the new one lands
    const fall = leaf(before, "top");     // the old top half, falling
    const land = leaf(after, "bottom");   // the new bottom half, landing
    land.style.transform = "perspective(60px) rotateX(90deg)";
    const T = 90;
    const anims = [
      fall.animate([{ transform: "perspective(60px) rotateX(0deg)", filter: "brightness(1)" }, { transform: "perspective(60px) rotateX(-90deg)", filter: "brightness(0.55)" }], { duration: T, easing: "cubic-bezier(0.5, 0, 1, 1)", fill: "forwards" }),
      land.animate([{ transform: "perspective(60px) rotateX(90deg)", filter: "brightness(0.55)" }, { transform: "perspective(60px) rotateX(0deg)", filter: "brightness(1)" }], { duration: T, delay: T, easing: "cubic-bezier(0, 0, 0.3, 1.4)", fill: "forwards" }),
    ];
    flipping.set(el, anims);
    anims[1].finished.then(() => {
      if (flipping.get(el) !== anims) return;
      flipping.delete(el);
      [hold, fall, land].forEach((n) => n.remove());
    }, () => {});
  }

  // The sodium lamp, for pages that draw their own light (the hall's coffers,
  // pools and bloom): LAMP is a lit panel's face and SODIUM the light it throws,
  // at full sodium (7000K). Both yellow (about 43 degrees), never cream or peach.
  const LAMP = Object.freeze([255, 214, 116]), SODIUM = Object.freeze([255, 208, 92]);
  window.machine = {
    get kelvin() { return shown; },
    get target() { return current; },
    get ev() { return ev; },
    get exposure() { return palette(shown).exposure; },
    get compensation() { return evGain(ev); },
    palette, gains, shoot, surface, shade, swatch,
    set: (k) => apply(k, true),
    snap,
    setEv: (v) => applyEv(v, true),
    snapEv,
    flip,
    MIN, MAX, PRESETS, EV_MIN, EV_MAX, DUR, LAMP, SODIUM,
  };

  paint(current);

  // The dial is a camera's white balance ruler with an exposure level beside
  // it: ticks every 100K (200K past 4000), preset glyphs at the classic
  // settings, a track painted with the palette, and a vertical EV scale.
  const RW = 192, INSET = 8, TW = RW - 2 * INSET; // ruler, track inset, track width
  const ray = (i, r0, r1) => {
    const a = (i * Math.PI) / 4, c = Math.cos(a), s = Math.sin(a);
    return `M${(6 + c * r0).toFixed(2)} ${(4.5 + s * r0).toFixed(2)}L${(6 + c * r1).toFixed(2)} ${(4.5 + s * r1).toFixed(2)}`;
  };
  const GLYPHS = {
    2700: ["Bulb", '<circle cx="6" cy="3.5" r="3"/><path d="M4.5 7.5h3M5 9h2"/>'],
    3200: ["Tube", '<rect x="2" y="3" width="8" height="3" rx="1.5"/><path d="M.5 3.8h1.5M.5 5.2h1.5M10 3.8h1.5M10 5.2h1.5"/>'],
    4000: ["Ceiling panel", '<rect x="1" y="1.5" width="10" height="6"/><path d="M1 4.5h10M4.33 1.5v6M7.67 1.5v6"/>'],
    5600: ["Sun", `<circle cx="6" cy="4.5" r="2"/><path d="${Array.from({ length: 8 }, (_, i) => ray(i, 3.5, 4.8)).join("")}"/>`],
    7000: ["Cloud", '<path d="M2 8.5h8a2.6 2.6 0 0 0-1-5 3.2 3.2 0 0 0-6 1A2 2 0 0 0 2 8.5z"/>'],
  };
  function buildDial(el) {
    if (el.querySelector(".kelvin-ruler")) return;
    const kIn = el.querySelector("input");
    const out = el.querySelector("output");
    if (!kIn) return;
    el.setAttribute("aria-label", "Colour temperature and brightness");

    let ticks = "";
    for (let k = MIN; k <= MAX; k += 100) {
      const major = PRESETS.includes(k);
      if (!major && k > 4000 && k % 200) continue;
      const x = (INSET + posOf(k) * TW).toFixed(1);
      ticks += `<line x1="${x}" x2="${x}" y1="${major ? 13 : 16}" y2="22"/>`;
    }
    const presets = PRESETS.map((k) => {
      const [name, g] = GLYPHS[k];
      return `<button type="button" class="kelvin-preset" data-k="${k}" tabindex="-1" aria-label="${name}, ${k} kelvin" style="--p:${posOf(k).toFixed(4)}"><svg viewBox="0 0 12 10" aria-hidden="true">${g}</svg></button>`;
    }).join("");
    const ruler = document.createElement("div");
    ruler.className = "kelvin-ruler";
    ruler.innerHTML = `<svg class="kelvin-scale" viewBox="0 0 ${RW} 22" aria-hidden="true">${ticks}</svg>${presets}<span class="kelvin-track" aria-hidden="true"></span><span class="kelvin-thumb" aria-hidden="true"></span>`;
    // EV level: a dark-to-light bar (the vertical twin of the white balance
    // track), with ticks at -1, -0.5, 0, +0.5, +1 (top is brighter).
    let lv = "";
    for (const v of [1, 0.5, 0, -0.5, -1]) {
      const y = (1 + (1 - (v + 1) / 2) * 34).toFixed(1);
      lv += v === 0 ? `<path d="M0 ${y}H2.5M6.5 ${y}H9"/>` : `<path d="M0.5 ${y}H2.5M6.5 ${y}H8.5"/>`;
    }
    const level = document.createElement("div");
    level.className = "kelvin-level";
    level.innerHTML = `<span class="kelvin-level-bar" aria-hidden="true"></span><svg viewBox="0 0 9 36" aria-hidden="true">${lv}</svg><span class="kelvin-level-mark" aria-hidden="true"></span>`;

    kIn.classList.add("kelvin-in", "kelvin-k");
    kIn.min = String(MIN); kIn.max = String(MAX); kIn.step = "100";
    kIn.setAttribute("aria-label", "Colour temperature");
    kIn.tabIndex = 0;
    const eIn = document.createElement("input");
    eIn.type = "range";
    eIn.className = "kelvin-in kelvin-ev";
    eIn.min = String(EV_MIN * 10); eIn.max = String(EV_MAX * 10); eIn.step = "1";
    eIn.setAttribute("aria-label", "Brightness");
    eIn.setAttribute("aria-orientation", "vertical");
    eIn.tabIndex = -1;
    ruler.prepend(kIn);
    level.prepend(eIn);
    el.prepend(ruler);
    ruler.after(level);
    if (out) {
      out.setAttribute("aria-hidden", "true"); // the inputs' valuetext already speaks
      out.innerHTML = '<span class="kelvin-read-k"></span><span class="kelvin-read-ev"></span>';
    }
    const stops = [];
    for (let i = 0; i <= 12; i++) stops.push(`rgb(${swatch(kAt(i / 12)).join(" ")})`);
    el.style.setProperty("--track", `linear-gradient(90deg, ${stops.join(", ")})`);
    wireDial(el, ruler, kIn, eIn);
  }

  // One box, two sliders. Pointers (mouse, finger, pen): the whole box is the
  // handle. Sideways movement sets the white balance, up/down sets the
  // exposure; a gesture locks to the axis it starts along (a diagonal moves
  // both) and frees itself if it strays far off that axis. A tap on a glyph
  // snaps to its preset with the hunt; a mouse click on the track jumps there.
  // Keys: Left/Right 100K, Up/Down 0.1 EV, PageUp/PageDown the next preset
  // (or 0.5 EV), Home/End the ends. Focus follows the axis, so a screen reader
  // announces the value that changed.
  const DETENT = 0.035; // of the ruler, around each preset (about 6px)
  const EV_PX = 80;     // pixels of vertical travel per stop (mouse, pen)
  // Touch: brightness is a narrow column, so the rest of the dial (where a
  // thumb starts an upward swipe on home) walks. Only a vertical drag that
  // starts in the column (the level and 31px of gap and readout to its right,
  // so a thumb on the readout's ±0.0 still finds it;
  // the cloud's 44px target ends where the level starts) sets the exposure,
  // once it has moved 12px, at 96px per stop (a 60px swipe is half a stop; a
  // thumb's comfortable reach, about 100px, a whole one). A tap there or on the
  // readout still glides the exposure back to 0.
  const EV_PX_TOUCH = 96, EV_COL = 40, EV_LOCK = 12;
  const buzz = (ms) => { try { navigator.vibrate?.(ms); } catch (e) {} };
  let held = false; // see machine.dialHeld
  window.addEventListener("pointerdown", () => { held = false; }, { capture: true, passive: true });
  Object.defineProperty(window.machine, "dialHeld", { get: () => held });
  function wireDial(el, ruler, kIn, eIn) {
    let drag = null;
    let lastTap = 0;
    const trackRect = () => {
      const r = ruler.getBoundingClientRect();
      return { left: r.left + INSET, width: Math.max(1, r.width - 2 * INSET), top: r.top, bottom: r.bottom };
    };
    const detentAt = (pos) => {
      for (const p of PRESETS) if (Math.abs(pos - posOf(p)) <= DETENT) return p;
      return null;
    };
    const setPos = (pos) => {
      pos = Math.min(1, Math.max(0, pos));
      const d = detentAt(pos);
      const k = d !== null ? d : Math.round(kAt(pos) / 50) * 50;
      if (d !== null && d !== drag.detent) buzz(8);
      drag.detent = d;
      if (k !== current) apply(k, false);
    };
    const setY = (v) => {
      v = Math.min(EV_MAX, Math.max(EV_MIN, v));
      const zero = Math.abs(v) < 0.06;
      if (zero) v = 0;
      if (zero && !drag.zero) buzz(8);
      drag.zero = zero;
      applyEv(v, false);
    };
    // Once, after the first white balance change, the brightness marker bobs
    // up and down: the box has a second axis. Never again once it has shown or
    // the visitor has found the axis.
    const HINT_KEY = "sd-ev-hint";
    const hinted = () => { try { localStorage.setItem(HINT_KEY, "1"); } catch (err) {} };
    const hint = () => {
      try { if (localStorage.getItem(HINT_KEY)) return; } catch (err) { return; }
      hinted();
      if (still()) return;
      el.classList.add("is-hint");
      setTimeout(() => el.classList.remove("is-hint"), 1400);
    };
    const axes = (a) => { el.classList.toggle("is-x", a.includes("x")); el.classList.toggle("is-y", a.includes("y")); };
    const focusAxis = (input) => {
      if (document.activeElement === input) return;
      kIn.tabIndex = input === kIn ? 0 : -1;
      eIn.tabIndex = input === eIn ? 0 : -1;
      input.focus({ preventScroll: true });
    };

    el.addEventListener("pointerdown", (e) => {
      if (e.button > 0 || drag) return;
      // Touch adjustment can hand the dial a finger that landed just outside it
      // (a swipe meant for the page): only take touches inside the visible box.
      if (e.pointerType !== "mouse") {
        const r = el.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
      }
      e.preventDefault(); // no native drag, text selection or focus ring
      cancelAnimationFrame(evAnim);
      held = true;
      el.classList.add("is-pointer");
      // What is under the exact point, not the (touch-adjusted) target: the
      // glyph buttons and the level abut, and a finger on a boundary must get
      // the one it is on.
      let at = document.elementFromPoint(e.clientX, e.clientY);
      if (!at || !el.contains(at)) at = e.target;
      const preset = at.closest?.(".kelvin-preset");
      const lv = el.querySelector(".kelvin-level")?.getBoundingClientRect();
      const inCol = !preset && !!lv && e.clientX >= lv.left && e.clientX < lv.left + EV_COL;
      drag = {
        id: e.pointerId, type: e.pointerType, x0: e.clientX, y0: e.clientY,
        p0: posOf(current), ev0: ev, k0: current, evStart: ev,
        axis: "", lockX: e.clientX, lockY: e.clientY,
        preset: preset ? Number(preset.dataset.k) : null,
        onTrack: !preset && at.closest?.(".kelvin-ruler") !== null,
        toZero: !!at.closest?.(".kelvin-level, output") || (e.pointerType !== "mouse" && inCol),
        evCol: e.pointerType === "mouse" || inCol, // may this gesture set the exposure?
        detent: detentAt(posOf(current)), zero: Math.abs(ev) < 0.06,
      };
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      // A pointer never takes the keyboard: after a click on the dial, the
      // page's keys (walking, view and filter shortcuts) still work. Focus
      // elsewhere is let go, as a click on any other surface does; a keyboard
      // user already on the dial keeps it (without a ring, .is-pointer).
      const act = document.activeElement;
      if (act && act !== document.body && !el.contains(act)) act.blur?.();
    });
    el.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
      if (!drag.axis) {
        const slop = drag.type === "mouse" ? 3 : 8;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < slop) return;
        const deg = (Math.atan2(Math.abs(dy), Math.abs(dx)) * 180) / Math.PI;
        drag.axis = deg < 28 ? "x" : deg > 62 ? "y" : "xy";
        // On a touch screen the dial sits where a thumb starts an upward
        // swipe: a finger that goes up or down from anywhere but the exposure
        // column is the page's (on home it walks the hall; machine.dialHeld
        // turns false). Each touch gesture keeps the one axis it locked to.
        if (drag.type !== "mouse") {
          // In the column a diagonal is the exposure's; elsewhere it is the ruler's.
          if (drag.axis === "xy") drag.axis = drag.evCol ? "y" : "x";
          // The exposure waits for 12px of travel (a sideways or walking thumb
          // never brushes it), then starts from where it locked: no jump.
          if (drag.axis === "y" && drag.evCol && Math.abs(dy) < EV_LOCK) { drag.axis = ""; return; }
          if (drag.axis === "y" && drag.evCol) drag.y0 = e.clientY;
        }
        if (drag.type !== "mouse" && !drag.evCol) {
          if (drag.axis === "y") {
            held = false;
            drag = null;
            el.classList.remove("is-pointer");
            try { el.releasePointerCapture(e.pointerId); } catch (err) {}
            return;
          }
        }
        drag.lockX = e.clientX; drag.lockY = e.clientY;
        el.classList.add("is-dragging");
        axes(drag.axis);
        cancelAnimationFrame(hunt);
      } else if (drag.axis !== "xy" && drag.type === "mouse") {
        // Straying 28px off the locked axis frees it (no jump: rebase that axis).
        if (drag.axis === "x" && Math.abs(e.clientY - drag.lockY) > 28) {
          drag.axis = "xy"; drag.y0 = e.clientY; drag.ev0 = ev; axes("xy");
        } else if (drag.axis === "y" && Math.abs(e.clientX - drag.lockX) > 28) {
          drag.axis = "xy"; drag.x0 = e.clientX; drag.p0 = posOf(current); axes("xy");
        } else if (drag.axis === "x") drag.lockY = drag.lockY * 0.9 + e.clientY * 0.1; // slow drift is forgiven
        else drag.lockX = drag.lockX * 0.9 + e.clientX * 0.1;
      }
      const ex = e.clientX - drag.x0, ey = e.clientY - drag.y0;
      if (drag.axis.includes("x")) setPos(drag.p0 + ex / trackRect().width);
      if (drag.axis.includes("y")) setY(drag.ev0 - ey / (drag.type === "mouse" ? EV_PX : EV_PX_TOUCH));
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag;
      drag = null;
      el.classList.remove("is-dragging", "is-x", "is-y");
      if (!d.axis) {
        if (e.type !== "pointerup") return; // cancelled before it moved: nothing
        lastTap = performance.now();
        if (d.toZero) { if (ev !== 0) { snapEv(0); buzz(6); } return; }
        if (d.preset !== null) { snap(d.preset); buzz(6); hint(); return; }
        if (d.onTrack) {
          const t = trackRect();
          const pos = (d.x0 - t.left) / t.width;
          if (pos >= -0.05 && pos <= 1.05) {
            drag = { detent: null };
            setPos(pos);
            drag = null;
            if (current !== d.k0) { try { localStorage.setItem(KEY, String(current)); } catch (err) {} settle(current); }
          }
        }
        return;
      }
      if (current !== d.k0) {
        try { localStorage.setItem(KEY, String(current)); } catch (err) {}
        buzz(6);
        settle(current);
      }
      if (d.axis.includes("y")) hinted();
      else hint();
      if (ev !== d.evStart) { try { localStorage.setItem(EV_KEY, String(ev)); } catch (err) {} }
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("lostpointercapture", end);
    // Presets activated without a pointer gesture we handled (VoiceOver,
    // Switch Control, a synthesized click).
    ruler.addEventListener("click", (e) => {
      const b = e.target.closest?.(".kelvin-preset");
      if (!b || performance.now() - lastTap < 600) return;
      snap(Number(b.dataset.k));
    });

    el.addEventListener("keydown", (e) => {
      if (!e.target.classList?.contains("kelvin-in") || e.altKey || e.ctrlKey || e.metaKey) return;
      el.classList.remove("is-pointer");
      const onEv = e.target === eIn;
      let done = true;
      switch (e.key) {
        case "ArrowLeft": case "ArrowRight":
          focusAxis(kIn);
          apply(current + (e.key === "ArrowRight" ? 100 : -100), true);
          break;
        case "ArrowUp": case "ArrowDown":
          focusAxis(eIn);
          hinted();
          applyEv(Math.round(ev * 10 + (e.key === "ArrowUp" ? 1 : -1)) / 10, true);
          break;
        case "PageUp": case "PageDown": {
          const up = e.key === "PageUp";
          if (onEv) { applyEv(ev + (up ? 0.5 : -0.5), true); break; }
          const next = up ? PRESETS.find((p) => p > current) : [...PRESETS].reverse().find((p) => p < current);
          if (next !== undefined) snap(next);
          break;
        }
        case "Home": if (onEv) applyEv(EV_MIN, true); else apply(MIN, true); break;
        case "End": if (onEv) applyEv(EV_MAX, true); else apply(MAX, true); break;
        default: done = false;
      }
      if (done) e.preventDefault();
    });
    // Assistive tech (VoiceOver swipes, Android TalkBack) arrives as plain input events.
    kIn.addEventListener("input", () => { if (!drag) apply(Number(kIn.value), true); });
    eIn.addEventListener("input", () => { if (!drag) applyEv(Number(eIn.value) / 10, true); });
    // The ring belongs to the keyboard: forget the pointer once focus leaves.
    el.addEventListener("focusout", (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove("is-pointer"); });
  }

  // A touch press shows for at least 100ms (a quick tap otherwise lights a key
  // for a frame or two, if at all): .is-pressed, styled as :active. Pages add
  // it to their own :active rules.
  const PRESSABLE = ".btn, .icon-btn, .chip, .lit-plate, .key, .route-stop, a.sign, .kelvin-preset, [data-press]";
  window.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || e.button > 0) return;
    const el = e.target.closest?.(PRESSABLE);
    if (!el || el.disabled || el.getAttribute("aria-disabled") === "true") return;
    clearTimeout(el._press);
    el.classList.add("is-pressed");
    const t0 = performance.now();
    const up = () => {
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      el._press = setTimeout(() => el.classList.remove("is-pressed"), Math.max(0, 100 - (performance.now() - t0)));
    };
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
  }, { capture: true, passive: true });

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

  // Build each dial as soon as the parser has closed its last child (the
  // output), so the first paint already shows the ruler, never the bare native
  // slider (which a view transition's first frame would otherwise capture).
  // Not before the output is closed: a parser that yields between <output> and
  // its text would add "3200K" after the readout's two lines (a third line).
  const early = new MutationObserver(() => {
    document.querySelectorAll(".kelvin").forEach((el) => {
      const out = el.querySelector("output");
      if (!el.querySelector(".kelvin-ruler") && out && (out.nextSibling || el.nextSibling)) { buildDial(el); syncControls(); }
    });
  });
  early.observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", () => {
    early.disconnect();
    document.querySelectorAll(".kelvin").forEach(buildDial);
    syncControls();
    paint(shown);
    window.addEventListener("storage", (e) => {
      if (e.key === KEY && e.newValue) apply(e.newValue, false);
      if (e.key === EV_KEY) applyEv(e.newValue || 0, false);
    });
    moreQ?.addEventListener?.("change", () => paint(shown));
  });
})();
