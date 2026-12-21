// Four watch pages sharing one mocked Realtime channel (jsdom; videos are faked).
// Run like frontend-smoke.test.js. It cannot check the real Realtime server or real video.
const { JSDOM, ResourceLoader, VirtualConsole } = require("jsdom");
const BASE = "http://localhost:8099/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + name); };
class Loader extends ResourceLoader {
  fetch(url, o) { return /jsdelivr|googleapis|gstatic/.test(url) ? Promise.resolve(Buffer.from("")) : super.fetch(url, o); }
}
const topics = {};
const later = (fn) => setTimeout(fn, 15);
function presence(topic) {
  const state = {};
  topics[topic].forEach((c) => { if (c.meta) state[c.key] = [c.meta]; });
  topics[topic].forEach((c) => c.on_.presence && later(() => c.on_.presence(state)));
}
function client() {
  const mine = [];
  const q = new Proxy({}, { get: (t, k) => (k === "then" ? (r) => r({ data: [], error: null }) : () => q) });
  return {
    mine, from: () => q, rpc: async () => ({ data: null, error: null }), removeChannel() {},
    realtime: { setAuth: async () => {} },
    auth: { getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    channel(topic, opts) {
      const c = { topic, key: opts.config.presence.key, meta: null, on_: {},
        on(type, f, cb) { c.on_[type === "presence" ? "presence" : f.event] = cb; return c; },
        subscribe(cb) { (topics[topic] = topics[topic] || []).push(c); later(() => cb("SUBSCRIBED")); return c; },
        track(meta) { c.meta = meta; presence(topic); return Promise.resolve(); },
        send(m) { const msg = JSON.parse(JSON.stringify(m)); (topics[topic] || []).forEach((o) => o !== c && o.on_[m.event] && later(() => o.on_[m.event](msg))); },
        presenceState() { const s = {}; topics[topic].forEach((o) => { if (o.meta) s[o.key] = [o.meta]; }); return s; },
        leave() { topics[topic] = topics[topic].filter((o) => o !== c); presence(topic); } };
      mine.push(c);
      return c;
    }
  };
}
async function open(name, video, group) {
  const sb = client();
  const vc = new VirtualConsole(); const errors = [];
  vc.on("jsdomError", (e) => { if (!/Not implemented|Could not load/.test(e.message)) errors.push(e.message); });
  const dom = await JSDOM.fromURL(BASE + "room.html?video=" + video, {
    runScripts: "dangerously", resources: new Loader(), pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.localStorage.setItem("watchtogether_account", JSON.stringify({ userId: "u-" + name, username: name, groupId: group }));
      w.supabase = { createClient: () => sb };
      w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
      w.Element.prototype.scrollIntoView = () => {};
      const P = w.HTMLMediaElement.prototype;
      const emit = (el, ev) => later(() => el.dispatchEvent(new w.Event(ev)));
      Object.defineProperties(P, {
        paused: { get() { return this._paused !== false; } },
        currentTime: { get() { return this._t || 0; }, set(v) { this._t = v; emit(this, "seeked"); } },
        duration: { get: () => 600 }, readyState: { get: () => 4 }
      });
      P.play = function () { if (w.blockPlay) return Promise.reject(new Error("blocked")); if (this.paused) { this._paused = false; emit(this, "play"); emit(this, "playing"); } return Promise.resolve(); };
      P.pause = function () { if (!this.paused) { this._paused = true; emit(this, "pause"); } };
      P.load = () => {};
    }
  });
  await sleep(500);
  const p = dom.window.document.getElementById("player");
  return { dom, p, errors, w: dom.window,
    close() { sb.mine.forEach((c) => c.leave()); dom.window.close(); },
    fire(ev) { p.dispatchEvent(new dom.window.Event(ev)); },
    people: () => dom.window.document.querySelectorAll("#peopleList .chip").length };
}
(async () => {
  const vm = require("vm"), ctx = vm.createContext({});
  vm.runInContext(require("fs").readFileSync(__dirname + "/../videos.js", "utf8") + ";this.L=VIDEO_LIST", ctx);
  const [e1, e2] = ctx.L.map((v) => v.id);
  const a = await open("Ann", e1, "g1"); await sleep(2600);
  const all = [a];
  for (const n of ["Bob", "Cat", "Dan"]) all.push(await open(n, e1, "g1"));
  const [, b, c, d] = all;
  const same = (list, paused, t) => list.every((x) => x.p.paused === paused && Math.abs(x.p.currentTime - t) < 3);
  await sleep(2600);
  check("4 participants listed on every page", all.every((x) => x.people() === 4));
  check("count shows 4/4", a.w.document.getElementById("liveIndicator").textContent.includes("4/4"));
  const other = await open("Zed", e2, "g2"); await sleep(2600);
  for (const x of all) {
    x.p.currentTime = 0; await sleep(600);
    x.p.play(); await sleep(600); check("play reaches everyone", same(all, false, 0));
    x.p.currentTime = 200; await sleep(600); check("seek forward reaches everyone", same(all, false, 200));
    x.p.currentTime = 50; await sleep(600); check("seek back reaches everyone", same(all, false, 50));
    x.p.pause(); await sleep(600); check("pause reaches everyone", same(all, true, 50));
  }
  check("another group is untouched", other.p.paused && other.p.currentTime === 0 && other.people() === 1);
  a.p.currentTime = 120; a.p.play(); await sleep(600);
  b.fire("waiting"); c.fire("waiting"); await sleep(600);
  check("buffering pauses the others", a.p.paused && d.p.paused);
  b.fire("canplay"); await sleep(600);
  check("still waiting while one person buffers", a.p.paused && d.p.paused);
  c.fire("canplay"); await sleep(600);
  check("everyone resumes once all are ready", !a.p.paused && !d.p.paused);
  d.close(); await sleep(300);
  check("leaving updates the count", a.people() === 3);
  const d2 = await open("Dan", e1, "g1"); await sleep(600);
  check("rejoining/refresh syncs to the running video", !d2.p.paused && Math.abs(d2.p.currentTime - 120) < 8);
  check("...without disturbing the others, no duplicates", !a.p.paused && a.people() === 4);
  a.close(); await sleep(300); b.p.pause(); await sleep(600);
  check("creator leaving does not stop the rest", c.p.paused && d2.p.paused && c.people() === 3);
  b.p.play(); await sleep(600); d2.close();
  const e = await open("Eve", e1, "g1"); e.w.blockPlay = true; e.p.pause(); await sleep(600); b.p.currentTime = 300; await sleep(600); b.p.pause(); b.p.play(); await sleep(600);
  check("blocked autoplay keeps the others playing", e.p.paused && !b.p.paused && !c.p.paused);
  e.w.blockPlay = false; e.w.document.getElementById("playPauseBtn").click(); await sleep(600);
  check("pressing play then joins at the right place", !e.p.paused && Math.abs(e.p.currentTime - 300) < 8 && !b.p.paused);
  check("no page errors", [...all, d2, other].every((x) => !x.errors.length));
  console.log(failed ? failed + " failed" : "all passed");
  process.exit(failed ? 1 : 0);
})();
