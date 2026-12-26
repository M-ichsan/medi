'use strict';
// =================================================
// CADANGAN OTOMATIS HARIAN KE CLOUDINARY (opsional, default MATI)
// Aktifkan dengan env  BACKUP_CLOUDINARY=on  — memakai akun Cloudinary yang sudah ada, tanpa akun baru.
// File diunggah sebagai "raw" bertipe PRIVATE (tidak bisa dibuka lewat URL biasa). Batas file raw Cloudinary gratis ±10 MB;
// kalau hasil kompresi lebih besar dari ±9 MB, cadangan dilewati dan dicatat di log (saatnya pindah ke cadangan lokal / Atlas berbayar).
// Cadangan lebih dari 14 hari otomatis dihapus.
// =================================================
const zlib = require('zlib');
const { dumpLines, stamp } = require('./backup-core');

const FOLDER = 'medi-backups';
const MAX_BYTES = 9 * 1024 * 1024;
const KEEP_DAYS = 14;
const MIN_GAP_MS = 23 * 60 * 60 * 1000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 3 * 60 * 1000; // Hugging Face sering restart; jadi cek tak lama setelah start

async function buildArchive(db, EJSON) {
    const gz = zlib.createGzip();
    const chunks = [];
    gz.on('data', (c) => chunks.push(c));
    const done = new Promise((resolve, reject) => { gz.on('end', resolve); gz.on('error', reject); });
    for await (const line of dumpLines(db, EJSON)) {
        if (!gz.write(line)) await new Promise((r) => gz.once('drain', r));
    }
    gz.end();
    await done;
    return Buffer.concat(chunks);
}

// uploader: { list() -> [{publicId, createdAt}], upload(buffer, publicId), destroy(publicId) }
async function runOnce({ db, EJSON, uploader, now = Date.now(), log = console }) {
    const existing = await uploader.list();
    const newest = existing.reduce((m, f) => Math.max(m, new Date(f.createdAt).getTime()), 0);
    if (newest && now - newest < MIN_GAP_MS) return { status: 'skipped-recent' };

    const buf = await buildArchive(db, EJSON);
    if (buf.length > MAX_BYTES) {
        log.warn(`[BACKUP] dilewati: ukuran ${Math.round(buf.length / 1024 / 1024)} MB melebihi batas Cloudinary. Pakai "npm run backup" dari komputermu.`);
        return { status: 'too-big', bytes: buf.length };
    }
    const id = `${FOLDER}/medi-${stamp(new Date(now))}`;
    await uploader.upload(buf, id);

    const cutoff = now - KEEP_DAYS * 24 * 60 * 60 * 1000;
    let removed = 0;
    for (const f of existing) {
        if (new Date(f.createdAt).getTime() < cutoff) { await uploader.destroy(f.publicId).catch(() => {}); removed++; }
    }
    log.log(`[BACKUP] cadangan harian terunggah (${Math.round(buf.length / 1024)} KB), ${removed} yang lama dihapus.`);
    return { status: 'uploaded', bytes: buf.length, removed, id };
}

function cloudinaryUploader() {
    require('./upload'); // memastikan cloudinary.config terpasang
    const { v2: cloudinary } = require('cloudinary');
    return {
        async list() {
            const r = await cloudinary.api.resources({ resource_type: 'raw', type: 'private', prefix: FOLDER + '/', max_results: 100 });
            return (r.resources || []).map((x) => ({ publicId: x.public_id, createdAt: x.created_at }));
        },
        upload(buffer, publicId) {
            return new Promise((resolve, reject) => {
                cloudinary.uploader.upload_stream(
                    { resource_type: 'raw', type: 'private', public_id: publicId + '.ndjson.gz', overwrite: false },
                    (err, res) => (err ? reject(err) : resolve(res))
                ).end(buffer);
            });
        },
        destroy(publicId) {
            return cloudinary.uploader.destroy(publicId, { resource_type: 'raw', type: 'private' });
        }
    };
}

function startNightlyBackup({ db, EJSON, uploader = cloudinaryUploader(), log = console }) {
    let running = false;
    const tick = async () => {
        if (running) return;
        running = true;
        try { await runOnce({ db, EJSON, uploader, log }); }
        catch (err) { log.error('[BACKUP] gagal:', err && err.message); }
        finally { running = false; }
    };
    setTimeout(tick, FIRST_CHECK_MS).unref();
    setInterval(tick, CHECK_EVERY_MS).unref();
    log.log('[BACKUP] cadangan harian ke Cloudinary AKTIF.');
}

module.exports = { runOnce, startNightlyBackup, buildArchive, MAX_BYTES, KEEP_DAYS, MIN_GAP_MS };
