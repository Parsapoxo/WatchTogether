// "Time spent" card on the home page. Reads the group's totals from time_spent().
const TIME_GOALS = { daily: 30 * 60, weekly: 3 * 60 * 60 }; // seconds

function formatSpent(s) {
  s = Math.floor(s);
  if (s < 60) return s + (s === 1 ? " second" : " seconds");
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m ${String(s % 60).padStart(2, "0")}s`;
}

(function () {
  const box = document.getElementById("timeSpent");
  const group = getMyGroupId();
  const sb = box && group && initSupabase();
  if (!sb) return;
  const RINGS = [["today", "Today", "daily", "30 min"], ["week", "This week", "weekly", "3 h"], ["lastWeek", "Last week", "weekly", "3 h"]];
  box.innerHTML = `<h2>Time spent</h2><div class="ts-rings">${RINGS.map(([key, label, , goal]) =>
    `<figure data-key="${key}"><b>–</b><div class="ts-ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44"/><circle class="ts-fill" cx="50" cy="50" r="44" pathLength="100"/></svg><span>Goal<br>${goal}</span></div><figcaption>${label}</figcaption></figure>`).join("")}</div><p class="ts-note" hidden></p>`;
  box.hidden = false;
  const note = box.querySelector(".ts-note");
  let loadedAt = 0;
  async function load() {
    loadedAt = Date.now();
    try {
      const { data, error } = await withTimeout(sb.rpc("time_spent"), SUPABASE_TIMEOUT_MS);
      if (error || !data) throw error;
      for (const [key, , goal] of RINGS) {
        const fig = box.querySelector(`[data-key="${key}"]`);
        const part = Math.min(1, data[key] / TIME_GOALS[goal]);
        fig.querySelector("b").textContent = formatSpent(data[key]);
        const fill = fig.querySelector(".ts-fill");
        fill.style.strokeDashoffset = 100 - part * 100;
        fill.style.opacity = part > 0 ? 1 : 0;
      }
      note.hidden = true;
    } catch (e) {
      loadedAt = 0;
      note.textContent = "Time spent can’t be loaded right now.";
      note.hidden = false;
    }
  }
  load();
  // refresh when coming back to the page, at most every 30 seconds
  const again = () => { if (!document.hidden && Date.now() - loadedAt > 30000) load(); };
  document.addEventListener("visibilitychange", again);
  window.addEventListener("pageshow", again);
  window.addEventListener("online", again);
})();
