// Offline service worker: caches the APP CODE only. Episodes never pass through here; they are
// imported from Files and kept in IndexedDB on the phone. Bump VERSION on every deploy so the
// phone picks up the new code the next time it is online.
const VERSION = "picks-offline-v5";
const SHELL = ["./", "./index.html", "./mp3slice.js", "./manifest.webmanifest",
               "./icon-192.png", "./icon-512.png", "./apple-touch-icon.png"];

// cache:"reload" so a new version caches FRESH files. Without it, install was filled from the browser's
// ordinary HTTP cache (GitHub Pages sends max-age=600), so a new worker could store the old page.
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  // Delete only THIS app's old caches: on a shared address (all of an account's GitHub Pages sites share
  // one origin) other apps' caches live here too, and wiping them would break those apps (review catch).
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("picks-offline-") && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// NETWORK FIRST while online, so every online open gets the newest app (the iPhone sat on an old copy
// with cache-first). Asks the server to revalidate ("no-cache"), gives up after 3 s, and refreshes the
// saved copy. Offline, or on a slow network, it falls back to the saved copy, so airplane mode still works.
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const net = await Promise.race([fetch(req, { cache: "no-cache" }),
        new Promise((_, rej) => setTimeout(() => rej(new Error("slow")), 3000))]);
      if (net && net.ok) { cache.put(req, net.clone()).catch(() => {}); return net; }
      throw new Error("bad status");
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === "navigate") { const page = await caches.match("./index.html"); if (page) return page; }
      return Response.error();
    }
  })());
});
