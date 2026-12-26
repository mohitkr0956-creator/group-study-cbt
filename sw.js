const CACHE_NAME = "gapshap-cbt-v53";
const APP_SHELL = [
  "./",
  "./index.html",
  "./css/style.css",
  "./css/pyq-media.css",
  "./js/pyq-media.js",
  "./js/pyq-full.js",
  "./js/firebase-config.js",
  "./js/app.js",
  "./js/app-engine.js",
  "./js/ai-engine.js",
  "./js/premium.js",
  "./js/pyq.js",
  "./js/pyq-studio.js",
  "./js/pyq-audit.js",
  "./js/core-patch.js",
  "./js/phase2-patch.js",
  "./js/extras.js",
  "./manifest.json",
  "./icon.svg"
];

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(
        APP_SHELL.map((path) =>
          cache.add(new Request(path, { cache: "reload" })).catch(() => {})
        )
      );
      const cdn = "https://www.gstatic.com/firebasejs/13.4.0/firebase-";
      await Promise.all(
        ["app", "auth", "firestore"].map(async (part) => {
          const url = cdn + part + "-compat.js";
          try {
            const res = await fetch(url, { cache: "force-cache", credentials: "omit" });
            if (res && res.ok) await cache.put(url, res);
          } catch (_) {}
        })
      );
    })
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => /^gapshap-cbt-v\d+$/.test(k) && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  let url;
  try {
    url = new URL(e.request.url);
  } catch (_) {
    return;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // 1. Firebase SDK scripts (versioned immutable CDN) -> Cache-First for instant boot
  if (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/")) {
    e.respondWith(
      caches.match(e.request).then((cached) => {
        if (cached) return cached;
        return fetch(e.request).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(e.request, copy));
          }
          return res;
        });
      })
    );
    return;
  }

  // 2. App shell HTML / CSS / JS -> Cache-First with silent background refresh (0ms launch!)
  if (url.origin === self.location.origin) {
    e.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(e.request).then((cached) => {
          const netFetch = fetch(e.request)
            .then((res) => {
              if (res && res.ok) cache.put(e.request, res.clone());
              return res;
            })
            .catch(() => null);

          if (cached) {
            e.waitUntil(netFetch);
            return cached;
          }
          return netFetch.then((res) => {
            if (res) return res;
            if (e.request.mode === "navigate") return cache.match("./index.html");
            return new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } });
          });
        })
      )
    );
  }
});
