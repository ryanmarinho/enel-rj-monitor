const CACHE_SHELL = 'enel-rj-shell-v12';
const CACHE_GEO = 'enel-rj-geo-v1';
const CACHE_DATA = 'enel-rj-data-v1';

const SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_SHELL).then(cache => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  const keep = new Set([CACHE_SHELL, CACHE_GEO, CACHE_DATA]);
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => !keep.has(k)).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // GeoJSON: Cache-First (rarely changes)
  if (url.pathname.includes('/geo/')) {
    event.respondWith(
      caches.open(CACHE_GEO).then(async cache => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        if (fresh.ok) cache.put(req, fresh.clone());
        return fresh;
      })
    );
    return;
  }

  // Live API & JSON data: Network-First with offline fallback
  if (
    url.pathname.includes('/api/') ||
    url.pathname.includes('/data/') ||
    url.hostname === 'raw.githubusercontent.com' ||
    url.hostname.endsWith('.workers.dev')
  ) {
    event.respondWith(
      caches.open(CACHE_DATA).then(async cache => {
        try {
          const fresh = await fetch(req);
          if (fresh.ok) cache.put(req, fresh.clone());
          return fresh;
        } catch {
          const cached = await cache.match(req);
          if (cached) return cached;
          return new Response(JSON.stringify({ offline: true, error: 'Sem conexão com a internet' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' }
          });
        }
      })
    );
    return;
  }

  // App shell & CDN libraries: Stale-While-Revalidate
  if (url.origin === self.location.origin || url.hostname.includes('unpkg.com') || url.hostname.includes('jsdelivr.net')) {
    event.respondWith(
      caches.open(CACHE_SHELL).then(async cache => {
        const cached = await cache.match(req);
        const fetchPromise = fetch(req).then(fresh => {
          if (fresh.ok) cache.put(req, fresh.clone());
          return fresh;
        }).catch(() => cached);
        return cached || fetchPromise;
      })
    );
  }
});
