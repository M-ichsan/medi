'use strict';
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const User = require('../User');

const BCRYPT_ROUNDS = 12;
const BCRYPT_PREFIX_RE = /^\$2[aby]\$/;

const hashPassword = (plain) => bcrypt.hash(plain, BCRYPT_ROUNDS);

// Bandingkan dua string tanpa bocor lewat timing
function safeEqual(a, b) {
    const ab = Buffer.from(String(a));
    const bb = Buffer.from(String(b));
    if (ab.length !== bb.length) return false;
    return crypto.timingSafeEqual(ab, bb);
}

// Cek password user. Akun lama yang passwordnya belum di-hash (plaintext) tetap bisa lolos satu kali,
// lalu langsung di-hash di database. (lib/migrate.js membereskan sisa plaintext saat server start.)
async function verifyPassword(user, password) {
    if (typeof password !== 'string' || !user || typeof user.password !== 'string') return false;
    if (BCRYPT_PREFIX_RE.test(user.password)) return bcrypt.compare(password, user.password);
    if (safeEqual(user.password, password)) {
        await User.updateOne({ _id: user._id }, { $set: { password: await hashPassword(password) } });
        return true;
    }
    return false;
}

module.exports = { BCRYPT_ROUNDS, BCRYPT_PREFIX_RE, hashPassword, verifyPassword, safeEqual };
