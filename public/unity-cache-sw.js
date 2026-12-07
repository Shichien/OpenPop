"use strict";

const CACHE_NAME = "openpop-unity-assets-v1";
const CACHEABLE = /\/unity-practice-builds\/.*\.(?:data|wasm|framework\.js)\.br(?:\?|$)/i;
const fills = new Map();

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith("openpop-unity-assets-") && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function cacheUnityAsset(request, event) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;

  const key = request.url;
  if (fills.has(key)) {
    await fills.get(key);
    const completed = await cache.match(request);
    if (completed) return completed;
  }

  // Cross-origin script tags use no-cors by default. Fetch public game assets
  // with CORS so their success status can be checked before caching them.
  const download = new URL(request.url).origin === self.location.origin
    ? request
    : new Request(request, { mode: "cors", credentials: "omit" });
  const pending = fetch(download);
  // Track the whole download before waiting for headers, preventing duplicate fills.
  const fill = pending.then((response) => {
    if (response.ok) return cache.put(request, response.clone());
  }).finally(() => fills.delete(key));
  fills.set(key, fill);
  event.waitUntil(fill);
  return pending;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || !CACHEABLE.test(new URL(request.url).pathname)) return;
  event.respondWith(cacheUnityAsset(request, event));
});
