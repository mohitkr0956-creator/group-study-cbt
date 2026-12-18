const CACHE_NAME = "gapshap-cbt-v27";
const DIGESTS = {
  "./index.html": "f28a03e17d2cb4a371f967fa3cfdc455616a367e31732ff725d7e2e48fb028f9",
  "./css/style.css": "4ef4e009edaea00fd74ee6db4944245aedcea158cdba795b4126a6e9e0604e27",
  "./js/app.js": "b3bead58cff64d7d3e65cac68b4975df4844a22e7809ba677bf0cedba9971db3",
  "./js/app-engine.js": "348ca95822edd5c2d32ce933a7702d668fcae23d4f4da48f7176d334b951cb89",
  "./js/ai-engine.js": "7bcaa5b4c74c44aa2b1f364087fe77c22af5362d3c97ad2aa658a7f2b84c4c9e",
  "./js/premium.js": "075e5e4678c93140b05cfec22b0c339fa9f57a22e4954a5179e03f6033e66349",
  "./js/pyq.js": "3c377818a06b3f56fd0e294fb0167def173bd590860201cd8842e648bb2a03a9",
  "./js/pyq-studio.js": "c3043ed3b08fd78312c744f1f911b94808f005a6107222a6b11d62afa2f888a0",
  "./js/pyq-audit.js": "3d6ea39bc997e5f29f929ccb26342246dfd51e10d72cec6a82424ec9001b1851",
  "./js/core-patch.js": "a43dedd8f884ce9cfa241387bd0b9c512015a5dacd8fe5caa7d0bc0890b7cbf4",
  "./js/phase2-patch.js": "9a23ee65cbdb40f5fd5b5bc875812dae7674f927759185ec4d8b6c17299674c6",
  "./js/extras.js": "c226d255af7fc55c7264bbb6efe230cfb1568559c5e49617f63ab8e8f8577e43",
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
    // A previous release can still be fresh in the HTTP cache on GitHub Pages.
    const shellRequests = typeof Request === "function" && self.registration?.scope
      ? APP_SHELL.map(path => new Request(new URL(path,self.registration.scope),{cache:"reload"}))
      : APP_SHELL;
    await cache.addAll(shellRequests);
    // First install may precede the first controlled visit. Reuse the pinned
    // scripts from the browser cache. Failure must not invalidate the app shell.
    if(typeof fetch==="function" && typeof cache.put==="function"){
      const cdn="https://www.gstatic.com/firebasejs/13.4.0/firebase-";
      await Promise.all(["app","auth","firestore"].map(async part=>{
        const url=cdn+part+"-compat.js";
        try{
          const hit=await fetch(url,{cache:"force-cache",credentials:"omit",signal:AbortSignal.timeout(4500)});
          if(hit.ok)await cache.put(url,hit);
        }catch(_){}
      }));
    }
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
