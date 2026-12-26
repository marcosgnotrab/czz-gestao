/* CZZ - Gestão — service worker conservador (PWA básico, M7).
 *
 * Estratégia: cache-first SOMENTE para GET same-origin dos arquivos do
 * próprio app; a rede é o fallback e, quando responde, o cache é
 * atualizado em segundo plano (stale-while-revalidate). Nada de outro
 * domínio é interceptado. Os DADOS do app (lançamentos) vivem no
 * localStorage do navegador — o service worker nunca os toca.
 *
 * Para forçar atualização geral, suba CACHE_VERSION.
 */
var CACHE_VERSION = 'czz-gestao-v2-20261220-auth-20261225-abrir-projeto-20261225-20261226-f3a';
var APP_FILES = [
  './',
  './index.html',
  './app.js',
  './config.js',
  './supabase-client.js',
  './style.css',
  './manifest.json',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(function (cache) {
      return cache.addAll(APP_FILES);
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE_VERSION ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (cached) {
      var network = fetch(req).then(function (resp) {
        if (resp && resp.ok) {
          var copy = resp.clone();
          caches.open(CACHE_VERSION).then(function (cache) {
            cache.put(req, copy);
          });
        }
        return resp;
      }).catch(function () { return cached; });
      return cached || network;
    })
  );
});
