// The home page is one corridor. Scrolling walks you down it: your name hangs
// at the entrance, each project is a lit sign with a black side passage beside
// it, and the photographs hang in the black entryway at the end. A crowd walks
// through, in and out of the openings. Everything is drawn in code.
// Colours are neutral here and pass through the camera's white balance
// (machine.gains/shoot). The corridor is split-toned: diffuse surfaces keep
// most of the cold and stay dark, while the light itself (panels, pools,
// bloom) carries the warmth, so the warm end reads as sodium at night.
//
// window.corridor (used by portal.js):
//   projects            [{ id, stop, side, url, title }]
//   enter(id, {instant}) walk to the sign, swing to its opening, fly into the dark;
//                        resolves when the screen is black
//   leave(id, {instant}) from black, turn from the opening back to the hallway and
//                        settle at the sign; resolves when settled
//   turnBack(id, {instant}) Back while flying in: turn the entering flight round
//                        from where it is (outside the queue) and settle at the sign;
//                        resolves when settled (the pending enter() resolves then
//                        too); null when no entering flight is in the air
//   pause() / resume()   stop / restart all rendering, timers and sign art
//   ready                a promise, resolved once the corridor is laid out
//   stats()              the crowd and its frame budget (for tests)
// Events on window: "corridor:select" {id} when a project sign is activated;
// "corridor:veil" {id, k} when an entering flight starts to go dark (the camera
// crosses into the passage; black follows within ~0.25 s).
(() => {
  const canvas = document.getElementById("corridor");
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const M = window.machine;
  const fin = Number.isFinite;
  // Motion tokens from the machine (same numbers as --dur-*).
  const DUR = Object.assign({ 1: 120, 2: 240, 3: 700, 4: 1600 }, M.DUR || {});
  const GLIDE = DUR[3] + DUR[2];      // one stop
  const ENTER = DUR[3];               // walking into the photographs
  const FLY = 1150, FLY_MAX = 1400;   // into a side passage (from its stop / from further away)
  const LEAVE = 1150;

  // World (metres, y measured from the eye): a concourse 2.4 wide and 3.0 tall,
  // seen from an adult's eye 1.55 above the floor, so the crowd's heads sit near
  // the horizon and the overhead signs (lower edge 2.25 above the floor) clear
  // them by a wide margin. The camera looks down +z.
  const EYE = 1.55;
  const XW = 1.2, YF = -EYE, YC = 3.0 - EYE, ZN = 0.3, ZFAR = 36, NEAR = 0.05;
  const ROW0 = 0.8, ROW_GAP = 1.1, MULL0 = 0.9, MULL_GAP = 1.7;
  // The entryway at the end is taller than the side passages (the hall's focal point).
  const DOOR_Z = 20.5, DOOR_W = 0.7, DOOR_TOP = YF + 2.6;
  // Frosted glass from 0.45 to 2.25; a plain band of wall above it, under the ceiling.
  const SILL = YF + 0.45, HEAD = YF + 2.25;
  // Side passages: a door-height cut in the glass wall beside each project sign,
  // under a header band, well below the sign that hangs in front of it.
  const OPEN_A = 0, OPEN_W = 1.25, YO = YF + 2.1, LINTEL = 0.1, PASS_D = 4, FALL = 0.9;
  // The photographs: a slide hangs inside the black entryway, set back from the
  // wall, about 0.7 of the doorway's width, centred on the vanishing point.
  const ENTRY_D = 3.4, WIN_W = 0.96, WIN_H = (WIN_W * 190) / 124, WIN_Z = 1.0, WIN_Y0 = -0.05 - WIN_H / 2;
  // Overhead signs: the face leans out over the walkway (top toward you), and the
  // lightbox is SIGN_D deep, so its underside shows as you walk up to it.
  const TILT = 0.2, SIGN_D = 0.2;
  // At its stop an overhead sign hangs this far (CSS px) under the route bar, so
  // its hangers show between them.
  const HANG_ROOM = 40;

  let W = 1, H = 1, dpr = 1, f = 1, cx = 0, cy = 0, phone = false;
  // The camera: position (camX, zc), and yaw (0 looks down the corridor; negative turns left).
  let zc = 0, camX = 0, yaw = 0, cyw = 1, syw = 0, zn = ZN;
  let stops = [0, 4, 8, 12], camXs = [0, 0, 0, 0];

  // Camera space: x right, y up, z forward. z is passed relative to the camera (z - zc).
  const camv = (x, y, z) => { const dx = x - camX; return [dx * cyw - z * syw, y, dx * syw + z * cyw]; };
  const scr = (v) => [cx + (f * v[0]) / v[2], cy - (f * v[1]) / v[2]];
  const P = (x, y, z) => { const v = camv(x, y, z); if (v[2] < NEAR) v[2] = NEAR; return scr(v); };
  // Polygons are clipped to the near plane, so geometry beside and behind the
  // camera (when it turns) projects correctly.
  function clip(pts) {
    const vs = pts.map((p) => camv(p[0], p[1], p[2]));
    if (vs.every((v) => v[2] >= NEAR)) return vs;
    const out = [];
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i], b = vs[(i + 1) % vs.length], ia = a[2] >= NEAR, ib = b[2] >= NEAR;
      if (ia) out.push(a);
      if (ia !== ib) { const k = (NEAR - a[2]) / (b[2] - a[2]); out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, NEAR]); }
    }
    return out;
  }

  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
  const BLACK = [0, 0, 0];

  // ---------- colour through the camera ----------
  const NEUTRAL = {
    fog: [226, 233, 229], ceilNear: [44, 51, 51], ceilFar: [176, 188, 183],
    floorNear: [12, 15, 15], floorFar: [104, 113, 111],
    wallNear: [34, 41, 41], wallMid: [100, 110, 107], wallFar: [176, 186, 182],
    pane: [214, 240, 222], mullBody: [36, 42, 46], mullHi: [225, 236, 231],
    rail: [14, 18, 19], railHi: [200, 212, 207], seam: [0, 0, 0],
    opal: [246, 255, 251], endWall: [150, 160, 156], jamb: [235, 242, 238],
    figDark: [10, 16, 18], leaf: [40, 70, 52],
  };
  const DIFFUSE = new Set(["ceilNear", "ceilFar", "floorNear", "floorFar", "wallNear", "wallMid", "wallFar", "endWall", "mullBody", "rail", "railHi", "figDark", "leaf", "pane"]);
  const FLUORESCENT = new Set(["ceilNear", "ceilFar", "wallNear", "wallMid", "wallFar", "endWall", "pane"]);
  const SODIUM = M.SODIUM || [255, 176, 96]; // the sodium light (machine.js owns its colour)
  const LAMP = M.LAMP || [255, 241, 216];     // a lit panel at full sodium
  // amber: how far past tungsten the dial is (0 at 4300K, 1 from 6500K); the walls go sodium with it.
  let C = {}, warmth = 0, sodium = 0, amber = 0, bloomTint = null, comp = 1;
  // Light on the walls adds at the cool end and screens at the warm end: a plain
  // sum clips red first, which turns sodium light chartreuse (EV +1 at 7000K).
  let screenW = 0;
  const SCREEN_GAIN = 2;
  function addLight(draw, a, gain = SCREEN_GAIN) {
    if (screenW < 1) { ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = Math.min(1, a * (1 - screenW)); draw(); }
    if (screenW > 0) { ctx.globalCompositeOperation = "screen"; ctx.globalAlpha = Math.min(1, a * screenW * gain); draw(); }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  }

  // Highlights roll off instead of clipping (brightness +1 at 3200 pushed the far
  // wall past white): the brightest channel after the camera's gains is eased
  // over a soft knee, and the colour scaled with it so its hue holds.
  const KNEE = 212, ROOM = 252 - KNEE;
  function rolloff(rgb, k) {
    // The highlight band's gains: the exact peak after the camera.
    const g = M.gains ? M.gains(k, 1) : [1, 1, 1];
    const peak = Math.max(...rgb.map((v, j) => v * Math.max(1, g[j])));
    if (peak <= KNEE) return rgb;
    const to = KNEE + ROOM * (1 - Math.exp(-(peak - KNEE) / ROOM));
    return rgb.map((v) => (v * to) / peak);
  }
  function diffuse(rgb, k, exp) {
    // Diffuse surfaces go through the machine's split-tone camera (ultramarine
    // shadows and near-white lamps at the cold end, amber walls at the warm end).
    const v = M.surface(rolloff(rgb.map((c) => c * exp), k), k, { split: 1 });
    return v.map((c) => Math.max(0, Math.min(255, Math.round(c))));
  }
  function recolour() {
    const k = M.kelvin, pal = M.palette(k);
    warmth = clamp01((k - M.MIN) / (M.MAX - M.MIN));
    sodium = clamp01((warmth - 0.5) / 0.5);
    amber = clamp01((k - 4300) / 2200);
    screenW = clamp01((amber - 0.3) / 0.25);
    // The palette's own exposure for this K is shaped (it sets the room's key);
    // the visitor's brightness is applied linearly to everything, light included.
    comp = fin(pal.compensation) ? pal.compensation : fin(M.compensation) ? M.compensation : 1;
    const base = fin(pal.exposure) ? pal.exposure / comp : 1;
    const exp = Math.pow(base, 1.8) * comp;
    const light = pal.light || [255, 255, 255];
    for (const [name, rgb0] of Object.entries(NEUTRAL)) {
      // The fluorescent green fades out of the room as the sodium comes up.
      let rgb = rgb0;
      if (FLUORESCENT.has(name)) { const m = (rgb0[0] + rgb0[1] + rgb0[2]) / 3; rgb = mix(rgb0, [m * 1.02, m, m * 0.97], warmth); }
      C[name] = DIFFUSE.has(name) ? diffuse(rgb, k, name === "pane" ? comp : exp) : M.shoot(rgb, k);
    }
    if (M.shade) C.figDark = M.shade(C.figDark, k); // the crowd is shadow: near-neutral, never blue paper or olive
    // Emitters carry the light: the coffers take the room's light colour (they
    // are drawn over the bloom, so the tint never clips to white), and the
    // pools and bloom are pushed toward sodium at the warm end.
    // Brightness dims the emitters too (above +0 they stay put: they are the white point).
    const dimL = (c) => c.map((v) => Math.round(v * Math.min(1, comp)));
    C.opal = dimL(mix(mix([255, 255, 255], light, 0.22), LAMP, sodium * 0.9));
    C.glow = dimL(mix(mix(M.shoot([255, 255, 255], k), light, 0.3), SODIUM, sodium * 0.85));
    // What the corridor's light reaches just inside a passage.
    C.mouthWall = mix(C.wallMid, BLACK, 0.42);
    C.mouthFloor = mix(C.floorFar, BLACK, 0.45);
    C.mouthCeil = mix(C.ceilNear, BLACK, 0.4);
    C.frame = mix(C.mullBody, C.mullHi, 0.18);
    // Sign hardware: the lightbox's underside, its hangers and the light it throws.
    C.under = mix(C.mullBody, BLACK, 0.35);
    C.signLight = mix(C.opal, C.glow, 0.5);
    bloomTint = sodium > 0 ? SODIUM : null;
    glow = makeGlow(C.glow);
    mirror = makeGlow(C.opal);
    plant = makePlant();
    bloomKey = "";
    drawArt();
  }
  const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

  // ---------- blur that also works on iOS ----------
  // Safari ignores the canvas `filter`. Where it doesn't blur, the image is
  // halved a few times (each halving is an exact 2x2 average) and doubled back
  // up with smoothing, which is close to a gaussian of the same radius.
  const canFilter = (() => {
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 9;
      const g = c.getContext("2d");
      if (!("filter" in g)) return false;
      g.filter = "blur(2px)";
      g.fillStyle = "#fff";
      g.fillRect(4, 4, 1, 1);
      return g.getImageData(1, 4, 1, 1).data[3] > 0;
    } catch (err) { return false; }
  })();
  const halves = [];
  // Draws src into dst (a context the size of src), blurred by sigma src pixels.
  function blurInto(dst, src, sigma) {
    if (canFilter) {
      dst.filter = `blur(${sigma}px)`;
      dst.drawImage(src, 0, 0);
      dst.filter = "none";
      return;
    }
    const n = Math.max(0, Math.min(6, Math.round(Math.log2(sigma / 0.42))));
    if (!n) { dst.drawImage(src, 0, 0); return; }
    let prev = src;
    for (let i = 0; i < n; i++) {
      const c = halves[i] || (halves[i] = document.createElement("canvas"));
      const w = Math.max(1, Math.ceil(prev.width / 2)), h = Math.max(1, Math.ceil(prev.height / 2));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      const g = c.getContext("2d");
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-over";
      g.clearRect(0, 0, w, h);
      g.imageSmoothingEnabled = true;
      g.drawImage(prev, 0, 0, prev.width / 2, prev.height / 2);
      prev = c;
    }
    for (let i = n - 1; i > 0; i--) {
      const c = halves[i - 1], g = c.getContext("2d");
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(halves[i], 0, 0, halves[i].width * 2, halves[i].height * 2);
    }
    const sm = dst.imageSmoothingEnabled;
    dst.imageSmoothingEnabled = true;
    dst.drawImage(halves[0], 0, 0, halves[0].width * 2, halves[0].height * 2);
    dst.imageSmoothingEnabled = sm;
  }

  // ---------- sprites ----------
  let glow, mirror, plant;
  function makeGlow(c) {
    const s = document.createElement("canvas");
    s.width = 256; s.height = 128;
    const g = s.getContext("2d");
    const grad = g.createRadialGradient(128, 64, 2, 128, 64, 124);
    grad.addColorStop(0, rgba(c, 1)); grad.addColorStop(0.3, rgba(c, 0.5)); grad.addColorStop(1, rgba(c, 0));
    g.setTransform(1, 0, 0, 0.5, 0, 32);
    g.fillStyle = grad;
    g.fillRect(0, -64, 256, 256);
    return s;
  }
  function makePlant() {
    const sharp = document.createElement("canvas");
    sharp.width = 128; sharp.height = 192;
    const g = sharp.getContext("2d");
    let sd = 5;
    const r = () => ((sd = (sd * 16807) % 2147483647) - 1) / 2147483646;
    g.fillStyle = rgba(C.leaf, 1);
    for (let i = 0; i < 13; i++) {
      const a = -Math.PI / 2 + (r() - 0.5) * 2.2;
      const len = 60 + r() * 80;
      g.save();
      g.translate(64 + (r() - 0.5) * 20, 186);
      g.rotate(a + Math.PI / 2);
      g.beginPath();
      g.ellipse(0, -len / 2, 9 + r() * 10, len / 2, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    // Seen through frosted glass.
    const s = document.createElement("canvas");
    s.width = 128; s.height = 192;
    blurInto(s.getContext("2d"), sharp, 4);
    return s;
  }

  function quad(c, pts) {
    c.beginPath();
    const vs = clip(pts);
    for (let i = 0; i < vs.length; i++) { const [sx, sy] = scr(vs[i]); i ? c.lineTo(sx, sy) : c.moveTo(sx, sy); }
    c.closePath();
    return vs.length >= 3;
  }
  // Screen box of a quad. A sprite stretched over it (a glow) is skipped when
  // any corner is nearer than minZ: close to the eye the box explodes.
  function bbox(pts, minZ = 0) {
    const vs = clip(pts);
    if (vs.length < 3 || (minZ && pts.some((p) => camv(p[0], p[1], p[2])[2] < minZ))) return [0, 0, 0, 0];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const v of vs) { const [sx, sy] = scr(v); x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
    return [x0, y0, x1 - x0, y1 - y0];
  }
  function line(c, a, b) {
    let va = camv(...a), vb = camv(...b);
    if (va[2] < NEAR && vb[2] < NEAR) return;
    if (va[2] < NEAR || vb[2] < NEAR) {
      const k = (NEAR - va[2]) / (vb[2] - va[2]);
      const m = [va[0] + (vb[0] - va[0]) * k, va[1] + (vb[1] - va[1]) * k, NEAR];
      if (va[2] < NEAR) va = m; else vb = m;
    }
    const [x0, y0] = scr(va), [x1, y1] = scr(vb);
    c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
  }

  // ---------- buffers ----------
  // core: the crowd's silhouettes at full size (one shared layer); streak: their
  // long-exposure streaks at quarter size (soft); bloom*: the light at quarter size;
  // add: bloom, halation and the floor's mirror summed small, so the frame takes
  // one full-size additive draw.
  // fore: the people nearer than a sign or the slide that cross it on screen,
  // on a canvas laid over them (see drawCrowd).
  const foreC = document.querySelector("canvas.crowd-fore"), foreCtx = foreC?.getContext("2d") || null, foreBox = [0, 0, 0, 0];
  let coreLayer, cctx, coreFade, streakLayer, sctx, nearH, nhCtx, nearQ, nqCtx, bloomSrc, bctx, bloomA, baCtx, bloomB, bbCtx, bloomH, bhCtx, reflA, raCtx, reflB, rbCtx, addL, adCtx, bloomKey = "";
  const BS = 0.25;
  const mk = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  let buffersFreed = false;
  // Short landscape screens (a phone on its side): little height for overhead signs.
  const shortLand = () => window.innerHeight < 500 && window.innerWidth > window.innerHeight * 1.4;
  // crop: a height-only change (browser bars, a vertical window resize) keeps the
  // lens and the horizon where they are, so the hall is cropped, never stretched.
  function resize(crop) {
    const r = canvas.getBoundingClientRect();
    const cw = r.width || window.innerWidth, ch = r.height || window.innerHeight;
    const keep = crop ? { f: f / dpr, cx: cx / dpr, cy: cy / dpr } : null;
    phone = cw < 700;
    dpr = phone ? 1 : Math.min(window.devicePixelRatio || 1, 1.25);
    W = Math.max(1, Math.round(cw * dpr));
    H = Math.max(1, Math.round(ch * dpr));
    canvas.width = W; canvas.height = H;
    if (foreC) { foreC.width = W; foreC.height = H; foreBox.fill(0); }
    if (keep) {
      f = keep.f * dpr; cx = keep.cx * dpr; cy = Math.min(H * 0.62, Math.max(H * 0.3, keep.cy * dpr));
    } else {
      f = 0.85 * Math.min(W, H);
      cx = W * 0.5;
      // The horizon sits a little below the middle: the hall is tall and the signs
      // hang overhead. Short landscape screens keep it lower still, so the door and
      // its plate fit under the bar.
      cy = H * (shortLand() ? 0.6 : phone ? 0.5 : 0.49);
    }
    allocBuffers();
  }
  function allocBuffers() {
    buffersFreed = false;
    coreLayer = mk(W, H); cctx = coreLayer.getContext("2d"); coreFade = legFade(cctx);
    streakLayer = mk(W * 0.25, H * 0.25); sctx = streakLayer.getContext("2d");
    // The front row, out of focus: cores drawn at a third and a fifth of the size,
    // scaled up soft (3 and 5 px of edge, on every browser).
    nearH = mk(W * NEAR_K1, H * NEAR_K1); nhCtx = nearH.getContext("2d");
    nearQ = mk(W * NEAR_K0, H * NEAR_K0); nqCtx = nearQ.getContext("2d");
    box.c.fill(0); box.s.fill(0); box.h.fill(0); box.q.fill(0);
    bloomSrc = mk(W * BS, H * BS); bctx = bloomSrc.getContext("2d");
    bloomA = mk(W * BS, H * BS); baCtx = bloomA.getContext("2d");
    bloomB = mk(W * BS, H * BS); bbCtx = bloomB.getContext("2d");
    bloomH = mk(W * BS, H * BS); bhCtx = bloomH.getContext("2d");
    reflA = mk(W * BS, H * BS); raCtx = reflA.getContext("2d");
    reflB = mk(W * BS, H * BS); rbCtx = reflB.getContext("2d");
    addL = mk(W * BS, H * BS); adCtx = addL.getContext("2d");
    bloomKey = "";
  }
  // While an app is open the corridor gives its offscreen memory back (iOS).
  function freeBuffers() {
    if (buffersFreed) return;
    buffersFreed = true;
    for (const c of [canvas, foreC, coreLayer, streakLayer, nearH, nearQ, bloomSrc, bloomA, bloomB, bloomH, reflA, reflB, addL, ...halves, ...mips.map((m) => m.c)]) if (c) { c.width = 1; c.height = 1; }
    halves.length = 0;
    mips = []; mipSet = "";
  }

  // ---------- the scene ----------
  let doorTint = [255, 255, 255], slideUp = false, hud = [];
  function rows(fn, end) {
    const first = Math.floor((zc + zn - 0.8 - ROW0) / ROW_GAP);
    for (let k = first; ; k++) {
      const z = ROW0 + k * ROW_GAP - zc;
      if (z > end - 0.4) break;
      if (z + 0.8 < zn) continue;
      fn(z, k);
    }
  }
  const COLS = [-0.78, 0, 0.78];
  function drawLights(c, end) {
    // Opal ceiling panels in a 3-wide coffer grid.
    c.fillStyle = rgba(C.opal);
    const turned = zn < ZN;
    rows((z) => {
      const z0 = turned ? z : Math.max(ZN + 0.02, z), z1 = z + 0.8;
      if (z1 <= z0) return;
      for (const x of COLS) if (quad(c, [[x - 0.3, YC, z0], [x + 0.3, YC, z0], [x + 0.3, YC, z1], [x - 0.3, YC, z1]])) c.fill();
    }, end);
    // The slide in the entryway is the only light in there.
    const wz = DOOR_Z + WIN_Z - zc;
    if (slideUp && wz > NEAR && wz < ZFAR) {
      c.fillStyle = rgba(M.shoot(doorTint.map((v) => Math.min(255, v * 0.7 + 28))));
      if (quad(c, [[-WIN_W / 2, WIN_Y0, wz], [WIN_W / 2, WIN_Y0, wz], [WIN_W / 2, WIN_Y0 + WIN_H, wz], [-WIN_W / 2, WIN_Y0 + WIN_H, wz]])) c.fill();
    }
  }
  // The polished floor mirrors the coffers: soft, stretched, blurred.
  function drawMirror(c, end) {
    const yr = 2 * YF - YC;
    rows((z) => {
      const z0 = Math.max(zn + 0.3, z), z1 = z + 0.8;
      if (z1 <= z0) return;
      c.globalAlpha = clamp01((Math.max(z0, ZN) - 1.2) / 2.5);
      for (const x of COLS) {
        const [bx, by, bw, bh] = bbox([[x - 0.3, yr, z0], [x + 0.3, yr, z0], [x + 0.3, yr, z1], [x - 0.3, yr, z1]], 0.6);
        if (!bw || !fin(by) || by > H * 2) continue;
        // Stretched 2.5x along the line of sight, soft at every edge.
        c.drawImage(mirror, bx - bw * 0.15, by - bh * 1.1, bw * 1.3, bh * 3.2);
      }
    }, end);
    c.globalAlpha = 1;
  }

  // A passage: a dark box behind a hole. The mouth is the rectangle o + u*a
  // (0 <= a <= wm), y from YF to top; d is the direction it runs (both unit
  // vectors in x/z). The corridor's light reaches a little way in and falls off.
  function passage(o, u, d, wm, top, depth, inside, fog, holeClip) {
    const at = (a, y, e) => [o[0] + u[0] * a + d[0] * e, y, o[1] + u[1] * a + d[1] * e - zc];
    ctx.save();
    const voidC = mix(BLACK, C.wallFar, fog);
    if (holeClip && !inside) {
      if (!quad(ctx, [at(0, YF, 0), at(0, top, 0), at(wm, top, 0), at(wm, YF, 0)])) { ctx.restore(); return; }
      ctx.clip();
      // The dark first, over the whole hole: the faces below are antialiased one
      // by one, and the hall's light showed through their shared edges as thin
      // lines (a lit box under the slide, read as a plinth).
      ctx.fillStyle = rgba(voidC);
      ctx.fill();
    }
    const face = (pts, near, a0, y0) => {
      if (!quad(ctx, pts)) return;
      const p0 = P(...at(a0, y0, 0)), p1 = P(...at(a0, y0, FALL));
      const g = ctx.createLinearGradient(p0[0], p0[1], p1[0], p1[1]);
      g.addColorStop(0, rgba(mix(near, C.wallFar, fog)));
      g.addColorStop(0.18, rgba(mix(mix(near, BLACK, 0.6), C.wallFar, fog)));
      g.addColorStop(0.5, rgba(mix(mix(near, BLACK, 0.92), C.wallFar, fog)));
      g.addColorStop(1, rgba(voidC));
      ctx.fillStyle = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 0.5 ? g : rgba(voidC);
      ctx.fill();
    };
    ctx.fillStyle = rgba(voidC);
    if (quad(ctx, [at(0, YF, depth), at(0, top, depth), at(wm, top, depth), at(wm, YF, depth)])) ctx.fill();
    const ym = (YF + top) / 2;
    face([at(0, YF, 0), at(wm, YF, 0), at(wm, YF, depth), at(0, YF, depth)], C.mouthFloor, wm / 2, YF);
    face([at(0, top, 0), at(wm, top, 0), at(wm, top, depth), at(0, top, depth)], C.mouthCeil, wm / 2, top);
    // The side faces, only where they face the camera.
    const ca = (camX - o[0]) * u[0] + (zc - o[1]) * u[1];
    if (ca > 0) face([at(0, YF, 0), at(0, top, 0), at(0, top, depth), at(0, YF, depth)], C.mouthWall, 0, ym);
    if (ca < wm) face([at(wm, YF, 0), at(wm, top, 0), at(wm, top, depth), at(wm, YF, depth)], C.mouthWall, wm, ym);
    ctx.restore();
    return at;
  }
  // The frame around a hole on a wall plane: two posts and a lintel, brushed
  // aluminium like the mullions, with the lintel's lower edge catching the light.
  function holeFrame(at, wm, top) {
    const pw = 0.08;
    ctx.fillStyle = rgba(C.frame);
    if (quad(ctx, [at(-pw, YF, 0), at(-pw, top + LINTEL, 0), at(wm + pw, top + LINTEL, 0), at(wm + pw, YF, 0)])) {
      // Posts and lintel as one frame: outer rectangle minus the hole.
      const h = clip([at(0, YF, 0), at(0, top, 0), at(wm, top, 0), at(wm, YF, 0)]);
      for (let i = h.length - 1; i >= 0; i--) { const [sx, sy] = scr(h[i]); i === h.length - 1 ? ctx.moveTo(sx, sy) : ctx.lineTo(sx, sy); }
      ctx.closePath();
      ctx.fill("evenodd");
    }
    // The inner edge of the frame catches the corridor's light; the outer edge is a dark seam.
    ctx.lineWidth = Math.max(1, dpr);
    ctx.strokeStyle = rgba(C.mullHi, 0.6);
    line(ctx, at(0, top, 0), at(wm, top, 0));
    line(ctx, at(0, YF, 0), at(0, top, 0));
    line(ctx, at(wm, YF, 0), at(wm, top, 0));
    ctx.strokeStyle = rgba(C.rail, 0.9);
    line(ctx, at(-pw, YF, 0), at(-pw, top + LINTEL, 0));
    line(ctx, at(wm + pw, YF, 0), at(wm + pw, top + LINTEL, 0));
    line(ctx, at(-pw, top + LINTEL, 0), at(wm + pw, top + LINTEL, 0));
  }

  // The side passages, one by each project sign, on the sign's side.
  let openings = [];
  const inOpening = (s, zAbs, pad = 0) => openings.some((o) => o.s === s && zAbs > o.za - pad && zAbs < o.zb + pad);
  // Pane segments [z0, z1] (relative) minus the openings on that side.
  function paneSpans(s, z0, z1) {
    let spans = [[z0, z1]];
    for (const o of openings) {
      if (o.s !== s) continue;
      const a = o.za - 0.08 - zc, b = o.zb + 0.08 - zc;
      spans = spans.flatMap(([p, q]) => (b <= p || a >= q ? [[p, q]] : [[p, Math.min(q, a)], [Math.max(p, b), q]].filter(([m, n]) => n - m > 0.02)));
    }
    return spans;
  }
  const fogAt = (z) => 0.3 * clamp01((z - 6) / 16);

  function drawScene(now) {
    if (!fin(zc) || !fin(camX) || !fin(f) || !fin(yaw)) return;
    cyw = Math.cos(yaw); syw = Math.sin(yaw);
    const turned = Math.abs(syw) > 1e-4;
    zn = turned ? -3.2 : ZN;
    const zEnd = Math.min(ZFAR, DOOR_Z - zc);
    const end = Math.max(zEnd, zn + 0.05);
    // At (or past) a mouth, the hole fills the view: draw only the passage.
    // (Nearer than this, the wall and the hole would both clip away.)
    const side = openings.find((o) => o.s * camX > XW - 0.25 && zc > o.za && zc < o.zb);
    const inEntry = zEnd < 0.25 && Math.abs(camX) < DOOR_W;
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.fillStyle = side || inEntry ? "#000" : rgba(C.fog);
    ctx.fillRect(0, 0, W, H);

    if (!side && !inEntry) {
      // Ceiling, floor, walls.
      const yCe = P(0, YC, end)[1], yFe = P(0, YF, end)[1];
      let g = ctx.createLinearGradient(0, 0, 0, fin(yCe) ? yCe : cy);
      g.addColorStop(0, rgba(C.ceilNear)); g.addColorStop(1, rgba(C.ceilFar));
      ctx.fillStyle = g;
      if (quad(ctx, [[-XW, YC, zn], [XW, YC, zn], [XW, YC, end], [-XW, YC, end]])) ctx.fill();
      g = ctx.createLinearGradient(0, H, 0, fin(yFe) ? yFe : cy);
      g.addColorStop(0, rgba(C.floorNear)); g.addColorStop(1, rgba(C.floorFar));
      ctx.fillStyle = g;
      if (quad(ctx, [[-XW, YF, zn], [XW, YF, zn], [XW, YF, end], [-XW, YF, end]])) ctx.fill();
      for (const s of [-1, 1]) {
        const [nx] = P(s * XW, 0, Math.max(ZN, zn)), [fx] = P(s * XW, 0, end);
        g = ctx.createLinearGradient(fin(nx) ? nx : 0, 0, fin(fx) && fx !== nx ? fx : (fin(nx) ? nx : 0) + 1, 0);
        g.addColorStop(0, rgba(C.wallNear)); g.addColorStop(0.55, rgba(C.wallMid)); g.addColorStop(1, rgba(C.wallFar));
        ctx.fillStyle = g;
        if (quad(ctx, [[s * XW, YF, zn], [s * XW, YC, zn], [s * XW, YC, end], [s * XW, YF, end]])) ctx.fill();
      }

      // Frosted panes, with plants behind every third one; none where a passage opens.
      const firstM = Math.floor((zc + zn - MULL0) / MULL_GAP) - 1;
      for (let k = firstM; ; k++) {
        const z = MULL0 + k * MULL_GAP - zc;
        if (z > end) break;
        for (const s of [-1, 1]) {
          const kind = ((k + (s > 0 ? 1 : 0)) % 3 + 3) % 3;
          const z0 = Math.max(zn, z + 0.12), z1 = Math.min(end, z + 1.55);
          if (z1 <= z0 || kind === 2) continue;
          for (const [p0, p1] of paneSpans(s, z0, z1)) {
            const pane = [[s * XW, SILL, p0], [s * XW, HEAD, p0], [s * XW, HEAD, p1], [s * XW, SILL, p1]];
            if (kind === 1 && plant && p1 - p0 > 1) {
              ctx.save();
              if (quad(ctx, pane)) {
                ctx.clip();
                const [bx, by, bw, bh] = bbox(pane);
                ctx.globalAlpha = 0.38;
                if (bw) ctx.drawImage(plant, bx + bw * 0.1, by + bh * 0.05, bw * 0.8, bh * 0.95);
              }
              ctx.restore(); ctx.globalAlpha = 1;
            }
            ctx.fillStyle = rgba(C.pane);
            if (quad(ctx, pane)) addLight(() => ctx.fill(), 0.1 + 0.16 * Math.min(1, Math.max(0, p0) / 10));
          }
        }
      }

      // Skirting, sill and head rails: 3px of dark under 1px of caught light.
      const zr0 = turned ? zn : ZN + 0.5;
      for (const s of [-1, 1]) {
        ctx.fillStyle = rgba(C.rail, 0.85);
        if (quad(ctx, [[s * XW, YF, zn], [s * XW, YF + 0.07, zn], [s * XW, YF + 0.07, end], [s * XW, YF, end]])) ctx.fill();
        for (const y of [SILL, HEAD, YF + 0.07]) {
          if (y !== YF + 0.07) {
            ctx.strokeStyle = rgba(C.rail, 0.8); ctx.lineWidth = 3 * dpr;
            line(ctx, [s * XW, y - 0.012, zr0], [s * XW, y - 0.012, end]);
          }
          ctx.strokeStyle = rgba(C.railHi, 0.35); ctx.lineWidth = Math.max(1, dpr);
          line(ctx, [s * XW, y, zr0], [s * XW, y, end]);
        }
      }

      // Brushed aluminium mullions.
      for (let k = firstM; ; k++) {
        const z = MULL0 + k * MULL_GAP - zc;
        if (z > end) break;
        if (z < zn) continue;
        for (const s of [-1, 1]) {
          if (inOpening(s, z + zc, 0.1)) continue;
          const v = camv(s * XW, YF, z);
          if (v[2] < 0.12) continue;
          const wpx = Math.max(1, (f * 0.035) / v[2]);
          const [x1, y1] = scr(v), [, y2] = scr([v[0], YC, v[2]]);
          ctx.fillStyle = rgba(C.mullBody, 0.92);
          ctx.fillRect(x1 - wpx / 2, y2, wpx, y1 - y2);
          ctx.fillStyle = rgba(C.mullHi, Math.max(0.08, 0.45 - v[2] / 40));
          ctx.fillRect(x1 + (s < 0 ? wpx / 2 - Math.max(1, dpr) : -wpx / 2), y2, Math.max(1, dpr), y1 - y2);
        }
      }

      // Light pooling on the walls under each row of panels.
      rows((z) => {
        if (z < zn + 0.2) return;
        for (const s of [-1, 1]) {
          const [bx, by, bw, bh] = bbox([[s * XW, YC - 0.95, z - 0.3], [s * XW, YC - 0.1, z - 0.3], [s * XW, YC - 0.1, z + 1.1], [s * XW, YC - 0.95, z + 1.1]], 0.6);
          if (!bw) continue;
          addLight(() => ctx.drawImage(glow, bx - bw * 0.3, by - bh * 0.1, bw * 1.6, bh * 1.4), (0.24 + 0.14 * sodium) * comp);
        }
      }, end);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }

    // The side passages: black, with the corridor's light falling off just inside.
    for (const o of openings) {
      const za = o.za - zc, zb = o.zb - zc;
      if (side && side !== o) continue;
      if (!side && (zb < zn || za > end - 0.2)) continue;
      const at = passage([o.s * XW, o.s < 0 ? o.zb : o.za], [0, o.s < 0 ? -1 : 1], [o.s, 0], OPEN_W, YO, PASS_D, side === o, fogAt(za), true);
      if (at && side !== o) {
        holeFrame(at, OPEN_W, YO);
        // The threshold: the hall's floor runs on into the dark, with a lit edge.
        ctx.strokeStyle = rgba(C.railHi, 0.4); ctx.lineWidth = Math.max(1, dpr);
        line(ctx, at(0, YF, 0.02), at(OPEN_W, YF, 0.02));
      }
    }

    // End wall and the black entryway.
    if (!side && (inEntry || zEnd > ZN - 0.25 || turned)) {
      if (!inEntry && zEnd > 0.05) {
        ctx.fillStyle = rgba(C.endWall);
        if (quad(ctx, [[-XW, YF, zEnd], [XW, YF, zEnd], [XW, YC, zEnd], [-XW, YC, zEnd]])) ctx.fill();
        // A coffer edge and two mullions on the end wall.
        ctx.fillStyle = rgba(C.rail, 0.9);
        if (quad(ctx, [[-XW, YC - 0.1, zEnd], [XW, YC - 0.1, zEnd], [XW, YC, zEnd], [-XW, YC, zEnd]])) ctx.fill();
        const v0 = camv(0, 0, zEnd);
        if (v0[2] > NEAR) {
          const wpx = Math.max(1, (f * 0.035) / v0[2]);
          for (const x of [-0.92, 0.92]) {
            const [mx, my1] = P(x, YF, zEnd), [, my2] = P(x, YC - 0.1, zEnd);
            ctx.fillStyle = rgba(C.mullBody, 0.95); ctx.fillRect(mx - wpx / 2, my2, wpx, my1 - my2);
            ctx.fillStyle = rgba(C.mullHi, 0.25); ctx.fillRect(mx - wpx / 2, my2, Math.max(1, dpr), my1 - my2);
          }
        }
      }
      // No haze inside the entryway: it is truly black around the slide.
      const at = passage([-DOOR_W, DOOR_Z], [1, 0], [0, 1], DOOR_W * 2, DOOR_TOP, ENTRY_D, inEntry, 0, true);
      if (at) {
        // The slide's light on the entryway's floor, and its reflection.
        const wz = DOOR_Z + WIN_Z - zc;
        if (slideUp && wz > NEAR) {
          ctx.save();
          if (inEntry || quad(ctx, [at(0, YF, 0), at(0, DOOR_TOP, 0), at(DOOR_W * 2, DOOR_TOP, 0), at(DOOR_W * 2, YF, 0)])) {
            if (!inEntry) ctx.clip();
            const dc = M.shoot(doorTint.map((v) => Math.min(255, v * 0.7 + 28)));
            const [gx, gy] = P(0, YF, wz - 0.3), [ex] = P(DOOR_W, YF, wz - 0.3);
            const rr = Math.max(4, Math.abs(ex - gx) * 1.6);
            const sg = ctx.createRadialGradient(gx, gy, 0, gx, gy, rr);
            sg.addColorStop(0, rgba(dc, 0.32)); sg.addColorStop(1, rgba(dc, 0));
            ctx.globalCompositeOperation = "lighter";
            ctx.setTransform(1, 0, 0, 0.35, 0, gy * 0.65);
            ctx.fillStyle = sg;
            ctx.fillRect(gx - rr, gy - rr, rr * 2, rr * 2);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            const r = slideReflection();
            if (r) {
              const [x0, yt] = P(-WIN_W / 2, 2 * YF - WIN_Y0, wz), [x1] = P(WIN_W / 2, 2 * YF - WIN_Y0, wz), [, yb] = P(0, 2 * YF - WIN_Y0 - WIN_H * 0.5, wz);
              ctx.globalCompositeOperation = "screen";
              ctx.globalAlpha = 0.22;
              ctx.drawImage(r, x0, yt, x1 - x0, yb - yt);
              ctx.globalAlpha = 1;
            }
          }
          ctx.restore();
          ctx.globalCompositeOperation = "source-over";
        }
        if (!inEntry) holeFrame(at, DOOR_W * 2, DOOR_TOP);
      }
    }

    // Polished floor: seams.
    if (!side && !inEntry) {
      ctx.save();
      if (quad(ctx, [[-XW, YF, zn], [XW, YF, zn], [XW, YF, end], [-XW, YF, end]])) {
        ctx.clip();
        ctx.strokeStyle = rgba(C.seam, 0.28); ctx.lineWidth = Math.max(1, dpr);
        for (const x of [-0.9, -0.3, 0.3, 0.9]) line(ctx, [x, YF, zn], [x, YF, end]);
        for (let z = Math.ceil((zc + zn) / 1.2) * 1.2 - zc; z < end; z += 1.2) {
          ctx.strokeStyle = rgba(C.seam, 0.22 * clamp01(1 - z / 24)); line(ctx, [-XW, YF, z], [XW, YF, z]);
        }
      }
      ctx.restore();
      drawSignPools();
    }

    // Light falloff toward the frame edges: on the room, not on the lights.
    const r = Math.hypot(W, H) / 2;
    let g = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r * 1.05);
    g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(4,8,10,0.55)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Bloom, halation and the floor's mirror: recomputed only when the camera
    // moves or the light changes, summed small, then one additive draw.
    if (!side && !inEntry) {
      const key = `${zc.toFixed(3)}|${camX.toFixed(3)}|${yaw.toFixed(4)}|${M.kelvin}|${M.ev}|${W}|${H}|${doorTint}|${slideUp}`;
      if (key !== bloomKey) {
        bloomKey = key;
        bctx.setTransform(1, 0, 0, 1, 0, 0);
        bctx.clearRect(0, 0, bloomSrc.width, bloomSrc.height);
        bctx.setTransform(BS, 0, 0, BS, 0, 0);
        drawLights(bctx, end);
        for (const [c2, px] of [[baCtx, 6], [bbCtx, 22]]) {
          c2.clearRect(0, 0, bloomSrc.width, bloomSrc.height);
          blurInto(c2, bloomSrc, px * BS * dpr);
          if (bloomTint) {
            // Sodium: the wide bloom goes orange before the panels do.
            c2.globalCompositeOperation = "source-atop";
            c2.fillStyle = rgba(bloomTint, sodium * (px > 10 ? 0.55 : 0.3));
            c2.fillRect(0, 0, bloomSrc.width, bloomSrc.height);
            c2.globalCompositeOperation = "source-over";
          }
        }
        // Mirror.
        raCtx.setTransform(1, 0, 0, 1, 0, 0);
        raCtx.clearRect(0, 0, reflA.width, reflA.height);
        raCtx.setTransform(BS, 0, 0, BS, 0, 0);
        drawMirror(raCtx, end);
        rbCtx.clearRect(0, 0, reflB.width, reflB.height);
        blurInto(rbCtx, reflA, 8 * BS * dpr);
        // Sum: the mirror on the floor (under the same falloff as the room), then the light.
        const aw = addL.width, ah = addL.height;
        adCtx.setTransform(1, 0, 0, 1, 0, 0);
        adCtx.globalCompositeOperation = "source-over";
        adCtx.globalAlpha = 1;
        adCtx.clearRect(0, 0, aw, ah);
        adCtx.save();
        adCtx.setTransform(BS, 0, 0, BS, 0, 0);
        if (quad(adCtx, [[-XW, YF, zn], [XW, YF, zn], [XW, YF, end], [-XW, YF, end]])) {
          adCtx.clip();
          adCtx.setTransform(1, 0, 0, 1, 0, 0);
          adCtx.globalAlpha = 0.3;
          adCtx.drawImage(reflB, 0, 0);
        }
        adCtx.restore();
        adCtx.globalAlpha = 1;
        adCtx.globalCompositeOperation = "destination-out";
        const vr = Math.hypot(aw, ah) / 2, vx = cx * BS, vy = cy * BS;
        const vg = adCtx.createRadialGradient(vx, vy, vr * 0.15, vx, vy, vr * 1.05);
        vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.55)");
        adCtx.fillStyle = vg;
        adCtx.fillRect(0, 0, aw, ah);
        adCtx.globalCompositeOperation = "lighter";
        // Brighter than 0 at the warm end, the bloom doesn't grow with the exposure:
        // summed onto sodium panels it clips red and green and pales them toward
        // cream (47 deg); the panels themselves carry the lift and keep their yellow.
        const bc = comp > 1 ? 1 + (comp - 1) * (1 - 0.8 * sodium) : comp;
        adCtx.globalAlpha = Math.min(1, 0.55 * bc); adCtx.drawImage(bloomA, 0, 0);
        adCtx.globalAlpha = Math.min(1, (0.3 + 0.1 * sodium) * bc); adCtx.drawImage(bloomB, 0, 0);
        if (warmth > 0.5) {
          // Film halation: a red fringe around the brightest light.
          bhCtx.globalCompositeOperation = "source-over";
          bhCtx.clearRect(0, 0, bloomH.width, bloomH.height);
          bhCtx.drawImage(bloomB, 0, 0);
          bhCtx.globalCompositeOperation = "source-in";
          bhCtx.fillStyle = "rgb(255,70,30)";
          bhCtx.fillRect(0, 0, bloomH.width, bloomH.height);
          adCtx.globalAlpha = (warmth - 0.5) * 0.32;
          adCtx.drawImage(bloomH, 0, 0);
        }
        adCtx.globalAlpha = 1;
        adCtx.globalCompositeOperation = "source-over";
      }
      ctx.imageSmoothingEnabled = true;
      addLight(() => ctx.drawImage(addL, 0, 0, W, H), 1, 1);

      // The lit things themselves, over their own bloom, so their tint never clips.
      drawLights(ctx, end);
      flicker(now);
      drawSignRigs();
    }

    // The crowd last: nothing in the hall (walls, pane lines, light pools, bloom,
    // the lamps, sign hardware) is ever drawn over a person standing in front of it.
    drawCrowd(now);
  }

  // ---------- sign hardware: drawn in the hall, under the signs themselves ----------
  // A sign's face in the world (TL, TR, BR, BL). Project signs lean out over the
  // walkway by TILT (top toward you), as overhead signs do.
  function signQuad(el) {
    const w = el._w, h = el._hw, c = Math.cos(el._tilt), s = Math.sin(el._tilt);
    const yt = el._y + (h / 2) * c, yb = el._y - (h / 2) * c, zt = el._z - (h / 2) * s, zb = el._z + (h / 2) * s;
    return [[el._x - w / 2, yt, zt], [el._x + w / 2, yt, zt], [el._x + w / 2, yb, zb], [el._x - w / 2, yb, zb]];
  }
  // The light each overhead sign throws on the floor under it: you walk through it
  // as the sign passes over. Drawn in strips across the walk, so it holds up when
  // part of it is already under you.
  const POOL_N = 7;
  function drawSignPools() {
    ctx.globalCompositeOperation = "lighter";
    for (const el of signs) {
      const o = el._o || 0;
      if (!el._proj || o < 0.01) continue;
      const z0 = el._z - zc - 0.25, rz = 0.85, rx = 0.95;
      for (let i = 0; i < POOL_N; i++) {
        const a = -rz + (2 * rz * i) / POOL_N, b = a + (2 * rz) / POOL_N, m = (a + b) / 2;
        const k = Math.pow(Math.max(0, 1 - (m / rz) ** 2), 1.5);
        const zm = Math.max(z0 + b, ZN) ;
        if (z0 + b < NEAR || k <= 0) continue;
        const pa = P(el._x - rx, YF, zm), pb = P(el._x + rx, YF, zm);
        if (![...pa, ...pb].every(fin) || Math.abs(pb[0] - pa[0]) < 1) continue;
        const g = ctx.createLinearGradient(pa[0], pa[1], pb[0], pb[1]);
        g.addColorStop(0, rgba(C.signLight, 0)); g.addColorStop(0.5, rgba(C.signLight, Math.min(1, 0.11 * k * o * comp))); g.addColorStop(1, rgba(C.signLight, 0));
        ctx.fillStyle = g;
        if (quad(ctx, [[el._x - rx, YF, z0 + a], [el._x + rx, YF, z0 + a], [el._x + rx, YF, z0 + b], [el._x - rx, YF, z0 + b]])) ctx.fill();
      }
    }
    ctx.globalCompositeOperation = "source-over";
  }
  // Hangers up to a ceiling channel, and the lightbox's dark underside, which
  // grows as you walk up to it. The name sign hangs on two thin cables.
  function drawSignRigs() {
    const n1 = Math.sin(TILT) * SIGN_D, n2 = Math.cos(TILT) * SIGN_D;
    for (const el of signs) {
      const o = el._o || 0;
      if (o < 0.01 || !el._w) continue;
      const q = signQuad(el).map(([x, y, z]) => [x, y, z - zc]);
      if (q.some((p) => camv(...p)[2] < 0.15)) continue;
      ctx.globalAlpha = o;
      const yt = q[0][1], zt = q[0][2];
      if (yt >= YC) continue;
      if (!el._proj) {
        ctx.strokeStyle = rgba(C.railHi, 0.4); ctx.lineWidth = Math.max(1, 1.2 * dpr);
        for (const u of [-0.34, 0.34]) line(ctx, [el._x + u * el._w, yt, zt], [el._x + u * el._w, YC, zt]);
        continue;
      }
      // The ceiling channel the hangers drop from: just wider than the hangers, and
      // left out where it would line up with the route bar or the dial (it would
      // read as if the panels held the sign up).
      const ch = [[el._x - 0.37 * el._w, YC - 0.05, zt], [el._x + 0.37 * el._w, YC - 0.05, zt], [el._x + 0.37 * el._w, YC, zt], [el._x - 0.37 * el._w, YC, zt]];
      const [bx, by, bw, bh] = bbox(ch);
      const meets = hud.some((r) => bx < r[2] * dpr && bx + bw > r[0] * dpr && by < (r[3] + 14) * dpr && by + bh > (r[3] - 14) * dpr);
      ctx.fillStyle = rgba(C.under);
      if (!meets && quad(ctx, ch)) ctx.fill();
      for (const u of [-0.34, 0.34]) {
        const x = el._x + u * el._w, r = 0.014;
        ctx.fillStyle = rgba(C.mullBody);
        if (quad(ctx, [[x - r, yt, zt], [x + r, yt, zt], [x + r, YC, zt], [x - r, YC, zt]])) ctx.fill();
        ctx.strokeStyle = rgba(C.mullHi, 0.35); ctx.lineWidth = Math.max(1, dpr);
        line(ctx, [x - r * 0.4, yt, zt], [x - r * 0.4, YC - 0.05, zt]);
      }
      // The underside: from the face's lower edge back through the lightbox.
      const bl = q[3], br = q[2];
      ctx.fillStyle = rgba(C.under);
      if (quad(ctx, [bl, br, [br[0], br[1] + n1, br[2] + n2], [bl[0], bl[1] + n1, bl[2] + n2]])) ctx.fill();
      // Its front edge catches the corridor's light; the diffuser glows faintly.
      ctx.strokeStyle = rgba(C.mullHi, 0.45); ctx.lineWidth = Math.max(1, dpr);
      line(ctx, bl, br);
      ctx.fillStyle = rgba(C.signLight, 0.22);
      const inset = 0.08 * el._w;
      if (quad(ctx, [[bl[0] + inset, bl[1] + n1 * 0.3, bl[2] + n2 * 0.3], [br[0] - inset, br[1] + n1 * 0.3, br[2] + n2 * 0.3], [br[0] - inset, br[1] + n1 * 0.55, br[2] + n2 * 0.55], [bl[0] + inset, bl[1] + n1 * 0.55, bl[2] + n2 * 0.55]])) ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  const fl = { k: 0, until: 0, next: 6000 };
  function flicker(now) {
    if (reduce.matches) return;
    if (now > fl.next) {
      fl.k = Math.floor((zc - ROW0) / ROW_GAP) + 2 + Math.floor(rand() * 6);
      fl.x = COLS[Math.floor(rand() * 3)];
      fl.until = now + 240 + rand() * 320;
      fl.next = now + 7000 + rand() * 9000;
    }
    if (now < fl.until && Math.sin(now / 23) > 0) {
      const z = ROW0 + fl.k * ROW_GAP - zc;
      if (z > ZN + 0.1) {
        ctx.fillStyle = rgba(C.ceilNear, 0.92);
        if (quad(ctx, [[fl.x - 0.31, YC, z - 0.01], [fl.x + 0.31, YC, z - 0.01], [fl.x + 0.31, YC, z + 0.81], [fl.x - 0.31, YC, z + 0.81]])) ctx.fill();
      }
    }
  }

  // ---------- the crowd: shadow people, in long exposure ----------
  // A transit concourse: people stream out of the far entryway and the side
  // passages, past you and into them again, and every few seconds a small group
  // turns into each opening while another comes out of it.
  // Everyone is a pure shadow: one ink (the camera's darkest tone), an anatomical
  // silhouette with no clothes, bags or colours, and only their size varies.
  // Each one is drawn at the canvas's own resolution (from an alpha-only walk
  // cycle at the nearest larger size, or as paths when nearer still), and all of
  // them share one layer, so where they overlap they merge into a single mass
  // while each head and shoulder stays readable. Behind each, the shutter drags
  // the same silhouette back along the way they came: a faint streak.
  // The smear: SMEAR copies over the last SMEAR_N stored moments (0.3 s); someone
  // crossing the screen fast gets SMEAR_FAST fainter ones, so they fuse into one blur.
  const SMEAR = 8, SMEAR_FAST = 14, SMEAR_N = 6;
  // Near walkers (the front row, drawn out of focus) keep a longer exposure: 0.45 s.
  const SMEAR_N_NEAR = 9, TRAIL_NEAR_MAX = 24, NEAR_K1 = 1 / 3, NEAR_K0 = 1 / 5;
  const NF = 12, TRAIL = 10, TRAIL_DT = 0.05, CELL_W = 44, CELL_H = 106, TAU = Math.PI * 2;
  // Bodies are opaque: nothing behind a person (a wall line, the photograph) shows
  // through them. Softness and the long exposure live around them, in the streaks.
  const CORE_A = 1;
  let mips = [];
  // The silhouette, in a 44 x 106 unit cell, feet on y = 104, facing the camera
  // (view 0, front or back) or walking right (view 1, side). a: the gait's phase.
  // Every part is filled on its own, so overlapping parts never cut holes.
  function limb(g, pts, wd) {
    // A tapered polygon around a polyline (half-widths wd at each point).
    const L = [], R = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[Math.max(0, i - 1)], q = pts[Math.min(pts.length - 1, i + 1)];
      let nx = -(q[1] - p[1]), ny = q[0] - p[0];
      const n = Math.hypot(nx, ny) || 1; nx /= n; ny /= n;
      L.push([pts[i][0] + nx * wd[i], pts[i][1] + ny * wd[i]]);
      R.push([pts[i][0] - nx * wd[i], pts[i][1] - ny * wd[i]]);
    }
    g.beginPath();
    L.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    for (let i = R.length - 1; i >= 0; i--) g.lineTo(R[i][0], R[i][1]);
    g.closePath(); g.fill();
  }
  function blob(g, x, y, rx, ry) { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.fill(); }
  // The gait: the legs swing about the hip, the knee folds on the swing, and the
  // body dips when the legs are apart (the lower foot always meets the floor).
  function gait(a) {
    const L1 = 25, L2 = 23.5, legs = [];
    let drop = 0;
    for (const i of [0, 1]) {
      const ai = a + i * Math.PI, th = 0.36 * Math.sin(ai), kn = 0.65 * Math.max(0, Math.cos(ai));
      const kx = Math.sin(th) * L1, ky = Math.cos(th) * L1, sa = th - kn;
      const fx = kx + Math.sin(sa) * L2, fy = ky + Math.cos(sa) * L2;
      legs.push({ ai, th, kx, ky, fx, fy });
      drop = Math.max(drop, fy);
    }
    return { legs, hip: 104 - drop };
  }
  function figure(g, view, a) {
    const { legs, hip } = gait(a), b = hip - 55.5;
    const c = 22;
    if (view === 0) {
      // A head, not a ball: a crown, a narrower jaw, ears' width at the middle.
      g.beginPath();
      g.moveTo(c, 1.4 + b);
      g.bezierCurveTo(c + 5.2, 1.4 + b, c + 5.5, 7.6 + b, c + 4.3, 11 + b);
      g.bezierCurveTo(c + 3.3, 13.6 + b, c + 1.6, 14.6 + b, c, 14.6 + b);
      g.bezierCurveTo(c - 1.6, 14.6 + b, c - 3.3, 13.6 + b, c - 4.3, 11 + b);
      g.bezierCurveTo(c - 5.5, 7.6 + b, c - 5.2, 1.4 + b, c, 1.4 + b);
      g.closePath(); g.fill();
      // A real neck: wide, short, flaring into the trapezius.
      g.beginPath(); g.moveTo(c - 3, 11.5 + b); g.lineTo(c + 3, 11.5 + b); g.lineTo(c + 3.6, 17.5 + b); g.lineTo(c - 3.6, 17.5 + b); g.closePath(); g.fill();
      // Sloped shoulders (the trapezius runs from the neck to the shoulder point), a chest, a waist, the hips.
      g.beginPath();
      g.moveTo(c - 3.2, 14.6 + b);
      g.bezierCurveTo(c - 5.6, 16.2 + b, c - 9.2, 17 + b, c - 10.3, 21 + b);
      g.bezierCurveTo(c - 9.4, 32 + b, c - 7.4, 40 + b, c - 6.8, 46 + b);
      g.bezierCurveTo(c - 7.6, 50 + b, c - 7.8, 53 + b, c - 7.3, 58 + b);
      g.lineTo(c + 7.3, 58 + b);
      g.bezierCurveTo(c + 7.8, 53 + b, c + 7.6, 50 + b, c + 6.8, 46 + b);
      g.bezierCurveTo(c + 7.4, 40 + b, c + 9.4, 32 + b, c + 10.3, 21 + b);
      g.bezierCurveTo(c + 9.2, 17 + b, c + 5.6, 16.2 + b, c + 3.2, 14.6 + b);
      g.closePath(); g.fill();
      // Arms with a sliver of light between arm and body; the one swinging toward
      // you reads a little shorter.
      for (const side of [-1, 1]) {
        const sw = side * Math.sin(a), end = 60 + b - 2.4 * Math.max(0, sw);
        g.beginPath();
        g.moveTo(c + side * 10, 21.5 + b);
        g.bezierCurveTo(c + side * 12.2, 30 + b, c + side * 12.4, 42 + b, c + side * (11.9 - 0.5 * sw), end);
        g.lineTo(c + side * (9.6 - 0.5 * sw), end + 0.4);
        g.bezierCurveTo(c + side * 9.4, 44 + b, c + side * 9.2, 32 + b, c + side * 8.4, 25 + b);
        g.closePath(); g.fill();
      }
      // Legs taper from a crotch gap; the swinging one lifts and shortens. The
      // ankle keeps some width (never a stilt), and stands on a foot.
      for (const side of [-1, 1]) {
        const lg = legs[side < 0 ? 0 : 1], ft = hip + lg.fy, kn = hip + lg.ky;
        g.beginPath();
        g.moveTo(c + side * 0.5, 55 + b); g.lineTo(c + side * 7.3, 55 + b);
        g.lineTo(c + side * 5.9, kn); g.lineTo(c + side * 5.0, ft - 2.2); g.lineTo(c + side * 5.0, ft);
        g.lineTo(c + side * 1.0, ft); g.lineTo(c + side * 1.0, ft - 2.6); g.lineTo(c + side * 1.7, kn);
        g.closePath(); g.fill();
        blob(g, c + side * 3.0, ft - 0.9, 2.6, 1.2);
      }
    } else {
      const lean = 1.2;
      for (const lg of legs) {
        limb(g, [[c, hip], [c + lg.kx, hip + lg.ky], [c + lg.fx, hip + lg.fy - 0.8]], [3.4, 2.4, 1.5]);
        // The foot.
        g.beginPath(); g.moveTo(c + lg.fx - 1.8, hip + lg.fy - 2.6); g.lineTo(c + lg.fx + 4.6, hip + lg.fy - 0.6); g.lineTo(c + lg.fx + 4.4, hip + lg.fy); g.lineTo(c + lg.fx - 1.8, hip + lg.fy); g.closePath(); g.fill();
      }
      // In profile: the back of the skull, a brow, a nose, a chin, the jaw back to the neck.
      const hx = c + 1 + lean;
      g.beginPath();
      g.moveTo(hx - 0.6, 1.4 + b);
      g.bezierCurveTo(hx + 4.4, 1.4 + b, hx + 5.4, 4.6 + b, hx + 5.4, 7.2 + b);
      g.lineTo(hx + 6.4, 8.8 + b); g.lineTo(hx + 5.3, 9.6 + b);
      g.bezierCurveTo(hx + 5.4, 12.4 + b, hx + 4.4, 14 + b, hx + 2.2, 14.2 + b);
      g.lineTo(hx - 1.2, 13.4 + b);
      g.bezierCurveTo(hx - 4.8, 12.6 + b, hx - 5.8, 9.6 + b, hx - 5.6, 6.8 + b);
      g.bezierCurveTo(hx - 5.4, 3.2 + b, hx - 3.4, 1.4 + b, hx - 0.6, 1.4 + b);
      g.closePath(); g.fill();
      g.beginPath(); g.moveTo(c - 2.6 + lean, 11 + b); g.lineTo(c + 2.6 + lean, 12 + b); g.lineTo(c + 3.4 + lean, 19 + b); g.lineTo(c - 3.4 + lean, 19 + b); g.closePath(); g.fill();
      g.beginPath();
      // A back that bows out between the shoulder blades, and a waist.
      g.moveTo(c - 3.6 + lean, 16.6 + b);
      g.bezierCurveTo(c - 6.8, 27 + b, c - 4.4, 42 + b, c - 4.2, 57.5 + b);
      g.lineTo(c + 4.4, 58 + b);
      g.bezierCurveTo(c + 4.8, 46 + b, c + 6.6, 28 + b, c + 2.6 + lean, 16.6 + b);
      g.closePath(); g.fill();
      // Arms swing against the legs; the elbow bends more on the forward swing.
      for (const lg of legs) {
        const ph = -0.42 * Math.sin(lg.ai), fw = clamp01(ph / 0.42);
        const sx = c + 0.6 + lean, sy = 20.5 + b;
        const ex = sx + Math.sin(ph) * 15, ey = sy + Math.cos(ph) * 15;
        const fa = ph + 0.12 + 0.45 * fw, wx = ex + Math.sin(fa) * 14, wy = ey + Math.cos(fa) * 14;
        limb(g, [[sx, sy], [ex, ey], [wx, wy]], [2.2, 1.7, 1.3]);
        blob(g, wx + Math.sin(fa) * 1.2, wy + Math.cos(fa) * 1.2, 1.5, 1.9);
      }
    }
  }
  // The feet dissolve into the floor (they move most): the lowest sixth of every
  // core falls to 55%; the body above stays opaque. A gradient in the cell's own
  // units, in the ink: the camera's darkest tone (ultramarine-black when cold,
  // brown-black when warm).
  let inkKey = "";
  const legFade = (g) => {
    const c = C.figDark || [10, 16, 18], lg = g.createLinearGradient(0, 87, 0, 104);
    lg.addColorStop(0, rgba(c, 1)); lg.addColorStop(1, rgba(c, 0.55));
    return lg;
  };
  // Walk cycles (12 phases x 2 views) at a few heights, drawn in the ink; each
  // person is drawn from the nearest larger one, so it is only ever scaled down.
  let mipSet = "", inkAt = 0;
  function paintMip(m) {
    const g = m.c.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, m.c.width, m.c.height);
    g.fillStyle = legFade(g);
    for (let v = 0; v < 2; v++) for (let i = 0; i < NF; i++) {
      g.setTransform(m.k, 0, 0, m.k, i * m.cw, v * m.ch);
      g.save();
      g.beginPath(); g.rect(0, 0, CELL_W, CELL_H); g.clip();
      figure(g, v, (i / NF) * TAU);
      g.restore();
    }
  }
  // A new white balance re-inks them (at most four times a second while the dial moves).
  function inkCrowd(now, force) {
    const key = String(C.figDark);
    if (key === inkKey || (!force && now - inkAt < 250)) return;
    inkKey = key; inkAt = now;
    for (const m of mips) paintMip(m);
    if (cctx) coreFade = legFade(cctx);
  }
  function buildCrowdSprites() {
    const hs = phone ? [48, 96, 192] : [48, 96, 192, 384];
    const key = hs.join();
    if (mips.length && mipSet === key) return;
    mipSet = key;
    mips = hs.map((h) => {
      const k = h / 104, cw = Math.ceil(CELL_W * k), ch = Math.ceil(CELL_H * k);
      return { h, k, cw, ch, c: mk(cw * NF, ch * 2) };
    });
    inkKey = "";
    inkCrowd(performance.now(), true);
    if (!contact) {
      contact = mk(64, 64);
      const g = contact.getContext("2d"), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      rg.addColorStop(0, "rgba(0,0,0,1)"); rg.addColorStop(0.55, "rgba(0,0,0,0.5)"); rg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    }
  }
  let contact = null;

  const crowd = [], later = [];
  // Low-end: little memory, or two cores. iOS WebKit always reports at most 2 cores
  // (anti-fingerprinting), so on iPhones and iPads the frame budget decides instead.
  const appleTouch = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const lowEnd = (navigator.deviceMemory || 8) <= 2 || ((navigator.hardwareConcurrency || 8) <= 2 && !appleTouch);
  // crowdMax moves between crowdFloor and crowdCap with the frame budget (below).
  let crowdMax = 18, crowdCap = 18, crowdFloor = 8, nextSpawn = 0, idle = false;
  // Framing the crowd in screen terms. A person's height on screen per metre of
  // distance is f/H: on a phone held upright about 0.39, on a desktop or a phone
  // on its side about 0.85 (the hall is seen through a longer lens). sizeK turns
  // the phone's distances (the reference) into this screen's: the front row is
  // nearer than FRONT1 = 1.15 phone metres (2.5 m on a desktop), and nobody comes
  // nearer than FRONT0 = 0.74 (1.6 m) unless they are well off the line of sight.
  let sizeK = 1, FRONT1 = 1.15, FRONT0 = 0.74;
  // At the entryway nobody stands in front of the slide: everyone nearer than the
  // door keeps |x - camX| >= DOOR_CLEAR (the slide's half width + a body + room).
  const DOOR_CLEAR = WIN_W / 2 + 0.3;
  // Standing at (or walking up to) the entryway.
  const doorZone = () => DOOR_Z - zc < Math.max(5, DOOR_Z - stops[3] + 0.6) || (glide && glide.target === 3);
  // The stop you stand at (or are walking to), if it is a project's: its opening stays clear.
  const stopOpening = () => {
    const i = glide ? Math.round(glide.target) : Math.abs(t - Math.round(t)) < 0.3 ? Math.round(t) : -1;
    return i === 1 || i === 2 ? openings.find((o) => o.stop === i) || null : null;
  };
  // Places people come from and go to (world x/z): [inside, mouth], or null for
  // "near" (behind you: people overtaking you, or walking past you). At the
  // entryway, people come out of it only along its jambs (never past the slide).
  // Round the jamb: inside the entryway, out of sight behind its edge (the hole
  // cuts them), and the mouth, right at the jamb (clear of the slide's line of sight).
  const JAMB_IN = DOOR_W + 0.42, JAMB_MOUTH = DOOR_W + 0.02;
  // One at a time round each jamb: a side takes its next walker only when its gate
  // opens (no pairs or threes flanking the door when you walk up to it).
  const jambGate = { "-1": 0, "1": 0 };
  const jambOpen = (now) => jambGate[-1] <= now || jambGate[1] <= now;
  function endPts(e, r) {
    if (e.kind === "far") {
      if (doorZone()) {
        const now = performance.now();
        let s = r < 0.5 ? -1 : 1;
        if (jambGate[s] > now && jambGate[-s] <= now) s = -s;
        jambGate[s] = Math.max(jambGate[s], now) + 1400;
        return [[s * JAMB_IN, DOOR_Z + 0.45], [s * JAMB_MOUTH, DOOR_Z - 0.3]];
      }
      const x = (r - 0.5) * 0.9; return [[x, DOOR_Z + 0.9], [x * 0.9, DOOR_Z - 0.35]];
    }
    if (e.kind === "open") { const z = e.o.zm + (r - 0.5) * 0.6; return [[e.o.s * (XW + 0.9), z], [e.o.s * (XW - 0.45), z]]; }
    return null;
  }
  const NEAR_END = { kind: "near" };
  // src: places to come from (true) or to go to (false). Standing at the entryway
  // nobody walks into it (they would queue in front of the slide), and nobody
  // comes from behind you into the opening you stand at (they would cross it).
  function places(anywhere, src = true) {
    const L = [];
    const door = doorZone();
    if (DOOR_Z - zc > 1.2 && (src || !door)) L.push({ kind: "far", w: door ? 3 : 2.4 });
    for (const o of openings) {
      const d = o.zm - zc;
      // The midground's openings carry most of the traffic.
      if (d > (anywhere ? 2 : 2.6) && d < 22) L.push({ kind: "open", o, w: o === stopOpening() ? 0.6 : d < 13 ? 2.6 : 1.4 });
    }
    return L;
  }
  const pickW = (list) => { let s = list.reduce((a, e) => a + e.w, 0) * rand(); for (const e of list) if ((s -= e.w) <= 0) return e; return list[list.length - 1]; };
  function pathBetween(a, b) {
    const A = endPts(a, rand()), B = endPts(b, rand());
    const z0 = A ? A[1][1] : zc - 0.6, z1 = B ? B[1][1] : zc - 1.5;
    const dir = Math.sign(z1 - z0) || 1;
    // Walk on the right, mostly.
    // Standing at the entryway, people keep to the sides: the slide stays clear.
    const atDoor = doorZone();
    let lane = (rand() < 0.8 ? dir : -dir) * (atDoor ? DOOR_CLEAR + 0.02 + rand() * (0.95 - DOOR_CLEAR - 0.02) : 0.15 + rand() * 0.65);
    // Out of the entryway, along the side of the jamb they came round (never across the slide).
    if (atDoor && A && A[1][1] > DOOR_Z - 0.5) lane = Math.sign(A[1][0]) * Math.abs(lane);
    if (atDoor && B && B[1][1] > DOOR_Z - 0.5) lane = Math.sign(B[1][0]) * Math.abs(lane);
    if (atDoor) lane += camXs[3];
    // At a project's stop the hall's traffic keeps to the other half: the black
    // passage, and the hall between it and the far end, stay in view (only
    // those going in or coming out cross to it, at its mouth).
    const so = stopOpening();
    // (|x| >= 0.35: nearer than the opening, nobody's shoulder reaches across its line of sight.)
    if (so && lane * so.s > -0.35) lane = -so.s * (0.35 + rand() * 0.55);
    lane = Math.max(-0.95, Math.min(0.95, lane));
    // Whoever passes you (overtaking, or on the way out) keeps to an outer lane
    // in the front row, so they leave through the frame's edge instead of
    // through you, and never hang in front of a sign: |x - camX| >= 0.6 FRONT0
    // (the line of sight 0.6 off at the front row's inner edge) until the front
    // row's outer edge, then their own lane.
    let laneN = null;
    if (!A || !B) {
      const off = Math.max(0.5, Math.min(1.0, 0.6 * FRONT0));
      let sd = so ? -so.s : Math.sign(lane - camX) || (camX > 0 ? -1 : 1);
      if (Math.abs(camX + sd * off) > 1.0) sd = -sd;
      laneN = Math.max(-1.0, Math.min(1.0, camX + sd * off));
    }
    const wp = [];
    // lane: the waypoints out in the hall (not a mouth or the dark beyond it); a
    // walker can step aside along them (see partCrowd).
    wp.lane = [];
    if (A) { wp.push(A[0], A[1], [lane, A[1][1] + dir * 0.8]); wp.lane.push(2); }
    else {
      const zn = Math.min(zc + FRONT1, (B ? B[1][1] - 0.8 : z1) - 0.3);
      wp.push([laneN, z0]); wp.lane.push(0);
      if (zn > z0 + 0.2) { wp.lane.push(wp.length); wp.push([laneN, zn]); }
    }
    if (B) { wp.lane.push(wp.length); wp.push([lane, B[1][1] - dir * 0.8], B[1], B[0]); }
    else {
      const zn = Math.min(zc + FRONT1, (A ? A[1][1] + dir * 0.8 : z0) - 0.3);
      if (zn > z1 + 0.2) { wp.lane.push(wp.length); wp.push([lane, Math.min(zn + 1.5, (A ? A[1][1] + dir * 0.8 : z0) - 0.01)]); wp.lane.push(wp.length); wp.push([laneN, zn]); }
      wp.lane.push(wp.length); wp.push([laneN, z1]);
    }
    wp.near = !A || !B;
    return wp;
  }
  // The front row: at most one person at a time nearer than FRONT1 (in the
  // frame, at rest). Each path that passes the camera books the seconds it will
  // spend there; a path that would overlap another's booking goes elsewhere.
  const front = [];
  function frontSpan(p) {
    const inF = (zz) => zz - zc < FRONT1 && zz - zc > -0.3;
    let x = p.x, z = p.z, tt = 0, a = inF(z) ? 0 : null, b = a;
    for (let i = p.wi; i < p.wp.length; i++) {
      const [tx, tz] = p.wp[i], d = Math.hypot(tx - x, tz - z), n = Math.max(1, Math.ceil(d / 0.25));
      for (let k = 1; k <= n; k++) if (inF(z + ((tz - z) * k) / n)) { const tk = tt + (d * k) / n / p.v; if (a === null) a = tk; b = tk; }
      tt += d / p.v; x = tx; z = tz;
    }
    return a === null ? null : [a, b];
  }
  function bookFront(p, delay = 0) {
    const sp = frontSpan(p);
    if (!sp) return true;
    // A breath between them, longer where the front row is large on screen.
    const gap = 400 + 800 * clamp01((sizeK - 1) / 1.17);
    const now = performance.now(), a = now + delay + sp[0] * 1000 - gap, b = now + delay + sp[1] * 1000 + gap;
    for (let i = front.length - 1; i >= 0; i--) if (front[i][1] < now) front.splice(i, 1);
    if (front.some((r) => r[0] < b && r[1] > a)) return false;
    front.push([a, b]);
    return true;
  }
  function person(wp, age = 0) {
    return {
      x: wp[0][0], z: wp[0][1], wp, wi: 1, v: 0.95 + rand() * 0.55, h: 1.58 + rand() * 0.3, wf: 0.92 + rand() * 0.16,
      ph: rand() * NF, hx: 0, hz: 1, hist: [], acc: 0, dead: false, age, vis: 0, svis: 0, nf: 1,
    };
  }
  // Followers share the leader's way with a little room to the side.
  const follow = (wp, dx) => { const f2 = wp.map(([x, z], i) => [i === 0 || i === wp.length - 1 ? x : Math.max(-0.95, Math.min(0.95, x + dx)), z + (rand() - 0.5) * 0.12]); f2.lane = wp.lane; return f2; };
  // A held exposure: the streak of the last moments, as if they had been walking.
  function seedTrail(p) {
    p.hist.length = 0;
    for (let k = 1; k <= TRAIL; k++) p.hist.push(p.x - p.hx * p.v * TRAIL_DT * k, p.z - p.hz * p.v * TRAIL_DT * k, p.ph);
  }
  function spawnOne(anywhere) {
    const L = places(anywhere, true), Ld = places(anywhere, false), so = stopOpening();
    // Nobody from behind you into the opening you stand at, or out of it past you.
    const nearOK = (e) => !(so && e.kind === "open" && e.o === so);
    let a = pickW(L.concat([{ ...NEAR_END, w: anywhere ? 1 : 2 }]));
    if (a.kind === "far" && doorZone() && !jambOpen(performance.now())) return;
    let b = pickW(Ld.filter((e) => (e.o !== a.o || e.kind !== a.kind) && (a.kind !== "near" || nearOK(e))).concat(a.kind === "near" || !nearOK(a) ? [] : [{ ...NEAR_END, w: 2.4 }]));
    if (!b || (a.kind === "far" && b.kind === "far")) return;
    let wp = pathBetween(a, b);
    const adv = anywhere ? rand() * 9 : 0;
    let lead = person(wp, anywhere ? 9 : 0);
    if (adv) advance(lead, adv);
    // The front row is taken: this one goes somewhere else (or not at all).
    if (wp.near && !lead.dead && !bookFront(lead)) {
      if (a.kind === "near") return;
      b = pickW(Ld.filter((e) => e.o !== a.o || e.kind !== a.kind));
      if (!b || (a.kind === "far" && b.kind === "far")) return;
      wp = pathBetween(a, b); lead = person(wp, anywhere ? 9 : 0);
      if (adv) advance(lead, adv);
    }
    if (lead.dead) return;
    const group = [lead];
    // A pair now and then: the same way, side by side, nearly in step (never in the front row).
    if (!wp.near && rand() < 0.22 && crowd.length + later.length < crowdMax - 1) {
      const q = person(follow(wp, wp[1][0] > 0 ? -0.42 : 0.42), group[0].age);
      q.v = group[0].v; q.ph = group[0].ph + 0.9;
      group.push(q);
    }
    for (const g of group) {
      if (anywhere) { if (g !== lead) advance(g, adv); seedTrail(g); g.vis = g.svis = 1; }
      crowd.push(g);
    }
  }
  // Streams: each opening ahead (and the entryway, when it's near) takes a group
  // of 2-4 every 3-5 s (twice that when nobody has touched anything for a while),
  // alternately going in and coming out.
  const streams = new Map();
  function stepStreams(now) {
    const targets = [];
    for (const o of openings) { const d = o.zm - zc; if (d > 2.4 && d < 16) targets.push([o.id, { kind: "open", o }]); }
    if (DOOR_Z - zc > 5 && DOOR_Z - zc < 14 && !doorZone()) targets.push(["door", { kind: "far" }]);
    const so = stopOpening();
    for (const [key, e] of targets) {
      let s = streams.get(key);
      if (!s) streams.set(key, (s = { next: now + 500 + rand() * 2500, out: rand() < 0.5 }));
      if (now < s.next) continue;
      s.next = now + (3000 + rand() * 2000) * (idle ? 2 : 1);
      const room = crowdMax - crowd.length - later.length;
      if (room < 2) continue;
      let n = Math.min(room, 2 + Math.floor(rand() * 3));
      // In: from behind you or from the far end; out: past you or on to the far end.
      // (Never past you to or from the opening you stand at; and past you, one
      // at a time: the front row takes a single walker.)
      let other = (e.kind === "far" || rand() < 0.5) && !(so && e.o === so) ? NEAR_END : { kind: "far" };
      const [a, b] = s.out ? [e, other] : [other, e];
      s.out = !s.out;
      let wp = pathBetween(a, b);
      const v = 1.05 + rand() * 0.3;
      if (wp.near) {
        const probe = person(wp); probe.v = v;
        if (!bookFront(probe)) {
          if (e.kind === "far") continue;
          other = { kind: "far" };
          wp = pathBetween(...(s.out ? [other, e] : [e, other]));
        } else n = 1;
      }
      // (Near the entryway a group keeps to its lane, one after another and well
      // spaced: side by side, one of them would stand in front of the slide.)
      // (At a project's stop, where they all keep to one half, a little more room too.)
      const atDoor = doorZone(), atStop = !!so;
      for (let i = 0; i < n; i++) {
        const p = person(i ? follow(wp, atDoor ? 0 : (i % 2 ? 1 : -1) * 0.3 * Math.ceil(i / 2)) : wp);
        p.v = v * (0.95 + rand() * 0.1);
        later.push({ at: now + i * (atDoor ? 1100 + rand() * 400 : atStop ? 700 + rand() * 400 : 320 + rand() * 380), p });
      }
    }
  }
  function advance(p, dt) {
    let step = p.v * dt;
    while (step > 0 && p.wi < p.wp.length) {
      const [tx, tz] = p.wp[p.wi], dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
      if (d > 1e-6) { p.hx = dx / d; p.hz = dz / d; }
      const s = Math.min(step, d);
      p.x += p.hx * s; p.z += p.hz * s;
      p.ph = (p.ph + (s / (0.75 * p.h)) * NF) % NF;
      step -= s;
      if (s >= d) p.wi++;
    }
    if (p.wi >= p.wp.length) p.dead = true;
  }
  let crowdMs = 0;
  function updateCrowd(dt, now) {
    const t0 = performance.now();
    for (let i = later.length - 1; i >= 0; i--) if (now >= later[i].at) { crowd.push(later[i].p); later.splice(i, 1); }
    for (const p of crowd) {
      const ox = p.x, oz = p.z, oph = p.ph;
      advance(p, dt);
      p.age += dt;
      p.acc += dt;
      // The exposure samples the walk every TRAIL_DT, at the moment each sample
      // falls inside this step (a long frame never stacks samples in one place,
      // which read as stepped echoes).
      const dph = ((((p.ph - oph) % NF) + NF * 1.5) % NF) - NF / 2;
      while (p.acc >= TRAIL_DT) {
        p.acc -= TRAIL_DT;
        const k = dt > 0 ? clamp01(1 - p.acc / dt) : 1;
        p.hist.unshift(ox + (p.x - ox) * k, oz + (p.z - oz) * k, (((oph + dph * k) % NF) + NF) % NF);
        if (p.hist.length > TRAIL * 3) p.hist.length = TRAIL * 3;
      }
      // Gone past you, or far away down the hall.
      if ((p.z - zc < -0.3 && p.hz < 0) || p.z - zc < -1.5 || p.z - zc > 28) p.dead = true;
    }
    for (let i = crowd.length - 1; i >= 0; i--) if (crowd[i].dead) crowd.splice(i, 1);
    partCrowd(dt);
    keepClear(dt);
    // Shedding: past the budget, people who are out of sight leave first.
    let over = crowd.length - crowdMax;
    for (let i = crowd.length - 1; i >= 0 && over > 0; i--) {
      const v = camv(crowd[i].x, YF, crowd[i].z - zc);
      if (v[2] < 0.9 || presence(crowd[i].x, crowd[i].z, v[2]) < 0.05) { crowd.splice(i, 1); over--; }
    }
    if (mode === "hall") stepStreams(now);
    // The background flow keeps the hall from ever emptying between the streams.
    if (mode === "hall" && crowd.length + later.length < Math.round(crowdMax * (idle ? 0.55 : 0.7)) && now > nextSpawn) {
      spawnOne(false);
      nextSpawn = now + (300 + rand() * 900) * (idle ? 2 : 1);
    }
    crowdMs += performance.now() - t0;
  }
  // The way ahead clears: while the camera walks forward, anyone standing in its
  // path (between it and where it stops) steps aside along their lane, so the
  // camera never walks through a person.
  const camXatZ = (z) => {
    if (z <= stops[0]) return camXs[0];
    for (let i = 0; i < 3; i++) if (z <= stops[i + 1]) return camXs[i] + (camXs[i + 1] - camXs[i]) * clamp01((z - stops[i]) / Math.max(1e-6, stops[i + 1] - stops[i]));
    return camXs[3];
  };
  function partCrowd(dt) {
    if (!glide || reduce.matches) return;
    const zt = stops[Math.max(0, Math.min(3, Math.round(glide.target)))] ?? zc;
    if (zt <= zc + 0.01) return;
    for (const p of crowd) {
      if (p.staged || !p.wp.lane || !p.wp.lane.includes(p.wi)) continue;
      const ahead = p.z - zc;
      if (ahead < 0.4 || ahead > zt - zc + 1.5) continue;
      const d = p.x - camXatZ(p.z);
      if (Math.abs(d) >= 0.55) continue;
      // Away from the camera's line; dead ahead, toward the side with more room.
      const dir = Math.abs(d) > 0.02 ? Math.sign(d) : p.x > 0 ? -1 : 1;
      let nx = p.x + dir * Math.min(1.1 * dt, 0.55 - Math.abs(d));
      nx = Math.max(-0.95, Math.min(0.95, nx));
      const dx = nx - p.x;
      if (!dx) continue;
      p.x = nx;
      for (const i of p.wp.lane) if (i >= p.wi && p.wp[i]) p.wp[i] = [Math.max(-0.95, Math.min(0.95, p.wp[i][0] + dx)), p.wp[i][1]];
    }
  }
  // What each stop points at stays in view. At the entryway: whoever was on the
  // way into it goes in along a jamb instead, and everyone nearer than the door
  // steps out of the slide's line of sight (|x - camX| >= DOOR_CLEAR). At a
  // project's stop: anyone nearer than its opening who would cover more than
  // 15% of it on screen takes the other half of the hall.
  const shiftLane = (p, dx) => { p.x += dx; for (const i of p.wp.lane) if (i >= p.wi && p.wp[i]) p.wp[i] = [Math.max(-0.95, Math.min(0.95, p.wp[i][0] + dx)), p.wp[i][1]]; };
  function keepClear(dt) {
    if (reduce.matches || mode !== "hall" || doorFlight) return;
    const door = doorZone(), so = door ? null : stopOpening();
    if (!door && !so) return;
    // (Briskly while you walk up to the entryway: it is clear when you get there.)
    const step = (door && glide && glide.target === 3 ? 1.6 : 1.1) * dt;
    // No queue at the entryway: two walking the same way within 1.2 m of each
    // other there, the one behind falls back (their own pace, a little slower).
    // (Not in the hall at a project's stop: slowed walkers there would pile up at
    // the entryway by the time you walk on to it.)
    const z0 = DOOR_Z - 3.5, z1 = DOOR_Z + 0.5;
    if (door) for (let i = 0; i < crowd.length; i++) {
      const a = crowd[i];
      if (a.staged || a.z < z0 || a.z > z1) continue;
      for (let j = i + 1; j < crowd.length; j++) {
        const b = crowd[j];
        if (b.staged || b.z < z0 || b.z > z1 || Math.sign(a.hz) !== Math.sign(b.hz)) continue;
        const dz = b.z - a.z;
        if (Math.abs(dz) >= 1.2 || Math.abs(b.x - a.x) > 0.5) continue;
        const behind = (dz > 0) === (a.hz > 0) ? a : b, ahead = behind === a ? b : a;
        if (behind.v > ahead.v * 0.82) behind.v = Math.max(0.6, ahead.v * 0.82);
      }
    }
    for (const p of crowd) {
      if (p.staged || !p.wp.lane) continue;
      const inLane = p.wp.lane.includes(p.wi), n = p.wp.length;
      if (door) {
        if (!p.jamb && n >= 3 && p.wp[n - 1][1] > DOOR_Z && p.wi <= n - 2 && p.z < DOOR_Z - 0.4) toJamb(p);
        if (!inLane || p.z < DOOR_Z - 4 || p.z > DOOR_Z - 0.2 || p.z - zc < -0.3) continue;
        const d = p.x - camXs[3];
        if (Math.abs(d) >= DOOR_CLEAR) continue;
        const dir = Math.sign(d) || (p.x > 0 ? 1 : -1);
        shiftLane(p, dir * Math.min(step, DOOR_CLEAR - Math.abs(d) + 0.01));
        continue;
      }
      if (!inLane || p.z > so.za + 0.2) continue;
      const cz = p.z - zc;
      if (cz < 0.3 || p.x * so.s <= -0.35) continue;
      const a0 = (so.s * XW - camX) / Math.max(0.3, so.za - zc), a1 = (so.s * XW - camX) / Math.max(0.3, so.zb - zc);
      const lo = Math.min(a0, a1), hi = Math.max(a0, a1), l0 = (p.x - 0.22 - camX) / cz, l1 = (p.x + 0.22 - camX) / cz;
      if ((Math.min(l1, hi) - Math.max(l0, lo)) / Math.max(1e-3, hi - lo) <= 0.15) continue;
      shiftLane(p, -so.s * Math.min(step, p.x * so.s + 0.36));
    }
  }
  // Walking up to the entryway (art R6 B1): whoever would stand in the slide's line
  // of sight when you get there leaves it now, while you walk, not after you arrive.
  // The line of sight: from the camera at stop 3 to the slide and its halo, plus a
  // body's half width. Going in, they hurry on (1.6x) and turn round a jamb, out of
  // sight; coming out of the entryway, they cross to the nearer jamb and come out
  // along it; out in the hall, their lane moves past DOOR_CLEAR (keepClear steps
  // them there). Their followers' lanes are their own, so a pair splits by the jambs.
  // Going in while you stand at (or walk up to) the entryway: along the wall to the
  // nearer jamb's mouth, never across the slide's line of sight, then round the jamb.
  function toJamb(p, s) {
    s = s || Math.sign(p.x - camXs[3]) || (rand() < 0.5 ? -1 : 1);
    const n = p.wp.length, keep = (p.wp.lane || []).filter((i) => i < p.wi);
    const lx = camXs[3] + s * Math.min(0.95, DOOR_CLEAR + 0.05 + rand() * 0.1);
    const pts = p.z < DOOR_Z - 1.6 ? [[lx, Math.min(p.z + 0.5, DOOR_Z - 1.1)], [lx, DOOR_Z - 1.0]] : [];
    p.wp.splice(p.wi, n, ...pts, [s * JAMB_MOUTH, DOOR_Z - 0.3], [s * JAMB_IN, DOOR_Z + 0.45]);
    p.wp.lane = keep.concat(pts.map((_, i) => p.wi + i));
    p.jamb = true;
  }
  function clearDoor() {
    if (reduce.matches) return;
    const now = performance.now(), hold = now + GLIDE + 1200;
    jambGate[-1] = Math.max(jambGate[-1], hold); jambGate[1] = Math.max(jambGate[1], hold);
    // Still out of sight round a jamb and on their way out: they wait (or go), so
    // you arrive to at most one person stepping out each side.
    const seen = { "-1": 0, "1": 0 };
    for (let i = crowd.length - 1; i >= 0; i--) {
      const p = crowd[i];
      if (p.staged || p.z <= DOOR_Z - 0.15 || Math.abs(p.x) < DOOR_W + 0.25 || p.wp[p.wp.length - 1][1] > DOOR_Z) continue;
      const sd = Math.sign(p.x);
      if (seen[sd]++ >= 1) crowd.splice(i, 1);
    }
    for (const l of later) if (l.p.wp[0][1] > DOOR_Z) l.at = Math.max(l.at, hold + rand() * 1500);
    // Those about to step out of the far end (a stream's next few): round the jambs.
    for (const { p } of later) {
      if (p.wp[0][1] <= DOOR_Z) continue;
      const s = Math.sign(p.wp[1][0]) || (rand() < 0.5 ? -1 : 1);
      p.wp = p.wp.map((q) => q.slice()); p.wp.lane = [...(p.wp.lane || [])];
      p.wp[0] = [s * JAMB_IN, DOOR_Z + 0.45]; p.wp[1] = [s * JAMB_MOUTH, DOOR_Z - 0.3];
      for (let i = 2; i < p.wp.length - 1; i++) if (p.wp[i][1] > stops[3] + 0.6 && Math.abs(p.wp[i][0] - camXs[3]) < DOOR_CLEAR) { p.wp[i] = [camXs[3] + s * Math.min(0.95, DOOR_CLEAR + 0.06), p.wp[i][1]]; if (!p.wp.lane.includes(i)) p.wp.lane.push(i); }
      p.x = p.wp[0][0]; p.z = p.wp[0][1];
    }
    for (const p of crowd) {
      if (p.staged || p.dead || p.z < DOOR_Z - 4.5 || p.z > DOOR_Z + 1.4) continue;
      const n = p.wp.length, goingIn = p.wp[n - 1][1] > DOOR_Z;
      const s = Math.sign(p.x - camXs[3]) || (rand() < 0.5 ? -1 : 1);
      const lane0 = p.wp.lane || [];
      p.wp.lane = lane0.filter((i) => i < p.wi);
      if (goingIn) {
        // Nearly there (or inside): on in, quicker, round the nearer jamb.
        if (p.z > DOOR_Z - 1.6) { p.v = Math.max(p.v, 1.6 * Math.min(p.v, 1.3)); p.wp.splice(p.wi, n, [s * JAMB_MOUTH * (p.z > DOOR_Z - 0.3 ? 1.2 : 1), Math.max(p.z + 0.25, DOOR_Z - 0.3)], [s * JAMB_IN, DOOR_Z + 0.45]); p.jamb = true; }
        else { p.wp.lane = lane0; toJamb(p, s); p.v = Math.max(p.v, 1.25); }
        continue;
      }
      // Coming out (or standing about) in the line of sight.
      if (p.z > DOOR_Z - 0.35) {
        // Inside the entryway: across to the jamb and out along it, briskly.
        const lx = camXs[3] + s * Math.min(0.95, DOOR_CLEAR + 0.08);
        const rest = p.wp.slice(p.wi).filter((q) => q[1] < DOOR_Z - 1.2);
        p.wp.splice(p.wi, n, [s * (DOOR_W - 0.06), Math.min(p.z - 0.25, DOOR_Z - 0.3)], [lx, DOOR_Z - 1.2], ...rest.map((q) => (Math.abs(q[0] - camXs[3]) < DOOR_CLEAR && q[1] > stops[3] - 0.5 ? [lx, q[1]] : q)));
        p.wp.lane = p.wp.lane.concat([p.wi + 1]);
        p.v = Math.max(p.v, 1.5);
        continue;
      }
      // Out in the hall: its lane (and the rest of the way to you) moves out of the sight line.
      const L = new Set(lane0);
      for (let i = p.wi; i < n; i++) {
        const q = p.wp[i];
        if (q[1] > stops[3] + 0.6 && Math.abs(q[0] - camXs[3]) < DOOR_CLEAR + 0.02) { p.wp[i] = [camXs[3] + s * Math.min(0.95, DOOR_CLEAR + 0.06), q[1]]; L.add(i); }
      }
      p.wp.lane = [...L].sort((a, b) => a - b);
    }
  }
  function fillCrowd() {
    crowd.length = 0; later.length = 0; front.length = 0;
    let guard = 0;
    while (crowd.length < Math.round(crowdMax * 0.85) && guard++ < 80) spawnOne(true);
  }
  // Whether someone shows: everywhere but right at the lens (someone straight in
  // front of it steps out sooner than a passer at the side), deep in a passage or
  // past the entryway, and, in a flight, anywhere near its path. Shadows don't
  // fade like ghosts: the core dissolves in 120 ms while the streak runs on.
  // lat: how far off the line of sight (|x/z| in camera space).
  function presenceOn(x, z, cz) {
    if (cz < 0.35) return 0;
    if (Math.abs(x) > XW + 0.8 || z > DOOR_Z + 1.4) return 0;
    if ((mode === "entering" || mode === "leaving" || doorFlight) && cz < 2.3) return 0;
    return 1;
  }
  // Beside the lens (overtaking you, or passing you on the way out) people stay
  // solid and enter and leave through the frame's edge; only someone nearly in
  // line with the lens dissolves, with the distance itself (never in one frame,
  // however fast the camera walks): dead ahead from 1.8 m to 1.0 m, the fade
  // narrowing toward the edge of that cone, where it meets the plain cut at 0.35 m
  // (so nobody pops as they drift across it).
  const nearFade = (cz, lat) => {
    if (lat >= 0.45) return 1;
    const u = 1 - lat / 0.45;
    return clamp01((cz - (0.35 + 0.65 * u)) / Math.max(0.02, 0.8 * u));
  };
  const presence = (x, z, cz, lat = 1) => presenceOn(x, z, cz) * nearFade(cz, lat);
  // The hole a person is walking through (a side passage's mouth, or the entryway),
  // so they are cut by its edges instead of floating over the wall beside it.
  function holeOf(p) {
    if (p.z > DOOR_Z - 0.15) return [[-DOOR_W, YF, DOOR_Z - zc], [-DOOR_W, DOOR_TOP, DOOR_Z - zc], [DOOR_W, DOOR_TOP, DOOR_Z - zc], [DOOR_W, YF, DOOR_Z - zc]];
    if (Math.abs(p.x) < XW - 0.12) return null;
    const o = openings.find((q) => q.s === Math.sign(p.x) && p.z > q.za - 0.3 && p.z < q.zb + 0.3);
    if (!o) return null;
    const X = o.s * XW;
    return [[X, YF, o.za - zc], [X, YO, o.za - zc], [X, YO, o.zb - zc], [X, YF, o.zb - zc]];
  }
  // Tests only: count anyone big on screen (over a fifth of its height) whose
  // drawn opacity falls by more than 0.3 from one frame to the next (a pop).
  const TEST = !!(window.__corridorTest && typeof window.__corridorTest === "object");
  let popN = 0;
  function popCheck(p, v) {
    const big = v[2] > 0.05 && (f * p.h) / v[2] > 0.2 * H && Math.abs(v[0] / v[2]) < (W / 2) / f + 0.1;
    const a = v[2] < 0.3 ? 0 : (p.vis || 0) * (p.nf ?? 1);
    // A dissolve: from 0.7 or more to 0.1 or less within ten frames, while big.
    if (a >= 0.7) p.hiAt = 0; else if (p.hiAt != null) p.hiAt++;
    if (big && a <= 0.1 && p.hiAt != null && p.hiAt <= 10) { popN++; p.hiAt = null; }
    p.lastA = a;
  }
  // Layers: streaks at quarter size (soft, and cheap), cores at full size (one shared mass).
  let crowdLast = 0;
  const box = { c: [0, 0, 0, 0], s: [0, 0, 0, 0], h: [0, 0, 0, 0], q: [0, 0, 0, 0] };
  const grow = (b, x0, y0, x1, y1) => { b[0] = Math.min(b[0], x0); b[1] = Math.min(b[1], y0); b[2] = Math.max(b[2], x1); b[3] = Math.max(b[3], y1); };
  const pickMip = (hpx) => mips.find((m) => m.h >= hpx) || null;
  function drawCrowd(now) {
    if (!mips.length || !coreLayer) return;
    inkCrowd(performance.now(), false);
    const t0 = performance.now();
    const dt = crowdLast ? Math.min(0.1, Math.max(0, (now - crowdLast) / 1000)) : 0;
    crowdLast = now;
    const frozen = reduce.matches;
    const items = [];
    for (const p of crowd) {
      const v = camv(p.x, YF, p.z - zc);
      const tgt = v[2] < 0.3 ? 0 : presenceOn(p.x, p.z, v[2]);
      // Near the lens the distance fades the whole person, streak and all: no
      // giant smear or aura of someone who has already dissolved.
      p.nf = v[2] > 0.05 ? nearFade(v[2], Math.abs(v[0] / v[2])) : 0;
      if (frozen || p.age < 0.05) { p.vis = p.svis = tgt; }
      else {
        p.vis = tgt > p.vis ? Math.min(tgt, p.vis + dt / 0.2) : Math.max(tgt, p.vis - dt / 0.12);
        p.svis = tgt >= p.svis ? p.vis : Math.max(tgt, p.svis - dt / 0.25);
      }
      // Near you (2.5 m), the streak dies with the body: no giant soft ghost on a
      // wall after the core has gone (art R6 M2).
      if (v[2] < 2.5) p.svis = Math.min(p.svis, p.vis);
      // Bodies are opaque. Anyone big on screen (over 0.6 of its height) is drawn
      // whole or not at all: they step in and out of frame cut by its edge, and a
      // dissolve near the lens becomes a clean cut, never a see-through giant.
      if (v[2] > 0.05 && (f * p.h) / v[2] > 0.6 * H) { p.vis = tgt; p.nf = p.nf >= 0.5 ? 1 : 0; p.svis = Math.min(p.svis, p.vis); }
      if (TEST) popCheck(p, v);
      if ((p.vis * p.nf < 0.01 && p.svis * p.nf < 0.01) || v[2] < 0.3 || v[2] > 30) continue;
      items.push([v[2], p, v]);
    }
    if (!items.length) { crowdPass([], ctx, null); if (foreCtx) { crowdPass([], foreCtx, foreBox); foreShow(false); } crowdMs += performance.now() - t0; return; }
    items.sort((a, b) => b[0] - a[0]);
    const k103 = 1 / 103;
    // Contact shadows on the floor, under everything.
    ctx.globalCompositeOperation = "source-over";
    for (const [cz, p, v] of items) {
      if (p.vis * p.nf < 0.02 || holeOf(p)) continue;
      const sx = cx + (f * v[0]) / cz, sy = cy - (f * YF) / cz, w = (f * 0.62 * p.wf) / cz;
      ctx.globalAlpha = 0.25 * p.vis * p.nf;
      ctx.drawImage(contact, sx - w / 2, sy - w * 0.09, w, w * 0.18);
    }
    ctx.globalAlpha = 1;
    // Occlusion: the signs and the slide are page elements over the hall's
    // canvas. Anyone nearer than one of them and crossing it on screen is drawn
    // on a second canvas above them (the fore layer); everyone else stays in the
    // hall, behind them. Each person gets one depth: their feet's.
    const occ = occluders();
    const back = [], front = [];
    for (const it of items) {
      const [cz, p, v] = it;
      const u = (f * p.h * k103) / cz, sx = cx + (f * v[0]) / cz, sy = cy - (f * YF) / cz;
      // The figure with room for its streak.
      const r = [sx - CELL_W * u * 0.9, sy - 106 * u, sx + CELL_W * u * 0.9, sy + 4 * u];
      let near = false, far = false;
      for (const o of occ) {
        if (r[2] < o[0] || r[0] > o[2] || r[3] < o[1] || r[1] > o[3]) continue;
        if (cz < o[4]) near = true; else far = true;
      }
      (near && !far ? front : back).push(it);
    }
    crowdPass(back, ctx, null);
    foreN = front.length;
    if (foreCtx) { crowdPass(front, foreCtx, foreBox); foreShow(front.length > 0); }
    crowdMs += performance.now() - t0;
  }
  // The fore layer leaves the page (no compositing, no layer memory) after half a
  // second with nobody on it, and comes back the frame someone crosses a sign or the slide.
  let foreOn = true, foreIdle = 0, foreN = 0;
  function foreShow(any) {
    foreIdle = any ? 0 : foreIdle + 1;
    const on = any || foreIdle < 30;
    if (on !== foreOn) { foreOn = on; foreC.style.display = on ? "" : "none"; }
  }
  // Screen boxes (device px) and depths of the page elements laid over the hall.
  function occluders() {
    const L = [], k = dpr;
    for (const el of signs) {
      if (!el._q || (el._o || 0) < 0.01) continue;
      const xs = el._q.map((q) => q[0] * k), ys = el._q.map((q) => q[1] * k);
      // A sign tilts: its nearest edge is a little nearer than its centre.
      L.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), el._zr - 0.15]);
    }
    if (portal && portal._op !== "0") {
      const wz = DOOR_Z + WIN_Z - zc, dz = DOOR_Z - zc;
      // The slide (with its halo), and the plate on the entryway's lintel.
      for (const [pts, d] of [[[[-WIN_W / 2 - 0.08, WIN_Y0 - 0.08, wz], [WIN_W / 2 + 0.08, WIN_Y0 + WIN_H + 0.08, wz]], wz], [[[-0.62, DOOR_TOP + LINTEL, dz], [0.62, DOOR_TOP + LINTEL + 0.3, dz]], dz]]) {
        const a = camv(...pts[0]), b = camv(...pts[1]);
        if (a[2] < NEAR || b[2] < NEAR) continue;
        const [ax, ay] = scr(a), [bx, by] = scr(b);
        L.push([Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), d]);
      }
    }
    return L;
  }
  // One set of people onto one canvas: their streaks (quarter size, soft), then
  // their cores as one mass, then the front row out of focus. out: the hall's
  // canvas, or the fore layer.
  // The camera is focused on the signs (3-6 m away): the front row is drawn soft.
  // Anyone nearer than FRONT1 is drawn at a third of the size, nearer than
  // FRONT0 at a fifth, and scaled up smooth: 3-5 px of soft edge, opaque inside. Their
  // long exposure (0.45 s) is a continuous trail on the same layer, attached to
  // the body: copies no more than 2 CSS px apart, fading back along the walk.
  // Inside the entryway a figure is the void's own black: a shadow that shows
  // only where the slide backlights it.
  const clipHole = (g, k, hole) => { g.save(); g.setTransform(k, 0, 0, k, 0, 0); const ok = quad(g, hole); g.setTransform(1, 0, 0, 1, 0, 0); if (ok) g.clip(); };
  function crowdPass(list, out, outBox) {
    const cb = box.c, sb = box.s, SF = 0.25, k103 = 1 / 103;
    // Clear what the offscreen layers (and this target, if it is the fore layer) held last time.
    for (const [g, b] of [[cctx, cb], [sctx, sb], [nhCtx, box.h], [nqCtx, box.q]]) {
      if (b[2] > b[0]) g.clearRect(b[0] - 2, b[1] - 2, b[2] - b[0] + 4, b[3] - b[1] + 4);
      b[0] = b[1] = Infinity; b[2] = b[3] = -Infinity;
    }
    if (outBox) {
      if (outBox[2] > outBox[0]) out.clearRect(outBox[0] - 2, outBox[1] - 2, outBox[2] - outBox[0] + 4, outBox[3] - outBox[1] + 4);
      outBox[0] = outBox[1] = Infinity; outBox[2] = outBox[3] = -Infinity;
    }
    if (!list.length) return;
    const voidC = rgba(mix(BLACK, C.wallFar, fogAt(DOOR_Z - zc)));
    for (const [cz, p, v] of list) {
      // Side view when the walk crosses the line of sight.
      const vx = p.hx * cyw - p.hz * syw, vz = p.hx * syw + p.hz * cyw;
      const side = Math.abs(vx) > 0.6 * Math.abs(vz), flip = side && vx < 0, row = side ? 1 : 0;
      const u = (f * p.h * k103) / cz, uw = u * p.wf;
      const sx = cx + (f * v[0]) / cz, sy = cy - (f * YF) / cz;
      const w = CELL_W * uw, h = CELL_H * u, x0 = sx - w / 2, y0 = sy - 104 * u;
      const hole = holeOf(p), inDoor = hole && p.z > DOOR_Z - 0.15;
      // Past a side passage's mouth the light falls off, and a shadow goes into the
      // dark with it. In the entryway they stay solid: the photograph backlights them.
      const dk = !hole || inDoor ? 1 : clamp01(1 - (Math.abs(p.x) - XW) / 0.7);
      const ph = Math.round(p.ph) % NF, nf = p.nf ?? 1;
      // Which layer: in focus (full size), or the soft front row.
      const soft = cz < FRONT0 ? NEAR_K0 : cz < FRONT1 ? NEAR_K1 : 1;
      const g = soft === 1 ? cctx : soft === NEAR_K1 ? nhCtx : nqCtx, gb = soft === 1 ? cb : soft === NEAR_K1 ? box.h : box.q;
      const pick = (m, hh) => pickMip(hh) || (m ? mips[mips.length - 1] : null);
      // One copy of the silhouette onto a layer at scale k, from the walk cycles.
      const stamp = (G, B, k, m, X, Y, Wd, Ht, fr, a) => {
        if (a < 0.005) return;
        const dx0 = X * k, dy0 = Y * k, dw = Wd * k, dh = Ht * k;
        G.globalAlpha = a;
        if (flip) G.setTransform(-1, 0, 0, 1, 2 * dx0 + dw, 0);
        G.drawImage(m.c, fr * m.cw, row * m.ch, m.cw, m.ch, dx0, dy0, dw, dh);
        if (flip) G.setTransform(1, 0, 0, 1, 0, 0);
        grow(B, dx0, dy0, dx0 + dw, dy0 + dh);
      };
      // The trail: a moment j/N of the way back along the stored walk, seen from here.
      const n = Math.min(soft < 1 ? SMEAR_N_NEAR : SMEAR_N, p.hist.length / 3);
      const back = (j, N) => {
        const fi = (j / N) * n, i0 = Math.floor(fi), fr = fi - i0;
        const ax = i0 ? p.hist[(i0 - 1) * 3] : p.x, az = i0 ? p.hist[(i0 - 1) * 3 + 1] : p.z, aph = i0 ? p.hist[(i0 - 1) * 3 + 2] : p.ph;
        const i1 = Math.min(n, i0 + 1), bx = p.hist[(i1 - 1) * 3], bz = p.hist[(i1 - 1) * 3 + 1];
        const hv = camv(ax + (bx - ax) * fr, YF, az + (bz - az) * fr - zc);
        if (hv[2] < 0.8) return null;
        const dph = ((((p.hist[(i1 - 1) * 3 + 2] - aph) % NF) + NF * 1.5) % NF) - NF / 2;
        return { hv, frm: ((Math.round(aph + dph * fr) % NF) + NF) % NF };
      };
      const spanOf = () => {
        if (n < 1) return 0;
        const ov = camv(p.hist[(n - 1) * 3], YF, p.hist[(n - 1) * 3 + 1] - zc);
        return ov[2] > 0.3 ? Math.hypot(cx + (f * ov[0]) / ov[2] - sx, cy - (f * YF) / Math.max(ov[2], cz) - sy) : 0;
      };
      // Anyone taller than most of the screen is drawn as a body only: an aura or a
      // trail that size reads as a see-through giant, not as motion.
      const tall = h > 0.9 * H;
      if (soft === 1 && !inDoor && !tall && p.svis * nf > 0.01) {
        // The exposure around a body in focus, on the soft quarter-size layer under
        // it: an aura (the body a touch larger, so its edges blur), and a smear of
        // the last 0.3 s along the way they walked, closely spaced so it reads as
        // motion, never as a second head. Each earlier moment is in its own stride.
        const m = pick(true, h * SF * 1.05);
        if (hole) clipHole(sctx, SF, hole);
        const put = (X, Y, Wd, Ht, fr, a) => stamp(sctx, sb, SF, m, X, Y, Wd, Ht, fr, a);
        const k0 = dk * p.svis * nf;
        put(sx - w * 0.53, y0, w * 1.06, h * 1.03, ph, 0.42 * k0);
        const span = spanOf();
        if (span > 0) {
          const sc = span > 0.6 * w ? (0.6 * w) / span : 1;
          const N = span > 0.3 * w ? SMEAR_FAST : SMEAR, aj = (0.3 * SMEAR) / N;
          for (let j = 1; j <= N; j++) {
            const q = back(j, N);
            if (!q) continue;
            // Walking away, the earlier (nearer) moments keep today's size: no larger ghost.
            const zz = Math.max(q.hv[2], cz), u2 = (f * p.h * k103) / zz, w2 = CELL_W * u2 * p.wf;
            const fx = x0 + (cx + (f * q.hv[0]) / q.hv[2] - w2 / 2 - x0) * sc, fy = y0 + (cy - (f * YF) / zz - 104 * u2 - y0) * sc;
            put(fx, fy, w2, CELL_H * u2, q.frm, k0 * aj * (1 - j / (N + 1)));
          }
        }
        if (hole) sctx.restore();
      }
      if (soft < 1 && !tall && p.svis * nf > 0.01) {
        // The front row's trail: continuous, attached, on the body's own soft layer.
        const m = pick(true, h * soft * 1.02);
        if (hole) clipHole(g, soft, hole);
        const span = spanOf(), sc = span > 0.8 * w ? (0.8 * w) / span : 1;
        const N = Math.min(TRAIL_NEAR_MAX, Math.ceil((span * sc) / dpr / 2));
        const k0 = dk * p.svis * nf;
        // A point of the trail lies under about w/step copies: each one's alpha is
        // set so that together they build the trail's own opacity (0.45, fading
        // back along the walk), never a second dark silhouette.
        const cover = Math.max(1, (w * 0.5) / Math.max(1e-3, (span * sc) / Math.max(1, N)));
        for (let j = N; j >= 1; j--) {
          const q = back(j, N);
          if (!q) continue;
          const zz = Math.max(q.hv[2], cz), u2 = (f * p.h * k103) / zz, w2 = CELL_W * u2 * p.wf;
          const fx = x0 + (cx + (f * q.hv[0]) / q.hv[2] - w2 / 2 - x0) * sc, fy = y0 + (cy - (f * YF) / zz - 104 * u2 - y0) * sc;
          stamp(g, gb, soft, m, fx, fy, w2, CELL_H * u2, q.frm, 1 - Math.pow(1 - k0 * 0.45 * Math.pow(1 - j / (N + 1), 1.6), 1 / cover));
        }
        if (hole) g.restore();
      }
      // The core: opaque, in focus at the canvas's resolution, or soft in the front row.
      if (p.vis * dk * nf > 0.01) {
        g.globalAlpha = p.vis * dk * nf;
        if (hole) clipHole(g, soft, hole);
        const m = pickMip(h * soft * 0.98);
        if (m) stamp(g, gb, soft, m, x0, y0, w, h, ph, p.vis * dk * nf);
        else {
          // Nearer than the largest walk cycle: the silhouette itself, at its exact phase.
          g.setTransform((flip ? -uw : uw) * soft, 0, 0, u * soft, (flip ? x0 + w : x0) * soft, y0 * soft);
          g.fillStyle = coreFade;
          figure(g, row, (p.ph / NF) * TAU);
          g.setTransform(1, 0, 0, 1, 0, 0);
          grow(gb, x0 * soft, y0 * soft, (x0 + w) * soft, (y0 + h) * soft);
        }
        if (inDoor) {
          // In the entryway: the void's black (only what is already drawn there:
          // this person and anyone further inside).
          g.globalAlpha = 1;
          g.globalCompositeOperation = "source-atop";
          g.fillStyle = voidC;
          g.fillRect(x0 * soft - 1, y0 * soft - 1, w * soft + 2, h * soft + 2);
          g.globalCompositeOperation = "source-over";
        }
        if (hole) g.restore();
      }
    }
    // Lay the layers on the target: streaks first, then the cores as one mass,
    // then the soft front row (half, then quarter: nearest last).
    for (const [g, b, L, s] of [[sctx, sb, streakLayer, 1 / SF], [cctx, cb, coreLayer, 1], [nhCtx, box.h, nearH, 1 / NEAR_K1], [nqCtx, box.q, nearQ, 1 / NEAR_K0]]) {
      if (!(b[2] > b[0])) continue;
      b[0] = Math.max(0, Math.floor(b[0])); b[1] = Math.max(0, Math.floor(b[1]));
      b[2] = Math.min(L.width, Math.ceil(b[2])); b[3] = Math.min(L.height, Math.ceil(b[3]));
      if (!(b[2] > b[0] && b[3] > b[1])) continue;
      g.globalAlpha = 1;
      out.globalAlpha = L === coreLayer ? CORE_A : 1;
      out.imageSmoothingEnabled = true;
      // The front row's large upscale: the better filter (no stair-steps on its edges).
      out.imageSmoothingQuality = s > 2 && L !== streakLayer ? "high" : "low";
      out.drawImage(L, b[0], b[1], b[2] - b[0], b[3] - b[1], b[0] * s, b[1] * s, (b[2] - b[0]) * s, (b[3] - b[1]) * s);
      if (outBox) grow(outBox, b[0] * s, b[1] * s, b[2] * s, b[3] * s);
    }
    out.globalAlpha = 1;
  }
  // Frame budget: when frames run long and the crowd is a real part of their cost,
  // it sheds people (out-of-sight ones leave and aren't replaced); with headroom it
  // grows back slowly. bud.base is the display's frame interval (a slow-rising min).
  const bud = { last: 0, base: 17, n: 0, long: 0, ms: 0, t0: 0, good: 0 };
  function budget(now) {
    const dt = now - bud.last;
    bud.last = now;
    if (!(dt > 0) || dt > 250) { bud.t0 = now; bud.n = bud.long = bud.ms = 0; crowdMs = 0; return; }
    bud.base = Math.max(6.5, Math.min(dt, bud.base + 0.02));
    bud.n++;
    if (dt > bud.base * 1.6 + 1.5) bud.long++;
    bud.ms += crowdMs; crowdMs = 0;
    if (now - bud.t0 < 1500 || bud.n < 24) return;
    const longR = bud.long / bud.n, cost = bud.ms / bud.n;
    const heavy = cost > 0.12 * Math.max(bud.base, 16.7);
    if ((longR > 0.2 || bud.base > 26) && heavy && crowdMax > crowdFloor) { crowdMax = Math.max(crowdFloor, crowdMax - 3); bud.good = -3; }
    else if (longR < 0.05 && crowdMax < crowdCap && ++bud.good >= 3) { crowdMax++; bud.good = 0; }
    bud.t0 = now; bud.n = bud.long = bud.ms = 0;
  }

  // ---------- signs, the entryway ----------
  const signsEl = document.querySelector(".signs");
  const signs = [...document.querySelectorAll(".sign")];
  const projSigns = signs.filter((el) => el.matches("a.sign-project"));
  const portal = document.querySelector(".portal");
  const plate = portal?.querySelector(".portal-plate");
  const h1 = document.querySelector(".sign-name h1");
  const route = document.querySelector(".home-top .route");
  const routeStops = [...document.querySelectorAll(".route-stop[data-stop]")];
  const kelvinEl = document.querySelector(".home-top .kelvin");
  const veil = document.querySelector(".blowout");
  let ready = false, tAmp = 0.03;
  // Arriving from /photos/ by one of its links: the target hash ("", "#projects", ...).
  // And the photograph the archive had in front of you ("sd-from-photos-photo",
  // its id): the black lifts on that one, not on the cover.
  // A door hand-off left by an interrupted push-in (a reload mid-push) is dropped
  // here: the hall is showing, so nobody is on their way into the archive.
  try { ["sd-door", "sd-door-at", "sd-door-photo", "sd-door-frame"].forEach((k) => sessionStorage.removeItem(k)); } catch (err) {}
  let fromPhotos = null, fromPhoto = null;
  try { fromPhotos = sessionStorage.getItem("sd-from-photos"); fromPhoto = sessionStorage.getItem("sd-from-photos-photo"); } catch (err) {}
  // The page's head script honours the hand-off only on a fresh navigation from
  // /photos/ (and, if the archive stamped it, within 10 s): a stale key left by an
  // interrupted leave never hijacks a later visit. It drops a stale one itself.
  if (fromPhotos !== null && !document.documentElement.classList.contains("from-photos")) { fromPhotos = fromPhoto = null; }

  function makeOpenings() {
    openings = projSigns.map((el) => {
      const s = Number(el.dataset.x) < 0 ? -1 : 1, z = Number(el.dataset.z);
      const za = z + OPEN_A;
      return { id: el.id, stop: Number(el.dataset.stop), s, za, zb: za + OPEN_W, zm: za + OPEN_W / 2 };
    });
  }
  makeOpenings();

  function layout() {
    resize();
    buildCrowdSprites();
    const vw = window.innerWidth, vh = window.innerHeight;
    const fCss = f / dpr, cyC = cy / dpr;
    // Keep each sign clear of the route bar (and the dial, wherever it sits) when you stand at it.
    const rr = route?.getBoundingClientRect(), kr = kelvinEl?.getBoundingClientRect();
    hud = [rr, kr].filter((r) => r && r.height).map((r) => [r.left, r.top, r.right, r.bottom]);
    let barB = rr ? rr.bottom : 0, botLimit = vh;
    if (kr && kr.height) { if (kr.top < vh / 2) barB = Math.max(barB, kr.bottom); else botLimit = kr.top; }
    signs.forEach((el) => {
      el.style.transform = "none";
      el._base = el.offsetWidth || 1;
      el._h = el.offsetHeight || 1;
      el._tf = el._op = el._zi = el._pe = "";
      // Read at close to natural size: never shrink type below its CSS size,
      // unless the screen is too short for the sign.
      // On phones, keep the same 16px gutter as the route.
      let target = Math.min(el._base, phone ? Math.min(vw * 0.92, vw - 32) : vw * 0.5);
      // (18 px under the bar, and 14 over the dial: the frame's lip included.)
      const room = botLimit - barB - 32;
      if (room > 40 && (el._h * target) / el._base > room) target = (el._base * room) / el._h;
      // A phone on its side: the name sign hangs overhead too, its lower edge above
      // the horizon (and the walkers' heads), so it reads smaller.
      // (Never under 0.8 of its size: the bio stays readable; home.css makes the
      // sign more compact there so it still clears the heads.)
      if (shortLand() && !el.matches(".sign-project")) {
        const r2 = cyC - barB - 34;
        if (r2 > 40 && (el._h * target) / el._base > r2) target = Math.max((el._base * r2) / el._h, Math.min(target, el._base * 0.8));
      }
      // Overhead signs (the projects) hang near the ceiling. Read at the size that
      // lets the sign sit at its real height just under the route bar: its centre
      // is y*target/w above the horizon at the reading distance. On short screens
      // it keeps a readable size and hangs lower instead (the clamp below).
      if (el.matches(".sign-project")) {
        const y = Number((phone && el.dataset.yp) || el.dataset.y), w = Number(el.dataset.w);
        const fit = (cyC - barB - (shortLand() ? 12 : HANG_ROOM)) / (y / w + el._h / (2 * el._base));
        target = Math.max(Math.min(target, fit), Math.min(target, el._base * (phone ? 0.8 : 0.62)));
      }
      el._zread = (fCss * Number(el.dataset.w)) / target;
      el._sRead = target / el._base;
      el._x = phone ? Number(el.dataset.xp || 0) : Number(el.dataset.x || 0);
      // World size of the face, and how it hangs.
      el._w = Number(el.dataset.w);
      el._hw = (el._w * el._h) / el._base;
      el._proj = el.matches(".sign-project");
      el._tilt = el._proj ? TILT : 0;
    });
    signs[0]._z = signs[0]._zread;
    signs.forEach((el) => { if (el.dataset.z) el._z = Number(el.dataset.z); });
    signs.forEach((el) => {
      const ys = Number(((phone || shortLand()) && el.dataset.yp) || el.dataset.y);
      const half = (el._h * el._sRead) / 2, zr = el._zread;
      const hi = ((cyC - barB - (el._proj ? (shortLand() ? 12 : HANG_ROOM) : 18) - half) * zr) / fCss;
      const lo = ((cyC + half - botLimit + 14) * zr) / fCss;
      // Never above the ceiling (the hangers and the channel need a little room).
      el._y = Math.min(YC - 0.1 - el._hw / 2, Math.max(Math.min(ys, hi), Math.min(lo, hi)));
    });
    // Standing at the entryway. The dial is in the way only where it actually
    // covers the entryway (a phone on its side keeps it bottom right, beside the
    // door): then the sill stays above it. Where the sill would have to rise so
    // far that the entryway is under 45% of the screen's height, only the slide
    // stays clear of the dial and the dark sill runs on behind it.
    // On a phone on its side the plate is drawn 1.35x (its type would be ~5px).
    // The plate names the destination: at the entryway its label reads at least
    // at the signs' sub size (16 CSS px; 14 on a phone, where the plate is also
    // 40 px tall or more), within 92% of the screen's width. A larger plate
    // needs more room over the entryway, so door and plate settle together.
    const plate0 = [plate?.offsetWidth || 105, plate?.offsetHeight || 17], small = phone || shortLand();
    const baseK = shortLand() ? 1.35 : 1;
    const plateFor = (dz) => {
      const s3 = (fCss * DOOR_W * 2) / Math.max(0.3, dz) / 124;
      let k = Math.max(baseK, (small ? 14.6 : 16.6) / (7 * s3));
      if (small) k = Math.max(k, 40 / (plate0[1] * s3));
      return Math.max(baseK, Math.min(k, (0.92 * vw) / (plate0[0] * s3)));
    };
    const cxC0 = cx / dpr;
    const doorCalc = () => {
      const plateH = plate0[1] * plateK + 7;
      const upRoom = cyC - barB - 8;
      const doorFor = (bot, slideOnly) => {
        let d = (fCss * (DOOR_TOP - YF)) / (Math.max(120, (slideOnly ? vh : bot) - barB - 40) * (phone ? 0.62 : 0.8));
        d = Math.max(d, (fCss * (DOOR_TOP - YF)) / (vh * (phone ? 0.5 : 0.66)));
        // A phone on its side: the entryway is at least half the screen's height
        // (the plate and the sill below still have the last word).
        if (shortLand()) d = Math.min(d, (fCss * (DOOR_TOP - YF)) / (0.5 * vh));
        // The plate over the entryway stays clear of the route bar.
        if (upRoom > 20) d = Math.max(d, (fCss * (DOOR_TOP + LINTEL + (plateH * DOOR_W * 2) / 124)) / upRoom);
        // The sill stays on screen; and above the dial, or only the slide does.
        const down = vh - 8 - cyC, downD = (slideOnly ? bot : vh) - 8 - cyC;
        if (down > 20) d = Math.max(d, (fCss * -YF) / down);
        if (downD > 20) d = slideOnly ? Math.max(d, (fCss * -WIN_Y0) / downD - WIN_Z) : Math.max(d, (fCss * -YF) / downD);
        return d;
      };
      const dialAt = (d, slideOnly) => {
        if (!(kr && kr.height && kr.top >= vh / 2)) return false;
        const half = (fCss * (slideOnly ? WIN_W / 2 : DOOR_W)) / (d + (slideOnly ? WIN_Z : 0)) + 16;
        return kr.left < cxC0 + half && kr.right > cxC0 - half;
      };
      let doorRead = doorFor(vh, false);
      if (dialAt(doorRead, false)) {
        doorRead = doorFor(botLimit, false);
        if ((fCss * (DOOR_TOP - YF)) / doorRead < 0.45 * vh) {
          const d2 = doorFor(vh, false), d3 = dialAt(d2, true) ? doorFor(kr.top, true) : d2;
          doorRead = Math.min(doorRead, Math.max(d2, d3));
        }
      }
      // Stop 3 is always past the last sign (you stand at the entryway, not under
      // a sign), unless the screen is too short to frame the plate from there.
      const lastSign = Math.max(...signs.filter((el) => el._proj).map((el) => Number(el.dataset.z)));
      doorRead = Math.min(doorRead, Math.max(DOOR_Z - lastSign - 0.4, (fCss * (DOOR_TOP + LINTEL + (plateH * DOOR_W * 2) / 124)) / Math.max(20, upRoom)));
      return doorRead;
    };
    plateK = baseK;
    let doorRead = doorCalc();
    for (let it = 0; it < 6; it++) { const k = plateFor(doorRead); if (Math.abs(k - plateK) < 0.01) break; plateK = k; doorRead = doorCalc(); }
    stops = [0, signs[1]._z - signs[1]._zread, signs[2]._z - signs[2]._zread, DOOR_Z - doorRead];
    // How many image pixels the slide needs when you stand at the entryway.
    doorPx = ((fCss * WIN_W) / (doorRead + WIN_Z)) * Math.min(2, window.devicePixelRatio || 1);
    camXs = [0, signs[1]._x * (phone ? 1 : 0), signs[2]._x * (phone ? 1 : 0), 0];
    // The entrance breath may grow the name sign by 4.5% at most.
    tAmp = stops[1] > 0 ? (signs[0]._z * (1 - 1 / 1.045)) / stops[1] : 0;
    if (!fin(tAmp)) tAmp = 0;
    // The crowd's budget: it starts at the cap and sheds toward the floor when
    // frames run long (budget()). Reduced motion: a still crowd of six.
    // By screen area, not device class: a desktop gets about 22, a phone 14.
    // And the front row in this screen's metres (see sizeK).
    sizeK = Math.max(1, f / H / 0.392);
    FRONT1 = 1.15 * sizeK; FRONT0 = 0.74 * sizeK;
    const cap = reduce.matches ? 6 : lowEnd ? 8 : Math.round(14 * Math.max(1, Math.min(1.6, (vw * vh) / (390 * 844))));
    if (cap !== crowdCap) crowdMax = cap;
    crowdCap = cap;
    crowdFloor = Math.min(cap, phone || shortLand() ? 8 : 10);
    crowdMax = Math.max(crowdFloor, Math.min(crowdMax, crowdCap));
    bloomKey = "";
    // Where the dial sits at the bottom corner on the opening's side (a small phone
    // on its side), it would cover the bottom of that opening when you stand at its
    // stop: there, the dial slides to the other corner (art m3, devices minor 7).
    dodgeStop = -1;
    // (Only where home.css puts the dial in a bottom corner and can slide it.)
    if (kr && kr.height && kr.top > vh / 2 && matchMedia("(max-height: 500px) and (min-width: 560px) and (max-width: 729px)").matches) {
      const cxC = cx / dpr;
      for (const o of openings) {
        const zs = stops[o.stop], cxs = camXs[o.stop], X = o.s * XW;
        const dn = Math.max(0.4, o.za - zs), df = Math.max(0.5, o.zb - zs);
        const xs = [cxC + (fCss * (X - cxs)) / dn, cxC + (fCss * (X - cxs)) / df];
        const box = [Math.min(...xs), cyC - (fCss * YO) / df, Math.max(...xs), cyC - (fCss * YF) / dn];
        // (The dial's own place, not where a slide may have it now: offsets ignore translate.)
        const k0 = kelvinEl.offsetLeft, k1 = k0 + kelvinEl.offsetWidth, kt = kelvinEl.offsetTop;
        const onSide = o.s > 0 ? k0 + k1 > vw : k0 + k1 < vw;
        if (onSide && k0 < box[2] && k1 > box[0] && kt < box[3]) dodgeStop = o.stop;
      }
    }
    ready = true;
    apply();
    if (!crowd.length) fillCrowd();
  }
  let dodgeStop = -1, dodged = false;

  // Style writes only when a value changes (a z-index write every frame
  // restacks the layers).
  const put = (el, k, prop, v) => { if (el[k] !== v) { el[k] = v; el.style[prop] = v; } };
  // The CSS transform that maps an element's box (w x h, origin at its top left)
  // onto a screen quad (TL, TR, BR, BL): a projective map, so a sign is drawn with
  // the hall's own perspective, tilt and turn included (Heckbert's square-to-quad).
  const num = (v) => +v.toPrecision(7);
  function homography(w, h, q) {
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    const den = dx1 * dy2 - dx2 * dy1;
    if (!den) return null;
    const g = (dx3 * dy2 - dx2 * dy3) / den, k = (dx1 * dy3 - dx3 * dy1) / den;
    const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, d = y1 - y0 + g * y1, e = y3 - y0 + k * y3;
    const m = [a / w, d / w, 0, g / w, b / h, e / h, 0, k / h, 0, 0, 1, 0, x0, y0, 0, 1];
    return m.every(fin) ? `matrix3d(${m.map(num).join(",")})` : null;
  }
  // Signs and the slide, worked out before the hall is drawn (its hangers and
  // undersides follow them). The projection is exact, so an overhead sign stays
  // solid through glides and turns (never a hologram): it leaves the view only in
  // the frames where a corner would pass behind the lens. With distance its
  // lightbox dims toward the far wall's tone (30% at most). A far sign that would
  // sit right behind a nearer one (a narrow screen at the entrance) stays dark
  // until it comes clear, then switches on.
  let cutLast = 0;
  const over = (a, b) => {
    const ax = a.map((p) => p[0]), ay = a.map((p) => p[1]), bx = b.map((p) => p[0]), by = b.map((p) => p[1]);
    // The nearer sign's box, with a little room: touching reads as stacked too.
    const w = Math.min(Math.max(...ax) + 8, Math.max(...bx)) - Math.max(Math.min(...ax) - 8, Math.min(...bx));
    const h = Math.min(Math.max(...ay) + 8, Math.max(...by)) - Math.max(Math.min(...ay) - 8, Math.min(...by));
    const area = (Math.max(...bx) - Math.min(...bx)) * (Math.max(...by) - Math.min(...by));
    return w > 0 && h > 0 && area > 0 ? (w * h) / area : 0;
  };
  function updateSigns(now) {
    const dt = cutLast ? Math.min(100, Math.max(0, now - cutLast)) : 16;
    cutLast = now;
    const fCss = f / dpr, cxC = cx / dpr, cyC = cy / dpr;
    for (const el of signs) {
      el._o = 0; el._q = null;
      if (!el._w) continue;
      const zr = camv(el._x, el._y, el._z - zc)[2];
      const q = signQuad(el).map(([x, y, z]) => camv(x, y, z - zc));
      if (q.some((v) => v[2] < 0.2)) continue;
      el._zr = zr;
      el._s = (fCss * el._w) / zr / el._base;
      el._q = q.map((v) => [cxC + (fCss * v[0]) / v[2], cyC - (fCss * v[1]) / v[2]]);
      if (!el._q.every((p) => fin(p[0]) && fin(p[1]))) el._q = null;
    }
    let busy = false;
    // Near the entryway no sign may hang over the door: one that would cover the
    // slide switches off like a sign behind another.
    let winQ = null;
    if (t > 2.5) {
      const wz = DOOR_Z + WIN_Z - zc, qs = [[-WIN_W / 2, WIN_Y0 + WIN_H], [WIN_W / 2, WIN_Y0 + WIN_H], [WIN_W / 2, WIN_Y0], [-WIN_W / 2, WIN_Y0]].map(([x, y]) => camv(x, y, wz));
      if (qs.every((v) => v[2] > 0.2)) winQ = qs.map((v) => [cxC + (fCss * v[0]) / v[2], cyC - (fCss * v[1]) / v[2]]);
    }
    for (const el of signs) {
      if (!el._q) { el._lit = null; continue; }
      // Walking back to the entrance, the name sign comes in from above: it
      // switches on once it is wholly in the frame (no fragments of its words
      // peeking out around the route bar while it drops in).
      const dropping = el === signs[0] && ((glide && glide.target < t) || doorFlight?.back) && Math.min(el._q[0][1], el._q[1][1]) < -2;
      const behind = dropping || signs.some((n) => n !== el && n._q && n._zr < el._zr - 0.5 && over(n._q, el._q) > 0.02) || (winQ && el._proj && over(el._q, winQ) > 0);
      const tgt = behind ? 0 : 1, l0 = el._lit;
      el._lit = l0 == null || reduce.matches ? tgt : tgt > l0 ? Math.min(1, l0 + dt / 120) : tgt < l0 ? Math.max(0, l0 - dt / 120) : l0;
      if (el._lit > 0 && el._lit < 1) busy = true;
      el._o = el._lit;
      const far = (Math.round(0.3 * clamp01((el._zr - 11) / 8) * 33) / 33).toFixed(2);
      if (el._far !== far) { el._far = far; el.style.setProperty("--far", far); }
    }
    if (portal) portal._cutO = 1;
    // A switch still under way needs the next frame too.
    if (busy) dirty = true;
  }
  function place() {
    if (!ready) return;
    const fCss = f / dpr, cxC = cx / dpr, cyC = cy / dpr;
    const turned = Math.abs(syw) > 1e-4;
    for (const el of signs) {
      // Passed, distant and stepped-aside signs go clear but stay in the tab order
      // (never visibility:hidden); focusing one walks back to it.
      const m = el._q && homography(el._base, el._h, el._q);
      if (!m) { put(el, "_op", "opacity", "0"); put(el, "_pe", "pointerEvents", "none"); el._o = 0; continue; }
      put(el, "_vi", "visibility", "visible");
      put(el, "_op", "opacity", el._o.toFixed(3));
      // Every lit project sign takes a tap, however far (the click walks you to
      // it first). A far one's target is padded out to 44 CSS px each way, in the
      // sign's own units (its ::before).
      if (el._proj) {
        put(el, "_pe", "pointerEvents", el._o > 0.5 && mode === "hall" ? "" : "none");
        // The pad never reaches over another drawn sign or the slide: each side
        // stops at the gap to its neighbour there.
        const s = Math.max(1e-3, el._s), b = boxOf(el._q);
        const nx = Math.max(0, (44 - (b[2] - b[0])) / 2), ny = Math.max(0, (44 - (b[3] - b[1])) / 2);
        let l = nx, r = nx, tp = ny, bt = ny;
        for (const o of obstacles(el)) {
          if (o[0] < b[2] && o[2] > b[0] && o[1] < b[3] && o[3] > b[1]) continue; // already overlapping: depth decides
          if (o[1] < b[3] + bt && o[3] > b[1] - tp) { if (o[0] >= b[2]) r = Math.min(r, o[0] - b[2]); if (o[2] <= b[0]) l = Math.min(l, b[0] - o[2]); }
          if (o[0] < b[2] + r && o[2] > b[0] - l) { if (o[1] >= b[3]) bt = Math.min(bt, o[1] - b[3]); if (o[3] <= b[1]) tp = Math.min(tp, b[1] - o[3]); }
        }
        const hp = [tp, r, bt, l].map((v) => Math.round(Math.max(0, v) / s));
        const key = hp.join("|");
        if (el._hp !== key) { el._hp = key; ["--hpt", "--hpr", "--hpb", "--hpl"].forEach((k, i) => el.style.setProperty(k, `${hp[i]}px`)); }
      } else {
        put(el, "_pe", "pointerEvents", el._o > 0.5 && mode === "hall" ? "" : "none");
        // The GitHub link keeps a 44 px target however small the name sign hangs.
        const inv = (1 / Math.max(0.2, el._s)).toFixed(2);
        if (el._inv !== inv) { el._inv = inv; el.style.setProperty("--inv-s", inv); }
      }
      put(el, "_tf", "transform", m);
      put(el, "_zi", "zIndex", String(200 - Math.round(el._zr * 4)));
    }
    if (portal) {
      // The portal is the slide's plane; the plate sits on the entryway's lintel
      // and the hit area covers the whole black entryway (all in its local units).
      const wz = DOOR_Z + WIN_Z - zc, v = camv(0, WIN_Y0 + WIN_H, wz);
      const corners = [[-WIN_W / 2, WIN_Y0 + WIN_H], [WIN_W / 2, WIN_Y0 + WIN_H], [WIN_W / 2, WIN_Y0], [-WIN_W / 2, WIN_Y0]].map(([x, y]) => camv(x, y, wz));
      const co = portal._cutO ?? 1;
      if (v[2] < 0.05 || co <= 0.001 || corners.some((c) => c[2] < 0.05)) { put(portal, "_op", "opacity", "0"); put(portal, "_pe", "pointerEvents", "none"); return; }
      const sw = (fCss * WIN_W) / v[2] / 124;
      const xw = cxC + (fCss * v[0]) / v[2], yw = cyC - (fCss * v[1]) / v[2];
      if (![sw, xw, yw].every(fin)) return;
      put(portal, "_vi", "visibility", "visible");
      put(portal, "_op", "opacity", co >= 1 ? "1" : co.toFixed(3));
      // Facing down the hall it is a plain move and scale; turned, the exact projection.
      const tf = turned ? homography(124, 190, corners.map((c) => [cxC + (fCss * c[0]) / c[2], cyC - (fCss * c[1]) / c[2]])) : `translate3d(${(xw - 62 * sw).toFixed(1)}px, ${yw.toFixed(1)}px, 0) scale(${sw.toFixed(4)})`;
      if (tf) put(portal, "_tf", "transform", tf);
      const loc = (wx, wy, wzr) => { const q = camv(wx, wy, wzr); const z = Math.max(0.05, q[2]); return [62 + (cxC + (fCss * q[0]) / z - xw) / sw, (cyC - (fCss * wy) / z - yw) / sw]; };
      const dz = DOOR_Z - zc;
      if (dz > 0.1 && !turned) {
        let [ax, ay] = loc(-DOOR_W, DOOR_TOP + LINTEL, dz), [bx, by] = loc(DOOR_W, YF, dz);
        // Never a target under 44 CSS px, however far down the hall.
        const padX = Math.max(0, (44 / sw - (bx - ax)) / 2), padY = Math.max(0, (44 / sw - (by - ay)) / 2);
        ax -= padX; bx += padX; ay -= padY; by += padY;
        const hit = `${ax.toFixed(1)}|${ay.toFixed(1)}|${(bx - ax).toFixed(1)}|${(by - ay).toFixed(1)}`;
        if (portal._hit !== hit) {
          portal._hit = hit;
          portal.style.setProperty("--hx", `${ax.toFixed(1)}px`); portal.style.setProperty("--hy", `${ay.toFixed(1)}px`);
          portal.style.setProperty("--hw", `${(bx - ax).toFixed(1)}px`); portal.style.setProperty("--hh", `${(by - ay).toFixed(1)}px`);
        }
        // The plate reads as you near the entryway, whatever size it is on this screen.
        const sd = (fCss * DOOR_W * 2) / dz / 124;
        const s3 = (fCss * DOOR_W * 2) / Math.max(0.3, DOOR_Z - stops[3]) / 124;
        const [px, py] = loc(0, DOOR_TOP + LINTEL + 0.03, dz);
        if (plate) put(plate, "_tf", "transform", `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) scale(${((sd * plateK) / sw).toFixed(4)}) translate(-50%, -100%)`);
        // (Nothing at all until you are well on the way: never a faint, oversized
        // ghost of it floating over the far door from the stop before.)
        const pv = clamp01((sd / s3 - 0.55) / 0.3) * clamp01((t - 2.3) / 0.4);
        setPlate(pv < 0.02 ? "0" : pv.toFixed(3));
        // Far down the hall the plate dims toward the wall's tone, as the lightboxes do.
        const far = (Math.round(0.3 * clamp01((dz - 11) / 8) * 33) / 33).toFixed(2);
        if (portal._far !== far) { portal._far = far; plate?.style.setProperty("--far", far); }
      } else setPlate("0");
      // The entryway takes a tap from anywhere in the hall (the click decides:
      // from afar it walks you there, at the entryway it goes through).
      put(portal, "_pe", "pointerEvents", mode === "hall" && !doorFlight && !paused ? "auto" : "none");
    }
  }
  let plateK = 1;
  // Screen boxes (CSS px) of what is drawn and takes a tap: the lit signs and the slide.
  const boxOf = (q) => [Math.min(...q.map((p) => p[0])), Math.min(...q.map((p) => p[1])), Math.max(...q.map((p) => p[0])), Math.max(...q.map((p) => p[1]))];
  function obstacles(self) {
    const L = [];
    for (const n of signs) if (n !== self && n._q && (n._o || 0) > 0.5) L.push(boxOf(n._q));
    // The slide, projected (no layout read in the frame).
    const wz = DOOR_Z + WIN_Z - zc, fCss = f / dpr, cxC = cx / dpr, cyC = cy / dpr;
    const a = camv(-WIN_W / 2, WIN_Y0 + WIN_H, wz), c = camv(WIN_W / 2, WIN_Y0, wz);
    if (portal && portal._op !== "0" && a[2] > 0.2 && c[2] > 0.2) {
      const [ax, ay] = [cxC + (fCss * a[0]) / a[2], cyC - (fCss * a[1]) / a[2]], [bx, by] = [cxC + (fCss * c[0]) / c[2], cyC - (fCss * c[1]) / c[2]];
      L.push([Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]);
    }
    return L;
  }
  const setPlate = (v) => { if (portal._pl !== v) { portal._pl = v; portal.style.setProperty("--plate", v); } };
  const doorLive = () => mode === "hall" && !paused && !glide && !doorFlight && Math.abs(t - 3) < 0.001 && performance.now() - arrivedAt > 250;

  // ---------- walking: one intent, one stop ----------
  let t = 0, glide = null, breath = null, pending = 0, arrivedAt = 0, here = -1;
  let flightK = 0, mode = "hall", flight = null, doorFlight = null, paused = false, veilA = 0;
  const train = document.createElement("span");
  train.className = "route-train";
  train.setAttribute("aria-hidden", "true");
  route?.append(train);
  function trainXs() {
    // Docks: the dot of each stop; "projects" has one for each sign.
    if (!route || !route.offsetParent) return null;
    const base = route.getBoundingClientRect();
    const c = (d) => { const r = d.getBoundingClientRect(); return r.left + r.width / 2 - base.left; };
    const docks = [...route.querySelectorAll(".dot[data-dock]")].sort((a, b) => a.dataset.dock - b.dataset.dock);
    if (docks.length !== 4) return null;
    const xs = docks.map(c);
    // The labels it passes: it fades out across each one (never drawn over a word).
    xs.labels = routeStops.map((a) => { const r = a.lastElementChild.getBoundingClientRect(); return [r.left - base.left, r.right - base.left]; });
    return xs;
  }
  let docks = null, trainX = "", trainO = "";
  function apply() {
    if (!fin(t)) t = 0;
    if (!flight && !doorFlight) {
      const i = Math.max(0, Math.min(stops.length - 2, Math.floor(t)));
      const frac = clamp01(t - i);
      // t is already eased by the glide: position and sideways shift follow it alike.
      zc = stops[i] + (stops[i + 1] - stops[i]) * frac;
      camX = camXs[i] + (camXs[i + 1] - camXs[i]) * frac;
      yaw = 0;
    }
    const h = Math.round(t);
    // (The dial goes over as you set off for that stop, and back as you leave it.)
    const dodge = dodgeStop >= 0 && mode === "hall" && (glide ? glide.target === dodgeStop : h === dodgeStop);
    if (dodge !== dodged) { dodged = dodge; document.documentElement.classList.toggle("dial-dodge", dodge); }
    if (h !== here) {
      here = h;
      routeStops.forEach((a) => {
        const s = Number(a.dataset.stop);
        const on = s === h || (s === 1 && h === 2);
        a.classList.toggle("is-here", on);
        if (on) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current");
      });
    }
    // The train slides along the route line between docks; it stays parked during the breath.
    if (!breath) {
      docks = docks || trainXs();
      if (docks) {
        const tt = clamp01(t / 3) * 3, k = Math.min(2, Math.floor(tt)), f2 = tt - k;
        const x = docks[k] + (docks[k + 1] - docks[k]) * f2;
        const tx = `translateX(${x.toFixed(1)}px)`;
        if (fin(x) && tx !== trainX) { trainX = tx; train.style.transform = tx; }
        let d = Infinity;
        for (const [l, r] of docks.labels || []) d = Math.min(d, x < l ? l - x : x > r ? x - r : -Math.min(x - l, r - x));
        const op = fin(d) ? clamp01((d - 3) / 6).toFixed(2) : "1";
        if (op !== trainO) { trainO = op; train.style.opacity = op; }
      }
    }
    dirty = true;
    kick();
  }
  const smooth = (v) => v * v * (3 - 2 * v);
  // Sine in-out: no jump in acceleration halfway (the old cubic in-out lurched there).
  const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(x));
  // A cubic Hermite ease from 0 to 1 with start and end slopes m0, m1 (in units of
  // the whole move): it lets a new glide leave at the speed the camera already has
  // (a reversal mid-glide carries on a moment, then comes back) and lets a walk
  // run on into the entryway without stopping. Monotonic for 0 <= m <= 3.
  const herm = (x, m0, m1) => { x = clamp01(x); const x2 = x * x, x3 = x2 * x; return (x3 - 2 * x2 + x) * m0 + (3 * x2 - 2 * x3) + (x3 - x2) * m1; };
  // kind: what moved you ("key", "wheel", "touch", "click", "hash", "focus"; "door":
  // the route's "photographs", which walks on through the entryway).
  function walkTo(target, ms = GLIDE, kind = "", opts = {}) {
    target = Math.max(0, Math.min(3, target));
    if (mode !== "hall" || doorFlight) return;
    if (reduce.matches) ms = 0;
    breath = null;
    if (Math.abs(target - t) < 0.001) { glide = null; return; }
    projector(false);
    // Already moving: leave at the same speed (sine glides start from rest).
    const v = glide?.v || 0, last = glide?.last;
    const m0 = opts.m0 != null ? opts.m0 : ms && v ? Math.max(-1.5, Math.min(2.5, (v * ms) / (target - t))) : 0;
    // (From a moving glide, timed from its last frame, so the next frame moves on.)
    glide = { from: t, target, kind, ms, t0: fin(opts.t0) ? opts.t0 : m0 && fin(last) ? last : -1, m0, m1: 0, v: 0 };
    // Walking up to the entryway: its line of sight clears while you walk.
    if (target === 3 && t < 2.999) clearDoor();
    if (kind === "door" && ms && target === 3) {
      // Run on into the entryway: the walk ends moving, at the speed the push
      // starts with (its slope s0, from the push's geometric zoom), so there's no stop.
      const r0 = Math.max(0.06, DOOR_Z + WIN_Z - stops[3]), r1 = Math.min(r0, Math.max(0.05, fillDist()));
      const zPer = Math.max(0.01, (stops[3] - stops[2]) * (3 - t)), push = r0 * Math.log(Math.max(1.0001, r0 / r1));
      glide.m1 = Math.max(0.3, Math.min(1.2, (push * ms) / (ENTER * zPer)));
      glide.exit = Math.max(0.3, Math.min(2.5, (glide.m1 * ENTER * zPer) / (ms * push)));
    }
    if (!ms) { stepGlide(performance.now()); return; }
    kick();
  }
  // Glides advance inside the frame loop, from the frame's own timestamp, so the
  // move and the drawing are always the same frame.
  function stepGlide(now) {
    const g = glide;
    if (g.t0 < 0) g.t0 = now;
    const k = g.ms ? clamp01((now - g.t0) / g.ms) : 1;
    const t0 = t;
    t = Math.max(0, Math.min(3, g.from + (g.target - g.from) * (g.m0 || g.m1 ? herm(k, g.m0, g.m1) : ease(k))));
    if (g.last != null && now > g.last) g.v = (t - t0) / (now - g.last);
    g.last = now;
    if (k >= 1) {
      glide = null; t = g.target; apply();
      // The route's "photographs": straight on through the entryway.
      // (The push starts the moment the walk ended, not this frame: no held frame between them.)
      if (g.kind === "door" && mode === "hall") { arrivedAt = now; if (enterDoor(g.exit)) { if (g.ms) doorFlight.t0 = Math.min(now, g.t0 + g.ms); return; } }
      arrive(g.target, g.kind);
    } else apply();
  }
  function arrive(i, kind) {
    arrivedAt = performance.now();
    focusFollow(i, kind);
    if (pending) { const d = pending; pending = 0; stepBy(d, { queued: true, kind: pendingKind }); }
    // The stop's own work (the URL, the projector, decoding the cover, the archive's
    // prefetch) waits two frames, so the arrival frame is only the arrival.
    if (!glide) afterFrames(2, () => { if (!glide && mode === "hall" && Math.round(t) === i) { hashFor(i); atStop(i); } });
  }
  const afterFrames = (n, fn) => { const step = () => (--n <= 0 ? fn() : requestAnimationFrame(step)); requestAnimationFrame(step); };
  // Focus follows the walk for keyboard users only (a ring after a wheel step or
  // a swipe reads as a selection nobody made), and only if it wasn't somewhere
  // else on purpose (the route, the dial).
  function focusFollow(i, kind) {
    const a = document.activeElement;
    if (a && a !== document.body && !signsEl?.contains(a)) return;
    const keyboard = kind === "key" || (a && a !== document.body && a.matches?.(":focus-visible"));
    if (!keyboard) return;
    const target = i === 0 ? h1 : i === 3 ? portal : signs[i];
    if (!target || (a && target.contains(a))) return;
    if (i === 0 && a && signs[0].contains(a)) return;
    target.focus({ preventScroll: true });
  }
  const STOP_HASH = ["", "#krisha-mapper", "#spotify-explorer", "#door"];
  const PATH_STOP = { "/krisha-mapper": 1, "/spotify-explorer": 2 };
  const onProjectPath = () => PATH_STOP[location.pathname.replace(/\/$/, "")] !== undefined;
  function hashFor(i) {
    // On a project's own route the URL belongs to the portal.
    if (mode !== "hall" || onProjectPath()) return;
    const h = STOP_HASH[Math.round(i)] ?? "";
    if (location.hash !== h) history.replaceState(history.state, "", location.pathname + location.search + h);
  }
  // A step from any input. During a glide, discrete inputs queue one step at
  // most; the entryway takes only a fresh, deliberate input after you have arrived.
  let pendingKind = "";
  const still = () => mode !== "hall" || paused || !!doorFlight;
  function stepBy(d, src = {}) {
    if (still()) return;
    if (glide) {
      // The other way mid-glide: turn back to the stop you came from, from where
      // (and at the speed) you are now, in a time that fits what's left.
      const dir = Math.sign(glide.target - glide.from);
      if (d && Math.sign(d) === -dir && !src.queued && !src.repeat) {
        const back = d < 0 ? Math.floor(t + 1e-6) : Math.ceil(t - 1e-6);
        if (Math.abs(back - t) > 0.01) {
          pending = 0;
          walkTo(back, Math.max(DUR[2] + 120, GLIDE * Math.abs(back - t)), src.kind || "");
          return;
        }
      }
      // The same way again: one move on through the stop it was heading for,
      // leaving at the speed it has (no dip to rest at the middle stop).
      const nt = glide.target + d;
      // (That is the one step a glide queues: a third input is dropped.)
      if (glide.chained) return;
      if (!src.queued && !src.repeat && d && Math.sign(d) === dir && Math.abs(glide.target - glide.from) <= 1.001 && nt >= 0 && nt <= 3 && glide.kind !== "door") {
        pending = 0;
        walkTo(nt, Math.round(GLIDE * 0.9 * Math.abs(nt - t) + 120), src.kind || "");
        if (glide) glide.chained = true;
        return;
      }
      if (!src.queued && !src.repeatOverflow) { pending = d; pendingKind = src.kind || ""; }
      return;
    }
    const h = Math.round(t);
    if (d > 0 && h === 3) { if (canEnter(src)) enterDoor(); return; }
    if (d < 0 && h === 0) return;
    walkTo(h + d, GLIDE, src.kind || "");
  }
  function canEnter(src) {
    if (src.queued || src.repeat) return false;
    const now = performance.now();
    if (now - arrivedAt < 350) return false;
    if (src.kind === "wheel") return src.gesture.start > arrivedAt && src.gesture.quiet >= 400;
    return true;
  }

  // Wheel and trackpad: a gesture starts after 250 ms of quiet, or when the
  // stream jumps (|deltaY| > 1.6x the last event and > 8px) after it had died
  // down. One gesture takes one step; the rest of its momentum is ignored.
  // A wheel mouse on a Mac sends small ticks (about 4px for a slow one): a
  // gesture of 1-3 events that ends without a step still takes one, after
  // 120 ms of quiet. Trackpad jitter (many tiny events) stays ignored.
  // Gaps come from the events' own timestamps, so a stalled main thread can't
  // make one queued flick look like two.
  const QUIET = 250, THRESH = 60, TICK_QUIET = 120;
  let acc = 0, lastWheel = -1e9, prevMag = 0, peak = 0, locked = false, tickTimer = 0;
  let gesture = { start: 0, quiet: 1e9, n: 0, sum: 0 };
  window.addEventListener("wheel", (e) => {
    if (e.ctrlKey) return; // trackpad pinch: let the browser zoom
    e.preventDefault();
    if (!ready || still()) return;
    const ts = fin(e.timeStamp) && e.timeStamp > 0 ? e.timeStamp : performance.now();
    // Line and page modes are whole notches.
    const dy = e.deltaMode !== 0 ? Math.sign(e.deltaY) * THRESH : e.deltaY;
    const mag = Math.abs(dy);
    const gap = ts - lastWheel;
    lastWheel = ts;
    const jump = mag > prevMag * 1.6 && mag > 8 && prevMag < peak * 0.5;
    prevMag = mag;
    if (gap >= QUIET || jump) { locked = false; acc = 0; peak = 0; gesture = { start: performance.now(), quiet: gap, n: 0, sum: 0 }; }
    peak = Math.max(peak, mag);
    gesture.n++;
    gesture.sum += dy;
    clearTimeout(tickTimer);
    if (locked || !dy) return;
    if (Math.sign(dy) !== Math.sign(acc)) acc = 0;
    acc += dy;
    if (Math.abs(acc) >= THRESH) { locked = true; acc = 0; stepBy(Math.sign(dy), { kind: "wheel", gesture }); return; }
    const g = gesture;
    tickTimer = setTimeout(() => {
      if (g !== gesture || locked || g.n > 3 || Math.abs(g.sum) < 3) return;
      locked = true; acc = 0;
      stepBy(Math.sign(g.sum), { kind: "wheel", gesture: g });
    }, TICK_QUIET);
  }, { passive: false });

  // Touch: a vertical swipe is one step. Two fingers are left to the browser (pinch-zoom).
  // The dial is a 2D control (sideways: temperature, up/down: brightness), so a
  // touch that starts on it is the dial's and never walks. The wheel over the
  // dial still walks: only pointer drags belong to it.
  let ty = null, tx = 0;
  const zoomed = () => (window.visualViewport ? window.visualViewport.scale > 1.01 : false);
  window.addEventListener("touchstart", (e) => {
    // A touch on the dial is the dial's: touchend checks M.dialHeld (false for the
    // slop just above it, so a swipe starting there still walks).
    if (e.touches.length !== 1 || zoomed() || still()) { ty = null; return; }
    ty = e.touches[0].clientY; tx = e.touches[0].clientX;
  }, { passive: true });
  // A decisive vertical move walks at once (36 px, clearly more up/down than
  // sideways), before the finger lifts; the rest of that gesture is ignored.
  // A shorter or more diagonal swipe still walks on lift.
  let swiped = false;
  window.addEventListener("touchstart", () => { swiped = false; }, { passive: true, capture: true });
  window.addEventListener("touchmove", (e) => {
    if (e.touches.length !== 1) { ty = null; return; }
    if (ty === null) return;
    if (e.cancelable) e.preventDefault();
    if (swiped || M.dialHeld) return;
    const dy = ty - e.touches[0].clientY, dx = tx - e.touches[0].clientX;
    if (Math.abs(dy) >= 36 && Math.abs(dy) > 1.5 * Math.abs(dx)) { swiped = true; stepBy(Math.sign(dy), { kind: "touch" }); }
    else if (Math.abs(dx) >= 24 && Math.abs(dx) > 1.5 * Math.abs(dy)) nudge(Math.sign(dx));
  }, { passive: false });
  window.addEventListener("touchend", (e) => {
    if (ty === null || e.touches.length) return;
    const dy = ty - e.changedTouches[0].clientY, dx = tx - e.changedTouches[0].clientX;
    ty = null;
    if (M.dialHeld || swiped) return;
    if (Math.abs(dy) > 36 && Math.abs(dy) > Math.abs(dx)) stepBy(Math.sign(dy), { kind: "touch" });
  });
  // A sideways swipe moves nothing but the hall answers it: the camera leans 7 px
  // that way and settles (the hall is alive; up and down is the way it goes).
  let nudged = 0;
  function nudge(dir) {
    if (reduce.matches || still() || glide || nudged || !canvas.animate) return;
    nudged = dir;
    const px = 7 * -dir;
    for (const el of [canvas.parentElement, foreC, signsEl]) el?.animate?.([{ translate: "0 0" }, { translate: `${px}px 0`, offset: 0.35 }, { translate: "0 0" }], { duration: DUR[3] * 0.6, easing: "cubic-bezier(0.3, 0.6, 0.4, 1)" });
    setTimeout(() => { nudged = 0; }, DUR[3]);
  }
  window.addEventListener("keydown", (e) => {
    if (still() || e.target.closest?.("input, textarea, select") || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key, src = { kind: "key", repeat: e.repeat };
    // Space belongs to a focused link or button (and never takes you through the entryway).
    if (k === " " && e.target.closest?.("a, button, [role=slider]")) return;
    if (k === "ArrowDown" || k === "PageDown" || (k === " " && !e.shiftKey)) { e.preventDefault(); stepBy(1, src); }
    else if (k === "ArrowUp" || k === "PageUp" || (k === " " && e.shiftKey)) { e.preventDefault(); stepBy(-1, src); }
    else if (k === "Home") { e.preventDefault(); pending = 0; walkTo(0, GLIDE + 2 * DUR[2], "key"); }
    else if (k === "End") { e.preventDefault(); pending = 0; walkTo(3, GLIDE + 2 * DUR[2], "key"); }
  });
  // The route line walks you there; "photographs" names a destination, so it walks
  // down the hall and on through the entryway without stopping.
  routeStops.forEach((a) => a.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (still()) return;
    let s = Number(a.dataset.stop);
    if (s === 3 && Math.round(t) === 3 && !glide) { enterDoor(); return; }
    // The push-in ends on the sharp file: fetch and decode it during the walk.
    if (s === 3) prefetchHi();
    // Already on the way there: go on through.
    if (s === 3 && glide && glide.target === 3) { glide.kind = "door"; return; }
    // "projects" is two stops: tapped again at one, it walks to the other.
    if (s === 1 && !glide && (Math.round(t) === 1 || Math.round(t) === 2)) s = Math.round(t) === 1 ? 2 : 1;
    pending = 0;
    walkTo(s, GLIDE + Math.abs(s - t) * DUR[2], s === 3 ? "door" : "click");
  }));
  const HASH_STOP = { "#top": 0, "#projects": 1, "#krisha-mapper": 1, "#spotify-explorer": 2, "#door": 3 };
  const fromHash = () => PATH_STOP[location.pathname.replace(/\/$/, "")] ?? HASH_STOP[location.hash] ?? 0;
  window.addEventListener("hashchange", () => { if (ready && !still()) { pending = 0; walkTo(fromHash(), GLIDE, "hash"); } });
  // Skip link: straight to the first project (its focus walks you there).
  document.querySelector(".skip")?.addEventListener("click", (e) => {
    e.preventDefault();
    signs[1]?.focus({ preventScroll: true });
  });

  // A breath at the entrance: the camera leans in a little and settles back, once.
  let breathed = false, lastInput = performance.now();
  function breathe(now) {
    if (!ready || breathed || reduce.matches || glide || mode !== "hall" || t !== 0 || now - lastInput < 3000) return;
    breathed = true;
    breath = { t0: now };
    routeStops[1]?.classList.add("is-next");
    setTimeout(() => routeStops[1]?.classList.remove("is-next"), 1600);
  }
  function stepBreath(now) {
    const k = clamp01((now - breath.t0) / (DUR[4] + DUR[2]));
    t = tAmp * Math.sin(k * Math.PI);
    if (k >= 1) { t = 0; breath = null; }
    apply();
  }

  // ---------- loop ----------
  // One loop only: kicks from inside a frame (a glide step calls apply()) don't
  // start a second one; the frame reschedules itself at the end if needed.
  let dirty = true, raf = 0, last = 0, visible = true, artLast = 0, inFrame = false;
  // The hall never freezes while it can be seen: after 15 s without input the
  // crowd steps at 15 fps and thins out (half the arrivals), and the signs keep
  // playing. It stops only when the page is hidden or the canvas is off screen.
  function frame(now) {
    raf = 0;
    if (!ready || paused) return;
    inFrame = true;
    try { frameBody(now); } finally { inFrame = false; }
    const animate = !reduce.matches && !document.hidden && visible;
    if ((animate && mode !== "inside") || glide || breath || flight || doorFlight || dirty) raf = requestAnimationFrame(frame);
  }
  function rebuild() { staleLayout = false; docks = null; layout(); }
  function frameBody(now) {
    // Back from an app (or a resize while one was open): buffers and layout again.
    if (buffersFreed || staleLayout || !mips.length) rebuild();
    const animate = !reduce.matches && !document.hidden && visible;
    idle = now - lastInput > 15000;
    breathe(now);
    if (glide) stepGlide(now);
    if (breath && !glide) stepBreath(now);
    if (flight) stepFlight(now);
    if (doorFlight) stepDoor(now);
    // Standing still, only the crowd moves: it steps at about 30 fps (as the old
    // figures did), which halves the idle cost on phones. While the camera moves,
    // everything goes at the display's rate.
    const moving = glide || breath || flight || doorFlight;
    const dt = Math.min(0.1, (now - last) / 1000 || 0);
    if (animate && mode !== "inside" && (moving || dt >= (idle ? 1 / 15.5 : 1 / 32))) {
      last = now;
      if (dt > 0) { updateCrowd(dt, now); dirty = true; }
    } else if (!animate) last = now;
    // Sign art plays while its sign can be seen (and keeps playing when idle).
    if (animate && mode === "hall") tickArt(now);
    if (dirty && mode !== "inside") { dirty = false; updateSigns(now); drawScene(now); place(); }
    if (mode === "inside") dirty = false;
    setVeil();
    if (animate && mode !== "inside") budget(now); else bud.last = 0;
  }
  function kick() { if (!raf && !paused && !inFrame) raf = requestAnimationFrame(frame); }
  let veilShown = -1;
  function setVeil() {
    if (!veil) return;
    const v = Math.round(veilA * 1000) / 1000;
    if (v === veilShown) return;
    veilShown = v;
    veil.style.opacity = String(v);
  }

  ["pointermove", "keydown", "wheel", "touchstart"].forEach((ev) => window.addEventListener(ev, () => { lastInput = performance.now(); kick(); }, { passive: true }));
  let lastW = window.innerWidth, rt = 0, staleLayout = false;
  window.addEventListener("resize", () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      if (!ready) return;
      if (paused) { staleLayout = true; return; }
      const r = canvas.getBoundingClientRect();
      if (Math.abs(r.width - W / dpr) < 1 && Math.abs(r.height - H / dpr) < 1) return;
      // Same width, a modest height change (browser bars, a tab strip, a vertical
      // window resize): the buffer follows and the hall is cropped, not stretched;
      // the lens, the horizon and the stops stay put.
      if (Math.abs(window.innerWidth - lastW) < 2 && Math.abs(r.height - H / dpr) < 160 && !buffersFreed) {
        resize(true);
        bloomKey = ""; dirty = true; kick();
        return;
      }
      lastW = window.innerWidth;
      docks = null;
      layout();
      if (flight) stepFlight(performance.now());
    }, 120);
  });
  document.addEventListener("visibilitychange", kick);
  reduce.addEventListener?.("change", () => { drawArt(true); kick(); });
  window.addEventListener("kelvin", () => { recolour(); if (slides[cur]) setDoor(slides[cur]); dirty = true; kick(); });

  // Tabbing to a sign walks you to it.
  document.querySelectorAll(".sign, .portal").forEach((el) => {
    el.addEventListener("focusin", () => {
      if (still()) return;
      const s = Number(el.dataset.stop);
      if (Math.round(t) !== s && (!glide || glide.target !== s)) { pending = 0; walkTo(s, GLIDE, "focus"); }
    });
  });

  // ---------- into a project: swing to its opening and fly into the dark ----------
  // The camera walks on and steps across the hall to stand square to the opening,
  // its gaze held on the opening's centre from early on, so the black hole sits in
  // the middle of the screen and grows; then it dollies straight in, both jambs
  // sweeping past the frame's edges before the black. Leaving is the reverse.
  const projects = projSigns.map((el) => {
    const o = openings.find((p) => p.id === el.id);
    return Object.freeze({ id: el.id, stop: o.stop, side: o.s < 0 ? "left" : "right", url: el.href, title: el.querySelector(".sign-title")?.textContent.trim() || el.id });
  });
  const bez = (a, b, c, d, u) => { const v = 1 - u; return [0, 1].map((i) => v * v * v * a[i] + 3 * v * v * u * b[i] + 3 * v * u * u * c[i] + u * u * u * d[i]); };
  function flightFor(o, from) {
    const s = o.s, zm = o.zm, z0 = from[1], dz = Math.max(0.6, zm - z0);
    const S = [-s * 0.55, zm];           // square to the opening, from across the hall
    const E = [s * (XW + 1.1), zm];      // inside the passage
    const A = [[from[0], z0], [from[0], z0 + 0.55 * dz], [S[0], zm - 0.3 * dz], S];
    // The walk takes a larger share of a longer flight.
    const kA = Math.min(0.62, 0.48 + 0.012 * dz);
    return { o, A, S, E, kA, yaw0: from[2] || 0 };
  }
  // k: 0 at the stop (or wherever the camera was), 1 inside the passage.
  // The turn to the passage is a person turning, never a whip pan: its angular
  // speed rises over 150 ms, holds at most 180°/s and eases off, over at least
  // 650 ms, ending just after the walk does (the gaze stays within about 25° of
  // the opening's centre throughout).
  const YAW_D = 650, YAW_R = 150;
  const trap = (tm) => {
    const u = Math.max(0, Math.min(YAW_D, tm)), v = 1 / (YAW_D - YAW_R);
    if (u < YAW_R) return (0.5 * v * u * u) / YAW_R;
    if (u > YAW_D - YAW_R) { const r = YAW_D - u; return 1 - (0.5 * v * r * r) / YAW_R; }
    return 0.5 * v * YAW_R + v * (u - YAW_R);
  };
  function yawAt(fl, k) {
    const ms = fl.ms || FLY, end = Math.max(YAW_D, fl.kA * ms + 110);
    // A larger turn (from a yaw left over) stretches to keep the same top speed.
    const span = Math.abs((fl.o.s * Math.PI) / 2 - fl.yaw0) / (Math.PI / 2);
    const d = YAW_D * Math.max(1, span);
    return fl.yaw0 + ((fl.o.s * Math.PI) / 2 - fl.yaw0) * trap(((k * ms - (end - d)) * YAW_D) / d);
  }
  function poseAt(fl, k) {
    const s = fl.o.s;
    if (k <= fl.kA) {
      // The walk: eased, ending at rest, square to the opening.
      const [x, z] = bez(...fl.A, ease(k / fl.kA));
      camX = x; zc = z;
    } else {
      // The push: straight in, gathering speed.
      const u = Math.pow((k - fl.kA) / (1 - fl.kA), 1.7);
      camX = fl.S[0] + (fl.E[0] - fl.S[0]) * u; zc = fl.S[1];
    }
    yaw = yawAt(fl, k);
    veilA = smooth(clamp01((s * camX - XW + 0.25) / 1.0));
    flightK = k;
    // Tell the portal the moment an entering flight starts to go dark (once).
    if (fl.dir > 0 && veilA > 0 && !fl.veiled) {
      fl.veiled = true;
      window.dispatchEvent(new CustomEvent("corridor:veil", { detail: { id: fl.o.id, k } }));
    }
  }
  function stepFlight(now) {
    const fl = flight;
    if (fl.rev) {
      // Turned round mid-flight (turnBack): from where it was, back to the stop,
      // leaving at the speed it had and easing out at the sign.
      const r = fl.rev;
      if (r.t0 < 0) r.t0 = now;
      const u = r.ms ? clamp01((now - r.t0) / r.ms) : 1;
      if (r.dA != null) {
        // Late (already in the dark passage): dolly straight back out at the
        // forward speed, then the walk and the turn back in the forward's own time.
        const e = now - r.t0;
        poseAt(fl, e < r.dA ? r.k0 - (r.k0 - fl.kA) * (e / r.dA) : clamp01(fl.kA * (1 - herm((e - r.dA) / r.dB, 1.35, 0))));
      } else poseAt(fl, clamp01(r.k0 * (1 - herm(u, r.m0, 0))));
      if (flightK < 0.4) document.body.classList.remove("is-flying");
      dirty = true;
      if (u >= 1) { flight = null; fl.done(); }
      return;
    }
    if (fl.t0 < 0) fl.t0 = now;
    const p = clamp01((now - fl.t0) / fl.ms);
    poseAt(fl, fl.dir > 0 ? p : 1 - p);
    // Leaving: the route and the dial come back as the camera turns down the hall.
    if (fl.dir < 0 && flightK < 0.4) document.body.classList.remove("is-flying");
    dirty = true;
    if (p >= 1) {
      flight = null;
      fl.done();
    }
  }
  let busy = Promise.resolve(), insideId = null, enterCalled = false;
  let readyResolve;
  const readyP = new Promise((r) => (readyResolve = r));
  const queue = (fn) => (busy = busy.then(() => readyP).then(fn).catch(() => {}));
  function enter(id, opts = {}) {
    enterCalled = true;
    return queue(() => new Promise((resolve) => {
      const o = openings.find((p) => p.id === id);
      if (!o) return resolve();
      if (mode === "inside" && insideId === id) return resolve();
      glide = null; breath = null; pending = 0;
      projector(false);
      const from = mode === "inside" ? null : [camX, zc, yaw];
      const dist = from ? Math.abs(stops[o.stop] - from[1]) / Math.max(1, stops[2] - stops[1]) : 0;
      mode = "entering";
      insideId = id;
      document.body.classList.add("is-flying");
      t = o.stop;
      apply();
      const fl = flightFor(o, from || [camXs[o.stop], stops[o.stop], 0]);
      const finish = () => {
        mode = "inside";
        veilA = 1; setVeil();
        requestAnimationFrame(() => resolve());
      };
      fl.resolveEnter = resolve;
      if (opts.instant || reduce.matches || !from) {
        fl.dir = 1;
        poseAt(fl, 1);
        finish();
        return;
      }
      fl.ms = Math.min(FLY_MAX, FLY + 260 * dist);
      fl.dir = 1; fl.t0 = -1;
      fl.done = finish;
      flight = fl;
      kick();
    }));
  }
  function leave(id, opts = {}) {
    return queue(() => new Promise((resolve) => {
      if (mode !== "inside") return resolve();
      const o = openings.find((p) => p.id === (id || insideId)) || openings.find((p) => p.id === insideId);
      paused = false;
      mode = "leaving";
      t = o.stop;
      const fl = flightFor(o, [camXs[o.stop], stops[o.stop], 0]);
      const finish = () => {
        flight = null;
        mode = "hall";
        insideId = null;
        veilA = 0; setVeil();
        document.body.classList.remove("is-flying");
        t = o.stop;
        apply();
        arrivedAt = performance.now();
        lastInput = arrivedAt;
        atStop(o.stop);
        resolve();
      };
      // While the screen is still black: the buffers and walk cycles come back,
      // the layout is redone, and nobody is left standing where the camera will
      // turn back into the hall (the reverse of the flight must not reveal anyone
      // popping in). The turn starts two frames later, on a settled main thread.
      if (buffersFreed || staleLayout || !mips.length) rebuild();
      for (let i = crowd.length - 1; i >= 0; i--) {
        const p = crowd[i];
        if (Math.abs(p.z - stops[o.stop]) < 3.2 && Math.abs(p.x - camXs[o.stop]) < 1.3) crowd.splice(i, 1);
      }
      if (opts.instant || reduce.matches) { finish(); return; }
      poseAt(fl, 1);
      dirty = true;
      fl.ms = LEAVE; fl.dir = -1; fl.t0 = -1;
      fl.done = finish;
      afterFrames(2, () => { if (mode !== "leaving") return; flight = fl; kick(); });
      kick();
    }));
  }
  // Back while flying in (portal.js): turn the entering flight round from
  // wherever it is, outside the queue, and settle at the sign. Resolves when
  // settled (and resolves the pending enter() then too); null when no entering
  // flight is in the air.
  function turnBack(id, opts = {}) {
    const fl = flight;
    if (mode !== "entering" || !fl || fl.dir <= 0 || fl.rev || (id && fl.o.id !== id)) return null;
    return new Promise((resolve) => {
      const o = fl.o, now = performance.now();
      const k0 = clamp01(fl.t0 < 0 ? 0 : (now - fl.t0) / fl.ms);
      mode = "leaving";
      fl.dir = -1;
      fl.done = () => {
        flight = null;
        mode = "hall";
        insideId = null;
        veilA = 0; setVeil();
        document.body.classList.remove("is-flying");
        t = o.stop;
        apply();
        arrivedAt = performance.now();
        lastInput = arrivedAt;
        atStop(o.stop);
        fl.resolveEnter?.();
        resolve();
      };
      if (opts.instant || reduce.matches || k0 <= 0.001) { poseAt(fl, 0); fl.done(); return; }
      // It was moving forward at 1/ms of k per ms: it carries on a moment, then comes back.
      // (1.9x the time it took to get there, so the turn back stays under 180°/s.)
      // Late, past the walk (the screen already dark): no carry-on into the black;
      // the dolly out at forward speed, the turn at no more than 180°/s.
      if (k0 > fl.kA + 0.01) {
        const dA = (k0 - fl.kA) * fl.ms, dB = 1.35 * fl.kA * fl.ms;
        fl.rev = { k0, t0: -1, ms: dA + dB, dA, dB };
      } else {
        const ms = Math.max(500, 1.9 * k0 * fl.ms);
        fl.rev = { k0, t0: -1, ms, m0: Math.max(-1.5, -(ms / fl.ms) / k0) };
      }
      dirty = true; kick();
    });
  }
  function pause() {
    paused = true;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    clearTimeout(tickTimer);
    projector(false);
    // Behind an open app (black), give back the offscreen buffers and the crowd's atlases.
    if (mode === "inside") freeBuffers();
  }
  function resume() {
    if (!paused) return;
    paused = false;
    lastInput = performance.now();
    dirty = true;
    kick();
    if (mode === "hall" && Math.round(t) === 3 && !glide) projector(true);
  }

  // Plain activation of a project sign asks the portal to open it; a modified
  // click (new tab, new window) keeps the sign's real link to the subdomain.
  // A tap or click on a sign you aren't standing at walks you to it (what you can
  // see is what you can reach); there, the next one opens it. Keyboard activation
  // opens at once (focus has already walked you there).
  projSigns.forEach((el) => el.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (still()) return;
    const s = Number(el.dataset.stop);
    // (A press focuses the sign, and the focus walks there: instantly under reduced
    // motion. So a pointer click opens only once you have stood there 250 ms, the
    // entryway's gate: the first tap on a far sign always just walks.)
    if (e.detail !== 0 && (glide || Math.round(t) !== s || performance.now() - arrivedAt < 250)) {
      if (!glide || glide.target !== s) { pending = 0; walkTo(s, GLIDE + Math.abs(s - t) * DUR[2], "click"); }
      return;
    }
    // Offline the app can't load: the sign's tab flickers and you stay (as the door does).
    if (navigator.onLine === false) { refuse(el); return; }
    enterCalled = false;
    const ev = new CustomEvent("corridor:select", { detail: { id: el.id }, cancelable: true });
    window.dispatchEvent(ev);
    // Nobody took it (the portal didn't load): the sign is still a link.
    if (!enterCalled && !ev.defaultPrevented) location.href = el.href;
  }));

  // stats(): the crowd and its budget, for tests.
  const stats = () => ({ signs: signs.map((el) => ({ id: el.id, bottom: +(el._y - (el._hw / 2) * Math.cos(el._tilt)).toFixed(3), eye: EYE, readPx: Math.round(el._base * el._sRead) })), crowd: crowd.length, fore: foreN, foreShown: foreOn, queued: later.length, max: crowdMax, cap: crowdCap, floor: crowdFloor, sizeK: +sizeK.toFixed(2), front1: +FRONT1.toFixed(2), frontNow: crowd.filter((p) => { const v = camv(p.x, YF, p.z - zc); return v[2] > 0.35 && v[2] < FRONT1 && Math.abs(v[0] / v[2]) < (W / 2) / f + 0.15; }).length, visible: crowd.filter((p) => { const v = camv(p.x, YF, p.z - zc); return v[2] > 0.9 && v[2] < 30 && Math.abs(v[0] / v[2]) < (W / 2) / f && presence(p.x, p.z, v[2], Math.abs(v[0] / v[2])) > 0.3; }).length });
  // Tests only: a page that defines window.__corridorTest (an object) before this
  // script runs can stage people (occlusion checks). Nothing else reads it.
  if (window.__corridorTest && typeof window.__corridorTest === "object") {
    Object.assign(window.__corridorTest, {
      stage(list) {
        crowd.length = 0; later.length = 0; crowdMax = crowdCap = crowdFloor = list.length; streams.clear(); nextSpawn = Infinity;
        for (const q of list) {
          const z = q.rel != null ? zc + q.rel : q.z;
          const pp = person([[q.x, z], [q.x + (q.dx || 0.001), z + (q.dz || 0)]], 9);
          Object.assign(pp, { v: q.v ?? 0.0005, h: q.h ?? 1.8, wf: 1, ph: 0, vis: 1, svis: 1, hx: q.hx ?? 0, hz: q.hz ?? -1, staged: true });
          seedTrail(pp); crowd.push(pp);
        }
        dirty = true; kick();
      },
      // Everyone in the hall, in world metres (crowd checks).
      people: () => crowd.map((p) => ({ x: +p.x.toFixed(2), z: +(p.z - DOOR_Z).toFixed(2), hz: +p.hz.toFixed(2), v: +p.v.toFixed(2), vis: +p.vis.toFixed(2), svis: +p.svis.toFixed(2), nf: +(p.nf ?? 1).toFixed(2), cz: +camv(p.x, YF, p.z - zc)[2].toFixed(2), wi: p.wi, n: p.wp.length, jamb: !!p.jamb, end: p.wp[p.wp.length - 1].map((q) => +q.toFixed(2)), wp: p.wp.map((q) => [+q[0].toFixed(2), +(q[1] - DOOR_Z).toFixed(2)]), lane: p.wp.lane })),
      // The camera and the mode (motion checks).
      pose: () => ({ t, zc, camX, yaw, mode, door: !!doorFlight, veil: veilA, glide: !!glide, pops: popN, cam: cam.lvl, camLit: flashEl?.parentElement?.style.getPropertyValue("--cam-lit") || "" }),
      // A staged person's core on screen (CSS px): [x0, y0, x1, y1], and their depth.
      rect(i) {
        const pp = crowd[i]; if (!pp) return null;
        const v = camv(pp.x, YF, pp.z - zc), u = (f * pp.h) / 103 / v[2], sx = cx + (f * v[0]) / v[2], sy = cy - (f * YF) / v[2];
        return { r: [(sx - 22 * u) / dpr, (sy - 104 * u) / dpr, (sx + 22 * u) / dpr, sy / dpr], z: v[2], zc };
      },
    });
  }
  window.corridor = Object.freeze({ projects: Object.freeze(projects), enter, leave, turnBack, pause, resume, ready: readyP, stats });

  // ---------- into the photographs ----------
  // A match cut: the camera walks into the black entryway and up to the slide,
  // which stays lit until it fills the screen; then a short fade to black, and
  // the archive opens facing the same photograph out of the same black.
  // The entryway takes a tap from anywhere in the hall: from afar the first tap
  // walks you there, and at the entryway (once you've arrived) it goes through.
  // Whether it is live is decided here, at the tap, not by pointer-events (which
  // only change on a drawn frame: under reduced motion nothing is drawn after
  // the arrival, and the entryway never came alive).
  portal?.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (still()) return;
    if (doorLive()) { enterDoor(); return; }
    if (Math.round(t) !== 3 && (!glide || glide.target !== 3)) { pending = 0; walkTo(3, GLIDE + Math.abs(3 - t) * DUR[2], e.detail === 0 ? "key" : "click"); }
  });
  // Offline the archive can't load: the plate flickers and you stay in the hall.
  function refuse(el) {
    if (!el) return;
    el.classList.remove("is-refused");
    void el.offsetWidth;
    el.classList.add("is-refused");
    clearTimeout(el._refT);
    el._refT = setTimeout(() => el.classList.remove("is-refused"), 900);
  }
  const refuseDoor = () => refuse(portal);
  // The framing the archive opens on (motion M1): which part of the photograph
  // fills the screen at the end of the push-in (or, without the push, the whole
  // slide window), in fractions of the image, with its focus. The archive starts
  // its first frame there and un-crops.
  function doorFrame(s, r) {
    const vw = W / dpr, vh = H / dpr, fCss = f / dpr, cxC = cx / dpr, cyC = cy / dpr;
    let u0 = 0, u1 = 1, v0 = 0, v1 = 1;
    if (r) {
      const L = cxC - (fCss * WIN_W) / 2 / r, R = cxC + (fCss * WIN_W) / 2 / r;
      const T = cyC - (fCss * (WIN_Y0 + WIN_H)) / r, B = cyC - (fCss * WIN_Y0) / r;
      u0 = clamp01(-L / (R - L)); u1 = clamp01((vw - L) / (R - L)); v0 = clamp01(-T / (B - T)); v1 = clamp01((vh - T) / (B - T));
    }
    const ar = (s.p.w || 3) / (s.p.h || 2), wr = 124 / 190, r4 = (v) => +v.toFixed(4);
    let crop;
    if (ar > wr) { const k = wr / ar, x0 = (1 - k) * s.fx; crop = [x0 + u0 * k, v0, x0 + u1 * k, v1]; }
    else { const k = ar / wr, y0 = (1 - k) * s.fy; crop = [u0, y0 + v0 * k, u1, y0 + v1 * k]; }
    return JSON.stringify({ id: s.id, crop: crop.map(r4), focus: [r4(s.fx), r4(s.fy)] });
  }
  // s0: how fast the push sets off (the slope of its ease): a tap starts it at
  // once (the plate lights on the press), a walk from the route runs on into it.
  function enterDoor(s0 = 0.35) {
    if (doorFlight || mode !== "hall") return false;
    if (navigator.onLine === false) { refuseDoor(); return false; }
    const s = slides[cur];
    const WZ = DOOR_Z + WIN_Z, r0 = Math.max(0.06, WZ - zc), r1 = Math.min(r0, Math.max(0.05, fillDist()));
    try {
      sessionStorage.setItem("sd-door", "1"); sessionStorage.setItem("sd-door-at", String(Date.now()));
      if (s?.id) { sessionStorage.setItem("sd-door-photo", s.id); sessionStorage.setItem("sd-door-frame", doorFrame(s, reduce.matches ? 0 : r1)); }
    } catch (err) {}
    // Back from the archive with the browser's Back: you're standing at the entryway.
    hashFor(3);
    if (reduce.matches) { location.href = portal.href; return true; }
    pending = 0;
    glide = null;
    projector(false);
    // The slide at full size for the push-in (decoded while you stood here).
    useHi();
    // The zoom is even (the distance to the slide shrinks geometrically), so the
    // slide grows steadily and fills the screen before the fade begins.
    doorFlight = { WZ, r0, r1, x0: camX, t0: -1, s0: fin(s0) ? s0 : 0.35 };
    document.body.classList.add("is-entering");
    kick();
    return true;
  }
  // Close enough that the slide covers the whole screen.
  function fillDist() {
    const vw = W / dpr, vh = H / dpr, fCss = f / dpr, cxC = cx / dpr, cyC = cy / dpr;
    return 0.85 * Math.min(
      (fCss * WIN_W / 2) / Math.max(1, cxC, vw - cxC),
      (fCss * (WIN_Y0 + WIN_H)) / Math.max(1, cyC),
      (fCss * -WIN_Y0) / Math.max(1, vh - cyC));
  }
  // Back from the photographs: the page opens on black facing the slide, the black
  // lifts, the camera backs out of the entryway (the reverse of the walk in), and
  // then walks on to the stop the link asked for.
  function backOut(target) {
    const WZ = DOOR_Z + WIN_Z, r0 = Math.max(0.06, WZ - stops[3]), r1 = Math.min(r0, Math.max(0.05, fillDist()));
    t = 3;
    doorFlight = { WZ, r0, r1, x0: 0, t0: -1, back: true, target };
    zc = WZ - r1; camX = 0; yaw = 0;
    veilA = 1; setVeil();
    document.body.classList.add("is-entering");
    dirty = true; kick();
  }
  function stepBack(now, d) {
    // Hold the black until the slide is up at the archive's size (-m, which the
    // archive just had on screen, so it is usually cached): it lifts onto a sharp
    // photograph, never onto a soft one that sharpens. At most 0.9 s.
    if (d.t0 < 0) d.t0 = now;
    if (!d.lifting) {
      if (!hi && slides.length) prefetchHi();
      if (!(slideUp && (!hi || hi.ok)) && now - d.t0 < 900) return;
      useHi();
      d.lifting = true; d.t0 = now;
    }
    const e = now - d.t0;
    veilA = 1 - smooth(clamp01(e / DUR[2]));
    const k = clamp01((e - DUR[2] * 0.5) / ENTER);
    // Walking on to another stop, the back-out doesn't stop at the entryway: it
    // ends moving at the speed the walk leaves with (slope m1).
    if (d.m1 == null) {
      const L = Math.log(Math.max(1.0001, d.r0 / d.r1)), span = Math.abs(3 - d.target);
      // The walk leaves at slope 1 (its own average speed): m/ms along the hall.
      const vz = span ? ((stops[3] - stops[2]) * span) / (GLIDE + span * DUR[2]) : 0;
      d.m1 = d.target === 3 ? 0 : Math.max(0, Math.min(1.5, (vz * ENTER) / (d.r0 * L)));
      d.walkM0 = d.m1 ? (d.m1 * d.r0 * L) / ENTER / Math.max(1e-6, vz) : 0;
    }
    zc = d.WZ - d.r0 * Math.pow(d.r1 / d.r0, 1 - herm(k, 0, d.m1));
    camX = 0; yaw = 0;
    // The route, the dial and the signs come in once, as the camera backs out.
    if (k > 0.45 && !d.shown) { d.shown = true; document.documentElement.classList.add("is-back"); document.body.classList.remove("is-entering"); }
    dirty = true;
    if (k >= 1) {
      doorFlight = null;
      t = 3; apply();
      arrivedAt = now;
      setTimeout(() => document.documentElement.classList.remove("from-photos", "is-back"), 900);
      // (The walk takes this same frame: no held pose between the back-out and the walk.)
      if (d.target !== 3) { walkTo(d.target, GLIDE + Math.abs(3 - d.target) * DUR[2], "hash", d.m1 ? { m0: Math.min(1.5, d.walkM0), t0: d.t0 + DUR[2] * 0.5 + ENTER } : {}); if (glide) stepGlide(now); }
      // Staying at the entryway: the projector carries on from the photograph you came back with.
      else afterFrames(2, () => { hashFor(3); atStop(3, true); });
    }
  }
  // Back during the push-in: the camera comes back out to the entryway and
  // the archive isn't opened (whether the browser stays or goes back).
  function cancelDoor() {
    const d = doorFlight;
    if (!d || d.back || d.gone || d.rev) return false;
    const now = performance.now();
    const e = d.t0 < 0 ? 0 : herm(clamp01((now - d.t0) / ENTER), d.s0 || 0, 0);
    d.rev = { t0: now, e0: e, ms: Math.max(DUR[2] + 120, ENTER * e), v0: veilA };
    document.body.classList.remove("is-entering");
    try { ["sd-door", "sd-door-at", "sd-door-photo", "sd-door-frame"].forEach((k) => sessionStorage.removeItem(k)); } catch (err) {}
    kick();
    return true;
  }
  window.navigation?.addEventListener?.("navigate", (e) => { if (e.navigationType === "traverse") cancelDoor(); });
  window.addEventListener("popstate", cancelDoor);
  function stepDoor(now) {
    const d = doorFlight;
    if (d.back) { stepBack(now, d); return; }
    if (d.rev) {
      const u = clamp01((now - d.rev.t0) / d.rev.ms), e = d.rev.e0 * (1 - smooth(u));
      zc = d.WZ - d.r0 * Math.pow(d.r1 / d.r0, e);
      camX = d.x0 * (1 - e); yaw = 0;
      veilA = d.rev.v0 * (1 - smooth(clamp01(u * 3)));
      dirty = true;
      if (u >= 1) { doorFlight = null; veilA = 0; t = 3; apply(); arrivedAt = now; hashFor(3); atStop(3, true); }
      return;
    }
    if (d.t0 < 0) d.t0 = now;
    const k = clamp01((now - d.t0) / ENTER), e = herm(k, d.s0 || 0, 0);
    zc = d.WZ - d.r0 * Math.pow(d.r1 / d.r0, e);
    camX = d.x0 * (1 - e);
    yaw = 0;
    veilA = smooth(clamp01((now - d.t0 - ENTER) / DUR[2]));
    dirty = true;
    if (now - d.t0 >= ENTER + DUR[2] && !d.gone) {
      d.gone = true;
      // Gone offline on the way in: back out of the black instead of onto an error page.
      if (navigator.onLine === false) { doorFlight = null; backOut(3); refuseDoor(); return; }
      location.href = portal.href;
    }
  }
  window.addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    try { ["sd-door", "sd-door-at", "sd-door-photo", "sd-door-frame"].forEach((k) => sessionStorage.removeItem(k)); } catch (err) {}
    if (hi?.img.isConnected) hi.img.remove();
    dropHi();
    doorFlight = null;
    veilA = 0;
    document.body.classList.remove("is-entering");
    arrivedAt = performance.now();
    apply();
    setVeil();
    atStop(Math.round(t));
  });

  // ---------- sign art: small canvases, not hundreds of nodes ----------
  // Each plays only while its sign (or the entryway's plate) can be seen in the
  // hall, and redraws only when something in it changes. They are canvases inside
  // the transformed signs, so nothing animates the sign's own layer. Reduced
  // motion: still frames (the globe at a fixed longitude, the meter at a mid
  // level, the flash window lit and steady).
  let ink = [140, 210, 255], screenInk = [6, 12, 16];
  function readInk() {
    const cs = getComputedStyle(document.documentElement);
    const rgbOf = (name) => cs.getPropertyValue(name).trim().split(/[\s,/]+/).map(Number).slice(0, 3);
    const v = rgbOf("--light-rgb"), sc = rgbOf("--screen-rgb");
    if (v.length >= 3 && v.every(fin)) ink = v;
    if (sc.length >= 3 && sc.every(fin)) screenInk = sc;
    // The lightboxes dim toward the far wall's tone with distance (never see-through).
    signsEl?.style.setProperty("--wall-rgb", (C.wallFar || [150, 160, 156]).join(" "));
  }
  // A dot-matrix globe that turns (a full turn in 24 s). Land is a bitmap of
  // 8-degree cells (land where at least 30% of the cell is, from Natural Earth's
  // public-domain 1:50m countries): north at the top, 80N..88N first, columns
  // from 180W. Coarse on purpose (it's a sign, not an atlas), but the continents
  // read; dots dim toward the limb.
  const LAND = [
    "............##..####.........................",
    ".......######.######....#........####........",
    "#.#############.####....#####################",
    "..#########..##.#......#####################.",
    "......##########.....###################..#..",
    ".......########.......##################.....",
    ".......######........###.###############.....",
    "........###.#........#################.......",
    ".........###........##########.######........",
    "...........#.##.....#########...#..#.........",
    "............####.....########......###.......",
    "............######......####.......###.##....",
    ".............#####......####..........###....",
    ".............#####......###.#........####....",
    ".............####.......###..........#####...",
    ".............###.....................#..#....",
    ".............##..............................",
    ".............#...............................",
    ".............................................",
    "..............#............####.##########...",
    "...############...#########################..",
  ];
  const isLand = (lon, lat) => LAND[Math.round((80 - lat) / 8)]?.[Math.round((lon + 180) / 8)] === "#";
  const globeC = document.querySelector("canvas.art-globe"), G = globeC?.getContext("2d");
  const barsC = document.querySelector("canvas.art-bars"), B = barsC?.getContext("2d");
  const camC = document.querySelector("canvas.art-cam"), K = camC?.getContext("2d");
  const flashEl = document.querySelector(".portal-flash");
  const dots = [];
  // Each row's dots are spaced as far apart as at the equator (fewer toward the
  // poles), so the tilted north cap reads as globe, not as concentric stripes.
  for (let lat = -80; lat <= 80; lat += 8) {
    const n = Math.max(6, Math.round(45 * Math.cos((lat * Math.PI) / 180))), step = 360 / n;
    for (let i = 0; i < n; i++) { const lon = -180 + i * step; dots.push({ lat: (lat * Math.PI) / 180, lon: (lon * Math.PI) / 180, land: isLand(lon, lat) }); }
  }
  const SPIN = 0.26, SHADES = 5;
  let spin = 2.2, globeLast = 0;
  function drawGlobe() {
    if (!G) return;
    const tilt = 0.32, ct = Math.cos(tilt), st = Math.sin(tilt);
    G.clearRect(0, 0, 220, 220);
    // Dots in a few depth bands (one fill each): the limb at 0.35, the centre at 1.
    const sea = [], land = [];
    for (let i = 0; i < SHADES; i++) { sea.push(new Path2D()); land.push(new Path2D()); }
    for (const d of dots) {
      const lon = d.lon + spin, cl = Math.cos(d.lat);
      const x = cl * Math.sin(lon), y = Math.sin(d.lat), z = cl * Math.cos(lon);
      const y2 = y * ct - z * st, z2 = y * st + z * ct;
      if (z2 < 0) continue;
      const px = 110 + x * 96, py = 110 - y2 * 96, band = Math.min(SHADES - 1, Math.floor(z2 * SHADES));
      const p = (d.land ? land : sea)[band], r = 2.4 + 0.9 * z2;
      p.moveTo(px + r, py); p.arc(px, py, r, 0, Math.PI * 2);
    }
    for (let i = 0; i < SHADES; i++) {
      const k = 0.35 + 0.65 * ((i + 0.5) / SHADES);
      G.fillStyle = rgba(ink, 0.12 * k); G.fill(sea[i]);
      G.fillStyle = rgba(ink, k); G.fill(land[i]);
    }
    G.strokeStyle = rgba(ink, 0.25); G.lineWidth = 1;
    G.beginPath(); G.arc(110, 110, 98, 0, Math.PI * 2); G.stroke();
  }
  // An LED level meter: 9 columns of 12 segments that light level by level as a
  // beat comes in (one segment every 40 ms), fall back slower, and leave a peak
  // cap that holds, then drops. Stepped at 25 Hz.
  const EQ_N = 9, EQ_S = 12, EQ_STEP = 40, EQ_BEAT = 480;
  const eq = { lv: new Array(EQ_N).fill(0), tg: new Array(EQ_N).fill(0), pk: new Array(EQ_N).fill(0), hold: new Array(EQ_N).fill(0), at: 0, t0: 0, beat: 0, beatAt: 0, n: 0, seen: 0, big: false };
  const STILL_EQ = [8, 10, 9, 7, 8, 6, 5, 6, 4];
  function eqTargets(strong) {
    const t = eq.beat;
    for (let i = 0; i < EQ_N; i++) {
      // A spectrum's shape (more in the lows), slow drifting noise, a kick in the low columns.
      const base = 0.7 - 0.035 * i;
      const drift = 0.16 * Math.sin(t * 0.83 + i * 1.7) + 0.12 * Math.sin(t * 0.37 + i * 0.9 + 2) + (rand() - 0.5) * 0.22;
      const kick = i < 3 ? (strong ? 0.3 : 0.12) * (1 - i / 3) : 0;
      eq.tg[i] = Math.max(1, Math.min(EQ_S, Math.round((base + drift + kick) * EQ_S)));
    }
  }
  function stepEq(now) {
    // Coming into view after a while away: empty, then the columns fill bottom-up,
    // 35 ms apart from left to right.
    if (!eq.seen || now - eq.seen > 1500) {
      eq.lv.fill(0); eq.pk.fill(0); eq.hold.fill(0);
      eq.t0 = eq.at = now; eq.beatAt = now; eq.beat = 0; eq.n = 0;
    }
    eq.seen = now;
    let changed = false;
    // At most a second's worth of steps (a long frame never replays minutes).
    if (now - eq.at > 1000) eq.at = now - 1000;
    while (now - eq.at >= EQ_STEP) {
      eq.at += EQ_STEP; eq.n++;
      const tt = eq.at;
      if (tt >= eq.beatAt) { eqTargets(eq.beat % 2 === 0); eq.beat++; eq.beatAt += EQ_BEAT; }
      // Half a beat in, the struck level dies away toward a sustain.
      if (tt >= eq.beatAt - EQ_BEAT / 2 && tt < eq.beatAt - EQ_BEAT / 2 + EQ_STEP) for (let i = 0; i < EQ_N; i++) eq.tg[i] = Math.max(1, Math.round(eq.tg[i] * 0.55));
      for (let i = 0; i < EQ_N; i++) {
        if (tt < eq.t0 + i * 35) continue;
        if (eq.lv[i] < eq.tg[i]) { eq.lv[i]++; changed = true; }
        else if (eq.lv[i] > eq.tg[i] && eq.n % 2 === 0) { eq.lv[i]--; changed = true; }
        if (eq.lv[i] >= eq.pk[i]) { if (eq.pk[i] !== eq.lv[i]) changed = true; eq.pk[i] = eq.lv[i]; eq.hold[i] = tt + 360; }
        else if (tt >= eq.hold[i] && eq.n % 3 === 0) { eq.pk[i]--; changed = true; }
      }
    }
    if (changed) drawBars();
  }
  function drawBars(lv = eq.lv, pk = eq.pk) {
    if (!B) return;
    B.clearRect(0, 0, 220, 220);
    const off = new Path2D(), on = new Path2D(), top = new Path2D(), caps = new Path2D();
    for (let i = 0; i < EQ_N; i++) {
      const x = 9 + i * 23;
      for (let j = 0; j < EQ_S; j++) {
        const y = 205 - (j + 1) * 13 - j * 3;
        (j < lv[i] - 1 ? on : j === lv[i] - 1 ? top : off).rect(x, y, 18, 13);
      }
      // The peak cap: a thin bar that holds above the level.
      if (pk[i] > lv[i]) { const j = pk[i] - 1, y = 205 - (j + 1) * 13 - j * 3; caps.rect(x, y, 18, 4); }
    }
    B.fillStyle = rgba(ink, 0.1); B.fill(off);
    B.fillStyle = rgba(ink, 0.85); B.fill(on);
    B.fillStyle = rgba(ink, 1); B.fill(top); B.fill(caps);
  }
  // A small camera on the entryway's plate whose flash blinks now and then: a
  // pre-flash, a beat, the flash, and a glow that dies on the plate (never on the
  // photograph). About one blink every four seconds.
  const cam = { next: 0, t0: -1, lvl: -1, glow: -1 };
  function drawCam(lvl) {
    if (!K) return;
    const S = camC.width / 24, small = phone;
    K.setTransform(1, 0, 0, 1, 0, 0);
    K.clearRect(0, 0, camC.width, camC.height);
    K.setTransform(S, 0, 0, S, 0, 0);
    const rr = (x, y, w, h, r) => { K.beginPath(); K.moveTo(x + r, y); K.arcTo(x + w, y, x + w, y + h, r); K.arcTo(x + w, y + h, x, y + h, r); K.arcTo(x, y + h, x, y, r); K.arcTo(x, y, x + w, y, r); K.closePath(); };
    K.fillStyle = rgba(ink, 0.85);
    rr(2, 7, 20, 13, 1.5); K.fill();
    K.fillRect(4, 4, 7, 3.2);
    if (!small) K.fillRect(17, 5.4, 3, 1.8);
    // The lens: a dark ring, the barrel, a dark core.
    K.fillStyle = rgba(screenInk); K.beginPath(); K.arc(12, 13.5, 5.4, 0, Math.PI * 2); K.fill();
    K.fillStyle = rgba(ink, 1); K.beginPath(); K.arc(12, 13.5, 4.6, 0, Math.PI * 2); K.fill();
    K.fillStyle = rgba(screenInk); K.beginPath(); K.arc(12, 13.5, 2.6, 0, Math.PI * 2); K.fill();
    // The flash window (6 x 3.4 of 24 units, so it reads at a glance): dark glass, lit by the flash.
    // At the flash's peak the window burns at --light itself (6 x 3.5 units).
    K.fillStyle = rgba(screenInk); K.fillRect(15.7, 7.75, 6, 3.5);
    if (lvl > 0) { K.fillStyle = lvl >= 1 ? rgba(ink) : rgba(mix(ink, [255, 255, 255], 0.3), lvl); K.fillRect(15.7, 7.75, 6, 3.5); }
  }
  // Pre-flash 50 ms, 110 ms dark, the flash 140 ms, and a glow dying over 420 ms.
  // Each phase is drawn for at least one frame (a slow frame never skips the
  // flash): a phase that would be jumped over is entered late instead.
  const CAM_PH = [0, 50, 160, 300, 580];
  function stepCam(now) {
    if (!cam.next) cam.next = now + 900 + rand() * 900;
    let lvl = 0, glow = 0;
    if (now >= cam.next) {
      if (cam.t0 < 0) { cam.t0 = now; cam.ph = 0; }
      let e = now - cam.t0, ph = 0;
      while (ph < 4 && e >= CAM_PH[ph + 1]) ph++;
      if (ph > cam.ph + 1) { ph = cam.ph + 1; cam.t0 = now - CAM_PH[ph]; e = CAM_PH[ph]; }
      cam.ph = ph;
      lvl = ph === 0 ? 0.6 : ph === 2 ? 1 : 0;
      glow = e >= 160 && e < 580 ? Math.ceil(9 * (1 - (e - 160) / 420)) / 10 : 0;
      if (ph >= 4) { cam.t0 = -1; cam.next = now + 3600 + rand() * 1200; }
    }
    if (lvl !== cam.lvl) { cam.lvl = lvl; drawCam(lvl); }
    if (glow !== cam.glow) {
      cam.glow = glow;
      flashEl?.style.setProperty("opacity", String(glow));
      // The flash lights the whole camera cell too, and it dies with the glow.
      flashEl?.parentElement?.style.setProperty("--cam-lit", (0.35 * Math.min(1, glow / 0.9)).toFixed(3));
    }
  }
  // Whether a sign is in view, lit and (nearly) on screen.
  const inView = (el) => {
    if (!el || (el._o ?? 0) <= 0.2 || !el._q) return false;
    const xs = el._q.map((p) => p[0]), ys = el._q.map((p) => p[1]);
    return Math.max(...xs) > 0 && Math.min(...xs) < W / dpr && Math.max(...ys) > 0 && Math.min(...ys) < H / dpr;
  };
  function tickArt(now) {
    if (inView(signs[1]) && now - globeLast >= 66) {
      spin += Math.min(0.2, (now - (globeLast || now)) / 1000) * SPIN;
      globeLast = now;
      drawGlobe();
    } else if (!inView(signs[1])) globeLast = 0;
    if (inView(signs[2])) {
      // The meter fills from empty as you come up to it: it restarts when the sign
      // first grows past 0.55 of its reading size (seen from afar it just plays).
      const rs = signs[2]._s / (signs[2]._sRead || 1);
      if (rs >= 0.55 && !eq.big) { eq.big = true; eq.seen = 0; } else if (rs < 0.45) eq.big = false;
      stepEq(now);
    }
    if (portal && Number(portal._pl) > 0.2 && portal._op !== "0") stepCam(now);
    else if (cam.glow > 0) { cam.glow = 0; flashEl?.style.setProperty("opacity", "0"); flashEl?.parentElement?.style.setProperty("--cam-lit", "0"); }
  }
  function drawArt() {
    readInk();
    if (reduce.matches) {
      drawGlobe(); drawBars(STILL_EQ, STILL_EQ); drawCam(1);
      flashEl?.style.setProperty("opacity", "0");
      return;
    }
    drawGlobe(); drawBars(); drawCam(cam.lvl > 0 ? cam.lvl : 0);
  }

  // ---------- photographs in the entryway: a slide projector ----------
  const win = document.querySelector(".portal-window");
  const countEl = document.querySelector(".portal-count");
  let slides = [], cur = 0, want = 0, reflFor = null, reflCanvas = null, reflTmp = null, doorPx = 600;
  const saturate = (c, k) => { const m = (c[0] + c[1] + c[2]) / 3; return c.map((v) => Math.max(0, Math.min(255, Math.round(m + (v - m) * k)))); };
  function setDoor(s) {
    doorTint = s.tint;
    // The halo is the slide's own light: half the room's camera, half the photo's accent.
    const halo = mix(M.shoot(s.tint.map((v) => Math.min(255, v * 0.65 + 90))), saturate(s.accent, 1.4), 0.5);
    portal?.style.setProperty("--door-rgb", halo.join(" "));
  }
  // The slide, flipped, squashed and blurred, for the floor (cached per slide).
  function slideReflection() {
    const s = slides[cur];
    if (!s || !s.img.complete || !s.img.naturalWidth) return null;
    if (reflFor === s) return reflCanvas;
    try {
      const c = reflCanvas || document.createElement("canvas");
      c.width = 62; c.height = 48;
      const g = c.getContext("2d");
      const iw = s.img.naturalWidth, ih = s.img.naturalHeight, ar = 124 / 190;
      let sw = iw, sh = ih;
      if (iw / ih > ar) sw = ih * ar; else sh = iw / ar;
      const sx = (iw - sw) * s.fx, sy = (ih - sh) * s.fy;
      const flip = reflTmp || (reflTmp = document.createElement("canvas"));
      flip.width = 62; flip.height = 48;
      const fg = flip.getContext("2d");
      fg.setTransform(1, 0, 0, -1, 0, 48);
      fg.drawImage(s.img, sx, sy, sw, sh, 0, 0, 62, 48);
      g.clearRect(0, 0, 62, 48);
      blurInto(g, flip, 2);
      // Fade with distance from the slide.
      g.globalCompositeOperation = "destination-in";
      const lg = g.createLinearGradient(0, 0, 0, 48);
      lg.addColorStop(0, "rgba(0,0,0,1)"); lg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = lg; g.fillRect(0, 0, 62, 48);
      g.globalCompositeOperation = "source-over";
      reflCanvas = c; reflFor = s;
      return c;
    } catch (err) { return null; }
  }
  // Slides load only when needed: the cover at once, the next one while the
  // current one is up, and at a size the slide needs on this screen.
  // At most three hold a bitmap (previous, current, next).
  const pick = (p) => {
    const ar = (p.w || 3) / (p.h || 2), wr = 124 / 190;
    // Long edge on screen, in device pixels, with object-fit: cover in the window.
    const long = ar >= wr ? (doorPx / wr) * Math.max(ar, 1) : doorPx / ar;
    for (const [k, px] of [["s", 480], ["m", 1400]]) if (p.src[k] && long <= px * 1.15) return p.src[k];
    return p.src.l || p.src.m || p.src.s;
  };
  function load(s) {
    if (!s || s.img.getAttribute("src")) return;
    s.img.src = pick(s.p);
  }
  function release() {
    const n = slides.length;
    slides.forEach((s, i) => {
      const keep = i === cur || i === (cur + 1) % n || i === (cur - 1 + n) % n || i === 0;
      if (!keep && s.img.getAttribute("src") && !s.img.classList.contains("on")) s.img.removeAttribute("src");
    });
  }
  let swapToken = 0;
  // A slide projector's advance: the next slide is decoded first, then a beat of
  // black (--void, never a flat average colour), then the slide drops in.
  async function showSlide(i, instant) {
    if (!slides.length) return;
    const n = ((i % slides.length) + slides.length) % slides.length;
    const s = slides[n], token = ++swapToken;
    want = n;
    load(s);
    try { await s.img.decode(); } catch (err) { if (!s.img.complete || !s.img.naturalWidth) return; }
    if (token !== swapToken) return;
    const prev = slides[cur];
    cur = n;
    reflFor = null;
    const swap = () => {
      if (prev !== s) prev?.img.classList.remove("on");
      if (hi?.img.isConnected && hi.s !== s) dropHi();
      s.img.classList.add("on");
      win.classList.remove("is-advancing");
      setDoor(s);
      slideUp = true;
      release();
      if (projOn) prefetchHi();
      dirty = true; kick();
    };
    if (instant || prev === s || reduce.matches) swap();
    else { win.classList.add("is-advancing"); setTimeout(() => { if (token === swapToken) swap(); }, 90); }
    if (projOn) load(slides[(n + 1) % slides.length]);
  }
  // The projector runs only while you stand at the entryway, and always starts on the cover.
  let projTimer = 0, projOn = false;
  function projector(on) {
    clearTimeout(projTimer);
    projOn = on && !reduce.matches && slides.length > 1 && !paused;
    if (!projOn) return;
    load(slides[(cur + 1) % slides.length]);
    const tick = () => {
      projTimer = setTimeout(() => {
        if (!projOn) return;
        if (!document.hidden) showSlide(want + 1);
        tick();
      }, 7000);
    };
    tick();
  }
  let prefetched = false;
  function atStop(i, keep) {
    if (!slides.length || doorFlight || mode !== "hall") return;
    if (!keep && (cur !== 0 || want !== 0)) showSlide(0, i !== 3);
    projector(i === 3);
    if (i === 3) { prefetchArchive(); prefetchHi(); } else dropHi();
  }
  // Standing at the entryway, the slide that's up is also fetched and decoded at
  // the archive's size (-m): the push-in ends on a sharp photograph, and the
  // archive's first frame is already in the cache.
  let hi = null;
  function prefetchHi() {
    const s = slides[cur];
    const url = s?.p.src?.m;
    if (!url || (hi && hi.s === s)) return;
    dropHi();
    if (s.img.getAttribute("src") === url) return;
    const img = new Image();
    img.alt = ""; img.decoding = "async"; img.className = "hi";
    img.style.objectPosition = s.img.style.objectPosition;
    img.src = url;
    const h = (hi = { s, img, ok: false });
    img.decode().then(() => { h.ok = true; }, () => {});
  }
  function dropHi() {
    if (hi) { hi.img.remove(); hi.img.removeAttribute("src"); }
    hi = null;
  }
  function useHi() {
    if (!hi || !hi.ok || hi.s !== slides[cur] || hi.img.isConnected) return;
    hi.img.classList.add("on");
    win.append(hi.img);
  }
  // Standing at the entryway, warm the archive's first frames (small sizes): the
  // selection and the photographs that hang near the cover.
  let manifest = [];
  function prefetchArchive() {
    if (prefetched || !manifest.length) return;
    prefetched = true;
    const cover = manifest.find((p) => p.cover) || manifest[0];
    const [x0, y0] = cover.xy || [0.5, 0.5];
    const near = manifest.filter((p) => !p.featured && !p.cover && p.xy)
      .sort((a, b) => Math.hypot(a.xy[0] - x0, a.xy[1] - y0) - Math.hypot(b.xy[0] - x0, b.xy[1] - y0));
    const urls = manifest.filter((p) => p.featured || p.cover).concat(near).slice(0, 40).map((p) => p.src?.s).filter(Boolean);
    const probe = document.createElement("link");
    const viaLink = probe.relList?.supports?.("prefetch");
    const run = () => urls.forEach((u) => {
      if (viaLink) { const l = document.createElement("link"); l.rel = "prefetch"; l.as = "image"; l.href = u; document.head.append(l); }
      else fetch(u, { priority: "low" }).catch(() => {});
    });
    (window.requestIdleCallback || ((fn) => setTimeout(fn, 400)))(run, { timeout: 2000 });
  }
  // The photo's own accent: its most colourful palette entry with some light in it.
  const hexRgb = (h) => { const c = parseInt(String(h).slice(1), 16); return [c >> 16, (c >> 8) & 255, c & 255]; };
  function accentOf(p, tint) {
    let best = tint, score = -1;
    for (const h of p.palette || []) {
      const c = hexRgb(h);
      if (!c.every(fin)) continue;
      const mx = Math.max(...c), mn = Math.min(...c), sc = (mx - mn) * (0.25 + mx / 255);
      if (sc > score) { score = sc; best = c; }
    }
    return mix(tint, best, 0.6);
  }
  fetch("/photos/manifest.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : { photos: [] }))
    .catch(() => ({ photos: [] }))
    .then((data) => {
      const photos = data.photos || [];
      manifest = photos;
      if (countEl && photos.length) countEl.textContent = String(photos.length);
      if (!win || !photos.length) return;
      // The projector runs the hand-ordered selection: cover first, then by seq.
      const bySeq = photos.filter((p) => fin(p.seq)).sort((a, b) => a.seq - b.seq);
      let list = bySeq.length ? bySeq : photos.filter((p) => p.cover).concat(photos.filter((p) => p.featured && !p.cover));
      const cover = list.find((p) => p.cover);
      if (cover && list[0] !== cover) list = [cover, ...list.filter((p) => p !== cover)];
      // Without a selection in the manifest: the newest photographs (from their own capture dates).
      if (!list.length) list = photos.slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 8);
      const makeSlide = (p) => {
        const img = new Image();
        img.alt = "";
        img.decoding = "async";
        const [fx, fy] = Array.isArray(p.focus) && p.focus.every(fin) ? p.focus.map(clamp01) : [0.5, 0.5];
        img.style.objectPosition = `${(fx * 100).toFixed(1)}% ${(fy * 100).toFixed(1)}%`;
        win.append(img);
        const tint = hexRgb(p.avg || "#ffffff");
        return { img, p, id: p.id, fx, fy, tint, accent: accentOf(p, tint) };
      };
      slides = list.map(makeSlide);
      cur = 0; want = 0;
      // Back from the archive: the slide up is the photograph you were looking at
      // there (added to the tray if it isn't one of the selection).
      if (fromPhotos !== null && fromPhoto && !reduce.matches) {
        let i = slides.findIndex((s) => s.id === fromPhoto);
        if (i < 0) { const p = photos.find((q) => q.id === fromPhoto); if (p?.src) { slides.push(makeSlide(p)); i = slides.length - 1; } }
        if (i > 0) cur = want = i;
      }
      setDoor(slides[cur]);
      // The cover is decoded before it goes up; until then the window is dark glass.
      showSlide(cur, true);
      const atDoor = () => ready && !glide && mode === "hall" && Math.round(t) === 3;
      if (atDoor()) { projector(true); prefetchArchive(); prefetchHi(); }
      // Walking toward the entryway: the second slide is on its way.
      const early = () => load(slides[1]);
      (window.requestIdleCallback || ((fn) => setTimeout(fn, 3000)))(early, { timeout: 6000 });
    });

  if ("IntersectionObserver" in window) new IntersectionObserver((e) => { visible = e[0].isIntersecting; kick(); }).observe(canvas);
  recolour();
  // Lay out once the type has settled (fonts, then a frame), so the first
  // placed frame is the right size; signs stay hidden until then.
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    const target = fromPhotos !== null ? HASH_STOP[fromPhotos] ?? fromHash() : null;
    t = target === null || reduce.matches ? fromHash() : 3;
    layout();
    arrivedAt = performance.now();
    if (target !== null && !reduce.matches) backOut(target);
    else {
      document.documentElement.classList.remove("from-photos");
      atStop(Math.round(t));
      // The load fade, once (home.css .signs-in): off again when it has played.
      const root = document.documentElement;
      root.classList.add("signs-in");
      const done = () => root.classList.remove("signs-in");
      document.querySelector(".sign-group")?.addEventListener("animationend", done, { once: true });
      setTimeout(done, DUR[2] + DUR[3] + 400);
    }
    canvas.classList.add("is-ready");
    foreC?.classList.add("is-ready");
    document.body.classList.add("is-placed");
    readyResolve();
    window.dispatchEvent(new Event("corridor:ready"));
    // The portal reads (and clears) the hand-off too; clear it in any case, so a
    // reload doesn't replay the arrival.
    setTimeout(() => { try { sessionStorage.removeItem("sd-from-photos"); sessionStorage.removeItem("sd-from-photos-photo"); sessionStorage.removeItem("sd-from-photos-at"); } catch (err) {} }, 0);
    kick();
  };
  const go = () => requestAnimationFrame(() => requestAnimationFrame(start));
  (document.fonts?.ready || Promise.resolve()).then(go, go);
  setTimeout(go, 2500);
  document.fonts?.addEventListener?.("loadingdone", () => { if (started) { docks = null; layout(); } });
})();
