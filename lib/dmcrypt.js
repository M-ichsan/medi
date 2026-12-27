'use strict';
// =================================================
// ENKRIPSI ISI PESAN (DM & grup) di database — AES-256-GCM, kunci acak 12-byte IV per pesan.
//   Format tersimpan:  e1:<idKunci 8 hex>:<iv>:<tag>:<ciphertext>   (base64url)
//   Yang dienkripsi: Message.text dan Message.replyTo.text (kutipan balasan).
// Kunci:
//   1) MESSAGE_KEY (env, 32 byte dalam base64 atau 64 hex) -> DISARANKAN: kunci terpisah dari database.
//      Buat dengan:  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
//   2) Kalau MESSAGE_KEY kosong: kunci acak dibuat otomatis sekali & disimpan di koleksi serverkeys (lebih lemah:
//      kunci ikut tersimpan di database yang sama; tetap menutup kebocoran koleksi pesan saja / dump parsial).
//   MESSAGE_KEY_OLD (opsional, pisah koma): kunci lama untuk rotasi — hanya dipakai membaca.
// Pesan lama (teks polos) tetap terbaca dan dienkripsi otomatis di background (migrateExisting).
// Gagal tertutup: tanpa kunci siap, menulis pesan melempar error (tidak pernah menyimpan teks polos).
// =================================================
const crypto = require('crypto');

const RE = /^e1:([0-9a-f]{8}):([A-Za-z0-9_-]{16}):([A-Za-z0-9_-]{22}):([A-Za-z0-9_-]+)$/;
const PREFIX_RE = /^e1:[0-9a-f]{8}:/;
const AAD = Buffer.from('medi-msg-v1');
const UNREADABLE = '[pesan tidak bisa dibaca]';
const NO_KEY = '[pesan terenkripsi: kunci tidak tersedia]';

const ring = new Map();      // kid -> Buffer(32)
let primary = null;          // { kid, key }

const kidOf = (key) => crypto.createHash('sha256').update(key).digest('hex').slice(0, 8);

function parseKey(s, label) {
    const str = String(s || '').trim();
    let buf = null;
    if (/^[0-9a-fA-F]{64}$/.test(str)) buf = Buffer.from(str, 'hex');
    else { try { buf = Buffer.from(str, 'base64'); } catch (_) { buf = null; } }
    if (!buf || buf.length !== 32) throw new Error(`${label} harus 32 byte (base64 atau 64 karakter hex).`);
    return buf;
}
function add(key) { const kid = kidOf(key); ring.set(kid, key); return { kid, key }; }

function reset() { ring.clear(); primary = null; }
const ready = () => primary !== null;

// env: { MESSAGE_KEY, MESSAGE_KEY_OLD }, ServerKey: model (boleh null di uji)
async function init({ ServerKey, env = process.env, log = console } = {}) {
    reset();
    String(env.MESSAGE_KEY_OLD || '').split(',').map((s) => s.trim()).filter(Boolean).forEach((s) => add(parseKey(s, 'MESSAGE_KEY_OLD')));
    let envKey = null;
    if (String(env.MESSAGE_KEY || '').trim()) envKey = add(parseKey(env.MESSAGE_KEY, 'MESSAGE_KEY'));
    let dbRow = null;
    if (ServerKey) dbRow = await ServerKey.findOne({ name: 'dm-key' }).lean();
    if (dbRow && dbRow.data && dbRow.data.key) add(parseKey(dbRow.data.key, 'kunci database'));     // selalu bisa dibaca (pesan lama)
    if (envKey) { primary = envKey; return { source: 'env' }; }
    if (!ServerKey) throw new Error('Tidak ada MESSAGE_KEY dan tidak ada penyimpanan kunci.');
    if (!dbRow) {
        const fresh = crypto.randomBytes(32).toString('base64');
        await ServerKey.updateOne({ name: 'dm-key' }, { $setOnInsert: { name: 'dm-key', data: { key: fresh } } }, { upsert: true });
        dbRow = await ServerKey.findOne({ name: 'dm-key' }).lean();      // kalau dua proses balapan, semua memakai yang tersimpan
        add(parseKey(dbRow.data.key, 'kunci database'));
    }
    primary = { kid: kidOf(parseKey(dbRow.data.key, 'kunci database')), key: parseKey(dbRow.data.key, 'kunci database') };
    log.warn && log.warn('[DM] MESSAGE_KEY belum diset: kunci enkripsi disimpan di database. Disarankan mengisi MESSAGE_KEY di Secrets agar kunci terpisah dari database.');
    return { source: 'db' };
}

function enc(text) {
    if (text === null || text === undefined || text === '') return text;
    if (typeof text !== 'string') return text;
    if (!primary) throw new Error('Kunci enkripsi pesan belum siap.');
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', primary.key, iv);
    c.setAAD(AAD);
    const ct = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    const b = (x) => x.toString('base64url');
    return `e1:${primary.kid}:${b(iv)}:${b(c.getAuthTag())}:${b(ct)}`;
}

function dec(value) {
    if (typeof value !== 'string') return value;
    const m = RE.exec(value);
    if (!m) return value;                                     // teks polos lama
    const key = ring.get(m[1]);
    if (!key) return NO_KEY;
    try {
        const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(m[2], 'base64url'));
        d.setAAD(AAD); d.setAuthTag(Buffer.from(m[3], 'base64url'));
        return Buffer.concat([d.update(Buffer.from(m[4], 'base64url')), d.final()]).toString('utf8');
    } catch (_) { return UNREADABLE; }
}

// Untuk objek polos (lean / aggregate / hasil toObject): ubah text & replyTo.text jadi teks asli. Mengembalikan objek yang sama.
function decryptMessage(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    if (typeof obj.text === 'string') obj.text = dec(obj.text);
    if (obj.replyTo && typeof obj.replyTo.text === 'string') obj.replyTo.text = dec(obj.replyTo.text);
    return obj;
}

// Enkripsi pesan lama yang masih teks polos, bertahap. Aman diulang. Memakai driver langsung (tanpa setter Mongoose).
async function migrateExisting(Message, { batch = 200, maxBatches = 100000, log = console } = {}) {
    const col = Message.collection;
    const plain = (f) => ({ [f]: { $type: 'string', $ne: '', $not: PREFIX_RE } });
    const filter = { $or: [plain('text'), plain('replyTo.text')] };
    let done = 0;
    for (let i = 0; i < maxBatches; i++) {
        const rows = await col.find(filter, { projection: { text: 1, 'replyTo.text': 1 } }).limit(batch).toArray();
        if (!rows.length) break;
        const ops = rows.map((r) => {
            const set = {};
            if (typeof r.text === 'string' && r.text !== '' && !PREFIX_RE.test(r.text)) set.text = enc(r.text);
            if (r.replyTo && typeof r.replyTo.text === 'string' && r.replyTo.text !== '' && !PREFIX_RE.test(r.replyTo.text)) set['replyTo.text'] = enc(r.replyTo.text);
            return { updateOne: { filter: { _id: r._id }, update: { $set: set } } };
        }).filter((o) => Object.keys(o.updateOne.update.$set).length);
        if (!ops.length) break;
        const res = await col.bulkWrite(ops, { ordered: false });
        const n = (res.modifiedCount !== undefined ? res.modifiedCount : res.nModified) || 0;
        done += n;
        if (!n) break;                                         // tidak ada kemajuan: hentikan, jangan berputar selamanya
        await new Promise((r) => setImmediate(r));
    }
    if (done && log.log) log.log(`[DM] ${done} pesan lama dienkripsi.`);
    return done;
}

module.exports = { init, enc, dec, decryptMessage, migrateExisting, ready, reset, isEncrypted: (s) => typeof s === 'string' && RE.test(s), _ring: ring, UNREADABLE, NO_KEY };
