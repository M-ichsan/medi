'use strict';
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const { applyReport, COMMENT_REPORT_THRESHOLD } = require('../lib/comments');
const { publicPost } = require('../lib/serialize');

test('applyReport: tidak bisa lapor komentar sendiri', () => {
    const n = { username: 'ani', reports: [] };
    assert.deepStrictEqual(applyReport(n, 'ani'), { ok: false, reason: 'own' });
    assert.deepStrictEqual(n.reports, []);
});

test('applyReport: satu laporan per orang, hidden setelah ambang', () => {
    const n = { username: 'ani' };           // reports belum ada (dokumen lama)
    assert.deepStrictEqual(applyReport(n, 'budi'), { ok: true, count: 1, hidden: false });
    assert.strictEqual(applyReport(n, 'budi').count, 1);
    assert.strictEqual(applyReport(n, 'cici').hidden, false);
    const r = applyReport(n, 'dodi');
    assert.deepStrictEqual(r, { ok: true, count: COMMENT_REPORT_THRESHOLD, hidden: true });
    assert.strictEqual(n.hidden, true);
});

test('publicPost: komentar & balasan yang hidden disamarkan; daftar pelapor tidak bocor', () => {
    const post = { _id: 'p', username: 'ani', content: 'x', comments: [
        { _id: 'c1', username: 'budi', text: 'kasar', media: 'https://media.giphy.com/a.gif', hidden: true, reports: ['a', 'b', 'c'], replies: [
            { _id: 'r1', username: 'cici', text: 'balasan aman', reports: [], hidden: false },
            { _id: 'r2', username: 'dodi', text: 'balasan kasar', media: 'https://i.imgur.com/z.png', hidden: true, reports: ['a', 'b', 'c'] }] },
        { _id: 'c2', username: 'eko', text: 'halo', replies: [] }] };
    const out = publicPost(post);
    const [c1, c2] = out.comments;
    assert.strictEqual(c1.hidden, true); assert.strictEqual(c1.text, ''); assert.strictEqual(c1.media, '');
    assert.strictEqual(c1.replies[0].text, 'balasan aman');
    assert.strictEqual(c1.replies[1].hidden, true); assert.strictEqual(c1.replies[1].text, ''); assert.strictEqual(c1.replies[1].media, '');
    assert.strictEqual(c2.text, 'halo'); assert.strictEqual(c2.hidden, false);
    assert.ok(!JSON.stringify(out).includes('"reports"'));
});
