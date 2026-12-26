'use strict';
const express = require('express');
const { avatarOf } = require('../lib/avatar');

const User = require('../User');
const Post = require('../Post');
const Repost = require('../Repost');
const { scheduleCleanup } = require('../lib/cleanup');
const { claim } = require('../lib/dedupe');

const v = require('../lib/validate');
const { requireAuth } = require('../lib/auth');
const { limiters } = require('../lib/security');
const { upload, uploadMany, MAX_POST_IMAGES } = require('../lib/upload');
const { checkAccess, getHiddenAuthors } = require('../lib/privacy');
const { publicPost, collectUsernames, mergeReactions } = require('../lib/serialize');
const { notify } = require('../lib/notify');
const { sendMessage, MessageError } = require('../lib/messaging');
const { validateIdParams } = require('../lib/params');
const hashtags = require('../lib/hashtags');
const { readCommentBody, applyReaction, applyReport } = require('../lib/comments');
const GifLibrary = require('../GifLibrary');
const { addToLibrary, isBlocked } = require('../lib/gifs');
const { repostMeta, withMeta } = require('../lib/repost-meta');
const { mergeFeed, isObjectId } = require('../lib/reposts');
const videos = require('../lib/videos');
const VideoTicket = require('../VideoTicket');

const router = express.Router();
const auth = [requireAuth, limiters.write]; // dipasang di SETIAP route (wajib login)
validateIdParams(router, ['id', 'postId', 'commentId', 'replyId']);

const VALID_REACTIONS = ['like', 'love', 'laugh', 'sad', 'angry', 'fire', 'skull'];

// ---------- helper ----------
async function picMapFor(posts) {
    const names = collectUsernames(posts);
    const users = await User.find({ username: { $in: names } }).select('username profilePic').lean();
    const map = {};
    users.forEach((u) => { map[u.username] = avatarOf(u.profilePic); });
    return map;
}

async function sendPost(res, post, status = 200, extra = {}) {
    const plain = typeof post.toObject === 'function' ? post.toObject() : post;
    const pub = publicPost(plain, await picMapFor([plain]));
    const meta = await repostMeta([plain._id], res.req.user.username);
    res.status(status).json({ ...withMeta([pub], meta)[0], ...extra });
}

// Ambil post HANYA kalau viewer boleh melihat pemiliknya (akun private / diblokir = dianggap tidak ada)
async function loadVisiblePost(req, res, id) {
    const post = await Post.findById(id);
    if (!post) { res.status(404).json({ error: 'Post tidak ditemukan!' }); return null; }
    const access = await checkAccess(req.user, post.username);
    if (!access.ok) { res.status(404).json({ error: 'Post tidak ditemukan!' }); return null; }
    return post;
}

async function loadOwnPost(req, res, id) {
    const post = await Post.findById(id);
    if (!post) { res.status(404).json({ error: 'Post tidak ditemukan' }); return null; }
    if (post.username !== req.user.username) { res.status(403).json({ error: 'Bukan post kamu!' }); return null; }
    return post;
}

// ---------- BUAT & BACA POST ----------
// Foto: field `images` (sampai 10, urutan = urutan carousel). Field lama `image` (1 file) tetap diterima.
// Video: field `videoTicket` (public_id dari /videos/sign, sudah diunggah langsung ke Cloudinary). Satu video per post, tanpa foto.
router.post('/posts', requireAuth, limiters.post, uploadMany.fields([{ name: 'images', maxCount: MAX_POST_IMAGES }, { name: 'image', maxCount: 1 }]), async (req, res) => {
    const files = [...((req.files && req.files.images) || []), ...((req.files && req.files.image) || [])].slice(0, MAX_POST_IMAGES);
    const images = files.map((f) => f.path).filter(Boolean);
    const ticketId = typeof req.body.videoTicket === 'string' ? req.body.videoTicket.trim() : '';
    const wantsVideo = Boolean(ticketId);
    const raw = req.body.content === undefined ? '' : req.body.content;
    const content = v.cleanText(raw, { min: (images.length || wantsVideo) ? 0 : 1, max: 2000 });
    if (content === null) return res.status(400).json({ error: 'Isi postingan wajib diisi (maks 2000 karakter).' });
    if (wantsVideo && images.length) { scheduleCleanup(images); return res.status(400).json({ error: 'Satu post: foto ATAU video, tidak keduanya.' }); }

    let video = null;
    if (wantsVideo) {
        const checked = await claimVideo(req.user, ticketId, Number(req.body.videoDuration));
        if (checked.error) return res.status(checked.status).json({ error: checked.error });
        video = checked.video;
    }
    // klik ganda / kirim ulang: isi + jumlah foto/video sama dari user yang sama dalam 12 dtk = satu post saja
    if (!claim(['post', req.user.username, content, images.length, video ? video.publicId : ''], 12000)) {
        scheduleCleanup(images); // foto duplikat yang sudah terlanjur terunggah dibuang
        return res.json({ message: 'Postingan berhasil mengudara!', duplicate: true });
    }
    await new Post({ username: req.user.username, content, tags: hashtags.extractTags(content), imageUrl: images[0] || '', images, ...(video ? { video, hasVideo: true } : {}) }).save();
    await User.updateOne({ username: req.user.username }, { $inc: { postsCount: 1 } });
    res.json({ message: 'Postingan berhasil mengudara!' });
});

// Tiket valid milik user -> file asli diperiksa di Cloudinary (durasi/ukuran/format) -> { video } atau { error, status }
async function claimVideo(user, publicId, hint) {
    if (!videos.isTicketId(publicId)) return { status: 400, error: 'Video tidak valid.' };
    if (!videos.accountOldEnough(user)) return { status: 403, error: `Akun harus berumur minimal ${videos.LIMITS.MIN_ACCOUNT_AGE_DAYS} hari untuk mengunggah video.` };
    const ticket = await VideoTicket.findOneAndUpdate({ publicId, username: user.username, status: 'pending' }, { $set: { status: 'used' } });
    if (!ticket) return { status: 400, error: 'Video tidak valid atau sudah dipakai. Pilih ulang videonya.' };
    let resource;
    try { resource = await videos.deps.fetchResource(publicId); }
    catch (err) {
        console.error('[VIDS] cek resource gagal:', err && err.message);
        await VideoTicket.updateOne({ _id: ticket._id }, { $set: { status: 'pending' } });
        return { status: 502, error: 'Gagal memeriksa video. Coba lagi sebentar lagi.' };
    }
    if (!resource) {
        await VideoTicket.updateOne({ _id: ticket._id }, { $set: { status: 'pending' } });
        return { status: 400, error: 'Video belum selesai diunggah. Coba lagi.' };
    }
    const r = videos.checkResource(resource, videos.deps.cloudName(), hint);
    if (!r.ok) {
        if (r.noDuration) {
            console.error('[VIDS] durasi tidak ada di respons Cloudinary; field yang ada:', (r.keys || []).join(','));
            await VideoTicket.updateOne({ _id: ticket._id }, { $set: { status: 'pending' } });   // file tetap, bisa dicoba lagi (dibersihkan pereaper kalau tak dipakai)
            return { status: 400, error: r.error };
        }
        await VideoTicket.updateOne({ _id: ticket._id }, { $set: { status: 'rejected' } });
        videos.deps.destroy(publicId).catch((err) => console.error('[VIDS] gagal hapus video ditolak:', err && err.message));
        return { status: 400, error: r.error };
    }
    return { video: r.video };
}

// Minta tanda tangan untuk unggah langsung ke Cloudinary. Dibatasi: umur akun, 5 tiket / 24 jam, hanya parameter yang ditandatangani.
router.post('/videos/sign', requireAuth, limiters.upload, async (req, res) => {
    const me = req.user.username;
    if (!videos.deps.apiSecret() || !videos.deps.cloudName() || !videos.deps.apiKey()) return res.status(503).json({ error: 'Upload video belum dikonfigurasi.' });
    if (!videos.accountOldEnough(req.user)) return res.status(403).json({ error: `Akun harus berumur minimal ${videos.LIMITS.MIN_ACCOUNT_AGE_DAYS} hari untuk mengunggah video.` });
    const since = new Date(Date.now() - 24 * 3600 * 1000);
    if (await VideoTicket.countDocuments({ username: me, createdAt: { $gte: since } }) >= videos.LIMITS.DAILY_TICKETS) {
        return res.status(429).json({ error: `Maksimal ${videos.LIMITS.DAILY_TICKETS} video per 24 jam.` });
    }
    const t = videos.buildUploadTicket({ apiSecret: videos.deps.apiSecret() });
    await VideoTicket.create({ username: me, publicId: t.publicId, status: 'pending' });
    videos.reapStale(VideoTicket);                       // fire-and-forget: buang file tiket basi
    res.json({
        uploadUrl: `https://api.cloudinary.com/v1_1/${videos.deps.cloudName()}/video/upload`,
        apiKey: videos.deps.apiKey(), params: t.params, signature: t.signature, ticket: t.publicId,
        limits: { maxSeconds: videos.LIMITS.MAX_SECONDS, maxBytes: videos.LIMITS.MAX_BYTES }
    });
});

// Feed VIDS: post berisi video, terbaru dulu (paginasi ?before=<ISO>), mengikuti aturan privasi/blokir/sanksi yang sama dengan feed biasa
router.get('/videos', ...auth, async (req, res) => {
    const limit = v.clampInt(req.query.limit, 1, 10, 6);
    const hidden = await getHiddenAuthors(req.user);
    const filter = { hasVideo: true };
    if (req.query.scope === 'friends') {
        // tab TEMAN: hanya video dari temanku, minus yang tersembunyi (blokir/mute)
        const meRow = await User.findOne({ username: req.user.username }).select('friends').lean();
        const ids = ((meRow && meRow.friends) || []).filter((n) => typeof n === 'string' && !hidden.includes(n));
        filter.username = { $in: ids };
    } else if (hidden.length) filter.username = { $nin: hidden };
    if (typeof req.query.before === 'string') {
        const d = new Date(req.query.before);
        if (!Number.isNaN(d.getTime())) filter.timestamp = { $lt: d };
    }
    const posts = await Post.find(filter).sort({ timestamp: -1 }).limit(limit).lean();
    const pics = await picMapFor(posts);
    const pub = posts.map((p) => publicPost(p, pics));
    const meta = await repostMeta(pub.map((p) => p._id), req.user.username);
    res.json(withMeta(pub, meta));
});

router.get('/posts', ...auth, async (req, res) => {
    const me = req.user.username;
    const limit = v.clampInt(req.query.limit, 1, 300, 200);
    const hidden = await getHiddenAuthors(req.user);
    const filter = hidden.length ? { username: { $nin: hidden } } : {};
    const rfilter = hidden.length ? { username: { $nin: hidden } } : {};
    if (typeof req.query.before === 'string') {
        const d = new Date(req.query.before);
        if (!Number.isNaN(d.getTime())) { filter.timestamp = { $lt: d }; rfilter.timestamp = { $lt: d }; }
    }
    const [posts, reposts] = await Promise.all([
        Post.find(filter).sort({ timestamp: -1 }).limit(limit).lean(),
        Repost.find(rfilter).sort({ timestamp: -1 }).limit(limit).lean()
    ]);
    // post asli yang di-repost tapi tidak ada di jendela waktu ini -> ambil terpisah (penulisnya tidak boleh tersembunyi)
    const have = new Set(posts.map((p) => String(p._id)));
    const need = [...new Set(reposts.map((r) => r.postId))].filter((id) => isObjectId(id) && !have.has(id));
    const extra = need.length ? await Post.find({ _id: { $in: need }, ...(hidden.length ? { username: { $nin: hidden } } : {}) }).lean() : [];
    const all = [...posts, ...extra];
    const names = new Set(collectUsernames(all));
    reposts.forEach((r) => names.add(r.username));
    const users = await User.find({ username: { $in: [...names] } }).select('username profilePic').lean();
    const picMap = {};
    users.forEach((u) => { picMap[u.username] = avatarOf(u.profilePic); });

    const pub = posts.map((p) => publicPost(p, picMap));
    const originals = new Map(all.map((p) => [String(p._id), publicPost(p, picMap)]));
    const merged = mergeFeed({ posts: pub, reposts, originals, limit });
    merged.forEach((m) => { if (m.repost) m.repost.by.forEach((b) => { b.profilePic = avatarOf(picMap[b.username]); }); });
    const meta = await repostMeta(merged.map((m) => m._id), me);
    res.json(withMeta(merged, meta));
});

// Post milik satu user (dipakai halaman profil). Akun private yang belum berteman -> kosong.
router.get('/users/:username/posts', ...auth, async (req, res) => {
    const name = req.params.username;
    if (typeof name !== 'string' || !name || name.length > 64) return res.json([]);
    const access = await checkAccess(req.user, name);
    if (!access.ok) return res.json([]);
    const limit = v.clampInt(req.query.limit, 1, 300, 200);
    const posts = await Post.find({ username: name }).sort({ timestamp: -1 }).limit(limit).lean();
    const picMap = await picMapFor(posts);
    const meta = await repostMeta(posts.map((p) => p._id), req.user.username);
    res.json(withMeta(posts.map((p) => publicPost(p, picMap)), meta));
});

// Repost milik satu user (tab REPOSTS di profil). Post asli yang sekarang tidak boleh kamu lihat dilewati.
router.get('/users/:username/reposts', ...auth, async (req, res) => {
    const name = req.params.username;
    if (typeof name !== 'string' || !name || name.length > 64) return res.json([]);
    const access = await checkAccess(req.user, name);
    if (!access.ok) return res.json([]);
    const limit = v.clampInt(req.query.limit, 1, 300, 200);
    const reps = await Repost.find({ username: name }).sort({ timestamp: -1 }).limit(limit).lean();
    const ids = reps.map((r) => r.postId).filter(isObjectId);
    const hidden = await getHiddenAuthors(req.user);
    const posts = ids.length ? await Post.find({ _id: { $in: ids }, ...(hidden.length ? { username: { $nin: hidden } } : {}) }).lean() : [];
    const byId = new Map(posts.map((p) => [String(p._id), p]));
    const names = new Set(collectUsernames(posts)); names.add(name);
    const users = await User.find({ username: { $in: [...names] } }).select('username profilePic').lean();
    const picMap = {};
    users.forEach((u) => { picMap[u.username] = avatarOf(u.profilePic); });
    const meta = await repostMeta(posts.map((p) => p._id), req.user.username);
    const out = [];
    for (const r of reps) {
        const p = byId.get(r.postId);
        if (!p) continue;
        out.push({ ...withMeta([publicPost(p, picMap)], meta)[0], repost: { by: [{ username: name, profilePic: avatarOf(picMap[name]), at: r.timestamp }], at: r.timestamp } });
    }
    res.json(out);
});

// Satu post (dipakai kartu di chat untuk membuka post). Akun private / diblokir = 404.
router.get('/posts/:id', ...auth, async (req, res) => {
    const post = await loadVisiblePost(req, res, req.params.id);
    if (!post) return;
    // ownerPrivate: dipakai popup share untuk menyembunyikan tombol REPOST (akun private tidak bisa di-repost)
    const owner = await User.findOne({ username: post.username }).select('isPrivate').lean();
    await sendPost(res, post, 200, { ownerPrivate: !!(owner && owner.isPrivate) });
});

// Bagikan post ke chat (DM atau grup). Kartu (gambar + cuplikan) dibuat server dari post asli.
// Post dari akun private tidak boleh dibagikan oleh orang lain: cuplikannya akan bocor ke yang bukan teman.
router.post('/posts/:id/share', ...auth, async (req, res) => {
    const me = req.user.username;
    const post = await loadVisiblePost(req, res, req.params.id);
    if (!post) return;
    if (post.username !== me) {
        const owner = await User.findOne({ username: post.username }).select('isPrivate').lean();
        if (owner && owner.isPrivate) return res.status(403).json({ error: 'Post dari akun private tidak bisa dibagikan.' });
    }
    let note = '';
    if (req.body.text !== undefined && req.body.text !== '') {
        note = v.cleanText(req.body.text, { max: 300 });
        if (note === null) return res.status(400).json({ error: 'Pesan maksimal 300 karakter!' });
    }
    try {
        const msg = await sendMessage(req.app.get('io'), me, {
            to: req.body.to,
            text: note,
            ref: { kind: 'post', id: String(post._id), owner: post.username, imageUrl: post.imageUrl || '', text: (post.content || '').slice(0, 160) },
            notifText: `@${me} membagikan sebuah post`
        });
        res.json({ success: true, msg });
    } catch (err) {
        if (err instanceof MessageError) return res.status(err.status).json({ error: err.message });
        throw err;
    }
});

// ---------- LIKE & REAKSI ----------
router.post('/posts/:id/like', ...auth, async (req, res) => {
    const me = req.user.username;
    const post = await loadVisiblePost(req, res, req.params.id);
    if (!post) return;
    if (!Array.isArray(post.likes)) post.likes = [];
    if (!post.likes.includes(me)) {
        post.likes.push(me);
        await notify(req.app.get('io'), {
            to: post.username, from: me, type: 'LIKE', postId: post._id,
            message: 'menyukai postinganmu!', push: `@${me} menyukai postinganmu!`, icon: 'heart'
        });
    } else {
        post.likes.pull(me);
    }
    await post.save();
    await sendPost(res, post);
});

router.post('/posts/:id/react', ...auth, async (req, res) => {
    const me = req.user.username;
    const { type } = req.body;
    if (!VALID_REACTIONS.includes(type)) return res.status(400).json({ error: 'Reaction tidak valid!' });
    const post = await loadVisiblePost(req, res, req.params.id);
    if (!post) return;
    if (!post.reactions) post.reactions = [];

    const idx = post.reactions.findIndex((r) => r.username === me);
    if (idx !== -1) {
        if (post.reactions[idx].type === type) post.reactions.splice(idx, 1); // sama -> hapus
        else post.reactions[idx].type = type; // beda -> ganti
    } else {
        post.reactions.push({ username: me, type });
        await notify(req.app.get('io'), {
            to: post.username, from: me, type: 'REACTION', postId: post._id,
            message: 'bereaksi pada postinganmu!', reaction: type,
            push: `@${me} bereaksi pada postinganmu!`, icon: 'react'
        });
    }
    await post.save();
    res.json({ reactions: post.reactions.map((r) => ({ username: r.username, type: r.type })) });
});

router.get('/posts/:id/reactions', ...auth, async (req, res) => {
    const post = await loadVisiblePost(req, res, req.params.id);
    if (!post) return;
    res.json({ reactions: (post.reactions || []).map((r) => ({ username: r.username, type: r.type })) });
});

// ---------- KOMENTAR & BALASAN ----------
router.get('/posts/:postId/comments', ...auth, async (req, res) => {
    const post = await loadVisiblePost(req, res, req.params.postId);
    if (!post) return;
    const plain = post.toObject();
    res.json({ comments: publicPost(plain, await picMapFor([plain])).comments });
});

const libraryHook = (media, me) => { if (media && media.kind === 'gif') addToLibrary(GifLibrary, media.url, me).catch(() => {}); };

router.post('/posts/:postId/comment', ...auth, async (req, res) => {
    const me = req.user.username;
    const body = readCommentBody(req.body, 'Komentar');
    if (body.error) return res.status(400).json({ error: body.error });
    if (body.media && await isBlocked(GifLibrary, body.media.url)) return res.status(400).json({ error: 'GIF/gambar ini diblokir.' });
    const post = await loadVisiblePost(req, res, req.params.postId);
    if (!post) return;
    const mediaUrl = body.media ? body.media.url : '';
    if (!claim(['comment', me, String(post._id), body.text, mediaUrl], 8000)) return sendPost(res, post);
    post.comments.push({ username: me, text: body.text, media: mediaUrl });
    await post.save();
    libraryHook(body.media, me);
    await notify(req.app.get('io'), {
        to: post.username, from: me, type: 'COMMENT', postId: post._id,
        message: 'mengomentari postinganmu!', excerpt: body.text || '[GIF]', push: `@${me} mengomentari postinganmu!`, icon: 'comment'
    });
    await sendPost(res, post);
});

router.post('/posts/:postId/comment/:commentId/reply', ...auth, async (req, res) => {
    const me = req.user.username;
    const body = readCommentBody(req.body, 'Balasan');
    if (body.error) return res.status(400).json({ error: body.error });
    if (body.media && await isBlocked(GifLibrary, body.media.url)) return res.status(400).json({ error: 'GIF/gambar ini diblokir.' });
    const post = await loadVisiblePost(req, res, req.params.postId);
    if (!post) return;
    const comment = post.comments.id(req.params.commentId);
    if (!comment) return res.status(404).json({ error: 'Komentar tidak ditemukan' });
    const mediaUrl = body.media ? body.media.url : '';
    if (!claim(['reply', me, String(comment._id), body.text, mediaUrl], 8000)) return sendPost(res, post);
    comment.replies.push({ username: me, text: body.text, media: mediaUrl });
    await post.save();
    libraryHook(body.media, me);
    await notify(req.app.get('io'), {
        to: comment.username, from: me, type: 'REPLY', postId: post._id,
        message: 'membalas komentarmu!', excerpt: body.text || '[GIF]', push: `@${me} membalas komentarmu!`, icon: 'reply'
    });
    await sendPost(res, post);
});

// ---------- REAKSI KOMENTAR & BALASAN ----------
async function reactToNode(req, res, pick) {
    const me = req.user.username;
    const { type } = req.body;
    if (!VALID_REACTIONS.includes(type)) return res.status(400).json({ error: 'Reaction tidak valid!' });
    const post = await loadVisiblePost(req, res, req.params.postId);
    if (!post) return;
    const comment = post.comments.id(req.params.commentId);
    if (!comment) return res.status(404).json({ error: 'Komentar tidak ditemukan' });
    const node = pick(comment);
    if (!node) return res.status(404).json({ error: 'Balasan tidak ditemukan' });
    const { added } = applyReaction(node, me, type);
    await post.save();
    if (added) {
        await notify(req.app.get('io'), {
            to: node.username, from: me, type: 'REACTION', postId: post._id,
            message: comment === node ? 'bereaksi pada komentarmu!' : 'bereaksi pada balasanmu!', reaction: type,
            excerpt: node.text || '[GIF]', push: `@${me} bereaksi pada komentarmu!`, icon: 'react'
        });
    }
    res.json({ reactions: mergeReactions(node.reactions, node.likes) });
}
router.post('/posts/:postId/comment/:commentId/react', ...auth, (req, res) => reactToNode(req, res, (c) => c));
router.post('/posts/:postId/comment/:commentId/reply/:replyId/react', ...auth, (req, res) => reactToNode(req, res, (c) => c.replies.id(req.params.replyId)));

// ---------- LAPOR KOMENTAR & BALASAN ----------
async function reportNode(req, res, pick) {
    const post = await loadVisiblePost(req, res, req.params.postId);
    if (!post) return;
    const comment = post.comments.id(req.params.commentId);
    if (!comment) return res.status(404).json({ error: 'Komentar tidak ditemukan' });
    const node = pick(comment);
    if (!node) return res.status(404).json({ error: 'Balasan tidak ditemukan' });
    const r = applyReport(node, req.user.username);
    if (!r.ok) return res.status(400).json({ error: 'Kamu tidak bisa melaporkan komentarmu sendiri.' });
    await post.save();
    res.json({ success: true });   // jumlah laporan & status sembunyi tidak dibocorkan ke pelapor
}
router.post('/posts/:postId/comment/:commentId/report', ...auth, (req, res) => reportNode(req, res, (c) => c));
router.post('/posts/:postId/comment/:commentId/reply/:replyId/report', ...auth, (req, res) => reportNode(req, res, (c) => c.replies.id(req.params.replyId)));

router.post('/posts/:postId/comment/:commentId/like', ...auth, async (req, res) => {
    const me = req.user.username;
    const post = await loadVisiblePost(req, res, req.params.postId);
    if (!post) return;
    const comment = post.comments.id(req.params.commentId);
    if (!comment) return res.status(404).json({ error: 'Komentar tidak ditemukan' });
    if (!comment.likes) comment.likes = [];
    if (comment.likes.includes(me)) {
        comment.likes.pull(me);
    } else {
        comment.likes.push(me);
        await notify(req.app.get('io'), {
            to: comment.username, from: me, type: 'LIKE', postId: post._id,
            message: 'menyukai komentarmu!', excerpt: comment.text, push: `@${me} menyukai komentarmu!`, icon: 'heart'
        });
    }
    await post.save();
    res.json({ likes: comment.likes });
});

router.post('/posts/:postId/comment/:commentId/reply/:replyId/like', ...auth, async (req, res) => {
    const me = req.user.username;
    const post = await loadVisiblePost(req, res, req.params.postId);
    if (!post) return;
    const comment = post.comments.id(req.params.commentId);
    if (!comment) return res.status(404).json({ error: 'Komentar tidak ditemukan' });
    const reply = comment.replies.id(req.params.replyId);
    if (!reply) return res.status(404).json({ error: 'Balasan tidak ditemukan' });
    if (!reply.likes) reply.likes = [];
    if (reply.likes.includes(me)) {
        reply.likes.pull(me);
    } else {
        reply.likes.push(me);
        await notify(req.app.get('io'), {
            to: reply.username, from: me, type: 'LIKE', postId: post._id,
            message: 'menyukai balasanmu!', excerpt: reply.text, push: `@${me} menyukai balasanmu!`, icon: 'heart'
        });
    }
    await post.save();
    res.json({ likes: reply.likes });
});

// ---------- HAPUS ----------
router.delete('/posts/:postId', ...auth, async (req, res) => {
    const post = await loadOwnPost(req, res, req.params.postId);
    if (!post) return;
    await Post.deleteOne({ _id: post._id });
    await Repost.deleteMany({ postId: String(post._id) });
    await User.updateOne({ username: post.username }, { $inc: { postsCount: -1 } });
    scheduleCleanup(videos.postMediaUrls(post));
    res.json({ success: true });
});

// Komentar bisa dihapus oleh penulisnya ATAU pemilik post
router.delete('/posts/:postId/comment/:commentId', ...auth, async (req, res) => {
    const post = await loadVisiblePost(req, res, req.params.postId);
    if (!post) return;
    const comment = post.comments.id(req.params.commentId);
    if (!comment) return res.status(404).json({ error: 'Komentar tidak ditemukan' });
    if (comment.username !== req.user.username && post.username !== req.user.username) {
        return res.status(403).json({ error: 'Bukan komentar kamu!' });
    }
    post.comments.pull(req.params.commentId);
    await post.save();
    res.json({ success: true });
});

router.delete('/posts/:postId/comment/:commentId/reply/:replyId', ...auth, async (req, res) => {
    const post = await loadVisiblePost(req, res, req.params.postId);
    if (!post) return;
    const comment = post.comments.id(req.params.commentId);
    if (!comment) return res.status(404).json({ error: 'Komentar tidak ditemukan' });
    const reply = comment.replies.id(req.params.replyId);
    if (!reply) return res.status(404).json({ error: 'Balasan tidak ditemukan' });
    if (reply.username !== req.user.username && post.username !== req.user.username) {
        return res.status(403).json({ error: 'Bukan balasan kamu!' });
    }
    comment.replies.pull(req.params.replyId);
    await post.save();
    res.json({ success: true });
});

// ---------- VIEW, STATS, PIN, EDIT, REPORT ----------
router.post('/posts/:postId/view', ...auth, async (req, res) => {
    const post = await loadVisiblePost(req, res, req.params.postId);
    if (!post) return;
    if (post.username !== req.user.username) {
        await Post.updateOne({ _id: post._id }, { $addToSet: { views: req.user.username } });
    }
    res.json({ success: true });
});

// Daftar penonton hanya untuk pemilik post; orang lain hanya melihat jumlah
router.get('/posts/:postId/stats', ...auth, async (req, res) => {
    const post = await loadVisiblePost(req, res, req.params.postId);
    if (!post) return;
    const isOwner = post.username === req.user.username;
    res.json({
        viewCount: (post.views || []).length,
        viewers: isOwner ? (post.views || []) : [],
        likeCount: (post.likes || []).length,
        likers: post.likes || [],
        pinned: Boolean(post.pinned)
    });
});

// ---------- SIMPAN POST (tab SAVED di profil, hanya pemilik yang melihat) ----------
const MAX_SAVED = 500;
router.post('/posts/:postId/save', ...auth, async (req, res) => {
    const post = await loadVisiblePost(req, res, req.params.postId);
    if (!post) return;
    const id = String(post._id);
    const me = await User.findOne({ username: req.user.username }).select('savedPosts').lean();
    if (((me && me.savedPosts) || []).length >= MAX_SAVED) return res.status(400).json({ error: 'Simpanan penuh (maks ' + MAX_SAVED + ' post).' });
    await User.updateOne({ username: req.user.username }, { $addToSet: { savedPosts: id } });
    res.json({ saved: true });
});

router.delete('/posts/:postId/save', ...auth, async (req, res) => {
    await User.updateOne({ username: req.user.username }, { $pull: { savedPosts: String(req.params.postId) } });
    res.json({ saved: false });
});

router.get('/saved/ids', ...auth, async (req, res) => {
    const me = await User.findOne({ username: req.user.username }).select('savedPosts').lean();
    res.json(((me && me.savedPosts) || []).slice(-MAX_SAVED));
});

// Daftar simpanan: post yang sudah dihapus atau yang pemiliknya sekarang tidak boleh kamu lihat (private/blokir) dilewati.
router.get('/saved', ...auth, async (req, res) => {
    const me = await User.findOne({ username: req.user.username }).select('savedPosts').lean();
    const ids = ((me && me.savedPosts) || []).filter((i) => /^[a-f0-9]{24}$/i.test(i)).slice(-MAX_SAVED);
    const posts = ids.length ? await Post.find({ _id: { $in: ids } }).lean() : [];
    const owners = [...new Set(posts.map((p) => p.username))];
    const okOwner = new Set();
    for (const o of owners) { const a = await checkAccess(req.user, o); if (a.ok) okOwner.add(o); }
    const visible = posts.filter((p) => okOwner.has(p.username)).sort((a, b) => ids.indexOf(String(b._id)) - ids.indexOf(String(a._id)));
    const picMap = await picMapFor(visible);
    const meta = await repostMeta(visible.map((p) => p._id), req.user.username);
    res.json(withMeta(visible.map((p) => publicPost(p, picMap)), meta).map((p) => ({ ...p, saved: true })));
});

// ---------- REPOST ----------
// Akun private tidak bisa di-repost (isinya akan bocor ke pengikut yang bukan teman); post sendiri juga tidak.
router.post('/posts/:postId/repost', ...auth, async (req, res) => {
    const me = req.user.username;
    const post = await loadVisiblePost(req, res, req.params.postId);
    if (!post) return;
    if (post.username === me) return res.status(400).json({ error: 'Postinganmu sendiri tidak perlu di-repost.' });
    const owner = await User.findOne({ username: post.username }).select('isPrivate').lean();
    if (owner && owner.isPrivate) return res.status(403).json({ error: 'Post dari akun private tidak bisa di-repost.' });
    let created = false;
    try { await Repost.create({ username: me, postId: String(post._id) }); created = true; }
    catch (err) { if (!err || err.code !== 11000) throw err; }          // sudah pernah: tetap sukses (idempoten)
    if (created) {
        await notify(req.app.get('io'), {
            to: post.username, from: me, type: 'REPOST', postId: post._id,
            message: 'me-repost postinganmu!', push: `@${me} me-repost postinganmu!`, icon: 'repost'
        });
    }
    res.json({ reposted: true, repostCount: await Repost.countDocuments({ postId: String(post._id) }) });
});

router.delete('/posts/:postId/repost', ...auth, async (req, res) => {
    const id = String(req.params.postId);
    await Repost.deleteOne({ username: req.user.username, postId: id });
    res.json({ reposted: false, repostCount: await Repost.countDocuments({ postId: id }) });
});

router.post('/posts/:postId/pin', ...auth, async (req, res) => {
    const post = await loadOwnPost(req, res, req.params.postId);
    if (!post) return;
    await Post.updateMany({ username: post.username, pinned: true }, { $set: { pinned: false } });
    const pinned = !post.pinned;
    await Post.updateOne({ _id: post._id }, { $set: { pinned } });
    res.json({ success: true, pinned });
});

router.patch('/posts/:postId/edit', ...auth, async (req, res) => {
    const content = v.cleanText(req.body.content, { min: 1, max: 2000 });
    if (content === null) return res.status(400).json({ error: 'Isi postingan wajib diisi (maks 2000 karakter).' });
    const post = await loadOwnPost(req, res, req.params.postId);
    if (!post) return;
    await Post.updateOne({ _id: post._id }, { $set: { content, tags: hashtags.extractTags(content) } });
    res.json({ success: true });
});

router.post('/posts/:postId/report', ...auth, async (req, res) => {
    const me = req.user.username;
    const post = await loadVisiblePost(req, res, req.params.postId);
    if (!post) return;
    if (post.username === me) return res.status(400).json({ error: 'Tidak bisa melaporkan post sendiri.' });
    if ((post.reports || []).some((r) => r.username === me)) return res.json({ success: false, message: 'Sudah dilaporkan' });
    const reason = v.cleanText(req.body.reason, { max: 100 }) || 'Tidak sesuai';
    await Post.updateOne({ _id: post._id }, { $push: { reports: { username: me, reason } } });
    res.json({ success: true });
});

// ---------- HASHTAG ----------
router.get('/hashtags/search', ...auth, async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.replace(/^#/, '') : '';
    if (!/^[a-zA-Z0-9_]{1,30}$/.test(q)) return res.json([]);
    const hidden = await getHiddenAuthors(req.user);
    const filter = { content: { $regex: '#' + v.escapeRegex(q), $options: 'i' } };
    if (hidden.length) filter.username = { $nin: hidden };
    const posts = await Post.find(filter, { content: 1 }).sort({ timestamp: -1 }).limit(100).lean();

    const tagCount = {};
    posts.forEach((p) => {
        (p.content.match(/#([a-zA-Z0-9_]+)/g) || []).forEach((tag) => {
            if (tag.toLowerCase().includes('#' + q.toLowerCase())) tagCount[tag] = (tagCount[tag] || 0) + 1;
        });
    });
    res.json(Object.entries(tagCount).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([tag, count]) => ({ tag, count })));
});

// ---------- UPLOAD GAMBAR UMUM (foto profil, dll) ----------
router.post('/upload', requireAuth, limiters.upload, upload.single('image'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Gagal upload gambar!' });
    res.json({ imageUrl: req.file.path });
});

module.exports = router;
