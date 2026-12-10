// Portal: the projects open inside the corridor.
//
// /krisha-mapper and /spotify-explorer are routes of the home page. Activating a
// project sign (corridor:select) pushes the route, the corridor swings round and
// flies into the black opening by the sign (corridor.enter), and the app comes
// forward out of the black: an <iframe> of its own subdomain. Subdomains are the
// same site as seanduncan.dev, so the app keeps exactly the same storage (local
// storage, IndexedDB, cookies, service worker) as when it is visited directly.
// The frame exists only while the app is open (iOS memory); the corridor is
// paused and hidden meanwhile.
//
// Loading: on select the app's address is probed (a no-cors HEAD: it rejects
// only on a real network failure). The frame is made, unseen, once the flight
// has turned to the dark (corridor:veil), so the app starts while you fly in.
// Once it is ready (its {sd:"ready"}, or its load event: see SPEAKS) and the
// screen is black, it holds briefly on the black and comes forward out of it.
// Offline, unreachable or refused apps get the fail state instead; the
// browser's own error page is never shown.
//
// Leaving (the exit sign, Escape, browser Back, or {sd:"exit"} from the app):
// the app turns away about the edge of its opening and falls back into the
// black, then the corridor turns from the opening back to the hallway and
// settles at the sign (corridor.leave). Back while still flying in: if the
// corridor offers turnBack(id, {instant}) (a promise that turns the flight round
// from where it is and settles at the sign, or null when no entering flight is
// in the air), the flight reverses there; otherwise it finishes, then turns back.
//
// History: an open app is always one entry ahead of a hallway entry (a direct
// load of /krisha-mapper makes the hallway entry first), so Back from an app
// always lands in the hallway, and Forward opens it again. The app's own
// entries (its hash views) sit between them; the exit sign skips past them.
// When the browser animates Back/Forward itself (iOS edge swipe), the portal
// doesn't animate on top of it.
//
// Messages an app may send (see SPEAKS):
//   parent.postMessage({ sd: "ready" }, "https://seanduncan.dev")  at first paint
//   parent.postMessage({ sd: "exit" }, "https://seanduncan.dev")   Escape at its root view (optional)
//
// Local testing only (localhost): localStorage "sd-portal-dev" may map project
// ids to stand-in origins, e.g. {"krisha-mapper": "http://localhost:8791/"},
// and replace SPEAKS / GUARDED with lists in "@speaks" / "@guarded".

const M = window.machine || {};
const DUR = M.DUR || { 1: 120, 2: 240, 3: 700, 4: 1600 };
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const EASE = "cubic-bezier(0.2, 0.7, 0.1, 1)";
const EASE_IN = "cubic-bezier(0.5, 0, 0.9, 0.4)";
const FAIL_MS = 12000;   // then say it didn't load
const PROBE_MS = 8000;   // a probe that hasn't answered by then is "slow", not "down"
const GRACE_MS = 1500;   // after load, how long an app that must say ready has to say it
const RECEDE = 600;      // the app turning away into the black
const EASE_RECEDE = "cubic-bezier(0.33, 0.12, 0.8, 0.6)"; // moves at once, leaves at speed
const RECEDE_HALL = 0.3; // the hall starts turning back this far into the recede
const REVEAL = 680;      // the app coming forward out of the black
const EASE_REVEAL = "cubic-bezier(0.45, 0, 0.2, 1)"; // a toe, then a long settle
const HOLD_MIN = 120, FLOOR_MS = 420, HOLD_MAX = 250, HOLD_HARD = 1200; // on black before the reveal (see settle())
const STAGE_FLOOR = 0.004; // the waiting app's opacity on the black: the same as portal.css --stage-floor
const corridor = () => (window.corridor && typeof window.corridor.enter === "function" ? window.corridor : null);
const frames = (n = 1) => new Promise((r) => { const f = () => (--n <= 0 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const later = (ms) => new Promise((r) => setTimeout(r, ms));
const nav = window.navigation && typeof window.navigation.traverseTo === "function" ? window.navigation : null;
const store = (fn) => { try { return fn(window.sessionStorage); } catch (e) { return null; } };

// Apps that post {sd:"ready"} at first paint: a frame is shown as soon as its
// app says so (any app's message is used, to show it before its load event).
// An app of these that loads but stays silent is either an older build of it
// (Krisha Mapper's service worker serves the previous version once more after
// an update) or not the app at all: a page the browser refused to show in a
// frame, or an error page. A cross-origin frame can't be looked into to tell
// which, so:
//  - GUARDED apps, whose host limits who may frame them (frame-ancestors), are
//    only ever shown on their message: a refused frame fires load on the
//    browser's error page, a white page, and it must never come forward.
//  - The others can't be refused. Silent, they're taken for an older build and
//    shown on load, until this browser has once heard them say ready; from then
//    on only the message shows them (an error page never comes forward again).
const SPEAKS = new Set(["krisha-mapper", "spotify-explorer"]);
const GUARDED = new Set(["spotify-explorer"]);
const HEARD = "sd-portal-heard"; // localStorage: ids of apps heard saying ready here
const local = (fn) => { try { return fn(window.localStorage); } catch (e) { return null; } };
const heard = (id) => (local((s) => s.getItem(HEARD)) || "").split(" ").includes(id);
function hear(id) {
  if (!heard(id)) local((s) => s.setItem(HEARD, `${s.getItem(HEARD) || ""} ${id}`.trim()));
}

// ---------- projects ----------
const DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
function devCfg() {
  if (!DEV) return {};
  try { return JSON.parse(localStorage.getItem("sd-portal-dev") || "null") || {}; } catch (e) { return {}; }
}
function project(id) {
  const sign = document.getElementById(id);
  if (!sign || !sign.matches("a.sign-project")) return null;
  const c = corridor()?.projects?.find?.((p) => p.id === id) || {};
  const title = c.title || sign.querySelector(".sign-title")?.textContent.trim() || id;
  const home = c.url || sign.href; // the real subdomain (production)
  const dev = devCfg();
  const has = (k, set) => (Array.isArray(dev[k]) ? dev[k].includes(id) : set.has(id));
  const speaks = has("@speaks", SPEAKS);
  // Only its own message shows it (see SPEAKS).
  const strict = speaks && (has("@guarded", GUARDED) || heard(id));
  return { id, title, home, url: dev[id] || home, speaks, strict, side: c.side || (Number(sign.dataset.x) < 0 ? "left" : "right"), sign };
}
const routeOf = (path) => {
  const m = /^\/([a-z0-9-]+)\/?$/.exec(path);
  return m && project(m[1]) ? m[1] : null;
};
const originOf = (url) => { try { return new URL(url, location.href).origin; } catch (e) { return ""; } };
function withHash(url, hash) {
  if (!hash || hash === "#") return url;
  try { const u = new URL(url, location.href); u.hash = hash; return u.href; } catch (e) { return url; }
}

// Warm the connection while the corridor is still moving.
const warmed = new Set();
function warm(p, rel = "preconnect") {
  const origin = originOf(p.url);
  if (!origin || warmed.has(rel + origin)) return;
  warmed.add(rel + origin);
  const l = document.createElement("link");
  l.rel = rel;
  l.href = origin;
  document.head.append(l);
}

// Is the app's address answering? A no-cors request resolves with an opaque
// (or, for an HTML page, filtered/empty) response whenever the server answers,
// and rejects only when the network fails: offline, DNS, refused, TLS. It also
// opens the connection the frame will use (same site, with credentials).
function probe(url) {
  if (navigator.onLine === false) return Promise.resolve("down");
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = setTimeout(() => ctl?.abort(), PROBE_MS);
  let req;
  try {
    req = fetch(url, { method: "HEAD", mode: "no-cors", cache: "no-store", credentials: "include", signal: ctl?.signal });
  } catch (e) {
    clearTimeout(timer);
    return Promise.resolve("slow"); // can't tell
  }
  return req.then(() => "ok", (e) => (e && e.name === "AbortError" ? "slow" : "down")).finally(() => clearTimeout(timer));
}

// ---------- the view ----------
const ARROW_BACK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M14 8H3M7.5 3.5 3 8l4.5 4.5"/></svg>';
const ARROW_OUT = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 11.5 11.5 4.5M6 4.5h5.5V10"/></svg>';
const ARROW_AGAIN = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 8.5A5 5 0 1 1 11.2 4.3M12.5 1.5v3.5H9"/></svg>';
const hostOf = (url) => { try { return new URL(url).host; } catch (e) { return url; } };
// The rail's exit comes after the app's name in the document (it is drawn on the
// left all the same), so it is the stop just before the app: Shift+Tab from the
// app's first control lands on it. The exit is the hall's compact lit plate
// (machine.css .lit-plate.is-s) with its tab holding the arrow, like every
// "close"; the name carries its sign's number ("01") in a dark tab.
function build(p) {
  const view = document.createElement("section");
  view.className = "app-view";
  view.setAttribute("aria-label", p.title);
  view.innerHTML = `
    <div class="app-rail">
      <a class="app-name" href=""><span class="app-name-plate"><span class="num-cell app-name-tab" hidden></span><span class="app-name-text"></span>${ARROW_OUT}</span></a>
      <button class="app-exit lit-plate is-s" type="button"><span class="num-cell">${ARROW_BACK}</span><span class="app-word">exit</span></button>
    </div>
    <p class="app-say visually-hidden" role="status"></p>
    <div class="app-wait" aria-hidden="true"></div>
    <div class="app-fail" role="alert"></div>
    <div class="app-stage"></div>`;
  const name = view.querySelector(".app-name");
  name.href = p.home;
  name.querySelector(".app-name-text").textContent = p.title;
  const tab = p.sign.querySelector(".sign-tab")?.textContent.trim();
  if (tab) Object.assign(name.querySelector(".app-name-tab"), { textContent: tab, hidden: false });
  name.setAttribute("aria-label", `${p.title}, open at ${hostOf(p.home)}`);
  view.querySelector(".app-exit").setAttribute("aria-label", `exit ${p.title}`);
  view.querySelector(".app-exit").addEventListener("click", () => close("ui"));
  document.body.append(view);
  return view;
}

// Didn't load: the shared split-flap board says so (flapboard.js: the 404's and
// the archive's board), with a lit "retry" plate, focused; when it isn't the
// connection, also the app's own address. Built when it fails, so the alert is
// announced as it appears.
function failView(o, offline) {
  const box = o.view.querySelector(".app-fail");
  const lines = offline ? ["no connection"] : [o.p.title, "didn't load"];
  box.innerHTML = `
    <p class="visually-hidden"></p>
    <div class="app-fail-go">
      <button class="app-retry lit-plate" type="button"><span class="num-cell">${ARROW_AGAIN}</span><span class="app-word">retry</span></button>
      ${offline ? "" : `<a class="app-addr" href="">${ARROW_OUT}<span></span></a>`}
    </div>`;
  box.querySelector("p").textContent = offline ? "no connection" : `${o.p.title} didn't load`;
  // The words are the hidden line above (the alert); the board is drawn only.
  const fb = window.flapboard;
  const board = fb ? fb.make(lines) : Object.assign(document.createElement("p"), { className: "app-fail-text", textContent: lines.join(" ") });
  board.setAttribute("aria-hidden", "true");
  box.querySelector(".app-fail-go").before(board);
  const addr = box.querySelector(".app-addr");
  if (addr) {
    addr.href = o.p.home;
    addr.querySelector("span").textContent = `open ${hostOf(o.p.home)}`;
  }
  const again = box.querySelector(".app-retry");
  again.addEventListener("click", () => retry(o));
  // Focus the way forward, unless it's already somewhere on purpose (the rail).
  const a = document.activeElement;
  if (!a || a === document.body || !o.view.contains(a) || a === o.frame) again.focus({ preventScroll: true });
}

// While an app is open the rest of the page is inert and not drawn at all (the
// corridor's canvas, signs and grain give their layers back), the browser bar
// is black and the title names the app.
let inerted = [], oldTheme = null, oldTitle = "";
function shut(on, p) {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (on) {
    inerted = [...document.body.children].filter((el) => !el.classList.contains("app-view") && !el.inert && el.tagName !== "SCRIPT");
    inerted.forEach((el) => (el.inert = true));
    document.body.classList.add("app-open");
    if (meta && oldTheme === null) { oldTheme = meta.content; meta.content = "#000000"; }
    if (!oldTitle) oldTitle = document.title;
    document.title = `${p.title} | sean duncan`;
  } else {
    document.body.classList.remove("app-open");
    inerted.forEach((el) => (el.inert = false));
    inerted = [];
    if (meta && oldTheme !== null) meta.content = oldTheme;
    oldTheme = null;
    if (oldTitle) document.title = oldTitle;
    oldTitle = "";
  }
}

// ---------- open ----------
// state: closed -> entering -> open -> leaving -> closed
// cur: the open app and how its loading stands:
//   net     "pending" | "ok" | "slow" | "down"   (the probe)
//   frame   the iframe, once made;  loaded: its load event;  ready: its {sd:"ready"}
//   dark    the corridor has flown into the black;  live: it is to be shown;  shown: it is on screen
let state = "closed", cur = null, gen = 0, hallKey = null, pushedLen = 0;
let lastInput = "pointer";
let routeHash = ""; // a hash on a deep link, passed through to the app

async function open(id, { push = true, instant = false, ua = false } = {}) {
  if (state !== "closed") return;
  const p = project(id);
  if (!p) return;
  const my = ++gen;
  state = "entering";
  warm(p);
  if (push) pushRoute(id);
  const view = build(p);
  const o = (cur = { p, view, my, frame: null, net: "pending", loaded: false, loadedAt: 0, ready: false, dark: false, darkAt: 0, live: false, shown: false, failed: false, graceOver: false, timers: [], calm: ua });
  instant = instant || ua || reduce.matches;
  const hash = routeHash;
  routeHash = "";
  o.src = withHash(p.url, hash);
  probe(p.url).then((net) => { o.net = net; check(o); });
  watchLong(true); // the app's start-up, seen as long tasks (see settle())
  // A direct load (or reduced motion) is black from the first frame.
  if (instant) view.classList.add("is-dark");
  const c = corridor();
  // The frame is made, unseen, when the flight turns into the dark passage
  // (corridor:veil): from there on the screen is all but black, so the app's
  // start-up (same site: the same renderer as the corridor) can't stutter
  // anything you see. Made at tap time it stalls the swing (frames of 180-370 ms
  // on a phone); made at the black, the app only starts ~0.25 s later. If the
  // corridor never says it's veiling, the frame is made at the black.
  if (instant || !c) frameFor(o);
  else o.unveil = atVeil(id, () => { if (o === cur && state === "entering") { railIn(view); frameFor(o); } });
  try {
    if (c) await c.enter(id, { instant });
    else if (!instant) await fade(view, true);
  } catch (e) { /* the corridor failed to move: carry on from black */ }
  o.unveil?.();
  if (my !== gen) return; // closed while flying in
  railIn(view, false); // no veil came: on at once, not faded over the hold
  view.classList.add("is-dark");
  c?.pause?.();
  // The corridor writes its stop into the hash on arrival; the app route has none.
  if (location.hash && routeOf(location.pathname)) history.replaceState(history.state, "", location.pathname + location.search);
  shut(true, p);
  state = "open";
  o.dark = true;
  o.darkAt = performance.now();
  frameFor(o);
  // The reveal's 3D context, set up now on the black (see portal.css is-poised).
  if (!reduce.matches && !o.calm) view.classList.add("is-poised");
  // The scan line shows from the black (faint, fading in), through the hold
  // before the reveal too: there is always a sign of life.
  if (!o.failed) view.classList.add("is-waiting");
  o.timers.push(setTimeout(() => { if (!o.live) fail(o); }, FAIL_MS));
  check(o);
}

// The rail comes up as the flight goes dark (from the veil, over d2), so it is
// still by the black: nothing in the view may change while the waiting app is
// held on the black (see portal.css), or its tiles are lost and the reveal
// starts on a stall. Written frame by frame; once only.
function railIn(view, fade = true) {
  if (view.classList.contains("is-railed")) return;
  view.classList.add("is-railed");
  if (!fade || reduce.matches || view.classList.contains("is-dark")) return;
  const rail = view.querySelector(".app-rail");
  const t0 = performance.now();
  const f = (t) => {
    const k = Math.min(1, Math.max(0, (t - t0) / DUR[2]));
    rail.style.setProperty("--rail-o", k.toFixed(3));
    if (k < 1 && view.isConnected) requestAnimationFrame(f);
    else rail.style.removeProperty("--rail-o");
  };
  rail.style.setProperty("--rail-o", "0");
  requestAnimationFrame(f);
}

// The corridor says when an entering flight starts to go dark (corridor:veil,
// about 0.2 s before black). Returns a function that stops listening.
function atVeil(id, fn) {
  const on = (e) => {
    if (e.detail?.id && e.detail.id !== id) return;
    off();
    fn();
  };
  const off = () => removeEventListener("corridor:veil", on);
  addEventListener("corridor:veil", on);
  return off;
}

function frameFor(o) {
  if (o.frame || o !== cur || state === "leaving") return;
  // Known to be unreachable: only an app that can say it's ready (it may run
  // offline from its own service worker) is tried; the others fail at once.
  if (o.net === "down" && !o.p.speaks) return;
  const frame = document.createElement("iframe");
  frame.className = "app-frame";
  frame.title = o.p.title;
  frame.allow = "fullscreen; clipboard-write; web-share";
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  frame.tabIndex = -1; // not reachable until it's shown
  frame.addEventListener("load", () => {
    if (o.loaded || o !== cur) return;
    o.loaded = true;
    o.loadedAt = performance.now();
    // Loaded with no connection: that is the browser's error page (or the app
    // from its own service worker, which then says so): only its message shows it.
    if (navigator.onLine === false) o.net = "down";
    // An app that must say it's ready has a moment to say it; a probe that
    // still hasn't answered is stopped being waited for.
    o.timers.push(setTimeout(() => {
      o.graceOver = true;
      if (o.net === "pending") o.net = "slow";
      check(o);
    }, GRACE_MS));
    check(o);
  });
  frame.src = o.src;
  o.view.querySelector(".app-stage").append(frame);
  o.frame = frame;
}

// Messages from the open app: ready (show it now) and exit (Escape at its root).
addEventListener("message", (e) => {
  const o = cur;
  if (!o || !o.frame || e.source !== o.frame.contentWindow || e.origin !== originOf(o.p.url)) return;
  const what = e.data && typeof e.data === "object" ? e.data.sd : null;
  if (what === "ready" && !o.ready) { o.ready = true; hear(o.p.id); check(o); }
  else if (what === "exit" && o.shown && state === "open") { lastInput = "key"; close("ui"); }
});

// Decide, whenever something changes, whether the app can be shown or has failed.
function check(o) {
  if (o !== cur || o.live || state === "leaving") return;
  const proof = o.p.strict || o.net === "down"; // only its own message shows it
  const good = o.ready || (o.loaded && !proof && o.net !== "pending");
  if (good) {
    if (o.dark) reveal(o);
    return;
  }
  if (!o.dark || o.failed) return;
  if (o.net === "down" && !o.frame) return fail(o);
  if (o.net === "down" && !o.p.speaks) return fail(o);
  if (o.loaded && proof && o.graceOver) fail(o);
}

function fail(o) {
  if (o !== cur || o.live || o.failed || state !== "open") return;
  o.failed = true;
  // A frame that can't be shown goes (it may be the browser's error page);
  // one still loading stays, and comes forward if it gets there.
  if (o.frame && (o.loaded || o.net === "down") && !o.ready) { o.frame.remove(); o.frame = null; o.loaded = false; }
  o.view.classList.remove("is-waiting");
  o.view.classList.add("is-failed");
  failView(o, navigator.onLine === false);
}

// Try again (the retry plate, or the connection coming back): a fresh frame and
// probe, the scan line, and the same deadline as the first time.
function retry(o) {
  if (o !== cur || !o.failed || state !== "open") return;
  o.failed = false;
  o.graceOver = false;
  o.loaded = false;
  o.net = "pending";
  o.frame?.remove();
  o.frame = null;
  o.timers.forEach(clearTimeout);
  o.timers = [setTimeout(() => { if (!o.live) fail(o); }, FAIL_MS)];
  o.view.classList.remove("is-failed");
  o.view.classList.add("is-waiting");
  o.view.querySelector(".app-fail").replaceChildren();
  probe(o.p.url).then((net) => { if (o === cur) { o.net = net; check(o); } });
  frameFor(o);
  check(o);
}
addEventListener("online", () => { const o = cur; if (o && o.failed && !o.frame) retry(o); });
// The connection went after the probe answered (mid-flight): what loads now is
// the browser's error page, so the app counts as unreachable (see check()).
addEventListener("offline", () => { const o = cur; if (o && !o.live && (state === "entering" || state === "open")) { o.net = "down"; check(o); } });

// Hold on the black before the app comes forward. The first time the waiting
// app is painted (at the floor, once the screen is black and it has something to
// show) the compositor can stall for a few hundred ms while it rasters it, and
// the app's own start-up (same site, same renderer as this page) can stall a
// frame or two: both must happen on black, not inside the fade. So: at least
// HOLD_MIN after the app is ready, at least FLOOR_MS after the black, then the
// page must be quiet: two calm frames in a row and (where the browser can say)
// an idle moment, so the reveal never starts on a stalled frame (the app's own
// start-up shares this page's main thread). Past HOLD_MAX it settles for any
// frame that isn't itself a stall (never the frame just after one); past
// HOLD_HARD it goes regardless. The black holds meanwhile.
//
// "Calm" and "stall" are measured against this device's own resting frame (the
// fastest of the recent frames): a slow phone that runs steadily at 30 fps is
// calm, not stalled. Where the browser reports long tasks (the app's start-up
// shows up as tasks of its frame), the app is quiet once none has run for
// QUIET_MS; past HOLD_MAX that alone (with a frame that isn't a stall) will do,
// and past HOLD_CAP any frame that isn't a stall.
const QUIET_MS = 150, HOLD_CAP = 600;
let lastLong = -1e9, longObs = null;
function watchLong(on) {
  if (!on) { longObs?.disconnect(); longObs = null; return; }
  if (longObs || typeof PerformanceObserver !== "function" || !(PerformanceObserver.supportedEntryTypes || []).includes("longtask")) return;
  longObs = new PerformanceObserver((l) => { for (const e of l.getEntries()) lastLong = Math.max(lastLong, e.startTime + e.duration); });
  longObs.observe({ type: "longtask" });
}
function settle(o) {
  const min = Math.max(HOLD_MIN, o.darkAt + FLOOR_MS - performance.now());
  const lt = !!longObs;
  return new Promise((done) => {
    const t0 = performance.now();
    const ric = typeof requestIdleCallback === "function";
    let last = 0, calm = 0, idle = !ric, asking = 0;
    const dts = [];
    // Idle must be recent: a slow frame takes it back and asks again.
    const askIdle = () => {
      if (asking) return;
      asking = requestIdleCallback((d) => { asking = 0; if (!d.didTimeout) idle = true; else askIdle(); }, { timeout: 250 });
    };
    if (ric) askIdle();
    const f = (t) => {
      const dt = last ? t - last : 99;
      if (last) { dts.push(dt); if (dts.length > 12) dts.shift(); }
      const base = dts.length ? Math.max(16, Math.min(...dts)) : 16;
      const stall = dt > Math.max(34, base * 2.2);
      if (last) calm = dt < Math.max(24, base * 1.4) ? calm + 1 : 0;
      if (last && !calm && ric) { idle = false; askIdle(); }
      last = t;
      const held = t - t0;
      const quiet = lt && t - lastLong >= QUIET_MS;
      const go = held >= min && (
        (calm >= 2 && idle && (!lt || quiet)) ||
        (held >= min + HOLD_MAX && quiet && !stall) ||
        (held >= min + HOLD_CAP && !stall) ||
        held >= min + HOLD_HARD);
      if (go) {
        if (asking && typeof cancelIdleCallback === "function") cancelIdleCallback(asking);
        if (DEV) window.__sdHold = { held: Math.round(held), min: Math.round(min), calm, idle, quiet, base: Math.round(base), stall, sinceLong: Math.round(t - lastLong) };
        done();
      }
      else requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
}

// The app comes forward out of the black. (live: decided; shown: on screen.)
async function reveal(o) {
  if (o.live) return;
  o.live = true;
  o.timers.forEach(clearTimeout);
  const moving = !reduce.matches && !o.calm;
  if (moving) await settle(o);
  else if (!o.ready && performance.now() - o.loadedAt < 50) await frames(2); // just loaded: its first frame
  watchLong(false);
  if (o !== cur || state !== "open") return;
  const { view, frame } = o;
  const stage = view.querySelector(".app-stage");
  const hadFail = view.classList.contains("is-failed");
  // The reveal's first frame is kept as light as it can be (at 4x CPU it was a
  // 255 ms frame): nothing here reads style or layout, and the focus move into
  // the app (which wakes the app's own focus handling) waits a frame, until the
  // animation is running on the compositor.
  view.classList.remove("is-waiting", "is-failed");
  view.classList.add("is-live");
  o.shown = true;
  // After a retry, focus is on the retry plate, which goes now: into the app at once.
  if (hadFail) { frame?.removeAttribute("tabindex"); frame?.focus({ preventScroll: true }); view.querySelector(".app-fail").replaceChildren(); }
  let started = Promise.resolve();
  if (moving) {
    // 3D only while it moves: the live app is flat and untransformed. Its 3D
    // context was set up on the black (is-poised). The animation holds its last
    // frame until the classes are gone, in the same task: no frame between.
    view.classList.add("is-poised", "is-moving");
    // From the floor it was held at (portal.css --stage-floor); a soft start (a
    // toe: about 0.1 by 150 ms), so it grows out of the black rather than appearing.
    const a = stage.animate(
      [{ opacity: STAGE_FLOOR, transform: "translateZ(-180px)" }, { opacity: 1, transform: "none" }],
      { duration: REVEAL, easing: EASE_REVEAL, fill: "forwards" },
    );
    started = a.ready.then(() => frames(1), () => {});
    a.finished.catch(() => {}).then(() => {
      if (!o.live || state !== "open") return;
      view.classList.remove("is-moving", "is-poised");
      a.cancel();
    });
  } else view.classList.remove("is-poised");
  await started;
  if (o !== cur || state !== "open") return;
  frame?.removeAttribute("tabindex");
  // Focus goes into the app (keys work at once), unless you've gone to the rail.
  const a = document.activeElement;
  const onRail = a && view.contains(a) && a !== frame && !a.closest(".app-fail");
  if (!onRail && !hadFail) frame?.focus({ preventScroll: true });
  // For a screen reader: where the way out is (the frame's title is read on focus).
  view.querySelector(".app-say").textContent = `${o.p.title} open; exit is just before it`;
}

// ---------- close ----------
// kind: "ui" (exit sign, Escape, fail, the app's exit) or "pop" (the URL has already gone back).
// instant: the browser has animated the step itself (iOS edge swipe).
async function close(kind, { instant: uaInstant = false } = {}) {
  if (!cur || state === "closed" || state === "leaving") return;
  const o = cur;
  const { p, view } = o;
  const live = o.shown; // on screen (not still held on the black before its reveal)
  const wasEntering = state === "entering";
  const my = ++gen;
  state = "leaving";
  watchLong(false);
  o.timers.forEach(clearTimeout);
  o.unveil?.();
  const keyboard = lastInput === "key";
  const instant = reduce.matches || uaInstant;
  view.classList.add("is-leaving");
  const c = corridor();
  const stage = view.querySelector(".app-stage");

  // 1. The app turns away about the edge of its opening (the sign's side) and
  //    falls back into the black: for a moment it is the passage's wall, seen
  //    as the camera turns from the opening back down the hall.
  const dir = p.side === "left" ? -1 : 1;
  let recede = Promise.resolve();
  if (live && !instant) {
    view.classList.add("is-moving");
    stage.style.transformOrigin = dir < 0 ? "0% 50%" : "100% 50%";
    const a = stage.animate(
      [
        { opacity: 1, transform: "none" },
        { opacity: 1, transform: `translateX(${dir * 3}vw) translateZ(-40px) rotateY(${-dir * 12}deg)`, offset: 0.35 },
        { opacity: 0.75, transform: `translateX(${dir * 10}vw) translateZ(-120px) rotateY(${-dir * 28}deg)`, offset: 0.7 },
        { opacity: 0, transform: `translateX(${dir * 20}vw) translateZ(-220px) rotateY(${-dir * 40}deg)` },
      ],
      // Moves at once (it answers the press); it turns and slides toward its
      // side the way a frontal plane does when the camera yaws away from it.
      // It ends still going (into the black), not settling: the hall's turn has
      // started under it by then and is speeding up, so the two speeds cross and
      // read as one turn of the camera, not two (see RECEDE_HALL).
      { duration: RECEDE, easing: EASE_RECEDE, fill: "forwards" },
    );
    recede = a.finished.catch(() => {});
  }

  // 2. The corridor turns back to the hallway. It starts black (facing the
  //    opening) as the app is going, so the two read as one turn of the camera.
  const turn = (async () => {
    if (live && !instant) await later(RECEDE * RECEDE_HALL);
    // Back while still flying in: if the corridor can turn the flight round where
    // it is (turnBack: a promise, settled at the sign; null when there's no
    // flight in the air to turn), it does; otherwise the flight finishes first.
    const back = wasEntering && typeof c?.turnBack === "function" ? c.turnBack(p.id, { instant }) : null;
    if (back && typeof back.then === "function") {
      shut(false);
      await Promise.resolve(back).catch(() => {});
      view.classList.remove("is-dark");
      return;
    }
    if (wasEntering) await settleEnter();
    shut(false);
    c?.resume?.();
    if (c) {
      const leaving = Promise.resolve(c.leave(p.id, { instant })).catch(() => {});
      await frames(2); // the corridor's first frame (black, facing the opening) is up
      view.style.transition = instant ? "none" : `background-color ${DUR[2]}ms linear`;
      view.classList.remove("is-dark");
      await leaving;
    } else {
      await fade(view, false, instant);
    }
  })();

  await recede;
  // The app goes before history moves, so stepping back over its own entries
  // can't show it changing view.
  o.frame?.remove();
  o.frame = null;
  if (kind !== "pop") await unwind();
  await turn;
  if (my !== gen) return;
  view.remove();
  cur = null;
  state = "closed";
  // Focus returns to the sign, by keyboard, by Back, or whenever it would
  // otherwise be lost with the view (a pointer exit shows no ring: it wasn't
  // a keyboard focus before).
  const a = document.activeElement;
  if (keyboard || !a || a === document.body || !a.isConnected) p.sign.focus({ preventScroll: true, focusVisible: keyboard });
}

// Opening was interrupted (Back during the flight): let the flight finish, so the
// corridor's leave starts from a known state.
let entering = null;
function settleEnter() { return entering || Promise.resolve(); }

function fade(view, toBlack, instant) {
  if (instant) { view.style.background = toBlack ? "#000" : "transparent"; return Promise.resolve(); }
  const a = view.animate(
    [{ backgroundColor: toBlack ? "rgba(0,0,0,0)" : "#000" }, { backgroundColor: toBlack ? "#000" : "rgba(0,0,0,0)" }],
    { duration: DUR[3], easing: toBlack ? EASE_IN : EASE, fill: "forwards" },
  );
  return a.finished.catch(() => {});
}

// ---------- history ----------
function pushRoute(id) {
  hallKey = nav?.currentEntry?.key || null;
  history.pushState({ sd: "app", id }, "", `/${id}${location.search}`);
  pushedLen = history.length;
}
// Back to the hallway entry, past any entries the app made for itself.
let unwinding = null;
async function unwind() {
  if (!routeOf(location.pathname)) return;
  if (nav && hallKey && nav.entries().some((e) => e.key === hallKey)) {
    try {
      await nav.traverseTo(hallKey).committed;
      return;
    } catch (e) { /* fall through to stepping */ }
  }
  // Without the Navigation API: step back until this page sees its own popstate.
  // Never more steps than entries made since the app opened, and stop at once
  // when the hallway is reached.
  const most = Math.max(1, history.length - pushedLen + 1);
  for (let i = 0; i < most && routeOf(location.pathname); i++) {
    const popped = new Promise((r) => { unwinding = r; setTimeout(r, 160); });
    history.back();
    await popped;
    unwinding = null;
  }
}

addEventListener("popstate", (e) => {
  if (unwinding) { unwinding(); return; }
  const id = routeOf(location.pathname);
  if (state === "leaving") return;
  // The browser already animated this step (iOS edge swipe): don't play ours on top.
  const instant = !!e.hasUAVisualTransition;
  if (!id && state !== "closed") close("pop", { instant });
  else if (id && state === "closed") start(id, { push: false, ua: instant });
  else if (id && cur && cur.p.id !== id) close("pop", { instant }).then(() => open(id, { push: false, ua: instant }));
});

// The corridor walks to a stop on hashchange; on an app route (or while one is
// closing) the hash is ours to manage, so it doesn't see those.
addEventListener("hashchange", (e) => {
  if (routeOf(location.pathname) || state === "leaving" || state === "entering") e.stopImmediatePropagation();
}, true);

// ---------- input while an app is open ----------
addEventListener("keydown", (e) => {
  lastInput = "key";
  if (state === "closed") return;
  if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); close("ui"); }
  // Nothing behind the app moves (the corridor walks on arrows, space, the wheel).
  e.stopPropagation();
}, true);
["wheel", "touchstart", "touchmove", "touchend", "pointermove"].forEach((t) => addEventListener(t, (e) => {
  if (state !== "closed") e.stopPropagation();
}, { capture: true, passive: true }));
addEventListener("pointerdown", () => { lastInput = "pointer"; }, true);

// ---------- entry points ----------
// Plain activation of a project sign opens it here; modified clicks (new tab,
// new window) keep the sign's real link to the subdomain.
addEventListener("corridor:select", (e) => {
  const id = e.detail?.id;
  if (!id || !project(id)) return;
  e.preventDefault(); // taken: the corridor keeps the page
  if (state === "closed") start(id);
});
function start(id, how = { push: true }) {
  const run = open(id, how);
  entering = run;
  run.finally(() => { if (entering === run) entering = null; });
}
// Before corridor.js has the API, the portal takes the sign clicks itself.
document.addEventListener("click", (e) => {
  if (corridor() || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest?.("a.sign-project");
  if (!a || !project(a.id)) return;
  e.preventDefault();
  if (state === "closed") start(a.id);
});
// Warm up as soon as a sign is pointed at or focused; look the apps up early.
["pointerover", "focusin"].forEach((t) => document.addEventListener(t, (e) => {
  const a = e.target.closest?.("a.sign-project");
  const p = a && project(a.id);
  if (p) warm(p);
}, { passive: true }));
(window.requestIdleCallback || ((fn) => setTimeout(fn, 2000)))(() => {
  document.querySelectorAll("a.sign-project").forEach((a) => { const p = project(a.id); if (p) warm(p, "dns-prefetch"); });
}, { timeout: 4000 });

// A direct load of /krisha-mapper: a hallway entry first, then the app, opened from black.
// A query stays on both entries; a hash goes through to the app.
const first = routeOf(location.pathname);
if (first) {
  routeHash = location.hash;
  history.replaceState({ sd: "hall" }, "", `/${location.search}#${first}`);
  pushRoute(first);
  start(first, { push: false, instant: true });
}

// ---------- hand-offs with the photographs ----------
// Skipping a view transition rejects its promises ("Transition was aborted"):
// handled here so it isn't reported as an error.
function skipVT(vt) {
  if (!vt) return;
  for (const k of ["ready", "finished", "updateCallbackDone"]) vt[k]?.catch?.(() => {});
  try { vt.skipTransition(); } catch (e) { /* already done */ }
}
// Through the black entryway: the corridor ends that walk on black; keep it
// black until the archive's first frame (it arrives out of the same black)
// rather than cross-fading snapshots.
addEventListener("pageswap", (e) => {
  try {
    const to = e.activation?.entry?.url && new URL(e.activation.entry.url);
    if (to && to.origin === location.origin && to.pathname.startsWith("/photos") && store((s) => s.getItem("sd-door"))) {
      skipVT(e.viewTransition);
    }
  } catch (err) { /* no hand-off info: leave the default */ }
});
// Back from the photographs (their home links set "sd-from-photos" to the hash
// they're going to): the corridor comes back out of the entryway from black, so
// no cross-fade here either. The corridor reads the key when it starts; it's
// dropped once the corridor is up.
// Only a fresh hand-off counts: the home page's head script marks one it honours
// (html.from-photos: a navigation from /photos/, stamped within seconds) and drops
// a stale key left by an interrupted leave.
const fromPhotos = store((s) => s.getItem("sd-from-photos"));
if (fromPhotos !== null && document.documentElement.classList.contains("from-photos")) {
  // This module usually runs just after the page was revealed; a transition
  // already under way is cut short (both sides are black there, so the cut
  // can't be seen). The archive skips it at its end too (pageswap).
  skipVT(document.activeViewTransition);
  addEventListener("pagereveal", (e) => skipVT(e.viewTransition), { once: true });
  const drop = () => store((s) => ["sd-from-photos", "sd-from-photos-photo", "sd-from-photos-at"].forEach((k) => s.removeItem(k)));
  const c = window.corridor;
  if (c?.ready?.then) c.ready.then(() => frames(2)).then(drop);
  else addEventListener("corridor:ready", () => frames(2).then(drop), { once: true });
  addEventListener("pagehide", drop, { once: true });
}
