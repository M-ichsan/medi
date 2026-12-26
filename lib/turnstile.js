'use strict';
// =================================================
// CLOUDFLARE TURNSTILE — anti-bot sungguhan untuk daftar akun & reset password.
// Aktif HANYA kalau env TURNSTILE_SITE_KEY dan TURNSTILE_SECRET keduanya diisi.
// Kalau belum diisi: dilewati (halaman login memakai "I am not a robot" lama yang hanya hiasan).
// Kalau aktif tapi Cloudflare tidak bisa dihubungi: DITOLAK (fail-closed), supaya bot tidak lolos saat layanan gangguan.
// =================================================
const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TIMEOUT_MS = 8000;

const siteKey = () => String(process.env.TURNSTILE_SITE_KEY || '').trim();
const secret = () => String(process.env.TURNSTILE_SECRET || '').trim();
const enabled = () => Boolean(siteKey() && secret());

// Cadangan: modul https bawaan Node, dipaksa IPv4. Dipakai kalau fetch() gagal menghubungi Cloudflare
// (di beberapa hosting, IPv6 / DNS bawaan fetch bermasalah padahal IPv4 normal).
function postViaHttps(url, body, timeoutMs = TIMEOUT_MS) {
    const https = require('https');
    return new Promise((resolve, reject) => {
        const u = new URL(url), payload = body.toString();
        const req = https.request({
            hostname: u.hostname, path: u.pathname, method: 'POST', family: 4, timeout: timeoutMs,
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(payload) }
        }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                const text = Buffer.concat(chunks).toString('utf8');
                resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json: async () => JSON.parse(text) });
            });
        });
        req.on('timeout', () => req.destroy(new Error('timeout')));
        req.on('error', reject);
        req.end(payload);
    });
}

const errText = (err) => (err && (err.message || '')) + (err && err.cause ? ` (${err.cause.code || ''} ${err.cause.message || ''})` : '');

async function callOnce(impl, body) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : null;
    try { return await impl(VERIFY_URL, { method: 'POST', body, signal: ctl ? ctl.signal : undefined }); }
    finally { if (timer) clearTimeout(timer); }
}

// -> { ok:true } | { ok:false, reason:'missing'|'rejected'|'unavailable' }
// fetchImpl / fallback bisa diganti saat tes. Tanpa argumen: fetch() dulu, kalau gagal jaringan/5xx -> https IPv4.
async function verify(token, ip, fetchImpl, fallback) {
    if (typeof token !== 'string' || !token || token.length > 2048) return { ok: false, reason: 'missing' };
    if (!fetchImpl) { fetchImpl = globalThis.fetch; if (fallback === undefined) fallback = (url, init) => module.exports.postViaHttps(url, init.body); }
    const body = new URLSearchParams({ secret: secret(), response: token });
    if (ip) body.set('remoteip', String(ip));
    let res = null;
    try {
        res = await callOnce(fetchImpl, body);
        if (!res || !res.ok) { console.error('[TURNSTILE] siteverify membalas status', res && res.status); res = null; }
    } catch (err) {
        console.error('[TURNSTILE] fetch gagal menghubungi Cloudflare:', errText(err));
    }
    if (!res && fallback) {
        try {
            res = await callOnce(fallback, body);
            if (!res || !res.ok) { console.error('[TURNSTILE] jalur cadangan (https IPv4) membalas status', res && res.status); res = null; }
        } catch (err) {
            console.error('[TURNSTILE] jalur cadangan (https IPv4) juga gagal:', errText(err));
        }
    }
    if (!res) return { ok: false, reason: 'unavailable' };
    try {
        const data = await res.json();
        if (data && data.success === true) return { ok: true };
        // kode error Cloudflare (mis. invalid-input-secret, invalid-input-response, timeout-or-duplicate) ada di Logs Space
        console.warn('[TURNSTILE] token ditolak Cloudflare:', JSON.stringify((data && data['error-codes']) || []), 'hostname:', data && data.hostname);
        return { ok: false, reason: 'rejected', codes: (data && data['error-codes']) || [] };
    } catch (err) {
        console.error('[TURNSTILE] balasan Cloudflare tidak terbaca:', errText(err));
        return { ok: false, reason: 'unavailable' };
    }
}

// Middleware: dipasang setelah limiter, sebelum handler register / reset password.
function requireTurnstile(req, res, next) {
    if (!enabled()) return next();
    const token = req.body && req.body.turnstileToken;
    verify(token, req.ip).then((r) => {
        if (r.ok) return next();
        const msg = r.reason === 'unavailable'
            ? 'Verifikasi anti-bot sedang tidak bisa dihubungi. Coba lagi sebentar lagi.'
            : 'Verifikasi anti-bot gagal. Selesaikan verifikasinya lalu coba lagi.';
        return res.status(r.reason === 'unavailable' ? 503 : 400).json({ error: msg, code: 'CAPTCHA_FAILED' });
    }).catch(next);
}

module.exports = { enabled, siteKey, verify, requireTurnstile, postViaHttps };
