const CACHE_NAME = "gapshap-cbt-v19";
const DIGESTS = {
  "./index.html": "d52f29ef08447bf5db09a4f2063c7bc2d0896090aaba06595c998ae6745eb463",
  "./css/style.css": "3b7602cacf14bd759dc4c9d9f3817122faa0450806654cc879de4ddf047ac135",
  "./js/app.js": "eb63077cdb0070dc1df57084d9dd0ed07a3ef465d430860357c1c2ae72388745",
  "./js/app-engine.js": "3b8ca5a329da95e8313dee65274c7fb3b62cf9b8d588cf01f824e6fda1fe56fe",
  "./js/ai-engine.js": "0361cd2072f22d4364326b2bbf5b4010feffbfb39ec7134c1a3e507cb6f35229",
  "./js/premium.js": "1d0e04bd4b8e667c5317d3c65a4f71e25e18b6204e571017c8736bcb57a0860a",
  "./js/pyq.js": "2d776366ce0bff5468c80f5f4017b758d51b78886bdccbae76264d6b8057d2bd",
  "./js/pyq-studio.js": "78484f5a33aab4a69103ace7e9294adaff8ee8289e41aaa911cdf06737c9bc8f",
  "./js/pyq-audit.js": "9253a485afbb9343ee4f2454193a6e7338888a8a76865835bffae7ed35dbe845",
  "./js/core-patch.js": "e3f9052d520e2328ba68fccae6214c5eae7a7f3fc5a62c0c5ba19bed85b110b4",
  "./js/phase2-patch.js": "97cc4ec0f3b30d714341ab15fdd7e605f729671bf79b1aaf03b7d9078fa0c9dc",
  "./js/extras.js": "8a249cd658a6257d0fdc6a6338df3b074fd188d5d0df0ea73921c2679bc622a6",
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
