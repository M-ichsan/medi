'use strict';
// =================================================
// UPLOAD GAMBAR — Cloudinary, dengan batas ukuran & tipe file.
// Selalu pasang requireAuth SEBELUM upload.single(...) supaya orang asing tidak bisa menghabiskan kuota Cloudinary.
// =================================================
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const { CloudinaryStorage } = require('multer-storage-cloudinary');

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const MAX_BYTES = 8 * 1024 * 1024; // 8 MB

const storage = new CloudinaryStorage({
    cloudinary,
    params: {
        folder: 'medi-uploads',
        allowed_formats: ['jpg', 'jpeg', 'png', 'gif', 'webp'],
        transformation: [{ width: 1080, crop: 'limit' }]
    }
});

function imageFilter(req, file, cb) {
    if (ALLOWED_MIME.has(file.mimetype)) return cb(null, true);
    const err = new Error('Format gambar tidak didukung! Pakai JPG, PNG, GIF, atau WEBP.');
    err.status = 400;
    cb(err);
}

const upload = multer({
    storage,
    limits: { fileSize: MAX_BYTES, files: 1, fields: 30, fieldSize: 10 * 1024 },
    fileFilter: imageFilter
});

// Post multi-foto: sampai MAX_POST_IMAGES file (field `images`; field lama `image` tetap diterima)
const MAX_POST_IMAGES = 10;
const uploadMany = multer({
    storage,
    limits: { fileSize: MAX_BYTES, files: MAX_POST_IMAGES, fields: 30, fieldSize: 10 * 1024 },
    fileFilter: imageFilter
});

module.exports = { upload, uploadMany, MAX_BYTES, MAX_POST_IMAGES };
