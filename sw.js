// Service worker : fonctionnement hors-ligne (application + dernières données officielles).
const VERSION = 'tcat-b5cb137814fa';
const SHELL = [
  './', 'index.html', 'css/app.css', 'css/fonts.css', 'manifest.webmanifest', 'fares.json',
  'js/app.js', 'js/config.js', 'js/util.js', 'js/data.js', 'js/rt.js', 'js/planner.js', 'js/views.js', 'js/map.js', 'js/ui.js', 'js/guide.js',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'icons/icon-192.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== 'tcat-data').map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Temps réel et recherche d'adresse : jamais de cache (aucune donnée périmée présentée comme actuelle).
  if (url.origin !== location.origin) return;
  // Copie des alertes : toujours en direct (jamais d'alerte périmée servie depuis le cache).
  if (url.pathname.endsWith('/data/alerts.json') || url.pathname.endsWith('/data/news.json')) return;
  // Données du réseau : réseau d'abord, cache en secours (hors-ligne).
  if (url.pathname.endsWith('/data/network.json')) {
    e.respondWith(fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open('tcat-data').then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.open('tcat-data').then((c) => c.match(e.request)).then((r) => r || Response.error())));
    return;
  }
  // Application : cache d'abord, mise à jour en arrière-plan.
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((cached) => {
    const network = fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => cached);
    return cached || network;
  }));
});
