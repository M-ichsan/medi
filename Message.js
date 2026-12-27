const mongoose = require('mongoose');
const { enc, dec, decryptMessage } = require('./lib/dmcrypt');

const messageSchema = new mongoose.Schema({
    from: { type: String, required: true },
    to:   { type: String, required: true },
    // Terenkripsi di database (lib/dmcrypt.js). Panjang maksimal 2000 karakter dijaga di lib/messaging.js (cleanText),
    // bukan di sini, karena nilai tersimpan adalah ciphertext yang lebih panjang.
    text: { type: String, default: '', set: enc, get: dec },
    timestamp: { type: Date, default: Date.now },
    read: { type: Boolean, default: false },
    delivered: { type: Boolean, default: false },
    imageUrl: { type: String, default: '' },
    // GIF / gambar dari link (host terdaftar, lihat lib/media-url.js). Bukan file upload, jadi tidak ikut pembersihan Cloudinary.
    media: { type: String, default: '', maxlength: 500 },
    // "Hapus chat" sekarang hanya menyembunyikan chat untuk user yang menghapus (tidak menghapus punya lawan bicara)
    deletedFor: { type: [String], default: [] },
    replyTo: {
        msgId:    { type: String, default: null },
        from:     { type: String, default: null },
        text:     { type: String, default: null, set: enc, get: dec },
        imageUrl: { type: String, default: null }
    },
    // Pesan grup: to = 'g:<idGrup>'. readBy = siapa saja yang sudah baca (pengirim otomatis termasuk).
    group:  { type: String, default: null },
    readBy: { type: [String], default: undefined },
    system: { type: Boolean, default: false },       // "@a menambahkan @b", dst.
    // Stiker reaksi (gambar react Medi) — dipakai balasan story; null = pesan biasa
    sticker: { type: String, enum: ['like','love','laugh','sad','angry','fire','skull',null], default: null },
    // Kartu rujukan (story / post) — diisi SERVER, tidak pernah dari client
    ref: {
        kind:     { type: String, enum: ['story', 'post', null], default: null },
        id:       { type: String, default: null },
        owner:    { type: String, default: null },
        imageUrl: { type: String, default: null },
        text:     { type: String, default: null }
    },
    reactions: [{
        username: { type: String, required: true },
        type: { type: String, enum: ['like','love','laugh','sad','angry','fire','skull'], required: true }
    }]
}, {
    // res.json(dokumen) / toObject() selalu mengeluarkan teks asli, tidak pernah ciphertext
    toJSON:   { transform: (doc, ret) => decryptMessage(ret) },
    toObject: { transform: (doc, ret) => decryptMessage(ret) }
});

messageSchema.index({ from: 1, to: 1, timestamp: -1 });
messageSchema.index({ to: 1, read: 1 });
messageSchema.index({ group: 1, timestamp: -1 });

module.exports = mongoose.model('Message', messageSchema);
