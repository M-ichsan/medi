'use strict';
// Laporan akun / pesan. Satu pelapor hanya punya SATU laporan per (akun, jenis, pesan): melapor lagi memperbarui laporan lamanya.
const REASONS = ['spam', 'pelecehan', 'konten_dewasa', 'penipuan', 'menyamar', 'lainnya'];
const DAILY_LIMIT = 20;

const clip = (s, n) => String(s === undefined || s === null ? '' : s).trim().slice(0, n);

function parseReport(body) {
    const reason = body && body.reason;
    if (typeof reason !== 'string' || !REASONS.includes(reason)) return { error: 'Pilih alasan laporan.' };
    return { value: { reason, note: clip(body.note, 200) } };
}

// -> { ok:true } | { ok:false, reason:'limit'|'error' }
async function fileReport(UserReport, { target, reporter, kind = 'account', ref = '', reason, note = '', snapshot = '' }) {
    try {
        const since = new Date(Date.now() - 24 * 3600 * 1000);
        const key = { target, reporter, kind, ref };
        const existing = await UserReport.exists(key);
        if (!existing) {
            const n = await UserReport.countDocuments({ reporter, createdAt: { $gte: since } });
            if (n >= DAILY_LIMIT) return { ok: false, reason: 'limit' };
        }
        await UserReport.findOneAndUpdate(key,
            { $set: { reason, note: clip(note, 200), snapshot: clip(snapshot, 400), status: 'open', createdAt: new Date() } },
            { upsert: true });
        return { ok: true };
    } catch (err) {
        if (err && err.code === 11000) return { ok: true };   // balapan dua request: laporan sudah tercatat
        console.error('[REPORT] gagal:', err.message);
        return { ok: false, reason: 'error' };
    }
}

module.exports = { REASONS, DAILY_LIMIT, parseReport, fileReport };
