'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeFeed, isObjectId } = require('../lib/reposts');

const P = (id, t) => ({ _id: id, timestamp: new Date(t).toISOString(), username: 'u' + id });
const R = (username, postId, t) => ({ username, postId, timestamp: new Date(t) });

test('isObjectId', () => {
    assert.equal(isObjectId('a'.repeat(24)), true);
    assert.equal(isObjectId('zzz'), false);
    assert.equal(isObjectId({ $ne: 1 }), false);
});

test('repost mengangkat post lama ke waktu repost, tanpa duplikat', () => {
    const a = P('1', '2026-01-01'), b = P('2', '2026-01-03');
    const out = mergeFeed({ posts: [b, a], reposts: [R('x', '1', '2026-01-05')], originals: new Map([['1', a], ['2', b]]), limit: 10 });
    assert.deepEqual(out.map((p) => p._id), ['1', '2']);
    assert.equal(out[0].repost.by[0].username, 'x');
    assert.equal(out[1].repost, undefined);
});

test('beberapa pe-repost digabung, terbaru dulu', () => {
    const a = P('1', '2026-01-01');
    const out = mergeFeed({ posts: [a], reposts: [R('x', '1', '2026-01-02'), R('y', '1', '2026-01-04')], originals: new Map([['1', a]]), limit: 10 });
    assert.equal(out.length, 1);
    assert.deepEqual(out[0].repost.by.map((b) => b.username), ['y', 'x']);
});

test('repost dengan post asli hilang dilewati; limit dihormati', () => {
    const a = P('1', '2026-01-01'), b = P('2', '2026-01-02');
    const out = mergeFeed({ posts: [a, b], reposts: [R('x', '9', '2026-02-01')], originals: new Map(), limit: 1 });
    assert.deepEqual(out.map((p) => p._id), ['2']);
});
