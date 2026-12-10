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
    figDark: [10, 16, 18], figMid: [40, 46, 50], figLight: [80, 86, 86], figRed: [142, 42, 32], leaf: [40, 70, 52],
  };
  const DIFFUSE = new Set(["ceilNear", "ceilFar", "floorNear", "floorFar", "wallNear", "wallMid", "wallFar", "endWall", "mullBody", "rail", "railHi", "figDark", "figMid", "figLight", "figRed", "leaf", "pane"]);
  const FLUORESCENT = new Set(["ceilNear", "ceilFar", "wallNear", "wallMid", "wallFar", "endWall", "pane"]);
  const SODIUM = [255, 176, 96]; // #ffb060
  // amber: how far past tungsten the dial is (0 at 4300K, 1 from 6500K); the walls go sodium with it.
  let C = {}, warmth = 0, sodium = 0, amber = 0, bloomTint = null, comp = 1;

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
    // Emitters carry the light: the coffers take the room's light colour (they
    // are drawn over the bloom, so the tint never clips to white), and the
    // pools and bloom are pushed toward sodium at the warm end.
    // Brightness dims the emitters too (above +0 they stay put: they are the white point).
    const dimL = (c) => c.map((v) => Math.round(v * Math.min(1, comp)));
    C.opal = dimL(mix(mix([255, 255, 255], light, 0.22), [255, 241, 216], sodium * 0.5));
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
    buildCrowdSprites();
    bloomKey = "";
    readInk();
    drawArt(true);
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
  // fig: the crowd at quarter size (smoothing on the way up is its long-exposure
  // softness); bloom*: the light at quarter size; add: bloom, halation and the
  // floor's mirror summed small, so the frame takes one full-size additive draw.
  let figLayer, fctx, bloomSrc, bctx, bloomA, baCtx, bloomB, bbCtx, bloomH, bhCtx, reflA, raCtx, reflB, rbCtx, addL, adCtx, bloomKey = "";
  // The crowd's layer is half size (soft, but the bodies keep their shape); the light's is quarter size.
  const FS = 0.5, BS = 0.25;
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
    if (keep) {
      f = keep.f * dpr; cx = keep.cx * dpr; cy = Math.min(H * 0.62, Math.max(H * 0.3, keep.cy * dpr));
    } else {
      f = 0.85 * Math.min(W, H);
      cx = W * 0.5;
      // The horizon sits a little below the middle: the hall is tall and the signs
      // hang overhead. Short landscape screens keep it lower still, so the door and
      // its plate fit under the bar.
      cy = H * (phone ? 0.5 : shortLand() ? 0.6 : 0.49);
    }
    allocBuffers();
  }
  function allocBuffers() {
    buffersFreed = false;
    figLayer = mk(W * FS, H * FS); fctx = figLayer.getContext("2d");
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
    for (const c of [canvas, figLayer, bloomSrc, bloomA, bloomB, bloomH, reflA, reflB, addL, ...halves, ...Object.values(sprites)]) if (c) { c.width = 1; c.height = 1; }
    halves.length = 0;
    for (const k of Object.keys(sprites)) delete sprites[k];
  }

  // ---------- the scene ----------
  let doorTint = [255, 255, 255], slideUp = false;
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
    if (holeClip && !inside) {
      if (!quad(ctx, [at(0, YF, 0), at(0, top, 0), at(wm, top, 0), at(wm, YF, 0)])) { ctx.restore(); return; }
      ctx.clip();
    }
    const voidC = mix(BLACK, C.wallFar, fog);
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
            ctx.globalCompositeOperation = "lighter";
            ctx.fillStyle = rgba(C.pane, 0.1 + 0.16 * Math.min(1, Math.max(0, p0) / 10));
            if (quad(ctx, pane)) ctx.fill();
            ctx.globalCompositeOperation = "source-over";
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
      ctx.globalCompositeOperation = "lighter";
      rows((z) => {
        if (z < zn + 0.2) return;
        for (const s of [-1, 1]) {
          const [bx, by, bw, bh] = bbox([[s * XW, YC - 0.95, z - 0.3], [s * XW, YC - 0.1, z - 0.3], [s * XW, YC - 0.1, z + 1.1], [s * XW, YC - 0.95, z + 1.1]], 0.6);
          if (!bw) continue;
          ctx.globalAlpha = Math.min(1, (0.24 + 0.14 * sodium) * comp);
          ctx.drawImage(glow, bx - bw * 0.3, by - bh * 0.1, bw * 1.6, bh * 1.4);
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

    drawCrowd(now);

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
        adCtx.globalAlpha = Math.min(1, 0.55 * comp); adCtx.drawImage(bloomA, 0, 0);
        adCtx.globalAlpha = Math.min(1, (0.3 + 0.1 * sodium) * comp); adCtx.drawImage(bloomB, 0, 0);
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
      ctx.globalCompositeOperation = "lighter";
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(addL, 0, 0, W, H);
      ctx.globalCompositeOperation = "source-over";

      // The lit things themselves, over their own bloom, so their tint never clips.
      drawLights(ctx, end);
      flicker(now);
      drawSignRigs();
    }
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
      // The ceiling channel the hangers drop from.
      ctx.fillStyle = rgba(C.under);
      if (quad(ctx, [[el._x - 0.42 * el._w, YC - 0.05, zt], [el._x + 0.42 * el._w, YC - 0.05, zt], [el._x + 0.42 * el._w, YC, zt], [el._x - 0.42 * el._w, YC, zt]])) ctx.fill();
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

  // ---------- the crowd, in long exposure ----------
  // A transit concourse: people stream out of the far entryway and the side
  // passages, past you and into them again, and every few seconds a small group
  // turns into each opening while another comes out of it. Each person is a
  // pre-drawn walk cycle (8 frames, front and side views, four builds): opaque in
  // the body, drawn at half size and scaled up soft, with a short, faint trail of
  // earlier positions for the shutter.
  const SW = 34, SH = 88, NF = 8, TRAIL = 6, TRAIL_DT = 0.05, BUILDS = 4, U = SH / 104;
  const COATS = ["figDark", "figMid", "figLight", "figRed"];
  const sprites = {};
  // Drawn in a 40 x 104 cell (scaled to the atlas). build: 0 long coat, 1 short
  // jacket, 2 jacket and shoulder bag, 3 long coat and backpack. view: 0 front or
  // back, 1 side (facing right; mirrored when drawn for the left).
  function drawPerson(g, ph, view, build, coat, dark) {
    const a = (ph / NF) * Math.PI * 2, sw = Math.sin(a);
    const bob = Math.abs(Math.cos(a)) * 1.4;
    const c = 20, foot = 103, top = 2 + bob;
    const sh = top + 17, hip = top + 50, L = foot - hip;
    const long = build === 0 || build === 3, hem = long ? top + 80 : top + 56;
    g.lineJoin = "round"; g.lineCap = "round";
    if (view === 0) {
      // Legs side by side, tapering to the shoe; the stepping one lifts and shortens.
      g.fillStyle = dark;
      const lf = foot - 3.5 * Math.max(0, sw), rf = foot - 3.5 * Math.max(0, -sw);
      g.beginPath(); g.moveTo(c - 8, hip); g.lineTo(c - 0.6, hip); g.lineTo(c - 1.6, lf - 2); g.lineTo(c - 1.2, lf); g.lineTo(c - 7.4, lf); g.lineTo(c - 7, lf - 2); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(c + 0.6, hip); g.lineTo(c + 8, hip); g.lineTo(c + 7, rf - 2); g.lineTo(c + 7.4, rf); g.lineTo(c + 1.2, rf); g.lineTo(c + 1.6, rf - 2); g.closePath(); g.fill();
      const tilt = sw * 0.7;
      g.fillStyle = coat;
      // Shoulders, then the coat to the hem (a long coat flares a little).
      g.beginPath();
      g.moveTo(c - 11 + tilt, sh + 3); g.quadraticCurveTo(c - 10 + tilt, sh - 1.5, c + tilt, sh - 2.2); g.quadraticCurveTo(c + 10 + tilt, sh - 1.5, c + 11 + tilt, sh + 3);
      g.lineTo(c + (long ? 10 : 9), hem); g.lineTo(c - (long ? 10 : 9), hem); g.closePath(); g.fill();
      // Arms, a hair apart from the body; the one swinging forward reads shorter.
      g.strokeStyle = coat; g.lineWidth = 4.8;
      g.beginPath(); g.moveTo(c - 11.4 + tilt, sh + 4); g.lineTo(c - 13.6 + tilt, sh + 31 - 2.5 * sw); g.stroke();
      g.beginPath(); g.moveTo(c + 11.4 + tilt, sh + 4); g.lineTo(c + 13.6 + tilt, sh + 31 + 2.5 * sw); g.stroke();
      g.fillStyle = dark;
      if (build === 2) {
        g.fillRect(c + 12 + tilt, top + 42, 7, 12);
        g.strokeStyle = dark; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(c - 8 + tilt, sh + 1); g.lineTo(c + 14 + tilt, top + 42); g.stroke();
      }
      if (build === 3) { g.fillRect(c - 9 + tilt, sh + 1, 2.6, 22); g.fillRect(c + 6.4 + tilt, sh + 1, 2.6, 22); }
      g.fillRect(c - 2.6 + tilt * 0.6, top + 11, 5.2, 7);
      g.beginPath(); g.ellipse(c + tilt * 0.6, top + 6.8, 6, 7, 0, 0, Math.PI * 2); g.fill();
    } else {
      // Side: legs scissor with a bent knee, arms swing against them, a slight lean.
      g.strokeStyle = dark;
      for (const k of [-sw, sw]) {
        const th = 0.36 * k, knee = 0.3 * Math.max(0, -k);
        const kx = c + Math.sin(th) * L * 0.5, ky = hip + Math.cos(th) * L * 0.5;
        const fx = kx + Math.sin(th - knee) * L * 0.5, fy = Math.min(foot - 1.5, ky + Math.cos(th - knee) * L * 0.5);
        g.lineWidth = 7.4; g.beginPath(); g.moveTo(c, hip); g.lineTo(kx, ky); g.stroke();
        g.lineWidth = 5.8; g.beginPath(); g.moveTo(kx, ky); g.lineTo(fx, fy); g.lineTo(fx + 4.5, fy + 0.5); g.stroke();
      }
      const lean = 1.6;
      // The far arm, behind the body.
      g.strokeStyle = coat; g.lineWidth = 4.6;
      g.beginPath(); g.moveTo(c + lean, sh + 3); g.lineTo(c + lean + Math.sin(0.5 * sw) * 27, sh + 3 + Math.cos(0.5 * sw) * 27); g.stroke();
      if (build === 3) { g.fillStyle = dark; g.fillRect(c - 13 + lean, sh + 1, 7.5, 25); }
      g.fillStyle = coat;
      const flare = long ? 7.5 + 3 * Math.abs(sw) : 6.6;
      g.beginPath();
      g.moveTo(c - 6.5 + lean, sh + 1); g.quadraticCurveTo(c + lean, sh - 2, c + 6.5 + lean, sh + 1);
      g.lineTo(c + flare, hem); g.lineTo(c - flare - (long ? 1 : 0), hem); g.closePath(); g.fill();
      // The near arm.
      g.lineWidth = 4.8;
      g.beginPath(); g.moveTo(c + 0.5 + lean, sh + 3); g.lineTo(c + 0.5 + lean - Math.sin(0.5 * sw) * 27, sh + 3 + Math.cos(0.5 * sw) * 27); g.stroke();
      g.fillStyle = dark;
      if (build === 2) g.fillRect(c - 10, top + 40, 7, 13);
      g.fillRect(c - 1.8 + lean, top + 11, 5, 7);
      g.beginPath(); g.ellipse(c + 1.4 + lean, top + 6.8, 5.9, 7, 0, 0, Math.PI * 2); g.fill();
    }
  }
  function buildCrowdSprites() {
    // Rows: build * 2 + view.
    for (const name of COATS) {
      const s = sprites[name] || (sprites[name] = mk(SW * NF, SH * BUILDS * 2));
      const g = s.getContext("2d");
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, s.width, s.height);
      const coat = rgba(C[name]);
      const dark = name === "figDark" ? coat : name === "figLight" ? rgba(mix(C.figLight, C.figDark, 0.62)) : rgba(C.figDark);
      for (let b = 0; b < BUILDS; b++) for (let v = 0; v < 2; v++) for (let p = 0; p < NF; p++) {
        g.save();
        g.beginPath(); g.rect(p * SW, (b * 2 + v) * SH, SW, SH); g.clip();
        g.translate(p * SW + (SW - 40 * U) / 2, (b * 2 + v) * SH);
        g.scale(U, U);
        drawPerson(g, p, v, b, coat, dark);
        g.restore();
      }
    }
  }

  const crowd = [], later = [];
  // Low-end: little memory, or two cores. iOS WebKit always reports at most 2 cores
  // (anti-fingerprinting), so on iPhones and iPads the frame budget decides instead.
  const appleTouch = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const lowEnd = (navigator.deviceMemory || 8) <= 2 || ((navigator.hardwareConcurrency || 8) <= 2 && !appleTouch);
  // crowdMax moves between crowdFloor and crowdCap with the frame budget (below).
  let crowdMax = 18, crowdCap = 18, crowdFloor = 8, nextSpawn = 0;
  // Places people come from and go to (world x/z): [inside, mouth], or null for
  // "near" (behind you: people overtaking you, or walking past you).
  function endPts(e, r) {
    if (e.kind === "far") { const x = (r - 0.5) * 0.9; return [[x, DOOR_Z + 0.9], [x * 0.9, DOOR_Z - 0.35]]; }
    if (e.kind === "open") { const z = e.o.zm + (r - 0.5) * 0.6; return [[e.o.s * (XW + 0.9), z], [e.o.s * (XW - 0.45), z]]; }
    return null;
  }
  const NEAR_END = { kind: "near" };
  function places(anywhere) {
    const L = [];
    if (DOOR_Z - zc > 1.2) L.push({ kind: "far", w: DOOR_Z - zc < 5 ? 1 : 2.4 });
    for (const o of openings) {
      const d = o.zm - zc;
      // The midground's openings carry most of the traffic.
      if (d > (anywhere ? 2 : 2.6) && d < 22) L.push({ kind: "open", o, w: d < 13 ? 2.6 : 1.4 });
    }
    return L;
  }
  const pickW = (list) => { let s = list.reduce((a, e) => a + e.w, 0) * rand(); for (const e of list) if ((s -= e.w) <= 0) return e; return list[list.length - 1]; };
  function pathBetween(a, b) {
    const A = endPts(a, rand()), B = endPts(b, rand());
    const z0 = A ? A[1][1] : zc + 0.3, z1 = B ? B[1][1] : zc - 1.5;
    const dir = Math.sign(z1 - z0) || 1;
    // Walk on the right, mostly.
    // Standing at the entryway, people keep to the sides: the slide stays clear.
    const atDoor = DOOR_Z - zc < 5;
    const lane = (rand() < 0.8 ? dir : -dir) * (atDoor ? 0.6 + rand() * 0.3 : 0.15 + rand() * 0.65);
    const wp = [];
    if (A) wp.push(A[0], A[1], [lane, A[1][1] + dir * 0.8]); else wp.push([lane, z0]);
    if (B) wp.push([lane, B[1][1] - dir * 0.8], B[1], B[0]); else wp.push([lane, z1]);
    return wp;
  }
  function person(wp, age = 0) {
    const r = rand();
    return {
      x: wp[0][0], z: wp[0][1], wp, wi: 1, v: 0.95 + rand() * 0.55, h: 1.55 + rand() * 0.32, wf: 0.9 + rand() * 0.2,
      coat: r < 0.07 ? "figRed" : r < 0.16 ? "figLight" : r < 0.36 ? "figMid" : "figDark",
      build: Math.floor(rand() * BUILDS), ph: rand() * NF, hx: 0, hz: 1, hist: [], acc: 0, dead: false, age,
    };
  }
  // Followers share the leader's way with a little room to the side.
  const follow = (wp, dx) => wp.map(([x, z], i) => [i === 0 || i === wp.length - 1 ? x : Math.max(-0.95, Math.min(0.95, x + dx)), z + (rand() - 0.5) * 0.12]);
  function spawnOne(anywhere) {
    const L = places(anywhere);
    const a = pickW(L.concat([{ ...NEAR_END, w: anywhere ? 1 : 2 }]));
    const b = pickW(L.filter((e) => e.o !== a.o || e.kind !== a.kind).concat(a.kind === "near" ? [] : [{ ...NEAR_END, w: 2.4 }]));
    if (!b || (a.kind === "far" && b.kind === "far")) return;
    const wp = pathBetween(a, b);
    const group = [person(wp, anywhere ? 9 : 0)];
    // A pair now and then: the same way, side by side, nearly in step.
    if (rand() < 0.22 && crowd.length + later.length < crowdMax - 1) {
      const q = person(follow(wp, wp[1][0] > 0 ? -0.42 : 0.42), group[0].age);
      q.v = group[0].v; q.ph = group[0].ph + 0.6;
      group.push(q);
    }
    for (const g of group) {
      if (anywhere) advance(g, rand() * 9);
      crowd.push(g);
    }
  }
  // Streams: each opening ahead (and the entryway, when it's near) takes a group
  // of 2-4 every 3-5 s, alternately going in and coming out.
  const streams = new Map();
  function stepStreams(now) {
    const targets = [];
    for (const o of openings) { const d = o.zm - zc; if (d > 2.4 && d < 16) targets.push([o.id, { kind: "open", o }]); }
    if (DOOR_Z - zc > 5 && DOOR_Z - zc < 14) targets.push(["door", { kind: "far" }]);
    for (const [key, e] of targets) {
      let s = streams.get(key);
      if (!s) streams.set(key, (s = { next: now + 500 + rand() * 2500, out: rand() < 0.5 }));
      if (now < s.next) continue;
      s.next = now + 3000 + rand() * 2000;
      const room = crowdMax - crowd.length - later.length;
      if (room < 2) continue;
      const n = Math.min(room, 2 + Math.floor(rand() * 3));
      // In: from behind you or from the far end; out: past you or on to the far end.
      const other = e.kind === "far" || rand() < 0.5 ? NEAR_END : { kind: "far" };
      const [a, b] = s.out ? [e, other] : [other, e];
      s.out = !s.out;
      const wp = pathBetween(a, b), v = 1.05 + rand() * 0.3;
      for (let i = 0; i < n; i++) {
        const p = person(i ? follow(wp, (i % 2 ? 1 : -1) * 0.3 * Math.ceil(i / 2)) : wp);
        p.v = v * (0.95 + rand() * 0.1);
        later.push({ at: now + i * (320 + rand() * 380), p });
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
      advance(p, dt);
      p.age += dt;
      p.acc += dt;
      if (p.acc >= TRAIL_DT) {
        p.acc %= TRAIL_DT;
        p.hist.unshift(p.x, p.z, p.ph);
        if (p.hist.length > TRAIL * 3) p.hist.length = TRAIL * 3;
      }
      // Gone past you, or far away down the hall.
      if ((p.z - zc < 0.2 && p.hz < 0) || p.z - zc < -1 || p.z - zc > 28) p.dead = true;
    }
    for (let i = crowd.length - 1; i >= 0; i--) if (crowd[i].dead) crowd.splice(i, 1);
    // Shedding: past the budget, people who are out of sight leave first.
    let over = crowd.length - crowdMax;
    for (let i = crowd.length - 1; i >= 0 && over > 0; i--) {
      const v = camv(crowd[i].x, YF, crowd[i].z - zc);
      if (v[2] < 0.9 || presence(crowd[i].x, crowd[i].z, v[2]) < 0.05) { crowd.splice(i, 1); over--; }
    }
    if (mode === "hall") stepStreams(now);
    // The background flow keeps the hall from ever emptying between the streams.
    if (crowd.length + later.length < Math.round(crowdMax * 0.7) && now > nextSpawn) {
      spawnOne(false);
      nextSpawn = now + 300 + rand() * 900;
    }
    crowdMs += performance.now() - t0;
  }
  function fillCrowd() {
    crowd.length = 0; later.length = 0;
    let guard = 0;
    while (crowd.length < Math.round(crowdMax * 0.85) && guard++ < 80) spawnOne(true);
  }
  // How much of a person shows: solid until they are right at you, none inside the
  // openings or past the entryway; in a flight, out of the camera's way.
  // lat: how far off the line of sight (|x/z| in camera space). Someone right in
  // front of the lens steps out of the way sooner than a passer at the side.
  function presence(x, z, cz, lat = 1) {
    let a = clamp01((cz - 0.9 - 1.3 * clamp01(1 - lat / 0.45)) / 0.18);
    // Into a side passage: gone into its dark by the time they pass the wall's
    // plane (seen at an angle, they would otherwise float over the wall).
    a *= clamp01(1 - (Math.abs(x) - XW + 0.25) / 0.3);
    a *= clamp01(1 - (z - DOOR_Z + 0.1) / 0.35);
    if (mode === "entering" || mode === "leaving" || doorFlight) a *= clamp01((cz - 1.6) / 0.6);
    return a;
  }
  function drawCrowd() {
    if (!sprites.figDark) return;
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.clearRect(0, 0, figLayer.width, figLayer.height);
    // Only the work that grows with the number of people is counted for the budget.
    const t0 = performance.now();
    const items = [];
    for (const p of crowd) {
      const v = camv(p.x, YF, p.z - zc);
      if (v[2] < 0.9 || v[2] > 30) continue;
      items.push([v[2], p]);
    }
    items.sort((a, b) => b[0] - a[0]);
    const sf = f * FS, hk = 104 / 101;
    for (const [, p] of items) {
      // Side view when the walk crosses the line of sight.
      const vx = p.hx * cyw - p.hz * syw, vz = p.hx * syw + p.hz * cyw;
      const side = Math.abs(vx) > 0.6 * Math.abs(vz), flip = side && vx < 0;
      const atlas = sprites[p.coat], row = (p.build * 2 + (side ? 1 : 0)) * SH;
      const fadeIn = clamp01(p.age / 0.4);
      const n = Math.min(TRAIL, p.hist.length / 3);
      // The trail never outlives the body (no ghost copies once someone has gone).
      const v0 = camv(p.x, YF, p.z - zc);
      const pb = v0[2] < 0.9 ? 0 : presence(p.x, p.z, v0[2], Math.abs(v0[0] / v0[2]));
      if (pb < 0.01) continue;
      // Rear curtain: earlier positions faint, the body itself solid.
      for (let k = n; k >= 0; k--) {
        const x = k ? p.hist[(k - 1) * 3] : p.x, z = k ? p.hist[(k - 1) * 3 + 1] : p.z, ph = k ? p.hist[(k - 1) * 3 + 2] : p.ph;
        const v = camv(x, YF, z - zc);
        // Someone walking away leaves no larger copies of themselves behind.
        if (v[2] < 0.9 || (k && v[2] < v0[2] - 0.12)) continue;
        // Near the lens the copies would separate into a double image: their trail fades out.
        const a = (k === 0 ? 0.96 * pb : 0.13 * (1 - k / (TRAIL + 1)) * clamp01((v0[2] - 1.6) / 1.6) * Math.min(pb, presence(x, z, v[2], Math.abs(v[0] / v[2])))) * fadeIn;
        if (a < 0.01) continue;
        const hpx = ((sf * p.h) / v[2]) * hk, wpx = hpx * (SW / SH) * p.wf;
        const sx = (cx + (f * v[0]) / v[2]) * FS, sy = (cy - (f * YF) / v[2]) * FS;
        fctx.globalAlpha = a;
        if (flip) fctx.setTransform(-1, 0, 0, 1, 2 * sx, 0);
        fctx.drawImage(atlas, (Math.floor(ph) % NF) * SW, row, SW, SH, sx - wpx / 2, sy - hpx * (103 / 104), wpx, hpx);
        if (flip) fctx.setTransform(1, 0, 0, 1, 0, 0);
      }
    }
    fctx.globalAlpha = 1;
    crowdMs += performance.now() - t0;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(figLayer, 0, 0, W, H);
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
  let fromPhotos = null;
  try { fromPhotos = sessionStorage.getItem("sd-from-photos"); } catch (err) {}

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
    const vw = window.innerWidth, vh = window.innerHeight;
    const fCss = f / dpr, cyC = cy / dpr;
    // Keep each sign clear of the route bar (and the dial, wherever it sits) when you stand at it.
    const rr = route?.getBoundingClientRect(), kr = kelvinEl?.getBoundingClientRect();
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
      const room = botLimit - barB - 24;
      if (room > 40 && (el._h * target) / el._base > room) target = (el._base * room) / el._h;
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
      const ys = Number((phone && el.dataset.yp) || el.dataset.y);
      const half = (el._h * el._sRead) / 2, zr = el._zread;
      const hi = ((cyC - barB - (el._proj ? (shortLand() ? 12 : HANG_ROOM) : 18) - half) * zr) / fCss;
      const lo = ((cyC + half - botLimit + 14) * zr) / fCss;
      // Never above the ceiling (the hangers and the channel need a little room).
      el._y = Math.min(YC - 0.1 - el._hw / 2, Math.max(Math.min(ys, hi), Math.min(lo, hi)));
    });
    let doorRead = (fCss * (DOOR_TOP - YF)) / (Math.max(120, botLimit - barB - 40) * (phone ? 0.62 : 0.8));
    doorRead = Math.max(doorRead, (fCss * (DOOR_TOP - YF)) / (vh * (phone ? 0.5 : 0.66)));
    // The plate over the entryway stays clear of the route bar, and the sill of the
    // bottom edge (or the dial), on short landscape screens too.
    const plateH = (plate?.offsetHeight || 17) + 7;
    const upRoom = cyC - barB - 8, downRoom = botLimit - 8 - cyC;
    if (upRoom > 20) doorRead = Math.max(doorRead, (fCss * (DOOR_TOP + LINTEL + (plateH * DOOR_W * 2) / 124)) / upRoom);
    if (downRoom > 20) doorRead = Math.max(doorRead, (fCss * -YF) / downRoom);
    stops = [0, signs[1]._z - signs[1]._zread, signs[2]._z - signs[2]._zread, DOOR_Z - doorRead];
    // How many image pixels the slide needs when you stand at the entryway.
    doorPx = ((fCss * WIN_W) / (doorRead + WIN_Z)) * Math.min(2, window.devicePixelRatio || 1);
    camXs = [0, signs[1]._x * (phone ? 1 : 0), signs[2]._x * (phone ? 1 : 0), 0];
    // The entrance breath may grow the name sign by 4.5% at most.
    tAmp = stops[1] > 0 ? (signs[0]._z * (1 - 1 / 1.045)) / stops[1] : 0;
    if (!fin(tAmp)) tAmp = 0;
    // The crowd's budget: it starts at the cap and sheds toward the floor when
    // frames run long (budget()). Reduced motion: a still crowd of six.
    const cap = reduce.matches ? 6 : lowEnd ? 8 : phone ? 14 : 28;
    if (cap !== crowdCap) crowdMax = cap;
    crowdCap = cap;
    crowdFloor = Math.min(cap, phone ? 8 : 10);
    crowdMax = Math.max(crowdFloor, Math.min(crowdMax, crowdCap));
    bloomKey = "";
    ready = true;
    apply();
    if (!crowd.length) fillCrowd();
  }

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
  // undersides follow them). In a flight they step aside at once (an overhead sign
  // never fades like a hologram): out within about 80 ms once the turn passes 20
  // degrees, and back in two or three frames once the turn home is within 10.
  let cutLast = 0;
  function updateSigns(now) {
    const dt = cutLast ? Math.min(100, Math.max(0, now - cutLast)) : 16;
    cutLast = now;
    const ay = Math.abs(yaw);
    const show = mode === "hall" || (mode === "entering" ? ay < 0.35 : mode === "leaving" ? ay < 0.17 : false);
    const fCss = f / dpr, cxC = cx / dpr, cyC = cy / dpr;
    const cut = (el) => {
      const tgt = show ? 1 : 0;
      const c0 = el._cut;
      el._cut = c0 == null ? tgt : tgt > c0 ? Math.min(1, c0 + dt / 50) : tgt < c0 ? Math.max(0, c0 - dt / 80) : c0;
      return el._cut;
    };
    for (const el of signs) {
      el._o = 0; el._q = null;
      if (!el._w) continue;
      const c = cut(el);
      const zr = camv(el._x, el._y, el._z - zc)[2];
      const q = signQuad(el).map(([x, y, z]) => camv(x, y, z - zc));
      if (q.some((v) => v[2] < 0.2)) continue;
      let o = Math.min(clamp01((zr - 0.3) / 0.45), clamp01((19 - zr) / 6)) * c;
      if (!fin(o) || o <= 0.001) continue;
      el._o = o;
      el._zr = zr;
      el._s = (fCss * el._w) / zr / el._base;
      el._q = q.map((v) => [cxC + (fCss * v[0]) / v[2], cyC - (fCss * v[1]) / v[2]]);
    }
    if (portal) portal._cutO = cut(portal);
    // A cut still under way needs the next frame too.
    if ([...signs, portal].some((el) => el && el._cut > 0 && el._cut < 1)) dirty = true;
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
      // Taps only on a sign near reading size: a far sign by the vanishing point
      // (where a tap in the middle lands) doesn't open anything. Keyboard focus
      // still reaches every sign and walks you to it.
      // (and never below a 44px tall target).
      put(el, "_pe", "pointerEvents", el._o > 0.5 && mode === "hall" && el._s > Math.max(0.55 * el._sRead, 44 / el._h) ? "" : "none");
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
        const [ax, ay] = loc(-DOOR_W, DOOR_TOP + LINTEL, dz), [bx, by] = loc(DOOR_W, YF, dz);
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
        if (plate) put(plate, "_tf", "transform", `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) scale(${(sd / sw).toFixed(4)}) translate(-50%, -100%)`);
        setPlate(clamp01((sd / s3 - 0.45) / 0.35).toFixed(3));
      } else setPlate("0");
      // The entryway takes a tap only once you've walked to it.
      put(portal, "_pe", "pointerEvents", doorLive() ? "auto" : "none");
    }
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
    return docks.length === 4 ? docks.map(c) : null;
  }
  let docks = null, trainX = "";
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
      }
    }
    dirty = true;
    kick();
  }
  const smooth = (v) => v * v * (3 - 2 * v);
  // Sine in-out: no jump in acceleration halfway (the old cubic in-out lurched there).
  const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(x));
  // kind: what moved you ("key", "wheel", "touch", "click", "hash", "focus").
  function walkTo(target, ms = GLIDE, kind = "") {
    target = Math.max(0, Math.min(3, target));
    if (mode !== "hall" || doorFlight) return;
    if (reduce.matches) ms = 0;
    breath = null;
    if (Math.abs(target - t) < 0.001) { glide = null; return; }
    projector(false);
    glide = { from: t, target, kind, ms, t0: -1 };
    if (!ms) { stepGlide(performance.now()); return; }
    kick();
  }
  // Glides advance inside the frame loop, from the frame's own timestamp, so the
  // move and the drawing are always the same frame.
  function stepGlide(now) {
    const g = glide;
    if (g.t0 < 0) g.t0 = now;
    const k = g.ms ? clamp01((now - g.t0) / g.ms) : 1;
    t = g.from + (g.target - g.from) * ease(k);
    if (k >= 1) { glide = null; t = g.target; apply(); arrive(g.target, g.kind); }
    else apply();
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
    if (glide) { if (!src.queued && !src.repeatOverflow) { pending = d; pendingKind = src.kind || ""; } return; }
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
  window.addEventListener("touchmove", (e) => {
    if (e.touches.length !== 1) { ty = null; return; }
    if (ty === null) return;
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  window.addEventListener("touchend", (e) => {
    if (ty === null || e.touches.length) return;
    const dy = ty - e.changedTouches[0].clientY, dx = tx - e.changedTouches[0].clientX;
    ty = null;
    if (M.dialHeld) return;
    if (Math.abs(dy) > 36 && Math.abs(dy) > Math.abs(dx)) stepBy(Math.sign(dy), { kind: "touch" });
  });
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
  // The route line walks you there; "photographs" walks to the entryway, and again goes through.
  routeStops.forEach((a) => a.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (still()) return;
    const s = Number(a.dataset.stop);
    if (s === 3 && Math.round(t) === 3 && !glide) { enterDoor(); return; }
    pending = 0;
    walkTo(s, GLIDE + Math.abs(s - t) * DUR[2], "click");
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
  function frame(now) {
    raf = 0;
    if (!ready || paused) return;
    inFrame = true;
    try { frameBody(now); } finally { inFrame = false; }
    const animate = !reduce.matches && !document.hidden && visible && now - lastInput < 15000;
    if ((animate && mode !== "inside") || glide || breath || flight || doorFlight || dirty) raf = requestAnimationFrame(frame);
  }
  function frameBody(now) {
    // Back from an app (or a resize while one was open): buffers and layout again.
    if (buffersFreed || staleLayout) { staleLayout = false; docks = null; layout(); if (!sprites.figDark) buildCrowdSprites(); }
    const animate = !reduce.matches && !document.hidden && visible && now - lastInput < 15000;
    breathe(now);
    if (glide) stepGlide(now);
    if (breath && !glide) stepBreath(now);
    if (flight) stepFlight(now);
    if (doorFlight) stepDoor(now);
    // Standing still, only the crowd moves: it steps at about 30 fps (as the old
    // figures did), which halves the idle cost on phones. While the camera moves,
    // everything goes at the display's rate.
    const moving = glide || breath || flight || doorFlight;
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    if (animate && mode !== "inside" && (moving || dt >= 1 / 32)) {
      last = now;
      if (dt > 0) { updateCrowd(dt, now); dirty = true; }
    } else if (!animate) last = now;
    // Sign art ticks only while its sign can be seen, inside the same idle window.
    if (animate && mode === "hall" && now - artLast > 66) {
      const adt = Math.min(0.2, (now - artLast) / 1000);
      artLast = now;
      spin += adt * 0.105; scroll += adt * 0.6;
      drawArt(false);
    }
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
  function poseAt(fl, k) {
    const s = fl.o.s;
    if (k <= fl.kA) {
      // The walk: eased, ending at rest, square to the opening.
      const [x, z] = bez(...fl.A, ease(k / fl.kA));
      const aim = Math.atan2(s * XW - x, fl.o.zm - z);
      camX = x; zc = z;
      yaw = fl.yaw0 + (aim - fl.yaw0) * smooth(clamp01(k / (0.6 * fl.kA)));
    } else {
      // The push: straight in, gathering speed.
      const u = Math.pow((k - fl.kA) / (1 - fl.kA), 1.7);
      camX = fl.S[0] + (fl.E[0] - fl.S[0]) * u; zc = fl.S[1];
      yaw = (s * Math.PI) / 2;
    }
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
      if (opts.instant || reduce.matches) { finish(); return; }
      poseAt(fl, 1);
      dirty = true;
      fl.ms = LEAVE; fl.dir = -1; fl.t0 = -1;
      fl.done = finish;
      flight = fl;
      kick();
    }));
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
  projSigns.forEach((el) => el.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (still()) return;
    enterCalled = false;
    const ev = new CustomEvent("corridor:select", { detail: { id: el.id }, cancelable: true });
    window.dispatchEvent(ev);
    // Nobody took it (the portal didn't load): the sign is still a link.
    if (!enterCalled && !ev.defaultPrevented) location.href = el.href;
  }));

  // stats(): the crowd and its budget, for tests.
  const stats = () => ({ signs: signs.map((el) => ({ id: el.id, bottom: +(el._y - (el._hw / 2) * Math.cos(el._tilt)).toFixed(3), eye: EYE, readPx: Math.round(el._base * el._sRead) })), crowd: crowd.length, queued: later.length, max: crowdMax, cap: crowdCap, floor: crowdFloor, visible: crowd.filter((p) => { const v = camv(p.x, YF, p.z - zc); return v[2] > 0.9 && v[2] < 30 && Math.abs(v[0] / v[2]) < (W / 2) / f && presence(p.x, p.z, v[2], Math.abs(v[0] / v[2])) > 0.3; }).length });
  window.corridor = Object.freeze({ projects: Object.freeze(projects), enter, leave, pause, resume, ready: readyP, stats });

  // ---------- into the photographs ----------
  // A match cut: the camera walks into the black entryway and up to the slide,
  // which stays lit until it fills the screen; then a short fade to black, and
  // the archive opens facing the same photograph out of the same black.
  portal?.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (still()) return;
    // Keyboard activation before you're there walks you there first; a tap does nothing.
    if (!doorLive()) { if (e.detail === 0 && Math.round(t) !== 3) walkTo(3, GLIDE, "key"); return; }
    enterDoor();
  });
  function enterDoor() {
    if (doorFlight || mode !== "hall") return;
    const s = slides[cur];
    try {
      sessionStorage.setItem("sd-door", "1");
      if (s?.id) sessionStorage.setItem("sd-door-photo", s.id);
    } catch (err) {}
    if (reduce.matches) { location.href = portal.href; return; }
    pending = 0;
    glide = null;
    projector(false);
    // The slide at full size for the push-in (decoded while you stood here).
    useHi();
    // The zoom is even (the distance to the slide shrinks geometrically), so the
    // slide grows steadily and fills the screen before the fade begins.
    const WZ = DOOR_Z + WIN_Z, r0 = Math.max(0.06, WZ - zc), r1 = Math.min(r0, Math.max(0.05, fillDist()));
    doorFlight = { WZ, r0, r1, x0: camX, t0: -1 };
    document.body.classList.add("is-entering");
    kick();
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
    // Hold the black until the slide is up (at most 0.9 s), so it lifts onto the photograph.
    if (d.t0 < 0 || (!slideUp && now - d.t0 < 900 && !d.lifting)) { if (d.t0 < 0) d.t0 = now; if (!slideUp) return; }
    if (!d.lifting) { d.lifting = true; d.t0 = now; }
    const e = now - d.t0;
    veilA = 1 - smooth(clamp01(e / DUR[2]));
    const k = clamp01((e - DUR[2] * 0.5) / ENTER);
    zc = d.WZ - d.r0 * Math.pow(d.r1 / d.r0, smooth(1 - k));
    camX = 0; yaw = 0;
    if (k > 0.45) document.body.classList.remove("is-entering");
    dirty = true;
    if (k >= 1) {
      doorFlight = null;
      t = 3; apply();
      arrivedAt = now;
      setTimeout(() => document.documentElement.classList.remove("from-photos"), 900);
      if (d.target !== 3) walkTo(d.target, GLIDE + Math.abs(3 - d.target) * DUR[2], "hash");
      else afterFrames(2, () => { hashFor(3); atStop(3); });
    }
  }
  function stepDoor(now) {
    const d = doorFlight;
    if (d.back) { stepBack(now, d); return; }
    if (d.t0 < 0) d.t0 = now;
    const k = clamp01((now - d.t0) / ENTER);
    zc = d.WZ - d.r0 * Math.pow(d.r1 / d.r0, smooth(k));
    camX = d.x0 * (1 - smooth(k));
    yaw = 0;
    veilA = smooth(clamp01((now - d.t0 - ENTER) / DUR[2]));
    dirty = true;
    if (now - d.t0 >= ENTER + DUR[2] && !d.gone) { d.gone = true; location.href = portal.href; }
  }
  window.addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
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
  let ink = [140, 210, 255];
  function readInk() {
    const v = getComputedStyle(document.documentElement).getPropertyValue("--light-rgb").trim().split(/[\s,/]+/).map(Number);
    if (v.length >= 3 && v.slice(0, 3).every(fin)) ink = v.slice(0, 3);
  }
  // A dot-matrix globe that turns. Land is a coarse map drawn from rough
  // continent outlines (it's a sign, not an atlas).
  const LAND = [
    [-165, 55, -60, 72], [-130, 30, -60, 55], [-118, 15, -85, 30], [-90, 8, -77, 15], [-80, -55, -35, 10], [-75, -20, -40, 5],
    [-55, 60, -20, 82], [-10, 36, 40, 70], [-17, -35, 50, 36], [40, -26, 50, -12], [40, 10, 145, 75], [68, 8, 90, 30],
    [95, -8, 120, 20], [100, 20, 125, 40], [130, 30, 145, 45], [113, -38, 153, -12], [-180, -90, 180, -65], [165, -47, 178, -35],
  ];
  const isLand = (lon, lat) => LAND.some(([a, b, c, d]) => lon >= a && lon <= c && lat >= b && lat <= d);
  const globeC = document.querySelector("canvas.art-globe"), G = globeC?.getContext("2d");
  const barsC = document.querySelector("canvas.art-bars"), B = barsC?.getContext("2d");
  const dots = [];
  for (let lat = -80; lat <= 80; lat += 8) for (let lon = -180; lon < 180; lon += 8) {
    dots.push({ lat: (lat * Math.PI) / 180, lon: (lon * Math.PI) / 180, land: isLand(lon + 4, lat + 4) });
  }
  let spin = 0, scroll = 0;
  function drawGlobe() {
    if (!G) return;
    const tilt = 0.32, ct = Math.cos(tilt), st = Math.sin(tilt);
    G.clearRect(0, 0, 220, 220);
    const sea = new Path2D(), land = new Path2D();
    for (const d of dots) {
      const lon = d.lon + spin, cl = Math.cos(d.lat);
      const x = cl * Math.sin(lon), y = Math.sin(d.lat), z = cl * Math.cos(lon);
      const y2 = y * ct - z * st, z2 = y * st + z * ct;
      if (z2 < 0) continue;
      const px = 110 + x * 96, py = 110 - y2 * 96, p = d.land ? land : sea;
      p.moveTo(px + 3.2, py); p.arc(px, py, 3.2, 0, Math.PI * 2);
    }
    G.fillStyle = rgba(ink, 0.11); G.fill(sea);
    G.fillStyle = rgba(ink, 1); G.fill(land);
    G.strokeStyle = rgba(ink, 0.25); G.lineWidth = 1;
    G.beginPath(); G.arc(110, 110, 98, 0, Math.PI * 2); G.stroke();
  }
  // A bargraph that scrolls slowly, like an LCD level meter.
  function drawBars() {
    if (!B) return;
    B.clearRect(0, 0, 220, 220);
    for (let i = 0; i < 28; i++) {
      const s = i + scroll;
      const v = 0.45 + 0.22 * Math.sin(s / 4.5) + 0.16 * Math.sin(s * 1.7 + 0.4) + 0.12 * Math.cos(s * 0.61);
      const h = Math.max(8, Math.min(1, v) * 170);
      B.fillStyle = rgba(ink, i === 19 ? 1 : 0.6);
      B.fillRect(14 + i * 7, 196 - h, 5, h);
    }
    B.fillStyle = rgba(ink, 0.4);
    B.fillRect(12, 198, 196, 1.5);
  }
  function drawArt(force) {
    if (force || (signs[1]?._o ?? 0) > 0.2) drawGlobe();
    if (force || (signs[2]?._o ?? 0) > 0.2) drawBars();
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
  function atStop(i) {
    if (!slides.length || doorFlight || mode !== "hall") return;
    if (cur !== 0 || want !== 0) showSlide(0, i !== 3);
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
    if (hi && !hi.img.isConnected) hi.img.removeAttribute("src");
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
      if (!list.length) list = photos.slice(0, 8);
      slides = list.map((p) => {
        const img = new Image();
        img.alt = "";
        img.decoding = "async";
        const [fx, fy] = Array.isArray(p.focus) && p.focus.every(fin) ? p.focus.map(clamp01) : [0.5, 0.5];
        img.style.objectPosition = `${(fx * 100).toFixed(1)}% ${(fy * 100).toFixed(1)}%`;
        win.append(img);
        const tint = hexRgb(p.avg || "#ffffff");
        return { img, p, id: p.id, fx, fy, tint, accent: accentOf(p, tint) };
      });
      cur = 0; want = 0;
      setDoor(slides[0]);
      // The cover is decoded before it goes up; until then the window is dark glass.
      showSlide(0, true);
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
    else { document.documentElement.classList.remove("from-photos"); atStop(Math.round(t)); }
    canvas.classList.add("is-ready");
    document.body.classList.add("is-placed");
    readyResolve();
    window.dispatchEvent(new Event("corridor:ready"));
    // The portal reads (and clears) the hand-off too; clear it in any case, so a
    // reload doesn't replay the arrival.
    setTimeout(() => { try { sessionStorage.removeItem("sd-from-photos"); } catch (err) {} }, 0);
    kick();
  };
  const go = () => requestAnimationFrame(() => requestAnimationFrame(start));
  (document.fonts?.ready || Promise.resolve()).then(go, go);
  setTimeout(go, 2500);
  document.fonts?.addEventListener?.("loadingdone", () => { if (started) { docks = null; layout(); } });
})();
