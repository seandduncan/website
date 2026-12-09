// Day / night toggle shared by every page. Follows the system until clicked.
(() => {
  const root = document.documentElement;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const isDark = () => root.dataset.theme ? root.dataset.theme === "dark" : media.matches;
  const sync = () => document.querySelectorAll(".theme-toggle").forEach((b) => b.setAttribute("aria-pressed", String(isDark())));
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".theme-toggle");
    if (!b) return;
    const next = isDark() ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch (err) {}
    sync();
  });
  media.addEventListener?.("change", sync);
  sync();
})();
