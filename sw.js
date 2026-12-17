const CACHE_NAME = "gapshap-cbt-v25";
const DIGESTS = {
  "./index.html": "0b4d642a8e569cfa44e06265e0ba0595e0fb572aca219032c3b1c04051c7579a",
  "./css/style.css": "ff02eb201e2f693d9a61dde1949836abfdbba9c390ad402ffe985551205d5dcd",
  "./js/app.js": "a46b1c77602d9e67ea8e3cab0988f31c64b6a5becb6782b3c08e033a245d3647",
  "./js/app-engine.js": "79aca64ea648df82957fd239556be1778793c23903b2e984cfe0426476bcb1b6",
  "./js/ai-engine.js": "7bcaa5b4c74c44aa2b1f364087fe77c22af5362d3c97ad2aa658a7f2b84c4c9e",
  "./js/premium.js": "25ed08752de966ab26a7e2301d0b09abb21f39c2a599aa67e25776f0c4533940",
  "./js/pyq.js": "05002e3ac473536d6cfd9df51eb3175080ded8b7ca2b0946c04a017afe2d4275",
  "./js/pyq-studio.js": "c3043ed3b08fd78312c744f1f911b94808f005a6107222a6b11d62afa2f888a0",
  "./js/pyq-audit.js": "3d6ea39bc997e5f29f929ccb26342246dfd51e10d72cec6a82424ec9001b1851",
  "./js/core-patch.js": "e3f9052d520e2328ba68fccae6214c5eae7a7f3fc5a62c0c5ba19bed85b110b4",
  "./js/phase2-patch.js": "9a23ee65cbdb40f5fd5b5bc875812dae7674f927759185ec4d8b6c17299674c6",
  "./js/extras.js": "fc33dc7c7005d02730c10eba6407c45a37838da3b72b6a53123fa40a6c2d016c",
  "./manifest.json": "d797e6747032a193550712424c7123397c0323cb07e871201757f8c6c088de57",
  "./icon.svg": "fd24a938ef2115545b8851242655ff80e485b20d20c611df7dc894f9c30b0b5b"
};
const APP_SHELL = [
  "./",
  "./index.html",
  "./css/style.css",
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

self.addEventListener("install", event => {
  // The new worker waits for old clients to close. Never activate a partial build.
  event.waitUntil(caches.open(CACHE_NAME).then(async cache => {
    await cache.addAll(APP_SHELL);
    // Bounded parallel verification keeps installation atomic on low-memory phones.
    const entries=Object.entries(DIGESTS);
    async function verify([path,expected]) {
      const hit = await cache.match(path);
      if (!hit) throw Error("Missing app asset");
      const digest = await crypto.subtle.digest("SHA-256",await hit.arrayBuffer());
      const actual = Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
      if (actual !== expected) throw Error("Mixed application build");
    }
    for(let i=0;i<entries.length;i+=3)await Promise.all(entries.slice(i,i+3).map(verify));
  }));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => /^gapshap-cbt-v\d+$/.test(k) && k !== CACHE_NAME).map((k) => caches.delete(k))))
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
      caches.match(e.request,{cacheName:CACHE_NAME}).then((cached) => {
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

  if (url.origin !== self.location.origin) return;
  const base = self.registration?.scope || self.location.origin + "/";
  const shell = APP_SHELL.find(path => new URL(path,base).pathname === url.pathname);
  if (!shell && e.request.mode !== "navigate") return;
  const key = e.request.mode === "navigate" || shell === "./" ? "./index.html" : shell;
  e.respondWith(caches.match(key,{cacheName:CACHE_NAME}).catch(() => null).then(hit =>
    hit || new Response("Application unavailable. Reconnect and reload.", {
      status:503, headers:{"Content-Type":"text/plain; charset=utf-8"}
    })
  ));
});
