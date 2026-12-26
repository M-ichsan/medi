'use strict';
// GET /api/videos?scope=friends — tab TEMAN di Medi Vids hanya menampilkan video dari teman (minus yang diblokir/mute), bukan diri sendiri.
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const fake = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
const chain = (value) => { const p = Promise.resolve(value); p.select = () => p; p.lean = () => p; p.sort = () => p; p.limit = () => p; return p; };

let lastFilter = null, hiddenList = [];
fake('User', { findOne: () => chain({ friends: ['ani', 'citra', 'dewi', 5, null] }), find: () => chain([]) });
fake('Post', { find: (f) => { lastFilter = f; return chain([]); } });
fake('lib/auth', { requireAuth: function requireAuth() {}, VIEWER_FIELDS: '' });
fake('lib/security', { limiters: new Proxy({}, { get: () => function lim() {} }) });
fake('lib/privacy', { checkAccess: async () => ({ ok: true }), getHiddenAuthors: async () => hiddenList });
fake('lib/repost-meta', { repostMeta: async () => new Map(), withMeta: (p) => p });
const router = require('../routes/posts');
const handler = router.routes.find((r) => r.method === 'GET' && r.path === '/videos').handlers.slice(-1)[0];
const call = async (query) => {
    const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await handler({ user: { username: 'budi' }, query }, res); return res;
};

test('scope=friends: hanya teman (string saja), tanpa diri sendiri, minus yang tersembunyi', async () => {
    hiddenList = ['citra'];
    await call({ scope: 'friends' });
    assert.strictEqual(lastFilter.hasVideo, true);
    assert.deepStrictEqual(lastFilter.username.$in.sort(), ['ani', 'dewi']);
    assert.ok(!lastFilter.username.$in.includes('budi'));
});

test('tanpa scope / scope asing: tetap publik (hanya buang yang tersembunyi)', async () => {
    hiddenList = ['citra']; await call({});
    assert.deepStrictEqual(lastFilter.username, { $nin: ['citra'] });
    await call({ scope: 'bukan-scope' });
    assert.deepStrictEqual(lastFilter.username, { $nin: ['citra'] });
    hiddenList = []; await call({});
    assert.strictEqual(lastFilter.username, undefined);
});

test('scope=friends + parameter operator Mongo tidak bisa menyusup (scope harus tepat "friends")', async () => {
    hiddenList = []; await call({ scope: { $ne: 'x' } });
    assert.strictEqual(lastFilter.username, undefined);
});
