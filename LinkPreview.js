const mongoose = require('mongoose');

// Cache pratinjau link (judul, deskripsi, URL gambar/logo). Dibuang otomatis lewat TTL (expiresAt).
// Berhasil: 7 hari. Gagal (situs memblokir bot / mati): 6 jam, supaya kartu minimal tidak menembak situs itu terus-menerus.
const schema = new mongoose.Schema({
    key:         { type: String, required: true, unique: true },
    url:         { type: String, required: true },
    host:        { type: String, default: '' },
    ok:          { type: Boolean, default: false },
    title:       { type: String, default: '' },
    description: { type: String, default: '' },
    siteName:    { type: String, default: '' },
    image:       { type: String, default: '' },
    icon:        { type: String, default: '' },
    expiresAt:   { type: Date, required: true, index: { expireAfterSeconds: 0 } }
});

module.exports = mongoose.model('LinkPreview', schema);
