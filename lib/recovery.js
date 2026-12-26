'use strict';
// =================================================
// KODE PEMULIHAN (recovery code) — reset password tanpa email
// 16 karakter dari alfabet 32 simbol = 80 bit entropi, ditampilkan sebagai XXXX-XXXX-XXXX-XXXX.
// Di database hanya disimpan hash SHA-256-nya, kode asli cuma ditampilkan sekali ke user.
// =================================================
const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // tanpa I, O, 0, 1 biar nggak ketuker
const CODE_LENGTH = 16;
const DEFAULT_COUNT = 8;

function generateCode() {
    let raw = '';
    for (let i = 0; i < CODE_LENGTH; i++) raw += ALPHABET[crypto.randomInt(ALPHABET.length)];
    return raw.match(/.{4}/g).join('-');
}

// Rapikan input user: huruf besar, buang spasi/strip. Mengembalikan null kalau bentuknya jelas salah.
function normalize(input) {
    if (typeof input !== 'string') return null;
    const cleaned = input.toUpperCase().replace(/[\s-]/g, '');
    if (cleaned.length !== CODE_LENGTH) return null;
    for (const ch of cleaned) if (!ALPHABET.includes(ch)) return null;
    return cleaned;
}

function hashCode(input) {
    const normalized = normalize(input);
    if (!normalized) return null;
    return crypto.createHash('sha256').update(normalized).digest('hex');
}

function generate(count = DEFAULT_COUNT) {
    const codes = [];
    const records = [];
    for (let i = 0; i < count; i++) {
        const code = generateCode();
        codes.push(code);
        records.push({ hash: hashCode(code), usedAt: null });
    }
    return { codes, records };
}

module.exports = { generate, generateCode, hashCode, normalize, DEFAULT_COUNT };
