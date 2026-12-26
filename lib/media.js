'use strict';
// =================================================
// MEDIA CLEANUP — hapus file Cloudinary yang sudah tidak dipakai (post/story/pesan dihapus, foto profil diganti, akun dihapus).
// Logika murni + dependency di-inject supaya bisa diuji tanpa Cloudinary / MongoDB.
//
// Aturan keselamatan:
//  - hanya URL hasil upload kita sendiri (akun Cloudinary kita, folder medi-uploads/) yang boleh dihapus;
//  - sebuah file TIDAK dihapus kalau masih ada dokumen lain yang memakai URL yang sama
//    (mis. foto profil yang diarahkan ke foto post orang lain, atau gambar yang dikutip di balasan chat);
//  - semua kegagalan hanya dicatat di log — penghapusan data tidak pernah gagal gara-gara Cloudinary.
// =================================================

const FOLDER = 'medi-uploads';
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// -> { publicId, resourceType } atau null kalau bukan file milik kita
function parseManaged(url, cloudName) {
    if (typeof url !== 'string' || !url || !cloudName) return null;
    const re = new RegExp('^https://res\\.cloudinary\\.com/' + escapeRe(cloudName) + '/(image|video|raw)/upload/(?:[^/?#]+/)*?(?:v\\d+/)?(' + FOLDER + '/[^/?#]+?)(?:\\.[A-Za-z0-9]+)?(?:[?#].*)?$');
    const m = url.match(re);
    if (!m) return null;
    let publicId;
    try { publicId = decodeURIComponent(m[2]); } catch (_) { return null; }
    // harus tepat satu level di bawah folder kita, tanpa trik path
    if (publicId.includes('..') || publicId.split('/').length !== 2) return null;
    return { publicId, resourceType: m[1] };
}

// daftar URL mentah (boleh berisi kosong/null/duplikat) -> URL unik yang boleh dihapus
function managedUrls(list, cloudName) {
    const out = new Set();
    for (const u of list || []) if (parseManaged(u, cloudName)) out.add(u);
    return [...out];
}

// Himpunan URL (dari `urls`) yang MASIH dipakai dokumen mana pun. Kartu share chat (ref.imageUrl) sengaja tidak dihitung:
// itu hanya salinan thumbnail dari post/story yang kalau sudah dihapus, kartunya memang mati.
async function findReferenced(urls, { Post, Story, Message, User }) {
    const used = new Set();
    if (!urls.length) return used;
    const want = new Set(urls);
    const hit = (v) => { if (typeof v === 'string' && want.has(v)) used.add(v); };
    const [posts, stories, messages, users] = await Promise.all([
        Post.find({ $or: [{ imageUrl: { $in: urls } }, { images: { $in: urls } }, { 'video.url': { $in: urls } }] }).select('imageUrl images video').lean(),
        Story.find({ imageUrl: { $in: urls } }).select('imageUrl').lean(),
        Message.find({ $or: [{ imageUrl: { $in: urls } }, { 'replyTo.imageUrl': { $in: urls } }] }).select('imageUrl replyTo').lean(),
        User.find({ $or: [{ profilePic: { $in: urls } }, { banner: { $in: urls } }] }).select('profilePic banner').lean()
    ]);
    posts.forEach((p) => { hit(p.imageUrl); (p.images || []).forEach(hit); hit(p.video && p.video.url); });
    stories.forEach((s) => hit(s.imageUrl));
    messages.forEach((m) => { hit(m.imageUrl); hit(m.replyTo && m.replyTo.imageUrl); });
    users.forEach((u) => { hit(u.profilePic); hit(u.banner); });
    return used;
}

async function pool(items, size, fn) {
    let i = 0;
    const worker = async () => { while (i < items.length) { const item = items[i++]; await fn(item); } };
    await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}

// opts: { cloudName, models, destroy(publicId, resourceType) -> Promise, enabled = true, log = console }
// -> { deleted, kept, failed } (jumlah file)
async function cleanupMedia(rawUrls, opts) {
    const res = { deleted: 0, kept: 0, failed: 0 };
    const log = opts.log || console;
    if (opts.enabled === false) return res;
    const urls = managedUrls(rawUrls, opts.cloudName);
    if (!urls.length) return res;
    let used;
    try { used = await findReferenced(urls, opts.models); }
    catch (err) { log.error('[MEDIA] Cek referensi gagal, penghapusan file dibatalkan:', err && err.message); res.failed = urls.length; return res; }
    const todo = urls.filter((u) => !used.has(u));
    res.kept = urls.length - todo.length;
    await pool(todo, 4, async (u) => {
        const { publicId, resourceType } = parseManaged(u, opts.cloudName);
        try { await opts.destroy(publicId, resourceType); res.deleted += 1; }
        catch (err) { res.failed += 1; log.error('[MEDIA] Gagal menghapus', publicId, err && err.message); }
    });
    return res;
}

module.exports = { parseManaged, managedUrls, findReferenced, cleanupMedia, FOLDER };
