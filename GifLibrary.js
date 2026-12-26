const mongoose = require('mongoose');

// "Medi GIFs": perpustakaan GIF bersama. Hanya menyimpan URL (bukan file), jadi hampir tidak memakan database/Cloudinary.
// Terisi sendiri dari link GIF yang ditempel orang di komentar, atau ditambahkan langsung lewat pemilih GIF.
const gifSchema = new mongoose.Schema({
    url:       { type: String, required: true, unique: true, maxlength: 500 },
    addedBy:   { type: String, default: '', index: true },
    uses:      { type: Number, default: 0 },
    blocked:   { type: Boolean, default: false },   // dihapus admin -> tidak tampil & tidak bisa dipakai lagi
    kind:      { type: String, enum: ['gif', 'image'], default: 'gif' },   // 'image' hanya muncul kalau pernah dilaporkan (tidak tampil di pemilih GIF)
    reports:   { type: [String], default: [] },     // username pelapor (satu laporan per orang)
    hidden:    { type: Boolean, default: false },   // otomatis true saat laporan >= ambang; admin memutuskan: pulihkan / blokir
    createdAt: { type: Date, default: Date.now }
});
gifSchema.index({ blocked: 1, uses: -1, createdAt: -1 });
gifSchema.index({ blocked: 1, createdAt: -1 });

module.exports = mongoose.model('GifLibrary', gifSchema);
