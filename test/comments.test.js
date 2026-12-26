'use strict';
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const m = require('../lib/media-url');
const { readCommentBody, applyReaction } = require('../lib/comments');
const { mergeReactions } = require('../lib/serialize');
const { addToLibrary, DAILY_ADD_LIMIT } = require('../lib/gifs');

test('parseMediaUrl: host terdaftar + ekstensi gambar saja', () => {
    assert.deepStrictEqual(m.parseMediaUrl('https://media.giphy.com/media/abc/giphy.gif'), { url: 'https://media.giphy.com/media/abc/giphy.gif', kind: 'gif' });
    assert.strictEqual(m.parseMediaUrl('https://media4.giphy.com/media/x/giphy.webp').kind, 'gif');
    assert.strictEqual(m.parseMediaUrl('https://i.imgur.com/abc.png').kind, 'image');
    assert.strictEqual(m.parseMediaUrl('https://cdn.discordapp.com/attachments/1/2/a.gif?ex=1&hm=2').kind, 'gif');
    for (const bad of ['https://evil.com/a.gif', 'http://i.imgur.com/a.png', 'https://i.imgur.com/a.gifv', 'https://i.imgur.com/a',
        'https://user:pw@i.imgur.com/a.png', 'https://i.imgur.com:8443/a.png', 'javascript:alert(1)', 'https://i.imgur.com/a.png"onerror=1',
        'https://giphy.com.evil.com/a.gif', 'https://evilgiphy.com/a.gif', 'https://i.imgur.com/' + 'a'.repeat(500) + '.png', '', null, { $ne: 1 }]) {
        assert.strictEqual(m.parseMediaUrl(bad), null, String(bad).slice(0, 50));
    }
});

test('wildcard host tidak cocok dengan domain yang sekadar berakhiran sama', () => {
    assert.strictEqual(m.hostAllowed('media.giphy.com'), true);
    assert.strictEqual(m.hostAllowed('giphy.com'), false);
    assert.strictEqual(m.hostAllowed('xgiphy.com'), false);
    assert.strictEqual(m.hostAllowed('a.b.giphy.com'), true);
});

test('extractMedia: ambil link pertama yang valid dan rapikan teks', () => {
    const r = m.extractMedia('wkwk https://i.imgur.com/a.png, mantap');
    assert.strictEqual(r.media.url, 'https://i.imgur.com/a.png');
    assert.strictEqual(r.text, 'wkwk, mantap');
    assert.strictEqual(m.extractMedia('tidak ada link https://evil.com/a.gif'), null);
    assert.strictEqual(m.extractMedia('https://evil.com/x.gif https://i.imgur.com/ok.gif').media.url, 'https://i.imgur.com/ok.gif');
});

test('readCommentBody: teks saja, media eksplisit, media dari teks, kosong, terlalu panjang', () => {
    assert.deepStrictEqual(readCommentBody({ text: ' halo ' }, 'Komentar'), { text: 'halo', media: null });
    const g = readCommentBody({ text: '', media: 'https://media.tenor.com/x/y.gif' }, 'Komentar');
    assert.strictEqual(g.text, ''); assert.strictEqual(g.media.kind, 'gif');
    const p = readCommentBody({ text: 'https://i.imgur.com/a.png' }, 'Komentar');
    assert.strictEqual(p.text, ''); assert.strictEqual(p.media.url, 'https://i.imgur.com/a.png');
    assert.ok(readCommentBody({ text: '   ' }, 'Komentar').error);
    assert.ok(readCommentBody({}, 'Balasan').error);
    assert.ok(readCommentBody({ text: 'x'.repeat(501) }, 'Komentar').error);
    assert.ok(readCommentBody({ text: 'a', media: 'https://evil.com/a.gif' }, 'Komentar').error);
    assert.ok(readCommentBody({ text: { $ne: 1 } }, 'Komentar').error);
});

const arr = (a = []) => Object.assign(a, { pull(x) { const i = this.indexOf(x); if (i >= 0) this.splice(i, 1); } });

test('applyReaction: baru, ganti, hapus; notifikasi hanya untuk reaksi baru', () => {
    const n = { reactions: [], likes: arr() };
    assert.deepStrictEqual(applyReaction(n, 'budi', 'love'), { added: true });
    assert.deepStrictEqual(n.reactions, [{ username: 'budi', type: 'love' }]);
    assert.deepStrictEqual(applyReaction(n, 'budi', 'fire'), { added: false });   // ganti
    assert.strictEqual(n.reactions[0].type, 'fire');
    assert.deepStrictEqual(applyReaction(n, 'budi', 'fire'), { added: false });   // sama -> hapus
    assert.strictEqual(n.reactions.length, 0);
});

test('applyReaction: like lama diperlakukan sebagai reaksi like (tidak dobel)', () => {
    const n = { reactions: [], likes: arr(['ani', 'budi']) };
    applyReaction(n, 'ani', 'love');                   // ganti dari like lama -> love
    assert.deepStrictEqual([...n.likes], ['budi']);
    assert.deepStrictEqual(n.reactions, [{ username: 'ani', type: 'love' }]);
    applyReaction(n, 'budi', 'like');                  // sama dengan like lama -> hapus
    assert.deepStrictEqual([...n.likes], []);
    assert.strictEqual(n.reactions.length, 1);
    assert.deepStrictEqual(mergeReactions(n.reactions, ['cici', 'ani']), [{ username: 'ani', type: 'love' }, { username: 'cici', type: 'like' }]);
});

function fakeLib(seed = {}) {
    const rows = new Map(Object.entries(seed));
    return {
        rows,
        findOne: (f) => ({ select: () => ({ lean: async () => rows.get(f.url) || null }) }),
        updateOne: async (f, u) => { const r = rows.get(f.url); if (r && u.$inc) r.uses += u.$inc.uses; },
        countDocuments: async (f) => [...rows.values()].filter((r) => r.addedBy === f.addedBy).length,
        create: async (d) => { rows.set(d.url, { ...d }); }
    };
}

test('addToLibrary: tambah baru, hitung pemakaian, tolak yang diblokir, batas harian', async () => {
    const lib = fakeLib();
    assert.deepStrictEqual(await addToLibrary(lib, 'https://media.giphy.com/a.gif', 'ani'), { ok: true, created: true });
    assert.strictEqual(lib.rows.get('https://media.giphy.com/a.gif').uses, 1);
    assert.deepStrictEqual(await addToLibrary(lib, 'https://media.giphy.com/a.gif', 'budi'), { ok: true, created: false });
    assert.strictEqual(lib.rows.get('https://media.giphy.com/a.gif').uses, 2);
    lib.rows.set('https://media.giphy.com/bad.gif', { blocked: true, uses: 0 });
    assert.deepStrictEqual(await addToLibrary(lib, 'https://media.giphy.com/bad.gif', 'ani'), { ok: false, reason: 'blocked' });
    const full = fakeLib();
    for (let i = 0; i < DAILY_ADD_LIMIT; i++) full.rows.set('u' + i, { addedBy: 'rajin', uses: 0 });
    assert.deepStrictEqual(await addToLibrary(full, 'https://media.giphy.com/new.gif', 'rajin'), { ok: false, reason: 'limit' });
});

test('CSP img-src memuat host media terdaftar', () => {
    const src = m.cspSources();
    assert.ok(src.includes('https://*.giphy.com'));
    assert.ok(src.includes('https://res.cloudinary.com'));
    assert.ok(src.every((s) => s.startsWith('https://')));
});
