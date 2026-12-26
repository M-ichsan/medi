'use strict';
// =================================================
// STORY 24 JAM — dulu memakai TTL index MongoDB (dokumen hilang, tapi foto di Cloudinary tertinggal).
// Sekarang: TTL index dihapus (migrasi), dan sapuan berkala ini menghapus story yang lewat 24 jam
// beserta fotonya. Story kedaluwarsa juga disembunyikan dari semua query lewat batas `storyCutoff()`.
// =================================================
const DAY_MS = 24 * 60 * 60 * 1000;
const storyCutoff = (now = Date.now()) => new Date(now - DAY_MS);

// Hapus TTL index lama pada createdAt (idempoten). -> true kalau ada yang dihapus
async function dropLegacyTtlIndex(Story) {
    let indexes;
    try { indexes = await Story.collection.indexes(); }
    catch (err) { if (err && (err.codeName === 'NamespaceNotFound' || err.code === 26)) return false; throw err; }
    const ttl = indexes.filter((ix) => ix.expireAfterSeconds !== undefined && ix.key && ix.key.createdAt === 1);
    for (const ix of ttl) await Story.collection.dropIndex(ix.name);
    return ttl.length > 0;
}

// Satu putaran sapuan. `schedule(urls)` = scheduleCleanup. -> jumlah story yang dihapus
async function sweepOnce(Story, schedule, { now = Date.now(), batch = 200 } = {}) {
    const old = await Story.find({ createdAt: { $lt: storyCutoff(now) } }).select('_id imageUrl').limit(batch).lean();
    if (!old.length) return 0;
    await Story.deleteMany({ _id: { $in: old.map((s) => s._id) } });
    schedule(old.map((s) => s.imageUrl));
    return old.length;
}

function startStorySweeper(Story, schedule, { everyMs = 2 * 60 * 1000 } = {}) {
    let busy = false;
    const tick = async () => {
        if (busy) return; busy = true;
        try { let n; do { n = await sweepOnce(Story, schedule); } while (n >= 200); }
        catch (err) { console.error('[STORY] sapuan gagal:', err && err.message); }
        finally { busy = false; }
    };
    const timer = setInterval(tick, everyMs);
    if (timer.unref) timer.unref();
    tick();
    return timer;
}

module.exports = { storyCutoff, dropLegacyTtlIndex, sweepOnce, startStorySweeper, DAY_MS };
