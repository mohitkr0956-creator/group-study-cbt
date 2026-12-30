const CACHE_NAME = "gapshap-cbt-v60";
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
  e.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Do not activate a partial app shell. The previous worker survives failure.
      await cache.addAll(APP_SHELL.map(path=>new Request(path,{cache:"reload"})));
      const cdn = "https://www.gstatic.com/firebasejs/13.4.0/firebase-";
      await Promise.all(
        ["app", "auth", "firestore"].map(async (part) => {
          const url = cdn + part + "-compat.js";
          try {
            const res = await fetch(url, { cache: "force-cache", credentials: "omit" });
            if (res && res.ok) await cache.put(url, res);
          } catch (_) {
            const prior=await caches.match(url);
            if(prior)await cache.put(url,prior);
          }
        })
      );
      await self.skipWaiting();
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

  // 2. App shell HTML / CSS / JS -> Keep a consistent release until the next complete install
  if (url.origin === self.location.origin) {
    const known=APP_SHELL.some(path=>new URL(path,self.registration.scope).pathname===url.pathname);
    if(!known && e.request.mode!=="navigate")return;
    e.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(e.request).then((cached) => {
          if(cached && known)return cached;
          const netFetch = fetch(e.request)
            .then((res) => {
              if (known && !url.search && res && res.ok) cache.put(e.request, res.clone()).catch(()=>{});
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
