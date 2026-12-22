// Group page: create/join a group, and the group dashboard (header, stats, courses,
// activity, shared notes, settings). Needs supabase-js, supabase-config.js, videos.js and
// common.js. Every list is read through row level security (the database only returns the
// rows of YOUR group); nothing here is trusted for privacy. All user-written text
// (usernames, group name, notes) is put on the page with textContent, never as HTML.
"use strict";

const $ = (id) => document.getElementById(id);
const account = guardAccount(false);
const params = new URLSearchParams(window.location.search);
const nextPage = safeNextPage(params.get("next"), "index.html");
const COMPLETE_AT = 0.995; // same as the home page, which shows 100% from here (and the database)
const TABS = ["overview", "achievements", "courses", "activity", "notes", "settings"];

const state = {
  info: null,          // group_dashboard() result, or null when you have no group
  legacy: false,       // true when the 4.1.0 SQL has not been run (old my_group_info only)
  progress: null,      // rows of group_course_progress   (null = not loaded yet)
  activity: null,      // rows of group_activity
  notes: null,         // rows of group_notes
  errors: {},          // per section: an error message, or ""
  setup: { activity: false, notes: false },
  urls: {},            // avatar path -> signed URL
  friendsHere: {},    // lowercase username -> { videoId } for members who have the site open
  tab: "overview"
};
let pollTimer = null;
let liveChannel = null;
let lobby = null;

applyVersionBadge();

// ---------------------------------------------------------------- small helpers

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

const ICONS = {
  play: '<polygon points="7 4 20 12 7 20 7 4"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5z"/><path d="M8 7h7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>',
  pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
  userPlus: '<circle cx="9" cy="8" r="3.6"/><path d="M2.5 20c0-3.6 3-5.6 6.5-5.6s6.5 2 6.5 5.6"/><path d="M19 8v6M16 11h6"/>',
  userMinus: '<circle cx="9" cy="8" r="3.6"/><path d="M2.5 20c0-3.6 3-5.6 6.5-5.6s6.5 2 6.5 5.6"/><path d="M16 11h6"/>',
  pencil: '<path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19l-4 1z"/>',
  note: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
  camera: '<path d="M4 8h3l1.5-2.5h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.4"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-3.5L4 9"/><path d="M4 4v5h5M4 13a8 8 0 0 0 14.5 3.5L20 15"/><path d="M20 20v-5h-5"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  alert: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18v.5"/>',
  pen: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3z"/>'
};

function icon(name, cls) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  if (cls) svg.setAttribute("class", cls);
  svg.innerHTML = ICONS[name] || ""; // static strings from ICONS only
  return svg;
}

function showMsg(id, msg) {
  const n = $(id);
  if (!n) return;
  n.textContent = msg || "";
  n.hidden = !msg;
}

function setBusy(btn, busy, label) {
  btn.disabled = busy;
  if (label) btn.textContent = label;
}

function copyText(text, btn) {
  const done = () => {
    const old = btn.textContent;
    btn.textContent = "Copied ✓";
    setTimeout(() => { btn.textContent = old; }, 1600);
  };
  const fallback = () => {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); done(); } catch (e) { /* nothing more to try */ }
    ta.remove();
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
  else fallback();
}

function timeAgo(iso) {
  const t = Date.parse(iso);
  if (!isFinite(t)) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return m + (m === 1 ? " minute ago" : " minutes ago");
  const h = Math.round(s / 3600);
  if (h < 24) return h + (h === 1 ? " hour ago" : " hours ago");
  const d = Math.round(s / 86400);
  if (d < 30) return d + (d === 1 ? " day ago" : " days ago");
  return fullDate(iso);
}

function fullDate(iso, withTime) {
  const d = new Date(iso);
  if (!isFinite(d.getTime())) return "";
  const opts = withTime
    ? { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }
    : { year: "numeric", month: "short", day: "numeric" };
  return d.toLocaleString("en-US", opts);
}

function fmtDuration(sec) {
  const m = Math.round(sec / 60);
  if (m < 1) return "0 min";
  const h = Math.floor(m / 60);
  return h ? h + " h " + String(m % 60).padStart(2, "0") + " min" : m + " min";
}

// a "service unreachable / blocked" error, as opposed to something the database refused
function isNetworkError(e) {
  const m = String((e && (e.message || e.code)) || e || "").toLowerCase();
  return m.includes("failed to fetch") || m.includes("network") || m.includes("timed out") || m.includes("service_unavailable") || m.includes("fetch");
}

function isSessionError(e) {
  const m = String((e && (e.message || e.code || "")) || e || "").toLowerCase();
  return (e && (e.status === 401 || e.code === "PGRST301")) || m.includes("not_authenticated") || m.includes("jwt") || m.includes("refresh token");
}

// the database part of 4.1.0 has not been installed (function / table / column missing)
function isMissingSetup(e) {
  const code = e && e.code;
  const m = String((e && e.message) || "").toLowerCase();
  return code === "PGRST202" || code === "PGRST205" || code === "42P01" || code === "42883" || code === "42703"
    || m.includes("could not find the function") || m.includes("could not find the table") || m.includes("does not exist");
}

function userMessage(e) {
  const m = String((e && (e.message || e.code)) || e || "").toLowerCase();
  if (m.includes("name_too_long")) return "That name is too long (40 characters at most).";
  if (m.includes("bad_avatar_path")) return "That picture could not be saved. Try another one.";
  if (m.includes("group_full")) return "Your group is full, so there is no invitation to manage.";
  if (m.includes("mime") || m.includes("invalid_mime") || m.includes("file type")) return "Use a PNG, JPEG or WebP picture.";
  if (m.includes("payload too large") || m.includes("exceeded the maximum") || m.includes("too large")) return "That picture is too big. Try a smaller one.";
  if (m.includes("row-level security") || m.includes("violates row")) return "You can only change your own items.";
  return friendlyError(e);
}

function showSessionExpired() {
  const n = $("groupNotice");
  n.hidden = false;
  n.textContent = "";
  n.append(el("strong", null, "Your session expired. "), "Log in again to continue. ");
  const b = el("button", "link-btn", "Log in");
  b.type = "button";
  b.addEventListener("click", async () => { await accountSignOut(); location.replace("auth.html?next=group.html"); });
  n.append(b);
}

// routes a failed request to the right message (never shows raw database errors)
function handleFailure(section, e) {
  console.error("Group dashboard (" + section + "):", e);
  if (isSessionError(e)) { showSessionExpired(); return; }
  if (isMissingSetup(e) && (section === "activity" || section === "notes")) { state.setup[section] = true; return; }
  state.errors[section] = isNetworkError(e)
    ? "Can’t reach the service right now (it may be blocked on this connection — try a VPN)."
    : "This couldn’t be loaded. Please try again.";
}

function skeletons(n, cls) {
  const box = el("div", "sk-list");
  for (let i = 0; i < n; i++) box.append(el("div", "sk " + (cls || "sk-row")));
  return box;
}

function stateCard(iconName, title, text, actionEl) {
  const box = el("div", "dash-empty");
  const ic = el("div", "dash-empty-icon");
  ic.append(icon(iconName));
  box.append(ic, el("h3", null, title));
  if (text) box.append(el("p", null, text));
  if (actionEl) box.append(actionEl);
  return box;
}

function retryButton(fn) {
  const b = el("button", "btn btn-ghost btn-sm", "Try again");
  b.type = "button";
  b.addEventListener("click", fn);
  return b;
}

function linkButton(text, href, primary) {
  const a = el("a", "btn btn-sm " + (primary ? "btn-primary" : "btn-ghost"), text);
  a.href = href;
  return a;
}

// ---------------------------------------------------------------- avatars (private bucket, signed links)

function initialOf(name) {
  const ch = String(name || "?").trim().charAt(0);
  return ch ? ch.toUpperCase() : "?";
}

// kind: "me" | "friend" | "group". Falls back to a letter (or the two lamps) if there is no
// picture or it can't be shown; never a broken image.
function avatarNode(kind, name, path, size) {
  const box = el("span", "av av-" + kind + (size ? " av-" + size : ""));
  const fallback = () => {
    box.textContent = "";
    box.classList.add("av-fallback");
    if (kind === "group") {
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 46 20");
      svg.setAttribute("aria-hidden", "true");
      svg.innerHTML = '<line x1="14" y1="10" x2="32" y2="10" stroke="#93a0bd" stroke-width="1"/><circle cx="8" cy="10" r="7" fill="#f2a541" fill-opacity="0.18"/><circle cx="8" cy="10" r="3.4" fill="#f2a541"/><circle cx="38" cy="10" r="7" fill="#5fb3a3" fill-opacity="0.18"/><circle cx="38" cy="10" r="3.4" fill="#5fb3a3"/>';
      box.append(svg);
    } else {
      box.append(initialOf(name));
    }
  };
  const url = path ? state.urls[path] : "";
  if (!url) { fallback(); return box; }
  const img = document.createElement("img");
  img.alt = "";
  img.decoding = "async";
  img.addEventListener("error", fallback);
  img.src = url;
  box.append(img);
  return box;
}

async function resolveAvatarUrls() {
  const sb = initSupabase();
  if (!sb || !state.info) return;
  const paths = [];
  if (state.info.avatar_path) paths.push(state.info.avatar_path);
  (state.info.members || []).forEach((m) => { if (m.avatar_path) paths.push(m.avatar_path); });
  const need = paths.filter((p) => !state.urls[p]);
  if (!need.length) return;
  try {
    const { data, error } = await withTimeout(sb.storage.from("avatars").createSignedUrls(need, 3600), AUTH_TIMEOUT_MS);
    if (error) throw error;
    (data || []).forEach((row) => { if (row && row.signedUrl && row.path) state.urls[row.path] = row.signedUrl; });
  } catch (e) {
    console.warn("Couldn't get picture links (showing letters instead):", e);
  }
}

// center-crops to a square and shrinks to 256 px, so uploads stay tiny (bucket limit: 1 MB)
function pictureToBlob(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        if (!side) throw new Error("empty picture");
        const out = Math.min(256, side);
        const c = document.createElement("canvas");
        c.width = c.height = out;
        c.getContext("2d").drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
        c.toBlob((blob) => {
          if (blob && blob.type === "image/webp") return resolve(blob);
          c.toBlob((jpeg) => (jpeg ? resolve(jpeg) : reject(new Error("could not read the picture"))), "image/jpeg", 0.88);
        }, "image/webp", 0.88);
      } catch (e) { reject(e); } finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("could not read the picture")); };
    img.src = url;
  });
}

// kind: "user" (your own picture) or "group". file === null removes the picture.
async function changeAvatar(kind, file) {
  const sb = initSupabase();
  if (!sb || !state.info) throw new Error("service_unavailable");
  const isGroup = kind === "group";
  const old = isGroup ? state.info.avatar_path : (state.info.members.find((m) => m.is_me) || {}).avatar_path;
  let path = null;
  if (file) {
    if (!/^image\//.test(file.type)) throw new Error("file type");
    if (file.size > 12 * 1024 * 1024) throw new Error("too large");
    const blob = await pictureToBlob(file);
    const ext = blob.type === "image/webp" ? "webp" : "jpg";
    path = (isGroup ? "groups/" + state.info.group_id : "users/" + state.info.my_id) + "/avatar-" + Date.now() + "." + ext;
    const up = await withTimeout(sb.storage.from("avatars").upload(path, blob, { contentType: blob.type, cacheControl: "3600", upsert: false }), 20000);
    if (up.error) throw up.error;
  }
  try {
    await groupRpc(isGroup ? "set_group_avatar" : "set_my_avatar", { p_path: path });
  } catch (e) {
    if (path) sb.storage.from("avatars").remove([path]).catch(() => {}); // don't leave a stray file
    throw e;
  }
  if (old && old !== path) sb.storage.from("avatars").remove([old]).catch(() => {});
  await loadInfo();
  renderAll();
}

function pickPicture(kind, onError) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/png,image/jpeg,image/webp,image/gif";
  input.addEventListener("change", async () => {
    const f = input.files && input.files[0];
    if (!f) return;
    try { await changeAvatar(kind, f); } catch (e) { console.error(e); onError(userMessage(e)); }
  });
  input.click();
}

// ---------------------------------------------------------------- data loading

function fetchTable(build) {
  const sb = initSupabase();
  if (!sb) return Promise.reject(new Error("service_unavailable"));
  return withTimeout(build(sb), AUTH_TIMEOUT_MS).then(({ data, error }) => { if (error) throw error; return data || []; });
}

async function loadInfo() {
  let info = null;
  state.legacy = false;
  try {
    info = await groupRpc("group_dashboard");
    const a = readAccount();
    if (a) { a.groupId = info ? info.group_id : null; writeAccount(a); }
  } catch (e) {
    if (!isMissingSetup(e)) throw e;
    // the 4.1.0 SQL is not installed yet: fall back to the plain group info
    state.legacy = true;
    const old = await refreshMyGroup();
    info = old && Object.assign({ my_id: account.userId, name: null, avatar_path: null, created_at: null }, old);
  }
  state.info = info;
  if (info) await resolveAvatarUrls();
  return info;
}

async function loadProgress() {
  const gid = state.info.group_id;
  const cols = "video_id, fraction, updated_at, updated_by, duration_seconds";
  try {
    state.progress = await fetchTable((sb) => sb.from("group_course_progress").select(cols).eq("group_id", gid));
  } catch (e) {
    if (!/duration_seconds/i.test(String(e && e.message))) throw e;
    state.progress = await fetchTable((sb) => sb.from("group_course_progress").select("video_id, fraction, updated_at, updated_by").eq("group_id", gid));
  }
  state.errors.progress = "";
}

async function loadActivity() {
  const gid = state.info.group_id;
  state.activity = await fetchTable((sb) => sb.from("group_activity")
    .select("id, actor_id, actor_name, kind, video_id, meta, created_at").eq("group_id", gid).order("created_at", { ascending: false }).limit(40));
  state.errors.activity = "";
}

async function loadNotes() {
  const gid = state.info.group_id;
  state.notes = await fetchTable((sb) => sb.from("group_notes")
    .select("id, author_id, author_name, title, body, created_at, updated_at").eq("group_id", gid).order("updated_at", { ascending: false }).limit(200));
  state.errors.notes = "";
}

const loaders = { progress: loadProgress, activity: loadActivity, notes: loadNotes };

async function loadSection(name) {
  if (state.legacy && (name === "activity" || name === "notes")) { state.setup[name] = true; state[name] = []; return; }
  try { await loaders[name](); } catch (e) { handleFailure(name, e); if (state[name] === null) state[name] = []; }
}

// ---------------------------------------------------------------- missing episode lengths

// Progress imported from before 4.0 has no episode length, so it can't count as watching time.
// Read it from each video's metadata (only the header is downloaded) and save it once.
function readDuration(url) {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    const done = (d) => {
      clearTimeout(timer);
      v.onloadedmetadata = v.onerror = null;
      v.removeAttribute("src");
      try { v.load(); } catch (e) { /* nothing to release */ }
      resolve(cleanDuration(d));
    };
    const timer = setTimeout(() => done(null), 20000);
    v.onloadedmetadata = () => done(v.duration);
    v.onerror = () => done(null);
    v.preload = "metadata";
    v.src = url;
  });
}

let backfilling = false;
async function backfillDurations() {
  if (backfilling || !state.info) return;
  const sb = initSupabase();
  const gid = state.info.group_id;
  const urls = new Map(VIDEO_LIST.map((v) => [v.id, v.url]));
  // "=== null": an old database without the column gives undefined, and is left alone
  const queue = (state.progress || []).filter((r) => r.duration_seconds === null && r.fraction > 0 && urls.has(r.video_id)).map((r) => r.video_id);
  if (!sb || !queue.length) return;
  backfilling = true;
  let saved = 0;
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift();
      const duration = await readDuration(urls.get(id));
      if (!duration) continue;
      try {
        const { error } = await withTimeout(sb.from("group_course_progress").update({ duration_seconds: duration })
          .eq("group_id", gid).eq("video_id", id), SUPABASE_TIMEOUT_MS);
        if (error) throw error;
      } catch (e) {
        console.error("Couldn't save an episode length:", e);
        queue.length = 0; // try again on the next visit
        return;
      }
      const row = state.progress.find((r) => r.video_id === id);
      if (row) row.duration_seconds = duration;
      if (++saved % 10 === 0) safe(renderStats);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  backfilling = false;
  if (saved) safe(renderStats);
}

// ---------------------------------------------------------------- statistics (from real rows only)

function computeStats() {
  const byId = new Map((state.progress || []).map((r) => [r.video_id, r]));
  const courses = COURSES.filter((c) => !c.comingSoon && c.sections.length).map((course) => {
    const total = course.sections.reduce((s, sec) => s + sec.totalEpisodes, 0);
    const videos = VIDEO_LIST.filter((v) => v.course === course.id);
    let sum = 0, done = 0, last = 0, started = false;
    videos.forEach((v) => {
      const r = byId.get(v.id);
      if (!r) return;
      sum += r.fraction;
      if (r.fraction >= COMPLETE_AT) done++;
      if (r.fraction > 0) { started = true; last = Math.max(last, Date.parse(r.updated_at) || 0); }
    });
    const pct = total > 0 ? Math.min(100, Math.round((sum / total) * 100)) : 0;
    const next = videos.find((v) => !(byId.get(v.id) && byId.get(v.id).fraction >= COMPLETE_AT)) || null;
    return { course, total, videos, done, pct, started, last, next, sum };
  });
  const all = { total: 0, sum: 0, done: 0 };
  courses.forEach((c) => { all.total += c.total; all.sum += c.sum; all.done += c.done; });
  let seconds = 0, known = 0, touched = 0;
  VIDEO_LIST.forEach((v) => {
    const r = byId.get(v.id);
    if (!r || r.fraction <= 0) return;
    touched++;
    if (r.duration_seconds) { seconds += r.fraction * r.duration_seconds; known++; }
  });
  return {
    courses,
    started: courses.filter((c) => c.started),
    active: courses.filter((c) => c.started && c.pct < 100),
    overallPct: all.total > 0 ? Math.min(100, Math.round((all.sum / all.total) * 100)) : 0,
    doneEpisodes: all.done,
    totalEpisodes: all.total,
    seconds, known, touched
  };
}

// ---------------------------------------------------------------- dialogs

function openDialog(dlg) {
  if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
}
function closeDialog(dlg) {
  if (dlg.close) dlg.close(); else dlg.removeAttribute("open");
}

// resolves true (confirmed) or false (cancelled / closed with Esc)
function confirmDialog(opts) {
  const dlg = $("confirmDlg");
  return new Promise((resolve) => {
    $("confirmTitle").textContent = opts.title;
    $("confirmText").textContent = opts.text;
    const yes = $("confirmYes");
    yes.textContent = opts.okLabel;
    yes.className = "btn " + (opts.danger ? "btn-danger-solid" : "btn-primary");
    let answer = false;
    const finish = () => {
      dlg.removeEventListener("close", finish);
      $("confirmForm").removeEventListener("submit", onYes);
      $("confirmNo").removeEventListener("click", onNo);
      resolve(answer);
    };
    const onYes = (ev) => { ev.preventDefault(); answer = true; closeDialog(dlg); finish(); };
    const onNo = () => { answer = false; closeDialog(dlg); finish(); };
    $("confirmForm").addEventListener("submit", onYes);
    $("confirmNo").addEventListener("click", onNo);
    dlg.addEventListener("close", finish);
    openDialog(dlg);
  });
}

// ---------------------------------------------------------------- header (hero)

function groupDisplayName() {
  const info = state.info;
  if (info.name) return info.name;
  return info.members.length > 1 ? info.members.map((m) => m.username).join(" & ") : "Your group";
}

function renderHero() {
  const info = state.info;
  const hero = $("dashHero");
  hero.textContent = "";
  if (!info) return;
  const canEdit = !state.legacy;

  const avWrap = el("div", "dash-hero-av");
  avWrap.append(avatarNode("group", groupDisplayName(), info.avatar_path, "xl"));
  if (canEdit) {
    const cam = el("button", "av-edit");
    cam.type = "button";
    cam.title = "Change group picture";
    cam.setAttribute("aria-label", "Change group picture");
    cam.append(icon("camera"));
    cam.addEventListener("click", () => pickPicture("group", (m) => showMsg("groupNotice", m)));
    avWrap.append(cam);
  }

  const main = el("div", "dash-hero-main");
  main.append(el("div", "dash-eyebrow", "Group"));
  const titleRow = el("div", "dash-title-row");
  titleRow.id = "titleRow";
  fillTitleRow(titleRow);
  main.append(titleRow);
  const bits = [];
  if (info.created_at) bits.push("Created " + fullDate(info.created_at));
  bits.push(info.members.length + "/" + MAX_MEMBERS + " members");
  main.append(el("div", "dash-meta", bits.join("  ·  ")));
  const chips = el("div", "dash-members");
  chips.id = "heroMembers";
  main.append(chips);

  const actions = el("div", "dash-hero-actions");
  const go = el("a", "btn btn-primary btn-glow", "Continue to courses");
  go.id = "continueBtn";
  go.href = nextPage;
  actions.append(go);

  hero.append(avWrap, main, actions);
  renderMemberChips();
}

function fillTitleRow(row) {
  row.textContent = "";
  row.append(el("h1", "dash-title", groupDisplayName()));
  if (state.legacy) return;
  const pen = el("button", "icon-btn");
  pen.type = "button";
  pen.title = "Rename group";
  pen.setAttribute("aria-label", "Rename group");
  pen.append(icon("pencil"));
  pen.addEventListener("click", () => startRename(row));
  row.append(pen);
}

function startRename(row) {
  row.textContent = "";
  const form = el("form", "dash-rename");
  const input = el("input");
  input.type = "text";
  input.maxLength = 40;
  input.value = state.info.name || "";
  input.placeholder = groupDisplayName();
  input.setAttribute("aria-label", "Group name");
  const save = el("button", "btn btn-primary btn-sm", "Save");
  save.type = "submit";
  const cancel = el("button", "btn btn-ghost btn-sm", "Cancel");
  cancel.type = "button";
  const err = el("p", "form-error");
  err.hidden = true;
  form.append(input, save, cancel);
  row.append(form, err);
  input.focus();
  cancel.addEventListener("click", () => fillTitleRow(row));
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    setBusy(save, true, "Saving…");
    try {
      await groupRpc("rename_group", { p_name: input.value });
      await loadInfo();
      await loadSection("activity");
      renderAll();
    } catch (e) {
      console.error(e);
      err.textContent = isSessionError(e) ? "Your session expired. Log in again." : userMessage(e);
      err.hidden = false;
      setBusy(save, false, "Save");
    }
  });
}

function renderMemberChips() {
  const box = $("heroMembers");
  if (!box || !state.info) return;
  box.textContent = "";
  state.info.members.forEach((m) => {
    const chip = el("div", "member-chip " + (m.is_me ? "me" : "friend"));
    chip.append(avatarNode(m.is_me ? "me" : "friend", m.username, m.avatar_path, "md"));
    const txt = el("div", "member-chip-text");
    const name = el("div", "member-chip-name", m.username);
    if (m.is_me) name.append(el("span", "member-tag", "you"));
    txt.append(name);
    const here = !m.is_me && state.friendsHere[m.username.toLowerCase()];
    if (here) {
      const ep = here.videoId ? VIDEO_LIST.find((v) => v.id === here.videoId) : null;
      const st = el("div", "member-presence online");
      st.append(el("span", "pdot"), ep ? "Watching " + episodeName(ep) : "Online now");
      txt.append(st);
    }
    chip.append(txt);
    box.append(chip);
  });
  if (state.info.members.length < MAX_MEMBERS) {
    const chip = el("div", "member-chip waiting");
    const ghost = el("span", "av av-md av-fallback", "?");
    chip.append(ghost, el("div", "member-chip-name", "Free seat"));
    box.append(chip);
  }
}

// ---------------------------------------------------------------- overview: statistics + continue card

function ring(pct) {
  const ns = "http://www.w3.org/2000/svg";
  const wrap = el("div", "ring dash-ring");
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 36 36");
  const bg = document.createElementNS(ns, "circle");
  const fg = document.createElementNS(ns, "circle");
  [bg, fg].forEach((c) => { c.setAttribute("cx", "18"); c.setAttribute("cy", "18"); c.setAttribute("r", "15.9"); });
  bg.setAttribute("class", "ring-bg");
  fg.setAttribute("class", "ring-fg");
  fg.setAttribute("stroke-dasharray", "0 100");
  fg.setAttribute("pathLength", "100");
  svg.append(bg, fg);
  wrap.append(svg, el("div", "ring-pct", pct + "%"));
  requestAnimationFrame(() => requestAnimationFrame(() => fg.setAttribute("stroke-dasharray", pct + " 100")));
  return wrap;
}

function statCard(iconName, label, value, hint, extraClass) {
  const c = el("div", "glass-card stat-card " + (extraClass || ""));
  const ic = el("div", "stat-icon");
  ic.append(icon(iconName));
  c.append(ic, el("div", "stat-value", value), el("div", "stat-label", label));
  if (hint) c.append(el("div", "stat-hint", hint));
  return c;
}

function renderStats() {
  const box = $("statsBox");
  box.textContent = "";
  box.className = "dash-stats";
  if (state.errors.progress) {
    box.className = "";
    box.append(stateCard("alert", "Statistics unavailable", state.errors.progress, retryButton(async () => { await loadSection("progress"); renderAll(); })));
    return;
  }
  if (state.progress === null) {
    for (let i = 0; i < 5; i++) box.append(el("div", "sk sk-stat"));
    return;
  }
  const st = computeStats();
  if (!st.started.length) {
    box.className = "";
    box.append(stateCard("play", "Nothing watched yet",
      "Once anyone in the group starts an episode, your group’s progress, finished episodes and watching time show up here.",
      linkButton("Start watching", nextPage, true)));
    return;
  }
  const main = el("div", "glass-card stat-card stat-main");
  main.append(ring(st.overallPct));
  const t = el("div", "stat-main-text");
  t.append(el("div", "stat-label", "Group progress"),
    el("div", "stat-value", st.overallPct + "%"),
    el("div", "stat-hint", "of everything available (" + st.totalEpisodes + " episodes)"));
  main.append(t);
  box.append(main,
    statCard("book", "Courses started", String(st.started.length), "of " + st.courses.length + " available"),
    statCard("check", "Episodes completed", String(st.doneEpisodes), "of " + st.totalEpisodes),
    statCard("clock", "Watching time",
      st.known ? fmtDuration(st.seconds) : "—",
      st.known ? (st.known < st.touched ? "from " + st.known + " of " + st.touched + " episodes with a known length" : "based on how far you’ve each watched")
               : "appears after your next episode"),
    statCard("layers", "Active courses", String(st.active.length), st.active.length ? "started, not finished" : "none in progress"));
}

function roomLink(videoId) { return "room.html?video=" + encodeURIComponent(videoId); }

function logoNode(course, cls) {
  const box = el("span", "dc-logo " + (cls || ""));
  const fallback = () => { box.textContent = ""; box.classList.add("fallback"); box.append(initialOf(course.title)); };
  if (!course.logo) { fallback(); return box; }
  const img = document.createElement("img");
  img.alt = "";
  img.loading = "lazy";
  img.addEventListener("error", fallback);
  img.src = course.logo;
  box.append(img);
  return box;
}

function renderContinue() {
  const box = $("continueBox");
  box.textContent = "";
  if (state.progress === null) { box.append(el("div", "sk sk-continue")); return; }
  const byId = new Map(state.progress.map((r) => [r.video_id, r]));
  const done = (id) => byId.get(id) && byId.get(id).fraction >= COMPLETE_AT;
  const next = VIDEO_LIST.find((v) => !done(v.id));
  const card = el("section", "glass-card dash-card continue-card");
  card.append(el("div", "dash-kicker", "Continue watching"));
  if (!next) {
    card.append(stateCard("star", VIDEO_LIST.length ? "You’ve watched everything available" : "No episodes yet",
      VIDEO_LIST.length ? "New episodes will show up here when they are added." : "Episodes will appear here once they are added to the site.",
      linkButton("Browse courses", "index.html", false)));
    box.append(card);
    return;
  }
  const course = COURSE_BY_ID[next.course];
  const section = SECTION_BY_ID[next.section];
  const frac = byId.get(next.id) ? byId.get(next.id).fraction : 0;
  const row = el("div", "continue-row");
  row.append(logoNode(course, "dc-logo-lg"));
  const info = el("div", "continue-info");
  info.append(el("div", "continue-ep", "Episode " + episodeNumber(next) + " · " + episodeName(next)),
    el("div", "continue-sub", course.title + (section ? " · " + section.title : "")));
  const bar = el("div", "dc-bar");
  const fill = el("span");
  fill.style.width = Math.round(frac * 100) + "%";
  bar.append(fill);
  info.append(bar, el("div", "continue-sub", frac > 0 ? Math.round(frac * 100) + "% watched together" : "Not started yet"));
  row.append(info);
  card.append(row);
  const actions = el("div", "continue-actions");
  actions.append(linkButton(frac > 0 ? "Resume episode" : "Start episode", roomLink(next.id), true), linkButton("All courses", "index.html", false));
  card.append(actions);
  box.append(card);
}

// ---------------------------------------------------------------- courses tab

function renderCourses() {
  const box = $("coursesBox");
  box.textContent = "";
  if (state.errors.progress) {
    box.append(stateCard("alert", "Courses unavailable", state.errors.progress, retryButton(async () => { await loadSection("progress"); renderAll(); })));
    return;
  }
  if (state.progress === null) { box.append(skeletons(3, "sk-course")); return; }
  const st = computeStats();
  if (!st.started.length) {
    box.append(stateCard("book", "No courses watched yet", "Courses your group starts show up here with your shared progress.", linkButton("Browse courses", "index.html", true)));
    return;
  }
  const grid = el("div", "dash-courses");
  st.started.sort((a, b) => b.last - a.last).forEach((c) => {
    const card = el("article", "glass-card course-row");
    card.append(logoNode(c.course));
    const info = el("div", "course-row-info");
    info.append(el("h3", null, c.course.title));
    const bar = el("div", "dc-bar");
    const fill = el("span");
    fill.style.width = c.pct + "%";
    bar.append(fill);
    const line = el("div", "course-row-line");
    line.append(el("span", "course-pct", c.pct + "%"), el("span", null, c.done + " of " + c.total + " episodes completed"));
    info.append(bar, line, el("div", "course-last", c.last ? "Last activity " + timeAgo(new Date(c.last).toISOString()) : ""));
    card.append(info);
    const target = c.next || c.videos[0];
    if (target) card.append(linkButton(c.next ? "Continue watching" : "Watch again", roomLink(target.id), !!c.next));
    grid.append(card);
  });
  box.append(grid);
  const rest = st.courses.length - st.started.length;
  if (rest > 0) box.append(el("p", "dash-footnote", rest + (rest === 1 ? " more course is" : " more courses are") + " available to start from the home page."));
}

// ---------------------------------------------------------------- activity feed

const ACTIVITY_ICON = {
  group_created: "star", member_joined: "userPlus", member_left: "userMinus", group_renamed: "pen",
  episode_started: "play", episode_completed: "check", note_added: "note"
};

function activityLine(a) {
  const line = el("div", "feed-text");
  const mine = state.info && a.actor_id === state.info.my_id;
  line.append(el("strong", "feed-actor " + (mine ? "me" : "friend"), a.actor_name));
  const ep = a.video_id ? VIDEO_LIST.find((v) => v.id === a.video_id) : null;
  const meta = a.meta || {};
  const episodeRef = () => {
    if (!ep) return "an episode";
    const link = el("a", "feed-link", "“" + episodeName(ep) + "”");
    link.href = roomLink(ep.id);
    return link;
  };
  const courseTag = () => (ep && COURSE_BY_ID[ep.course] ? [" · " + COURSE_BY_ID[ep.course].title] : []);
  switch (a.kind) {
    case "group_created": line.append(" created the group"); break;
    case "member_joined": line.append(" joined the group"); break;
    case "member_left": line.append(" left the group"); break;
    case "group_renamed": line.append(meta.name ? " renamed the group to “" + meta.name + "”" : " reset the group name"); break;
    case "episode_started": line.append(" started ", episodeRef(), ...courseTag()); break;
    case "episode_completed": line.append(" finished ", episodeRef(), ...courseTag()); break;
    case "note_added": line.append(" added a note", meta.title ? " “" + meta.title + "”" : ""); break;
    default: line.append(" did something");
  }
  return line;
}

function renderFeed(box, limit) {
  box.textContent = "";
  if (state.setup.activity) {
    box.append(stateCard("pulse", "Activity isn’t set up yet", "The group dashboard database update hasn’t been applied (see the README, step 2). Everything else works."));
    return;
  }
  if (state.errors.activity) {
    box.append(stateCard("alert", "Activity unavailable", state.errors.activity, retryButton(async () => { await loadSection("activity"); renderAll(); })));
    return;
  }
  if (state.activity === null) { box.append(skeletons(limit > 5 ? 5 : 4, "sk-row")); return; }
  if (!state.activity.length) {
    box.append(stateCard("pulse", "No activity yet", "Finish an episode, change the group or add a note and it will show up here."));
    return;
  }
  const list = el("ul", "feed");
  state.activity.slice(0, limit).forEach((a) => {
    const li = el("li", "feed-item");
    const ic = el("span", "feed-icon k-" + a.kind);
    ic.append(icon(ACTIVITY_ICON[a.kind] || "pulse"));
    const time = el("time", "feed-time", timeAgo(a.created_at));
    time.dateTime = a.created_at;
    time.title = fullDate(a.created_at, true);
    li.append(ic, activityLine(a), time);
    list.append(li);
  });
  box.append(list);
}

// ---------------------------------------------------------------- shared notes

function renderNotes() {
  const box = $("notesBox");
  box.textContent = "";
  $("newNoteBtn").hidden = state.setup.notes || !!state.errors.notes;
  if (state.setup.notes) {
    box.append(stateCard("note", "Notes aren’t set up yet", "The group dashboard database update hasn’t been applied (see the README, step 2). Everything else works."));
    return;
  }
  if (state.errors.notes) {
    box.append(stateCard("alert", "Notes unavailable", state.errors.notes, retryButton(async () => { await loadSection("notes"); renderAll(); })));
    return;
  }
  if (state.notes === null) { box.append(skeletons(3, "sk-note")); return; }
  if (!state.notes.length) {
    const add = el("button", "btn btn-primary btn-sm", "Write the first note");
    add.type = "button";
    add.addEventListener("click", () => openNoteEditor(null));
    box.append(stateCard("note", "No shared notes yet", "Keep links, questions and things to remember for your group in one place.", add));
    return;
  }
  const grid = el("div", "dash-notes");
  state.notes.forEach((n) => {
    const mine = n.author_id === state.info.my_id;
    const card = el("article", "glass-card note-card " + (mine ? "me" : "friend"));
    card.append(el("h3", null, n.title));
    const body = el("p", "note-body", n.body);
    card.append(body);
    const foot = el("div", "note-foot");
    const who = el("span", "note-who " + (mine ? "me" : "friend"), mine ? "You" : n.author_name);
    const edited = Date.parse(n.updated_at) - Date.parse(n.created_at) > 60000;
    const when = el("span", "note-when", (edited ? "Updated " + timeAgo(n.updated_at) : timeAgo(n.created_at)));
    when.title = "Created " + fullDate(n.created_at, true) + (edited ? " · Updated " + fullDate(n.updated_at, true) : "");
    foot.append(who, when);
    card.append(foot);
    if (n.body.length > 220 || n.body.split("\n").length > 5) {
      body.classList.add("clamped");
      const more = el("button", "link-btn note-more", "Show more");
      more.type = "button";
      more.addEventListener("click", () => {
        const open = body.classList.toggle("clamped");
        more.textContent = open ? "Show more" : "Show less";
      });
      card.insertBefore(more, foot);
    }
    if (mine) {
      const acts = el("div", "note-actions");
      const edit = el("button", "btn btn-ghost btn-sm", "Edit");
      edit.type = "button";
      edit.addEventListener("click", () => openNoteEditor(n));
      const del = el("button", "btn btn-ghost btn-sm btn-danger", "Delete");
      del.type = "button";
      del.addEventListener("click", () => deleteNote(n));
      acts.append(edit, del);
      card.append(acts);
    }
    grid.append(card);
  });
  box.append(grid);
}

let editingNote = null;

function updateNoteCount() {
  $("noteCount").textContent = $("noteBody").value.length + " / 10000";
}

function openNoteEditor(note) {
  editingNote = note;
  $("noteDlgTitle").textContent = note ? "Edit note" : "New note";
  $("noteTitle").value = note ? note.title : "";
  $("noteBody").value = note ? note.body : "";
  showMsg("noteError", "");
  setBusy($("noteSave"), false, "Save note");
  updateNoteCount();
  openDialog($("noteDlg"));
  $("noteTitle").focus();
}

async function saveNote(ev) {
  ev.preventDefault();
  const title = $("noteTitle").value.trim();
  const body = $("noteBody").value;
  if (!title) return showMsg("noteError", "Give your note a title.");
  const btn = $("noteSave");
  setBusy(btn, true, "Saving…");
  showMsg("noteError", "");
  try {
    const sb = initSupabase();
    if (!sb) throw new Error("service_unavailable");
    const q = editingNote
      ? sb.from("group_notes").update({ title, body }).eq("id", editingNote.id)
      : sb.from("group_notes").insert({ group_id: state.info.group_id, author_id: state.info.my_id, title, body });
    const { error } = await withTimeout(q, AUTH_TIMEOUT_MS);
    if (error) throw error;
    closeDialog($("noteDlg"));
    await Promise.all([loadSection("notes"), loadSection("activity")]);
    renderAll();
  } catch (e) {
    console.error(e);
    showMsg("noteError", isSessionError(e) ? "Your session expired. Log in again." : userMessage(e));
    setBusy(btn, false, "Save note");
  }
}

async function deleteNote(n) {
  const ok = await confirmDialog({ title: "Delete this note?", text: "“" + n.title + "” will be deleted for everyone in the group. This can’t be undone.", okLabel: "Delete note", danger: true });
  if (!ok) return;
  try {
    const sb = initSupabase();
    if (!sb) throw new Error("service_unavailable");
    const { error } = await withTimeout(sb.from("group_notes").delete().eq("id", n.id), AUTH_TIMEOUT_MS);
    if (error) throw error;
    await loadSection("notes");
    renderAll();
  } catch (e) {
    console.error(e);
    if (isSessionError(e)) showSessionExpired();
    else { const b = $("groupNotice"); b.hidden = false; b.textContent = userMessage(e); }
  }
}

// ---------------------------------------------------------------- settings

function settingsCard(title, subtitle, extraClass) {
  const c = el("section", "glass-card dash-card " + (extraClass || ""));
  c.append(el("h2", null, title));
  if (subtitle) c.append(el("p", "auth-sub", subtitle));
  return c;
}

async function runAction(btn, busyLabel, label, errEl, fn) {
  errEl.hidden = true;
  setBusy(btn, true, busyLabel);
  try { await fn(); } catch (e) {
    console.error(e);
    errEl.textContent = isSessionError(e) ? "Your session expired. Log in again." : userMessage(e);
    errEl.hidden = false;
  }
  if (btn.isConnected) setBusy(btn, false, label);
}

function renderSettings() {
  const box = $("settingsBox");
  box.textContent = "";
  const info = state.info;
  if (!info) return;

  if (state.legacy) {
    const n = el("div", "notice");
    n.append(el("strong", null, "Dashboard update needed. "), "Group name, pictures, notes and activity need the new database update (README, step 2). Invitations, courses and leaving still work.");
    box.append(n);
  }

  // --- invitation
  const inv = settingsCard("Invitation", "Your group has room for up to " + MAX_MEMBERS + " people.");
  const invErr = el("p", "form-error");
  invErr.hidden = true;
  if (info.members.length >= MAX_MEMBERS) {
    inv.append(el("p", "dash-note", "Your group is full, so no invitation is needed. If someone leaves, a new code is made."));
  } else if (info.invite_code) {
    const row = el("div", "invite-row");
    row.append(el("code", "invite-code", info.invite_code));
    const copy = el("button", "btn btn-ghost btn-sm", "Copy");
    copy.type = "button";
    copy.addEventListener("click", () => copyText(info.invite_code, copy));
    row.append(copy);
    inv.append(row, el("p", "field-hint", "Send this to your friends. It works until the group is full."));
    const acts = el("div", "dash-btn-row");
    if (!state.legacy) {
      const regen = el("button", "btn btn-ghost btn-sm", "Regenerate code");
      regen.type = "button";
      regen.prepend(icon("refresh", "btn-ic"));
      regen.addEventListener("click", async () => {
        const ok = await confirmDialog({ title: "Make a new code?", text: "The current code will stop working. Anyone you already sent it to will need the new one.", okLabel: "Make new code" });
        if (ok) await runAction(regen, "Working…", "Regenerate code", invErr, async () => { await groupRpc("regenerate_invitation"); await loadInfo(); renderAll(); });
      });
      const revoke = el("button", "btn btn-ghost btn-sm btn-danger", "Revoke code");
      revoke.type = "button";
      revoke.prepend(icon("ban", "btn-ic"));
      revoke.addEventListener("click", async () => {
        const ok = await confirmDialog({ title: "Revoke this code?", text: "Nobody will be able to join with it. You can make a new code whenever you like.", okLabel: "Revoke code", danger: true });
        if (ok) await runAction(revoke, "Working…", "Revoke code", invErr, async () => { await groupRpc("revoke_invitation"); await loadInfo(); renderAll(); });
      });
      acts.append(regen, revoke);
      inv.append(acts);
    }
  } else {
    inv.append(el("p", "dash-note", "There is no active invitation, so nobody can join right now."));
    if (!state.legacy) {
      const make = el("button", "btn btn-primary btn-sm", "Create a new code");
      make.type = "button";
      make.addEventListener("click", () => runAction(make, "Creating…", "Create a new code", invErr, async () => { await groupRpc("regenerate_invitation"); await loadInfo(); renderAll(); }));
      inv.append(make);
    }
  }
  inv.append(invErr);

  // --- group profile
  const prof = settingsCard("Group profile", state.legacy ? "Available after the dashboard database update." : "The name and picture everyone in the group sees.");
  if (!state.legacy) {
    const profErr = el("p", "form-error");
    profErr.hidden = true;
    const row = el("div", "settings-av-row");
    row.append(avatarNode("group", groupDisplayName(), info.avatar_path, "lg"));
    const btns = el("div", "dash-btn-row");
    const up = el("button", "btn btn-ghost btn-sm", info.avatar_path ? "Change picture" : "Upload picture");
    up.type = "button";
    up.prepend(icon("camera", "btn-ic"));
    up.addEventListener("click", () => pickPicture("group", (m) => { profErr.textContent = m; profErr.hidden = false; }));
    btns.append(up);
    if (info.avatar_path) {
      const rm = el("button", "btn btn-ghost btn-sm", "Remove");
      rm.type = "button";
      rm.addEventListener("click", () => runAction(rm, "Removing…", "Remove", profErr, () => changeAvatar("group", null)));
      btns.append(rm);
    }
    row.append(btns);
    prof.append(row);
    const form = el("form", "settings-name");
    const lab = el("label", "field");
    lab.append(el("span", null, "Group name"));
    const input = el("input");
    input.type = "text";
    input.maxLength = 40;
    input.value = info.name || "";
    input.placeholder = info.members.map((m) => m.username).join(" & ");
    lab.append(input);
    const save = el("button", "btn btn-primary btn-sm", "Save name");
    save.type = "submit";
    form.append(lab, save);
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      runAction(save, "Saving…", "Save name", profErr, async () => { await groupRpc("rename_group", { p_name: input.value }); await loadInfo(); await loadSection("activity"); renderAll(); });
    });
    prof.append(form, el("p", "field-hint", "Leave it empty to show both usernames."), profErr);
  }

  // --- members
  const mem = settingsCard("Members");
  const memErr = el("p", "form-error");
  memErr.hidden = true;
  const list = el("ul", "settings-members");
  info.members.forEach((m) => {
    const li = el("li", "settings-member");
    li.append(avatarNode(m.is_me ? "me" : "friend", m.username, m.avatar_path, "md"));
    const t = el("div", "settings-member-text");
    const nm = el("div", "member-chip-name", m.username);
    if (m.is_me) nm.append(el("span", "member-tag", "you"));
    t.append(nm, el("div", "dash-meta", "Joined " + fullDate(m.joined_at)));
    li.append(t);
    if (m.is_me && !state.legacy) {
      const b = el("button", "btn btn-ghost btn-sm", m.avatar_path ? "Change picture" : "Add picture");
      b.type = "button";
      b.addEventListener("click", () => pickPicture("user", (msg) => { memErr.textContent = msg; memErr.hidden = false; }));
      li.append(b);
      if (m.avatar_path) {
        const rm = el("button", "btn btn-ghost btn-sm", "Remove");
        rm.type = "button";
        rm.addEventListener("click", () => runAction(rm, "Removing…", "Remove", memErr, () => changeAvatar("user", null)));
        li.append(rm);
      }
    }
    list.append(li);
  });
  mem.append(list, memErr);

  // --- leave
  const leave = settingsCard("Leave group", "You can then create or join another group.", "danger-zone");
  const leaveErr = el("p", "form-error");
  leaveErr.hidden = true;
  const leaveBtn = el("button", "btn btn-ghost btn-danger", "Leave group…");
  leaveBtn.id = "leaveBtn";
  leaveBtn.type = "button";
  leaveBtn.addEventListener("click", () => leaveGroup(leaveBtn, leaveErr));
  leave.append(leaveBtn, leaveErr);

  const cols = el("div", "dash-settings-grid");
  const left = el("div"), right = el("div");
  left.append(prof, mem);
  right.append(inv, leave);
  cols.append(left, right);
  box.append(cols);
}

async function leaveGroup(btn, errEl) {
  const info = state.info;
  const alone = info.members.length < 2;
  const ok = await confirmDialog({
    title: "Leave this group?",
    text: alone
      ? "You are the only member, so the group is deleted for good: its progress, chat, notes and activity can’t be recovered."
      : "The others keep the group with its progress, chat, notes and activity (notes you wrote stay, with your name on them). You will no longer see any of it, and they get a new invitation code. Your account stays, so you can create or join another group.",
    okLabel: "Leave group",
    danger: true
  });
  if (!ok) return;
  await runAction(btn, "Leaving…", "Leave group…", errEl, async () => {
    const sb = initSupabase();
    if (alone && info.avatar_path && sb) { try { await sb.storage.from("avatars").remove([info.avatar_path]); } catch (e) { /* best effort */ } }
    await groupLeave();
    stopLive();
    state.info = null; state.progress = state.activity = state.notes = null;
    state.errors = {}; state.setup = { activity: false, notes: false }; state.friendsHere = {};
    await start();
  });
}

// ---------------------------------------------------------------- tabs, rendering, live updates

function safe(fn) { try { fn(); } catch (e) { console.error("render:", e); } }

function renderAll() {
  if (!state.info) return;
  const editing = document.querySelector("#titleRow .dash-rename");
  if (!editing) safe(renderHero); // don't wipe a rename in progress
  safe(renderStats);
  safe(renderContinue);
  safe(renderCourses);
  safe(() => renderFeed($("activityPreview"), 5));
  safe(() => renderFeed($("activityBox"), 40));
  safe(renderNotes);
  safe(renderSettings);
}

function showTab(name, focusTab) {
  if (!TABS.includes(name)) name = "overview";
  state.tab = name;
  TABS.forEach((t) => {
    const btn = $("tab-" + t);
    const on = t === name;
    btn.setAttribute("aria-selected", on ? "true" : "false");
    btn.tabIndex = on ? 0 : -1;
    $("panel-" + t).hidden = !on;
  });
  if (focusTab) $("tab-" + name).focus();
  if (location.hash.slice(1) !== name) history.replaceState(null, "", "#" + name);
}

function setupTabs() {
  document.querySelectorAll(".dash-nav [data-tab]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));
  $("viewGroup").querySelector(".dash-nav").addEventListener("keydown", (ev) => {
    if (ev.key !== "ArrowRight" && ev.key !== "ArrowLeft") return;
    const i = TABS.indexOf(state.tab) + (ev.key === "ArrowRight" ? 1 : -1);
    showTab(TABS[(i + TABS.length) % TABS.length], true);
    ev.preventDefault();
  });
  document.querySelectorAll("[data-goto]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.goto)));
  window.addEventListener("hashchange", () => showTab(location.hash.slice(1)));
}

function stopLive() {
  clearTimeout(pollTimer);
  const sb = initSupabase();
  if (liveChannel && sb) { try { sb.removeChannel(liveChannel); } catch (e) { /* ignore */ } }
  liveChannel = null;
  lobby = null;
}

// follow real changes made by your friend (only your group's rows are ever delivered)
function startLive() {
  const sb = initSupabase();
  if (!sb || liveChannel || !state.info) return;
  const gid = state.info.group_id;
  const timers = {};
  const refresh = (name) => {
    clearTimeout(timers[name]);
    timers[name] = setTimeout(async () => {
      if (name === "notes" || name === "activity") { if (state.setup[name]) return; }
      await loadSection(name);
      if (name === "notes") loadSection("activity").then(renderAll);
      renderAll();
    }, 400);
  };
  try {
    liveChannel = sb.channel("dash:" + gid);
    const tables = { group_course_progress: "progress" };
    if (!state.legacy) { tables.group_activity = "activity"; tables.group_notes = "notes"; }
    Object.keys(tables).forEach((t) => {
      liveChannel.on("postgres_changes", { event: "*", schema: "public", table: t, filter: "group_id=eq." + gid }, () => refresh(tables[t]));
    });
    realtimeAuthReady(sb).then(() => liveChannel && liveChannel.subscribe());
  } catch (e) {
    console.warn("Live updates are off:", e);
    liveChannel = null;
  }
  // who is here right now (real presence; nothing is stored)
  lobby = joinLobby(null, (others) => {
    state.friendsHere = {};
    others.forEach((o) => { state.friendsHere[o.name.toLowerCase()] = { videoId: o.videoId }; });
    renderMemberChips();
  });
}

function pollForFriend() {
  clearTimeout(pollTimer);
  if (!state.info) return;
  pollTimer = setTimeout(async () => {
    try {
      const names = () => state.info.members.map((m) => m.username).join();
      const before = names();
      await loadInfo();
      if (state.info && names() !== before) renderAll();
    } catch (e) { console.warn("Couldn't check for your friend:", e); }
    pollForFriend();
  }, 8000);
}

// ---------------------------------------------------------------- start

async function start() {
  showMsg("groupNotice", "");
  $("groupNotice").hidden = true;
  let info;
  try {
    info = await loadInfo();
  } catch (e) {
    console.error("Couldn't load the group:", e);
    if (isSessionError(e)) { showSessionExpired(); return; }
    const n = $("groupNotice");
    n.hidden = false;
    n.textContent = "";
    n.append(el("strong", null, "Can’t reach the service. "), userMessage(e) + " ");
    n.append(retryButton(start));
    // keep the page useful: if this device knows we are in a group, offer the way on
    const a = readAccount();
    if (a && a.groupId) {
      $("viewNoGroup").hidden = true;
      $("viewGroup").hidden = false;
      $("dashHero").textContent = "";
      const main = el("div", "dash-hero-main");
      main.append(el("div", "dash-eyebrow", "Group"), el("h1", "dash-title", "Your group"), el("div", "dash-meta", "Group details can’t be loaded right now."));
      const go = el("a", "btn btn-primary btn-glow", "Continue to courses");
      go.href = nextPage;
      go.id = "continueBtn";
      $("dashHero").append(main, el("div", "dash-hero-actions"));
      $("dashHero").lastChild.append(go);
      document.querySelector(".dash-nav").hidden = true;
      TABS.forEach((t) => { $("panel-" + t).hidden = true; });
    }
    return;
  }
  document.querySelector(".dash-nav").hidden = false;
  $("viewNoGroup").hidden = !!info;
  $("viewGroup").hidden = !info;
  if (!info) return;
  showTab(location.hash.slice(1) || "overview");
  renderAll(); // skeletons while the rest loads
  await Promise.all([loadSection("progress"), loadSection("activity"), loadSection("notes")]);
  renderAll();
  backfillDurations();
  startLive();
  pollForFriend();
}

if (account) {
  $("accountPill").hidden = false;
  $("accountName").textContent = account.username;
  $("whoAmI").textContent = account.username;
  setupTabs();
  start();
}

$("noteForm").addEventListener("submit", saveNote);
$("noteCancel").addEventListener("click", () => closeDialog($("noteDlg")));
$("noteBody").addEventListener("input", updateNoteCount);
$("newNoteBtn").addEventListener("click", () => openNoteEditor(null));

$("createBtn").addEventListener("click", async () => {
  const btn = $("createBtn");
  showMsg("noGroupError", "");
  setBusy(btn, true, "Creating…");
  try {
    await groupCreate();
    await start();
  } catch (e) {
    console.error(e);
    showMsg("noGroupError", friendlyError(e));
  }
  setBusy(btn, false, "Create group");
});

$("joinForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = $("codeInput").value.trim();
  showMsg("noGroupError", "");
  if (!code) return showMsg("noGroupError", "Enter the code your friend sent you.");
  const btn = $("joinBtn");
  setBusy(btn, true, "Joining…");
  try {
    await groupJoin(code);
    await start();
  } catch (err) {
    console.error(err);
    showMsg("noGroupError", friendlyError(err));
  }
  setBusy(btn, false, "Join group");
});

$("logoutBtn").addEventListener("click", async () => {
  await accountSignOut();
  location.replace("auth.html");
});
