const mongoose = require('mongoose');

// Laporan terhadap AKUN (kind 'account') atau PESAN chat/grup (kind 'message'). Yang meninjau: admin (ADMIN_USERNAMES).
const userReportSchema = new mongoose.Schema({
    target:   { type: String, required: true, index: true },          // akun yang dilaporkan
    reporter: { type: String, required: true },
    kind:     { type: String, enum: ['account', 'message'], default: 'account' },
    ref:      { type: String, default: '' },                          // id pesan (kind 'message'), kosong untuk akun
    reason:   { type: String, enum: ['spam', 'pelecehan', 'konten_dewasa', 'penipuan', 'menyamar', 'lainnya'], required: true },
    note:     { type: String, default: '', maxlength: 200 },
    snapshot: { type: String, default: '', maxlength: 400 },          // salinan isi pesan saat dilaporkan (bukti kalau pesan dihapus)
    status:   { type: String, enum: ['open', 'done'], default: 'open' },
    createdAt:{ type: Date, default: Date.now }
});

userReportSchema.index({ target: 1, reporter: 1, kind: 1, ref: 1 }, { unique: true });
userReportSchema.index({ status: 1, target: 1 });
userReportSchema.index({ reporter: 1, createdAt: -1 });

module.exports = mongoose.model('UserReport', userReportSchema);
