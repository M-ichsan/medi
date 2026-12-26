'use strict';
// =================================================
// KEAMANAN HTTP: header, cek origin (anti-CSRF), tolak operator Mongo, rate limit
// =================================================
const rateLimit = require('express-rate-limit');
const { config } = require('./config');

// ---------- Header keamanan ----------
const { cspSources: mediaHostSources } = require('./media-url');

function buildCsp() {
    // Halaman Medi memakai script & style inline, jadi 'unsafe-inline' masih dibutuhkan.
    // Sisanya dikunci: sumber gambar/koneksi dibatasi, object/base-uri/form dimatikan.
    // Turnstile (anti-bot) hanya diizinkan kalau fiturnya memang dinyalakan lewat env
    const ts = require('./turnstile').enabled() ? ' https://challenges.cloudflare.com' : '';
    return [
        "default-src 'self'",
        `script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com${ts}`,
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        `img-src 'self' data: blob: ${mediaHostSources().join(' ')}`,
        "media-src 'self' blob: data: https://res.cloudinary.com",
        `connect-src 'self' data: blob: ws: wss: https://api.cloudinary.com${ts}`,
        ...(ts ? [`frame-src${ts}`] : []),
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        `frame-ancestors ${config.frameAncestors.join(' ')}`
    ].join('; ');
}

function securityHeaders() {
    const csp = buildCsp();
    return (req, res, next) => {
        res.setHeader('Content-Security-Policy', csp);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
        res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        res.removeHeader('X-Powered-By');
        if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
        next();
    };
}

// ---------- Cek origin ----------
function hostOf(urlString) {
    try { return new URL(urlString).host; } catch (_) { return null; }
}

// true kalau Origin request berasal dari situs Medi sendiri (atau daftar ALLOWED_ORIGINS)
function isSameOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return null; // tidak ada header Origin -> belum bisa disimpulkan
    if (origin === 'null') return false; // iframe sandbox / file:// tidak boleh
    if (config.allowedOrigins.includes(origin)) return true;
    const originHost = hostOf(origin);
    if (!originHost) return false;
    const hosts = [req.headers.host, req.headers['x-forwarded-host']]
        .filter(Boolean)
        .flatMap((h) => String(h).split(',').map((x) => x.trim()));
    return hosts.includes(originHost);
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Anti-CSRF: request yang mengubah data harus berasal dari halaman Medi sendiri.
// Browser SELALU mengirim Origin pada POST lintas-situs, jadi penyerang tidak bisa menghilangkannya.
function sameOriginGuard(req, res, next) {
    if (!config.strictOriginCheck || SAFE_METHODS.has(req.method)) return next();
    const verdict = isSameOrigin(req);
    if (verdict === true) return next();
    if (verdict === null) {
        const site = req.headers['sec-fetch-site'];
        if (!site || site === 'same-origin' || site === 'none') return next(); // curl/app non-browser, atau same-origin
    }
    console.warn(`[SECURITY] Request ditolak (cek origin): ${req.method} ${req.path} origin=${req.headers.origin || '-'} host=${req.headers.host || '-'}`);
    try { require('./seclog').record('origin_rejected', { req, detail: `${req.method} ${req.path} origin=${req.headers.origin || '-'}` }); } catch (e) { /* log tidak boleh mengganggu */ }
    return res.status(403).json({ error: 'Request ditolak.', code: 'BAD_ORIGIN' });
}

// ---------- Tolak operator Mongo di input ----------
function hasOperatorKey(value, depth = 0) {
    if (value === null || typeof value !== 'object' || depth > 6) return false;
    for (const key of Object.keys(value)) {
        if (key.startsWith('$') || key.includes('.')) return true;
        if (hasOperatorKey(value[key], depth + 1)) return true;
    }
    return false;
}

function rejectOperators(req, res, next) {
    if (hasOperatorKey(req.body) || hasOperatorKey(req.query)) {
        return res.status(400).json({ error: 'Input tidak valid.' });
    }
    next();
}

// ---------- Rate limit ----------
const baseLimiter = (opts) => rateLimit({
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    ...opts,
    message: { error: opts.message || 'Terlalu banyak request, coba lagi nanti.' }
});

const methodAware = (writeLimiter, readLimiter) => (req, res, next) =>
    ((req.method === 'GET' || req.method === 'HEAD') ? readLimiter : writeLimiter)(req, res, next);

const userOrIp = (req) => (req.user && req.user.username) || req.ip;

const limiters = {
    // hanya percobaan GAGAL yang dihitung, jadi user normal tidak kena
    login:    baseLimiter({ windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true, message: 'Terlalu banyak percobaan login. Coba lagi 15 menit lagi.' }),
    register: baseLimiter({ windowMs: 60 * 60 * 1000, limit: 5, message: 'Terlalu banyak pendaftaran dari jaringan ini. Coba lagi nanti.' }),
    reset:    baseLimiter({ windowMs: 15 * 60 * 1000, limit: 6, skipSuccessfulRequests: true, message: 'Terlalu banyak percobaan reset. Coba lagi 15 menit lagi.' }),
    // per IP untuk semua /api (jaringan bersama seperti sekolah/kantor satu IP) — longgar, batas ketat ada per akun di bawah
    general:  baseLimiter({ windowMs: 60 * 1000, limit: 1500 }),
    // dipasang SETELAH requireAuth, dihitung per akun
    // Membaca (GET) dan menulis dihitung TERPISAH: akun ramai (banyak teman/DM) memuat banyak data sekaligus
    // dan polling berkala; kalau digabung dengan batas tulis, GET biasa ikut kena "Terlalu cepat".
    write:    methodAware(
        baseLimiter({ windowMs: 60 * 1000, limit: 90, keyGenerator: userOrIp, message: 'Terlalu cepat, pelan-pelan dulu.' }),
        baseLimiter({ windowMs: 60 * 1000, limit: 900, keyGenerator: userOrIp, message: 'Terlalu cepat, pelan-pelan dulu.' })
    ),
    post:     baseLimiter({ windowMs: 60 * 1000, limit: 5, keyGenerator: userOrIp, message: 'Terlalu cepat posting!' }),
    preview:  baseLimiter({ windowMs: 60 * 1000, limit: 40, keyGenerator: userOrIp, message: 'Terlalu banyak pratinjau link, coba lagi sebentar lagi.' }),
    upload:   baseLimiter({ windowMs: 60 * 60 * 1000, limit: 40, keyGenerator: userOrIp, message: 'Terlalu banyak upload, coba lagi nanti.' }),
    sensitive: baseLimiter({ windowMs: 15 * 60 * 1000, limit: 8, skipSuccessfulRequests: true, keyGenerator: userOrIp, message: 'Terlalu banyak percobaan, coba lagi nanti.' })
};

module.exports = { methodAware, securityHeaders, buildCsp, sameOriginGuard, isSameOrigin, rejectOperators, hasOperatorKey, limiters };
