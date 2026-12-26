const mongoose = require('mongoose');

// Satu dokumen = satu perangkat yang sedang login.
// Token asli cuma ada di cookie user; di database hanya hash SHA-256-nya.
const sessionSchema = new mongoose.Schema({
    tokenHash:  { type: String, required: true, unique: true },
    username:   { type: String, required: true, index: true },
    createdAt:  { type: Date, default: Date.now },
    lastUsedAt: { type: Date, default: Date.now },
    expiresAt:  { type: Date, required: true, expires: 0 }, // TTL: Mongo hapus otomatis saat lewat
    ip:         { type: String, default: '' },
    userAgent:  { type: String, default: '' }
});

module.exports = mongoose.model('Session', sessionSchema);
