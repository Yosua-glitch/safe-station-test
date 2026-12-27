/* Lofi Station - Service Worker (static GitHub Pages friendly, relative paths) */
const CACHE = 'lofi-station-v16';
const SHELL = [
  './',
  './index.html',
  './timer.html',
  './room.html',
  './community.html',
  './store.html',
  './credits.html',
  './404.html',
  './style.css',
  './radio.css',
  './app.js',
  './audio.js',
  './store.js',
  './favicon.svg',
  './bg-cafe.svg',
  './bg-sunset.svg',
  './bg-train.svg',
  './manifest.webmanifest',
  './audio/credits.csv',
  './icons/pwa-192x192.png',
  './icons/pwa-512x512.png',
  './icons/pwa-maskable-512x512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => Promise.allSettled(SHELL.map(url => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  /* Never intercept external video/streaming/oEmbed APIs (YouTube, Spotify) */
  if (url.origin !== self.location.origin) {
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
      event.respondWith(
        caches.open(CACHE).then(cache =>
          cache.match(req).then(hit => {
            const net = fetch(req).then(res => {
              if (res && res.ok) cache.put(req, res.clone());
              return res;
            }).catch(() => hit);
            return hit || net;
          })
        )
      );
    }
    return;
  }

  /* Leave HEAD existence checks and Range audio requests to the network */
  if (req.headers.has('range')) return;

  /* App shell navigations: network first, fallback to cached page or index.html */
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res && res.ok && (res.headers.get('content-type') || '').includes('text/html')) {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then(hit => hit || caches.match('./index.html')))
    );
    return;
  }

  /* Audio files: cache-first when successfully fetched (never cache fake HTML 200 responses) */
  if (url.pathname.includes('/audio/') && !url.pathname.endsWith('credits.csv')) {
    event.respondWith(
      caches.match(req).then(hit => {
        if (hit) return hit;
        return fetch(req).then(res => {
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (res && res.ok && !ct.includes('text/html')) {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(req, copy));
          }
          return res;
        });
      })
    );
    return;
  }

  /* Static assets (CSS, JS, SVG, PNG, CSV): network-first when online so updates show immediately, cache fallback offline */
  event.respondWith(
    fetch(req).then(res => {
      if (res && res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req))
  );
});
