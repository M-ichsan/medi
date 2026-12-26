'use strict';
// Perpustakaan GIF bersama (Medi GIFs). Semua fungsi menelan error: urusan perpustakaan tidak boleh menggagalkan komentar.
const DAILY_ADD_LIMIT = 30;
const REPORT_THRESHOLD = 3;   // laporan dari orang berbeda -> GIF otomatis disembunyikan dari perpustakaan sampai admin memutuskan

async function addToLibrary(GifLibrary, url, username, { count = true } = {}) {
    try {
        const existing = await GifLibrary.findOne({ url }).select('blocked').lean();
        if (existing && existing.blocked) return { ok: false, reason: 'blocked' };
        if (existing) {
            if (count) await GifLibrary.updateOne({ url }, { $inc: { uses: 1 } });
            return { ok: true, created: false };
        }
        const since = new Date(Date.now() - 24 * 3600 * 1000);
        const mine = await GifLibrary.countDocuments({ addedBy: username, createdAt: { $gte: since } });
        if (mine >= DAILY_ADD_LIMIT) return { ok: false, reason: 'limit' };
        await GifLibrary.create({ url, addedBy: username, uses: count ? 1 : 0 });
        return { ok: true, created: true };
    } catch (err) {
        if (err && err.code === 11000) return { ok: true, created: false }; // balapan dua request
        console.error('[GIFS] gagal:', err && err.message);
        return { ok: false, reason: 'error' };
    }
}

// Apakah URL ini sudah diblokir admin? (dipakai komentar & chat supaya GIF yang diblokir tidak bisa diposting ulang)
async function isBlocked(GifLibrary, url) {
    try { return !!(await GifLibrary.findOne({ url, blocked: true }).select('_id').lean()); }
    catch (_) { return false; }
}

// Laporkan GIF/gambar. Satu laporan per orang ($addToSet). Mencapai ambang -> hidden=true (hilang dari pemilih GIF).
// Mengembalikan { ok, count, hidden } atau { ok:false, reason }.
async function reportMedia(GifLibrary, media, username, threshold = REPORT_THRESHOLD) {
    const run = () => GifLibrary.findOneAndUpdate(
        { url: media.url },
        { $addToSet: { reports: username }, $setOnInsert: { kind: media.kind, addedBy: '', uses: 0 } },
        { upsert: true, new: true }
    ).lean();
    try {
        let doc;
        try { doc = await run(); } catch (err) { if (err && err.code === 11000) doc = await run(); else throw err; }
        if (!doc) return { ok: false, reason: 'error' };
        if (doc.blocked) return { ok: true, count: (doc.reports || []).length, hidden: true };
        const count = (doc.reports || []).length;
        let hidden = !!doc.hidden;
        if (!hidden && count >= threshold) {
            await GifLibrary.updateOne({ _id: doc._id }, { $set: { hidden: true } });
            hidden = true;
        }
        return { ok: true, count, hidden };
    } catch (err) {
        console.error('[GIFS] gagal lapor:', err && err.message);
        return { ok: false, reason: 'error' };
    }
}

module.exports = { addToLibrary, isBlocked, reportMedia, DAILY_ADD_LIMIT, REPORT_THRESHOLD };
