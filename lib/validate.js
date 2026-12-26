'use strict';
// =================================================
// VALIDASI INPUT — semua fungsi di sini murni (tanpa DB / Express)
// =================================================

const USERNAME_RE = /^[A-Za-z0-9_.]{3,20}$/;
const RESERVED_USERNAMES = new Set([
    'admin', 'administrator', 'medi', 'support', 'system', 'moderator', 'mod',
    'root', 'null', 'undefined', 'guest', 'staff', 'official', 'api'
]);
const COMMON_PASSWORDS = new Set([
    'password', 'password1', 'password123', '12345678', '123456789', '1234567890',
    'qwertyui', 'qwerty123', 'iloveyou', '11111111', '00000000', 'abc12345',
    'admin123', 'letmein1', 'welcome1', 'passw0rd', 'medi1234', 'medimedi'
]);

const isString = (v) => typeof v === 'string';

function validateUsername(raw) {
    if (!isString(raw)) return { ok: false, error: 'Username tidak valid!' };
    const value = raw.trim();
    if (!USERNAME_RE.test(value)) {
        return { ok: false, error: 'Username 3-20 karakter, hanya huruf, angka, titik, dan underscore!' };
    }
    if (RESERVED_USERNAMES.has(value.toLowerCase())) {
        return { ok: false, error: 'Username ini tidak bisa dipakai!' };
    }
    return { ok: true, value };
}

function validatePassword(raw, username = '') {
    if (!isString(raw)) return { ok: false, error: 'Password tidak valid!' };
    if (raw.length < 8) return { ok: false, error: 'Password minimal 8 karakter!' };
    // bcrypt hanya membaca 72 byte pertama — tolak yang lebih panjang supaya tidak terpotong diam-diam
    if (Buffer.byteLength(raw, 'utf8') > 72) return { ok: false, error: 'Password maksimal 72 karakter!' };
    const lower = raw.toLowerCase();
    if (COMMON_PASSWORDS.has(lower)) return { ok: false, error: 'Password terlalu umum, pilih yang lain!' };
    if (username && lower === String(username).toLowerCase()) {
        return { ok: false, error: 'Password tidak boleh sama dengan username!' };
    }
    if (/^(.)\1+$/.test(raw)) return { ok: false, error: 'Password terlalu mudah ditebak!' };
    return { ok: true, value: raw };
}

// Teks bebas (bio, komentar, caption, dll). Mengembalikan string ter-trim, atau null kalau tidak valid.
function cleanText(raw, { min = 0, max = 500 } = {}) {
    if (!isString(raw)) return null;
    // buang karakter kontrol kecuali \n dan \t
    const value = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
    if (value.length < min || value.length > max) return null;
    return value;
}

function escapeRegex(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
const isObjectIdString = (v) => isString(v) && OBJECT_ID_RE.test(v);

function clampNumber(raw, min, max, fallback) {
    const n = typeof raw === 'number' ? raw : parseFloat(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
}

function clampInt(raw, min, max, fallback) {
    return Math.round(clampNumber(raw, min, max, fallback));
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const isHexColor = (v) => isString(v) && HEX_COLOR_RE.test(v);

// token sederhana seperti 'box', 'grd-bw', 'chrome'
const TOKEN_RE = /^[a-zA-Z0-9_-]{1,32}$/;
const isToken = (v) => isString(v) && TOKEN_RE.test(v);

// URL gambar yang boleh disimpan: hanya hasil upload kita (Cloudinary akun sendiri) atau file lokal /uploads/
function isOwnImageUrl(url, cloudName) {
    if (url === '' || url === null || url === undefined) return true;
    if (!isString(url) || url.length > 500) return false;
    if (/^\/uploads\/[A-Za-z0-9._-]+$/.test(url)) return true;
    if (!cloudName) return false;
    return url.startsWith(`https://res.cloudinary.com/${cloudName}/`);
}

module.exports = {
    USERNAME_RE, validateUsername, validatePassword, cleanText, escapeRegex,
    isObjectIdString, clampNumber, clampInt, isHexColor, isToken, isOwnImageUrl, isString
};
