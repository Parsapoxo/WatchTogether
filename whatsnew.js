// "What's new" panel (home page). Reads RELEASES from releases.js and APP_VERSION from common.js.
//
// - The button in the header (#whatsNewBtn) opens a side panel (a bottom sheet on phones).
// - The newest release is shown open as a highlight card; older ones are a compact timeline
//   grouped by month, each opening to show its changes.
// - A glowing dot on the button means "there is a release you haven't opened yet". The last
//   release you have seen is kept in this browser only (localStorage); nothing goes to Supabase.

(function () {
  "use strict";

  const SEEN_KEY = "watchtogether_seen_release";
  const FIRST_VISIBLE = 10; // releases shown before "Show older versions"
  const CHANGELOG_URL = "https://github.com/Parsapoxo/WatchTogether/blob/main/CHANGELOG.md";
  const TYPE_LABEL = { new: "New", improved: "Improved", fixed: "Fixed" };

  const btn = document.getElementById("whatsNewBtn");
  if (!btn || typeof RELEASES === "undefined" || !RELEASES.length) {
    if (btn) btn.hidden = true;
    return;
  }

  if (typeof APP_VERSION !== "undefined" && RELEASES[0].version !== APP_VERSION) {
    console.warn("releases.js: the newest release (" + RELEASES[0].version + ") is not APP_VERSION (" + APP_VERSION + ").");
  }

  // ---------- small helpers ----------

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function getSeen() {
    try { return localStorage.getItem(SEEN_KEY); } catch (e) { return null; }
  }

  function setSeen(version) {
    try { localStorage.setItem(SEEN_KEY, version); } catch (e) {}
  }

  // How many releases (from the newest) haven't been seen. With nothing saved yet, only the newest counts.
  function unseenCount() {
    const seen = getSeen();
    if (!seen) return 1;
    const i = RELEASES.findIndex((r) => r.version === seen);
    return i === -1 ? 1 : i;
  }

  // "3.0.0" -> major, "3.4.0" -> minor, "3.4.1" -> patch (sets the size of the timeline dot)
  function kindOf(version) {
    const p = version.split(".");
    if (p[1] === "0" && p[2] === "0") return "major";
    return p[2] === "0" ? "minor" : "patch";
  }

  function timeAgo(iso) {
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s") + " ago";
    const min = Math.floor(s / 60);
    if (min < 1) return "just now";
    if (min < 60) return plural(min, "minute");
    const h = Math.floor(min / 60);
    if (h < 24) return plural(h, "hour");
    // from here on count calendar days, so Nov 30 evening -> Dec 4 morning reads "4 days ago"
    const dayStart = (t) => { const x = new Date(t); x.setHours(0, 0, 0, 0); return x.getTime(); };
    const d = Math.max(1, Math.round((dayStart(Date.now()) - dayStart(iso)) / 86400000));
    if (d === 1) return "yesterday";
    if (d < 7) return plural(d, "day");
    if (d < 30) return plural(Math.floor(d / 7), "week");
    if (d < 365) return plural(Math.floor(d / 30), "month");
    return plural(Math.floor(d / 365), "year");
  }

  function fullDate(iso) {
    return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }

  function monthLabel(iso) {
    return new Date(iso).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  }

  function timeNode(iso, className) {
    const t = el("time", className, timeAgo(iso));
    t.setAttribute("datetime", iso);
    t.title = fullDate(iso);
    return t;
  }

  function changeList(release) {
    const ul = el("ul", "wn-changes");
    release.items.forEach((it) => {
      const li = el("li");
      li.append(el("span", "wn-tag wn-tag-" + it.type, TYPE_LABEL[it.type] || it.type), el("span", "wn-text", it.text));
      ul.append(li);
    });
    return ul;
  }

  // ---------- building the panel ----------

  let dlg = null;
  let scrollBox = null;
  let closing = false;

  function highlightCard(release, isNew) {
    const card = el("article", "wn-hero");
    const top = el("div", "wn-hero-top");
    top.append(el("span", "wn-ver", "v" + release.version));
    if (isNew) top.append(el("span", "wn-new", "New"));
    top.append(timeNode(release.date, "wn-when"));
    card.append(top, el("h3", "wn-hero-title", release.title), changeList(release));
    return card;
  }

  function releaseRow(release, index, isNew, open) {
    const li = el("li", "wn-rel wn-" + kindOf(release.version) + (isNew ? " is-new" : "") + (open ? " open" : ""));
    const id = "wnBody" + index;

    const row = el("button", "wn-row");
    row.type = "button";
    row.setAttribute("aria-expanded", open ? "true" : "false");
    row.setAttribute("aria-controls", id);

    const main = el("span", "wn-row-main");
    const head = el("span", "wn-row-head");
    head.append(el("span", "wn-ver", "v" + release.version));
    if (isNew) head.append(el("span", "wn-new", "New"));
    main.append(head, el("span", "wn-row-title", release.title));

    const side = el("span", "wn-row-side");
    side.append(timeNode(release.date, "wn-when"));
    const chev = el("span", "wn-chev");
    chev.setAttribute("aria-hidden", "true");
    chev.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
    side.append(chev);
    row.append(main, side);

    const collapse = el("div", "wn-collapse");
    collapse.id = id;
    if (!open) collapse.setAttribute("inert", "");
    const inner = el("div", "wn-collapse-inner");
    inner.append(changeList(release), el("p", "wn-date", "Released " + fullDate(release.date)));
    collapse.append(inner);

    row.addEventListener("click", () => {
      const nowOpen = !li.classList.contains("open");
      li.classList.toggle("open", nowOpen);
      row.setAttribute("aria-expanded", nowOpen ? "true" : "false");
      if (nowOpen) collapse.removeAttribute("inert"); else collapse.setAttribute("inert", "");
    });

    li.append(row, collapse);
    return li;
  }

  function buildContent(unseen) {
    scrollBox.textContent = "";

    scrollBox.append(highlightCard(RELEASES[0], unseen > 0));

    const rest = RELEASES.slice(1);
    if (!rest.length) return;

    scrollBox.append(el("h3", "wn-section", "Earlier versions"));
    const list = el("ol", "wn-timeline");
    scrollBox.append(list);

    let lastMonth = "";
    function addRelease(release, i) {
      const m = monthLabel(release.date);
      if (m !== lastMonth) {
        lastMonth = m;
        list.append(el("li", "wn-month", m));
      }
      list.append(releaseRow(release, i, i < unseen, false));
    }

    rest.slice(0, FIRST_VISIBLE - 1).forEach((r, k) => addRelease(r, k + 1));

    const hidden = rest.slice(FIRST_VISIBLE - 1);
    if (hidden.length) {
      const more = el("button", "wn-more", "Show " + hidden.length + " older version" + (hidden.length === 1 ? "" : "s"));
      more.type = "button";
      more.addEventListener("click", () => {
        more.remove();
        hidden.forEach((r, k) => addRelease(r, FIRST_VISIBLE + k));
      });
      scrollBox.append(more);
    }

    const foot = el("p", "wn-foot");
    const a = el("a", null, "Full technical changelog");
    a.href = CHANGELOG_URL;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    foot.append("Versions before 2.6.0 and every technical detail: ", a, ".");
    scrollBox.append(foot);
  }

  function buildShell() {
    dlg = el("dialog", "wn");
    dlg.setAttribute("aria-labelledby", "wnTitle");

    const panel = el("div", "wn-panel");

    const head = el("header", "wn-head");
    const grab = el("span", "wn-grab");
    grab.setAttribute("aria-hidden", "true");
    const titles = el("div", "wn-head-text");
    const h2 = el("h2", null, "What\u2019s new");
    h2.id = "wnTitle";
    titles.append(h2, el("p", "wn-sub", typeof APP_VERSION !== "undefined" ? "You\u2019re on v" + APP_VERSION : ""));
    const close = el("button", "wn-close");
    close.type = "button";
    close.setAttribute("aria-label", "Close");
    close.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    close.addEventListener("click", closePanel);
    head.append(grab, titles, close);

    scrollBox = el("div", "wn-scroll");
    panel.append(head, scrollBox);
    dlg.append(panel);
    document.body.append(dlg);

    // click on the dimmed area (the dialog itself, outside the panel) closes it
    dlg.addEventListener("click", (e) => { if (e.target === dlg) closePanel(); });
    // Esc: close with the same animation
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); closePanel(); });

    enableSwipeToClose(head, panel);
  }

  // phones: drag the top of the sheet down to dismiss it
  function enableSwipeToClose(handle, panel) {
    const phone = window.matchMedia("(max-width: 640px)");
    let startY = null;
    let dy = 0;
    handle.addEventListener("pointerdown", (e) => {
      if (!phone.matches || e.target.closest(".wn-close")) return;
      startY = e.clientY;
      dy = 0;
      try { handle.setPointerCapture(e.pointerId); } catch (err) {}
      panel.style.transition = "none";
    });
    handle.addEventListener("pointermove", (e) => {
      if (startY === null) return;
      dy = Math.max(0, e.clientY - startY);
      panel.style.transform = "translateY(" + dy + "px)";
    });
    function end() {
      if (startY === null) return;
      startY = null;
      panel.style.transition = "";
      panel.style.transform = "";
      if (dy > 90) closePanel();
    }
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  // ---------- open / close ----------

  function updateDot() {
    const hasNew = unseenCount() > 0;
    btn.classList.toggle("has-new", hasNew);
    btn.setAttribute("aria-label", hasNew ? "What\u2019s new (an update you haven\u2019t seen)" : "What\u2019s new");
  }

  function openPanel() {
    if (!dlg) buildShell();
    const unseen = unseenCount();
    buildContent(unseen);
    scrollBox.scrollTop = 0;

    if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "");
    document.documentElement.classList.add("wn-lock");
    btn.setAttribute("aria-expanded", "true");
    closing = false;
    requestAnimationFrame(() => requestAnimationFrame(() => dlg.classList.add("open")));

    // they have now seen it
    setSeen(RELEASES[0].version);
    updateDot();
  }

  function finishClose() {
    if (typeof dlg.close === "function") dlg.close(); else dlg.removeAttribute("open");
    document.documentElement.classList.remove("wn-lock");
    btn.setAttribute("aria-expanded", "false");
    closing = false;
    btn.focus();
  }

  function closePanel() {
    if (!dlg || closing || !dlg.hasAttribute("open")) return;
    closing = true;
    dlg.classList.remove("open");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTimeout(finishClose, reduce ? 0 : 230);
  }

  btn.setAttribute("aria-haspopup", "dialog");
  btn.setAttribute("aria-expanded", "false");
  btn.addEventListener("click", openPanel);
  updateDot();
})();
