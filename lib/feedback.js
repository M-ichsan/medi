'use strict';
// Masukan pengguna: validasi + batas harian. Teks apa adanya (tidak pernah dirender sebagai HTML di admin; lihat admin.html).
const KINDS = ['saran', 'bug', 'lainnya'];
const MIN_LEN = 5;
const MAX_LEN = 1000;
const DAILY_LIMIT = 10;

const clip = (s, n) => String(s === undefined || s === null ? '' : s).trim().slice(0, n);

function parseFeedback(body) {
    const b = body || {};
    const kind = KINDS.includes(b.kind) ? b.kind : 'saran';
    const text = typeof b.text === 'string' ? b.text.trim() : '';
    if (text.length < MIN_LEN) return { error: `Tulis masukanmu minimal ${MIN_LEN} huruf.` };
    if (text.length > MAX_LEN) return { error: `Masukan maksimal ${MAX_LEN} huruf.` };
    const page = clip(b.page, 100).replace(/[^\w\-./]/g, '');           // hanya path halaman, mis. "home.html"
    return { value: { kind, text, page } };
}

// -> { ok:true } | { ok:false, reason:'limit'|'error' }
async function saveFeedback(Feedback, { username, kind, text, page, userAgent }) {
    try {
        const since = new Date(Date.now() - 24 * 3600 * 1000);
        if (await Feedback.countDocuments({ username, createdAt: { $gte: since } }) >= DAILY_LIMIT) return { ok: false, reason: 'limit' };
        await Feedback.create({ username, kind, text, page, userAgent: clip(userAgent, 200), status: 'open' });
        return { ok: true };
    } catch (err) {
        console.error('[FEEDBACK] gagal simpan:', err.message);
        return { ok: false, reason: 'error' };
    }
}

module.exports = { KINDS, MIN_LEN, MAX_LEN, DAILY_LIMIT, parseFeedback, saveFeedback };
