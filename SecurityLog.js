const mongoose = require('mongoose');

// Catatan kejadian keamanan (login gagal, ganti password, sesi dicabut, tindakan admin, ...).
// Dibuang otomatis setelah 90 hari (TTL) supaya koleksinya tidak membengkak.
const securityLogSchema = new mongoose.Schema({
    type:      { type: String, required: true, index: true },
    username:  { type: String, default: '', index: true },
    ip:        { type: String, default: '' },
    userAgent: { type: String, default: '' },
    detail:    { type: String, default: '' },
    at:        { type: Date, default: Date.now, index: true, expires: 90 * 24 * 60 * 60 }
});

module.exports = mongoose.model('SecurityLog', securityLogSchema);
