const mongoose = require('mongoose');

// "Tiket" upload video: server menerbitkannya saat menandatangani upload langsung ke Cloudinary.
// Hanya video dengan tiket milik user yang boleh dipasang ke post (public_id tidak bisa dikarang), satu tiket = satu post,
// dan tiket yang tidak pernah dipakai dibersihkan (file-nya dihapus dari Cloudinary) supaya kuota tidak bocor.
const ticketSchema = new mongoose.Schema({
    username:  { type: String, required: true },
    publicId:  { type: String, required: true, unique: true },       // "medi-uploads/<hex>"
    status:    { type: String, enum: ['pending', 'used', 'rejected', 'reaped'], default: 'pending' },
    createdAt: { type: Date, default: Date.now, expires: 7 * 24 * 3600 }
});
ticketSchema.index({ username: 1, createdAt: -1 });
ticketSchema.index({ status: 1, createdAt: 1 });

module.exports = mongoose.model('VideoTicket', ticketSchema);
