// Fluorescent corridor, drawn live. No photographs: everything here is geometry.
// The scene is rendered close to neutral grey; the blue comes from the white
// balance layer on top (see #wb in index.html), the way auto white balance and
// fluorescent tubes pushed so many photographs from around 2000 into cyan.
(() => {
  const canvas = document.getElementById("corridor");
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

  let W = 0, H = 0, dpr = 1, f = 1, cx = 0, cy = 0;
  let base = null;
  let figLayer = null, fctx = null, softLayer = null, sctx = null;
  const FS = 0.25; // figures are drawn at quarter size, then scaled up soft
  const ZN = 0.5, ZF = 30, XW = 1.2, YF = -1, YC = 1.1;

  const P = (x, y, z) => [cx + (f * x) / z, cy - (f * y) / z];

  function quad(c, pts) {
    c.beginPath();
    pts.forEach(([x, y, z], i) => {
      const [sx, sy] = P(x, y, z);
      i ? c.lineTo(sx, sy) : c.moveTo(sx, sy);
    });
    c.closePath();
  }

  // Deterministic pseudo-random so the corridor is the same on every visit.
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  function buildBase() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, rect.width < 700 ? 1.25 : 1.5);
    W = Math.max(1, Math.round(rect.width * dpr));
    H = Math.max(1, Math.round(rect.height * dpr));
    canvas.width = W;
    canvas.height = H;
    f = 0.85 * Math.min(W, H);
    cx = W * (rect.width < 700 ? 0.56 : 0.62);
    cy = H * 0.43;

    figLayer = document.createElement("canvas");
    figLayer.width = Math.max(1, Math.round(W * FS));
    figLayer.height = Math.max(1, Math.round(H * FS));
    fctx = figLayer.getContext("2d");
    softLayer = document.createElement("canvas");
    softLayer.width = figLayer.width;
    softLayer.height = figLayer.height;
    sctx = softLayer.getContext("2d");

    base = document.createElement("canvas");
    base.width = W;
    base.height = H;
    const c = base.getContext("2d");
    const blur = (px) => { if ("filter" in c) c.filter = px > 0 ? `blur(${px * dpr}px)` : "none"; };

    // Background: the far end, overexposed.
    c.fillStyle = "#eef2ef";
    c.fillRect(0, 0, W, H);

    // Ceiling.
    const [, ceilFarY] = P(0, YC, ZF);
    let g = c.createLinearGradient(0, 0, 0, ceilFarY);
    g.addColorStop(0, "#3b4241");
    g.addColorStop(1, "#d3dad6");
    c.fillStyle = g;
    quad(c, [[-XW, YC, ZN], [XW, YC, ZN], [XW, YC, ZF], [-XW, YC, ZF]]);
    c.fill();

    // Floor: dark and glossy.
    const [, floorFarY] = P(0, YF, ZF);
    g = c.createLinearGradient(0, H, 0, floorFarY);
    g.addColorStop(0, "#1c2120");
    g.addColorStop(1, "#b4bdb9");
    c.fillStyle = g;
    quad(c, [[-XW, YF, ZN], [XW, YF, ZN], [XW, YF, ZF], [-XW, YF, ZF]]);
    c.fill();

    // Walls: frosted glass, brighter with distance.
    for (const s of [-1, 1]) {
      const [nearX] = P(s * XW, 0, ZN);
      const [farX] = P(s * XW, 0, ZF);
      g = c.createLinearGradient(nearX, 0, farX, 0);
      g.addColorStop(0, "#4b5553");
      g.addColorStop(0.5, "#b9c4bf");
      g.addColorStop(1, "#f2f6f3");
      c.fillStyle = g;
      quad(c, [[s * XW, YF, ZN], [s * XW, YC, ZN], [s * XW, YC, ZF], [s * XW, YF, ZF]]);
      c.fill();
    }

    // Backlit glass panels between mullions, fluorescent green-white.
    c.globalCompositeOperation = "lighter";
    for (const s of [-1, 1]) {
      for (let z = 0.9, i = 0; z < ZF - 2; z += 1.7, i++) {
        if ((i + (s > 0 ? 1 : 0)) % 3 === 2) continue;
        const a = 0.16 + 0.2 * Math.min(1, z / 10);
        c.fillStyle = `rgba(214,240,220,${a})`;
        quad(c, [[s * XW, -0.55, z + 0.12], [s * XW, 0.95, z + 0.12], [s * XW, 0.95, z + 1.55], [s * XW, -0.55, z + 1.55]]);
        c.fill();
      }
    }
    c.globalCompositeOperation = "source-over";

    // Mullions.
    c.lineWidth = Math.max(1, dpr);
    for (const s of [-1, 1]) {
      for (let z = 0.9; z < ZF; z += 1.7) {
        const a = Math.max(0.05, 0.32 - z / 60);
        c.strokeStyle = `rgba(235,245,240,${a})`;
        const [x1, y1] = P(s * XW, YF, z);
        const [x2, y2] = P(s * XW, YC, z);
        c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
      }
    }

    // Floor grid, like the checked runner in a lit gallery corridor.
    c.save();
    quad(c, [[-XW, YF, ZN], [XW, YF, ZN], [XW, YF, ZF], [-XW, YF, ZF]]);
    c.clip();
    for (let x = -XW + 0.3; x < XW; x += 0.3) {
      c.strokeStyle = "rgba(200,215,210,0.09)";
      const [x1, y1] = P(x, YF, ZN);
      const [x2, y2] = P(x, YF, ZF);
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
    }
    for (let z = ZN + 0.4; z < ZF; z += 0.8) {
      c.strokeStyle = `rgba(200,215,210,${Math.max(0.02, 0.12 - z / 200)})`;
      const [x1, y1] = P(-XW, YF, z);
      const [x2] = P(XW, YF, z);
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y1); c.stroke();
    }

    // Reflections of the ceiling lights in the floor.
    c.globalCompositeOperation = "lighter";
    for (let z = 1.2; z < ZF - 1; z += 2.2) {
      blur(Math.max(8, 70 / z));
      c.fillStyle = "rgba(235,250,240,0.11)";
      const yr = YF - (YC - YF);
      quad(c, [[-0.38, yr, z - 0.6], [0.38, yr, z - 0.6], [0.38, yr, z + 1.6], [-0.38, yr, z + 1.6]]);
      c.fill();
    }
    blur(0);
    c.restore();

    // Ceiling light panels: glow pass, then crisp core.
    c.globalCompositeOperation = "lighter";
    for (let z = 1.2; z < ZF - 1; z += 2.2) {
      blur(Math.max(4, 60 / z));
      c.fillStyle = "rgba(225,245,230,0.55)";
      quad(c, [[-0.6, YC, z - 0.2], [0.6, YC, z - 0.2], [0.6, YC, z + 1.1], [-0.6, YC, z + 1.1]]);
      c.fill();
    }
    blur(0);
    c.globalCompositeOperation = "source-over";
    for (let z = 1.2; z < ZF - 1; z += 2.2) {
      c.fillStyle = "#fbfffc";
      quad(c, [[-0.45, YC, z], [0.45, YC, z], [0.45, YC, z + 0.9], [-0.45, YC, z + 0.9]]);
      c.fill();
    }

    // The doorway at the end, blown out.
    c.globalCompositeOperation = "lighter";
    blur(18);
    c.fillStyle = "rgba(255,255,255,0.8)";
    quad(c, [[-0.55, YF, ZF], [0.55, YF, ZF], [0.55, 0.8, ZF], [-0.55, 0.8, ZF]]);
    c.fill();
    blur(0);
    c.globalCompositeOperation = "source-over";
    c.fillStyle = "#ffffff";
    quad(c, [[-0.45, YF, ZF], [0.45, YF, ZF], [0.45, 0.7, ZF], [-0.45, 0.7, ZF]]);
    c.fill();

    // Light falloff toward the frame edges.
    const r = Math.hypot(W, H) / 2;
    g = c.createRadialGradient(cx, cy, r * 0.15, cx, cy, r * 1.05);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(5,10,12,0.42)");
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
  }

  // People, caught by a long exposure: the structure stays sharp, they smear.
  const figures = [];
  function spawn(fig, anywhere) {
    const towards = rand() < 0.5;
    fig.x = (rand() * 1.8 - 0.9);
    fig.z = anywhere ? 4 + rand() * 16 : towards ? 18 + rand() * 7 : 3.6 + rand() * 2;
    fig.vz = (towards ? -1 : 1) * (0.3 + rand() * 0.9);
    fig.vx = (rand() < 0.5 ? -1 : 1) * (0.12 + rand() * 0.5);
    fig.light = rand() < 0.35;
    fig.h = 1.6 + rand() * 0.25;
    return fig;
  }
  for (let i = 0; i < 7; i++) figures.push(spawn({}, true));

  function drawFigure(ctx, fig) {
    const samples = 26, step = 0.05; // ~0.9 s shutter
    for (let k = 0; k < samples; k++) {
      const z = fig.z - fig.vz * k * step;
      const x = fig.x - fig.vx * k * step;
      if (z < 3 || z > ZF - 2) continue;
      const a = k === 0 ? 0.2 : 0.06 * (1 - k / samples) + 0.01;
      const top = YF + fig.h;
      const [lx, ty] = P(x - 0.13, top - 0.22, z);
      const [rx, by] = P(x + 0.13, YF, z);
      const rgb = fig.light ? "236,244,240" : "10,18,20";
      const grad = ctx.createLinearGradient(0, ty, 0, by);
      grad.addColorStop(0, `rgba(${rgb},${a})`);
      grad.addColorStop(0.55, `rgba(${rgb},${a * 0.9})`);
      grad.addColorStop(1, `rgba(${rgb},${a * 0.15})`);
      ctx.fillStyle = grad;
      const w = rx - lx, hgt = by - ty;
      const rr = w * 0.45;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(lx, ty, w, hgt, [rr, rr, w * 0.15, w * 0.15]);
      else ctx.rect(lx, ty, w, hgt);
      ctx.fill();
      const [hx, hy] = P(x, top - 0.1, z);
      ctx.fillStyle = `rgba(${rgb},${a})`;
      ctx.beginPath();
      ctx.arc(hx, hy, (f * 0.085) / z, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  let flicker = { panelZ: 0, until: 0, next: 4000 };
  function drawFrame(now) {
    ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(base, 0, 0);
    // Sort far to near so nearer figures overlap.
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.clearRect(0, 0, figLayer.width, figLayer.height);
    fctx.setTransform(FS, 0, 0, FS, 0, 0);
    figures.sort((a, b) => b.z - a.z).forEach((fig) => drawFigure(fctx, fig));
    sctx.clearRect(0, 0, softLayer.width, softLayer.height);
    if ("filter" in sctx) sctx.filter = `blur(${Math.max(1, 1.6 * dpr)}px)`;
    sctx.drawImage(figLayer, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(softLayer, 0, 0, W, H);

    // A tube that won't settle.
    if (now > flicker.next) {
      flicker.panelZ = 1.2 + 2.2 * Math.floor(1 + rand() * 6);
      flicker.until = now + 260 + rand() * 300;
      flicker.next = now + 6000 + rand() * 9000;
    }
    if (now < flicker.until && Math.sin(now / 23) > 0) {
      ctx.fillStyle = "rgba(40,46,44,0.75)";
      const z = flicker.panelZ;
      quad(ctx, [[-0.47, YC, z - 0.02], [0.47, YC, z - 0.02], [0.47, YC, z + 0.92], [-0.47, YC, z + 0.92]]);
      ctx.fill();
    }
  }

  let last = 0, running = false, visible = true, raf = 0;
  function tick(now) {
    raf = 0;
    if (!running) return;
    const dt = Math.min(0.1, (now - last) / 1000 || 0);
    if (dt >= 1 / 32) {
      last = now;
      for (const fig of figures) {
        fig.z += fig.vz * dt;
        fig.x += fig.vx * dt;
        if (fig.z < 3.2 || fig.z > ZF - 3 || Math.abs(fig.x) > 1.05) spawn(fig, false);
      }
      drawFrame(now);
    }
    raf = requestAnimationFrame(tick);
  }

  function update() {
    const shouldRun = visible && !document.hidden && !reduce.matches;
    if (shouldRun && !running) {
      running = true;
      last = performance.now();
      if (!raf) raf = requestAnimationFrame(tick);
    } else if (!shouldRun) {
      running = false;
      drawFrame(performance.now());
    }
  }

  function init() {
    buildBase();
    drawFrame(0);
    canvas.classList.add("is-ready");
    update();
  }

  let resizeTimer = 0;
  let lastWidth = canvas.getBoundingClientRect().width;
  window.addEventListener("resize", () => {
    const w = canvas.getBoundingClientRect().width;
    // Ignore height-only changes (mobile browser bars) to avoid redraw jank.
    if (Math.abs(w - lastWidth) < 2) return;
    lastWidth = w;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { buildBase(); drawFrame(performance.now()); }, 150);
  });
  document.addEventListener("visibilitychange", update);
  reduce.addEventListener?.("change", update);
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      visible = entries[0].isIntersecting;
      update();
    }).observe(canvas);
  }

  // White balance: a camera set for warm light renders the scene cold.
  const wb = document.getElementById("wb");
  const wbLayer = document.querySelector(".wb-layer");
  const wbOut = document.getElementById("wb-out");
  const stops = [
    [2800, [132, 186, 255]],
    [3600, [192, 224, 242]],
    [4400, [222, 240, 240]],
    [5200, [250, 250, 246]],
    [6100, [255, 236, 206]],
    [7000, [255, 214, 160]],
  ];
  function tint(k) {
    for (let i = 1; i < stops.length; i++) {
      if (k <= stops[i][0]) {
        const [k0, c0] = stops[i - 1], [k1, c1] = stops[i];
        const t = (k - k0) / (k1 - k0);
        return c0.map((v, j) => Math.round(v + (c1[j] - v) * t));
      }
    }
    return stops[stops.length - 1][1];
  }
  function applyWB() {
    if (!wb || !wbLayer) return;
    const k = Number(wb.value);
    const [r, g, b] = tint(k);
    wbLayer.style.backgroundColor = `rgb(${r} ${g} ${b})`;
    if (wbOut) wbOut.textContent = `${k.toLocaleString("en-US")} K`;
    wb.setAttribute("aria-valuetext", `${k} kelvin`);
  }
  wb?.addEventListener("input", applyWB);
  applyWB();

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
