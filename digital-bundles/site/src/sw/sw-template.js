/*
 * Service worker template. The build step (integrations/sw-precache.mjs)
 * replaces the two placeholders below and writes the result to dist/sw.js.
 * Do not edit dist/sw.js by hand.
 *
 * What it does:
 *  - On install, saves every page, script, style and icon of the site
 *    so the whole site opens with no signal after the first visit.
 *  - Pages: tries the network first (so updates show), falls back to the saved copy.
 *  - Files (CSS, JS, icons): uses the saved copy first (their names change when they change).
 *  - It never sends anything anywhere. It only reads from this same website.
 */
const VERSION = "__SW_VERSION__";
const CACHE = `db-precache-${VERSION}`;
const PRECACHE = __SW_PRECACHE__;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("db-precache-") && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function fromCache(request) {
  const cache = await caches.open(CACHE);
  const direct = await cache.match(request, { ignoreSearch: true });
  if (direct) return direct;
  // "/garden" and "/garden/" are the same page.
  const url = new URL(request.url);
  if (!url.pathname.endsWith("/") && !url.pathname.includes(".")) {
    return cache.match(url.pathname + "/");
  }
  return undefined;
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE);
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cached = await fromCache(request);
    if (cached) return cached;
    const home = await caches.match("/");
    if (home) return home;
    throw error;
  }
}

async function cacheFirst(request) {
  const cached = await fromCache(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE);
    cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request));
  } else {
    event.respondWith(cacheFirst(request));
  }
});
