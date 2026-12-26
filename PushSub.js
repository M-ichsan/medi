const mongoose = require('mongoose');

// Langganan Web Push: satu baris = satu perangkat/browser milik satu akun.
// endpoint unik; kalau perangkat yang sama dipakai akun lain, barisnya pindah ke akun itu (upsert).
const schema = new mongoose.Schema({
    username:  { type: String, required: true, index: true },
    endpoint:  { type: String, required: true, unique: true },
    p256dh:    { type: String, required: true },
    auth:      { type: String, required: true },
    ua:        { type: String, default: '' },
    fails:     { type: Number, default: 0 },
    lastSeenAt:{ type: Date, default: Date.now, expires: 120 * 24 * 3600 }   // langganan mati > 120 hari dibuang otomatis
});

module.exports = mongoose.model('PushSub', schema);
