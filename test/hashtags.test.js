'use strict';
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const h = require('../lib/hashtags');

test('extractTags: huruf kecil, unik, abaikan angka murni, maks 10', () => {
    assert.deepStrictEqual(h.extractTags('Halo #Medi dan #medi #Y2K_style #123 #a-b'), ['medi', 'y2k_style', 'a']);
    assert.deepStrictEqual(h.extractTags(''), []);
    assert.deepStrictEqual(h.extractTags(null), []);
    const many = Array.from({ length: 20 }, (_, i) => `#t${i}`).join(' ');
    assert.strictEqual(h.extractTags(many).length, h.MAX_TAGS_PER_POST);
    assert.deepStrictEqual(h.extractTags('email a@b.com #ok'), ['ok']);
});

test('extractTags: tag lebih dari 30 karakter tidak dihitung', () => {
    assert.deepStrictEqual(h.extractTags('#' + 'x'.repeat(31)), []);
    assert.strictEqual(h.extractTags('#' + 'x'.repeat(30)).length, 1);
});

test('normalizeTag', () => {
    assert.strictEqual(h.normalizeTag('#Medi'), 'medi');
    assert.strictEqual(h.normalizeTag('medi_1'), 'medi_1');
    assert.strictEqual(h.normalizeTag('a b'), null);
    assert.strictEqual(h.normalizeTag(''), null);
    assert.strictEqual(h.normalizeTag({ $ne: 1 }), null);
    assert.strictEqual(h.normalizeTag('x'.repeat(31)), null);
});

test('score: banyak penulis berbeda lebih berat daripada satu orang spam', () => {
    assert.ok(h.score(3, 3) > h.score(6, 1));
});

// ---------- handler explore dengan model palsu ----------
const fake = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
const state = { aggCalls: [], aggRows: [], user: { followedTags: [] }, update: { modifiedCount: 1 } };
const agg = (rowsFn) => (pipeline) => { state.aggCalls.push(pipeline); const rows = rowsFn(pipeline); return { option: async () => rows }; };
fake('Post', { aggregate: agg((p) => state.aggRows.shift() || []), find: () => ({}), countDocuments: () => ({ maxTimeMS: async () => 0 }) });
fake('User', {
    findOne: () => ({ select: () => ({ lean: async () => state.user }) }),
    find: () => ({ select: () => ({ lean: async () => [] }) }),
    updateOne: async () => state.update
});
fake('lib/privacy', { getHiddenAuthors: async () => ['rahasia'] });
const router = require('../routes/explore');
const handler = (method, p) => { const r = router.routes.find((x) => x.method === method && x.path === p); return r.handlers[r.handlers.length - 1]; };
const run = async (fn, req) => {
    const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await fn({ query: {}, params: {}, user: { username: 'budi' }, ...req }, res);
    return res;
};

test('trending: 24 jam sepi -> melebar ke 7 hari, penulis tersembunyi dikecualikan', async () => {
    router._trendCache.clear();
    state.aggCalls.length = 0;
    state.aggRows = [[{ _id: 'a', posts: 1, authorCount: 1 }], Array.from({ length: 6 }, (_, i) => ({ _id: 't' + i, posts: 3, authorCount: 2 }))];
    const r = await run(handler('GET', '/explore/trending'), {});
    assert.strictEqual(r.body.window, '7d');
    assert.strictEqual(r.body.tags.length, 6);
    assert.deepStrictEqual(state.aggCalls[0][0].$match.username, { $nin: ['rahasia'] });
});

test('trending: hasil di-cache per user selama 1 menit', async () => {
    state.aggCalls.length = 0;
    const r = await run(handler('GET', '/explore/trending'), {});
    assert.strictEqual(r.body.window, '7d');
    assert.strictEqual(state.aggCalls.length, 0);
});

test('follow: tag tidak valid ditolak, valid sukses, penuh -> 400', async () => {
    const f = handler('POST', '/explore/tag/:tag/follow');
    assert.strictEqual((await run(f, { params: { tag: 'a b' } })).code, 400);
    state.update = { modifiedCount: 1 };
    const ok = await run(f, { params: { tag: '#Medi' } });
    assert.deepStrictEqual(ok.body, { success: true, following: true });
    state.update = { modifiedCount: 0 };
    state.user = { followedTags: ['medi'] };
    assert.strictEqual((await run(f, { params: { tag: 'medi' } })).body.following, true); // sudah mengikuti = idempoten
    state.user = { followedTags: ['x'] };
    assert.strictEqual((await run(f, { params: { tag: 'baru' } })).code, 400);             // penuh
});

test('search: query terlalu pendek / tag rusak -> kosong tanpa menyentuh DB', async () => {
    const f = handler('GET', '/explore/search');
    assert.deepStrictEqual((await run(f, { query: { q: 'a' } })).body, { posts: [], tags: [] });
    assert.deepStrictEqual((await run(f, { query: { q: '#a b' } })).body, { posts: [], tags: [] });
    assert.deepStrictEqual((await run(f, { query: { q: { $ne: 1 } } })).body, { posts: [], tags: [] });
});
