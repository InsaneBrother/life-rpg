const CACHE_NAME = "life-rpg-v14";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/styles.css",
  "/app-meta.js",
  "/app.js",
  "/manifest.webmanifest",
  "/assets/icon-192.png",
  "/assets/icon-512.png",
  "/assets/avatar-main-transparent.png",
  "/assets/avatar-hoodie-shades-transparent.png",
  "/assets/avatar-white-shirt-transparent.png",
  "/assets/avatar-black-tee-transparent.png",
  "/assets/avatar-brown-jacket-transparent.png",
  "/assets/avatar-brown-jacket-shades-transparent.png",
  "/assets/avatar-green-jacket-transparent.png",
  "/assets/avatar-beach-body-transparent.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") {
    return;
  }

  if (event.request.url.includes("/api/")) {
    event.respondWith(fetch(event.request));
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) {
        return cached;
      }

      return fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          return response;
        })
        .catch(() => caches.match("/index.html"));
    })
  );
});
