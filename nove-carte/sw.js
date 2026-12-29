// Prima la rete, così tutti hanno la stessa versione; la copia salvata serve se la rete manca o è lenta.
const CACHE = 'nove-carte-v9';
const FILES = [
  './', 'style.css', 'js/app.js', 'js/ui.js', 'js/net.js', 'js/relay.js', 'js/engine.js', 'js/bot.js', 'js/fx.js', 'js/sound.js', 'js/scores.js', 'js/scan.js', 'vendor/jsqr.js',
  'vendor/qrcode.js', 'vendor/bricolage.woff2',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('nove-carte-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = request.mode === 'navigate' ? './' : request;
    const saved = await cache.match(key, { ignoreSearch: true });
    const fresh = fetch(request, { cache: 'no-cache' }).then((r) => {
      if (r.ok) e.waitUntil(cache.put(key, r.clone()));
      return r;
    });
    if (!saved) return fresh;
    const slow = new Promise((done) => setTimeout(done, 3000, saved));
    return Promise.race([fresh.catch(() => saved), slow]);
  })());
});
