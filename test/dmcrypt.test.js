'use strict';
// Enkripsi pesan di database: AES-256-GCM, kunci env / otomatis, pesan lama, migrasi, pencarian, dan kabel ke model & route.
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const fake = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
const dm = require('../lib/dmcrypt');
const K1 = Buffer.alloc(32, 1).toString('base64'), K2 = Buffer.alloc(32, 2).toString('hex');
const quiet = { warn() {}, log() {} };
const memKeys = () => { const m = new Map(); return { m, findOne: () => ({ lean: async () => m.get('dm-key') || null }), updateOne: async (q, u) => { if (!m.has('dm-key')) m.set('dm-key', u.$setOnInsert); } }; };

test('kunci env: bolak-balik, unicode, kosong/null dibiarkan, tiap pesan ciphertext beda', async () => {
    await dm.init({ ServerKey: null, env: { MESSAGE_KEY: K1 }, log: quiet });
    for (const t of ['halo dunia', 'emoji 😀🔥 — “kutip”', 'x'.repeat(2000), 'e1:bukan:ciphertext', '<script>alert(1)</script>']) {
        const c = dm.enc(t); assert.ok(dm.isEncrypted(c), t); assert.ok(!c.includes(t.slice(0, 8)) || t.length < 3); assert.strictEqual(dm.dec(c), t);
    }
    assert.strictEqual(dm.enc(''), ''); assert.strictEqual(dm.enc(null), null); assert.strictEqual(dm.enc(undefined), undefined);
    assert.notStrictEqual(dm.enc('sama'), dm.enc('sama'));
    assert.match(dm.enc('a'), /^e1:[0-9a-f]{8}:[\w-]{16}:[\w-]{22}:[\w-]+$/);
});

test('dec: teks polos lama lolos apa adanya; ciphertext rusak/diubah -> penanda, bukan data mentah', async () => {
    await dm.init({ ServerKey: null, env: { MESSAGE_KEY: K1 }, log: quiet });
    assert.strictEqual(dm.dec('pesan lama polos'), 'pesan lama polos'); assert.strictEqual(dm.dec(''), ''); assert.strictEqual(dm.dec(null), null); assert.strictEqual(dm.dec(5), 5);
    const c = dm.enc('rahasia'); const parts = c.split(':');
    const flip = (s) => s.slice(0, -2) + (s.slice(-2) === 'AA' ? 'BB' : 'AA');
    assert.strictEqual(dm.dec([...parts.slice(0, 4), flip(parts[4])].join(':')), dm.UNREADABLE);        // isi diubah
    assert.strictEqual(dm.dec([...parts.slice(0, 3), flip(parts[3]), parts[4]].join(':')), dm.UNREADABLE); // tag diubah
    assert.strictEqual(dm.dec(['e1', 'deadbeef', ...parts.slice(2)].join(':')), dm.NO_KEY);               // kunci tidak dikenal
});

test('kunci acak otomatis dipakai bila MESSAGE_KEY kosong: dibuat sekali, dipakai ulang, peringatan dicetak', async () => {
    const store = memKeys(); const warns = [];
    const r1 = await dm.init({ ServerKey: store, env: {}, log: { warn: (m) => warns.push(m) } });
    assert.strictEqual(r1.source, 'db'); assert.ok(store.m.has('dm-key')); assert.match(warns[0], /MESSAGE_KEY/);
    const c = dm.enc('simpan'); const saved = store.m.get('dm-key').data.key;
    await dm.init({ ServerKey: store, env: {}, log: quiet });                  // restart
    assert.strictEqual(store.m.get('dm-key').data.key, saved); assert.strictEqual(dm.dec(c), 'simpan');
});

test('pindah ke MESSAGE_KEY: pesan lama (kunci database) tetap terbaca, pesan baru pakai kunci env; rotasi lewat MESSAGE_KEY_OLD', async () => {
    const store = memKeys();
    await dm.init({ ServerKey: store, env: {}, log: quiet }); const oldC = dm.enc('dari kunci db');
    await dm.init({ ServerKey: store, env: { MESSAGE_KEY: K1 }, log: quiet });
    assert.strictEqual(dm.dec(oldC), 'dari kunci db');
    const c1 = dm.enc('kunci env'); assert.notStrictEqual(c1.split(':')[1], oldC.split(':')[1]);
    await dm.init({ ServerKey: null, env: { MESSAGE_KEY: K2, MESSAGE_KEY_OLD: K1 }, log: quiet });       // rotasi
    assert.strictEqual(dm.dec(c1), 'kunci env'); assert.strictEqual(dm.dec(oldC), dm.NO_KEY);             // tanpa akses ke kunci db lagi
    await dm.init({ ServerKey: null, env: { MESSAGE_KEY: K2 }, log: quiet });
    assert.strictEqual(dm.dec(c1), dm.NO_KEY);
});

test('MESSAGE_KEY salah panjang/format -> init menolak (server tidak jalan dengan kunci lemah)', async () => {
    for (const bad of ['pendek', Buffer.alloc(16).toString('base64'), 'zz'.repeat(32), Buffer.alloc(33).toString('base64')]) {
        await assert.rejects(dm.init({ ServerKey: null, env: { MESSAGE_KEY: bad }, log: quiet }), /32 byte/, bad);
    }
    await assert.rejects(dm.init({ ServerKey: null, env: { MESSAGE_KEY: K1, MESSAGE_KEY_OLD: 'abc' }, log: quiet }), /32 byte/);
    await assert.rejects(dm.init({ ServerKey: null, env: {}, log: quiet }), /MESSAGE_KEY/);
});

test('gagal tertutup: kunci belum siap -> enc melempar (tidak pernah menyimpan teks polos)', () => {
    dm.reset(); assert.strictEqual(dm.ready(), false);
    assert.throws(() => dm.enc('rahasia'), /belum siap/);
    assert.strictEqual(dm.enc(''), '');                                          // kosong tidak butuh kunci
    assert.strictEqual(dm.dec('polos'), 'polos');
});

test('decryptMessage: text & replyTo.text; objek lain tak tersentuh; aman untuk null', async () => {
    await dm.init({ ServerKey: null, env: { MESSAGE_KEY: K1 }, log: quiet });
    const o = { _id: 1, text: dm.enc('isi'), replyTo: { msgId: 'x', text: dm.enc('kutipan'), from: 'ani' }, ref: { text: 'kartu' }, reactions: [] };
    assert.strictEqual(dm.decryptMessage(o), o);
    assert.strictEqual(o.text, 'isi'); assert.strictEqual(o.replyTo.text, 'kutipan'); assert.strictEqual(o.ref.text, 'kartu'); assert.strictEqual(o.replyTo.from, 'ani');
    assert.strictEqual(dm.decryptMessage(null), null); assert.deepStrictEqual(dm.decryptMessage({ replyTo: null, text: '' }), { replyTo: null, text: '' });
});

test('migrasi: hanya teks polos dienkripsi, yang sudah terenkripsi/kosong dilewati, aman diulang, tidak berputar tanpa kemajuan', async () => {
    await dm.init({ ServerKey: null, env: { MESSAGE_KEY: K1 }, log: quiet });
    const already = dm.enc('sudah');
    const docs = [{ _id: 1, text: 'polos satu' }, { _id: 2, text: already }, { _id: 3, text: '' }, { _id: 4, text: 'x', replyTo: { text: 'kutip polos' } }, { _id: 5, text: already, replyTo: { text: null } }, { _id: 6, replyTo: { text: 'hanya kutipan' } }];
    const hasPlain = (v) => typeof v === 'string' && v !== '' && !dm.isEncrypted(v);
    let finds = 0;
    const col = {
        find: () => { finds++; const rows = docs.filter((d) => hasPlain(d.text) || (d.replyTo && hasPlain(d.replyTo.text))); return { limit: (n) => ({ toArray: async () => rows.slice(0, n) }) }; },
        bulkWrite: async (ops) => { let n = 0; for (const o of ops) { const d = docs.find((x) => x._id === o.updateOne.filter._id); const s = o.updateOne.update.$set; if (s.text) d.text = s.text; if (s['replyTo.text']) d.replyTo.text = s['replyTo.text']; n++; } return { modifiedCount: n }; }
    };
    const total = await dm.migrateExisting({ collection: col }, { batch: 2, log: quiet });
    assert.strictEqual(total, 3);                                      // dokumen 1, 4, 6
    assert.ok(dm.isEncrypted(docs[0].text) && dm.isEncrypted(docs[3].text) && dm.isEncrypted(docs[3].replyTo.text) && dm.isEncrypted(docs[5].replyTo.text));
    assert.strictEqual(dm.dec(docs[0].text), 'polos satu'); assert.strictEqual(dm.dec(docs[3].replyTo.text), 'kutip polos');
    assert.strictEqual(docs[1].text, already); assert.strictEqual(docs[2].text, ''); assert.strictEqual(docs[4].replyTo.text, null);
    assert.strictEqual(await dm.migrateExisting({ collection: col }, { batch: 2, log: quiet }), 0);       // diulang: tidak ada kerja
    // bulkWrite yang tidak mengubah apa pun -> berhenti (tidak loop selamanya)
    const stuck = { find: () => ({ limit: () => ({ toArray: async () => [{ _id: 9, text: 'x' }] }) }), bulkWrite: async () => ({ modifiedCount: 0 }) };
    assert.strictEqual(await dm.migrateExisting({ collection: stuck }, { log: quiet, maxBatches: 50 }), 0);
});

test('model Message: text & replyTo.text pakai setter enkripsi, toJSON/toObject mendekripsi, maxlength lama dihapus', () => {
    const m = require('mongoose'); const Orig = m.Schema; const captured = [];
    m.Schema = class extends Orig { constructor(d, o) { super(d); this.opts = o; captured.push(this); } };
    m.Schema.Types = Orig.Types;
    const mf = require.resolve('../Message'); delete require.cache[mf];
    try { require('../Message'); } finally { m.Schema = Orig; delete require.cache[mf]; }
    const schema = captured[0];
    assert.strictEqual(schema.def.text.set, dm.enc); assert.strictEqual(schema.def.text.get, dm.dec); assert.strictEqual(schema.def.text.maxlength, undefined);
    assert.strictEqual(schema.def.replyTo.text.set, dm.enc); assert.strictEqual(schema.def.replyTo.text.get, dm.dec);
    return dm.init({ ServerKey: null, env: { MESSAGE_KEY: K1 }, log: quiet }).then(() => {
        const ret = { text: dm.enc('halo'), replyTo: { text: dm.enc('q') } };
        assert.strictEqual(schema.opts.toJSON.transform({}, { ...ret, replyTo: { ...ret.replyTo } }).text, 'halo');
        assert.strictEqual(schema.opts.toObject.transform({}, { ...ret, replyTo: { ...ret.replyTo } }).replyTo.text, 'q');
    });
});

// ---- route: pencarian & laporan ----
const chain = (value) => { const p = Promise.resolve(value); for (const k of ['select', 'sort', 'limit', 'lean']) p[k] = () => p; return p; };
test('pencarian chat: cocok di teks yang didekripsi (huruf besar/kecil bebas), pesan sistem dilewati, batas 30', async () => {
    await dm.init({ ServerKey: null, env: { MESSAGE_KEY: K1 }, log: quiet });
    fake('Message', { find: () => chain([]) }); fake('User', {}); fake('Group', {}); fake('UserReport', {});
    fake('lib/auth', { requireAuth: function requireAuth() {}, VIEWER_FIELDS: '' });
    fake('lib/security', { limiters: new Proxy({}, { get: () => function lim() {} }) });
    fake('lib/upload', { upload: { single: () => function up() {} } });
    fake('lib/cleanup', { scheduleCleanup() {} });
    delete require.cache[require.resolve('../routes/messages')];
    const { matchMessages } = require('../routes/messages');
    const rows = [
        { _id: 1, text: dm.enc('Kita ketemu di KAFE besok') }, { _id: 2, text: dm.enc('nggak jadi') }, { _id: 3, text: 'pesan lama polos kafe' },
        { _id: 4, text: dm.enc('kafe sistem'), system: true }, { _id: 5, text: '' }, { _id: 6, text: null }
    ];
    const hit = matchMessages(rows, ' Kafe ').map((r) => r._id);
    assert.deepStrictEqual(hit, [1, 3]);
    assert.strictEqual(matchMessages(rows, 'tidak ada').length, 0);
    const many = Array.from({ length: 80 }, (_, i) => ({ _id: i, text: dm.enc('halo ' + i) }));
    assert.strictEqual(matchMessages(many, 'halo').length, 30);
    assert.ok(!matchMessages(rows, 'e1:').length, 'ciphertext mentah tidak boleh bisa dicari');
});
