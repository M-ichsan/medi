'use strict';
// Service worker (public/sw.js) dijalankan di sandbox: push, klik notifikasi, offline, dan penetralan URL.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');

function boot({ clients = [], fetchImpl, cacheHit } = {}) {
    const handlers = {}, shown = [], opened = [], log = { skip: false, claimed: false };
    const self = {
        location: { origin: 'https://medi.test' },
        addEventListener: (t, fn) => { handlers[t] = fn; },
        skipWaiting: () => { log.skip = true; return Promise.resolve(); },
        clients: {
            claim: () => { log.claimed = true; return Promise.resolve(); },
            matchAll: async () => clients,
            openWindow: async (u) => { opened.push(u); return {}; }
        },
        registration: { showNotification: async (title, opts) => { shown.push({ title, opts }); }, pushManager: { subscribe: async () => ({ toJSON: () => ({}) }) } }
    };
    const caches = { open: async () => ({ addAll: async () => {} }), keys: async () => ['medi-shell-v1', 'lama'], delete: async () => true, match: async (u) => cacheHit && cacheHit(u) };
    const ctx = vm.createContext({ self, caches, fetch: fetchImpl || (async () => { throw new Error('offline'); }), URL, Promise, JSON, String, Date });
    vm.runInContext(SRC, ctx);
    const waits = [];
    const ev = (extra) => ({ waitUntil: (p) => waits.push(Promise.resolve(p)), ...extra });
    return { handlers, shown, opened, log, ev, flush: () => Promise.all(waits.splice(0)) };
}
const pushEv = (b, d) => b.ev({ data: { json: () => d, text: () => JSON.stringify(d) } });

test('push: ditampilkan bila Medi tidak terlihat; isi, ikon, badge, tag, dan url dibawa', async () => {
    const b = boot({ clients: [{ visibilityState: 'hidden' }] });
    b.handlers.push(pushEv(b, { title: 'MEDI', body: '@ani menyukai postinganmu!', url: '/profile.html?user=budi&post=1', tag: 'LIKE:ani', type: 'LIKE' })); await b.flush();
    assert.strictEqual(b.shown.length, 1);
    const n = b.shown[0];
    assert.strictEqual(n.title, 'MEDI'); assert.strictEqual(n.opts.body, '@ani menyukai postinganmu!'); assert.strictEqual(n.opts.tag, 'LIKE:ani');
    assert.strictEqual(n.opts.data.url, '/profile.html?user=budi&post=1'); assert.match(n.opts.icon, /icon-192/); assert.match(n.opts.badge, /badge-96/); assert.strictEqual(n.opts.renotify, true);
});

test('push: disembunyikan saat Medi sedang dilihat (toast dalam aplikasi cukup), kecuali tes', async () => {
    const b = boot({ clients: [{ visibilityState: 'visible' }] });
    b.handlers.push(pushEv(b, { body: 'x', type: 'LIKE' })); await b.flush();
    assert.strictEqual(b.shown.length, 0);
    b.handlers.push(pushEv(b, { body: 'tes', type: 'TEST' })); await b.flush();
    assert.strictEqual(b.shown.length, 1);
});

test('push: URL luar situs / aneh dinetralkan, judul & isi dipangkas, data rusak tidak membuat error', async () => {
    const b = boot();
    b.handlers.push(pushEv(b, { title: 'T'.repeat(200), body: 'B'.repeat(500), url: 'https://evil.example/phish' })); await b.flush();
    b.handlers.push(pushEv(b, { url: 'javascript:alert(1)' })); await b.flush();
    b.handlers.push(pushEv(b, { url: '//evil.example/x' })); await b.flush();
    b.handlers.push(b.ev({ data: { json: () => { throw new Error('bukan json'); }, text: () => 'teks biasa' } })); await b.flush();
    b.handlers.push(b.ev({ data: null })); await b.flush();
    assert.strictEqual(b.shown.length, 5);
    assert.ok(b.shown[0].title.length <= 60 && b.shown[0].opts.body.length <= 240);
    for (const n of b.shown) assert.strictEqual(n.opts.data.url, '/home.html', 'url harus kembali ke beranda');
    assert.strictEqual(b.shown[3].opts.body, 'teks biasa');
});

test('klik notifikasi: fokus ke jendela yang ada lalu pindah ke url; tanpa jendela -> buka baru; notifikasi ditutup', async () => {
    let closed = false, focused = 0, navigated = null;
    const win = { focus: async () => { focused++; return { navigate: async (u) => { navigated = u; } }; } };
    const b = boot({ clients: [win] });
    b.handlers.notificationclick(b.ev({ notification: { close: () => { closed = true; }, data: { url: '/chat.html?user=budi' } } })); await b.flush();
    assert.ok(closed); assert.strictEqual(focused, 1); assert.strictEqual(navigated, '/chat.html?user=budi'); assert.strictEqual(b.opened.length, 0);
    const b2 = boot({ clients: [] });
    b2.handlers.notificationclick(b2.ev({ notification: { close() {}, data: { url: 'https://evil.example/' } } })); await b2.flush();
    assert.deepStrictEqual(b2.opened, ['/home.html']);
    const b3 = boot({ clients: [] });
    b3.handlers.notificationclick(b3.ev({ notification: { close() {}, data: { url: '/settings.html#sec-hubungan' } } })); await b3.flush();
    assert.deepStrictEqual(b3.opened, ['/settings.html#sec-hubungan']);
});

test('fetch: hanya navigasi yang dibantu offline; JS/CSS/API tidak disentuh; online tetap dari jaringan', async () => {
    const hit = (u) => (u === '/offline.html' ? 'OFFLINE_PAGE' : undefined);
    const b = boot({ cacheHit: hit });
    let responded = false;
    b.handlers.fetch({ request: { mode: 'no-cors', url: '/app.js' }, respondWith: () => { responded = true; } });
    b.handlers.fetch({ request: { mode: 'cors', url: '/api/posts' }, respondWith: () => { responded = true; } });
    assert.strictEqual(responded, false);
    let p; b.handlers.fetch({ request: { mode: 'navigate', url: '/home.html' }, respondWith: (x) => { p = x; } });
    assert.strictEqual(await p, 'OFFLINE_PAGE');
    const bo = boot({ fetchImpl: async () => 'DARI_JARINGAN', cacheHit: hit });
    bo.handlers.fetch({ request: { mode: 'navigate', url: '/home.html' }, respondWith: (x) => { p = x; } });
    assert.strictEqual(await p, 'DARI_JARINGAN');
});

test('install/activate: halaman offline disiapkan, cache lama dibuang, klaim klien', async () => {
    const b = boot(); b.handlers.install(b.ev()); b.handlers.activate(b.ev()); await b.flush();
    assert.ok(b.log.skip && b.log.claimed);
});

test('server.js: sw.js & manifest dilayani tanpa cache dan dengan scope /', () => {
    const s = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert.match(s, /sw\.js.*no-cache|no-cache[\s\S]{0,200}sw\.js/);
    assert.match(s, /Service-Worker-Allowed/); assert.match(s, /application\/manifest\+json/);
    const m = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'manifest.webmanifest'), 'utf8'));
    assert.strictEqual(m.display, 'standalone'); assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
    for (const i of m.icons) assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', i.src)), i.src);
});

test('semua halaman memuat manifest + pwa.js (kecuali offline.html yang mandiri)', () => {
    const dir = path.join(__dirname, '..', 'public');
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.html') && x !== 'offline.html')) {
        const h = fs.readFileSync(path.join(dir, f), 'utf8');
        assert.ok(h.includes('/manifest.webmanifest') && h.includes('/pwa.js'), f);
        assert.ok(!/<script src="\/pwa\.js" defer>/.test(h), f + ': pwa.js tidak boleh defer (Pengaturan membacanya saat inline script jalan)');
    }
});
