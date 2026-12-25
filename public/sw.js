const CACHE_NAME = 'uriel-ai-v1';
const urlsToCache = [
  '/Uriel-Ai/',
  '/Uriel-Ai/index.html',
  '/Uriel-Ai/_next/static/chunks/main-app-7ff2823c3ec31f53.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(urlsToCache))
  );
});

self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.match(event.request).then((response) => {
      return response || fetch(event.request);
    })
  );
});
