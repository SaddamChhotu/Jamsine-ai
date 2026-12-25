const CACHE_NAME = 'jasmine-remote-shell-v9';
const SHELL_ASSETS = [
  '/remote',
  '/remote/index.html',
  '/remote/styles.css',
  '/remote/app.js',
  '/remote/manifest.webmanifest',
  '/remote/icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => /^jasmine-remote-shell-v\d+$/.test(k) && k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/ws' || url.pathname === '/health' || url.pathname === '/sw.js' || url.pathname === '/remote/sw.js') {
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(async (res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put('/remote', copy)).catch(() => {});
          return res;
        }
        if (res && res.status >= 500) {
          const cache = await caches.open(CACHE_NAME);
          const cached = (await cache.match('/remote')) || (await cache.match('/remote/index.html'));
          if (cached) return cached;
        }
        return res;
      }).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = (await cache.match('/remote')) || (await cache.match('/remote/index.html'));
        return cached || new Response('Jasmine Remote offline. Open Jasmine AI on your laptop and reload.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      })
    );
    return;
  }

  if (SHELL_ASSETS.includes(url.pathname)) {
    event.respondWith(
      fetch(req).then(async (res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          return res;
        }
        if (res && res.status >= 500) {
          const cache = await caches.open(CACHE_NAME);
          const cached = await cache.match(req);
          if (cached) return cached;
        }
        return res;
      }).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(req);
        return cached || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      })
    );
  }
});
