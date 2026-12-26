'use strict';
// Fase 18: pratinjau link (anti-SSRF, parser metadata, cache, penyaji gambar).
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const dns = require('node:dns');

const fake = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
const chain = (value) => { const p = Promise.resolve(value); ['select', 'lean', 'sort', 'limit'].forEach((m) => { p[m] = () => p; }); return p; };
const lp = require('../lib/link-preview');

test('parseUrl: menolak alamat internal, skema aneh, kredensial, port non-standar', () => {
    const no = ['http://127.0.0.1/', 'http://localhost/', 'http://169.254.169.254/latest/meta-data', 'https://[::1]/', 'http://10.1.2.3/', 'http://192.168.0.1/', 'http://172.16.5.5/', 'http://100.64.0.1/',
        'http://[::ffff:127.0.0.1]/', 'http://[fe80::1]/', 'http://[fd00::1]/', 'http://2130706433/', 'http://0x7f.1/', 'http://0.0.0.0/', 'ftp://example.com/', 'file:///etc/passwd', 'javascript:alert(1)',
        'https://user:pw@example.com/', 'https://example.com:8080/', 'https://example.com:22/', 'http://intranet/', 'http://printer.local/', 'http://db.internal/', 'http://x.localhost/', '', 'bukan url', 'https://' + 'a'.repeat(2100) + '.com'];
    no.forEach((u) => assert.strictEqual(lp.parseUrl(u), null, u));
    ['https://example.com/a?b=1#frag', 'http://example.com/', 'https://sub.example.co.id:443/x', 'http://8.8.8.8/'].forEach((u) => assert.ok(lp.parseUrl(u), u));
    assert.strictEqual(lp.parseUrl('https://example.com/a#frag').hash, '');
    assert.strictEqual(lp.parseUrl(5), null); assert.strictEqual(lp.parseUrl(null), null);
});

test('isPublicIp', () => {
    ['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:4700:4700::1111'].forEach((ip) => assert.strictEqual(lp.isPublicIp(ip), true, ip));
    ['127.0.0.1', '10.0.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.100.100.100', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fc00::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1', 'nope', '']
        .forEach((ip) => assert.strictEqual(lp.isPublicIp(ip), false, ip));
});

test('safeLookup: hanya alamat publik yang lolos (DNS ke IP privat = diblokir)', async () => {
    const orig = dns.lookup; const run = (host, opts) => new Promise((res) => lp.safeLookup(host, opts, (err, a, f) => res({ err, a, f })));
    try {
        dns.lookup = (h, o, cb) => cb(null, [{ address: '10.0.0.7', family: 4 }]);
        let r = await run('evil.example'); assert.strictEqual(r.err.code, 'EBLOCKED');
        dns.lookup = (h, o, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }, { address: '93.184.216.34', family: 4 }]);
        r = await run('mixed.example'); assert.strictEqual(r.a, '93.184.216.34');
        r = await run('mixed.example', { all: true }); assert.deepStrictEqual(r.a, [{ address: '93.184.216.34', family: 4 }]);
        dns.lookup = (h, o, cb) => cb(new Error('ENOTFOUND'));
        r = await run('tidak-ada.example'); assert.ok(r.err);
    } finally { dns.lookup = orig; }
});

test('fetchLimited: tujuan internal ditolak sebelum menyambung', async () => {
    for (const u of ['http://127.0.0.1:80/', 'http://169.254.169.254/', 'http://localhost/']) {
        await assert.rejects(() => lp.fetchLimited(u, { maxBytes: 1000, accept: '*/*', types: ['text/html'] }), (e) => e.code === 'EBADURL', u);
    }
});

test('IMAGE_TYPES: SVG tidak boleh (bisa membawa skrip)', () => {
    assert.ok(!lp.IMAGE_TYPES.some((t) => /svg/.test(t)));
    assert.ok(lp.IMAGE_TYPES.includes('image/png'));
});

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<title>Judul &amp; Biasa</title>
<meta property="og:title" content="Berita &quot;Besar&quot; Hari Ini">
<meta property="og:description" content="Deskripsi\n panjang &#39;ya&#39; &amp; seru">
<meta property="og:site_name" content="Warta">
<meta property="og:image" content="/img/cover.jpg">
<link rel="icon" href="//cdn.example.com/f.png">
</head><body>x</body></html>`;

test('extractMeta: og tags, entitas, URL relatif jadi absolut, ikon', () => {
    const m = lp.extractMeta(PAGE, 'https://warta.example/berita/1');
    assert.strictEqual(m.title, 'Berita "Besar" Hari Ini');
    assert.strictEqual(m.description, "Deskripsi panjang 'ya' & seru");
    assert.strictEqual(m.siteName, 'Warta');
    assert.strictEqual(m.image, 'https://warta.example/img/cover.jpg');
    assert.strictEqual(m.icon, 'https://cdn.example.com/f.png');
});

test('extractMeta: cadangan <title>, favicon.ico, nama situs = host; skema berbahaya dibuang; karakter kontrol/bidi dibersihkan', () => {
    const m = lp.extractMeta('<head><title>Halo</title><meta property="og:image" content="javascript:alert(1)"></head>', 'https://www.contoh.id/x');
    assert.strictEqual(m.title, 'Halo'); assert.strictEqual(m.image, ''); assert.strictEqual(m.icon, 'https://www.contoh.id/favicon.ico'); assert.strictEqual(m.siteName, 'contoh.id');
    const m2 = lp.extractMeta('<head><meta property="og:title" content="a‮evil\u0000b​c"><meta property="og:image" content="data:image/png;base64,AAAA"></head>', 'https://x.id/');
    assert.strictEqual(m2.title, 'a evil b c'); assert.strictEqual(m2.image, '');
    assert.strictEqual(lp.extractMeta('<head><meta property="og:title" content="' + 'z'.repeat(500) + '"></head>', 'https://x.id/').title.length, 140);
});

test('buildPreview: sukses, gagal (tetap mengembalikan host), URL buruk', async () => {
    const orig = lp.deps.fetchLimited;
    try {
        lp.deps.fetchLimited = async (u) => ({ url: u, status: 200, type: 'text/html', body: Buffer.from(PAGE) });
        const ok = await lp.buildPreview('https://warta.example/berita/1#x');
        assert.strictEqual(ok.ok, true); assert.strictEqual(ok.host, 'warta.example'); assert.ok(lp.isKey(ok.key)); assert.strictEqual(ok.url, 'https://warta.example/berita/1');
        lp.deps.fetchLimited = async () => { throw Object.assign(new Error('x'), { code: 'ESTATUS' }); };
        const bad = await lp.buildPreview('https://www.mati.example/');
        assert.strictEqual(bad.ok, false); assert.strictEqual(bad.host, 'mati.example');
        assert.strictEqual((await lp.buildPreview('http://127.0.0.1/')).ok, false);
    } finally { lp.deps.fetchLimited = orig; }
});

// ---------- route ----------
const store = new Map(); let findCalls = 0;
fake('LinkPreview', {
    findOne: (f) => { findCalls++; const d = store.get(f.key); const alive = d && d.expiresAt > new Date() && (f.ok === undefined || d.ok === f.ok); return chain(alive ? { ...d } : null); },
    findOneAndUpdate: async (f, u) => { store.set(f.key, { ...(store.get(f.key) || {}), ...u.$set }); }
});
const links = require('../routes/links');
const handler = (p) => { const r = links.routes.find((x) => x.method === 'GET' && x.path === p); assert.ok(r, p); return r.handlers[r.handlers.length - 1]; };
const mkRes = () => ({ code: 200, body: null, headers: {}, ended: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, set(h, v) { if (typeof h === 'object') Object.assign(this.headers, h); else this.headers[h] = v; return this; }, end(b) { this.ended = b === undefined ? true : b; return this; } });
let fetches = 0;
const origFetch = lp.deps.fetchLimited;
const stubPage = () => { lp.deps.fetchLimited = async (u) => { fetches++; return { url: u, status: 200, type: 'text/html', body: Buffer.from(PAGE) }; }; };
const reset = () => { store.clear(); fetches = 0; stubPage(); };

test('GET /link-preview: url buruk / internal -> 400 tanpa menghubungi siapa pun', async () => {
    reset();
    for (const url of [undefined, '', 'ftp://x.com', 'http://127.0.0.1/', 'http://169.254.169.254/', ['a']]) {
        const res = mkRes(); await handler('/link-preview')({ query: { url }, user: { username: 'a' } }, res);
        assert.strictEqual(res.code, 400, String(url));
    }
    assert.strictEqual(fetches, 0);
});

test('GET /link-preview: sukses, gambar & logo lewat penyaji kita (bukan hotlink), hasil di-cache', async () => {
    reset();
    const res = mkRes(); await handler('/link-preview')({ query: { url: 'https://warta.example/berita/1' }, user: { username: 'a' } }, res);
    assert.strictEqual(res.code, 200); assert.strictEqual(res.body.ok, true); assert.strictEqual(res.body.title, 'Berita "Besar" Hari Ini');
    assert.match(res.body.image, /^\/api\/link-preview\/img\/[a-f0-9]{24}\/image$/); assert.match(res.body.icon, /\/icon$/);
    assert.doesNotMatch(JSON.stringify(res.body), /warta\.example\/img|cdn\.example/);          // URL asal gambar tidak dibocorkan ke browser
    const res2 = mkRes(); await handler('/link-preview')({ query: { url: 'https://warta.example/berita/1#lain' }, user: { username: 'b' } }, res2);
    assert.strictEqual(fetches, 1); assert.deepStrictEqual(res2.body, res.body);
});

test('GET /link-preview: situs gagal dibuka -> ok:false tapi kartu minimal tetap bisa tampil (di-cache lebih singkat)', async () => {
    reset(); lp.deps.fetchLimited = async () => { fetches++; throw Object.assign(new Error('403'), { code: 'ESTATUS' }); };
    const res = mkRes(); await handler('/link-preview')({ query: { url: 'https://www.blokir.example/x' }, user: { username: 'a' } }, res);
    assert.strictEqual(res.code, 200); assert.strictEqual(res.body.ok, false); assert.strictEqual(res.body.host, 'blokir.example'); assert.strictEqual(res.body.image, '');
    const doc = [...store.values()][0]; assert.ok(doc.expiresAt - Date.now() < 7 * 3600 * 1000);
    await handler('/link-preview')({ query: { url: 'https://www.blokir.example/x' }, user: { username: 'a' } }, mkRes());
    assert.strictEqual(fetches, 1);
});

test('GET /link-preview: permintaan serentak untuk link sama digabung (satu pengambilan)', async () => {
    reset(); lp.deps.fetchLimited = async (u) => { fetches++; await new Promise((r) => setTimeout(r, 30)); return { url: u, status: 200, type: 'text/html', body: Buffer.from(PAGE) }; };
    const rs = [mkRes(), mkRes(), mkRes()];
    await Promise.all(rs.map((r) => handler('/link-preview')({ query: { url: 'https://warta.example/sama' }, user: { username: 'a' } }, r)));
    assert.strictEqual(fetches, 1); rs.forEach((r) => assert.strictEqual(r.code, 200));
});

test('GET /link-preview/img: key/kind tidak valid -> 404; belum ada di cache -> 404', async () => {
    reset();
    for (const [key, kind] of [['xyz', 'image'], ['a'.repeat(24), 'script'], ['A'.repeat(24), 'image'], ['../../etc', 'image']]) {
        const res = mkRes(); await handler('/link-preview/img/:key/:kind')({ params: { key, kind }, user: { username: 'a' } }, res); assert.strictEqual(res.code, 404);
    }
    const res = mkRes(); await handler('/link-preview/img/:key/:kind')({ params: { key: 'b'.repeat(24), kind: 'image' }, user: { username: 'a' } }, res); assert.strictEqual(res.code, 404);
});

test('GET /link-preview/img: menyajikan gambar dengan header pengaman; gagal ambil -> 404; hanya URL yang tersimpan di cache yang diambil', async () => {
    reset();
    const pv = mkRes(); await handler('/link-preview')({ query: { url: 'https://warta.example/gambar' }, user: { username: 'a' } }, pv);
    const key = pv.body.image.split('/')[4];
    const asked = []; const orig = lp.deps.fetchLimited;
    lp.deps.fetchLimited = async (u, o) => { asked.push([u, o.maxBytes]); return { url: u, status: 200, type: 'image/jpeg', body: Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]) }; };
    try {
        const res = mkRes(); await handler('/link-preview/img/:key/:kind')({ params: { key, kind: 'image' }, user: { username: 'a' } }, res);
        assert.strictEqual(res.code, 200); assert.strictEqual(res.headers['Content-Type'], 'image/jpeg');
        assert.strictEqual(res.headers['X-Content-Type-Options'], 'nosniff'); assert.match(res.headers['Content-Security-Policy'], /sandbox/);
        assert.deepStrictEqual(asked[0][0], 'https://warta.example/img/cover.jpg');
        const again = mkRes(); await handler('/link-preview/img/:key/:kind')({ params: { key, kind: 'image' }, user: { username: 'b' } }, again);
        assert.strictEqual(asked.length, 1);                                                      // dari cache memori
        lp.deps.fetchLimited = async () => { throw new Error('mati'); };
        const ic = mkRes(); await handler('/link-preview/img/:key/:kind')({ params: { key, kind: 'icon' }, user: { username: 'a' } }, ic); assert.strictEqual(ic.code, 404);
    } finally { lp.deps.fetchLimited = orig; }
});

test.after(() => { lp.deps.fetchLimited = origFetch; });
