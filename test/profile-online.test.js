'use strict';
// GET /api/profile/:username — status online.
// Regresi: req.user (VIEWER_FIELDS) tidak membawa lastOnline, jadi profil SENDIRI selalu menampilkan "STATUS_DISEMBUNYIKAN".
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const fake = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
const chain = (value) => { const p = Promise.resolve(value); p.select = () => p; p.lean = () => p; p.sort = () => p; p.limit = () => p; return p; };

const LAST = new Date('2026-12-16T10:00:00Z');
const db = { users: new Map(), selects: [] };
const U = (username, extra = {}) => db.users.set(username, { username, friends: [], blocked: [], settings: {}, lastOnline: LAST, ...extra });

fake('User', {
    findOne: (f) => { const p = chain(db.users.get(f.username) || null); const s = p.select; p.select = (x) => { db.selects.push(x); return s(x); }; return p; }
});
fake('Post', { countDocuments: async () => 3 });
fake('lib/auth', { requireAuth: function requireAuth() {}, VIEWER_FIELDS: '' });
fake('lib/security', { limiters: new Proxy({}, { get: () => function lim() {} }) });
fake('lib/privacy', {
    checkAccess: async (viewer, name) => {
        const t = db.users.get(name); if (!t) return { ok: false, reason: 'NOT_FOUND', target: null };
        // meniru kenyataan: untuk diri sendiri target = req.user yang TIDAK punya lastOnline
        if (viewer.username === name) { const { lastOnline, ...rest } = t; return { ok: true, reason: 'SELF', target: rest }; }
        return { ok: true, reason: 'OK', target: t };
    },
    isBlockedBetween: async () => false, relationshipOf: async () => 'none', isFriendOf: () => false
});
const router = require('../routes/users');
const handler = router.routes.find((r) => r.method === 'GET' && r.path === '/profile/:username').handlers.slice(-1)[0];
const call = async (me, name) => {
    const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await handler({ user: { username: me }, params: { username: name }, query: {}, body: {} }, res);
    return res;
};

test('profil sendiri: lastOnline terkirim (bukan null) walau req.user tidak membawanya', async () => {
    db.users.clear(); U('ani', { settings: { showOnline: false } });
    const r = await call('ani', 'ani');
    assert.strictEqual(r.code, 200);
    assert.ok(r.body.lastOnline, 'lastOnline harus ada');
    assert.strictEqual(new Date(r.body.lastOnline).toISOString(), LAST.toISOString());   // pemilik tetap melihat statusnya sendiri
    assert.ok(db.selects.includes('lastOnline'));
});
test('orang lain: showOnline=false -> null; showOnline=true -> waktu asli', async () => {
    db.users.clear(); U('ani'); U('budi', { settings: { showOnline: false } }); U('cici', { settings: { showOnline: true } });
    assert.strictEqual((await call('ani', 'budi')).body.lastOnline, null);
    assert.strictEqual(new Date((await call('ani', 'cici')).body.lastOnline).toISOString(), LAST.toISOString());
});
