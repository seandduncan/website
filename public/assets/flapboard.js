// Split-flap board: the one component for every "nothing here" state (the 404,
// an app that didn't load, the archive's "nothing matches"). Styles: portal.css
// ("Split-flap board"), on top of machine.css's .board-housing and .flap.
//
// Markup (the board fills itself on DOMContentLoaded, or call flapboard.fill):
//
//   <div class="flapboard board-housing">            any element; an h1 is fine
//     <span class="visually-hidden">nothing matches</span>   the words, for AT
//     <span class="flapboard-rows" aria-hidden="true">
//       <span class="flaps" data-text="nothing"></span>
//       <span class="flaps" data-text="matches"></span>
//     </span>
//     <span class="flapboard-side" aria-hidden="true">       optional lit cell
//       <span class="flaps" data-text="04"></span>
//     </span>
//   </div>
//
// Every row is padded with blank flaps to the longest row (or data-cols on the
// board), so the board is a clean rectangle; --cols is set for the sizing rule.
// The flaps clatter into place once (still under reduced motion, or data-still).
//
// From script:
//   flapboard.make(["krisha mapper", "didn't load"], { label, side, cols, still })
//       -> a new board element (a div), filled; label adds the hidden words.
//   flapboard.fill(board, { still })   fill a board written in markup
//   flapboard.set(board, rows)          new words: changed flaps flip once
//
// A classic script (no module import), so its URL is versioned in the HTML like
// every other /assets/ file. It defines window.flapboard and does nothing else.
(() => {
  if (window.flapboard) return;
  const CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const STAGGER = 26; // ms between flaps starting
  const step = () => ((window.machine && machine.DUR && machine.DUR[1]) || 120) / 2;
  const chars = (s) => [...String(s ?? "")];

  // One flap flips through a few letters and lands on ch.
  function clatter(f, ch, i, flips) {
    const start = performance.now() + i * STAGGER;
    let n = flips;
    f.textContent = CHARS[(i * 11) % CHARS.length];
    const tick = (now) => {
      if (!f.isConnected && now > start) { f.textContent = ch; return; } // gone (or never shown): just land
      if (now < start) return requestAnimationFrame(tick);
      if (n-- <= 0) { f.textContent = ch; return; }
      f.textContent = CHARS[(Math.random() * CHARS.length) | 0];
      setTimeout(() => requestAnimationFrame(tick), step());
    };
    requestAnimationFrame(tick);
  }

  function row(el, text, cols, at, still) {
    const cs = chars(text);
    el.replaceChildren();
    el.dataset.text = text;
    for (let k = 0; k < cols; k++) {
      const ch = (cs[k] || "").trim();
      const f = document.createElement("span");
      f.className = ch ? "flap" : "flap is-blank";
      el.append(f);
      if (!ch || still) { f.textContent = ch; continue; }
      clatter(f, ch, at.i, 3 + ((at.i * 7) % 5));
      at.i++;
    }
  }

  const rowsOf = (board) => [...board.querySelectorAll(".flapboard-rows > .flaps")];
  const sideOf = (board) => [...board.querySelectorAll(".flapboard-side .flaps")];
  const textOf = (el) => el.dataset.text ?? el.textContent;

  function fill(board, opts = {}) {
    if (!board) return board;
    const still = opts.still ?? (reduce.matches || "still" in board.dataset);
    const rows = rowsOf(board), side = sideOf(board);
    const cols = Math.max(Number(board.dataset.cols) || 0, ...rows.map((r) => chars(textOf(r)).length), 1);
    const sideCols = Math.max(0, ...side.map((r) => chars(textOf(r)).length));
    // Width in flap widths, for the sizing rule: the side cell adds its flaps
    // plus its gap, rule and padding (about 1.2em, ~1.15 flaps).
    board.style.setProperty("--cols", String(cols + (sideCols ? sideCols + 1.15 : 0)));
    board.dataset.cols = cols;
    const at = { i: 0 };
    for (const r of rows) row(r, textOf(r), cols, at, still);
    for (const r of side) row(r, textOf(r), chars(textOf(r)).length, at, still);
    board.dataset.filled = "";
    return board;
  }

  function make(lines, opts = {}) {
    const board = document.createElement(opts.tag || "div");
    board.className = "flapboard board-housing";
    if (opts.cols) board.dataset.cols = opts.cols;
    if (opts.label) {
      const say = document.createElement("span");
      say.className = "visually-hidden";
      say.textContent = opts.label;
      board.append(say);
    }
    const rows = document.createElement("span");
    rows.className = "flapboard-rows";
    rows.setAttribute("aria-hidden", "true");
    for (const t of [].concat(lines)) {
      const r = document.createElement("span");
      r.className = "flaps";
      r.dataset.text = t;
      rows.append(r);
    }
    board.append(rows);
    if (opts.side != null) {
      const s = document.createElement("span");
      s.className = "flapboard-side";
      s.setAttribute("aria-hidden", "true");
      const r = document.createElement("span");
      r.className = "flaps";
      r.dataset.text = String(opts.side);
      s.append(r);
      board.append(s);
    }
    return fill(board, opts);
  }

  // New words on a filled board: only the flaps that change flip, once. The
  // board keeps its width when the new rows fit (rows never shrink it mid-use).
  function set(board, lines) {
    const rows = rowsOf(board);
    const list = [].concat(lines);
    const cols = Math.max(Number(board.dataset.cols) || 0, ...list.map((t) => chars(t).length));
    if (rows.length !== list.length || cols !== Number(board.dataset.cols)) {
      rows.forEach((r, k) => (r.dataset.text = list[k] ?? ""));
      board.dataset.cols = cols;
      return fill(board, { still: true });
    }
    const still = reduce.matches;
    let i = 0;
    rows.forEach((r, k) => {
      const cs = chars(list[k]);
      r.dataset.text = list[k];
      [...r.children].forEach((f, c) => {
        const ch = (cs[c] || "").trim();
        if (f.textContent === ch) return;
        f.className = ch ? "flap" : "flap is-blank";
        if (still || !ch) { f.textContent = ch; return; }
        clatter(f, ch, i++, 1);
      });
    });
    return board;
  }

  const auto = () => document.querySelectorAll(".flapboard:not([data-filled])").forEach((b) => fill(b));
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", auto, { once: true });
  else auto();

  window.flapboard = Object.freeze({ make, fill, set });
})();
