'use strict';
// Moderasi akun end-to-end tingkat handler (tanpa MongoDB): admin suspend/ban/restore, login diblokir,
// requireAuth menolak akun terbatas, privasi menyembunyikan akun terbatas, endpoint lapor akun & pesan.
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const fake = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };

const db = { users: new Map(), updates: [], reports: [], findFilters: [], sessionsDestroyed: [], logs: [], disconnected: [], msgs: new Map(), groupMembers: new Set() };
const addUser = (o) => db.users.set(o.username, { friends: [], blocked: [], ...o });
const chain = (value) => { const p = Promise.resolve(value); p.select = () => p; p.lean = () => p; p.sort = () => p; p.limit = () => p; p.collation = () => p; return p; };

fake('User', {
    findOne: (f) => chain(db.users.get(f.username) || null),
    find: (f) => { db.findFilters.push(f); return chain(f && f.__rows ? f.__rows : (db.findRows || [])); },
    exists: () => chain(null),
    findOneAndUpdate: (f, u) => chain((() => { const d = [...db.users.values()].find((x) => x._id === f._id); if (d && u.$inc) for (const k in u.$inc) d[k] = (d[k] || 0) + u.$inc[k]; return d || null; })()),
    updateOne: async (f, u) => { db.updates.push({ f, u }); const d = [...db.users.values()].find((x) => x._id === f._id); if (d && u.$set) Object.assign(d, u.$set); return { matchedCount: 1 }; }
});
fake('UserReport', {
    exists: async (k) => db.reports.find((d) => d.target === k.target && d.reporter === k.reporter && d.kind === k.kind && d.ref === k.ref) || null,
    countDocuments: async () => db.reports.length,
    findOneAndUpdate: async (k, u) => { const d = db.reports.find((x) => x.target === k.target && x.reporter === k.reporter && x.kind === k.kind && x.ref === k.ref); if (d) Object.assign(d, u.$set); else db.reports.push({ ...k, ...u.$set }); },
    updateMany: async (f, u) => { db.reports.filter((r) => r.target === f.target && r.status === f.status).forEach((r) => Object.assign(r, u.$set)); return { modifiedCount: 1 }; },
    aggregate: async () => []
});
fake('Message', { findById: (id) => chain(db.msgs.get(String(id)) || null) });
fake('Group', { exists: async (f) => (db.groupMembers.has(`${f._id}:${f['members.username']}`) ? { _id: f._id } : null) });
fake('lib/sessions', {
    createSession: async () => 'tok', setSessionCookie() {}, clearSessionCookie() {}, hashToken: (t) => t,
    destroyAllForUser: async (u) => { db.sessionsDestroyed.push(u); }, destroyByToken: async () => {},
    findSession: async (t) => (t === 'good' ? { username: db.sessionUser, tokenHash: 'h' } : null), touchSession: async () => false
});
fake('lib/seclog', { TYPES: require('../lib/seclog').TYPES, record: (type, o) => db.logs.push({ type, detail: o && o.detail, username: o && o.username }) });
fake('lib/passwords', { verifyPassword: async (u, pw) => pw === u.realPassword, hashPassword: async () => 'h', DUMMY_HASH: 'x' });
fake('lib/config', { config: { adminUsernames: ['boss', 'boss2'], cookieName: 'sid' } });

const moderation = require('../lib/moderation');
const lastHandler = (router, method, p) => { const r = router.routes.find((x) => x.method === method && x.path === p); assert.ok(r, `${method} ${p}`); return r.handlers[r.handlers.length - 1]; };
const mkRes = () => ({ code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });
const io = { in: (room) => ({ disconnectSockets: () => db.disconnected.push(room) }) };
const reqOf = (user, extra = {}) => ({ user: { username: user }, body: {}, params: {}, ip: '1.1.1.1', get: () => 'UA', app: { get: () => io }, ...extra });
const reset = () => { db.users.clear(); db.updates.length = 0; db.reports.length = 0; db.sessionsDestroyed.length = 0; db.logs.length = 0; db.disconnected.length = 0; db.msgs.clear(); db.groupMembers.clear(); db.findFilters.length = 0; db.findRows = []; moderation.invalidate(); };

// ---------------- admin ----------------
const admin = require('../routes/admin');
const suspend = lastHandler(admin, 'POST', '/admin/users/:username/suspend');
const ban = lastHandler(admin, 'POST', '/admin/users/:username/ban');
const restore = lastHandler(admin, 'POST', '/admin/users/:username/restore');
const dismiss = lastHandler(admin, 'POST', '/admin/user-reports/:username/dismiss');

test('admin: tangguhkan -> status tersimpan, sesi & socket dicabut, laporan terbuka ditutup, tercatat di log', async () => {
    reset(); addUser({ _id: 1, username: 'nakal' });
    db.reports.push({ target: 'nakal', reporter: 'a', status: 'open' });
    const res = mkRes();
    await suspend(reqOf('boss', { params: { username: 'nakal' }, body: { days: 7, reason: 'spam' } }), res);
    assert.strictEqual(res.code, 200);
    const m = db.users.get('nakal').moderation;
    assert.deepStrictEqual([m.status, m.reason, m.by], ['suspended', 'spam', 'boss']);
    assert.ok(m.until > new Date(Date.now() + 6 * 86400000));
    assert.deepStrictEqual(db.sessionsDestroyed, ['nakal']);
    assert.deepStrictEqual(db.disconnected, ['nakal']);
    assert.strictEqual(db.reports[0].status, 'done');
    assert.ok(db.logs.some((l) => l.type === 'admin_action' && /tangguhkan nakal/.test(l.detail)));
});

test('admin: lama tangguhan tidak valid ditolak, blokir permanen tanpa tanggal, pulihkan tidak mencabut sesi', async () => {
    reset(); addUser({ _id: 1, username: 'nakal' });
    let res = mkRes();
    await suspend(reqOf('boss', { params: { username: 'nakal' }, body: { days: 999 } }), res);
    assert.strictEqual(res.code, 400); assert.strictEqual(db.updates.length, 0);
    res = mkRes();
    await ban(reqOf('boss', { params: { username: 'nakal' }, body: { reason: 'scam' } }), res);
    assert.strictEqual(res.code, 200); assert.strictEqual(db.users.get('nakal').moderation.status, 'banned'); assert.strictEqual(db.users.get('nakal').moderation.until, null);
    db.sessionsDestroyed.length = 0;
    res = mkRes();
    await restore(reqOf('boss', { params: { username: 'nakal' } }), res);
    assert.strictEqual(res.code, 200); assert.strictEqual(db.users.get('nakal').moderation.status, 'active');
    assert.strictEqual(db.sessionsDestroyed.length, 0);
});

test('admin: tidak bisa menindak diri sendiri, admin lain, atau username aneh; akun tak ada -> 404', async () => {
    reset(); addUser({ _id: 1, username: 'boss2' }); addUser({ _id: 2, username: 'boss' });
    for (const [name, code] of [['boss', 400], ['boss2', 403], ['a b', 400], ['hantu', 404]]) {
        const res = mkRes();
        await ban(reqOf('boss', { params: { username: name } }), res);
        assert.strictEqual(res.code, code, name);
    }
    assert.strictEqual(db.updates.length, 0);
});

test('admin: abaikan laporan menutup laporan terbuka tanpa sanksi', async () => {
    reset(); db.reports.push({ target: 'x', reporter: 'a', status: 'open' });
    const res = mkRes();
    await dismiss(reqOf('boss', { params: { username: 'x' } }), res);
    assert.strictEqual(res.code, 200); assert.strictEqual(db.reports[0].status, 'done'); assert.strictEqual(db.updates.length, 0);
});

test('semua route moderasi admin memakai guard requireAdmin', () => {
    const { requireAdmin } = require('../lib/admin');
    const mine = admin.routes.filter((r) => /^\/admin\/(users|user-reports)/.test(r.path));
    assert.ok(mine.length >= 6);
    mine.forEach((r) => assert.ok(r.handlers.includes(requireAdmin), `${r.method} ${r.path}`));
});

// ---------------- login ----------------
const auth = require('../routes/auth');
const login = lastHandler(auth, 'POST', '/login');
const attempt = async (u, p) => { const res = mkRes(); await login({ body: { username: u, password: p }, ip: '1.1.1.1', get: () => 'UA', secure: true }, res); return res; };

test('login: password benar tapi akun diblokir/ditangguhkan -> 403 ACCOUNT_RESTRICTED + alasan, tanpa sesi', async () => {
    reset();
    addUser({ _id: 1, username: 'b', realPassword: 'pw-benar-1', moderation: { status: 'banned', reason: 'scam' } });
    addUser({ _id: 2, username: 's', realPassword: 'pw-benar-1', moderation: { status: 'suspended', until: new Date(Date.now() + 3600e3), reason: 'spam' } });
    addUser({ _id: 3, username: 'e', realPassword: 'pw-benar-1', moderation: { status: 'suspended', until: new Date(Date.now() - 1000) } });
    let r = await attempt('b', 'pw-benar-1');
    assert.strictEqual(r.code, 403); assert.strictEqual(r.body.code, 'ACCOUNT_RESTRICTED'); assert.match(r.body.error, /scam/);
    r = await attempt('s', 'pw-benar-1');
    assert.strictEqual(r.code, 403); assert.match(r.body.error, /ditangguhkan sampai/);
    r = await attempt('e', 'pw-benar-1');                       // tangguhan habis -> otomatis boleh masuk
    assert.strictEqual(r.code, 200);
    assert.ok(db.logs.some((l) => l.type === 'login_restricted'));
});

test('login: password SALAH pada akun terbatas tidak membocorkan sanksi (tetap 401 umum)', async () => {
    reset(); addUser({ _id: 1, username: 'b', realPassword: 'pw-benar-1', moderation: { status: 'banned', reason: 'rahasia' } });
    const r = await attempt('b', 'salah-salah');
    assert.strictEqual(r.code, 401); assert.doesNotMatch(JSON.stringify(r.body), /rahasia|diblokir/);
});

// ---------------- requireAuth & socket ----------------
test('requireAuth: akun terbatas -> 403 ACCOUNT_RESTRICTED; akun normal lolos; authenticateToken default menolak', async () => {
    reset();
    const { requireAuth, authenticateToken } = require('../lib/auth');
    addUser({ _id: 1, username: 'b', moderation: { status: 'banned', reason: 'x' } });
    addUser({ _id: 2, username: 'ok' });
    db.sessionUser = 'b';
    let res = mkRes(); let next = 0;
    await requireAuth({ headers: { cookie: 'sid=good' } }, res, () => next++);
    assert.strictEqual(res.code, 403); assert.strictEqual(res.body.code, 'ACCOUNT_RESTRICTED'); assert.strictEqual(next, 0);
    assert.strictEqual(await authenticateToken('good'), null);                       // socket / pemanggil lain
    assert.ok(await authenticateToken('good', { includeRestricted: true }));
    db.sessionUser = 'ok';
    res = mkRes(); const req = { headers: { cookie: 'sid=good' } };
    await requireAuth(req, res, () => next++);
    assert.strictEqual(next, 1); assert.strictEqual(req.user.username, 'ok');
});

// ---------------- privasi ----------------
test('privasi: profil akun terbatas dianggap tidak ada; getHiddenAuthors memuat akun terbatas', async () => {
    reset();
    const privacy = require('../lib/privacy');
    addUser({ _id: 1, username: 'b', moderation: { status: 'banned' } });
    addUser({ _id: 2, username: 'ok' });
    const viewer = { username: 'me', blocked: [], friends: [] };
    assert.strictEqual((await privacy.checkAccess(viewer, 'b')).reason, 'NOT_FOUND');
    assert.strictEqual((await privacy.checkAccess(viewer, 'ok')).ok, true);
    assert.strictEqual((await privacy.checkAccess({ username: 'b' }, 'b')).reason, 'SELF');   // dirinya sendiri tidak terpengaruh
    // getHiddenAuthors: User.find dipanggil 3x (private, blocker, restricted); baris dikembalikan lewat db.findRows
    db.findRows = [{ username: 'b' }];
    const hidden = await privacy.getHiddenAuthors(viewer);
    assert.ok(hidden.includes('b'));
});

// ---------------- lapor ----------------
const users = require('../routes/users');
const reportAccount = lastHandler(users, 'POST', '/users/:username/report');
const messages = require('../routes/messages');
const reportMessage = lastHandler(messages, 'POST', '/messages/:msgId/report');

test('lapor akun: sukses, tidak bisa lapor diri sendiri, alasan wajib, akun tak ada -> 404, respons tidak membocorkan jumlah', async () => {
    reset(); addUser({ _id: 1, username: 'nakal' });
    let res = mkRes();
    await reportAccount(reqOf('me', { params: { username: 'nakal' }, body: { reason: 'spam', note: 'iklan terus' } }), res);
    assert.strictEqual(res.code, 200); assert.deepStrictEqual(res.body, { success: true });
    assert.deepStrictEqual([db.reports[0].target, db.reports[0].reporter, db.reports[0].kind, db.reports[0].status], ['nakal', 'me', 'account', 'open']);
    res = mkRes(); await reportAccount(reqOf('nakal', { params: { username: 'nakal' }, body: { reason: 'spam' } }), res); assert.strictEqual(res.code, 400);
    res = mkRes(); await reportAccount(reqOf('me', { params: { username: 'nakal' }, body: {} }), res); assert.strictEqual(res.code, 400);
    res = mkRes(); await reportAccount(reqOf('me', { params: { username: 'hantu' }, body: { reason: 'spam' } }), res); assert.strictEqual(res.code, 404);
    assert.strictEqual(db.reports.length, 1);
});

test('lapor pesan: hanya penerima DM / anggota grup; pesan sendiri & sistem ditolak; isi disalin sebagai bukti', async () => {
    reset();
    db.msgs.set('m1', { _id: 'm1', from: 'nakal', to: 'me', text: 'halo scam' });
    db.msgs.set('m2', { _id: 'm2', from: 'nakal', to: 'lain', text: 'bukan untukmu' });
    db.msgs.set('m3', { _id: 'm3', from: 'me', to: 'nakal', text: 'punyaku' });
    db.msgs.set('m4', { _id: 'm4', from: 'nakal', to: 'g:G1', group: 'G1', text: 'di grup' });
    db.msgs.set('m5', { _id: 'm5', from: 'nakal', to: 'me', system: true, text: 'sistem' });
    db.groupMembers.add('G1:me');
    const go = async (id) => { const res = mkRes(); await reportMessage(reqOf('me', { params: { msgId: id }, body: { reason: 'pelecehan' } }), res); return res.code; };
    assert.strictEqual(await go('m1'), 200);
    assert.strictEqual(db.reports[0].snapshot, 'halo scam'); assert.strictEqual(db.reports[0].ref, 'm1'); assert.strictEqual(db.reports[0].target, 'nakal');
    assert.strictEqual(await go('m2'), 404);
    assert.strictEqual(await go('m3'), 404);
    assert.strictEqual(await go('m5'), 404);
    assert.strictEqual(await go('m4'), 200);
    assert.strictEqual(await go('nope'), 404);
    db.groupMembers.clear();
    db.msgs.set('m6', { _id: 'm6', from: 'nakal', to: 'g:G2', group: 'G2', text: 'x' });
    assert.strictEqual(await go('m6'), 404);                   // bukan anggota grup
});

// ---------------- halaman admin ----------------
test('adminPage: hanya admin login yang menerima file; selain itu 404 polos', async () => {
    const { adminPage } = require('../lib/admin');
    const mk = (user) => adminPage('/x/admin.html', async () => user);
    const run = async (h) => { const res = { code: 200, sent: null, headers: {}, status(c) { this.code = c; return this; }, type() { return this; }, send(b) { this.sent = b; return this; }, sendFile(f) { this.sent = 'FILE:' + f; return this; }, setHeader(k, v) { this.headers[k] = v; } }; await h({}, res); return res; };
    let r = await run(mk({ username: 'Boss' }));                       // huruf besar dari DB tetap cocok
    assert.strictEqual(r.sent, 'FILE:/x/admin.html'); assert.strictEqual(r.headers['Cache-Control'], 'no-store');
    r = await run(mk({ username: 'biasa' })); assert.strictEqual(r.code, 404); assert.strictEqual(r.sent, 'Not Found');
    r = await run(mk(null)); assert.strictEqual(r.code, 404);
    r = await run(adminPage('/x', async () => { throw new Error('db mati'); })); assert.strictEqual(r.code, 404);   // gagal cek = tertutup
});
