/* =================================================
   MEDI — service worker
   - Offline: hanya halaman cadangan saat navigasi gagal. SENGAJA tidak menyimpan JS/CSS/API (deploy sering, jangan sampai macet di versi lama).
   - Push: menampilkan notifikasi; disembunyikan kalau Medi sedang terbuka & terlihat (toast di dalam aplikasi sudah cukup).
   - Klik notifikasi: fokus ke jendela Medi yang ada lalu pindah ke halaman terkait, atau buka jendela baru.
   ================================================= */
'use strict';
var CACHE = 'medi-shell-v1';
var SHELL = ['/offline.html', '/assets/pwa/icon-192.png'];

self.addEventListener('install', function (e) {
    e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
    e.waitUntil(caches.keys().then(function (ks) {
        return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
    var r = e.request;
    if (r.mode !== 'navigate') return;                      // selain pindah halaman: biarkan browser yang urus
    e.respondWith(fetch(r).catch(function () { return caches.match('/offline.html'); }));
});

function safeUrl(u) {
    try { var x = new URL(String(u || '/home.html'), self.location.origin); return x.origin === self.location.origin ? x.pathname + x.search + x.hash : '/home.html'; }
    catch (_) { return '/home.html'; }
}

self.addEventListener('push', function (e) {
    var d = {};
    try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
    var title = String(d.title || 'MEDI').slice(0, 60);
    var opts = {
        body: String(d.body || '').slice(0, 240),
        icon: '/assets/pwa/icon-192.png',
        badge: '/assets/pwa/badge-96.png',
        tag: String(d.tag || 'medi').slice(0, 80),
        renotify: true,
        data: { url: safeUrl(d.url) }
    };
    e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
        var visible = list.some(function (c) { return c.visibilityState === 'visible'; });
        if (visible && d.type !== 'TEST') return;           // aplikasi sedang dilihat: toast di dalam aplikasi cukup
        return self.registration.showNotification(title, opts);
    }));
});

self.addEventListener('notificationclick', function (e) {
    e.notification.close();
    var url = safeUrl(e.notification.data && e.notification.data.url);
    e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
        for (var i = 0; i < list.length; i++) {
            var c = list[i];
            if ('focus' in c) {
                return c.focus().then(function (w) { return (w && 'navigate' in w) ? w.navigate(url).catch(function () { return self.clients.openWindow(url); }) : self.clients.openWindow(url); });
            }
        }
        return self.clients.openWindow(url);
    }));
});

// Browser menukar langganan (kunci kedaluwarsa): daftar ulang otomatis
self.addEventListener('pushsubscriptionchange', function (e) {
    var old = e.oldSubscription;
    var key = old && old.options && old.options.applicationServerKey;
    if (!key) return;
    e.waitUntil(self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }).then(function (sub) {
        return fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON() }) });
    }).catch(function () { }));
});
