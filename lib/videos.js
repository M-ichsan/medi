'use strict';
// =================================================
// MEDI VIDS — video di post & feed VIDS.
// Alur: browser minta tanda tangan (POST /api/videos/sign) -> unggah LANGSUNG ke Cloudinary (tidak lewat Space HF)
//       -> kirim post dengan public_id -> server memeriksa file asli di Cloudinary (durasi, ukuran, format) sebelum menerimanya.
// Semua logika murni / dependency di-inject supaya bisa diuji tanpa Cloudinary & MongoDB.
// =================================================
const crypto = require('crypto');

const LIMITS = Object.freeze({
    MAX_SECONDS: 60,
    MAX_BYTES: 40 * 1024 * 1024,           // batas olah video paket gratis Cloudinary = 40 MB
    MIN_ACCOUNT_AGE_DAYS: 3,
    DAILY_TICKETS: 5,                       // maksimal 5 tiket upload per akun per 24 jam
    STALE_TICKET_MS: 2 * 60 * 60 * 1000,    // tiket belum dipakai > 2 jam -> file dibuang
    ALLOWED_FORMATS: ['mp4', 'mov', 'webm', 'm4v', '3gp']
});
const FOLDER = 'medi-uploads';
// Versi yang diputar di aplikasi: MP4 H.264 maks lebar 720 (HP lama pun bisa memutar); poster = frame pertama
const PLAY_TRANSFORM = 'f_mp4,vc_h264,ac_aac,w_720,c_limit,q_auto,du_60';
const POSTER_TRANSFORM = 'so_0,w_720,c_limit,f_jpg,q_auto';
const ID_RE = /^medi-uploads\/[a-f0-9]{24}$/;

const isTicketId = (s) => typeof s === 'string' && ID_RE.test(s);

function accountAgeDays(user, now = Date.now()) {
    const id = user && user._id;
    const t = id && typeof id.getTimestamp === 'function' ? id.getTimestamp().getTime() : NaN;
    return Number.isFinite(t) ? (now - t) / 86400000 : 0;
}
const accountOldEnough = (user, now) => accountAgeDays(user, now) >= LIMITS.MIN_ACCOUNT_AGE_DAYS;

// tanda tangan upload Cloudinary: sha1( "k=v&k=v" diurutkan + api_secret ). Hanya parameter ini yang boleh dipakai browser.
function signParams(params, apiSecret) {
    const str = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&');
    return crypto.createHash('sha1').update(str + apiSecret).digest('hex');
}

function buildUploadTicket({ apiSecret, now = Date.now(), hex = crypto.randomBytes(12).toString('hex') }) {
    const params = {
        allowed_formats: LIMITS.ALLOWED_FORMATS.join(','),
        eager: PLAY_TRANSFORM,
        eager_async: 'true',
        folder: FOLDER,
        public_id: hex,
        timestamp: Math.floor(now / 1000)
    };
    return { publicId: `${FOLDER}/${hex}`, params, signature: signParams(params, apiSecret) };
}

// -> { ok:true, video } | { ok:false, error, discard:true }
// `resource` = jawaban Admin API Cloudinary untuk file yang diunggah
// Cloudinary tidak selalu menaruh `duration` di tempat yang sama (tergantung API / opsi). Cari di semua tempat yang lazim;
// kalau tetap tidak ada, pakai `hint` (durasi dari respons upload di browser) HANYA sebagai cadangan, dibatasi pada rentang masuk akal.
function readDuration(resource, hint) {
    const cands = [resource.duration, resource.video && resource.video.duration, resource.video_metadata && resource.video_metadata.duration,
        resource.media_metadata && resource.media_metadata.duration];
    for (const c of cands) { const n = Number(c); if (Number.isFinite(n) && n > 0) return n; }
    const h = Number(hint);
    return Number.isFinite(h) && h > 0 && h < 36000 ? h : NaN;
}

function checkResource(resource, cloudName, hint) {
    if (!resource || resource.resource_type !== 'video') return { ok: false, error: 'File bukan video.', discard: true };
    if (!LIMITS.ALLOWED_FORMATS.includes(String(resource.format || '').toLowerCase())) return { ok: false, error: 'Format video tidak didukung (pakai MP4, MOV, WEBM).', discard: true };
    const duration = readDuration(resource, hint);
    if (!Number.isFinite(duration)) return { ok: false, error: 'Durasi video tidak terbaca. Coba unggah ulang, atau pakai video MP4 lain.', discard: false, noDuration: true, keys: Object.keys(resource) };
    if (duration > LIMITS.MAX_SECONDS + 0.5) return { ok: false, error: `Video terlalu panjang (maks ${LIMITS.MAX_SECONDS} detik).`, discard: true };
    if (!(Number(resource.bytes) > 0) || resource.bytes > LIMITS.MAX_BYTES) return { ok: false, error: `Ukuran video maks ${Math.round(LIMITS.MAX_BYTES / 1048576)} MB.`, discard: true };
    if (!isTicketId(resource.public_id)) return { ok: false, error: 'Video tidak valid.', discard: true };
    return { ok: true, video: buildVideo(cloudName, resource, hint) };
}

// semua URL dibangun server dari public_id + versi (bukan dari URL kiriman klien)
function buildVideo(cloudName, r, hint) {
    const ver = Number(r.version) > 0 ? `v${Math.floor(Number(r.version))}/` : '';
    const base = `https://res.cloudinary.com/${cloudName}/video/upload`;
    return {
        publicId: r.public_id,
        url: `${base}/${ver}${r.public_id}.${String(r.format).toLowerCase()}`,
        play: `${base}/${PLAY_TRANSFORM}/${ver}${r.public_id}.mp4`,
        poster: `${base}/${POSTER_TRANSFORM}/${ver}${r.public_id}.jpg`,
        duration: Math.round(readDuration(r, hint) * 10) / 10,
        width: Math.max(0, Math.floor(Number(r.width) || 0)),
        height: Math.max(0, Math.floor(Number(r.height) || 0)),
        bytes: Math.floor(Number(r.bytes))
    };
}

// bentuk untuk klien (field internal tidak ikut)
function publicVideo(v) {
    if (!v || !v.publicId || typeof v.url !== 'string') return null;
    return { src: v.play || v.url, original: v.url, poster: v.poster || '', duration: v.duration || 0, width: v.width || 0, height: v.height || 0 };
}

// semua file Cloudinary milik sebuah post (untuk pembersihan saat post / akun dihapus)
function postMediaUrls(p) {
    const out = [p && p.imageUrl, ...((p && p.images) || [])];
    if (p && p.video && p.video.url) out.push(p.video.url);
    return out.filter(Boolean);
}

// ---------- Cloudinary sungguhan (diganti saat tes) ----------
const deps = {
    cloudName: () => process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: () => process.env.CLOUDINARY_API_KEY,
    apiSecret: () => process.env.CLOUDINARY_API_SECRET,
    async fetchResource(publicId) {
        require('./upload');                                   // memastikan cloudinary.config sudah dipasang
        const { v2: cloudinary } = require('cloudinary');
        try { return await cloudinary.api.resource(publicId, { resource_type: 'video', media_metadata: true }); }
        catch (err) { if (err && (err.http_code === 404 || (err.error && err.error.http_code === 404))) return null; throw err; }
    },
    async destroy(publicId) {
        require('./upload');
        const { v2: cloudinary } = require('cloudinary');
        return cloudinary.uploader.destroy(publicId, { resource_type: 'video', invalidate: true });
    }
};

// Tiket yang tidak pernah dipakai: file-nya dihapus dari Cloudinary. Dipanggil diam-diam setiap ada permintaan tanda tangan.
async function reapStale(VideoTicket, now = Date.now(), log = console) {
    try {
        const stale = await VideoTicket.find({ status: 'pending', createdAt: { $lt: new Date(now - LIMITS.STALE_TICKET_MS) } }).limit(5).lean();
        for (const t of stale) {
            const claimed = await VideoTicket.findOneAndUpdate({ _id: t._id, status: 'pending' }, { $set: { status: 'reaped' } });
            if (!claimed) continue;
            try { await deps.destroy(t.publicId); } catch (err) { log.error('[VIDS] gagal hapus tiket basi', t.publicId, err && err.message); }
        }
    } catch (err) { log.error('[VIDS] reap gagal:', err && err.message); }
}

module.exports = { LIMITS, FOLDER, PLAY_TRANSFORM, POSTER_TRANSFORM, isTicketId, accountAgeDays, accountOldEnough,
    signParams, buildUploadTicket, checkResource, buildVideo, publicVideo, postMediaUrls, reapStale, deps };
