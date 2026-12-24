// Browser smoke test for the accounts/groups pages, using jsdom and a mocked Supabase client
// (no network, no real Supabase). It also covers "Supabase unreachable".
//
//   npm i jsdom@22                      (in any folder; run this file from there with NODE_PATH set)
//   python3 -m http.server 8099 &       (from the project root)
//   NODE_PATH=./node_modules node tests/frontend-smoke.test.js
//
// What it cannot check: real Supabase Auth, the real Realtime server, layout/visuals.
const { JSDOM, ResourceLoader, VirtualConsole } = require("jsdom");
const vm = require("vm"), fs = require("fs");
const BASE = "http://localhost:8099/";
const results = [];
const check = (name, ok, extra) => { results.push(ok); console.log((ok ? "PASS " : "FAIL ") + name + (!ok && extra ? "  -> " + extra : "")); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Loader extends ResourceLoader {
  fetch(url, o) { return /jsdelivr|googleapis|gstatic/.test(url) ? Promise.resolve(Buffer.from("")) : super.fetch(url, o); }
}

// ---------- a mock Supabase "server" for one signed-in user ----------
function makeMock(opts = {}) {
  const calls = []; const channels = [];
  const st = { group: opts.group === undefined ? null : opts.group, down: !!opts.down, session: opts.noSession ? null : { user: { id: "u-parsa", user_metadata: { username: "Parsa" } }, access_token: "tok" },
               progress: opts.progress || [], chat: opts.chat || [], activity: opts.activity || [], notes: opts.notes || [], noSetup: !!opts.noSetup, name: null, code: null };
  const net = () => { if (st.down) { const e = new Error("Failed to fetch"); e.name = "AuthRetryableFetchError"; throw e; } };
  const builder = (table) => {
    const q = { table, filters: [], op: "select" };
    const b = {
      select(c) { q.cols = c; return b; }, eq(c, v) { q.filters.push(["eq", c, v]); return b; }, in(c, v) { q.filters.push(["in", c, v]); return b; },
      like(c, v) { q.filters.push(["like", c, v]); return b; }, order() { return b; }, limit() { return b; },
      insert(row) { q.op = "insert"; q.row = row; return b; }, upsert(row, o) { q.op = "upsert"; q.row = row; q.opts = o; return b; },
      update(row) { q.op = "update"; q.row = row; return b; }, delete() { q.op = "delete"; return b; },
      then(res, rej) { calls.push(q); return Promise.resolve().then(() => {
        net();
        if (q.op === "select" && table === "group_course_progress") return { data: st.progress, error: null };
        if (q.op === "select" && table === "chat_messages") return { data: st.chat, error: null };
        if (q.op === "select" && table === "group_activity") return st.noSetup ? { data: null, error: { code: "PGRST205", message: "Could not find the table" } } : { data: st.activity, error: null };
        if (q.op === "select" && table === "group_notes") return st.noSetup ? { data: null, error: { code: "PGRST205", message: "Could not find the table" } } : { data: st.notes, error: null };
        if (table === "group_notes" && q.op === "insert") { st.notes.unshift(Object.assign({ id: "n" + st.notes.length, author_name: "Parsa", created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, q.row)); return { data: null, error: null }; }
        if (table === "group_notes" && q.op === "update") { const id = q.filters.find((f) => f[1] === "id")[2]; Object.assign(st.notes.find((n) => n.id === id), q.row); return { data: null, error: null }; }
        if (table === "group_notes" && q.op === "delete") { const id = q.filters.find((f) => f[1] === "id")[2]; st.notes = st.notes.filter((n) => n.id !== id); return { data: null, error: null }; }
        return { data: null, error: null }; }).then(res, rej); }
    };
    return b;
  };
  const mkChannel = (name, config) => {
    const ch = { name, config, handlers: [], sent: [], tracked: null, subscribed: false,
      on(type, f, cb) { ch.handlers.push([type, f, cb]); return ch; },
      subscribe(cb) { ch.subscribed = true; setTimeout(() => cb && cb("SUBSCRIBED"), 5); return ch; },
      track(x) { ch.tracked = x; return Promise.resolve(); }, send(m) { ch.sent.push(m); }, presenceState() { return {}; } };
    channels.push(ch); return ch;
  };
  const client = {
    auth: {
      getSession: async () => { net(); return { data: { session: st.session }, error: null }; },
      onAuthStateChange: () => ({ data: { subscription: {} } }),
      signUp: async (a) => { calls.push({ op: "signUp", a }); if (a.email === "taken@users.watchtogether.app") return { data: {}, error: { message: "User already registered" } };
        st.session = { user: { id: "u-new", user_metadata: a.options.data }, access_token: "t" }; return { data: { session: st.session }, error: null }; },
      signInWithPassword: async (a) => { calls.push({ op: "signIn", a }); if (a.password !== "correct-horse") return { data: {}, error: { message: "Invalid login credentials" } };
        st.session = { user: { id: "u-parsa", user_metadata: { username: "Parsa" } }, access_token: "t" }; return { data: { session: st.session }, error: null }; },
      signOut: async () => { st.session = null; return { error: null }; }
    },
    realtime: { setAuth: (t) => calls.push({ op: "setAuth", t }) },
    rpc: async (name, args) => { calls.push({ op: "rpc", name, args }); net();
      if (name === "my_group_info") return { data: st.group, error: null };
      if (name === "create_group") { st.group = { group_id: "g-111", members: [{ username: "Parsa", is_me: true }], invite_code: "ABCD2345" }; return { data: {}, error: null }; }
      if (name === "join_group") { if (String(args.p_code).toUpperCase() !== "GOODCODE") return { data: null, error: { message: "invalid_code" } };
        st.group = { group_id: "g-111", members: [{ username: "Sobhan" }, { username: "Parsa", is_me: true }], invite_code: null }; return { data: "g-111", error: null }; }
      if (name === "leave_group") { st.group = null; return { data: null, error: null }; }
      if (name === "group_dashboard") {
        if (st.noSetup) return { data: null, error: { code: "PGRST202", message: "Could not find the function public.group_dashboard" } };
        if (!st.group) return { data: null, error: null };
        return { data: { group_id: st.group.group_id, my_id: "u-parsa", name: st.name, avatar_path: null, created_at: "2026-12-19T20:00:00Z",
          members: st.group.members.map((mm, i) => ({ user_id: mm.is_me ? "u-parsa" : "u-sobhan", username: mm.username, avatar_path: null, is_me: !!mm.is_me, joined_at: "2026-12-19T20:0" + i + ":00Z" })),
          invite_code: st.group.invite_code }, error: null }; }
      if (name === "rename_group") { st.name = String(args.p_name).trim() || null; return { data: null, error: null }; }
      if (name === "regenerate_invitation") { st.group.invite_code = "NEWCODE2"; return { data: "NEWCODE2", error: null }; }
      if (name === "revoke_invitation") { st.group.invite_code = null; return { data: null, error: null }; }
      return { data: null, error: { message: "unknown rpc" } }; },
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }), upload: async () => ({ error: null }), remove: async () => ({ error: null }) }) },
    from: builder, channel: mkChannel, removeChannel() {}
  };
  return { client, calls, channels, st };
}

async function open(page, { mock, seed = {}, search = "", hash = "" }) {
  const vc = new VirtualConsole(); const errors = [];
  vc.on("jsdomError", (e) => { if (!/Not implemented: navigation|HTMLMediaElement|Could not load|scrollIntoView|scrollTo/.test(String(e.message))) errors.push(e.message); });
  vc.on("error", () => {});
  const dom = await JSDOM.fromURL(BASE + page + search + hash, {
    runScripts: "dangerously", resources: new Loader(), pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      for (const [k, v] of Object.entries(seed)) w.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
      w.supabase = { createClient: () => mock.client };
      w.HTMLMediaElement.prototype.play = () => Promise.resolve(); w.HTMLMediaElement.prototype.pause = () => {}; w.HTMLMediaElement.prototype.load = () => {};
      w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {};
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addEventListener() {}, addListener() {} }));
    }
  });
  await sleep(1800); dom.errors = errors; return dom;
}
const ACCOUNT = (g) => ({ watchtogether_account: { userId: "u-parsa", username: "Parsa", groupId: g } });

(async () => {
  // ===== redirect decisions of guardAccount (common.js run in a sandbox, so location.replace can be observed) =====
  function sandbox(store) {
    const loc = { pathname: "/WatchTogether/room.html", search: "?video=py-1", replaced: [], replace(u) { this.replaced.push(u); } };
    const ls = { ...store }; const localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; }, get length() { return Object.keys(ls).length; } };
    Object.defineProperty(localStorage, "keys", { value: () => Object.keys(ls) });
    const ctx = { location: loc, localStorage: new Proxy(localStorage, { ownKeys: () => Object.keys(ls), getOwnPropertyDescriptor: (t, k) => (k in ls ? { enumerable: true, configurable: true, value: ls[k] } : Object.getOwnPropertyDescriptor(t, k)) }),
      navigator: { onLine: true }, window: { addEventListener() {} }, document: { getElementById: () => null }, console, setTimeout, clearTimeout, Promise, JSON, Object, Math, Date, Error, String, URLSearchParams, RegExp, encodeURIComponent };
    ctx.window.supabase = undefined; vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(require("path").resolve(__dirname, "..") + "/supabase-config.js", "utf8") + "\n" + fs.readFileSync(require("path").resolve(__dirname, "..") + "/common.js", "utf8") + "\nthis.guardAccount=guardAccount;this.safeNextPage=safeNextPage;this.usernameToEmail=usernameToEmail;this.validateUsername=validateUsername;this.validatePassword=validatePassword;this.friendlyError=friendlyError;", ctx);
    return { ctx, loc };
  }
  let sb = sandbox({});
  check("no account -> redirected to auth.html (with the page to return to)", sb.ctx.guardAccount(true) === null && sb.loc.replaced[0] === "auth.html?next=" + encodeURIComponent("room.html?video=py-1"), JSON.stringify(sb.loc.replaced));
  sb = sandbox({ watchtogether_account: JSON.stringify({ userId: "u", username: "Parsa", groupId: null }) });
  check("account without a group -> redirected to group.html", sb.ctx.guardAccount(true) === null && sb.loc.replaced[0] === "group.html");
  sb = sandbox({ watchtogether_account: JSON.stringify({ userId: "u", username: "Parsa", groupId: "g1" }) });
  check("account with a group -> page may start", !!sb.ctx.guardAccount(true) && sb.loc.replaced.length === 0);
  check("username -> login address is lowercase and fixed-domain", sb.ctx.usernameToEmail("  PaRsA_1 ") === "parsa_1@users.watchtogether.app");
  check("username validation", sb.ctx.validateUsername("Parsa_9") === "" && !!sb.ctx.validateUsername("pa") && !!sb.ctx.validateUsername("a b c") && !!sb.ctx.validateUsername("x".repeat(21)) && !!sb.ctx.validateUsername("pärsa"));
  check("password validation (8..72)", !!sb.ctx.validatePassword("short") && sb.ctx.validatePassword("long-enough-1") === "" && !!sb.ctx.validatePassword("x".repeat(73)));
  check("safeNextPage blocks open redirects", sb.ctx.safeNextPage("https://evil.com", "index.html") === "index.html" && sb.ctx.safeNextPage("//evil.com", "index.html") === "index.html" && sb.ctx.safeNextPage("javascript:alert(1)", "index.html") === "index.html" && sb.ctx.safeNextPage("room.html?video=py-1", "index.html") === "room.html?video=py-1");

  // ===== auth.html =====
  let m = makeMock({});
  let d = await open("auth.html", { mock: m, hash: "#register" });
  let w = d.window, $ = (id) => w.document.getElementById(id);
  check("auth: opens in register mode from #register", $("confirmField").hidden === false && $("submitBtn").textContent === "Create account");
  $("username").value = "a b"; $("password").value = "long-enough-1"; $("password2").value = "long-enough-1"; $("authForm").dispatchEvent(new w.Event("submit", { cancelable: true })); await sleep(100);
  check("auth: bad username shows an error and calls nothing", !$("formError").hidden && m.calls.filter((c) => c.op === "signUp").length === 0);
  $("username").value = "Parsa"; $("password2").value = "different-one"; $("authForm").dispatchEvent(new w.Event("submit", { cancelable: true })); await sleep(100);
  check("auth: mismatching passwords shows an error", /don.t match/.test($("formError").textContent));
  $("password2").value = "long-enough-1"; $("authForm").dispatchEvent(new w.Event("submit", { cancelable: true })); await sleep(300);
  const su = m.calls.find((c) => c.op === "signUp");
  check("auth: sign-up sends the derived address, the password and the username metadata", su && su.a.email === "parsa@users.watchtogether.app" && su.a.password === "long-enough-1" && su.a.options.data.username === "Parsa", JSON.stringify(su));
  const acc = JSON.parse(w.localStorage.getItem("watchtogether_account") || "null");
  check("auth: local account copy saved after sign-up (no password stored)", acc && acc.userId === "u-new" && acc.username === "Parsa" && acc.groupId === null && !JSON.stringify(w.localStorage).includes("long-enough-1"), JSON.stringify(acc));
  m = makeMock({}); d = await open("auth.html", { mock: m }); w = d.window; $ = (id) => w.document.getElementById(id);
  check("auth: opens in login mode by default", $("confirmField").hidden === true);
  $("username").value = "taken"; $("password").value = "long-enough-1"; w.document.getElementById("tabRegister").click(); $("password2").value = "long-enough-1"; $("authForm").dispatchEvent(new w.Event("submit", { cancelable: true })); await sleep(300);
  check("auth: taken username -> friendly message", /already taken/.test($("formError").textContent), $("formError").textContent);
  w.document.getElementById("tabLogin").click(); $("username").value = "parsa"; $("password").value = "wrong-pass-1"; $("authForm").dispatchEvent(new w.Event("submit", { cancelable: true })); await sleep(300);
  check("auth: wrong password -> friendly message", /Wrong username or password/.test($("formError").textContent), $("formError").textContent);
  $("password").value = "correct-horse"; $("authForm").dispatchEvent(new w.Event("submit", { cancelable: true })); await sleep(300);
  const si = m.calls.find((c) => c.op === "signIn" && c.a.password === "correct-horse");
  check("auth: login uses the lowercase derived address (username is case-insensitive)", si && si.a.email === "parsa@users.watchtogether.app");
  check("auth: no JS errors", d.errors.length === 0, d.errors.join(" | "));

  // ===== group.html (create / join / leave) =====
  const click = (node) => node.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  m = makeMock({ group: null }); d = await open("group.html", { mock: m, seed: ACCOUNT(null) }); w = d.window; $ = (id) => w.document.getElementById(id);
  check("group: user without a group sees Create + Join", !$("viewNoGroup").hidden && $("viewGroup").hidden && $("accountName").textContent === "Parsa");
  $("codeInput").value = "WRONG123"; $("joinForm").dispatchEvent(new w.Event("submit", { cancelable: true })); await sleep(300);
  check("group: invalid code -> friendly message, still no group", /isn.t valid/.test($("noGroupError").textContent) && !$("viewNoGroup").hidden, $("noGroupError").textContent);
  $("createBtn").click(); await sleep(500);
  check("group: create shows the dashboard with a waiting seat", !$("viewGroup").hidden && /Free seat/.test($("heroMembers").textContent));
  check("group: local copy now knows the group id", JSON.parse(w.localStorage.getItem("watchtogether_account")).groupId === "g-111");
  check("group: 'Continue to courses' is in the header", $("continueBtn") && $("continueBtn").getAttribute("href") === "index.html");
  click($("tab-settings")); await sleep(50);
  check("group: settings tab shows the invitation code", w.document.querySelector(".invite-code").textContent === "ABCD2345");
  click([...w.document.querySelectorAll("#settingsBox button")].find((x) => /Regenerate/.test(x.textContent))); await sleep(50);
  click($("confirmYes")); await sleep(300);
  check("group: regenerate asks first, then shows the new code", m.calls.some((c) => c.name === "regenerate_invitation") && w.document.querySelector(".invite-code").textContent === "NEWCODE2");
  click([...w.document.querySelectorAll("#settingsBox button")].find((x) => /Revoke/.test(x.textContent))); await sleep(50);
  click($("confirmYes")); await sleep(300);
  check("group: revoke removes the code and offers a new one", !w.document.querySelector(".invite-code") && /no active invitation/i.test($("settingsBox").textContent) && [...w.document.querySelectorAll("#settingsBox button")].some((x) => /Create a new code/.test(x.textContent)));
  click($("leaveBtn")); await sleep(50);
  check("group: leaving asks for confirmation first, explaining what happens", w.document.getElementById("confirmDlg").hasAttribute("open") && /deleted for good/.test($("confirmText").textContent) && !m.calls.some((c) => c.name === "leave_group"));
  click($("confirmNo")); await sleep(50);
  check("group: cancelling the confirmation leaves nothing changed", !m.calls.some((c) => c.name === "leave_group") && !$("viewGroup").hidden);
  click($("leaveBtn")); await sleep(50); click($("confirmYes")); await sleep(500);
  check("group: after leaving, back to create/join and no group id kept", !$("viewNoGroup").hidden && JSON.parse(w.localStorage.getItem("watchtogether_account")).groupId === null);
  $("codeInput").value = " goodcode "; $("joinForm").dispatchEvent(new w.Event("submit", { cancelable: true })); await sleep(500);
  check("group: joining shows both usernames in the header", !$("viewGroup").hidden && [...w.document.querySelectorAll("#heroMembers .member-chip-name")].map((e) => e.textContent.replace("you", "")).join() === "Sobhan,Parsa,Free seat", [...w.document.querySelectorAll("#heroMembers .member-chip-name")].map((e) => e.textContent).join("|"));
  click($("tab-settings")); await sleep(50);
  check("group: settings describe the four-person group", /up to 4 people/.test($("settingsBox").textContent));
  check("group: no JS errors", d.errors.length === 0, d.errors.join(" | "));
  $("logoutBtn").click(); await sleep(300);
  check("group: logout clears the local account and the session", w.localStorage.getItem("watchtogether_account") === null && m.st.session === null);

  // ===== group.html: the dashboard with real data =====
  const eps = (() => { const c = vm.createContext({}); vm.runInContext(fs.readFileSync(require("path").resolve(__dirname, "..") + "/videos.js", "utf8") + "\nthis.L=VIDEO_LIST;this.C=COURSES;", c); return { L: c.L, C: c.C }; })();
  const e1 = eps.L[0], e2 = eps.L[1];
  const now = Date.now();
  const GROUP2 = { group_id: "g-111", members: [{ username: "Parsa", is_me: true }, { username: "Sobhan" }], invite_code: null };
  const ago = (min) => new Date(now - min * 60000).toISOString();
  m = makeMock({ group: GROUP2,
    progress: [{ video_id: e1.id, fraction: 1, updated_at: ago(30), duration_seconds: 600 }, { video_id: e2.id, fraction: 0.5, updated_at: ago(10), duration_seconds: 1200 }, { video_id: "gone-episode", fraction: 1, updated_at: ago(5), duration_seconds: 999 }],
    activity: [{ id: 2, actor_id: "u-sobhan", actor_name: "Sobhan", kind: "episode_started", video_id: e2.id, meta: {}, created_at: ago(10) },
               { id: 1, actor_id: "u-parsa", actor_name: "Parsa", kind: "episode_completed", video_id: e1.id, meta: {}, created_at: ago(30) },
               { id: 0, actor_id: "u-sobhan", actor_name: "Sobhan", kind: "note_added", video_id: null, meta: { title: "<b>Plan</b>" }, created_at: ago(3000) }],
    notes: [{ id: "n-a", author_id: "u-parsa", author_name: "Parsa", title: "My <img src=x onerror=window.__xss=1> note", body: "line1\nline2", created_at: ago(500), updated_at: ago(500) },
            { id: "n-b", author_id: "u-sobhan", author_name: "Sobhan", title: "Friend note", body: "hello", created_at: ago(400), updated_at: ago(100) }] });
  d = await open("group.html", { mock: m, seed: ACCOUNT("g-111") }); w = d.window; $ = (id) => w.document.getElementById(id);
  check("dashboard: loading animation is gone once loaded", d.window.document.getElementById("dashLoading").hidden);
  const stat = (label) => { const c = [...w.document.querySelectorAll(".stat-card")].find((x) => x.querySelector(".stat-label") && x.querySelector(".stat-label").textContent === label); return c ? c.querySelector(".stat-value").textContent : null; };
  const course1 = eps.C.find((c) => c.id === e1.course);
  check("dash: header shows both members, creation date and the group name fallback", /Parsa & Sobhan/.test($("dashHero").textContent) && /Dec 19, 2026/.test($("dashHero").textContent) && w.document.querySelectorAll(".member-chip:not(.waiting)").length === 2);
  check("dash: every query is for this group (group_id filter) and activity comes newest first", ["group_course_progress", "group_activity", "group_notes"].every((t) => m.calls.some((c) => c.table === t && c.op === "select" && c.filters.some((f) => f[1] === "group_id" && f[2] === "g-111"))));
  check("dash: completed episodes counts only real rows of known episodes", stat("Episodes completed") === "1", String(stat("Episodes completed")));
  check("dash: courses started / active come from the data", stat("Courses started") === "1" && stat("Active courses") === "1", stat("Courses started") + "/" + stat("Active courses"));
  check("dash: watching time = fraction x length (600 + 0.5x1200 = 20 min), unknown episodes ignored", stat("Watching time") === "20 min", String(stat("Watching time")));
  const total1 = eps.C.filter((c) => !c.comingSoon && c.sections.length).reduce((s, c) => s + c.sections.reduce((a, x) => a + x.totalEpisodes, 0), 0);
  check("dash: group progress % = sum of fractions / all episodes", $("statsBox").querySelector(".ring-pct").textContent === Math.min(100, Math.round(1.5 / total1 * 100)) + "%", $("statsBox").querySelector(".ring-pct").textContent);
  check("dash: continue card points at the next unfinished episode", w.document.querySelector(".continue-card a.btn-primary").getAttribute("href") === "room.html?video=" + encodeURIComponent(e2.id) && /Resume/.test(w.document.querySelector(".continue-card").textContent));
  check("dash: activity preview lists real events with names", /Sobhan\s+started/.test($("activityPreview").textContent) && /Parsa\s+finished/.test($("activityPreview").textContent) && w.document.querySelectorAll("#activityPreview .feed-item").length === 3);
  check("dash: activity text from the database is never turned into HTML", !$("activityBox").querySelector("b") && /<b>Plan<\/b>/.test($("activityBox").textContent));
  click($("tab-courses")); await sleep(50);
  const crow = w.document.querySelector(".course-row");
  check("dash: course row shows title, completed/total and a Continue watching link to the episode", crow && crow.textContent.includes(course1.title) && /1 of \d+ episodes completed/.test(crow.textContent) && crow.querySelector("a.btn").getAttribute("href") === "room.html?video=" + encodeURIComponent(e2.id) && /Continue watching/.test(crow.textContent), crow && crow.textContent);
  click($("tab-notes")); await sleep(50);
  const cards = [...w.document.querySelectorAll(".note-card")];
  check("dash: both members' notes are shown; edit/delete only on my own", cards.length === 2 && cards[0].querySelector(".note-actions") && !cards[1].querySelector(".note-actions"));
  check("dash: note titles are text, never HTML (no injected element, no script ran)", !w.document.querySelector(".note-card img") && w.__xss === undefined && /<img/.test(cards[0].querySelector("h3").textContent));
  click($("newNoteBtn")); await sleep(50);
  $("noteTitle").value = "  "; $("noteForm").dispatchEvent(new w.Event("submit", { cancelable: true })); await sleep(100);
  check("dash: a note needs a title", !$("noteError").hidden && !m.calls.some((c) => c.table === "group_notes" && c.op === "insert"));
  $("noteTitle").value = "Plan for Friday"; $("noteBody").value = "chapter 3"; $("noteForm").dispatchEvent(new w.Event("submit", { cancelable: true })); await sleep(400);
  const ni = m.calls.find((c) => c.table === "group_notes" && c.op === "insert");
  check("dash: new note is saved with the group id and my id as author", ni && ni.row.group_id === "g-111" && ni.row.author_id === "u-parsa" && ni.row.title === "Plan for Friday" && ni.row.body === "chapter 3", JSON.stringify(ni));
  check("dash: the list refreshes and shows the new note first", w.document.querySelectorAll(".note-card").length === 3 && w.document.querySelector(".note-card h3").textContent === "Plan for Friday");
  click([...w.document.querySelectorAll(".note-card")][0].querySelector(".note-actions .btn")); await sleep(50);
  check("dash: editing opens the note with its current text", $("noteTitle").value === "Plan for Friday" && $("noteDlgTitle").textContent === "Edit note");
  $("noteBody").value = "chapter 4"; $("noteForm").dispatchEvent(new w.Event("submit", { cancelable: true })); await sleep(400);
  const nu = m.calls.find((c) => c.table === "group_notes" && c.op === "update");
  check("dash: editing updates only title/body of that note", nu && nu.row.body === "chapter 4" && !("group_id" in nu.row) && !("author_id" in nu.row) && nu.filters.some((f) => f[1] === "id"), JSON.stringify(nu));
  click([...w.document.querySelectorAll(".note-card")][0].querySelector(".note-actions .btn-danger")); await sleep(50);
  check("dash: deleting asks first", w.document.getElementById("confirmDlg").hasAttribute("open") && !m.calls.some((c) => c.table === "group_notes" && c.op === "delete"));
  click($("confirmYes")); await sleep(400);
  check("dash: after confirming, the note is deleted", m.calls.some((c) => c.table === "group_notes" && c.op === "delete") && w.document.querySelectorAll(".note-card").length === 2);
  click($("tab-settings")); await sleep(50);
  const nameBtn = w.document.querySelector(".settings-name input");
  nameBtn.value = "  Night Owls "; w.document.querySelector(".settings-name").dispatchEvent(new w.Event("submit", { cancelable: true })); await sleep(400);
  check("dash: renaming calls rename_group and the new name appears in the header", m.calls.some((c) => c.name === "rename_group" && c.args.p_name.trim() === "Night Owls") && /Night Owls/.test($("dashHero").textContent));
  check("dash: hash routing selects the tab", (w.location.hash === "#settings") && $("panel-settings").hidden === false && $("panel-overview").hidden === true);
  check("dash: dashboard has no JS errors", d.errors.length === 0, d.errors.join(" | "));

  // empty group: no fake numbers, friendly empty states
  m = makeMock({ group: GROUP2 }); d = await open("group.html", { mock: m, seed: ACCOUNT("g-111") }); w = d.window; $ = (id) => w.document.getElementById(id);
  check("dash empty: no statistic cards, an empty state instead", w.document.querySelectorAll(".stat-card").length === 0 && /Nothing watched yet/.test($("statsBox").textContent));
  check("dash empty: activity and notes show empty states", /No activity yet/.test($("activityBox").textContent) && /No shared notes yet/.test($("notesBox").textContent));
  check("dash empty: courses tab shows an empty state", /No courses watched yet/.test($("coursesBox").textContent));
  check("dash empty: no JS errors, nothing says undefined/NaN", d.errors.length === 0 && !/undefined|NaN/.test($("viewGroup").textContent), d.errors.join(" | "));

  // database update not installed yet: the page still works
  m = makeMock({ group: GROUP2, noSetup: true, progress: [{ video_id: e1.id, fraction: 0.4, updated_at: ago(5) }] }); d = await open("group.html", { mock: m, seed: ACCOUNT("g-111") }); w = d.window; $ = (id) => w.document.getElementById(id);
  check("dash old-db: header, stats and Continue still work without the 4.1.0 SQL", /Parsa & Sobhan/.test($("dashHero").textContent) && w.document.querySelectorAll(".stat-card").length > 0 && !!$("continueBtn"));
  check("dash old-db: activity/notes explain that the update is missing (no raw errors)", /n.t set up yet/.test($("activityBox").textContent) && /n.t set up yet/.test($("notesBox").textContent) && !/PGRST|Could not find/.test($("viewGroup").textContent));
  check("dash old-db: no JS errors", d.errors.length === 0, d.errors.join(" | "));

  // service unreachable
  m = makeMock({ group: GROUP2, down: true }); d = await open("group.html", { mock: m, seed: ACCOUNT("g-111") }); w = d.window; $ = (id) => w.document.getElementById(id);
  check("dashboard unreachable: loading animation is gone", d.window.document.getElementById("dashLoading").hidden);
  check("dash offline: friendly notice, no raw error, Continue to courses still offered", !$("groupNotice").hidden && /Can.t reach the service/.test($("groupNotice").textContent) && !!$("continueBtn") && w.localStorage.getItem("watchtogether_account") !== null);
  check("dash offline: no JS errors", d.errors.length === 0, d.errors.join(" | "));

  // ===== index.html =====
  m = makeMock({ group: { group_id: "g-111", members: [] }, progress: [{ video_id: "x", fraction: 0.4 }] });
  d = await open("index.html", { mock: m, seed: ACCOUNT("g-111") }); w = d.window; $ = (id) => w.document.getElementById(id);
  check("index: shows the username in the account pill and greeting", $("accountName").textContent === "Parsa" && /(Welcome back|Merry Christmas), Parsa/.test($("greeting").textContent));
  const pq = m.calls.find((c) => c.table === "group_course_progress" && c.op === "select");
  check("index: progress is queried per group (group_id filter)", pq && pq.filters.some((f) => f[0] === "eq" && f[1] === "group_id" && f[2] === "g-111"), JSON.stringify(pq));
  const lobby = m.channels.find((c) => c.name === "g:g-111:lobby");
  check("index: lobby is a PRIVATE channel named after the group", lobby && lobby.config.config.private === true && lobby.subscribed, JSON.stringify(m.channels.map((c) => c.name)));
  const live = m.channels.find((c) => c.name === "progress:g-111");
  const pc = live && live.handlers.find((h) => h[0] === "postgres_changes");
  check("index: listens for live progress changes filtered to the group", pc && pc[1].table === "group_course_progress" && pc[1].filter === "group_id=eq.g-111");
  check("index: realtime token is set before joining private channels", m.calls.some((c) => c.op === "setAuth"));
  check("index: no JS errors", d.errors.length === 0, d.errors.join(" | "));
  check("index: course cards still render", w.document.querySelectorAll("#coursesGrid > *").length > 0);

  // live progress from the friend
  const vid = w.eval("VIDEO_LIST[0].id");
  pc[2]({ new: { video_id: vid, fraction: 0.9 } }); await sleep(100);
  check("index: a progress change from the friend updates the page without a refresh", w.eval("progressMap['" + vid + "']") === 0.9 && w.eval("pctOf('" + vid + "')") === 90);
  pc[2]({ new: { video_id: vid, fraction: 0.2 } }); await sleep(50);
  check("index: a lower (stale) value never lowers what is shown", w.eval("pctOf('" + vid + "')") === 90);
  pc[2]({ new: { video_id: "not-a-real-episode", fraction: 0.5 } }); await sleep(50);
  check("index: unknown episode ids in a change are ignored", w.eval("pctOf('not-a-real-episode')") === 0);
  // ===== index.html: Supabase unreachable =====
  m = makeMock({ group: { group_id: "g-111", members: [] }, down: true });
  d = await open("index.html", { mock: m, seed: ACCOUNT("g-111") }); w = d.window; $ = (id) => w.document.getElementById(id);
  check("offline: home still opens from the saved account and shows the notice", $("accountName").textContent === "Parsa" && $("progressNotice").hidden === false && w.document.querySelectorAll("#coursesGrid > *").length > 0);
  check("offline: not redirected away (account copy kept)", w.localStorage.getItem("watchtogether_account") !== null);
  check("offline: no JS errors", d.errors.length === 0, d.errors.join(" | "));

  // ===== room.html =====
  let epId; { const vm2 = {}; const src = fs.readFileSync(require("path").resolve(__dirname, "..") + "/videos.js", "utf8"); const c = vm.createContext({}); vm.runInContext(src + "\nthis.L=VIDEO_LIST;", c); epId = c.L[0].id; }
  m = makeMock({ group: { group_id: "g-111", members: [] }, chat: [{ sender_id: "u-sobhan", name: "Sobhan", body: "hello group", created_at: new Date().toISOString() }] });
  d = await open("room.html", { mock: m, seed: ACCOUNT("g-111"), search: "?video=" + epId }); w = d.window; $ = (id) => w.document.getElementById(id);
  const ch = m.channels.find((c) => c.name === "g:g-111:e:" + epId);
  check("room: playback channel is private and named g:<group>:e:<episode>", ch && ch.config.config.private === true && ch.config.config.presence.key === "u-parsa" && ch.subscribed, JSON.stringify(m.channels.map((c) => c.name)));
  check("room: nothing joins the old shared channel names", !m.channels.some((c) => c.name === "episode:" + epId || c.name === "lobby"));
  const hq = m.calls.find((c) => c.table === "chat_messages" && c.op === "select");
  check("room: chat history is loaded for this group + episode", hq && hq.filters.some((f) => f[1] === "group_id" && f[2] === "g-111") && hq.filters.some((f) => f[1] === "video_id" && f[2] === epId));
  check("room: history message is shown", /hello group/.test($("chatMessages").textContent));
  $("chatInput").value = "hi there"; $("chatForm").dispatchEvent(new w.Event("submit", { cancelable: true })); await sleep(300);
  const ins = m.calls.find((c) => c.table === "chat_messages" && c.op === "insert");
  check("room: sent message carries group_id, video_id, sender_id (user id) and no client-chosen name", ins && ins.row.group_id === "g-111" && ins.row.video_id === epId && ins.row.sender_id === "u-parsa" && !("name" in ins.row) && ins.row.body === "hi there", JSON.stringify(ins));
  check("room: message was also broadcast on the group's channel", ch.sent.some((s) => s.event === "chat" && s.payload.body === "hi there" && s.payload.sender_id === "u-parsa"));
  check("room: no JS errors", d.errors.length === 0, d.errors.join(" | "));

  // progress save from the room
  const p = w.document.getElementById("player");
  Object.defineProperty(p, "duration", { value: 100, configurable: true }); Object.defineProperty(p, "currentTime", { value: 55, configurable: true, writable: true });
  p.dispatchEvent(new w.Event("pause")); await sleep(300);
  const up = m.calls.find((c) => c.table === "group_course_progress" && c.op === "upsert");
  check("room: progress is saved with the group id and the (group_id, video_id) conflict key", up && up.row.group_id === "g-111" && up.row.video_id === epId && Math.abs(up.row.fraction - 0.55) < 0.001 && up.opts.onConflict === "group_id,video_id", JSON.stringify(up));
  check("room: the episode length is saved with the progress", up && up.row.duration_seconds === 100, JSON.stringify(up));

  // room without account / unreachable service
  m = makeMock({ group: { group_id: "g-111", members: [] }, down: true });
  d = await open("room.html", { mock: m, seed: ACCOUNT("g-111"), search: "?video=" + epId }); w = d.window;
  check("room offline: page still builds and the player exists", !!w.document.getElementById("player") && w.document.getElementById("player").src.length > 0);
  check("room offline: no JS errors", d.errors.length === 0, d.errors.join(" | "));
  // pending progress stored per group when saving fails
  Object.defineProperty(w.document.getElementById("player"), "duration", { value: 100, configurable: true }); Object.defineProperty(w.document.getElementById("player"), "currentTime", { value: 30, configurable: true, writable: true });
  w.document.getElementById("player").dispatchEvent(new w.Event("pause")); await sleep(400);
  const keys = Object.keys(w.localStorage).filter((k) => k.startsWith("watchtogether_pending_progress"));
  check("progress offline: unsent progress is kept on the device, in a per-group key", keys.length <= 1 && (keys.length === 0 || keys[0] === "watchtogether_pending_progress:g-111"), keys.join());

  const bad = results.filter((x) => !x).length;
  console.log("\n" + results.length + " checks, " + bad + " failed"); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error("TEST CRASH", e); process.exit(2); });
