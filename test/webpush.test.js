'use strict';
// Web Push tanpa dependency: enkripsi RFC 8291 (vektor resmi), VAPID, validasi endpoint, kirim & bersihkan langganan, route /api/push.
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const path = require('node:path');

const fake = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
const wp = require('../lib/webpush');
const { b64u, unb64u } = wp;

// ---- penerima (sisi browser) ditulis terpisah untuk memeriksa hasil enkripsi ----
function decrypt(body, uaPrivB64, uaPubB64, authB64) {
    const salt = body.subarray(0, 16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), data = body.subarray(21 + idlen);
    const ecdh = crypto.createECDH('prime256v1'); ecdh.setPrivateKey(unb64u(uaPrivB64));
    const shared = ecdh.computeSecret(asPub);
    const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, unb64u(authB64), Buffer.concat([Buffer.from('WebPush: info\0'), unb64u(uaPubB64), asPub]), 32));
    const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(data.subarray(data.length - 16));
    const plain = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
    assert.strictEqual(plain[plain.length - 1], 2);
    return plain.subarray(0, plain.length - 1).toString();
}
const browser = () => { const e = crypto.createECDH('prime256v1'); e.generateKeys(); return { priv: b64u(e.getPrivateKey()), pub: b64u(e.getPublicKey()), auth: b64u(crypto.randomBytes(16)) }; };

test('enkripsi: cocok dengan vektor uji resmi RFC 8291 bagian 5', () => {
    const out = wp.encrypt('When I grow up, I want to be a watermelon',
        'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg',
        { salt: unb64u('DGv6ra1nlYgDCS1FRnbzlw'), ephemeral: unb64u('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') });
    assert.strictEqual(b64u(out), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('enkripsi: bisa didekripsi penerima, tiap pesan salt & kunci sementara berbeda, payload terlalu besar ditolak', () => {
    const b = browser(); const msg = JSON.stringify({ title: 'MEDI', body: 'halo ✓ dunia' });
    const a = wp.encrypt(msg, b.pub, b.auth), c = wp.encrypt(msg, b.pub, b.auth);
    assert.strictEqual(decrypt(a, b.priv, b.pub, b.auth), msg);
    assert.notDeepStrictEqual(a, c);
    assert.throws(() => wp.encrypt('x'.repeat(4000), b.pub, b.auth), /terlalu besar/);
});

test('validEndpoint: hanya layanan push resmi, https, tanpa userinfo/port aneh', () => {
    for (const ok of ['https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/abc', 'https://web.push.apple.com/QWER', 'https://wns2-par02p.notify.windows.com/w/?token=x', 'https://fcm.googleapis.com:443/x']) assert.ok(wp.validEndpoint(ok), ok);
    for (const bad of ['http://fcm.googleapis.com/x', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://user:pw@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://127.0.0.1/x', 'https://localhost/x', 'ftp://fcm.googleapis.com/x', '', null, 42, 'https://fcm.googleapis.com/' + 'a'.repeat(800)]) assert.ok(!wp.validEndpoint(bad), String(bad));
});

test('validKeys: p256dh 65 byte diawali 0x04, auth 16 byte', () => {
    const b = browser(); assert.ok(wp.validKeys(b.pub, b.auth));
    assert.ok(!wp.validKeys(b.auth, b.auth)); assert.ok(!wp.validKeys(b.pub, b.pub)); assert.ok(!wp.validKeys('', '')); assert.ok(!wp.validKeys(undefined, undefined));
    assert.ok(!wp.validKeys(b64u(Buffer.concat([Buffer.from([3]), crypto.randomBytes(64)])), b.auth));
});

test('VAPID: JWT ES256 sah dengan kunci publik, aud = asal endpoint, exp <= 12 jam, kunci bisa dimuat ulang', () => {
    const k = wp.makeKeys(); const keys = wp.loadKeys(k.publicKey, k.privateKey);
    const jwt = wp.jwtFor('https://fcm.googleapis.com/fcm/send/abc', keys, 1_800_000_000_000);
    const [h, c, s] = jwt.split('.');
    assert.deepStrictEqual(JSON.parse(unb64u(h).toString()), { typ: 'JWT', alg: 'ES256' });
    const claims = JSON.parse(unb64u(c).toString());
    assert.strictEqual(claims.aud, 'https://fcm.googleapis.com'); assert.strictEqual(claims.exp, 1_800_000_000 + 12 * 3600); assert.match(claims.sub, /^(https:|mailto:)/);
    const pubBuf = unb64u(k.publicKey);
    const pubKey = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(pubBuf.subarray(1, 33)), y: b64u(pubBuf.subarray(33)) }, format: 'jwk' });
    assert.ok(crypto.verify('sha256', Buffer.from(h + '.' + c), { key: pubKey, dsaEncoding: 'ieee-p1363' }, unb64u(s)));
    assert.strictEqual(unb64u(s).length, 64);
    assert.throws(() => wp.loadKeys('abc', 'def'), /VAPID/);
});

// ---- kirim ----
const mkModels = (subs) => {
    const log = { deleted: [], updated: [], inc: [] };
    const PushSub = {
        find: () => ({ limit: () => ({ lean: async () => subs }) }),
        deleteMany: async (q) => { log.deleted.push(q); }, updateMany: async (q, u) => { (u.$inc ? log.inc : log.updated).push(q); }
    };
    const store = new Map();
    const ServerKey = {
        findOne: () => ({ lean: async () => store.get('vapid') || null }),
        updateOne: async (q, u) => { if (!store.has('vapid')) store.set('vapid', u.$setOnInsert); }
    };
    return { models: () => ({ PushSub, ServerKey }), log, store };
};
const withDeps = async (patch, fn) => { const old = { ...wp.deps }; Object.assign(wp.deps, patch); wp._reset(); try { await fn(); } finally { Object.assign(wp.deps, old); wp._reset(); } };

test('getKeys: dibuat sekali lalu dipakai ulang dari DB; env menimpa', async () => {
    const m = mkModels([]);
    await withDeps({ models: m.models }, async () => {
        const a = await wp.publicKey(); wp._reset(); const b = await wp.publicKey();
        assert.strictEqual(a, b); assert.strictEqual(unb64u(a).length, 65); assert.ok(m.store.has('vapid'));
    });
    const k = wp.makeKeys();
    process.env.VAPID_PUBLIC_KEY = k.publicKey; process.env.VAPID_PRIVATE_KEY = k.privateKey;
    try { await withDeps({ models: () => { throw new Error('tidak boleh menyentuh DB'); } }, async () => assert.strictEqual(await wp.publicKey(), k.publicKey)); }
    finally { delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY; }
});

test('sendToUser: header benar, isi terdekripsi, 410 dihapus, 500 dihitung gagal, 201 ditandai sukses', async () => {
    const b1 = browser(), b2 = browser(), b3 = browser();
    const subs = [
        { _id: 1, endpoint: 'https://fcm.googleapis.com/fcm/send/ok', p256dh: b1.pub, auth: b1.auth },
        { _id: 2, endpoint: 'https://updates.push.services.mozilla.com/gone', p256dh: b2.pub, auth: b2.auth },
        { _id: 3, endpoint: 'https://web.push.apple.com/err', p256dh: b3.pub, auth: b3.auth },
        { _id: 4, endpoint: 'https://evil.example/ssrf', p256dh: b3.pub, auth: b3.auth }
    ];
    const m = mkModels(subs); const seen = [];
    const fetchFake = async (url, init) => {
        seen.push({ url, init });
        return { status: /ok$/.test(url) ? 201 : /gone$/.test(url) ? 410 : 500 };
    };
    await withDeps({ models: m.models, ready: () => true, fetch: fetchFake }, async () => {
        const r = await wp.sendToUser('ani', { title: 'MEDI', body: 'tes' }, { urgency: 'high' });
        assert.strictEqual(r.sent, 1);
        assert.ok(!seen.some((x) => /evil/.test(x.url)), 'endpoint tidak sah tidak boleh dihubungi');
        const ok = seen.find((x) => /ok$/.test(x.url)).init;
        assert.strictEqual(ok.method, 'POST'); assert.strictEqual(ok.headers['Content-Encoding'], 'aes128gcm'); assert.strictEqual(ok.headers.Urgency, 'high'); assert.strictEqual(ok.headers.TTL, '86400');
        assert.match(ok.headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/);
        assert.strictEqual(JSON.parse(decrypt(ok.body, b1.priv, b1.pub, b1.auth)).body, 'tes');
        const delIds = m.log.deleted.flatMap((q) => q._id && q._id.$in || []);
        assert.ok(delIds.includes(2) && delIds.includes(4), 'langganan mati & tidak sah dibuang');   // 4: endpoint tidak sah -> "gone"
        assert.ok(m.log.updated.some((q) => q._id.$in.includes(1)));
        assert.ok(m.log.inc.some((q) => q._id.$in.includes(3)));
    });
});

test('sendToUser: tanpa DB siap / tanpa langganan / error tidak melempar', async () => {
    await withDeps({ ready: () => false }, async () => assert.deepStrictEqual(await wp.sendToUser('ani', {}), { sent: 0 }));
    await withDeps({ ready: () => true, models: () => mkModels([]).models() }, async () => assert.deepStrictEqual(await wp.sendToUser('ani', {}), { sent: 0 }));
    await withDeps({ ready: () => true, models: () => { throw new Error('boom'); } }, async () => assert.deepStrictEqual(await wp.sendToUser('ani', {}), { sent: 0 }));
});

test('payloadFor: DM tanpa isi pesan, URL tujuan benar & ter-encode, teks dipangkas', () => {
    const dm = wp.payloadFor({ type: 'DM', from: 'budi', to: 'ani' });
    assert.strictEqual(dm.body, '@budi mengirim pesan baru'); assert.strictEqual(dm.url, '/chat.html?user=budi');
    const like = wp.payloadFor({ type: 'LIKE', from: 'budi', to: 'ani', message: 'menyukai postinganmu!', postId: 'abc123' });
    assert.strictEqual(like.url, '/profile.html?user=ani&post=abc123'); assert.strictEqual(like.body, '@budi menyukai postinganmu!');
    const cm = wp.payloadFor({ type: 'COMMENT', from: 'budi', to: 'ani', message: 'berkomentar', excerpt: 'x'.repeat(300), postId: 'p' });
    assert.ok(cm.body.length <= 200);
    assert.strictEqual(wp.payloadFor({ type: 'RELATION_REQUEST', from: 'budi', to: 'ani' }).url, '/settings.html#sec-hubungan');
    assert.strictEqual(wp.payloadFor({ type: 'FRIEND_REQUEST', from: 'bu di', to: 'ani' }).url, '/profile.html?user=bu%20di');
});

// ---- route /api/push ----
const subs = new Map();
fake('PushSub', {
    updateOne: async (q, u) => { subs.set(q.endpoint, { endpoint: q.endpoint, ...u.$set }); },
    find: (q) => { const rows = [...subs.values()].filter((s) => s.username === q.username).map((s, i) => ({ _id: s.endpoint, ...s })); const p = Promise.resolve(rows); p.sort = () => p; p.select = () => p; p.lean = () => p; return p; },
    deleteMany: async (q) => { (q._id.$in || []).forEach((id) => subs.delete(id)); },
    deleteOne: async (q) => { const s = subs.get(q.endpoint); if (s && s.username === q.username) subs.delete(q.endpoint); },
    countDocuments: async (q) => [...subs.values()].filter((s) => s.username === q.username).length
});
fake('lib/auth', { requireAuth: function requireAuth() {}, VIEWER_FIELDS: '' });
fake('lib/security', { limiters: new Proxy({}, { get: () => function lim() {} }) });
delete require.cache[require.resolve('../routes/push')];
const router = require('../routes/push');
const H = (m, p) => router.routes.find((r) => r.method === m && r.path === p).handlers.slice(-1)[0];
const run = async (m, p, user, body) => {
    const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await H(m, p)({ user: { username: user }, body, get: () => 'TestUA/1.0' }, res); return res;
};

test('route subscribe: menolak endpoint/kunci tidak sah, menerima yang sah, memindahkan perangkat ke akun yang login', async () => {
    subs.clear(); const b = browser();
    const good = { endpoint: 'https://fcm.googleapis.com/fcm/send/a1', keys: { p256dh: b.pub, auth: b.auth } };
    assert.strictEqual((await run('POST', '/push/subscribe', 'ani', { subscription: { endpoint: 'https://evil.example/x', keys: good.keys } })).code, 400);
    assert.strictEqual((await run('POST', '/push/subscribe', 'ani', { subscription: { endpoint: good.endpoint, keys: { p256dh: 'x', auth: 'y' } } })).code, 400);
    assert.strictEqual((await run('POST', '/push/subscribe', 'ani', {})).code, 400);
    assert.strictEqual((await run('POST', '/push/subscribe', 'ani', { subscription: good })).body.success, true);
    assert.strictEqual(subs.get(good.endpoint).username, 'ani');
    await run('POST', '/push/subscribe', 'budi', { subscription: good });          // perangkat yang sama dipakai akun lain
    assert.strictEqual(subs.get(good.endpoint).username, 'budi');
});

test('route subscribe: maksimal 8 perangkat per akun (yang lama dibuang)', async () => {
    subs.clear(); const b = browser();
    for (let i = 0; i < 10; i++) await run('POST', '/push/subscribe', 'ani', { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/d' + i, keys: { p256dh: b.pub, auth: b.auth } } });
    assert.strictEqual([...subs.values()].filter((s) => s.username === 'ani').length, 8);
});

test('route unsubscribe: hanya milik sendiri; test: 409 bila belum ada perangkat', async () => {
    subs.clear(); const b = browser(); const ep = 'https://fcm.googleapis.com/fcm/send/u1';
    await run('POST', '/push/subscribe', 'ani', { subscription: { endpoint: ep, keys: { p256dh: b.pub, auth: b.auth } } });
    await run('POST', '/push/unsubscribe', 'budi', { endpoint: ep });
    assert.ok(subs.has(ep), 'akun lain tidak boleh menghapus');
    assert.strictEqual((await run('POST', '/push/unsubscribe', 'ani', { endpoint: 5 })).code, 400);
    await run('POST', '/push/unsubscribe', 'ani', { endpoint: ep });
    assert.ok(!subs.has(ep));
    assert.strictEqual((await run('POST', '/push/test', 'ani', {})).code, 409);
});
