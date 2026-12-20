const CACHE_VERSION = 'aetherwing-v2.1.0';

async function warmCache() {
  try {
    const cache = await caches.open(CACHE_VERSION);
    let urls = ['./', './index.html', './manifest.webmanifest', './icon.svg'];
    try {
      const res = await fetch(`./offline-assets.json?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list)) {
          urls = Array.from(new Set([...urls, ...list]));
        }
      }
    } catch {
      // Fall back to core shell URLs
    }
    await Promise.allSettled(
      urls.map(async (u) => {
        try {
          const resp = await fetch(u, { cache: 'no-cache' });
          if (resp.ok) await cache.put(u, resp);
        } catch {
          // Ignore individual fetch errors offline
        }
      })
    );
  } catch {
    // Ignore cache errors
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(warmCache());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)))
      )
      .then(() => warmCache())
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (
    url.pathname.endsWith('version.json') ||
    url.pathname.endsWith('offline-assets.json') ||
    url.pathname.includes('/api/') ||
    url.pathname.includes('/socket.io/') ||
    url.searchParams.has('t')
  ) {
    return;
  }

  // Offline-first for hashed assets, network-first for navigation/HTML
  const isAsset = url.pathname.includes('/assets/');
  if (isAsset) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok && url.origin === self.location.origin) {
            const clone = res.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(req, clone)).catch(() => undefined);
          }
          return res;
        });
      })
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && url.origin === self.location.origin) {
          const clone = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(req, clone)).catch(() => undefined);
        }
        return res;
      })
      .catch(() => caches.match(req).then((m) => m || caches.match('./index.html')))
  );
});
