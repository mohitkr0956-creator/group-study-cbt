const CACHE_NAME = "gapshap-cbt-v22";
const DIGESTS = {
  "./index.html": "e5ec5c0ccd91aee66c7671e23000335b90d04c6b633e29620046c50eac57b72e",
  "./css/style.css": "6bbdfaa79b20bf405992dab7e6c0340a10c9cdcc2f091bc3752e7052b9e166a5",
  "./js/app.js": "bb31dfc273e60876956eb06c73dd9ce55b980fcd2505ccc652dc6b42b5f14aed",
  "./js/app-engine.js": "98605a2f6e520fc0e52241a623a8a10de61fb8a54880de005b4480fc35da4887",
  "./js/ai-engine.js": "0361cd2072f22d4364326b2bbf5b4010feffbfb39ec7134c1a3e507cb6f35229",
  "./js/premium.js": "78fad1afc4961c35b3f54780ffc7906ff44ac35041081953a881180bcde5384a",
  "./js/pyq.js": "cd53f58ab93abd07e658aa228b9f4b2c35d561178686948f4ab6b8eadf2e7cd3",
  "./js/pyq-studio.js": "1a8b19717ff6e280efa8fd1d3c075a1e8f5b816d81aac563602face13ab33bbd",
  "./js/pyq-audit.js": "b61dd65bfbb5e2036b7cecd05ce57d967e0f0654d3d2fa323b3e5ca987215c71",
  "./js/core-patch.js": "e3f9052d520e2328ba68fccae6214c5eae7a7f3fc5a62c0c5ba19bed85b110b4",
  "./js/phase2-patch.js": "97cc4ec0f3b30d714341ab15fdd7e605f729671bf79b1aaf03b7d9078fa0c9dc",
  "./js/extras.js": "027d950b8d3bafe692a788e20b41cb5ec8314756fa3591a03c07927dc4eb16fd",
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
    for (const [path,expected] of Object.entries(DIGESTS)) {
      const hit = await cache.match(path);
      if (!hit) throw Error("Missing app asset");
      const digest = await crypto.subtle.digest("SHA-256",await hit.arrayBuffer());
      const actual = Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
      if (actual !== expected) throw Error("Mixed application build");
    }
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
