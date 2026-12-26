'use strict';
// Penjaga klik ganda: request IDENTIK dari user yang sama dalam jendela waktu singkat dianggap duplikat.
// claim() atomik (sinkron) sehingga dua request yang masuk bersamaan pun hanya satu yang lolos.
// In-memory per proses (Space = 1 proses). Kalau kelak scale ke banyak instance, pindahkan ke Redis.
const seen = new Map();
const MAX = 5000;

function claim(parts, ttlMs = 10000) {
    const key = parts.map((p) => String(p === undefined ? '' : p)).join('\u0001');
    const now = Date.now();
    const exp = seen.get(key);
    if (exp && exp > now) return false;
    if (seen.size >= MAX) for (const [k, t] of seen) if (t <= now) seen.delete(k);
    seen.set(key, now + ttlMs);
    return true;
}
function _reset() { seen.clear(); }
const timer = setInterval(() => { const n = Date.now(); for (const [k, t] of seen) if (t <= n) seen.delete(k); }, 30000);
timer.unref();

module.exports = { claim, _reset };
