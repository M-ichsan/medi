const mongoose = require('mongoose');

// Masukan dari pengguna (saran / bug / lainnya). Dibaca admin di tab MASUKAN.
const feedbackSchema = new mongoose.Schema({
    username:  { type: String, required: true, index: true },
    kind:      { type: String, enum: ['saran', 'bug', 'lainnya'], default: 'saran' },
    text:      { type: String, required: true, maxlength: 1000 },
    page:      { type: String, default: '', maxlength: 100 },       // halaman tempat tombol ditekan
    userAgent: { type: String, default: '', maxlength: 200 },
    status:    { type: String, enum: ['open', 'done'], default: 'open' },
    createdAt: { type: Date, default: Date.now }
});
feedbackSchema.index({ status: 1, createdAt: -1 });
feedbackSchema.index({ username: 1, createdAt: -1 });

module.exports = mongoose.model('Feedback', feedbackSchema);
