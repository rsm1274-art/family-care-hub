// The two placeholders below are filled in by the service-worker-precache plugin
// in vite.config.ts. The build ID is a hash of every shipped file, so each deploy
// gets its own cache and the activate handler deletes the previous one.
const CACHE_PREFIX = 'family-care-hub-';
const CACHE_NAME = CACHE_PREFIX + '__BUILD_ID__';

// Every file in the build, so the app works offline after a single visit.
// Relative URLs resolve against this script's own URL, so these land under
// /family-care-hub/ on GitHub Pages. Same-origin only: addAll is atomic, and one
// failed fetch aborts the whole install.
const ASSETS = [/* __PRECACHE__ */];

self.addEventListener('install', (event) => {
  // Take over without waiting for every tab to close. A worker shipped to fix
  // a broken cache is useless if the broken one keeps serving the page.
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(
      // Bypass the HTTP cache: GitHub Pages lets browsers hold files for ten
      // minutes, which could pair a stale index.html with this build's assets.
      ASSETS.map((url) => new Request(url, { cache: 'reload' }))
    ))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          // The prefix check matters: Cache Storage is shared by every project
          // hosted on the same github.io origin.
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

// Scripts are requested with an Origin header and precached without one. If the
// host sends "Vary: Origin", a plain match misses and the offline app is blank.
// No file here differs by request header, so ignoring Vary is safe.
const matchCache = (request) =>
  caches.open(CACHE_NAME).then((cache) => cache.match(request, { ignoreVary: true }));

const isSameOrigin = (request) =>
  new URL(request.url).origin === self.location.origin;

const putInCache = (request, response) => {
  const copy = response.clone();
  caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
};

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  // Network-first for the HTML shell. It names content-hashed assets, so a
  // cached copy from a previous deploy points at files that no longer exist --
  // the browser then gets the 404 page instead of JavaScript and refuses it on
  // MIME grounds, leaving a white screen. Falls back to cache when offline.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse.ok) putInCache(event.request, networkResponse);
          return networkResponse;
        })
        .catch(() =>
          matchCache(event.request).then((cached) => cached || matchCache('./index.html'))
        )
    );
    return;
  }

  // Cache-first is safe for everything else: build assets are content-addressed,
  // so a given URL never changes meaning.
  event.respondWith(
    matchCache(event.request).then((response) => {
      if (response) return response;
      return fetch(event.request).then((networkResponse) => {
        if (networkResponse.ok && isSameOrigin(event.request)) {
          putInCache(event.request, networkResponse);
        }
        return networkResponse;
      });
    })
  );
});
