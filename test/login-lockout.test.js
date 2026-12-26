'use strict';
// Alur login + penguncian bertahap, dengan model User palsu di memori (tanpa MongoDB).
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const fake = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };

const db = { users: new Map() };
const logs = [];
const addUser = (o) => db.users.set(o.username, { failedLogins: 0, lockUntil: null, lastFailedLogin: null, ...o });
const matches = (d, f) => Object.entries(f).every(([k, v]) => (k === '_id' ? d._id === v : d[k] === v || (v instanceof Date && d[k] instanceof Date && +d[k] === +v)));
const find = (f) => [...db.users.values()].find((d) => matches(d, f));
const apply = (d, u) => { if (u.$inc) for (const k in u.$inc) d[k] = (d[k] || 0) + u.$inc[k]; if (u.$set) Object.assign(d, u.$set); };

fake('User', {
    findOne: async (f) => find(f) || null,
    findOneAndUpdate: (f, u) => ({ select: async () => { const d = find(f); if (d) apply(d, u); return d || null; } }),
    updateOne: async (f, u) => { const d = find(f); if (d) apply(d, u); },
    exists: async () => null
});
fake('lib/passwords', { verifyPassword: async (u, pw) => pw === u.realPassword, hashPassword: async () => 'h', DUMMY_HASH: 'x' });
fake('lib/sessions', { createSession: async () => 'tok', setSessionCookie() {}, clearSessionCookie() {}, hashToken: (t) => t, destroyAllForUser: async () => {}, destroyByToken: async () => {} });
fake('lib/seclog', { TYPES: require('../lib/seclog').TYPES, record: (type, o) => logs.push({ type, username: o && o.username }) });

const lockout = require('../lib/lockout');
const router = require('../routes/auth');
const loginRoute = router.routes.find((r) => r.method === 'POST' && r.path === '/login');
const login = loginRoute.handlers[loginRoute.handlers.length - 1];

async function attempt(username, password) {
    const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await login({ body: { username, password }, ip: '1.1.1.1', get: () => 'UA', secure: true }, res);
    return res;
}

test('5 salah beruntun -> terkunci 1 menit; password benar pun ditolak saat terkunci', async () => {
    db.users.clear(); logs.length = 0;
    addUser({ username: 'ani', realPassword: 'benar-benar' });
    for (let i = 1; i <= 4; i++) assert.strictEqual((await attempt('ani', 'salah')).code, 401);
    const fifth = await attempt('ani', 'salah');
    assert.strictEqual(fifth.code, 429);
    assert.match(fifth.body.error, /detik/);
    const withCorrect = await attempt('ani', 'benar-benar');
    assert.strictEqual(withCorrect.code, 429);
    assert.ok(logs.some((l) => l.type === 'login_locked'));
});

test('kunci habis + login benar -> masuk & hitungan di-reset', async () => {
    db.users.clear();
    addUser({ username: 'budi', realPassword: 'pw-benar-1', failedLogins: 5, lockUntil: new Date(Date.now() - 1000), lastFailedLogin: new Date() });
    const r = await attempt('budi', 'pw-benar-1');
    assert.strictEqual(r.code, 200);
    const u = db.users.get('budi');
    assert.strictEqual(u.failedLogins, 0);
    assert.strictEqual(u.lockUntil, null);
});

test('salah ke-6 setelah kunci habis -> kunci makin lama (5 menit di salah ke-7)', async () => {
    db.users.clear();
    addUser({ username: 'cici', realPassword: 'x-benar-123', failedLogins: 6, lockUntil: new Date(Date.now() - 1000), lastFailedLogin: new Date() });
    const r = await attempt('cici', 'salah');   // jadi salah ke-7
    assert.strictEqual(r.code, 429);
    const secs = (db.users.get('cici').lockUntil - Date.now()) / 1000;
    assert.ok(secs > 290 && secs <= 300, `kunci ${secs}s`);
});

test('hitungan lama (>1 jam) tidak ikut dihitung', async () => {
    db.users.clear();
    addUser({ username: 'dedi', realPassword: 'x-benar-123', failedLogins: 4, lastFailedLogin: new Date(Date.now() - 2 * 3600_000) });
    const r = await attempt('dedi', 'salah');
    assert.strictEqual(r.code, 401);                       // bukan salah ke-5
    assert.strictEqual(db.users.get('dedi').failedLogins, 1);
});

test('username tidak ada: respons & penguncian sama seperti akun nyata', async () => {
    db.users.clear(); lockout._resetGhosts();
    for (let i = 1; i <= 4; i++) assert.strictEqual((await attempt('hantu', 'apa-saja')).code, 401);
    assert.strictEqual((await attempt('hantu', 'apa-saja')).code, 429);
    assert.strictEqual((await attempt('HANTU', 'apa-saja')).code, 429); // huruf besar/kecil sama
    lockout._resetGhosts();
});
