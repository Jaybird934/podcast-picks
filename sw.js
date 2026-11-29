// Offline service worker: caches the APP CODE only. Episodes never pass through here; they are
// imported from Files and kept in IndexedDB on the phone. Bump VERSION on every deploy so the
// phone picks up the new code the next time it is online.
const VERSION = "picks-offline-v2";
const SHELL = ["./", "./index.html", "./mp3slice.js", "./manifest.webmanifest",
               "./icon-192.png", "./icon-512.png", "./apple-touch-icon.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  // Delete only THIS app's old caches: on a shared address (all of an account's GitHub Pages sites share
  // one origin) other apps' caches live here too, and wiping them would break those apps (review catch).
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("picks-offline-") && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Cache first, so a cold start in airplane mode works. Navigations fall back to the cached page.
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit ||
    fetch(e.request).catch(() => e.request.mode === "navigate" ? caches.match("./index.html") : Response.error())));
});
