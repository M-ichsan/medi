'use strict';
// =================================================
// INTI CADANGAN DATABASE — murni (db & EJSON disuntik), jadi bisa dites tanpa MongoDB sungguhan.
// Format: NDJSON, satu dokumen per baris:  {"c":"users","d":{...EJSON...}}
// EJSON dipakai supaya ObjectId & Date kembali ke tipe aslinya saat restore.
// Koleksi "sessions" TIDAK ikut dicadangkan (token login tidak perlu ada di file cadangan).
// =================================================
const DEFAULT_EXCLUDE = ['sessions'];
const BATCH = 500;

async function* dumpLines(db, EJSON, opts = {}) {
    const exclude = new Set(opts.exclude || DEFAULT_EXCLUDE);
    const cols = (await db.listCollections({}, { nameOnly: true }).toArray())
        .map((c) => c.name).filter((n) => !n.startsWith('system.') && !exclude.has(n)).sort();
    for (const name of cols) {
        const cursor = db.collection(name).find({});
        for await (const doc of cursor) {
            yield JSON.stringify({ c: name, d: EJSON.serialize(doc, { relaxed: false }) }) + '\n';
        }
    }
}

function parseLine(line, EJSON) {
    const t = String(line).trim();
    if (!t) return null;
    const o = JSON.parse(t);
    if (!o || typeof o.c !== 'string' || !o.d || typeof o.d !== 'object') throw new Error('Baris cadangan tidak valid');
    return { collection: o.c, doc: EJSON.deserialize(o.d, { relaxed: false }) };
}

// lines: async iterable berisi baris teks. Mengembalikan { collection: jumlahDokumen }.
// Secara default MENOLAK memulihkan ke koleksi yang sudah berisi data (aman dari salah pencet); pakai { drop: true } untuk menimpa.
async function restoreLines(db, lines, EJSON, opts = {}) {
    const counts = {};
    const buffers = {};
    const checked = new Set();

    async function flush(name) {
        const buf = buffers[name];
        if (!buf || !buf.length) return;
        buffers[name] = [];
        await db.collection(name).insertMany(buf, { ordered: false });
    }
    async function prepare(name) {
        if (checked.has(name)) return;
        checked.add(name);
        const existing = await db.collection(name).countDocuments({}, { limit: 1 });
        if (existing > 0) {
            if (!opts.drop) throw new Error(`Koleksi "${name}" sudah berisi data. Jalankan lagi dengan --drop kalau memang mau menimpanya.`);
            await db.collection(name).deleteMany({});
        }
    }

    for await (const line of lines) {
        const row = parseLine(line, EJSON);
        if (!row) continue;
        await prepare(row.collection);
        (buffers[row.collection] = buffers[row.collection] || []).push(row.doc);
        counts[row.collection] = (counts[row.collection] || 0) + 1;
        if (buffers[row.collection].length >= BATCH) await flush(row.collection);
    }
    for (const name of Object.keys(buffers)) await flush(name);
    return counts;
}

// memecah stream teks (potongan sembarang) menjadi baris
async function* splitLines(chunks) {
    let rest = '';
    for await (const chunk of chunks) {
        rest += chunk;
        let i;
        while ((i = rest.indexOf('\n')) >= 0) { yield rest.slice(0, i); rest = rest.slice(i + 1); }
    }
    if (rest) yield rest;
}

const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-'); // 20261211-051600

module.exports = { dumpLines, parseLine, restoreLines, splitLines, stamp, DEFAULT_EXCLUDE };
