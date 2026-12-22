// Group achievements. The database decides what is unlocked; this file only reports playback and draws.
(function () {
  const sb = initSupabase();
  if (!sb) return;
  const ICONS = { watching: "M8 5v14l11-7z", consistency: "M12 2c1 5 6 6 6 12a6 6 0 0 1-12 0c0-3 2-4 2-6 2 1 2 3 2 3s3-3 2-9z",
    group: "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 19c0-6 12-6 12 0zm13 0c0-2-1-3-2-4 3-2 9-1 9 4z",
    special: "M12 2l3 7 7 .6-5.3 4.700 1.600 7L12 17.500 5.700 21.300l1.600-7L2 9.600 9 9z",
    secret: "M9 9a3 3 0 1 1 4.5 2.600c-1 .6-1.500 1.200-1.500 2.400v1h-2v-1c0-2 1-3 2.400-3.900A1 1 0 1 0 11 9zm1 8h2v2.500h-2z",
    perfect: "M3 7l4.500 4L12 4l4.500 7L21 7l-2 11H5zm2 13h14v2H5z" };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const icon = (a) => `<svg class="ach-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[a.category]}"/></svg>`;
  const rpc = async (name, args) => {
    const { data, error } = await withTimeout(sb.rpc(name, args), AUTH_TIMEOUT_MS);
    if (error) throw error;
    return data;
  };

  const shown = new Set();
  const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { dateStyle: "medium" });
  const seen = (list) => rpc("seen_achievements", { p_ids: list.map((x) => x.id) }).catch(() => {});
  // full-screen reveal for secret and Perfect Course unlocks, one after another
  function reveal(queue) {
    const host = document.fullscreenElement || document.body;
    if (!queue.length || host.querySelector(".ach-reveal")) return queue.forEach((a) => shown.delete(a.id));
    const [a, ...rest] = queue;
    const el = document.createElement("div");
    el.className = `ach-reveal ach-${a.rarity} ach-cat-${a.category}`;
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "Achievement unlocked");
    el.innerHTML = `<div class="ach-reveal-box">${icon(a)}<small>${a.category === "secret" ? "Secret discovered" : "Perfect Course unlocked"}</small><h2>${esc(a.title)}</h2><p>${esc(a.description || "")}</p><small>${a.rarity}${a.unlocked_at ? ", " + day(a.unlocked_at) : ""}</small><button type="button" class="btn btn-primary">Awesome</button></div>`;
    el.querySelector("button").onclick = () => { el.remove(); seen([a]); reveal(rest); };
    host.appendChild(el);
    el.querySelector("button").focus();
  }
  function toast(list) {
    const fresh = (list || []).filter((a) => !shown.has(a.id));
    if (!fresh.length) return;
    fresh.forEach((a) => shown.add(a.id));
    const special = fresh.filter((a) => ["secret", "perfect"].includes(a.category));
    if (special.length) reveal(special);
    const plain = fresh.filter((a) => !special.includes(a));
    if (!plain.length) return;
    const a = plain[0], more = plain.length - 1;
    const el = document.createElement("div");
    el.className = "ach-toast ach-" + a.rarity;
    el.setAttribute("role", "status");
    el.innerHTML = `${icon(a)}<div><small>Achievement unlocked, ${a.rarity}</small><b>${esc(a.title)}</b>${more ? `<small>and ${more} more</small>` : ""}</div><button type="button" aria-label="Dismiss">×</button>`;
    el.querySelector("button").onclick = () => {
      el.remove();
      seen(plain);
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
  let items = [], rarity = "all", showcase = null; // null: the 4.4.0 SQL is not installed
  const amount = (a, v) => (["seconds", "combined"].includes(a.metric) ? (v / 3600).toFixed(1) + " h"
    : ["night", "early"].includes(a.metric) ? Math.floor(v / 60) + " min" : v);
  const card = (a) => {
    if (a.hidden) return `<article class="ach-card ach-hidden locked">${icon(a)}<h4>???</h4><p>A secret achievement. Keep watching to discover it.</p></article>`;
    const pct = Math.floor((a.value / a.target) * 100);
    return `<article class="ach-card ach-${a.rarity} ach-cat-${a.category} ${a.unlocked_at ? "" : "locked"}">${icon(a)}<h4>${esc(a.title)}</h4><p>${esc(a.description)}</p><small class="ach-rarity">${a.rarity}</small>` +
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
      ["perfect", "watching", "consistency", "group", "special", "secret"].map((c) => {
        const g = list.filter((a) => a.category === c);
        return g.length ? `<h3>${c[0].toUpperCase() + c.slice(1)}</h3><div class="ach-grid">${g.map(card).join("")}</div>` : "";
      }).join("");
    panel.querySelectorAll("[data-r]").forEach((b) => (b.onclick = () => { rarity = b.dataset.r; draw(); }));
    const mini = document.getElementById("ach-recent");
    if (mini) mini.innerHTML = recent.length ? `<h3>Recent achievements</h3><div class="ach-grid">${recent.map(card).join("")}</div>` : "";
  }
  // --- showcase (overview tab) ---
  const slot = (a) => a
    ? `<article class="show-slot ach-${a.rarity} ach-cat-${a.category}">${icon(a)}<b>${esc(a.title)}</b><small class="ach-rarity">${a.rarity}</small><small>Unlocked ${day(a.unlocked_at)}</small></article>`
    : `<article class="show-slot empty"><span aria-hidden="true">+</span><small>Pick an achievement to show off</small></article>`;
  function drawShowcase() {
    const box = document.getElementById("showcase");
    if (!box || !showcase) return;
    const picked = showcase.map((id) => items.find((a) => a.id === id && a.unlocked_at)).filter(Boolean);
    box.innerHTML = `<div class="dash-card-head plain"><h2>Achievement Showcase</h2><button type="button" class="btn btn-ghost btn-sm">Edit Showcase</button></div><div class="show-grid">${[0, 1, 2].map((i) => slot(picked[i])).join("")}</div>`;
    box.querySelector("button").onclick = () => edit(picked.map((a) => a.id));
  }
  function edit(current) {
    const chosen = new Set(current);
    const done = items.filter((a) => a.unlocked_at);
    const dlg = document.createElement("dialog");
    dlg.className = "dash-dialog glass-card show-dialog";
    dlg.setAttribute("aria-label", "Edit showcase");
    dlg.innerHTML = `<h2>Edit Showcase</h2><p class="show-count"></p><div class="show-options">${done.map((a) => `<button type="button" class="ach-${a.rarity}" data-id="${esc(a.id)}">${icon(a)}<span>${esc(a.title)}</span></button>`).join("") || "<p>Nothing unlocked yet. Watch together to earn your first achievement.</p>"}</div><p class="form-error" role="alert" hidden></p><div class="confirm-actions"><button type="button" class="btn btn-ghost" data-act="cancel">Cancel</button><button type="button" class="btn btn-primary" data-act="save">Save</button></div>`;
    const sync = () => {
      dlg.querySelector(".show-count").textContent = `${chosen.size} of 3 selected. Tap a selected one to remove it.`;
      dlg.querySelectorAll("[data-id]").forEach((b) => {
        const on = chosen.has(b.dataset.id);
        b.setAttribute("aria-pressed", on);
        b.disabled = !on && chosen.size >= 3;
      });
    };
    dlg.querySelectorAll("[data-id]").forEach((b) => (b.onclick = () => {
      if (!chosen.delete(b.dataset.id)) chosen.add(b.dataset.id);
      sync();
    }));
    const close = () => dlg.remove();
    dlg.addEventListener("close", close);
    dlg.querySelector('[data-act="cancel"]').onclick = close;
    const save = dlg.querySelector('[data-act="save"]');
    save.onclick = async () => {
      save.disabled = true;
      try {
        await rpc("set_showcase", { p_ids: [...chosen] });
        close();
        await load();
      } catch (e) {
        const err = dlg.querySelector(".form-error");
        err.textContent = "Couldn't save the showcase. Check your connection and try again.";
        err.hidden = false;
        save.disabled = false;
      }
    };
    sync();
    document.body.appendChild(dlg);
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
  }
  let channel = null, timer = 0;
  function live() {
    if (channel || !panel || !sb.channel) return;
    const filter = "group_id=eq." + getMyGroupId();
    const again = () => { clearTimeout(timer); timer = setTimeout(load, 400); };
    channel = sb.channel("ach:" + getMyGroupId());
    ["group_showcase", "group_achievements"].forEach((table) =>
      channel.on("postgres_changes", { event: "*", schema: "public", table, filter }, again));
    realtimeAuthReady(sb).then(() => channel.subscribe()).catch(() => {});
  }
  async function load() {
    if (!getMyGroupId()) return false;
    try {
      const data = await rpc("achievements_overview");
      items = data.items || [];
      showcase = data.showcase || null;
      if (panel) { draw(); drawShowcase(); if (showcase) live(); }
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
