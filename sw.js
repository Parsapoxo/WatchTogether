// Service worker for Course Together.
// Goal: the site still opens when the network is slow or gone. The files are kept in a cache
// and are used when the network doesn't answer in time. Online, you always get the newest files.
// The version comes from the URL (sw.js?v=<APP_VERSION>), so every release gets a fresh cache
// and the old one is deleted.
//
// Not cached on purpose: videos (they come from other sites) and Supabase (chat, sync, progress).

const VERSION = new URL(self.location.href).searchParams.get("v") || "dev";
const CACHE = "together-" + VERSION;
const NETWORK_TIMEOUT_MS = 3000;

const PRECACHE = [
  "./",
  "index.html",
  "room.html",
  "auth.html",
  "group.html",
  "group.js",
  "group.css",
  "image-editor.js",
  "image-editor.css",
  "achievements.js",
  "achievements.css",
  "style.css",
  "common.js",
  "videos.js",
  "releases.js",
  "whatsnew.js",
  "timespent.js",
  "supabase-config.js",
  "manifest.webmanifest",
  "assets/favicon.svg",
  "assets/favicon.ico",
  "assets/apple-touch-icon.png",
  "assets/icon-192.png",
  "assets/icon-512.png",
  "assets/icon-maskable-512.png",
  "assets/chatgpt.svg",
  "assets/css.svg",
  "assets/html.svg",
  "assets/git.png",
  "assets/python.webp",
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"
];

// Cloudflare Pages redirects page.html to /page, and the browser refuses a redirected response
// for a page load, so the redirect mark is removed before a response goes into the cache.
function unredirected(res) {
  return res.redirected ? new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers }) : res;
}

function precache(cache, url) {
  return fetch(new Request(url, { cache: "reload" })).then((res) => {
    if (!res.ok && res.type !== "opaque") throw new Error("Could not cache " + url);
    return cache.put(url, unredirected(res));
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      // one by one, so a single missing file can't make the whole install fail
      Promise.all(PRECACHE.map((url) => precache(cache, new URL(url, self.location.href).href).catch(() => {})))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("together-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isOurs(url) {
  return url.origin === self.location.origin ||
    (url.origin === "https://cdn.jsdelivr.net" && url.pathname.startsWith("/npm/@supabase/"));
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);
  if (!isOurs(url)) return; // videos, Supabase, everything else: untouched

  if (url.origin === self.location.origin && url.pathname.includes("/assets/") && req.mode !== "navigate") {
    event.respondWith(staleWhileRevalidate(event, req));
  } else {
    event.respondWith(networkFirst(event, req));
  }
});

function lookup(req) {
  // a page like room.html?video=abc should find the cached room.html when offline
  // (and /room, the address Cloudflare Pages uses, is the same page)
  const navigate = req.mode === "navigate";
  return caches.match(req, { ignoreSearch: navigate }).then((cached) => {
    const url = new URL(req.url);
    if (cached || !navigate || !/\/[^/.]+$/.test(url.pathname)) return cached;
    return caches.match(url.origin + url.pathname + ".html");
  });
}

function store(req, res) {
  if (res && (res.ok || res.type === "opaque")) {
    const copy = unredirected(res.clone());
    caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
  }
}

// newest files when the network answers; the cached copy when it is slow (3s) or down
function networkFirst(event, req) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (res) => {
      if (!done) {
        done = true;
        resolve(res);
      }
    };

    const timer = setTimeout(() => {
      lookup(req).then((cached) => {
        if (cached) finish(cached);
      });
    }, NETWORK_TIMEOUT_MS);

    const network = fetch(req, { cache: "no-cache" })
      .then((res) => {
        clearTimeout(timer);
        store(req, res);
        finish(res);
      })
      .catch(() => {
        clearTimeout(timer);
        return lookup(req).then((cached) => finish(cached || Response.error()));
      });

    event.waitUntil(network); // keep refreshing the cache even after a slow answer
  });
}

// images and logos: show the cached one right away, refresh it in the background
function staleWhileRevalidate(event, req) {
  return caches.match(req).then((cached) => {
    const network = fetch(req).then((res) => {
      store(req, res);
      return res;
    });
    if (cached) {
      event.waitUntil(network.catch(() => {}));
      return cached;
    }
    return network.catch(() => Response.error());
  });
}
