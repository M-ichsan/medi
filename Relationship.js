const mongoose = require('mongoose');

// Label hubungan antar dua teman (orang dekat / bro / pasangan). Selalu butuh persetujuan pihak kedua:
//  a = yang mengajukan, b = yang diajak. status 'pending' -> 'accepted'. Aturannya di lib/relations.js.
const RelationshipSchema = new mongoose.Schema({
    a:        { type: String, required: true },
    b:        { type: String, required: true },
    type:     { type: String, required: true, enum: ['dekat', 'bro', 'pasangan', 'custom'] },
    label:    { type: String, default: '', maxlength: 24 },       // hanya untuk type 'custom' (nama buatan pengaju)
    icon:     { type: String, default: '' },                    // id ikon (lib/relations.js ICON_IDS), hanya untuk 'custom'
    status:   { type: String, enum: ['pending', 'accepted'], default: 'pending' },
    announce: { type: Boolean, default: false },       // pengaju bersedia diumumkan lewat postingan (jadi hanya jika b juga setuju)
    createdAt:  { type: Date, default: Date.now },
    acceptedAt: { type: Date, default: null },
    expiresAt:  { type: Date, default: null }          // hanya untuk pending: dibuang otomatis (TTL) kalau tak dijawab
});
RelationshipSchema.index({ a: 1, b: 1, type: 1 }, { unique: true });
RelationshipSchema.index({ b: 1, status: 1 });
RelationshipSchema.index({ a: 1, status: 1 });
RelationshipSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });   // dokumen tanpa expiresAt (accepted) tidak ikut terhapus

module.exports = mongoose.model('Relationship', RelationshipSchema);
