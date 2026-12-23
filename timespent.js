// "Time spent" strip inside the Up next card on the home page. Reads the group's totals from time_spent().
const TIME_GOALS = { daily: 20 * 60, weekly: 2 * 60 * 60, monthly: 8 * 60 * 60 }; // seconds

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
  const STATS = [["today", "Today", "daily", "20 min"], ["week", "This week", "weekly", "2 h"], ["month", "This month", "monthly", "8 h"]];
  box.innerHTML = `<h2>Time spent</h2><dl class="ts-stats">${STATS.map(([key, label, , goal]) =>
    `<div data-key="${key}"><dt>${label}</dt><dd><b>–</b><div class="ts-bar" aria-hidden="true"><i></i></div><span>Goal ${goal}</span></dd></div>`).join("")}</dl><p class="ts-note" hidden></p>`;
  box.hidden = false;
  const note = box.querySelector(".ts-note");
  let loadedAt = 0;
  // calendar month in Tehran time, summed over the group's rows (row level security hides other groups)
  async function monthSeconds() {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const { data, error } = await withTimeout(sb.from("watch_log").select("seconds").eq("group_id", group).gte("day", today.slice(0, 8) + "01"), SUPABASE_TIMEOUT_MS);
    if (error || !data) throw error;
    return data.reduce((sum, row) => sum + row.seconds, 0);
  }
  async function load() {
    loadedAt = Date.now();
    try {
      const { data, error } = await withTimeout(sb.rpc("time_spent"), SUPABASE_TIMEOUT_MS);
      if (error || !data) throw error;
      data.month = await monthSeconds();
      for (const [key, , goal] of STATS) {
        const cell = box.querySelector(`[data-key="${key}"]`);
        const part = Math.min(1, data[key] / TIME_GOALS[goal]);
        cell.querySelector("b").textContent = formatSpent(data[key]);
        cell.querySelector(".ts-bar i").style.width = part * 100 + "%";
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
