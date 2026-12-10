// Service worker R-CONSTRUCT : l'interface s'ouvre sans réseau.
// Stratégie : réseau d'abord (toujours la dernière version), copie locale si hors ligne.
// Les appels à Supabase (autre domaine) ne sont JAMAIS mis en cache : données et photos
// privées ne sont pas stockées par le service worker.
const CACHE = 'rconstruct-shell-v2';
const SHELL = [
  './', 'index.html', 'style.css', 'config.js', 'manifest.webmanifest', 'logo.jpg',
  'src/app.js',
  'src/documents.js', 'src/api.js', 'src/util.js',
  'src/sync/errors.js', 'src/sync/queue.js', 'src/sync/stores.js', 'src/sync/engine.js', 'src/sync/supabase-api.js',
  'vendor/supabase.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(hit => hit || caches.match('index.html')))
  );
});
