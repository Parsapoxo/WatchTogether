// Helpers shared between the landing page and the room page

const APP_VERSION = "4.12.2";
const MAX_MEMBERS = 4; // group size; the database enforces the same number

let _sbClient = null;

// set to true when the progress service couldn't be reached (so pages can tell the user)
let progressLoadFailed = false;

// How long to wait for the database before giving up. Some connections silently drop
// requests to it instead of refusing them, and without a limit the page would wait forever.
const SUPABASE_TIMEOUT_MS = 4000;

// returns null (instead of crashing the page) when the Supabase library itself couldn't be loaded
function initSupabase() {
  if (!_sbClient) {
    if (typeof supabase === "undefined") return null;
    // the login session is kept in this browser (localStorage) and renewed automatically,
    // so people stay signed in across refreshes, restarts and future visits
    _sbClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
    });
  }
  return _sbClient;
}

function withTimeout(promiseLike, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out after " + ms + "ms")), ms);
    Promise.resolve(promiseLike).then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); }
    );
  });
}

// ===================== accounts and groups =====================
// People sign in with a username + password. Supabase Auth only knows email + password, so the
// username is turned into a fixed, never-emailed address (<lowercase username>@AUTH_EMAIL_DOMAIN,
// see supabase-config.js). The password is handled by Supabase Auth only (hashed there).
// A small copy of who is signed in (user id, username, group id) is kept in localStorage so the
// pages can open instantly and keep working when Supabase is unreachable. It is NOT trusted for
// anything private: every private read and write is checked by the database (row level security).

const ACCOUNT_KEY = "watchtogether_account";
const AUTH_TIMEOUT_MS = 8000;
const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;

function readAccount() {
  try {
    const a = JSON.parse(localStorage.getItem(ACCOUNT_KEY) || "null");
    return a && typeof a.userId === "string" && typeof a.username === "string" ? a : null;
  } catch (e) {
    return null;
  }
}

function writeAccount(account) {
  try { localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account)); } catch (e) {}
}

function clearAccount() {
  try { localStorage.removeItem(ACCOUNT_KEY); } catch (e) {}
}

function getMyName() {
  const a = readAccount();
  return a ? a.username : "";
}

// the account's user id (this is also the sender id of chat messages and the presence key)
function getMyClientId() {
  const a = readAccount();
  return a ? a.userId : "";
}

function getMyGroupId() {
  const a = readAccount();
  return a && a.groupId ? a.groupId : "";
}

function usernameToEmail(username) {
  return username.trim().toLowerCase() + "@" + AUTH_EMAIL_DOMAIN;
}

function validateUsername(username) {
  return USERNAME_RE.test(username) ? "" : "Use 3–20 letters, numbers or underscores (no spaces).";
}

function validatePassword(password) {
  if (password.length < 8) return "Use at least 8 characters.";
  if (password.length > 72) return "Use at most 72 characters.";
  return "";
}

// turns a Supabase / network error into a short message for the screen
function friendlyError(err) {
  const raw = String((err && (err.message || err.code)) || err || "");
  const msg = raw.toLowerCase();
  if (msg.includes("invalid login credentials")) return "Wrong username or password.";
  if (msg.includes("already registered") || msg.includes("already been registered") || msg.includes("user_already_exists")) return "That username is already taken.";
  if (msg.includes("weak_password") || msg.includes("password should")) return "That password is too weak. Try a longer one.";
  if (msg.includes("over_request_rate_limit") || msg.includes("rate limit") || msg.includes("too many")) return "Too many attempts. Please wait a minute and try again.";
  if (msg.includes("email_confirmation_on")) return "Sign-up is not fully set up yet (email confirmation must be turned off in Supabase).";
  if (msg.includes("email_address_invalid") || msg.includes("invalid email")) return "Sign-up is not set up correctly yet (see README, “Accounts”).";
  if (msg.includes("invalid_code")) return "That code isn’t valid. It may have been used already — ask your group for a new one.";
  if (msg.includes("already_in_group")) return "You are already in a group.";
  if (msg.includes("group_full")) return "That group is already full (" + MAX_MEMBERS + "/" + MAX_MEMBERS + " members).";
  if (msg.includes("not_in_group")) return "You are not in a group.";
  if (msg.includes("failed to fetch") || msg.includes("network") || msg.includes("timed out") || msg.includes("service_unavailable") || msg.includes("fetch")) {
    return "Can’t reach the service right now (it may be blocked on this connection — try a VPN).";
  }
  return "Something went wrong. Please try again.";
}

// keep the local copy in step with a session (and the group the database says we are in)
async function adoptSession(session) {
  const user = session.user;
  const username = (user.user_metadata && user.user_metadata.username) || "";
  if (!username) throw new Error("Account has no username");
  writeAccount({ userId: user.id, username: username, groupId: null });
  await refreshMyGroup();
  return readAccount();
}

async function accountSignUp(username, password) {
  const sb = initSupabase();
  if (!sb) throw new Error("service_unavailable");
  const { data, error } = await withTimeout(
    sb.auth.signUp({ email: usernameToEmail(username), password: password, options: { data: { username: username.trim() } } }),
    AUTH_TIMEOUT_MS
  );
  if (error) throw error;
  if (!data.session) throw new Error("email_confirmation_on");
  return adoptSession(data.session);
}

async function accountSignIn(username, password) {
  const sb = initSupabase();
  if (!sb) throw new Error("service_unavailable");
  const { data, error } = await withTimeout(
    sb.auth.signInWithPassword({ email: usernameToEmail(username), password: password }),
    AUTH_TIMEOUT_MS
  );
  if (error) throw error;
  return adoptSession(data.session);
}

async function accountSignOut() {
  const sb = initSupabase();
  try {
    if (sb) await withTimeout(sb.auth.signOut(), 4000);
  } catch (e) {
    console.warn("Sign-out request failed (signing out on this device anyway):", e);
  }
  // make sure nothing of the session stays here, even if the request above failed
  try {
    Object.keys(localStorage).forEach((k) => { if (/^sb-.*-auth-token/.test(k)) localStorage.removeItem(k); });
  } catch (e) {}
  clearAccount();
}

// Asks the database which group we are in and updates the local copy.
// Returns { group_id, members: [{ username, is_me, joined_at }], invite_code } or null (no group).
async function refreshMyGroup() {
  const sb = initSupabase();
  if (!sb) throw new Error("service_unavailable");
  const { data, error } = await withTimeout(sb.rpc("my_group_info"), AUTH_TIMEOUT_MS);
  if (error) throw error;
  const a = readAccount();
  if (a) {
    a.groupId = data ? data.group_id : null;
    writeAccount(a);
  }
  return data || null;
}

async function groupRpc(name, args) {
  const sb = initSupabase();
  if (!sb) throw new Error("service_unavailable");
  const { data, error } = await withTimeout(sb.rpc(name, args), AUTH_TIMEOUT_MS);
  if (error) throw error;
  return data;
}

async function groupCreate() { await groupRpc("create_group"); return refreshMyGroup(); }
async function groupJoin(code) { await groupRpc("join_group", { p_code: code }); return refreshMyGroup(); }
async function groupLeave() { await groupRpc("leave_group"); return refreshMyGroup(); }

function redirectToAuth() {
  // some hosts (Cloudflare Pages) serve room.html as /room, so put the extension back
  const name = location.pathname.split("/").pop();
  const here = (name && !name.includes(".") ? name + ".html" : name) + location.search;
  location.replace("auth.html?next=" + encodeURIComponent(here));
}

// only plain page names of this site are allowed as a "go back to" target
function safeNextPage(next, fallback) {
  return typeof next === "string" && /^[A-Za-z0-9_.-]+\.html(\?[A-Za-z0-9_=&%.-]*)?$/.test(next) ? next : fallback;
}

// Call at the top of a page that needs an account (and, with needGroup, a group).
// Works from the local copy so the page can start at once (and offline); returns it, or
// returns null after starting a redirect. The real check runs in the background.
function guardAccount(needGroup) {
  const a = readAccount();
  if (!a) { redirectToAuth(); return null; }
  if (needGroup && !a.groupId) { location.replace("group.html"); return null; }
  verifyAccountInBackground(needGroup);
  return a;
}

async function verifyAccountInBackground(needGroup) {
  const sb = initSupabase();
  if (!sb) return; // library not loaded: keep working from the local copy
  const before = readAccount();
  try {
    sb.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") { clearAccount(); redirectToAuth(); }
    });
    const { data, error } = await withTimeout(sb.auth.getSession(), AUTH_TIMEOUT_MS);
    if (error) {
      if (error.name === "AuthRetryableFetchError" || !navigator.onLine) return; // offline: keep going
      throw error;
    }
    if (!data.session) { clearAccount(); redirectToAuth(); return; }
    if (!before || data.session.user.id !== before.userId) {
      await adoptSession(data.session); // someone else signed in in another tab
      location.reload();
      return;
    }
    const info = await refreshMyGroup();
    const gid = info ? info.group_id : null;
    if (needGroup && !gid) { location.replace("group.html"); return; }
    if ((before.groupId || null) !== gid) location.reload();
  } catch (e) {
    console.warn("Couldn't check the account (working from the saved copy):", e);
  }
}

// Realtime needs the user's token before a private channel is joined
function realtimeAuthReady(sb) {
  return withTimeout(sb.auth.getSession(), AUTH_TIMEOUT_MS)
    .then(({ data }) => {
      if (data && data.session && sb.realtime && sb.realtime.setAuth) sb.realtime.setAuth(data.session.access_token);
    })
    .catch(() => {});
}

// Live progress: calls onRow({ video_id, fraction }) whenever your group's progress changes
// (for example when your friend keeps watching). Only your own group's rows are delivered.
function watchGroupProgress(onRow) {
  const sb = initSupabase();
  const gid = getMyGroupId();
  if (!sb || !gid) return null;
  try {
    const ch = sb.channel("progress:" + gid);
    ch.on(
      "postgres_changes",
      { event: "*", schema: "public", table: "group_course_progress", filter: "group_id=eq." + gid },
      (payload) => { if (payload.new && payload.new.video_id) onRow(payload.new); }
    );
    realtimeAuthReady(sb).then(() => ch.subscribe());
    return ch;
  } catch (e) {
    console.warn("Couldn't watch live progress:", e);
    return null;
  }
}

// --- episode labels (shared by the home page and the watch page) ---

// "40 - Training (Part 3)" -> "40". Titles without a leading number are numbered
// by their position inside their course (so a course of 12 unnumbered episodes
// shows 1..12 even when the episodes are split into several sections).
function episodeNumber(video) {
  const m = video.title.match(/^(\d+)/);
  if (m) return m[1];
  const sameCourse = VIDEO_LIST.filter((v) => v.course === video.course);
  const pos = sameCourse.findIndex((v) => v.id === video.id);
  return pos >= 0 ? String(pos + 1) : "•";
}

// "40 - Training (Part 3)" -> "Training (Part 3)"
function episodeName(video) {
  return video.title.replace(/^\d+\s*[-–—:]\s*/, "");
}

// --- per-video watch progress, shared inside your group via Supabase ---

async function fetchProgressMap(videoIds) {
  const map = {};
  videoIds.forEach((id) => { map[id] = 0; });
  try {
    const sb = initSupabase();
    if (!sb) throw new Error("the Supabase library did not load");
    const gid = getMyGroupId();
    if (!gid) throw new Error("no group");
    const { data, error } = await withTimeout(
      sb.from("group_course_progress").select("video_id, fraction").eq("group_id", gid).in("video_id", videoIds),
      SUPABASE_TIMEOUT_MS
    );
    if (error) throw error;
    (data || []).forEach((row) => { map[row.video_id] = row.fraction; });
    progressLoadFailed = false;
    // the service is back: send what was saved on this device while it was unreachable
    const pushed = await flushPendingProgress();
    Object.keys(pushed).forEach((id) => { if (id in map) map[id] = pushed[id]; });
  } catch (e) {
    progressLoadFailed = true;
    console.error("Couldn't load shared progress:", e);
    // show what this device saved while the service was unreachable
    const pending = readPendingProgress();
    Object.keys(pending).forEach((id) => { if (id in map) map[id] = pending[id].fraction; });
  }
  return map;
}

// --- progress saved on this device while the progress service is unreachable ---
// Stored as { videoId: { fraction, at } } and sent to the service as soon as it answers again.
// (kept per group, so two groups using the same device never mix)
function pendingProgressKey() {
  return "watchtogether_pending_progress:" + (getMyGroupId() || "none");
}

function readPendingProgress() {
  try {
    const obj = JSON.parse(localStorage.getItem(pendingProgressKey()) || "{}");
    return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
  } catch (e) {
    return {};
  }
}

function writePendingProgress(obj) {
  try {
    if (Object.keys(obj).length) localStorage.setItem(pendingProgressKey(), JSON.stringify(obj));
    else localStorage.removeItem(pendingProgressKey());
  } catch (e) {}
}

// Removes the saved value only if it is still the one we sent (a newer one may have arrived meanwhile).
function clearPendingProgress(videoId, at) {
  const pending = readPendingProgress();
  if (pending[videoId] && (!at || pending[videoId].at === at)) {
    delete pending[videoId];
    writePendingProgress(pending);
  }
}

let _flushingProgress = false;

// Sends the progress saved on this device. If the service already has something newer for a
// video (e.g. your friend kept watching), that wins and the local value is dropped.
// Returns { videoId: fraction } for the videos whose value was sent or replaced by a newer one.
async function flushPendingProgress() {
  const result = {};
  const pending = readPendingProgress();
  const ids = Object.keys(pending);
  if (ids.length === 0 || _flushingProgress) return result;
  _flushingProgress = true;
  try {
    const sb = initSupabase();
    const gid = getMyGroupId();
    if (!sb || !gid) return result;
    const { data, error } = await withTimeout(
      sb.from("group_course_progress").select("video_id, fraction, updated_at").eq("group_id", gid).in("video_id", ids),
      SUPABASE_TIMEOUT_MS
    );
    if (error) throw error;
    const server = {};
    (data || []).forEach((row) => { server[row.video_id] = row; });
    for (const id of ids) {
      const p = pending[id];
      const row = server[id];
      const serverTime = row && row.updated_at ? Date.parse(row.updated_at) : NaN;
      if (row && isFinite(serverTime) && serverTime > Date.parse(p.at)) {
        result[id] = row.fraction;
        clearPendingProgress(id, p.at);
        continue;
      }
      const payload = { group_id: gid, video_id: id, fraction: p.fraction, updated_at: p.at };
      if (cleanDuration(p.duration) && _progressHasDuration) payload.duration_seconds = cleanDuration(p.duration);
      let res = await withTimeout(
        sb.from("group_course_progress").upsert(payload, { onConflict: "group_id,video_id" }),
        SUPABASE_TIMEOUT_MS
      );
      if (res && res.error && payload.duration_seconds && /duration_seconds/i.test(String(res.error.message || ""))) {
        _progressHasDuration = false;
        delete payload.duration_seconds;
        res = await withTimeout(
          sb.from("group_course_progress").upsert(payload, { onConflict: "group_id,video_id" }),
          SUPABASE_TIMEOUT_MS
        );
      }
      if (res && res.error) throw res.error;
      result[id] = p.fraction;
      clearPendingProgress(id, p.at);
    }
  } catch (e) {
    console.error("Couldn't send the progress saved on this device:", e);
  } finally {
    _flushingProgress = false;
  }
  return result;
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => { flushPendingProgress(); });
}

// True until the database says it has no `duration_seconds` column (the 4.1.0 SQL was not run yet).
// Saving progress must never depend on that column, so we then retry without it.
let _progressHasDuration = true;

// An episode's length in whole seconds, or null when it isn't known (yet).
function cleanDuration(seconds) {
  return typeof seconds === "number" && isFinite(seconds) && seconds >= 1 && seconds <= 86400 ? Math.round(seconds) : null;
}

async function saveSharedProgress(videoId, fraction, durationSeconds) {
  const clamped = Math.max(0, Math.min(1, fraction));
  const at = new Date().toISOString();
  const duration = cleanDuration(durationSeconds);
  try {
    const sb = initSupabase();
    if (!sb) throw new Error("the Supabase library did not load");
    const gid = getMyGroupId();
    if (!gid) throw new Error("no group");
    const row = { group_id: gid, video_id: videoId, fraction: clamped, updated_at: at };
    if (duration && _progressHasDuration) row.duration_seconds = duration;
    let { error } = await withTimeout(
      sb.from("group_course_progress").upsert(row, { onConflict: "group_id,video_id" }),
      SUPABASE_TIMEOUT_MS
    );
    if (error && row.duration_seconds && /duration_seconds/i.test(String(error.message || ""))) {
      _progressHasDuration = false; // old database: save without the length
      delete row.duration_seconds;
      ({ error } = await withTimeout(
        sb.from("group_course_progress").upsert(row, { onConflict: "group_id,video_id" }),
        SUPABASE_TIMEOUT_MS
      ));
    }
    if (error) throw error;
    clearPendingProgress(videoId);
    // the service answers: also send anything else still waiting on this device
    if (Object.keys(readPendingProgress()).length) flushPendingProgress();
  } catch (e) {
    console.error("Couldn't save shared progress (kept on this device for now):", e);
    const pending = readPendingProgress();
    pending[videoId] = { fraction: clamped, at };
    if (duration) pending[videoId].duration = duration;
    writePendingProgress(pending);
  }
}

// --- chat, shared per episode inside your group ---

async function fetchChatHistory(videoId, limit) {
  const sb = initSupabase();
  try {
    const { data, error } = await withTimeout(
      sb
        .from("chat_messages")
        .select("sender_id, name, body, created_at")
        .eq("group_id", getMyGroupId())
        .eq("video_id", videoId)
        .order("created_at", { ascending: true })
        .limit(limit || 50),
      SUPABASE_TIMEOUT_MS
    );
    if (error) throw error;
    return data || [];
  } catch (e) {
    console.error("Couldn't load chat history:", e);
    return [];
  }
}

// Bookmarks are chat messages whose body starts with "[mark]" (no extra table needed).
// They are loaded separately so old ones show up even when they are far back in the chat.
async function fetchBookmarks(videoId) {
  const sb = initSupabase();
  try {
    const { data, error } = await withTimeout(
      sb
        .from("chat_messages")
        .select("sender_id, name, body, created_at")
        .eq("group_id", getMyGroupId())
        .eq("video_id", videoId)
        .like("body", "[mark]%")
        .order("created_at", { ascending: true })
        .limit(200),
      SUPABASE_TIMEOUT_MS
    );
    if (error) throw error;
    return data || [];
  } catch (e) {
    console.error("Couldn't load bookmarks:", e);
    return [];
  }
}

async function sendChatMessage(videoId, senderId, name, body, createdAt) {
  const sb = initSupabase();
  try {
    // the database fills in the name from the sender's profile, and only accepts
    // messages sent as yourself into your own group
    const row = {
      group_id: getMyGroupId(),
      video_id: videoId,
      sender_id: senderId,
      body: body
    };
    // the sender's own timestamp is kept so edits, deletes and reactions can point at this exact message
    if (createdAt) row.created_at = createdAt;
    const { error } = await sb.from("chat_messages").insert(row);
    if (error) throw error;
  } catch (e) {
    console.error("Couldn't send chat message:", e);
  }
}

// --- who is online: you and your friend (any page) share one private "lobby" channel ---
// Nothing is stored in the database; it only exists while people have the site open.
// videoId = the episode you are watching, or null when you are just browsing.
// onChange(others) is called with the other people there: [{ id, name, videoId }].
// Returns null when the Supabase library isn't available (then nothing is shown).
function joinLobby(videoId, onChange) {
  const sb = initSupabase();
  const gid = getMyGroupId();
  if (!sb || !gid) return null;
  const myId = getMyClientId();
  let channel;
  let subscribed = false;
  try {
    channel = sb.channel("g:" + gid + ":lobby", { config: { private: true, presence: { key: myId } } });
    if (onChange) {
      channel.on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        const others = Object.keys(state)
          .filter((id) => id !== myId && state[id].length > 0)
          .map((id) => {
            const meta = state[id][state[id].length - 1];
            return { id: id, name: meta.name || "", videoId: meta.videoId || null };
          })
          .filter((p) => p.name);
        onChange(others);
      });
    }
    realtimeAuthReady(sb).then(() => {
      channel.subscribe((status) => {
        if (status === "SUBSCRIBED") {
          subscribed = true;
          announce();
        }
      });
    });
  } catch (e) {
    console.error("Couldn't join the lobby:", e);
    return null;
  }

  // tell the others who you are (needs a name; call again after the name changes)
  function announce() {
    const name = getMyName();
    if (!subscribed || !name) return;
    Promise.resolve(channel.track({ name: name, videoId: videoId || null })).catch(() => {});
  }
  return { announce: announce };
}

// Makes the site installable and lets it open when the network is slow or gone (see sw.js).
// The version in the URL gives every release its own cache. Never blocks the page.
function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const secure = location.protocol === "https:" || location.hostname === "localhost";
  if (!secure) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js?v=" + APP_VERSION).catch((e) => {
      console.warn("Service worker not registered:", e);
    });
  });
}

function applyVersionBadge() {
  const el = document.getElementById("versionBadge");
  if (el) el.textContent = "v" + APP_VERSION;
}

registerServiceWorker();
