/**
 * Service Worker do Zuply Squoosh (PWA Offline-First & Instalável)
 * Sem uso de `class`.
 */
const CACHE_NAME = 'zuply-squoosh-cache-v5';
const STATIC_ASSETS = [
    './',
    './index.html',
    './manifest.json?v=5',
    './favicon.ico?v=5',
    './images/logo.jpeg',
    './images/icon-192.png?v=5',
    './images/icon-512.png?v=5',
    './images/apple-touch-icon.png?v=5',
    './images/favicon-32.png?v=5',
    './images/favicon-64.png?v=5',
    './assets/css/styles.css?v=5',
    './assets/js/ui.js?v=4',
    './assets/js/zip-builder.js?v=4',
    './assets/js/image-processor.js?v=4',
    './assets/js/viewport.js?v=4',
    './assets/js/app.js?v=4'
];

self.addEventListener('install', function (event) {
    event.waitUntil(
        caches.open(CACHE_NAME).then(function (cache) {
            return cache.addAll(STATIC_ASSETS);
        }).then(function () {
            return self.skipWaiting();
        })
    );
});

self.addEventListener('activate', function (event) {
    event.waitUntil(
        caches.keys().then(function (cacheNames) {
            return Promise.all(
                cacheNames.map(function (name) {
                    if (name !== CACHE_NAME) {
                        return caches.delete(name);
                    }
                    return null;
                })
            );
        }).then(function () {
            return self.clients.claim();
        })
    );
});

self.addEventListener('fetch', function (event) {
    if (event.request.method !== 'GET') return;

    event.respondWith(
        fetch(event.request)
            .then(function (networkResponse) {
                if (networkResponse && networkResponse.status === 200) {
                    const responseClone = networkResponse.clone();
                    caches.open(CACHE_NAME).then(function (cache) {
                        cache.put(event.request, responseClone);
                    });
                }
                return networkResponse;
            })
            .catch(function () {
                return caches.match(event.request);
            })
    );
});
