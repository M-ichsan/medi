'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
require('./helpers/stubs');

const R = require('../lib/relations');
const fake = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
const chain = (value) => { const p = Promise.resolve(value); ['select', 'lean', 'sort', 'limit'].forEach((m) => { p[m] = () => p; }); return p; };

// ---------- lib ----------
test('lib: isType hanya jenis katalog', () => {
    for (const ok of ['dekat', 'bro', 'pasangan']) assert.ok(R.isType(ok));
    for (const bad of ['', 'x', 'constructor', '__proto__', 'toString', null, 5, {}, ['bro'], 'BRO']) assert.ok(!R.isType(bad), String(bad));
});
test('lib: canSee menurut visibility', () => {
    const c = (visibility, viewerIsFriend, viewer = 'v') => R.canSee({ viewer, owner: 'o', visibility, viewerIsFriend });
    assert.ok(c('everyone', false) && c(undefined, false) && c('aneh', false));
    assert.ok(!c('friends', false) && c('friends', true));
    assert.ok(!c('me', true));
    assert.ok(c('me', false, 'o'));
});
test('lib: announceText & isOid & kadaluarsa', () => {
    assert.strictEqual(R.announceText('pasangan', 'ani', 'budi'), '@ani dan @budi sekarang resmi jadi pasangan di Medi.');
    assert.strictEqual(R.announceText('x', 'a', 'b'), '');
    assert.ok(R.isOid('a'.repeat(24)) && !R.isOid('z'.repeat(24)) && !R.isOid({}) && !R.isOid('abc'));
    const d = R.expiryFrom(new Date(0)); assert.strictEqual(d.getTime(), R.PENDING_DAYS * 86400000);
    assert.ok(R.TYPES.pasangan.exclusive && !R.TYPES.bro.exclusive);
});

// ---------- route ----------
let seq = 0;
const rels = [];
const match = (doc, q) => Object.entries(q).every(([k, v]) => {
    if (k === '$or') return v.some((s) => match(doc, s));
    if (v && typeof v === 'object' && '$ne' in v) return String(doc[k]) !== String(v.$ne);
    return String(doc[k]) === String(v);
});
const Rel = {
    find: (q) => chain(rels.filter((d) => match(d, q)).map((d) => ({ ...d }))),
    findOne: (q) => chain((() => { const d = rels.find((x) => match(x, q)); return d ? { ...d } : null; })()),
    exists: async (q) => (rels.some((d) => match(d, q)) ? { _id: 1 } : null),
    create: async (doc) => {
        if (rels.some((d) => d.a === doc.a && d.b === doc.b && d.type === doc.type)) { const e = new Error('dup'); e.code = 11000; throw e; }
        const d = { _id: 'a'.repeat(23) + (seq++ % 10), createdAt: new Date(), acceptedAt: null, ...doc }; rels.push(d); return d;
    },
    updateOne: async (q, u) => { const d = rels.find((x) => match(x, q)); if (!d) return { modifiedCount: 0 }; Object.assign(d, u.$set); return { modifiedCount: 1 }; },
    deleteOne: async (q) => { const i = rels.findIndex((x) => match(x, q)); if (i < 0) return { deletedCount: 0 }; rels.splice(i, 1); return { deletedCount: 1 }; }
};
const users = new Map();
const U = (name, friends = [], extra = {}) => users.set(name, { username: name, friends, blocked: [], relationsVisibility: 'everyone', isPrivate: false, ...extra });
const posts = [], notifs = [];
fake('Relationship', Rel);
fake('User', {
    findOne: (q) => chain(users.get(q.username) ? { ...users.get(q.username) } : null),
    updateOne: async (q, u) => { Object.assign(users.get(q.username), u.$set); return {}; }
});
fake('Post', { create: async (d) => { posts.push(d); return d; } });
fake('lib/notify', { notify: async (io, n) => { notifs.push(n); } });
fake('lib/privacy', { checkAccess: async (viewer, name) => {
    const t = users.get(name); if (!t) return { ok: false, reason: 'NOT_FOUND' };
    if (viewer.username === name) return { ok: true, reason: 'SELF' };
    if ((viewer.blocked || []).includes(name) || (t.blocked || []).includes(viewer.username)) return { ok: false, reason: 'BLOCKED' };
    if (t.isPrivate && !t.friends.includes(viewer.username)) return { ok: false, reason: 'PRIVATE', target: t };
    return { ok: true, reason: 'OK', target: t };
} });
fake('lib/auth', { requireAuth: function requireAuth() {} });
fake('lib/security', { limiters: new Proxy({}, { get: () => function lim() {} }) });
const router = require('../routes/relations');
const h = (p, m = 'GET') => router.routes.find((r) => r.path === p && r.method === m).handlers.slice(-1)[0];
const mkRes = () => ({ code: 200, body: null, headers: {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, set(k, v) { this.headers[k] = v; return this; } });
const call = async (p, m, me, { body, params, query } = {}) => {
    const res = mkRes(); const req = { user: { ...users.get(me) }, body: body || {}, params: params || {}, query: query || {}, app: { get: () => ({}) } };
    await h(p, m)(req, res); return res;
};
const reset = () => { rels.length = 0; posts.length = 0; notifs.length = 0; users.clear(); seq = 0; };

test('route: semua endpoint pakai requireAuth', () => {
    for (const r of router.routes) assert.ok(r.handlers.some((x) => x.name === 'requireAuth'), r.method + ' ' + r.path);
});

test('request: validasi dasar', async () => {
    reset(); U('ani', ['budi']); U('budi', ['ani']); U('cici', []);
    const rq = (body, me = 'ani') => call('/relations/request', 'POST', me, { body });
    assert.strictEqual((await rq({ to: 'ani', type: 'bro' })).code, 400);          // diri sendiri
    assert.strictEqual((await rq({ to: 'budi', type: 'nikah' })).code, 400);
    assert.strictEqual((await rq({ to: 5, type: 'bro' })).code, 400);
    assert.strictEqual((await rq({ to: '<b>', type: 'bro' })).code, 400);
    assert.strictEqual((await rq({ to: 'hantu', type: 'bro' })).code, 404);
    assert.strictEqual((await rq({ to: 'cici', type: 'bro' })).code, 403);          // bukan teman
    assert.strictEqual(rels.length, 0);
    const ok = await rq({ to: 'budi', type: 'bro', announce: true });
    assert.strictEqual(ok.code, 200); assert.strictEqual(rels.length, 1);
    assert.strictEqual(rels[0].status, 'pending'); assert.strictEqual(rels[0].announce, true); assert.ok(rels[0].expiresAt instanceof Date);
    assert.strictEqual(notifs[0].to, 'budi'); assert.strictEqual(notifs[0].type, 'RELATION_REQUEST');
});

test('request: tidak bisa jika diblokir; duplikat dua arah ditolak; announce non-boolean dianggap false', async () => {
    reset(); U('ani', ['budi'], { blocked: ['budi'] }); U('budi', ['ani']);
    assert.strictEqual((await call('/relations/request', 'POST', 'ani', { body: { to: 'budi', type: 'bro' } })).code, 404);
    reset(); U('ani', ['budi']); U('budi', ['ani', 'cici'], { blocked: [] });
    assert.strictEqual((await call('/relations/request', 'POST', 'ani', { body: { to: 'budi', type: 'dekat', announce: 'yes' } })).code, 200);
    assert.strictEqual(rels[0].announce, false);
    assert.strictEqual((await call('/relations/request', 'POST', 'ani', { body: { to: 'budi', type: 'dekat' } })).code, 409);
    assert.strictEqual((await call('/relations/request', 'POST', 'budi', { body: { to: 'ani', type: 'dekat' } })).code, 409);   // arah sebaliknya
    assert.strictEqual((await call('/relations/request', 'POST', 'budi', { body: { to: 'ani', type: 'bro' } })).code, 200);        // jenis lain boleh
});

test('request: batas jumlah per jenis & pasangan eksklusif', async () => {
    reset(); U('ani', []);
    for (let i = 0; i < R.MAX_PER_TYPE; i++) { const n = 'tmn' + String(i).padStart(2, '0'); users.get('ani').friends.push(n); U(n, ['ani']); }
    U('lagi', ['ani']); users.get('ani').friends.push('lagi');
    for (let i = 0; i < R.MAX_PER_TYPE; i++) assert.strictEqual((await call('/relations/request', 'POST', 'ani', { body: { to: 'tmn' + String(i).padStart(2, '0'), type: 'bro' } })).code, 200, 'ke-' + i);
    assert.strictEqual((await call('/relations/request', 'POST', 'ani', { body: { to: 'lagi', type: 'bro' } })).code, 409);

    reset(); U('ani', ['budi', 'cici']); U('budi', ['ani']); U('cici', ['ani']);
    rels.push({ _id: 'b'.repeat(24), a: 'budi', b: 'cici', type: 'pasangan', status: 'accepted' });
    const r = await call('/relations/request', 'POST', 'ani', { body: { to: 'budi', type: 'pasangan' } });
    assert.strictEqual(r.code, 409); assert.match(r.body.error, /sudah punya/);
    const r2 = await call('/relations/request', 'POST', 'cici', { body: { to: 'ani', type: 'pasangan' } });
    assert.strictEqual(r2.code, 409);
});

test('accept: hanya penerima, id valid, anti-silang, putus pertemanan membatalkan', async () => {
    reset(); U('ani', ['budi']); U('budi', ['ani']); U('cici', ['ani']);
    await call('/relations/request', 'POST', 'ani', { body: { to: 'budi', type: 'bro' } });
    const id = String(rels[0]._id);
    assert.strictEqual((await call('/relations/:id/accept', 'POST', 'ani', { params: { id } })).code, 404);   // pengaju tidak bisa menerima sendiri
    assert.strictEqual((await call('/relations/:id/accept', 'POST', 'cici', { params: { id } })).code, 404);
    assert.strictEqual((await call('/relations/:id/accept', 'POST', 'budi', { params: { id: 'zzz' } })).code, 400);
    assert.strictEqual((await call('/relations/:id/accept', 'POST', 'budi', { params: { id: '{"$ne":1}' } })).code, 400);
    const ok = await call('/relations/:id/accept', 'POST', 'budi', { params: { id } });
    assert.strictEqual(ok.code, 200); assert.strictEqual(rels[0].status, 'accepted'); assert.strictEqual(rels[0].expiresAt, null);
    assert.ok(notifs.some((n) => n.type === 'RELATION_ACCEPT' && n.to === 'ani'));
    assert.strictEqual((await call('/relations/:id/accept', 'POST', 'budi', { params: { id } })).code, 404);  // sudah diproses

    reset(); U('ani', ['budi']); U('budi', ['ani']);
    await call('/relations/request', 'POST', 'ani', { body: { to: 'budi', type: 'dekat' } });
    users.get('budi').friends = [];                                                    // pertemanan putus sebelum diterima
    const r = await call('/relations/:id/accept', 'POST', 'budi', { params: { id: String(rels[0]._id) } });
    assert.strictEqual(r.code, 409); assert.strictEqual(rels.length, 0);
});

test('accept: pengumuman hanya jika KEDUA pihak setuju', async () => {
    const run = async (a, b) => {
        reset(); U('ani', ['budi']); U('budi', ['ani']);
        await call('/relations/request', 'POST', 'ani', { body: { to: 'budi', type: 'pasangan', announce: a } });
        const r = await call('/relations/:id/accept', 'POST', 'budi', { params: { id: String(rels[0]._id) }, body: { announce: b } });
        return { r, posts: posts.slice() };
    };
    let x = await run(true, true); assert.strictEqual(x.r.body.announced, true); assert.strictEqual(x.posts.length, 1);
    assert.strictEqual(x.posts[0].username, 'budi'); assert.strictEqual(x.posts[0].content, '@ani dan @budi sekarang resmi jadi pasangan di Medi.');
    x = await run(true, false); assert.strictEqual(x.r.body.announced, false); assert.strictEqual(x.posts.length, 0);
    x = await run(false, true); assert.strictEqual(x.r.body.announced, false); assert.strictEqual(x.posts.length, 0);
    x = await run(true, 'true'); assert.strictEqual(x.posts.length, 0);
});

test('accept: pasangan eksklusif dicek ulang saat menerima & permintaan silang', async () => {
    reset(); U('ani', ['budi', 'cici']); U('budi', ['ani']); U('cici', ['ani']);
    await call('/relations/request', 'POST', 'ani', { body: { to: 'budi', type: 'pasangan' } });
    await call('/relations/request', 'POST', 'ani', { body: { to: 'cici', type: 'pasangan' } });
    assert.strictEqual((await call('/relations/:id/accept', 'POST', 'budi', { params: { id: String(rels[0]._id) } })).code, 200);
    const r = await call('/relations/:id/accept', 'POST', 'cici', { params: { id: String(rels[1]._id) } });
    assert.strictEqual(r.code, 409); assert.strictEqual(rels[1].status, 'pending');
    // permintaan silang untuk label yang sudah diterima
    reset(); U('ani', ['budi']); U('budi', ['ani']);
    rels.push({ _id: '1'.repeat(24), a: 'ani', b: 'budi', type: 'bro', status: 'accepted' }, { _id: '2'.repeat(24), a: 'budi', b: 'ani', type: 'bro', status: 'pending' });
    const s = await call('/relations/:id/accept', 'POST', 'ani', { params: { id: '2'.repeat(24) } });
    assert.strictEqual(s.code, 409); assert.strictEqual(rels.length, 1);
});

test('decline & delete: izin per pihak', async () => {
    reset(); U('ani', ['budi']); U('budi', ['ani']); U('cici', []);
    await call('/relations/request', 'POST', 'ani', { body: { to: 'budi', type: 'bro' } });
    const id = String(rels[0]._id);
    assert.strictEqual((await call('/relations/:id/decline', 'POST', 'ani', { params: { id } })).code, 404);   // pengaju tidak "menolak"
    assert.strictEqual((await call('/relations/:id', 'DELETE', 'cici', { params: { id } })).code, 404);        // pihak luar
    assert.strictEqual((await call('/relations/:id', 'DELETE', 'ani', { params: { id } })).code, 200);         // pengaju membatalkan
    await call('/relations/request', 'POST', 'ani', { body: { to: 'budi', type: 'bro' } });
    assert.strictEqual((await call('/relations/:id/decline', 'POST', 'budi', { params: { id: String(rels[0]._id) } })).code, 200);
    assert.strictEqual(rels.length, 0);
    rels.push({ _id: '3'.repeat(24), a: 'ani', b: 'budi', type: 'dekat', status: 'accepted' });
    assert.strictEqual((await call('/relations/:id', 'DELETE', 'budi', { params: { id: '3'.repeat(24) } })).code, 200);  // penerima memutus
    assert.strictEqual((await call('/relations/:id', 'DELETE', 'budi', { params: { id: 'bukan' } })).code, 400);
});

test('visibility: hanya nilai valid', async () => {
    reset(); U('ani');
    for (const bad of [undefined, '', 'public', 'ME', 5, null, ['me']]) assert.strictEqual((await call('/relations/visibility', 'PUT', 'ani', { body: { value: bad } })).code, 400);
    for (const ok of ['everyone', 'friends', 'me']) { assert.strictEqual((await call('/relations/visibility', 'PUT', 'ani', { body: { value: ok } })).code, 200); assert.strictEqual(users.get('ani').relationsVisibility, ok); }
});

test('of: visibilitas, private, blokir, status antara aku dan dia', async () => {
    reset(); U('ani', ['budi', 'dedi']); U('budi', ['ani']); U('cici', []); U('dedi', ['ani']);
    rels.push({ _id: '4'.repeat(24), a: 'ani', b: 'budi', type: 'pasangan', status: 'accepted', acceptedAt: new Date() },
        { _id: '5'.repeat(24), a: 'ani', b: 'dedi', type: 'bro', status: 'pending' });
    const of = (me, name) => call('/relations/of/:username', 'GET', me, { params: { username: name } });
    let r = await of('cici', 'ani');                                   // publik
    assert.strictEqual(r.code, 200); assert.strictEqual(r.body.hidden, false);
    assert.deepStrictEqual(r.body.items.map((i) => [i.type, i.with]), [['pasangan', 'budi']]);   // pending tidak tampil
    assert.strictEqual(r.body.canRequest, false);
    users.get('ani').relationsVisibility = 'friends';
    r = await of('cici', 'ani'); assert.strictEqual(r.body.hidden, true); assert.deepStrictEqual(r.body.items, []);
    r = await of('budi', 'ani'); assert.strictEqual(r.body.hidden, false); assert.strictEqual(r.body.items.length, 1);
    users.get('ani').relationsVisibility = 'me';
    r = await of('budi', 'ani'); assert.strictEqual(r.body.hidden, true);
    r = await of('ani', 'ani'); assert.strictEqual(r.body.hidden, false); assert.strictEqual(r.body.items.length, 1);   // milik sendiri selalu
    users.get('ani').relationsVisibility = 'everyone';
    r = await of('dedi', 'ani'); assert.deepStrictEqual(r.body.mine.map((m) => [m.type, m.status, m.direction]), [['bro', 'pending', 'in']]); assert.strictEqual(r.body.canRequest, true);
    users.get('ani').isPrivate = true;
    r = await of('cici', 'ani'); assert.strictEqual(r.body.hidden, true); assert.deepStrictEqual(r.body.items, []);   // private + bukan teman
    users.get('ani').isPrivate = false; users.get('cici').blocked = ['ani'];
    assert.strictEqual((await of('cici', 'ani')).code, 404);
    assert.strictEqual((await of('ani', 'hantu')).code, 404);
    assert.strictEqual((await of('ani', '<x>')).code, 400);
});

test('mine: akun sendiri dipisah accepted/incoming/outgoing', async () => {
    reset(); U('ani'); users.get('ani').relationsVisibility = 'friends';
    rels.push({ _id: '6'.repeat(24), a: 'ani', b: 'budi', type: 'bro', status: 'accepted', createdAt: new Date() },
        { _id: '7'.repeat(24), a: 'cici', b: 'ani', type: 'dekat', status: 'pending', createdAt: new Date() },
        { _id: '8'.repeat(24), a: 'ani', b: 'dedi', type: 'dekat', status: 'pending', createdAt: new Date() });
    const r = await call('/relations/mine', 'GET', 'ani');
    assert.strictEqual(r.body.visibility, 'friends');
    assert.deepStrictEqual([r.body.accepted.length, r.body.incoming.length, r.body.outgoing.length], [1, 1, 1]);
    assert.strictEqual(r.body.incoming[0].with, 'cici'); assert.strictEqual(r.body.outgoing[0].with, 'dedi');
    assert.strictEqual(r.headers['Cache-Control'], 'no-store');
});

// ---------- label buatan sendiri (custom) ----------
test('lib: cleanLabel — aturan nama buatan sendiri', () => {
    assert.strictEqual(R.cleanLabel('  partner   in crime '), 'partner in crime');
    assert.strictEqual(R.cleanLabel('Sobat & Co'), 'Sobat & Co');
    for (const bad of ['', 'a', 'x'.repeat(25), '@budi', '#geng', 'teman.kuliah', 'http://x', '😀 haha', 'bro', 'BRO', 'Pasangan', 'orang dekat', 'ORANG DEKAT', 'aaaaaaa', '-awal', null, 5, {}, ['abc'], 'a'.repeat(200)]) assert.strictEqual(R.cleanLabel(bad), null, JSON.stringify(bad));
    assert.strictEqual(R.cleanLabel('Aní́́́'), null);                          // tumpukan tanda gabung
    assert.strictEqual(R.cleanLabel('a'.repeat(24)), null);                                       // 24 huruf sama berturut-turut
    assert.strictEqual(R.cleanLabel('kakak adik 2'), 'kakak adik 2');
});
test('lib: ikon, labelOf/iconOf/verbOf, announceText custom', () => {
    assert.ok(R.isIcon('heart') && !R.isIcon('') && !R.isIcon('constructor') && !R.isIcon('<svg>') && !R.isIcon(null));
    assert.strictEqual(new Set(R.ICON_IDS).size, R.ICON_IDS.length);
    for (const id of R.TYPE_IDS) assert.ok(R.isIcon(R.TYPE_ICON[id]), id);
    const c = { type: 'custom', label: 'partner in crime', icon: 'skull' };
    assert.strictEqual(R.labelOf(c), 'PARTNER IN CRIME'); assert.strictEqual(R.iconOf(c), 'skull'); assert.strictEqual(R.verbOf(c), 'partner in crime');
    assert.strictEqual(R.iconOf({ type: 'custom', label: 'x', icon: 'hack' }), 'smile');
    assert.strictEqual(R.labelOf({ type: 'bro' }), 'BRO'); assert.strictEqual(R.iconOf({ type: 'pasangan' }), 'heart');
    assert.strictEqual(R.announceText('custom', 'ani', 'budi', 'partner in crime'), '@ani dan @budi sekarang resmi jadi partner in crime di Medi.');
    assert.strictEqual(R.announceText('custom', 'ani', 'budi', '@x'), '');
});
test('lib: semua id ikon punya gambar di klien (public/relations.js)', () => {
    const src = require('fs').readFileSync(path.join(__dirname, '..', 'public', 'relations.js'), 'utf8');
    for (const id of R.ICON_IDS) assert.ok(new RegExp('(^|[\\s{,])' + id + '\\s*:').test(src), 'ikon tanpa gambar: ' + id);
});
test('request custom: validasi nama & ikon, satu per pasangan, tidak eksklusif', async () => {
    reset(); U('ani', ['budi', 'cici']); U('budi', ['ani']); U('cici', ['ani']);
    const rq = (body, me = 'ani') => call('/relations/request', 'POST', me, { body });
    assert.strictEqual((await rq({ to: 'budi', type: 'custom', icon: 'skull' })).code, 400);                          // tanpa nama
    assert.strictEqual((await rq({ to: 'budi', type: 'custom', label: '@budi', icon: 'skull' })).code, 400);
    assert.strictEqual((await rq({ to: 'budi', type: 'custom', label: 'pasangan', icon: 'skull' })).code, 400);        // nama bawaan
    assert.strictEqual((await rq({ to: 'budi', type: 'custom', label: 'partner in crime' })).code, 400);               // tanpa ikon
    assert.strictEqual((await rq({ to: 'budi', type: 'custom', label: 'partner in crime', icon: '<img>' })).code, 400);
    assert.strictEqual(rels.length, 0);
    assert.strictEqual((await rq({ to: 'budi', type: 'custom', label: ' partner  in crime ', icon: 'skull', announce: true })).code, 200);
    assert.deepStrictEqual([rels[0].type, rels[0].label, rels[0].icon], ['custom', 'partner in crime', 'skull']);
    assert.strictEqual(notifs[0].message, 'ingin menjadi partner in crime denganmu');
    const dup = await rq({ to: 'budi', type: 'custom', label: 'lain', icon: 'star' }); assert.strictEqual(dup.code, 409);
    assert.strictEqual((await rq({ to: 'ani', type: 'custom', label: 'lain', icon: 'star' }, 'budi')).code, 409);        // arah sebaliknya
    assert.strictEqual((await rq({ to: 'budi', type: 'pasangan' })).code, 200);                                         // jenis lain tetap boleh
    assert.strictEqual((await rq({ to: 'cici', type: 'custom', label: 'partner in crime', icon: 'skull' })).code, 200);  // nama sama ke orang lain boleh
    // non-string label tidak membuat crash
    assert.strictEqual((await rq({ to: 'cici', type: 'custom', label: { $ne: 1 }, icon: 'star' })).code, 400);
});
test('accept custom: pengumuman memakai nama; daftar mengembalikan label+ikon', async () => {
    reset(); U('ani', ['budi']); U('budi', ['ani']);
    await call('/relations/request', 'POST', 'ani', { body: { to: 'budi', type: 'custom', label: 'partner in crime', icon: 'skull', announce: true } });
    const inc = await call('/relations/mine', 'GET', 'budi');
    assert.strictEqual(inc.body.incoming[0].label, 'PARTNER IN CRIME'); assert.strictEqual(inc.body.incoming[0].icon, 'skull'); assert.strictEqual(inc.body.incoming[0].announce, true);
    const r = await call('/relations/:id/accept', 'POST', 'budi', { params: { id: String(rels[0]._id) }, body: { announce: true } });
    assert.strictEqual(r.body.announced, true);
    assert.strictEqual(posts[0].content, '@ani dan @budi sekarang resmi jadi partner in crime di Medi.');
    const of = await call('/relations/of/:username', 'GET', 'ani', { params: { username: 'budi' } });
    assert.strictEqual(of.body.items[0].label, 'PARTNER IN CRIME'); assert.strictEqual(of.body.items[0].icon, 'skull');
    assert.ok(of.body.types.some((t) => t.id === 'custom' && t.custom === true));
});
