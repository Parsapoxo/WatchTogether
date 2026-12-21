// Group achievements. The database decides what is unlocked; this file only reports playback and draws.
(function () {
  const sb = initSupabase();
  if (!sb) return;
  const ICONS = { watching: "M8 5v14l11-7z", consistency: "M12 2c1 5 6 6 6 12a6 6 0 0 1-12 0c0-3 2-4 2-6 2 1 2 3 2 3s3-3 2-9z",
    group: "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 19c0-6 12-6 12 0zm13 0c0-2-1-3-2-4 3-2 9-1 9 4z",
    special: "M12 2l3 7 7 .6-5.3 4.700 1.600 7L12 17.500 5.700 21.300l1.600-7L2 9.600 9 9z" };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const icon = (a) => `<svg class="ach-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[a.category]}"/></svg>`;
  const rpc = async (name, args) => {
    const { data, error } = await withTimeout(sb.rpc(name, args), AUTH_TIMEOUT_MS);
    if (error) throw error;
    return data;
  };

  const shown = new Set();
  function toast(list) {
    const fresh = (list || []).filter((a) => !shown.has(a.id));
    if (!fresh.length) return;
    fresh.forEach((a) => shown.add(a.id));
    const a = fresh[0], more = fresh.length - 1;
    const el = document.createElement("div");
    el.className = "ach-toast ach-" + a.rarity;
    el.setAttribute("role", "status");
    el.innerHTML = `${icon(a)}<div><small>Achievement unlocked, ${a.rarity}</small><b>${esc(a.title)}</b>${more ? `<small>and ${more} more</small>` : ""}</div><button type="button" aria-label="Dismiss">×</button>`;
    el.querySelector("button").onclick = () => {
      el.remove();
      rpc("seen_achievements", { p_ids: fresh.map((x) => x.id) }).catch(() => {});
    };
    (document.fullscreenElement || document.body).appendChild(el);
  }

  // --- watch page: heartbeat while the video is really playing ---
  const player = document.getElementById("player");
  if (player) {
    const videoId = () => (typeof video !== "undefined" && video ? video.id : null);
    let last = 0, on = false;
    const beat = (start) => {
      if (!videoId() || !getMyGroupId()) return;
      last = Date.now();
      rpc("record_watch", { p_video: videoId(), p_start: start }).then(toast).catch(() => {});
    };
    const stop = () => { if (on) beat(false); on = false; };
    player.addEventListener("playing", () => { if (!on) { on = true; beat(true); } });
    player.addEventListener("timeupdate", () => { if (on && Date.now() - last >= 30000) beat(false); });
    ["pause", "waiting", "ended", "emptied"].forEach((e) => player.addEventListener(e, stop));
  }

  // --- group dashboard ---
  const panel = document.getElementById("panel-achievements");
  let items = [], rarity = "all";
  const amount = (a, v) => (["seconds", "combined"].includes(a.metric) ? (v / 3600).toFixed(1) + " h"
    : ["night", "early"].includes(a.metric) ? Math.floor(v / 60) + " min" : v);
  const card = (a) => {
    const pct = Math.floor((a.value / a.target) * 100);
    return `<article class="ach-card ach-${a.rarity} ${a.unlocked_at ? "" : "locked"}">${icon(a)}<h4>${esc(a.title)}</h4><p>${esc(a.description)}</p><small class="ach-rarity">${a.rarity}</small>` +
      (a.unlocked_at ? `<small>Unlocked ${new Date(a.unlocked_at).toLocaleDateString("en-GB", { dateStyle: "medium" })}</small>`
        : `<progress max="100" value="${pct}"></progress><small>${amount(a, a.value)} / ${amount(a, a.target)} (locked)</small>`) + "</article>";
  };
  function draw() {
    const done = items.filter((a) => a.unlocked_at);
    const recent = [...done].sort((a, b) => b.unlocked_at.localeCompare(a.unlocked_at)).slice(0, 3);
    const list = items.filter((a) => rarity === "all" || a.rarity === rarity);
    panel.innerHTML = `<p><b>${done.length} of ${items.length}</b> unlocked (${Math.round((done.length / items.length) * 100)}%)</p>` +
      (recent.length ? `<h3>Recently unlocked</h3><div class="ach-grid">${recent.map(card).join("")}</div>` : "") +
      `<div class="ach-filters">${["all", "common", "uncommon", "rare", "epic", "legendary"].map((r) => `<button type="button" data-r="${r}" aria-pressed="${r === rarity}">${r}</button>`).join("")}</div>` +
      ["watching", "consistency", "group", "special"].map((c) => {
        const g = list.filter((a) => a.category === c);
        return g.length ? `<h3>${c[0].toUpperCase() + c.slice(1)}</h3><div class="ach-grid">${g.map(card).join("")}</div>` : "";
      }).join("");
    panel.querySelectorAll("[data-r]").forEach((b) => (b.onclick = () => { rarity = b.dataset.r; draw(); }));
    const mini = document.getElementById("ach-recent");
    if (mini) mini.innerHTML = recent.length ? `<h3>Recent achievements</h3><div class="ach-grid">${recent.map(card).join("")}</div>` : "";
  }
  async function load() {
    if (!getMyGroupId()) return false;
    try {
      const data = await rpc("achievements_overview");
      items = data.items || [];
      if (panel) draw();
      toast(data.unseen);
    } catch (e) {
      console.warn("Achievements unavailable:", e);
      if (panel && !items.length) panel.innerHTML = "<p>Achievements can't be loaded right now.</p>";
    }
    return true;
  }
  // the account loads asynchronously: wait for the group, then load once
  let tries = 0;
  const wait = setInterval(async () => {
    if (++tries > 40 || getMyGroupId()) { clearInterval(wait); load(); }
  }, 500);
  window.addEventListener("hashchange", () => { if (location.hash === "#achievements") load(); });
})();
