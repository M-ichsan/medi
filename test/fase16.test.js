'use strict';
// Fase 16: masukan pengguna, pencarian akun (urutan + limit), halaman legal statis.
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');

const fake = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
const chain = (value) => { const p = Promise.resolve(value); ['select', 'lean', 'sort', 'limit'].forEach((m) => { p[m] = () => p; }); return p; };

const db = { users: [], feedback: [], saved: [] };
const matches = (u, f) => {
    if (!f || !f.username) return true;
    const cond = f.username;
    if (cond.$regex !== undefined && !new RegExp(cond.$regex, cond.$options).test(u.username)) return false;
    if (cond.$nin && cond.$nin.includes(u.username)) return false;
    return true;
};
fake('User', {
    find: (f) => {
        if (f && f.blocked) return chain([]);                                  // daftar orang yang memblokir viewer
        const rows = db.users.filter((u) => matches(u, f));
        const p = chain(rows); p.limit = (n) => chain(rows.slice(0, n)); return p;
    }
});
fake('Feedback', {
    countDocuments: async () => db.feedback.length,
    create: async (d) => { db.feedback.push(d); },
    find: (f) => chain(db.feedback.filter((x) => x.status === f.status).reverse()),
    updateOne: async (f) => { const d = db.feedback.find((x) => x._id === f._id); if (d) d.status = 'done'; return { matchedCount: d ? 1 : 0 }; }
});
fake('lib/moderation', { ...require('../lib/moderation'), getRestrictedUsernames: async () => ['dibanned'] });

const feedbackLib = require('../lib/feedback');
const users = require('../routes/users');
const admin = require('../routes/admin');
const last = (router, method, p) => { const r = router.routes.find((x) => x.method === method && x.path === p); assert.ok(r, `${method} ${p}`); return r.handlers[r.handlers.length - 1]; };
const mkRes = () => ({ code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });
const reqOf = (user, extra = {}) => ({ user: { username: user, friends: [], blocked: [] }, body: {}, query: {}, params: {}, get: () => 'UA/1', ...extra });

test('parseFeedback: panjang minimal/maksimal, jenis tak dikenal jadi saran, halaman dibersihkan', () => {
    assert.ok(feedbackLib.parseFeedback({ text: 'hi' }).error);
    assert.ok(feedbackLib.parseFeedback({ text: 'x'.repeat(1001) }).error);
    assert.ok(feedbackLib.parseFeedback(null).error);
    const ok = feedbackLib.parseFeedback({ kind: 'hack', text: '  tombol ini macet  ', page: 'home.html?<script>' });
    assert.strictEqual(ok.value.kind, 'saran'); assert.strictEqual(ok.value.text, 'tombol ini macet'); assert.doesNotMatch(ok.value.page, /[<>?]/);
    assert.strictEqual(feedbackLib.parseFeedback({ kind: 'bug', text: 'ada bug nih' }).value.kind, 'bug');
});

test('POST /feedback: tersimpan dengan username & user-agent; batas harian -> 429', async () => {
    db.feedback.length = 0;
    const h = last(users, 'POST', '/feedback');
    let res = mkRes();
    await h(reqOf('ani', { body: { kind: 'bug', text: 'chat suka lambat', page: 'chat.html' } }), res);
    assert.strictEqual(res.code, 200); assert.deepStrictEqual(res.body, { success: true });
    assert.deepStrictEqual([db.feedback[0].username, db.feedback[0].kind, db.feedback[0].userAgent, db.feedback[0].status], ['ani', 'bug', 'UA/1', 'open']);
    res = mkRes(); await h(reqOf('ani', { body: { text: 'a' } }), res); assert.strictEqual(res.code, 400);
    while (db.feedback.length < feedbackLib.DAILY_LIMIT) db.feedback.push({ status: 'open' });
    res = mkRes(); await h(reqOf('ani', { body: { text: 'masukan lagi ya' } }), res); assert.strictEqual(res.code, 429);
});

test('admin feedback: daftar per status & tandai selesai (hanya lewat guard admin)', async () => {
    db.feedback.length = 0;
    db.feedback.push({ _id: 'f1', username: 'ani', kind: 'saran', text: 'bagus', page: '', status: 'open', createdAt: new Date() }, { _id: 'f2', username: 'budi', kind: 'bug', text: 'oke', page: '', status: 'done', createdAt: new Date() });
    let res = mkRes(); await last(admin, 'GET', '/admin/feedback')(reqOf('boss'), res);
    assert.deepStrictEqual(res.body.map((x) => x.id), ['f1']);
    res = mkRes(); await last(admin, 'GET', '/admin/feedback')(reqOf('boss', { query: { status: 'done' } }), res);
    assert.deepStrictEqual(res.body.map((x) => x.id), ['f2']);
    res = mkRes(); await last(admin, 'POST', '/admin/feedback/:feedbackId/done')(reqOf('boss', { params: { feedbackId: 'f1' } }), res);
    assert.strictEqual(res.code, 200); assert.strictEqual(db.feedback[0].status, 'done');
    res = mkRes(); await last(admin, 'POST', '/admin/feedback/:feedbackId/done')(reqOf('boss', { params: { feedbackId: 'zzz' } }), res);
    assert.strictEqual(res.code, 404);
    const { requireAdmin } = require('../lib/admin');
    admin.routes.filter((r) => r.path.startsWith('/admin/feedback')).forEach((r) => assert.ok(r.handlers.includes(requireAdmin), r.path));
});

test('/search: persis > awalan > mengandung, limit, penanda teman/diri, akun diblokir/terbatas disembunyikan', async () => {
    db.users = ['rina', 'karina', 'rinaldi', 'marina88', 'dibanned_rina', 'dibanned', 'rin', 'blokirku_rina'].map((username) => ({ username, profilePic: '', bio: 'b-' + username }));
    const h = last(users, 'GET', '/search');
    const run = async (q, extra = {}, me = { username: 'saya', friends: ['rinaldi'], blocked: ['blokirku_rina'] }) => {
        const res = mkRes(); await h({ user: me, query: { q, ...extra }, body: {}, params: {}, get: () => '' }, res); return res.body;
    };
    let r = await run('rina');
    assert.deepStrictEqual(r.map((u) => u.username), ['rina', 'rinaldi', 'karina', 'marina88', 'dibanned_rina']);   // 'dibanned' persis bukan 'rina'; 'dibanned_rina' tetap ada (hanya yang persis di daftar terbatas disembunyikan)
    assert.strictEqual(r.find((u) => u.username === 'rinaldi').isFriend, true);
    assert.strictEqual(r.find((u) => u.username === 'rina').isFriend, false);
    r = await run('rina', { limit: '2' }); assert.strictEqual(r.length, 2); assert.strictEqual(r[0].username, 'rina');
    r = await run('rina', { limit: '999' }); assert.ok(r.length <= 30);
    r = await run('dibanned'); assert.ok(!r.some((u) => u.username === 'dibanned'));
    r = await run('rin', {}, { username: 'rin', friends: [], blocked: [] }); assert.strictEqual(r.find((u) => u.username === 'rin').isMe, true);
    assert.deepStrictEqual(await run('x'.repeat(31)), []);
    assert.ok(!(await run('rina')).some((u) => u.username === 'blokirku_rina'));
});

test('halaman legal: ada, saling tertaut, dan jujur soal data (tanpa klaim E2E)', () => {
    const pub = path.join(__dirname, '..', 'public');
    const read = (f) => fs.readFileSync(path.join(pub, f), 'utf8');
    for (const f of ['terms.html', 'privacy.html', 'contact.html', 'legal.css']) assert.ok(fs.existsSync(path.join(pub, f)), f);
    for (const f of ['terms.html', 'privacy.html', 'contact.html']) {
        const h = read(f);
        assert.match(h, /href="\/terms\.html"/); assert.match(h, /href="\/privacy\.html"/); assert.match(h, /href="\/contact\.html"/);
        assert.match(h, /theme-init\.js/);
    }
    const priv = read('privacy.html');
    assert.match(priv, /tidak dienkripsi end-to-end/); assert.match(priv, /90 hari/); assert.match(priv, /Cloudinary/); assert.match(priv, /Turnstile/);
    assert.match(read('terms.html'), /banding/i);
    assert.match(read('index.html'), /href="\/terms\.html"/);
});
