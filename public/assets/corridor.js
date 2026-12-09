// The home page is one corridor. Scrolling walks you down it: your name hangs
// at the entrance, each project is a lit sign further along, and the
// photographs are behind the door at the end. Everything is drawn in code.
// Colours are neutral here and pass through the camera's white balance
// (machine.shoot), so lights clip to white-cyan or white-sodium as a camera would.
(() => {
  const canvas = document.getElementById("corridor");
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const M = window.machine;

  // World: corridor 2.4 wide, floor at -1, ceiling at 1.1; the camera looks down +z.
  const XW = 1.2, YF = -1, YC = 1.1, ZN = 0.3, ZFAR = 36;
  const ROW0 = 0.8, ROW_GAP = 1.1, MULL0 = 0.9, MULL_GAP = 1.7;
  const DOOR_Z = 20.5, DOOR_W = 0.62, DOOR_TOP = 0.9, DOOR_DEPTH = 0.25;

  let W = 1, H = 1, dpr = 1, f = 1, cx = 0, cy = 0, phone = false;
  let zc = 0, stops = [0, 4, 8, 12], stopY = [0, 1, 2, 3];
  const P = (x, y, z) => [cx + (f * x) / z, cy - (f * y) / z];

  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  // ---------- colour through the camera ----------
  const NEUTRAL = {
    fog: [226, 233, 229], ceilNear: [44, 51, 51], ceilFar: [176, 188, 183],
    floorNear: [14, 17, 17], floorFar: [120, 130, 127],
    wallNear: [52, 61, 60], wallMid: [150, 163, 158], wallFar: [214, 222, 218],
    pane: [214, 240, 222], mullBody: [43, 50, 54], mullHi: [225, 236, 231],
    opal: [246, 255, 251], door: [255, 255, 255], endWall: [178, 188, 184], jamb: [235, 242, 238],
    figDark: [10, 16, 18], figLight: [226, 234, 230], figRed: [200, 69, 42], leaf: [40, 70, 52],
  };
  const SURFACES = new Set(["ceilNear", "ceilFar", "floorNear", "floorFar", "wallNear", "wallMid", "wallFar", "endWall", "mullBody", "figDark", "figLight", "figRed", "leaf"]);
  let C = {}, warmth = 0;
  function recolour() {
    const k = M.kelvin, exp = M.palette(k).exposure;
    warmth = (k - M.MIN) / (M.MAX - M.MIN);
    for (const [name, rgb] of Object.entries(NEUTRAL)) {
      const e = SURFACES.has(name) ? exp : 1;
      C[name] = M.shoot(rgb.map((v) => v * e), k);
    }
    glow = makeGlow(M.shoot([255, 255, 255], k));
    plant = makePlant();
    bloomKey = "";
  }
  const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

  // ---------- sprites ----------
  let glow, plant;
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
    const s = document.createElement("canvas");
    s.width = 128; s.height = 192;
    const g = s.getContext("2d");
    let sd = 5;
    const r = () => ((sd = (sd * 16807) % 2147483647) - 1) / 2147483646;
    if ("filter" in g) g.filter = "blur(4px)";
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

  // ---------- buffers ----------
  let figLayer, fctx, soft, sctx, bloomSrc, bctx, bloomA, baCtx, bloomB, bbCtx, bloomH, bhCtx, bloomKey = "";
  const FS = 0.25, BS = 0.25;
  const mk = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };
  function resize() {
    const r = canvas.getBoundingClientRect();
    phone = r.width < 700;
    dpr = phone ? 1 : Math.min(window.devicePixelRatio || 1, 1.25);
    W = Math.max(1, Math.round(r.width * dpr));
    H = Math.max(1, Math.round(r.height * dpr));
    canvas.width = W; canvas.height = H;
    f = 0.85 * Math.min(W, H);
    cx = W * 0.5;
    cy = H * (phone ? 0.38 : 0.44);
    figLayer = mk(W * FS, H * FS); fctx = figLayer.getContext("2d");
    soft = mk(W * FS, H * FS); sctx = soft.getContext("2d");
    bloomSrc = mk(W * BS, H * BS); bctx = bloomSrc.getContext("2d");
    bloomA = mk(W * BS, H * BS); baCtx = bloomA.getContext("2d");
    bloomB = mk(W * BS, H * BS); bbCtx = bloomB.getContext("2d");
    bloomH = mk(W * BS, H * BS); bhCtx = bloomH.getContext("2d");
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
  function drawLights(c, end, scale) {
    // Opal ceiling panels in a 3-wide coffer grid, plus the doorway.
    c.fillStyle = rgba(C.opal);
    rows((z) => {
      const z0 = Math.max(ZN + 0.02, z), z1 = z + 0.8;
      if (z1 <= z0) return;
      for (const x of [-0.78, 0, 0.78]) quad(c, [[x - 0.3, YC, z0], [x + 0.3, YC, z0], [x + 0.3, YC, z1], [x - 0.3, YC, z1]]), c.fill();
    }, end);
    const dz = DOOR_Z + DOOR_DEPTH - zc;
    if (dz > ZN && dz < ZFAR) {
      c.fillStyle = rgba(M.shoot(doorTint.map((v) => Math.min(255, v * 0.6 + 140))));
      quad(c, [[-DOOR_W, YF, dz], [DOOR_W, YF, dz], [DOOR_W, DOOR_TOP, dz], [-DOOR_W, DOOR_TOP, dz]]); c.fill();
    }
  }

  function drawScene(now) {
    const zEnd = Math.min(ZFAR, DOOR_Z - zc);
    const end = Math.max(zEnd, ZN + 0.05);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.fillStyle = rgba(C.fog);
    ctx.fillRect(0, 0, W, H);

    // Ceiling, floor, walls.
    let g = ctx.createLinearGradient(0, 0, 0, P(0, YC, end)[1]);
    g.addColorStop(0, rgba(C.ceilNear)); g.addColorStop(1, rgba(C.ceilFar));
    ctx.fillStyle = g;
    quad(ctx, [[-XW, YC, ZN], [XW, YC, ZN], [XW, YC, end], [-XW, YC, end]]); ctx.fill();
    g = ctx.createLinearGradient(0, H, 0, P(0, YF, end)[1]);
    g.addColorStop(0, rgba(C.floorNear)); g.addColorStop(1, rgba(C.floorFar));
    ctx.fillStyle = g;
    quad(ctx, [[-XW, YF, ZN], [XW, YF, ZN], [XW, YF, end], [-XW, YF, end]]); ctx.fill();
    for (const s of [-1, 1]) {
      const [nx] = P(s * XW, 0, ZN), [fx] = P(s * XW, 0, end);
      g = ctx.createLinearGradient(nx, 0, fx, 0);
      g.addColorStop(0, rgba(C.wallNear)); g.addColorStop(0.5, rgba(C.wallMid)); g.addColorStop(1, rgba(C.wallFar));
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
        const pane = [[s * XW, -0.55, z0], [s * XW, 0.95, z0], [s * XW, 0.95, z1], [s * XW, -0.55, z1]];
        if (kind === 1 && plant) {
          ctx.save(); quad(ctx, pane); ctx.clip();
          const [bx, by, bw, bh] = bbox(pane);
          ctx.globalAlpha = 0.38;
          ctx.drawImage(plant, bx + bw * 0.1, by + bh * 0.05, bw * 0.8, bh * 0.95);
          ctx.restore(); ctx.globalAlpha = 1;
        }
        if (kind === 2) continue;
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = rgba(C.pane, 0.14 + 0.18 * Math.min(1, z0 / 10));
        quad(ctx, pane); ctx.fill();
        ctx.globalCompositeOperation = "source-over";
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
        ctx.fillStyle = rgba(C.mullBody, 0.9);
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
        ctx.globalAlpha = 0.2;
        ctx.drawImage(glow, bx - bw * 0.3, by - bh * 0.1, bw * 1.6, bh * 1.4);
      }
    }, end);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    // Polished floor: streaked reflections, and the doorway's spill.
    ctx.save();
    quad(ctx, [[-XW, YF, ZN], [XW, YF, ZN], [XW, YF, end], [-XW, YF, end]]);
    ctx.clip();
    ctx.globalCompositeOperation = "lighter";
    const yr = YF - (YC - YF);
    rows((z) => {
      if (z < ZN + 0.3) return;
      const [bx, by, bw, bh] = bbox([[-0.9, yr, z], [0.9, yr, z], [0.9, yr, z + 0.8], [-0.9, yr, z + 0.8]]);
      ctx.globalAlpha = 0.22;
      ctx.drawImage(glow, bx, by - bh * 1.2, bw, bh * 3.4);
    }, end);
    const dz0 = DOOR_Z - zc;
    if (dz0 > ZN + 0.3 && dz0 < ZFAR) {
      const [, yd] = P(0, YF, dz0), [, yn] = P(0, YF, Math.max(ZN + 0.1, dz0 - 4));
      const sg = ctx.createLinearGradient(0, yd, 0, yn);
      const dc = M.shoot(doorTint);
      sg.addColorStop(0, rgba(dc, 0.42)); sg.addColorStop(1, rgba(dc, 0));
      ctx.fillStyle = sg;
      quad(ctx, [[-DOOR_W, YF, dz0], [DOOR_W, YF, dz0], [DOOR_W + 0.5, YF, Math.max(ZN + 0.1, dz0 - 4)], [-DOOR_W - 0.5, YF, Math.max(ZN + 0.1, dz0 - 4)]]);
      ctx.globalAlpha = 1; ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    // End wall, door recess and jambs.
    if (zEnd < ZFAR && zEnd > ZN) {
      ctx.fillStyle = rgba(C.endWall);
      quad(ctx, [[-XW, YF, zEnd], [XW, YF, zEnd], [XW, YC, zEnd], [-XW, YC, zEnd]]); ctx.fill();
      const zi = zEnd + DOOR_DEPTH;
      const jc = M.shoot(doorTint.map((v) => v * 0.55 + 100));
      ctx.fillStyle = rgba(jc, 0.9);
      for (const s of [-1, 1]) { quad(ctx, [[s * DOOR_W, YF, zEnd], [s * DOOR_W, DOOR_TOP, zEnd], [s * DOOR_W, DOOR_TOP, zi], [s * DOOR_W, YF, zi]]); ctx.fill(); }
      ctx.fillStyle = rgba(jc, 0.7);
      quad(ctx, [[-DOOR_W, DOOR_TOP, zEnd], [DOOR_W, DOOR_TOP, zEnd], [DOOR_W, DOOR_TOP, zi], [-DOOR_W, DOOR_TOP, zi]]); ctx.fill();
    }

    // The lit things themselves.
    drawLights(ctx, end, 1);
    flicker(now);

    drawFigures(now);

    // Bloom (and a little red halation toward the warm end): recomputed only
    // when the camera moves or the light changes.
    const key = `${zc.toFixed(3)}|${M.kelvin}|${W}|${doorTint}`;
    if (key !== bloomKey && "filter" in baCtx) {
      bloomKey = key;
      bctx.setTransform(1, 0, 0, 1, 0, 0);
      bctx.clearRect(0, 0, bloomSrc.width, bloomSrc.height);
      bctx.setTransform(BS, 0, 0, BS, 0, 0);
      drawLights(bctx, end, BS);
      for (const [c2, px] of [[baCtx, 6], [bbCtx, 22]]) {
        c2.clearRect(0, 0, bloomSrc.width, bloomSrc.height);
        c2.filter = `blur(${px * BS * dpr}px)`;
        c2.drawImage(bloomSrc, 0, 0);
        c2.filter = "none";
      }
      // Film halation: a red fringe around the brightest light.
      bhCtx.globalCompositeOperation = "source-over";
      bhCtx.clearRect(0, 0, bloomH.width, bloomH.height);
      bhCtx.drawImage(bloomB, 0, 0);
      bhCtx.globalCompositeOperation = "source-in";
      bhCtx.fillStyle = "rgb(255,70,30)";
      bhCtx.fillRect(0, 0, bloomH.width, bloomH.height);
    }
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.55; ctx.drawImage(bloomA, 0, 0, W, H);
    ctx.globalAlpha = 0.3; ctx.drawImage(bloomB, 0, 0, W, H);
    if (warmth > 0.5) {
      ctx.globalAlpha = (warmth - 0.5) * 0.32;
      ctx.drawImage(bloomH, 0, 0, W, H);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    // Light falloff toward the frame edges.
    const r = Math.hypot(W, H) / 2;
    g = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r * 1.05);
    g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(4,8,10,0.55)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  const fl = { k: 0, until: 0, next: 6000 };
  function flicker(now) {
    if (reduce.matches) return;
    if (now > fl.next) {
      fl.k = Math.floor((zc - ROW0) / ROW_GAP) + 2 + Math.floor(rand() * 6);
      fl.x = [-0.78, 0, 0.78][Math.floor(rand() * 3)];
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
    const X = (wx) => cx + (f * wx) / z, Y = (wy) => cy - (f * wy) / z;
    c.fillStyle = rgba(C[coat], alpha);
    c.beginPath(); c.arc(X(x), Y(top - 0.1), 0.095 * sc, 0, Math.PI * 2); c.fill();
    // shoulders to hips
    c.beginPath();
    c.moveTo(X(x - 0.2), Y(top - 0.26)); c.lineTo(X(x + 0.2), Y(top - 0.26));
    c.lineTo(X(x + 0.14), Y(YF + 0.85)); c.lineTo(X(x - 0.14), Y(YF + 0.85));
    c.closePath(); c.fill();
    // legs, scissoring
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
    if ("filter" in sctx) sctx.filter = `blur(${Math.max(0.6, 0.9 * dpr)}px)`;
    sctx.drawImage(figLayer, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(soft, 0, 0, W, H);
  }

  // ---------- signs, the door ----------
  const signs = [...document.querySelectorAll(".sign")];
  const portal = document.querySelector(".portal");
  const routeStops = [...document.querySelectorAll(".route-stop[data-stop]")];
  const stopEls = [...document.querySelectorAll(".stop")];
  const smooth = (t) => t * t * (3 - 2 * t);
  const clamp01 = (v) => Math.min(1, Math.max(0, v));

  function layout() {
    resize();
    const vw = window.innerWidth, vh = window.innerHeight;
    const fCss = f / dpr;
    signs.forEach((el) => {
      el.style.transform = "none";
      el._base = el.offsetWidth;
      // Read at close to natural size: never shrink type below its CSS size.
      const target = Math.min(el._base, vw * (phone ? 0.92 : 0.5));
      el._zread = (fCss * Number(el.dataset.w)) / target;
    });
    signs[0]._z = signs[0]._zread;
    signs.forEach((el) => { if (el.dataset.z) el._z = Number(el.dataset.z); });
    const doorRead = (fCss * (DOOR_TOP - YF)) / (vh * (phone ? 0.5 : 0.66));
    stops = [0, signs[1]._z - signs[1]._zread, signs[2]._z - signs[2]._zread, DOOR_Z - doorRead];
    apply();
  }

  let portalActive = false;
  function place() {
    const fCss = f / dpr, cxC = cx / dpr, cyC = cy / dpr;
    for (const el of signs) {
      // Passed and distant signs fade but stay in the tab order; focusing one walks back to it.
      const zr = Math.max(0.3, el._z - zc);
      const ws = Number(el.dataset.w), ys = Number(el.dataset.y), xs = phone ? 0 : Number(el.dataset.x || 0);
      const s = (fCss * ws) / zr / el._base;
      const x = cxC + (fCss * xs) / zr, y = cyC - (fCss * ys) / zr;
      const o = el._z - zc < 0.3 ? 0 : Math.min(clamp01((zr - 0.3) / 0.45), clamp01((19 - zr) / 6));
      el.style.visibility = "visible";
      el.style.opacity = o.toFixed(3);
      el.style.pointerEvents = o > 0.5 ? "" : "none";
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${s.toFixed(4)})`;
      el.style.zIndex = String(200 - Math.round(zr * 4));
    }
    if (portal) {
      const zr = DOOR_Z + DOOR_DEPTH - zc;
      const s = (fCss * DOOR_W * 2) / zr / 124;
      const yTop = cyC - (fCss * DOOR_TOP) / zr;
      portal.style.transform = `translate3d(${cxC.toFixed(1)}px, ${yTop.toFixed(1)}px, 0) translateX(-50%) scale(${s.toFixed(4)})`;
      portal.style.setProperty("--plate", clamp01((s - 0.9) / 0.6).toFixed(3));
      portalActive = zr < 14;
    }
  }

  // ---------- walking: one input, one stop ----------
  let t = 0, glide = null;
  const train = document.createElement("span");
  train.className = "route-train";
  train.setAttribute("aria-hidden", "true");
  document.querySelector(".route")?.append(train);
  function apply() {
    const i = Math.min(stops.length - 2, Math.floor(t));
    const frac = t - i;
    zc = stops[i] + (stops[i + 1] - stops[i]) * frac;
    const here = Math.round(t);
    routeStops.forEach((a) => {
      const s = Number(a.dataset.stop);
      const on = s === here || (s === 1 && here === 2);
      a.classList.toggle("is-here", on);
      if (on) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current");
    });
    // The train slides along the route line between stations.
    const dots = routeStops.map((a) => a.querySelector(".dot"));
    if (dots.length === 3 && dots[0].offsetParent) {
      const base = train.parentElement.getBoundingClientRect();
      const c = dots.map((d) => { const r = d.getBoundingClientRect(); return r.left + r.width / 2 - base.left; });
      const xs = [c[0], c[1] - 5, c[1] + 5, c[2]];
      const k = Math.min(2, Math.floor(t)), f2 = t - k;
      train.style.transform = `translateX(${(xs[k] + (xs[k + 1] - xs[k]) * f2).toFixed(1)}px)`;
    }
    dirty = true;
    kick();
  }
  function walkTo(target, ms = 900) {
    target = Math.max(0, Math.min(3, target));
    if (reduce.matches) ms = 0;
    const from = t, t0 = performance.now();
    if (Math.abs(target - from) < 0.001) return;
    glide = { target };
    const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
    const step = (now) => {
      const k = ms ? Math.min(1, (now - t0) / ms) : 1;
      t = from + (target - from) * ease(k);
      apply();
      if (k < 1) requestAnimationFrame(step);
      else { glide = null; lastGlide = performance.now(); hashFor(target); }
    };
    requestAnimationFrame(step);
  }
  const STOP_HASH = ["", "#projects", "#projects", "#door"];
  function hashFor(i) { history.replaceState(null, "", location.pathname + STOP_HASH[Math.round(i)]); }
  function stepBy(d) {
    if (glide || walking) return;
    const here = Math.round(t);
    if (d > 0 && here === 3) { enterDoor(); return; }
    walkTo(here + d);
    lastInput = performance.now();
  }
  // Wheel and trackpad: build up travel past a threshold, then ignore the
  // tail of the gesture's momentum until it goes quiet.
  let acc = 0, lastWheel = 0, lastGlide = 0, lastInput = performance.now();
  window.addEventListener("wheel", (e) => {
    e.preventDefault();
    const now = performance.now();
    const quiet = now - lastWheel > 220;
    lastWheel = now;
    if (glide || (!quiet && now - lastGlide < 700)) { acc = 0; return; }
    if (quiet) acc = 0;
    acc += e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    if (Math.abs(acc) > 60) { stepBy(Math.sign(acc)); acc = 0; }
  }, { passive: false });
  let ty = null, tx = 0;
  window.addEventListener("touchstart", (e) => { if (e.touches.length === 1 && !e.target.closest(".kelvin")) { ty = e.touches[0].clientY; tx = e.touches[0].clientX; } }, { passive: true });
  window.addEventListener("touchmove", (e) => { if (ty !== null) e.preventDefault(); }, { passive: false });
  window.addEventListener("touchend", (e) => {
    if (ty === null) return;
    const dy = ty - e.changedTouches[0].clientY, dx = tx - e.changedTouches[0].clientX;
    ty = null;
    if (Math.abs(dy) > 36 && Math.abs(dy) > Math.abs(dx)) stepBy(Math.sign(dy));
  });
  window.addEventListener("keydown", (e) => {
    if (e.target.closest?.("input, textarea") || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    if (k === "ArrowDown" || k === "PageDown" || (k === " " && !e.shiftKey)) { e.preventDefault(); stepBy(1); }
    else if (k === "ArrowUp" || k === "PageUp" || (k === " " && e.shiftKey)) { e.preventDefault(); stepBy(-1); }
    else if (k === "Home") { e.preventDefault(); walkTo(0, 1200); }
    else if (k === "End") { e.preventDefault(); walkTo(3, 1200); }
  });
  // The route line walks you there; "photographs" walks to the door, and again goes through.
  routeStops.forEach((a) => a.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const s = Number(a.dataset.stop);
    if (s === 3 && Math.round(t) === 3) { enterDoor(); return; }
    walkTo(s, 900 + Math.abs(s - t) * 200);
  }));
  function fromHash() {
    const i = { "#projects": 1, "#door": 3, "#top": 0 }[location.hash];
    return i ?? 0;
  }
  // A breath at the entrance: the camera leans in and settles back, once.
  let breathed = false;
  function breathe(now) {
    if (breathed || reduce.matches || glide || Math.round(t) !== 0 || now - lastInput < 3000) return;
    breathed = true;
    const t0 = performance.now();
    const step = (n) => {
      const k = Math.min(1, (n - t0) / 1800);
      if (glide || Math.round(t) !== 0) return;
      t = 0.12 * Math.sin(k * Math.PI);
      apply();
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    routeStops[1]?.classList.add("is-next");
    setTimeout(() => routeStops[1]?.classList.remove("is-next"), 1600);
  }

  // ---------- loop ----------
  let dirty = true, raf = 0, last = 0, visible = true;
  function frame(now) {
    raf = 0;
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
    if (dirty || walking) { dirty = false; drawScene(now); place(); }
    if (animate || walking) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }

  ["pointermove", "keydown", "wheel", "touchstart"].forEach((ev) => window.addEventListener(ev, () => { lastInput = performance.now(); kick(); }, { passive: true }));
  let lastW = window.innerWidth, rt = 0;
  window.addEventListener("resize", () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      if (Math.abs(window.innerWidth - lastW) < 2 && Math.abs(H / dpr - canvas.getBoundingClientRect().height) < 120) return;
      lastW = window.innerWidth;
      layout();
    }, 120);
  });
  document.addEventListener("visibilitychange", kick);
  reduce.addEventListener?.("change", kick);
  window.addEventListener("kelvin", () => { recolour(); dirty = true; kick(); });

  // Tabbing to a sign walks you to it.
  document.querySelectorAll(".sign, .portal").forEach((el) => {
    el.addEventListener("focusin", () => {
      const s = Number(el.dataset.stop);
      if (Math.round(t) !== s && !glide) walkTo(s);
    });
  });

  // Through the door: walk in, the light blows out, the archive fades up.
  let walking = false;
  portal?.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    enterDoor();
  });
  function enterDoor() {
    if (walking) return;
    if (reduce.matches) { location.href = portal.href; return; }
    walking = true;
    try { sessionStorage.setItem("sd-door", "1"); } catch (err) {}
    const z0 = zc, z1 = DOOR_Z + DOOR_DEPTH - 0.35, t0 = performance.now();
    document.body.classList.add("is-entering");
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 520);
      zc = z0 + (z1 - z0) * (1 - (1 - k) ** 3);
      if (k < 1) requestAnimationFrame(step);
      else location.href = portal.href;
    };
    requestAnimationFrame(step);
    kick();
  }
  window.addEventListener("pageshow", (e) => { if (e.persisted) { walking = false; document.body.classList.remove("is-entering"); apply(); } });

  // ---------- sign art ----------
  const NS = "http://www.w3.org/2000/svg";
  const svgEl = (name, attrs) => { const n = document.createElementNS(NS, name); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };

  // A dot-matrix globe that turns. Land is a coarse 10-degree map, drawn from
  // rough continent outlines (it's a sign, not an atlas).
  const LAND = [
    // [lon0, lat0, lon1, lat1] boxes, unioned
    [-165, 55, -60, 72], [-130, 30, -60, 55], [-118, 15, -85, 30], [-90, 8, -77, 15], [-80, -55, -35, 10], [-75, -20, -40, 5],
    [-55, 60, -20, 82], [-10, 36, 40, 70], [-17, -35, 50, 36], [40, -26, 50, -12], [40, 10, 145, 75], [68, 8, 90, 30],
    [95, -8, 120, 20], [100, 20, 125, 40], [130, 30, 145, 45], [113, -38, 153, -12], [-180, -90, 180, -65], [165, -47, 178, -35],
  ];
  const isLand = (lon, lat) => LAND.some(([a, b, c, d]) => lon >= a && lon <= c && lat >= b && lat <= d);
  const globe = document.querySelector(".art-globe");
  let globeDots = [];
  if (globe) {
    for (let lat = -80; lat <= 80; lat += 8) for (let lon = -180; lon < 180; lon += 8) {
      const d = svgEl("circle", { r: 3.2 });
      d._lat = lat * Math.PI / 180; d._lon = lon * Math.PI / 180; d._land = isLand(lon + 4, lat + 4);
      globe.append(d); globeDots.push(d);
    }
    globe.append(svgEl("circle", { cx: 110, cy: 110, r: 98, class: "rim" }));
  }
  let spin = 0;
  function drawGlobe() {
    const tilt = 0.32;
    for (const d of globeDots) {
      const lon = d._lon + spin;
      const x = Math.cos(d._lat) * Math.sin(lon), y = Math.sin(d._lat), z = Math.cos(d._lat) * Math.cos(lon);
      const y2 = y * Math.cos(tilt) - z * Math.sin(tilt), z2 = y * Math.sin(tilt) + z * Math.cos(tilt);
      if (z2 < 0) { d.setAttribute("opacity", "0"); continue; }
      d.setAttribute("cx", (110 + x * 96).toFixed(1));
      d.setAttribute("cy", (110 - y2 * 96).toFixed(1));
      d.setAttribute("opacity", d._land ? "1" : (0.16 + z2 * 0.1).toFixed(2));
      d.setAttribute("class", d._land ? "land" : "sea");
    }
  }
  // A bargraph that scrolls slowly, like an LCD level meter.
  const bars = document.querySelector(".art-bars");
  const barEls = [];
  if (bars) {
    for (let i = 0; i < 28; i++) { const r = svgEl("rect", { x: 14 + i * 7, width: 5, class: "bar" }); bars.append(r); barEls.push(r); }
    bars.append(svgEl("rect", { x: 12, y: 198, width: 196, height: 1.5, class: "axis" }));
  }
  let scroll = 0;
  function drawBars() {
    barEls.forEach((r, i) => {
      const t = i + scroll;
      const v = 0.45 + 0.22 * Math.sin(t / 4.5) + 0.16 * Math.sin(t * 1.7 + 0.4) + 0.12 * Math.cos(t * 0.61);
      const h = Math.max(8, Math.min(1, v) * 170);
      r.setAttribute("y", (196 - h).toFixed(1)); r.setAttribute("height", h.toFixed(1));
      r.setAttribute("class", i === 19 ? "bar peak" : "bar");
    });
  }
  drawGlobe(); drawBars();
  let artLast = 0;
  (function artTick(now) {
    if (!reduce.matches && !document.hidden && now - artLast > 66) {
      const dt = (now - artLast) / 1000; artLast = now;
      if (dt < 1) { spin += dt * 0.105; scroll += dt * 0.6; drawGlobe(); drawBars(); }
    } else if (artLast === 0) artLast = now;
    requestAnimationFrame(artTick);
  })(0);

  // ---------- photographs through the door: a slide projector ----------
  const win = document.querySelector(".portal-window");
  const countEl = document.querySelector(".portal-count");
  let slides = [], cur = 0;
  function showSlide(i) {
    if (!slides.length) return;
    const prev = slides[cur];
    cur = (i + slides.length) % slides.length;
    const s = slides[cur];
    doorTint = s.tint;
    win.style.backgroundColor = s.avg;
    win.classList.add("is-advancing");
    setTimeout(() => {
      prev?.img.classList.remove("on");
      s.img.classList.add("on");
      win.classList.remove("is-advancing");
      dirty = true; kick();
    }, 90);
  }
  fetch("/photos/manifest.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : { photos: [] }))
    .catch(() => ({ photos: [] }))
    .then((data) => {
      const photos = data.photos || [];
      if (countEl && photos.length) countEl.textContent = String(photos.length);
      if (!win || !photos.length) return;
      const chosen = photos.filter((p) => p.cover).concat(photos.filter((p) => p.featured && !p.cover));
      const list = chosen.length ? chosen : photos.slice(0, 8);
      slides = list.map((p, i) => {
        const img = new Image();
        img.alt = "";
        img.decoding = "async";
        img.loading = i < 2 ? "eager" : "lazy";
        img.src = p.src.m;
        win.append(img);
        const c = parseInt((p.avg || "#ffffff").slice(1), 16);
        return { img, avg: p.avg || "#fff", tint: [c >> 16, (c >> 8) & 255, c & 255] };
      });
      cur = 0;
      slides[0].img.classList.add("on");
      doorTint = slides[0].tint;
      win.style.backgroundColor = slides[0].avg;
      dirty = true; kick();
      setInterval(() => {
        if (portalActive && !reduce.matches && !document.hidden && slides.length > 1) showSlide(cur + 1);
      }, 7000);
    });

  if ("IntersectionObserver" in window) new IntersectionObserver((e) => { visible = e[0].isIntersecting; kick(); }).observe(canvas);
  recolour();
  const start = () => { t = fromHash(); layout(); canvas.classList.add("is-ready"); kick(); };
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start);
  document.fonts?.ready.then(() => layout());
})();
