// The home page is one corridor. Scrolling walks you down it: your name hangs
// at the entrance, each project is a lit sign further along, and the
// photographs are behind the door at the end. Everything is drawn in code.
// Colours are neutral here and pass through the camera's white balance
// (machine.gains/shoot). The corridor is split-toned: diffuse surfaces keep
// most of the cold and stay dark, while the light itself (panels, pools,
// bloom) carries the warmth, so the warm end reads as sodium at night.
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
  const ENTER = DUR[3];               // walking through the door, under the blowout

  // World: corridor 2.4 wide, floor at -1, ceiling at 1.1; the camera looks down +z.
  const XW = 1.2, YF = -1, YC = 1.1, ZN = 0.3, ZFAR = 36;
  const ROW0 = 0.8, ROW_GAP = 1.1, MULL0 = 0.9, MULL_GAP = 1.7;
  const DOOR_Z = 20.5, DOOR_W = 0.62, DOOR_TOP = 0.9, DOOR_DEPTH = 0.25;
  const SILL = -0.55, HEAD = 0.95;

  let W = 1, H = 1, dpr = 1, f = 1, cx = 0, cy = 0, phone = false;
  let zc = 0, camX = 0, stops = [0, 4, 8, 12], camXs = [0, 0, 0, 0];
  const P = (x, y, z) => [cx + (f * (x - camX)) / z, cy - (f * y) / z];

  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));

  // ---------- colour through the camera ----------
  const NEUTRAL = {
    fog: [226, 233, 229], ceilNear: [44, 51, 51], ceilFar: [176, 188, 183],
    floorNear: [12, 15, 15], floorFar: [104, 113, 111],
    wallNear: [34, 41, 41], wallMid: [100, 110, 107], wallFar: [176, 186, 182],
    pane: [214, 240, 222], mullBody: [36, 42, 46], mullHi: [225, 236, 231],
    rail: [14, 18, 19], railHi: [200, 212, 207], seam: [0, 0, 0],
    opal: [246, 255, 251], endWall: [150, 160, 156], jamb: [235, 242, 238],
    figDark: [10, 16, 18], figLight: [226, 234, 230], figRed: [200, 69, 42], leaf: [40, 70, 52],
  };
  const DIFFUSE = new Set(["ceilNear", "ceilFar", "floorNear", "floorFar", "wallNear", "wallMid", "wallFar", "endWall", "mullBody", "rail", "railHi", "figDark", "figLight", "figRed", "leaf", "pane"]);
  const FLUORESCENT = new Set(["ceilNear", "ceilFar", "wallNear", "wallMid", "wallFar", "endWall", "pane"]);
  const SODIUM = [255, 176, 96]; // #ffb060
  let C = {}, warmth = 0, sodium = 0, bloomTint = null;

  function diffuse(rgb, k, exp, split, cold) {
    // Diffuse surfaces: the machine's split-tone (gains fall off with luminance),
    // engaged only once the dial passes neutral, then a little ultramarine at 2700.
    const v = M.surface(rgb.map((c) => c * exp), k, { split, lift: [0, 4 + 8 * split, 8 + 14 * split] });
    const blue = [1 - 0.08 * cold, 1 - 0.03 * cold, 1 + 0.1 * cold]; // 2700: ultramarine, not cyan
    return v.map((c, j) => Math.max(0, Math.min(255, Math.round(c * blue[j]))));
  }
  function recolour() {
    const k = M.kelvin, pal = M.palette(k);
    warmth = clamp01((k - M.MIN) / (M.MAX - M.MIN));
    const split = clamp01((warmth - 0.3) / 0.4);
    sodium = clamp01((warmth - 0.5) / 0.5);
    const cold = clamp01((3100 - k) / 400);
    const exp = Math.pow(fin(pal.exposure) ? pal.exposure : 1, 1.8) * (1 - 0.12 * cold) * (1 - 0.15 * split);
    const light = pal.light || [255, 255, 255];
    for (const [name, rgb0] of Object.entries(NEUTRAL)) {
      // The fluorescent green fades out of the room as the sodium comes up.
      let rgb = rgb0;
      if (FLUORESCENT.has(name)) { const m = (rgb0[0] + rgb0[1] + rgb0[2]) / 3; rgb = mix(rgb0, [m, m, m * 1.01], warmth); }
      C[name] = DIFFUSE.has(name) ? diffuse(rgb, k, name === "pane" ? 1 : exp, split, cold) : M.shoot(rgb, k);
    }
    // Emitters carry the light: the coffers take the room's light colour (they
    // are drawn over the bloom, so the tint never clips to white), and the
    // pools and bloom are pushed toward sodium at the warm end.
    C.opal = mix(mix([255, 255, 255], light, 0.22), [255, 241, 216], sodium * 0.5);
    C.glow = mix(mix(M.shoot([255, 255, 255], k), light, 0.3), SODIUM, sodium * 0.85);
    bloomTint = sodium > 0 ? SODIUM : null;
    glow = makeGlow(C.glow);
    mirror = makeGlow(C.opal);
    plant = makePlant();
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
    pts.forEach(([x, y, z], i) => { const [sx, sy] = P(x, y, z); i ? c.lineTo(sx, sy) : c.moveTo(sx, sy); });
    c.closePath();
  }
  function bbox(pts) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y, z] of pts) { const [sx, sy] = P(x, y, z); x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
    return [x0, y0, x1 - x0, y1 - y0];
  }
  function line(c, a, b) { const [x0, y0] = P(...a), [x1, y1] = P(...b); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }

  // ---------- buffers ----------
  let figLayer, fctx, soft, sctx, bloomSrc, bctx, bloomA, baCtx, bloomB, bbCtx, bloomH, bhCtx, reflA, raCtx, reflB, rbCtx, bloomKey = "";
  const FS = 0.25, BS = 0.25;
  const mk = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  function resize() {
    const r = canvas.getBoundingClientRect();
    const cw = r.width || window.innerWidth, ch = r.height || window.innerHeight;
    phone = cw < 700;
    dpr = phone ? 1 : Math.min(window.devicePixelRatio || 1, 1.25);
    W = Math.max(1, Math.round(cw * dpr));
    H = Math.max(1, Math.round(ch * dpr));
    canvas.width = W; canvas.height = H;
    f = 0.85 * Math.min(W, H);
    cx = W * 0.5;
    // Short landscape screens: the eye sits lower, so the door and its plate fit under the bar.
    cy = H * (phone ? 0.38 : ch < 500 && cw > ch * 1.4 ? 0.52 : 0.44);
    figLayer = mk(W * FS, H * FS); fctx = figLayer.getContext("2d");
    soft = mk(W * FS, H * FS); sctx = soft.getContext("2d");
    bloomSrc = mk(W * BS, H * BS); bctx = bloomSrc.getContext("2d");
    bloomA = mk(W * BS, H * BS); baCtx = bloomA.getContext("2d");
    bloomB = mk(W * BS, H * BS); bbCtx = bloomB.getContext("2d");
    bloomH = mk(W * BS, H * BS); bhCtx = bloomH.getContext("2d");
    reflA = mk(W * BS, H * BS); raCtx = reflA.getContext("2d");
    reflB = mk(W * BS, H * BS); rbCtx = reflB.getContext("2d");
    bloomKey = "";
  }

  // ---------- the scene ----------
  let doorTint = [255, 255, 255];
  function rows(fn, end) {
    const first = Math.floor((zc - ROW0) / ROW_GAP);
    for (let k = first; ; k++) {
      const z = ROW0 + k * ROW_GAP - zc;
      if (z > end - 0.4) break;
      if (z + 0.8 < ZN) continue;
      fn(z, k);
    }
  }
  const COLS = [-0.78, 0, 0.78];
  function drawLights(c, end) {
    // Opal ceiling panels in a 3-wide coffer grid, plus the doorway.
    c.fillStyle = rgba(C.opal);
    rows((z) => {
      const z0 = Math.max(ZN + 0.02, z), z1 = z + 0.8;
      if (z1 <= z0) return;
      for (const x of COLS) quad(c, [[x - 0.3, YC, z0], [x + 0.3, YC, z0], [x + 0.3, YC, z1], [x - 0.3, YC, z1]]), c.fill();
    }, end);
    const dz = DOOR_Z + DOOR_DEPTH - zc;
    if (dz > ZN && dz < ZFAR) {
      c.fillStyle = rgba(M.shoot(doorTint.map((v) => Math.min(255, v * 0.6 + 140))));
      quad(c, [[-DOOR_W, YF, dz], [DOOR_W, YF, dz], [DOOR_W, DOOR_TOP, dz], [-DOOR_W, DOOR_TOP, dz]]); c.fill();
    }
  }
  // The polished floor mirrors the coffers: soft, stretched, blurred.
  function drawMirror(c, end) {
    const yr = 2 * YF - YC;
    rows((z) => {
      const z0 = Math.max(ZN + 0.3, z), z1 = z + 0.8;
      if (z1 <= z0) return;
      c.globalAlpha = clamp01((z0 - 1.2) / 2.5);
      for (const x of COLS) {
        const [bx, by, bw, bh] = bbox([[x - 0.3, yr, z0], [x + 0.3, yr, z0], [x + 0.3, yr, z1], [x - 0.3, yr, z1]]);
        if (!fin(by) || by > H * 2) continue;
        // Stretched 2.5x along the line of sight, soft at every edge.
        c.drawImage(mirror, bx - bw * 0.15, by - bh * 1.1, bw * 1.3, bh * 3.2);
      }
    }, end);
    c.globalAlpha = 1;
    const dz = DOOR_Z + DOOR_DEPTH - zc;
    if (dz > ZN && dz < ZFAR) {
      c.fillStyle = rgba(M.shoot(doorTint.map((v) => Math.min(255, v * 0.6 + 120))));
      quad(c, [[-DOOR_W, YF, dz], [DOOR_W, YF, dz], [DOOR_W, 2 * YF - DOOR_TOP, dz], [-DOOR_W, 2 * YF - DOOR_TOP, dz]]); c.fill();
    }
  }

  function drawScene(now) {
    if (!fin(zc) || !fin(camX) || !fin(f)) return;
    const zEnd = Math.min(ZFAR, DOOR_Z - zc);
    const end = Math.max(zEnd, ZN + 0.05);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.fillStyle = rgba(C.fog);
    ctx.fillRect(0, 0, W, H);

    // Ceiling, floor, walls.
    const yCe = P(0, YC, end)[1], yFe = P(0, YF, end)[1];
    let g = ctx.createLinearGradient(0, 0, 0, fin(yCe) ? yCe : cy);
    g.addColorStop(0, rgba(C.ceilNear)); g.addColorStop(1, rgba(C.ceilFar));
    ctx.fillStyle = g;
    quad(ctx, [[-XW, YC, ZN], [XW, YC, ZN], [XW, YC, end], [-XW, YC, end]]); ctx.fill();
    g = ctx.createLinearGradient(0, H, 0, fin(yFe) ? yFe : cy);
    g.addColorStop(0, rgba(C.floorNear)); g.addColorStop(1, rgba(C.floorFar));
    ctx.fillStyle = g;
    quad(ctx, [[-XW, YF, ZN], [XW, YF, ZN], [XW, YF, end], [-XW, YF, end]]); ctx.fill();
    for (const s of [-1, 1]) {
      const [nx] = P(s * XW, 0, ZN), [fx] = P(s * XW, 0, end);
      g = ctx.createLinearGradient(fin(nx) ? nx : 0, 0, fin(fx) ? fx : 1, 0);
      g.addColorStop(0, rgba(C.wallNear)); g.addColorStop(0.55, rgba(C.wallMid)); g.addColorStop(1, rgba(C.wallFar));
      ctx.fillStyle = g;
      quad(ctx, [[s * XW, YF, ZN], [s * XW, YC, ZN], [s * XW, YC, end], [s * XW, YF, end]]); ctx.fill();
    }

    // Frosted panes, with plants behind every third one.
    const firstM = Math.floor((zc - MULL0) / MULL_GAP);
    for (let k = firstM; ; k++) {
      const z = MULL0 + k * MULL_GAP - zc;
      if (z > end) break;
      for (const s of [-1, 1]) {
        const kind = ((k + (s > 0 ? 1 : 0)) % 3 + 3) % 3;
        const z0 = Math.max(ZN, z + 0.12), z1 = Math.min(end, z + 1.55);
        if (z1 <= z0) continue;
        const pane = [[s * XW, SILL, z0], [s * XW, HEAD, z0], [s * XW, HEAD, z1], [s * XW, SILL, z1]];
        if (kind === 1 && plant) {
          ctx.save(); quad(ctx, pane); ctx.clip();
          const [bx, by, bw, bh] = bbox(pane);
          ctx.globalAlpha = 0.38;
          ctx.drawImage(plant, bx + bw * 0.1, by + bh * 0.05, bw * 0.8, bh * 0.95);
          ctx.restore(); ctx.globalAlpha = 1;
        }
        if (kind === 2) continue;
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = rgba(C.pane, 0.1 + 0.16 * Math.min(1, z0 / 10));
        quad(ctx, pane); ctx.fill();
        ctx.globalCompositeOperation = "source-over";
      }
    }

    // Skirting, sill and head rails: 3px of dark under 1px of caught light.
    for (const s of [-1, 1]) {
      ctx.fillStyle = rgba(C.rail, 0.85);
      quad(ctx, [[s * XW, YF, ZN], [s * XW, YF + 0.07, ZN], [s * XW, YF + 0.07, end], [s * XW, YF, end]]); ctx.fill();
      for (const y of [SILL, HEAD, YF + 0.07]) {
        if (y !== YF + 0.07) {
          ctx.strokeStyle = rgba(C.rail, 0.8); ctx.lineWidth = 3 * dpr;
          line(ctx, [s * XW, y - 0.012, ZN + 0.5], [s * XW, y - 0.012, end]);
        }
        ctx.strokeStyle = rgba(C.railHi, 0.35); ctx.lineWidth = Math.max(1, dpr);
        line(ctx, [s * XW, y, ZN + 0.5], [s * XW, y, end]);
      }
    }

    // Brushed aluminium mullions.
    for (let k = firstM; ; k++) {
      const z = MULL0 + k * MULL_GAP - zc;
      if (z > end) break;
      if (z < ZN) continue;
      const wpx = Math.max(1, (f * 0.035) / z);
      for (const s of [-1, 1]) {
        const [x1, y1] = P(s * XW, YF, z), [, y2] = P(s * XW, YC, z);
        ctx.fillStyle = rgba(C.mullBody, 0.92);
        ctx.fillRect(x1 - wpx / 2, y2, wpx, y1 - y2);
        ctx.fillStyle = rgba(C.mullHi, Math.max(0.08, 0.45 - z / 40));
        ctx.fillRect(x1 + (s < 0 ? wpx / 2 - Math.max(1, dpr) : -wpx / 2), y2, Math.max(1, dpr), y1 - y2);
      }
    }

    // Light pooling on the walls under each row of panels.
    ctx.globalCompositeOperation = "lighter";
    rows((z) => {
      if (z < ZN + 0.2) return;
      for (const s of [-1, 1]) {
        const [bx, by, bw, bh] = bbox([[s * XW, 0.15, z - 0.3], [s * XW, 1.0, z - 0.3], [s * XW, 1.0, z + 1.1], [s * XW, 0.15, z + 1.1]]);
        ctx.globalAlpha = 0.24 + 0.14 * sodium;
        ctx.drawImage(glow, bx - bw * 0.3, by - bh * 0.1, bw * 1.6, bh * 1.4);
      }
    }, end);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    // End wall, door recess and jambs: drawn before the floor's reflections.
    if (zEnd < ZFAR && zEnd > ZN) {
      ctx.fillStyle = rgba(C.endWall);
      quad(ctx, [[-XW, YF, zEnd], [XW, YF, zEnd], [XW, YC, zEnd], [-XW, YC, zEnd]]); ctx.fill();
      // A coffer edge and two mullions on the end wall.
      ctx.fillStyle = rgba(C.rail, 0.9);
      quad(ctx, [[-XW, YC - 0.1, zEnd], [XW, YC - 0.1, zEnd], [XW, YC, zEnd], [-XW, YC, zEnd]]); ctx.fill();
      const wpx = Math.max(1, (f * 0.035) / zEnd);
      for (const x of [-0.92, 0.92]) {
        const [mx, my1] = P(x, YF, zEnd), [, my2] = P(x, YC - 0.1, zEnd);
        ctx.fillStyle = rgba(C.mullBody, 0.95); ctx.fillRect(mx - wpx / 2, my2, wpx, my1 - my2);
        ctx.fillStyle = rgba(C.mullHi, 0.25); ctx.fillRect(mx - wpx / 2, my2, Math.max(1, dpr), my1 - my2);
      }
      const zi = zEnd + DOOR_DEPTH;
      const jc = M.shoot(doorTint.map((v) => v * 0.55 + 100));
      ctx.fillStyle = rgba(jc, 0.9);
      for (const s of [-1, 1]) { quad(ctx, [[s * DOOR_W, YF, zEnd], [s * DOOR_W, DOOR_TOP, zEnd], [s * DOOR_W, DOOR_TOP, zi], [s * DOOR_W, YF, zi]]); ctx.fill(); }
      ctx.fillStyle = rgba(jc, 0.7);
      quad(ctx, [[-DOOR_W, DOOR_TOP, zEnd], [DOOR_W, DOOR_TOP, zEnd], [DOOR_W, DOOR_TOP, zi], [-DOOR_W, DOOR_TOP, zi]]); ctx.fill();
    }

    // Bloom and the floor's mirror: recomputed only when the camera moves or the light changes.
    const key = `${zc.toFixed(3)}|${camX.toFixed(3)}|${M.kelvin}|${W}|${H}|${doorTint}`;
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
      // Film halation: a red fringe around the brightest light.
      bhCtx.globalCompositeOperation = "source-over";
      bhCtx.clearRect(0, 0, bloomH.width, bloomH.height);
      bhCtx.drawImage(bloomB, 0, 0);
      bhCtx.globalCompositeOperation = "source-in";
      bhCtx.fillStyle = "rgb(255,70,30)";
      bhCtx.fillRect(0, 0, bloomH.width, bloomH.height);
      // Mirror.
      raCtx.setTransform(1, 0, 0, 1, 0, 0);
      raCtx.clearRect(0, 0, reflA.width, reflA.height);
      raCtx.setTransform(BS, 0, 0, BS, 0, 0);
      drawMirror(raCtx, end);
      rbCtx.clearRect(0, 0, reflB.width, reflB.height);
      blurInto(rbCtx, reflA, 8 * BS * dpr);
    }

    // Polished floor: seams, the mirrored coffers, the doorway's spill and its slide.
    ctx.save();
    quad(ctx, [[-XW, YF, ZN], [XW, YF, ZN], [XW, YF, end], [-XW, YF, end]]);
    ctx.clip();
    ctx.strokeStyle = rgba(C.seam, 0.28); ctx.lineWidth = Math.max(1, dpr);
    for (const x of [-0.9, -0.3, 0.3, 0.9]) line(ctx, [x, YF, ZN], [x, YF, end]);
    for (let z = Math.ceil((zc + ZN) / 1.2) * 1.2 - zc; z < end; z += 1.2) {
      ctx.strokeStyle = rgba(C.seam, 0.22 * clamp01(1 - z / 24)); line(ctx, [-XW, YF, z], [XW, YF, z]);
    }
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.3;
    ctx.drawImage(reflB, 0, 0, W, H);
    ctx.globalAlpha = 1;
    const dz0 = DOOR_Z - zc;
    if (dz0 > ZN + 0.3 && dz0 < ZFAR) {
      const zn = Math.max(ZN + 0.1, dz0 - 4);
      const [, yd] = P(0, YF, dz0), [, yn] = P(0, YF, zn);
      if (fin(yd) && fin(yn)) {
        const sg = ctx.createLinearGradient(0, yd, 0, yn);
        const dc = M.shoot(doorTint.map((v) => Math.min(255, v * 0.8 + 50)));
        sg.addColorStop(0, rgba(dc, 0.6)); sg.addColorStop(1, rgba(dc, 0));
        ctx.fillStyle = sg;
        quad(ctx, [[-DOOR_W, YF, dz0], [DOOR_W, YF, dz0], [DOOR_W + 0.5, YF, zn], [-DOOR_W - 0.5, YF, zn]]);
        ctx.fill();
      }
      // The slide, upside down on the floor, laid over the spill so it shows.
      const r = slideReflection();
      if (r) {
        const dzr = DOOR_Z + DOOR_DEPTH - zc;
        const [x0, yb] = P(-DOOR_W, YF, dzr), [x1, yt] = P(DOOR_W, DOOR_TOP, dzr);
        ctx.globalCompositeOperation = "screen";
        ctx.globalAlpha = 0.3;
        ctx.drawImage(r, x0, yb, x1 - x0, (yb - yt) * 0.5);
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    drawFigures(now);

    // Light falloff toward the frame edges: on the room, not on the lights.
    const r = Math.hypot(W, H) / 2;
    g = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r * 1.05);
    g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(4,8,10,0.55)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.55; ctx.drawImage(bloomA, 0, 0, W, H);
    ctx.globalAlpha = 0.3 + 0.1 * sodium; ctx.drawImage(bloomB, 0, 0, W, H);
    if (warmth > 0.5) {
      ctx.globalAlpha = (warmth - 0.5) * 0.32;
      ctx.drawImage(bloomH, 0, 0, W, H);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    // The lit things themselves, over their own bloom, so their tint never clips.
    drawLights(ctx, end);
    flicker(now);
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
        quad(ctx, [[fl.x - 0.31, YC, z - 0.01], [fl.x + 0.31, YC, z - 0.01], [fl.x + 0.31, YC, z + 0.81], [fl.x - 0.31, YC, z + 0.81]]);
        ctx.fill();
      }
    }
  }

  // ---------- people, in long exposure ----------
  const figures = [];
  function spawn(fig, anywhere) {
    const dir = rand() < 0.5 ? -1 : 1;
    fig.z = zc + 4.5 + rand() * 13;
    fig.x = anywhere ? rand() * 2 - 1 : -dir * 1.05;
    fig.vx = dir * (0.5 + rand() * 0.7);
    fig.vz = (rand() - 0.5) * 0.5;
    fig.coat = rand() < 0.25 ? "figRed" : rand() < 0.3 ? "figLight" : "figDark";
    fig.h = 1.62 + rand() * 0.22;
    fig.phase = rand() * 10;
    return fig;
  }
  for (let i = 0; i < 6; i++) figures.push(spawn({}, true));

  function body(c, x, z, h, phase, alpha, coat) {
    const top = YF + h;
    const sc = f / z;
    const X = (wx) => cx + (f * (wx - camX)) / z, Y = (wy) => cy - (f * wy) / z;
    c.fillStyle = rgba(C[coat], alpha);
    c.beginPath(); c.arc(X(x), Y(top - 0.1), 0.095 * sc, 0, Math.PI * 2); c.fill();
    c.beginPath();
    c.moveTo(X(x - 0.2), Y(top - 0.26)); c.lineTo(X(x + 0.2), Y(top - 0.26));
    c.lineTo(X(x + 0.14), Y(YF + 0.85)); c.lineTo(X(x - 0.14), Y(YF + 0.85));
    c.closePath(); c.fill();
    const s = Math.sin(phase) * 0.16;
    c.fillStyle = rgba(coat === "figRed" ? C.figDark : C[coat], alpha);
    for (const d of [s, -s]) {
      c.beginPath();
      c.moveTo(X(x - 0.07), Y(YF + 0.88)); c.lineTo(X(x + 0.07), Y(YF + 0.88));
      c.lineTo(X(x + d + 0.04), Y(YF)); c.lineTo(X(x + d - 0.04), Y(YF));
      c.closePath(); c.fill();
    }
  }
  function drawFigures(now) {
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.clearRect(0, 0, figLayer.width, figLayer.height);
    fctx.setTransform(FS, 0, 0, FS, 0, 0);
    const limit = Math.min(ZFAR, DOOR_Z - zc) - 0.6;
    figures.sort((a, b) => b.z - a.z);
    const t = now / 1000;
    for (const fig of figures) {
      const n = 36, step = 0.034; // a 1.2 s shutter
      for (let k = n - 1; k >= 0; k--) {
        const z = fig.z - fig.vz * k * step - zc;
        if (z < 3.4 || z > limit) continue;
        const x = fig.x - fig.vx * k * step;
        // Rear curtain: the latest position is the sharpest.
        const a = k === 0 ? 0.45 : 0.05 * (1 - k / n) + 0.008;
        body(fctx, x, z, fig.h, fig.phase + (t - k * step) * 6, a, fig.coat);
      }
    }
    sctx.clearRect(0, 0, soft.width, soft.height);
    blurInto(sctx, figLayer, Math.max(0.6, 0.9 * dpr));
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(soft, 0, 0, W, H);
  }

  // ---------- signs, the door ----------
  const signsEl = document.querySelector(".signs");
  const signs = [...document.querySelectorAll(".sign")];
  const portal = document.querySelector(".portal");
  const h1 = document.querySelector(".sign-name h1");
  const route = document.querySelector(".home-top .route");
  const routeStops = [...document.querySelectorAll(".route-stop[data-stop]")];
  const kelvinEl = document.querySelector(".home-top .kelvin");
  let ready = false, tAmp = 0.03;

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
      // Read at close to natural size: never shrink type below its CSS size,
      // unless the screen is too short for the sign.
      // On phones, keep the same 16px gutter as the route.
      let target = Math.min(el._base, phone ? Math.min(vw * 0.92, vw - 32) : vw * 0.5);
      const room = botLimit - barB - 24;
      if (room > 40 && (el._h * target) / el._base > room) target = (el._base * room) / el._h;
      el._zread = (fCss * Number(el.dataset.w)) / target;
      el._sRead = target / el._base;
      el._x = phone ? Number(el.dataset.xp || 0) : Number(el.dataset.x || 0);
    });
    signs[0]._z = signs[0]._zread;
    signs.forEach((el) => { if (el.dataset.z) el._z = Number(el.dataset.z); });
    signs.forEach((el) => {
      const ys = Number((phone && el.dataset.yp) || el.dataset.y);
      const half = (el._h * el._sRead) / 2, zr = el._zread;
      const hi = ((cyC - barB - 14 - half) * zr) / fCss;
      const lo = ((cyC + half - botLimit + 14) * zr) / fCss;
      el._y = Math.max(Math.min(ys, hi), Math.min(lo, hi));
    });
    let doorRead = (fCss * (DOOR_TOP - YF)) / (Math.max(120, botLimit - barB - 40) * (phone ? 0.62 : 0.8));
    doorRead = Math.max(doorRead, (fCss * (DOOR_TOP - YF)) / (vh * (phone ? 0.5 : 0.66)));
    // The plate over the door stays clear of the route bar, and the sill of the
    // bottom edge (or the dial), on short landscape screens too.
    const plateH = (portal?.querySelector(".portal-plate")?.offsetHeight || 17) + 7;
    const upRoom = cyC - barB - 8, downRoom = botLimit - 8 - cyC;
    if (upRoom > 20) doorRead = Math.max(doorRead, (fCss * (DOOR_TOP + (plateH * DOOR_W * 2) / 124)) / upRoom);
    if (downRoom > 20) doorRead = Math.max(doorRead, (fCss * -YF) / downRoom);
    stops = [0, signs[1]._z - signs[1]._zread, signs[2]._z - signs[2]._zread, DOOR_Z - doorRead];
    // How many image pixels the door window needs when you stand at it.
    doorPx = ((fCss * DOOR_W * 2) / (doorRead + DOOR_DEPTH)) * Math.min(2, window.devicePixelRatio || 1);
    camXs = [0, signs[1]._x * (phone ? 1 : 0), signs[2]._x * (phone ? 1 : 0), 0];
    // The entrance breath may grow the name sign by 4.5% at most.
    tAmp = stops[1] > 0 ? (signs[0]._z * (1 - 1 / 1.045)) / stops[1] : 0;
    if (!fin(tAmp)) tAmp = 0;
    bloomKey = "";
    ready = true;
    apply();
  }

  function place() {
    if (!ready) return;
    const fCss = f / dpr, cxC = cx / dpr, cyC = cy / dpr;
    for (const el of signs) {
      // Passed and distant signs fade but stay in the tab order; focusing one walks back to it.
      const zr = Math.max(0.3, el._z - zc);
      const s = (fCss * Number(el.dataset.w)) / zr / el._base;
      const x = cxC + (fCss * (el._x - camX)) / zr, y = cyC - (fCss * el._y) / zr;
      const o = el._z - zc < 0.3 ? 0 : Math.min(clamp01((zr - 0.3) / 0.45), clamp01((19 - zr) / 6));
      if (![s, x, y, o].every(fin)) continue;
      el._o = o;
      el.style.visibility = "visible";
      el.style.opacity = o.toFixed(3);
      el.style.pointerEvents = o > 0.5 ? "" : "none";
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${s.toFixed(4)})`;
      el.style.zIndex = String(200 - Math.round(zr * 4));
    }
    if (portal) {
      const zr = DOOR_Z + DOOR_DEPTH - zc;
      const s = (fCss * DOOR_W * 2) / zr / 124;
      const yTop = cyC - (fCss * DOOR_TOP) / zr, xd = cxC - (fCss * camX) / zr;
      if ([s, yTop, xd].every(fin)) {
        portal.style.visibility = "visible";
        portal.style.transform = `translate3d(${xd.toFixed(1)}px, ${yTop.toFixed(1)}px, 0) translateX(-50%) scale(${s.toFixed(4)})`;
        // The plate reads as you near the door, whatever size the door is on this screen.
        const s3 = (fCss * DOOR_W * 2) / Math.max(0.3, DOOR_Z + DOOR_DEPTH - stops[3]) / 124;
        portal.style.setProperty("--plate", clamp01((s / s3 - 0.45) / 0.35).toFixed(3));
      }
    }
  }

  // ---------- walking: one intent, one stop ----------
  let t = 0, glide = null, breathing = false, pending = 0, arrivedAt = 0;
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
  let docks = null;
  function apply() {
    if (!fin(t)) t = 0;
    const i = Math.max(0, Math.min(stops.length - 2, Math.floor(t)));
    const frac = clamp01(t - i);
    zc = stops[i] + (stops[i + 1] - stops[i]) * frac;
    camX = camXs[i] + (camXs[i + 1] - camXs[i]) * smooth(frac);
    const here = Math.round(t);
    routeStops.forEach((a) => {
      const s = Number(a.dataset.stop);
      const on = s === here || (s === 1 && here === 2);
      a.classList.toggle("is-here", on);
      if (on) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current");
    });
    // The train slides along the route line between docks; it stays parked during the breath.
    if (!breathing) {
      docks = docks || trainXs();
      if (docks) {
        const tt = clamp01(t / 3) * 3, k = Math.min(2, Math.floor(tt)), f2 = tt - k;
        const x = docks[k] + (docks[k + 1] - docks[k]) * f2;
        if (fin(x)) train.style.transform = `translateX(${x.toFixed(1)}px)`;
      }
    }
    dirty = true;
    kick();
  }
  const smooth = (v) => v * v * (3 - 2 * v);
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
  // kind: what moved you ("key", "wheel", "touch", "click", "hash", "focus").
  function walkTo(target, ms = GLIDE, kind = "") {
    target = Math.max(0, Math.min(3, target));
    if (reduce.matches) ms = 0;
    breathing = false;
    const from = t, t0 = performance.now();
    if (Math.abs(target - from) < 0.001) { glide = null; return; }
    projector(false);
    const g = (glide = { target, kind });
    const step = (now) => {
      if (glide !== g) return;
      const k = ms ? clamp01((now - t0) / ms) : 1;
      t = from + (target - from) * ease(k);
      apply();
      if (k < 1) requestAnimationFrame(step);
      else { glide = null; t = target; arrive(target, kind); }
    };
    if (ms) requestAnimationFrame(step); else step(t0);
  }
  function arrive(i, kind) {
    arrivedAt = performance.now();
    hashFor(i);
    focusFollow(i, kind);
    atStop(i);
    if (pending) { const d = pending; pending = 0; stepBy(d, { queued: true, kind: pendingKind }); }
  }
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
  function hashFor(i) {
    const h = STOP_HASH[Math.round(i)] ?? "";
    if (location.hash !== h) history.replaceState(history.state, "", location.pathname + location.search + h);
  }
  // A step from any input. During a glide, discrete inputs queue one step at
  // most; the door takes only a fresh, deliberate input after you have arrived.
  let pendingKind = "";
  function stepBy(d, src = {}) {
    if (walking) return;
    if (glide) { if (!src.queued && !src.repeatOverflow) { pending = d; pendingKind = src.kind || ""; } return; }
    const here = Math.round(t);
    if (d > 0 && here === 3) { if (canEnter(src)) enterDoor(); return; }
    if (d < 0 && here === 0) return;
    walkTo(here + d, GLIDE, src.kind || "");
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
    if (!ready) return;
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
  // A swipe that starts on the dial walks too, if it goes up or down first: the
  // dial decides after 8px and only keeps sideways drags (machine.dialHeld).
  let ty = null, tx = 0, onDial = false;
  const zoomed = () => (window.visualViewport ? window.visualViewport.scale > 1.01 : false);
  window.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1 || zoomed()) { ty = null; return; }
    ty = e.touches[0].clientY; tx = e.touches[0].clientX;
    onDial = !!e.target.closest?.(".kelvin");
  }, { passive: true });
  window.addEventListener("touchmove", (e) => {
    if (e.touches.length !== 1) { ty = null; return; }
    if (ty === null) return;
    if (onDial) {
      const dx = e.touches[0].clientX - tx, dy = e.touches[0].clientY - ty;
      if (Math.max(Math.abs(dx), Math.abs(dy)) >= 8 && Math.abs(dx) >= Math.abs(dy)) { ty = null; return; }
    }
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  window.addEventListener("touchend", (e) => {
    if (ty === null || e.touches.length) return;
    const dy = ty - e.changedTouches[0].clientY, dx = tx - e.changedTouches[0].clientX;
    ty = null;
    if (onDial && M.dialHeld) return;
    if (Math.abs(dy) > 36 && Math.abs(dy) > Math.abs(dx)) stepBy(Math.sign(dy), { kind: "touch" });
  });
  window.addEventListener("keydown", (e) => {
    if (e.target.closest?.("input, textarea, select") || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key, src = { kind: "key", repeat: e.repeat };
    // Space belongs to a focused link or button (and never takes you through the door).
    if (k === " " && e.target.closest?.("a, button, [role=slider]")) return;
    if (k === "ArrowDown" || k === "PageDown" || (k === " " && !e.shiftKey)) { e.preventDefault(); stepBy(1, src); }
    else if (k === "ArrowUp" || k === "PageUp" || (k === " " && e.shiftKey)) { e.preventDefault(); stepBy(-1, src); }
    else if (k === "Home") { e.preventDefault(); pending = 0; walkTo(0, GLIDE + 2 * DUR[2], "key"); }
    else if (k === "End") { e.preventDefault(); pending = 0; walkTo(3, GLIDE + 2 * DUR[2], "key"); }
  });
  // The route line walks you there; "photographs" walks to the door, and again goes through.
  routeStops.forEach((a) => a.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const s = Number(a.dataset.stop);
    if (s === 3 && Math.round(t) === 3 && !glide) { enterDoor(); return; }
    pending = 0;
    walkTo(s, GLIDE + Math.abs(s - t) * DUR[2], "click");
  }));
  const HASH_STOP = { "#top": 0, "#projects": 1, "#krisha-mapper": 1, "#spotify-explorer": 2, "#door": 3 };
  const fromHash = () => HASH_STOP[location.hash] ?? 0;
  window.addEventListener("hashchange", () => { if (ready) { pending = 0; walkTo(fromHash(), GLIDE, "hash"); } });
  // Skip link: straight to the first project (its focus walks you there).
  document.querySelector(".skip")?.addEventListener("click", (e) => {
    e.preventDefault();
    signs[1]?.focus({ preventScroll: true });
  });

  // A breath at the entrance: the camera leans in a little and settles back, once.
  let breathed = false, lastInput = performance.now();
  function breathe(now) {
    if (!ready || breathed || reduce.matches || glide || t !== 0 || now - lastInput < 3000) return;
    breathed = true;
    breathing = true;
    const t0 = performance.now();
    const step = (n) => {
      if (!breathing || glide) { breathing = false; return; }
      const k = clamp01((n - t0) / (DUR[4] + DUR[2]));
      t = tAmp * Math.sin(k * Math.PI);
      apply();
      if (k < 1) requestAnimationFrame(step);
      else { t = 0; breathing = false; apply(); }
    };
    requestAnimationFrame(step);
    routeStops[1]?.classList.add("is-next");
    setTimeout(() => routeStops[1]?.classList.remove("is-next"), 1600);
  }

  // ---------- loop ----------
  let dirty = true, raf = 0, last = 0, visible = true, artLast = 0;
  function frame(now) {
    raf = 0;
    if (!ready) return;
    const animate = !reduce.matches && !document.hidden && visible && now - lastInput < 15000;
    breathe(now);
    const dt = Math.min(0.1, (now - last) / 1000 || 0);
    if (animate && dt >= 1 / 32) {
      last = now;
      for (const fig of figures) {
        fig.x += fig.vx * dt; fig.z += fig.vz * dt;
        if (fig.z - zc < 3.6 || fig.z - zc > 22 || Math.abs(fig.x) > 1.15) spawn(fig, false);
      }
      dirty = true;
    }
    // Sign art ticks only while its sign can be seen, inside the same idle window.
    if (animate && now - artLast > 66) {
      const adt = Math.min(0.2, (now - artLast) / 1000);
      artLast = now;
      spin += adt * 0.105; scroll += adt * 0.6;
      drawArt(false);
    }
    if (dirty || walking) { dirty = false; drawScene(now); place(); }
    if (animate || walking || breathing || glide) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }

  ["pointermove", "keydown", "wheel", "touchstart"].forEach((ev) => window.addEventListener(ev, () => { lastInput = performance.now(); kick(); }, { passive: true }));
  let lastW = window.innerWidth, rt = 0;
  window.addEventListener("resize", () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      if (!ready) return;
      if (Math.abs(window.innerWidth - lastW) < 2 && Math.abs(H / dpr - canvas.getBoundingClientRect().height) < 120) return;
      lastW = window.innerWidth;
      docks = null;
      layout();
    }, 120);
  });
  document.addEventListener("visibilitychange", kick);
  reduce.addEventListener?.("change", () => { drawArt(true); kick(); });
  window.addEventListener("kelvin", () => { recolour(); if (slides[cur]) setDoor(slides[cur]); dirty = true; kick(); });

  // Tabbing to a sign walks you to it.
  document.querySelectorAll(".sign, .portal").forEach((el) => {
    el.addEventListener("focusin", () => {
      const s = Number(el.dataset.stop);
      if (Math.round(t) !== s && (!glide || glide.target !== s)) { pending = 0; walkTo(s, GLIDE, "focus"); }
    });
  });

  // Through the door, as a match cut: the camera pushes into the slide, which
  // stays lit until it fills the screen; a short blowout (one --dur-2) resolves
  // to the archive's dark, and the archive opens facing the same photograph.
  let walking = false;
  portal?.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    enterDoor();
  });
  function enterDoor() {
    if (walking) return;
    const s = slides[cur];
    try {
      sessionStorage.setItem("sd-door", "1");
      if (s?.id) sessionStorage.setItem("sd-door-photo", s.id);
    } catch (err) {}
    if (reduce.matches) { location.href = portal.href; return; }
    walking = true;
    pending = 0;
    projector(false);
    // Close enough that the door window covers the whole screen.
    const vw = W / dpr, vh = H / dpr, fCss = f / dpr, cxC = cx / dpr, cyC = cy / dpr;
    const zr = 0.85 * Math.min(
      (fCss * DOOR_W) / Math.max(1, cxC, vw - cxC),
      (fCss * DOOR_TOP) / Math.max(1, cyC),
      (fCss * -YF) / Math.max(1, vh - cyC));
    // The zoom is even (the distance to the door shrinks geometrically), so the
    // slide grows steadily and fills the screen before the blowout begins.
    const DZ = DOOR_Z + DOOR_DEPTH, r0 = Math.max(0.06, DZ - zc), r1 = Math.min(r0, Math.max(0.05, zr)), t0 = performance.now();
    let flashed = false;
    document.body.classList.add("is-entering");
    const step = (now) => {
      const k = clamp01((now - t0) / ENTER);
      zc = DZ - r0 * Math.pow(r1 / r0, smooth(k));
      dirty = true;
      if (k >= 1 && !flashed) { flashed = true; document.body.classList.add("is-through"); }
      if (now - t0 < ENTER + DUR[2]) requestAnimationFrame(step);
      else location.href = portal.href;
    };
    requestAnimationFrame(step);
    kick();
  }
  window.addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    walking = false;
    document.body.classList.remove("is-entering", "is-through");
    arrivedAt = performance.now();
    apply();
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

  // ---------- photographs through the door: a slide projector ----------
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
      // Fade with distance from the threshold.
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
  // current one is up, and at a size the door window needs on this screen.
  // At most three hold a bitmap (previous, current, next).
  const pick = (p) => {
    const ar = (p.w || 3) / (p.h || 2), wr = (DOOR_W * 2) / (DOOR_TOP - YF);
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
      release();
      dirty = true; kick();
    };
    if (instant || prev === s || reduce.matches) swap();
    else { win.classList.add("is-advancing"); setTimeout(() => { if (token === swapToken) swap(); }, 90); }
    if (projOn) load(slides[(n + 1) % slides.length]);
  }
  // The projector runs only while you stand at the door, and always starts on the cover.
  let projTimer = 0, projOn = false;
  function projector(on) {
    clearTimeout(projTimer);
    projOn = on && !reduce.matches && slides.length > 1;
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
    if (!slides.length || walking) return;
    if (cur !== 0 || want !== 0) showSlide(0, i !== 3);
    projector(i === 3);
    if (i === 3) prefetchArchive();
  }
  // Standing at the door, warm the archive's first frames (small sizes): the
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
      const atDoor = () => ready && !glide && Math.round(t) === 3;
      if (atDoor()) { projector(true); prefetchArchive(); }
      // Walking toward the door: the second slide is on its way.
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
    t = fromHash();
    layout();
    arrivedAt = performance.now();
    atStop(Math.round(t));
    canvas.classList.add("is-ready");
    document.body.classList.add("is-placed");
    kick();
  };
  const go = () => requestAnimationFrame(() => requestAnimationFrame(start));
  (document.fonts?.ready || Promise.resolve()).then(go, go);
  setTimeout(go, 2500);
  document.fonts?.addEventListener?.("loadingdone", () => { if (started) { docks = null; layout(); } });
})();
