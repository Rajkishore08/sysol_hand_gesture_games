// Offline support. vite.config.ts fills in the version and file list at build time.
const VERSION = __VERSION__;
const FILES = __FILES__;
const APP = `sysol-app-${VERSION}`;
const EXTRA = 'sysol-extra-v1'; // hand tracking and fonts: large, rarely change, shared by versions

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('sysol-app-') && k !== APP).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const cacheFirst = async (cacheName, request) => {
  const hit = await caches.match(request, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) (await caches.open(cacheName)).put(request, res.clone());
  return res;
};

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate') {
    // Newest page when online, stored page when not
    e.respondWith(fetch(request).catch(() => caches.match('/', { ignoreVary: true })));
  } else if (url.origin === location.origin && (url.pathname.startsWith('/assets/') || url.pathname === '/favicon.svg')) {
    e.respondWith(cacheFirst(APP, request));
  } else if (
    (url.origin === location.origin && url.pathname.startsWith('/mediapipe/')) ||
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com'
  ) {
    e.respondWith(cacheFirst(EXTRA, request));
  }
});
