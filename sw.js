// バージョン付きキャッシュ。更新時は CACHE を上げる(skipWaiting は自動では行わず、ユーザー操作後のみ)
const CACHE = 'sticky-v6';
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg',
  'css/tokens.css', 'css/base.css', 'css/board.css', 'css/note.css', 'css/toolbar.css', 'css/drawer.css', 'css/tray.css', 'css/sheet.css',
  'js/theme-init.js', 'js/main.js', 'js/schema.js', 'js/store.js', 'js/note.js', 'js/drag.js', 'js/io.js', 'js/tray.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});
self.addEventListener('message', (e) => { if (e.data === 'skip-waiting') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') { // network-first → cache
    e.respondWith(fetch(req).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put('index.html', c)); return r; })
      .catch(() => caches.match('index.html')));
    return;
  }
  e.respondWith( // stale-while-revalidate
    caches.match(req).then((hit) => {
      const net = fetch(req).then((r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(req, c)); } return r; }).catch(() => hit);
      return hit || net;
    }),
  );
});
