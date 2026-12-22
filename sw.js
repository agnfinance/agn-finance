/* Service worker : garde l'application disponible sans réseau. Les appels au serveur ne sont jamais mis en cache. */
const VERSION = 'agn-web-v5.71.0';
const FICHIERS = ['./', './index.html', './styles.css', './config.js', './csp.js', './calcul.js', './reprise.js', './lib/qrcode.js', './app.js', './ecran_reprise.js', './ecran_test.js',
  './espace.html', './espace.js', './tontine.html', './tontine.js', './portail.html', './portail.js', './manifest.json', './icon.svg', './icon-192.png', './icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // config.js : réseau d'abord (pour prendre une nouvelle adresse d'agence), sinon cache
  if (url.pathname.endsWith('/config.js')) {
    e.respondWith(fetch(e.request).then((r) => { const c = r.clone(); caches.open(VERSION).then((x) => x.put(e.request, c)); return r; })
      .catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)));
});
