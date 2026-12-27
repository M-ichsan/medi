'use strict';
// Laporan GIF (ambang otomatis) + GIF/gambar-link di pesan chat, dengan model palsu di memori.
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const fake = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };

// ---- GifLibrary palsu ----
const rows = new Map();
const lean = (v) => ({ lean: async () => v });
const GifLibrary = {
    rows,
    findOneAndUpdate(f, u) {
        let d = rows.get(f.url);
        if (!d) { d = { _id: 'id' + rows.size, url: f.url, reports: [], hidden: false, blocked: false, ...(u.$setOnInsert || {}) }; rows.set(f.url, d); }
        if (u.$addToSet && u.$addToSet.reports && !d.reports.includes(u.$addToSet.reports)) d.reports.push(u.$addToSet.reports);
        return lean({ ...d, reports: [...d.reports] });
    },
    async updateOne(f, u) { const d = [...rows.values()].find((x) => x._id === f._id || x.url === f.url); if (d && u.$set) Object.assign(d, u.$set); if (d && u.$inc) d.uses = (d.uses || 0) + u.$inc.uses; },
    findOne(f) { const d = rows.get(f.url); const ok = d && (f.blocked === undefined || d.blocked === f.blocked); return { select: () => lean(ok ? d : null), lean: async () => (ok ? d : null) }; },
    async countDocuments() { return 0; },
    async create(o) { rows.set(o.url, { _id: 'id' + rows.size, reports: [], hidden: false, blocked: false, ...o }); }
};

const { reportMedia, isBlocked, REPORT_THRESHOLD } = require('../lib/gifs');
const GIF = { url: 'https://media.giphy.com/x/a.gif', kind: 'gif' };

test('laporan: satu laporan per orang, sembunyi otomatis di 3 pelapor berbeda', async () => {
    rows.clear();
    let r = await reportMedia(GifLibrary, GIF, 'ani');
    assert.deepStrictEqual(r, { ok: true, count: 1, hidden: false });
    r = await reportMedia(GifLibrary, GIF, 'ani');          // pelapor sama tidak menambah
    assert.strictEqual(r.count, 1);
    r = await reportMedia(GifLibrary, GIF, 'budi');
    assert.strictEqual(r.hidden, false);
    r = await reportMedia(GifLibrary, GIF, 'cici');
    assert.deepStrictEqual(r, { ok: true, count: REPORT_THRESHOLD, hidden: true });
    assert.strictEqual(rows.get(GIF.url).hidden, true);
});

test('laporan untuk URL yang belum ada di perpustakaan membuat catatan baru (tanpa pemilik)', async () => {
    rows.clear();
    const img = { url: 'https://i.imgur.com/z.png', kind: 'image' };
    const r = await reportMedia(GifLibrary, img, 'ani');
    assert.strictEqual(r.ok, true);
    assert.strictEqual(rows.get(img.url).kind, 'image');
    assert.strictEqual(rows.get(img.url).addedBy, '');
});

test('GIF yang sudah diblokir: laporan tidak mengubah apa pun & isBlocked true', async () => {
    rows.clear();
    rows.set(GIF.url, { _id: 'b', url: GIF.url, blocked: true, reports: [], hidden: false });
    const r = await reportMedia(GifLibrary, GIF, 'ani');
    assert.strictEqual(r.ok, true);
    assert.strictEqual(await isBlocked(GifLibrary, GIF.url), true);
    assert.strictEqual(await isBlocked(GifLibrary, 'https://media.giphy.com/other.gif'), false);
});

test('error database tidak melempar (dikembalikan sebagai ok:false)', async () => {
    const broken = { findOneAndUpdate: () => { throw new Error('db down'); } };
    const origErr = console.error; console.error = () => {};
    try { assert.deepStrictEqual(await reportMedia(broken, GIF, 'ani'), { ok: false, reason: 'error' }); } finally { console.error = origErr; }
});

// ---- pesan chat dengan media ----
const saved = [];
class FakeMessage {
    constructor(d) { Object.assign(this, d); this._id = 'm' + saved.length; this.read = false; }
    async save() { saved.push(this); return this; }
    toObject() { return { ...this }; }
}
FakeMessage.findByIdAndUpdate = async () => {};
fake('Message', FakeMessage);
fake('User', { findOne: (f) => ({ select: () => lean({ username: f.username, friends: [], settings: {}, profilePic: '' }) }), find: () => ({ select: () => lean([]) }) });
fake('Group', { findById: () => lean(null) });
fake('GifLibrary', GifLibrary);
fake('lib/privacy', { isBlockedBetween: async () => false, getHiddenAuthors: async () => [] });
const { sendMessage, MessageError } = require('../lib/messaging');
test.before(() => require('../lib/dmcrypt').init({ ServerKey: null, env: { MESSAGE_KEY: Buffer.alloc(32, 7).toString('base64') } }));

const io = () => { const out = []; return { out, sockets: { adapter: { rooms: new Map() } }, to(r) { return { emit: (e, p) => out.push({ r, e, p }) }; } }; };

test('chat: media eksplisit disimpan, notifikasi "mengirim GIF", GIF masuk perpustakaan', async () => {
    rows.clear(); saved.length = 0;
    const i = io();
    const msg = await sendMessage(i, 'ani', { to: 'budi', text: '', media: GIF.url });
    assert.strictEqual(msg.media, GIF.url);
    assert.strictEqual(saved.length, 1);
    const push = i.out.find((x) => x.e === 'push_notif');
    assert.strictEqual(push.p.text, 'mengirim GIF');
    await new Promise((r) => setImmediate(r));
    assert.ok(rows.has(GIF.url));
});

test('chat: link GIF yang ditempel di teks otomatis jadi media', async () => {
    rows.clear(); saved.length = 0;
    const msg = await sendMessage(io(), 'ani', { to: 'budi', text: 'wkwk ' + GIF.url });
    assert.strictEqual(msg.media, GIF.url);
    assert.strictEqual(msg.text, 'wkwk');
});

test('chat: host tidak terdaftar, URL aneh, dan GIF diblokir ditolak', async () => {
    rows.clear(); saved.length = 0;
    await assert.rejects(sendMessage(io(), 'ani', { to: 'budi', media: 'https://evil.com/a.gif' }), (e) => e instanceof MessageError);
    await assert.rejects(sendMessage(io(), 'ani', { to: 'budi', media: { $ne: 1 } }), (e) => e instanceof MessageError);
    rows.set(GIF.url, { _id: 'b', url: GIF.url, blocked: true, reports: [], hidden: false });
    await assert.rejects(sendMessage(io(), 'ani', { to: 'budi', media: GIF.url }), /diblokir/);
    assert.strictEqual(saved.length, 0);
});

test('chat: link teks dari host tidak terdaftar tetap teks biasa', async () => {
    rows.clear(); saved.length = 0;
    const msg = await sendMessage(io(), 'ani', { to: 'budi', text: 'lihat https://evil.com/a.gif' });
    assert.ok(!msg.media);
    assert.strictEqual(msg.text, 'lihat https://evil.com/a.gif');
});
