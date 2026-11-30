/* SmartGlass Reborn service worker: cache the app shell so the companion
 * opens instantly on the LAN; never cache API/WS traffic. */
const CACHE = 'sgr-v1';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/protocol.js', 'js/games.js', 'js/avatar.js', 'js/app.js', 'icons/icon.svg', 'manifest.webmanifest'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.port === '3600' && (url.pathname.startsWith('/api') || url.pathname.startsWith('/ws'))) return;
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
