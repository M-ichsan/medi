'use strict';
// =================================================
// MODERASI AKUN — tangguhkan (sementara) / blokir permanen / pulihkan.
//  - Keputusan ada di User.moderation; hanya admin (ADMIN_USERNAMES) yang bisa mengubahnya (routes/admin.js).
//  - Tangguhan kedaluwarsa SENDIRI saat waktunya lewat (tidak perlu cron): cukup dibandingkan dengan `until`.
//  - Akun yang sedang dibatasi: tidak bisa login, sesi lama ditolak, profil & kontennya hilang dari feed/search orang lain.
// =================================================
const STATUS = Object.freeze({ ACTIVE: 'active', SUSPENDED: 'suspended', BANNED: 'banned' });
const MAX_SUSPEND_DAYS = 365;
const CACHE_MS = 30 * 1000;

// -> null (aman) atau { status, until, reason }
function isRestricted(user, now = new Date()) {
    const m = user && user.moderation;
    if (!m) return null;
    if (m.status === STATUS.BANNED) return { status: STATUS.BANNED, until: null, reason: m.reason || '' };
    if (m.status === STATUS.SUSPENDED && m.until && new Date(m.until) > now) {
        return { status: STATUS.SUSPENDED, until: new Date(m.until), reason: m.reason || '' };
    }
    return null;
}

// status yang "berlaku sekarang" untuk tampilan admin: active | suspended | banned | expired
function effectiveStatus(user, now = new Date()) {
    const m = user && user.moderation;
    if (!m || !m.status || m.status === STATUS.ACTIVE) return 'active';
    if (m.status === STATUS.SUSPENDED && !(m.until && new Date(m.until) > now)) return 'expired';
    return m.status;
}

const fmtDate = (d) => {
    try { return new Date(d).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }) + ' WIB'; }
    catch (_) { return new Date(d).toISOString(); }
};

// teks yang dilihat pemilik akun saat ditolak login / request
function restrictionMessage(r) {
    if (!r) return '';
    const why = r.reason ? ` Alasan: ${r.reason}` : '';
    const appeal = ' Merasa keliru? Ajukan banding lewat halaman Kontak (/contact.html).';
    if (r.status === STATUS.BANNED) return `Akunmu diblokir permanen karena melanggar aturan Medi.${why}${appeal}`;
    return `Akunmu ditangguhkan sampai ${fmtDate(r.until)}.${why}${appeal}`;
}

// filter Mongo untuk akun yang sedang dibatasi
const restrictedFilter = (now = new Date()) => ({
    $or: [
        { 'moderation.status': STATUS.BANNED },
        { 'moderation.status': STATUS.SUSPENDED, 'moderation.until': { $gt: now } }
    ]
});

// ---- daftar username yang sedang dibatasi (cache singkat; dipakai filter feed/search) ----
let cache = { at: 0, names: [] };
const invalidate = () => { cache = { at: 0, names: [] }; };
async function getRestrictedUsernames(User, now = Date.now()) {
    if (now - cache.at < CACHE_MS) return cache.names;
    const rows = await User.find(restrictedFilter(new Date(now))).select('username').lean();
    cache = { at: now, names: rows.map((r) => r.username) };
    return cache.names;
}

// ---- perubahan status (dipanggil routes/admin.js) ----
function buildDecision(status, { by, reason, days, now = new Date() }) {
    const clean = String(reason || '').trim().slice(0, 200);
    if (status === STATUS.SUSPENDED) {
        const d = Math.floor(Number(days));
        if (!Number.isFinite(d) || d < 1 || d > MAX_SUSPEND_DAYS) return { error: `Lama tangguhan 1–${MAX_SUSPEND_DAYS} hari.` };
        return { value: { status, until: new Date(now.getTime() + d * 86400000), reason: clean, by, at: now } };
    }
    if (status === STATUS.BANNED) return { value: { status, until: null, reason: clean, by, at: now } };
    return { value: { status: STATUS.ACTIVE, until: null, reason: '', by, at: now } };
}

module.exports = { STATUS, MAX_SUSPEND_DAYS, isRestricted, effectiveStatus, restrictionMessage, restrictedFilter,
    getRestrictedUsernames, invalidate, buildDecision };
