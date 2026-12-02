/* Offline cache for the installable (served) version. Caches only the application's own files; no data leaves the device. */
const CACHE = 'mpf-v1.3.0';
const FILES = ['./', 'index.html', 'styles.css', 'engine.js', 'ledger.js', 'planning.js', 'reports.js', 'actions.js', 'ui.js', 'pages-a.js', 'pages-b.js', 'pages-c.js', 'interact.js', 'main.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-512-maskable.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
