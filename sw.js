const CACHE_NAME = "gapshap-cbt-v23";
const DIGESTS = {
  "./index.html": "9687fa2a0db0a3ede88cd9a534e3a0a9f75822690ada84af3cb94536a30531e8",
  "./css/style.css": "db4bb6b80ecbdc4188cc5c9644b1d9d89d882757df81d30844469114d7648883",
  "./js/app.js": "2f5ccb7169e6de03e69b2d53e2aadc71ce8a91215490ec2571a22730a8c68b39",
  "./js/app-engine.js": "9595d62190beef84d2656a5f27cbe6e1ecadd5cb023e9a13687e789683c725b9",
  "./js/ai-engine.js": "0361cd2072f22d4364326b2bbf5b4010feffbfb39ec7134c1a3e507cb6f35229",
  "./js/premium.js": "0b3958da9745d9a70aba4fdb611c548fe871c737b77441c694b5b4c98d70896e",
  "./js/pyq.js": "05002e3ac473536d6cfd9df51eb3175080ded8b7ca2b0946c04a017afe2d4275",
  "./js/pyq-studio.js": "92d98a442db0ba2f66f21b6ca6c7433983a9ddb63accc6b594a12ce3c9ed718b",
  "./js/pyq-audit.js": "a7938f42b05447c93fb18a3b6e42e7bb6a5fa6660ee72999dad2b23116f0dde1",
  "./js/core-patch.js": "e3f9052d520e2328ba68fccae6214c5eae7a7f3fc5a62c0c5ba19bed85b110b4",
  "./js/phase2-patch.js": "97cc4ec0f3b30d714341ab15fdd7e605f729671bf79b1aaf03b7d9078fa0c9dc",
  "./js/extras.js": "bda305f91c9fdc1b3839dbe9754ff9d100da2d792fbb7c113564e7fb187d83bf",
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
