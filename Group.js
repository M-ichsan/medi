const mongoose = require('mongoose');

// Grup chat. Anggota punya waktu gabung: anggota baru TIDAK melihat riwayat sebelum dia masuk.
const groupSchema = new mongoose.Schema({
    name:  { type: String, required: true, maxlength: 40 },
    owner: { type: String, required: true },          // ADMIN grup: boleh semuanya
    mods:  { type: [String], default: [] },           // moderator: boleh tambah anggota & keluarkan anggota biasa
    avatar: { type: String, default: '' },            // foto grup (URL Cloudinary milik kita)
    members: [{
        _id: false,
        username: { type: String, required: true },
        joinedAt: { type: Date, default: Date.now },
        addedBy:  { type: String, default: '' }
    }],
    createdAt: { type: Date, default: Date.now }
});

groupSchema.index({ 'members.username': 1 });

module.exports = mongoose.model('Group', groupSchema);
