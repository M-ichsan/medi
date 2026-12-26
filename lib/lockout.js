'use strict';
// =================================================
// PENGUNCIAN LOGIN BERTAHAP (per akun)
// Makin banyak salah beruntun, makin lama dikunci. Hitungan di-reset kalau berhasil login,
// ganti password lewat kode pemulihan, atau tidak ada percobaan salah selama 1 jam.
//   5-6 salah  -> 1 menit    7-8 salah -> 5 menit    9-11 salah -> 15 menit    12+ salah -> 60 menit
// Username yang TIDAK ADA diperlakukan sama persis (disimpan di memori) supaya penyerang
// tidak bisa membedakan akun nyata dan akun palsu dari perilaku penguncian.
// =================================================
const STALE_MS = 60 * 60 * 1000;

function lockSeconds(fails) {
    if (fails >= 12) return 3600;
    if (fails >= 9) return 900;
    if (fails >= 7) return 300;
    if (fails >= 5) return 60;
    return 0;
}

const isStale = (lastFailedAt, now = Date.now()) => !lastFailedAt || now - new Date(lastFailedAt).getTime() > STALE_MS;

function remainingMessage(lockUntil, now = Date.now()) {
    const secs = Math.max(1, Math.ceil((new Date(lockUntil).getTime() - now) / 1000));
    const text = secs < 90 ? `${secs} detik` : `${Math.ceil(secs / 60)} menit`;
    return { secs, error: `Terlalu banyak percobaan login yang salah. Coba lagi dalam ${text}.` };
}

// ---- penyimpanan untuk username yang tidak terdaftar ----
const ghosts = new Map(); // key -> { fails, lastFailedAt, lockUntil }
const GHOST_MAX = 5000;

function ghostState(key, now = Date.now()) {
    const g = ghosts.get(key);
    if (g && isStale(g.lastFailedAt, now)) { ghosts.delete(key); return null; }
    return g || null;
}
function ghostLockUntil(key, now = Date.now()) {
    const g = ghostState(key, now);
    return g && g.lockUntil > now ? g.lockUntil : null;
}
function ghostFail(key, now = Date.now()) {
    if (ghosts.size >= GHOST_MAX) for (const [k, g] of ghosts) if (isStale(g.lastFailedAt, now)) ghosts.delete(k);
    if (ghosts.size >= GHOST_MAX) ghosts.clear(); // pengaman memori; paling buruk hitungan semua ghost mulai dari nol
    const g = ghostState(key, now) || { fails: 0, lastFailedAt: now, lockUntil: 0 };
    g.fails += 1;
    g.lastFailedAt = now;
    const secs = lockSeconds(g.fails);
    g.lockUntil = secs ? now + secs * 1000 : 0;
    ghosts.set(key, g);
    return { fails: g.fails, lockUntil: g.lockUntil || null };
}
const _resetGhosts = () => ghosts.clear();

module.exports = { lockSeconds, isStale, remainingMessage, ghostLockUntil, ghostFail, _resetGhosts, STALE_MS };
