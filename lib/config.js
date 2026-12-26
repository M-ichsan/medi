'use strict';
// Semua pengaturan dari environment dikumpulkan di satu tempat.
// Variabel WAJIB: MONGO_URI, CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET
// Variabel OPSIONAL (semua punya default aman, lihat UPGRADE.md):
//   COOKIE_SAMESITE   lax (default) | none  -> pakai 'none' kalau login via iframe huggingface.co tidak nyangkut
//   FRAME_ANCESTORS   siapa yang boleh meng-embed Medi dalam iframe
//   ALLOWED_ORIGINS   daftar origin tambahan (pisah koma), mis. domain custom
//   STRICT_ORIGIN_CHECK  true (default) | false -> matikan cek Origin kalau terlalu ketat di hosting kamu

const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

const sameSiteRaw = String(process.env.COOKIE_SAMESITE || 'lax').toLowerCase();

const config = {
    port: Number(process.env.PORT) || 7860,
    mongoUri: process.env.MONGO_URI,
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    isProd: process.env.NODE_ENV === 'production',

    sessionTtlDays: 30,
    maxSessionsPerUser: 10,
    cookieName: 'medi_sid',
    cookieSameSite: sameSiteRaw === 'none' ? 'None' : 'Lax',

    // daftar username admin (pisahkan dengan koma). Kosong = tidak ada admin.
    adminUsernames: list(process.env.ADMIN_USERNAMES).map((u) => u.toLowerCase()),

    allowedOrigins: list(process.env.ALLOWED_ORIGINS),
    strictOriginCheck: String(process.env.STRICT_ORIGIN_CHECK || 'true').toLowerCase() !== 'false',
    frameAncestors: list(process.env.FRAME_ANCESTORS).length
        ? list(process.env.FRAME_ANCESTORS)
        : ["'self'", 'https://huggingface.co', 'https://*.huggingface.co']
};

function validateEnv() {
    const missing = ['MONGO_URI', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']
        .filter((k) => !process.env[k]);
    return missing;
}

module.exports = { config, validateEnv };
