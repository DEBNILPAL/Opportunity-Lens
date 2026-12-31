/* Opportunity Lens Service Worker — Offline PWA + Native Push Notifications
 * Built & Created by Debnil Pal
 */
const CACHE_NAME = 'opportunity-lens-v4';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/about.html',
  '/privacy.html',
  '/manifest.json',
  '/css/bootstrap.css',
  '/css/font-awesome.min.css',
  '/css/style.css',
  '/css/responsive.css',
  '/css/custom-ol.css',
  '/js/jquery-3.4.1.min.js',
  '/js/bootstrap.js',
  '/js/app.js',
  '/images/favicon.png',
  '/images/icon-192.png',
  '/images/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Network-first for API requests so scraped opportunities are always fresh
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(req).catch(() =>
        new Response(JSON.stringify({ offline: true, error: 'You are currently offline.' }), {
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );
    return;
  }

  // Cache-first with background network refresh for static shell
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req)
        .then((res) => {
          if (res && res.status === 200 && url.origin === self.location.origin) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});

// Receive native push notifications (like WhatsApp / Facebook alerts)
self.addEventListener('push', (event) => {
  let data = {
    title: 'Opportunity Lens Alert',
    body: 'New scholarships, fellowships, internships, or jobs have arrived!',
    url: '/',
    icon: '/images/icon-192.png',
    badge: '/images/icon-192.png',
  };

  if (event.data) {
    try {
      data = { ...data, ...event.data.json() };
    } catch {
      data.body = event.data.text();
    }
  }

  const options = {
    body: data.body,
    icon: data.icon || '/images/icon-192.png',
    badge: data.badge || '/images/icon-192.png',
    vibrate: [150, 80, 150],
    tag: data.id || 'opportunity-lens-alert',
    renotify: true,
    data: { url: data.url || '/' },
    actions: [
      { action: 'open', title: 'View Opportunity' },
      { action: 'dismiss', title: 'Dismiss' },
    ],
  };

  event.waitUntil(self.registration.showNotification(data.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;

  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
