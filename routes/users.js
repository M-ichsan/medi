'use strict';
const express = require('express');
const mongoose = require('mongoose');
const { avatarOf, isPresetAvatar } = require('../lib/avatar');

const User = require('../User');
const Post = require('../Post');
const Repost = require('../Repost');
const Story = require('../Story');
const Bbc = require('../Bbc');
const Message = require('../Message');
const Session = require('../Session');
const Relationship = require('../Relationship');

const { scheduleCleanup } = require('../lib/cleanup');
const v = require('../lib/validate');
const { config } = require('../lib/config');
const { requireAuth } = require('../lib/auth');
const { upload } = require('../lib/upload');
const { canUploadBanner } = require('../lib/perks');
const { limiters } = require('../lib/security');
const { checkAccess, isBlockedBetween, relationshipOf, isFriendOf } = require('../lib/privacy');
const { publicUser, miniUser } = require('../lib/serialize');
const { notify } = require('../lib/notify');
const moderation = require('../lib/moderation');
const UserReport = require('../UserReport');
const userReports = require('../lib/user-reports');
const Feedback = require('../Feedback');
const { postMediaUrls } = require('../lib/videos');
const feedbackLib = require('../lib/feedback');
const { verifyPassword } = require('../lib/passwords');
const { resolveSettings } = require('../lib/settings');

const router = express.Router();
const auth = [requireAuth, limiters.write]; // dipasang di SETIAP route di file ini (wajib login)

const usernameParam = (raw) => (typeof raw === 'string' && raw.length > 0 && raw.length <= 64 ? raw : null);

async function syncFriendCounts(...usernames) {
    for (const name of usernames) {
        const u = await User.findOne({ username: name }).select('friends').lean();
        if (u) await User.updateOne({ username: name }, { $set: { friendsCount: (u.friends || []).length } });
    }
}

// Jadikan a & b berteman (mutual) dan bersihkan request yang tertunda di antara mereka
async function makeFriends(a, b) {
    await User.updateOne({ username: a }, {
        $addToSet: { friends: b },
        $pull: { notifications: { fromUser: b, type: 'FRIEND_REQUEST' } }
    });
    await User.updateOne({ username: b }, {
        $addToSet: { friends: a },
        $pull: { notifications: { fromUser: a, type: 'FRIEND_REQUEST' } }
    });
    await syncFriendCounts(a, b);
}

// ---------------- PROFIL ----------------
router.get('/profile/:username', ...auth, async (req, res) => {
    const name = usernameParam(req.params.username);
    if (!name) return res.status(400).json({ error: 'USER_NOT_FOUND' });

    const access = await checkAccess(req.user, name);
    // Akun private tetap menampilkan header profil (foto, bio, jumlah) — kontennya yang dikunci
    if (!access.target) return res.status(404).json({ error: 'USER_NOT_FOUND' });
    const t = access.target;

    const isSelf = req.user.username === name;
    const [postsCount, relationship, selfRow] = await Promise.all([
        Post.countDocuments({ username: name }),
        relationshipOf(req.user, name),
        // req.user tidak membawa lastOnline (VIEWER_FIELDS) -> untuk profil sendiri ambil terpisah,
        // kalau tidak status selalu tampil "STATUS_DISEMBUNYIKAN" padahal tidak disembunyikan
        isSelf ? User.findOne({ username: name }).select('lastOnline').lean() : null
    ]);
    const hideOnline = !isSelf && resolveSettings(t.settings).showOnline === false;
    const lastOnline = isSelf ? ((selfRow && selfRow.lastOnline) || new Date()) : (t.lastOnline || null);
    res.json({
        ...publicUser(t),
        lastOnline: hideOnline ? null : lastOnline,
        friendsCount: (t.friends || []).length,
        joinedAt: t._id && typeof t._id.getTimestamp === 'function' ? t._id.getTimestamp() : null,
        postsCount,
        relationship,
        canViewContent: access.ok,
        isPrivate: Boolean(t.isPrivate)
    });
});

router.put('/profile', ...auth, async (req, res) => {
    const { bio, profilePic, newUsername } = req.body;
    const update = {};

    if (typeof newUsername === 'string' && newUsername && newUsername !== req.user.username) {
        // Ganti username butuh konfirmasi password + cascade ke semua data: lihat POST /api/account/username
        return res.status(400).json({ error: 'Ganti username lewat menu Settings.' });
    }
    if (bio !== undefined) {
        const clean = v.cleanText(bio, { max: 200 });
        if (clean === null) return res.status(400).json({ error: 'Bio maksimal 200 karakter!' });
        update.bio = clean;
    }
    if (req.body.location !== undefined) {
        const clean = v.cleanText(req.body.location, { max: 40 });
        if (clean === null) return res.status(400).json({ error: 'Lokasi maksimal 40 karakter!' });
        update.location = clean;
    }
    if (profilePic !== undefined) {
        if (typeof profilePic !== 'string' || !(isPresetAvatar(profilePic) || v.isOwnImageUrl(profilePic, config.cloudName))) {
            return res.status(400).json({ error: 'Foto profil tidak valid!' });
        }
        update.profilePic = profilePic;
    }
    if (Object.keys(update).length) await User.updateOne({ username: req.user.username }, { $set: update });
    // foto profil lama tidak dipakai lagi -> hapus filenya (dilewati kalau URL yang sama masih dipakai dokumen lain)
    if (update.profilePic !== undefined && req.user.profilePic && req.user.profilePic !== update.profilePic) scheduleCleanup([req.user.profilePic]);
    res.json({ message: 'SYSTEM_UPDATE_SUCCESS' });
});

// ---------------- BANNER PROFIL ----------------
// Gerbang hadiah ada di lib/perks.js (nanti: hanya akun yang sudah sambung email).
router.post('/profile/banner', requireAuth, limiters.upload, upload.single('image'), async (req, res) => {
    if (!canUploadBanner(req.user)) return res.status(403).json({ error: 'Banner khusus akun yang sudah menyambungkan email.' });
    if (!req.file || !req.file.path) return res.status(400).json({ error: 'Pilih gambar banner dulu!' });
    await User.updateOne({ username: req.user.username }, { $set: { banner: req.file.path } });
    if (req.user.banner && req.user.banner !== req.file.path) scheduleCleanup([req.user.banner]);
    res.json({ banner: req.file.path });
});

router.delete('/profile/banner', ...auth, async (req, res) => {
    await User.updateOne({ username: req.user.username }, { $set: { banner: '' } });
    scheduleCleanup([req.user.banner]);
    res.json({ banner: '' });
});

// ---------------- MOOD & PING ----------------
router.get('/mood/:username', ...auth, async (req, res) => {
    const name = usernameParam(req.params.username);
    const access = name ? await checkAccess(req.user, name) : { target: null };
    if (!access.target) return res.status(404).json({ error: 'USER_NOT_FOUND' });
    res.json({ mood: access.target.mood || '' });
});

router.post('/mood', ...auth, async (req, res) => {
    const mood = req.body.mood === undefined || req.body.mood === null ? '' : v.cleanText(req.body.mood, { max: 30 });
    if (mood === null) return res.status(400).json({ error: 'Mood max 30 karakter!' });
    await User.updateOne({ username: req.user.username }, { $set: { mood } });
    res.json({ ok: true, mood });
});

router.post('/users/ping', ...auth, async (req, res) => {
    await User.updateOne({ username: req.user.username }, { $set: { lastOnline: new Date() } });
    res.json({ ok: true });
});

// ---------------- HAPUS AKUN ----------------
// Wajib konfirmasi password. Path lama (/api/users/:username) tetap ada, tapi hanya untuk akun sendiri.
async function deleteAccount(req, res) {
    const me = req.user.username;
    const { password } = req.body;
    if (typeof password !== 'string' || !password) return res.status(400).json({ error: 'Password wajib diisi untuk menghapus akun!' });

    const user = await User.findOne({ username: me }).select('password profilePic banner');
    if (!(await verifyPassword(user, password))) return res.status(401).json({ error: 'Password salah!' });

    // Bersihkan jejak akun di semua koleksi, dokumen User dihapus paling akhir (kalau gagal di tengah, bisa dicoba lagi)
    const myPosts = await Post.find({ username: me }).select('_id imageUrl images video').lean();
    const myPostIds = myPosts.map((p) => String(p._id));
    // kumpulkan semua file Cloudinary milik akun ini SEBELUM datanya dihapus; filenya dihapus setelah semua dokumen hilang
    const mediaUrls = [user.profilePic, user.banner];
    myPosts.forEach((p) => postMediaUrls(p).forEach((u) => mediaUrls.push(u)));
    (await Story.find({ username: me }).select('imageUrl').lean()).forEach((x) => mediaUrls.push(x.imageUrl));
    (await Message.find({ from: me, imageUrl: { $ne: '' } }).select('imageUrl').lean()).forEach((x) => mediaUrls.push(x.imageUrl));
    await Promise.all([
        Post.deleteMany({ username: me }),
        Repost.deleteMany({ $or: [{ username: me }, { postId: { $in: myPostIds } }] }),
        Story.deleteMany({ username: me }),
        Bbc.deleteMany({ username: me }),
        Message.deleteMany({ $or: [{ from: me }, { to: me }] }),
        Session.deleteMany({ username: me }),
        Relationship.deleteMany({ $or: [{ a: me }, { b: me }] })
    ]);
    await Post.updateMany({ 'comments.username': me }, { $pull: { comments: { username: me } } });
    await Post.updateMany({ 'comments.replies.username': me }, { $pull: { 'comments.$[].replies': { username: me } } });
    // like & reaksi di komentar/balasan orang lain
    await Post.updateMany({ 'comments.likes': me }, { $pull: { 'comments.$[].likes': me } });
    await Post.updateMany({ 'comments.reactions.username': me }, { $pull: { 'comments.$[].reactions': { username: me } } });
    await Post.updateMany({ 'comments.replies.likes': me }, { $pull: { 'comments.$[].replies.$[].likes': me } });
    await Post.updateMany({ 'comments.replies.reactions.username': me }, { $pull: { 'comments.$[].replies.$[].reactions': { username: me } } });
    await Post.updateMany({ likes: me }, { $pull: { likes: me } });
    await Post.updateMany({ views: me }, { $pull: { views: me } });
    await Post.updateMany({ 'reactions.username': me }, { $pull: { reactions: { username: me } } });
    await Story.updateMany({}, { $pull: { views: { username: me }, likes: { username: me }, replies: { username: me } } });
    await User.updateMany({}, {
        $pull: { friends: me, muted: me, blocked: me, notifications: { fromUser: me } }
    });
    await User.deleteOne({ username: me });
    require('../lib/seclog').record('account_deleted', { username: me, req });
    scheduleCleanup(mediaUrls);

    const io = req.app.get('io');
    if (io) io.in(me).disconnectSockets(true);
    res.json({ message: 'Akun & semua datamu berhasil dihapus' });
}
router.delete('/account', ...auth, deleteAccount);
router.delete('/users/:username', ...auth, (req, res, next) => {
    if (req.params.username !== req.user.username) return res.status(403).json({ error: 'Bukan akunmu!' });
    return deleteAccount(req, res, next);
});

// ---------------- LAPOR AKUN ----------------
// Hanya mencatat untuk admin. Respons selalu sama (tidak membocorkan berapa orang yang sudah melapor / apakah akun ditindak).
router.post('/users/:username/report', ...auth, async (req, res) => {
    const name = v.validateUsername(req.params.username);
    if (!name.ok) return res.status(400).json({ error: 'Username tidak valid.' });
    if (name.value === req.user.username) return res.status(400).json({ error: 'Tidak bisa melaporkan dirimu sendiri.' });
    const parsed = userReports.parseReport(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const target = await User.findOne({ username: name.value }).select('username').lean();
    if (!target) return res.status(404).json({ error: 'Akun tidak ditemukan.' });
    const r = await userReports.fileReport(UserReport, { target: target.username, reporter: req.user.username, kind: 'account', ...parsed.value });
    if (!r.ok) return res.status(r.reason === 'limit' ? 429 : 500).json({ error: r.reason === 'limit' ? 'Terlalu banyak laporan hari ini. Coba lagi besok.' : 'Gagal mengirim laporan.' });
    res.json({ success: true });
});

// ---------------- KIRIM MASUKAN ----------------
router.post('/feedback', ...auth, async (req, res) => {
    const parsed = feedbackLib.parseFeedback(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const r = await feedbackLib.saveFeedback(Feedback, { username: req.user.username, userAgent: req.get('user-agent'), ...parsed.value });
    if (!r.ok) return res.status(r.reason === 'limit' ? 429 : 500).json({ error: r.reason === 'limit' ? 'Terlalu banyak masukan hari ini. Coba lagi besok.' : 'Gagal mengirim masukan.' });
    res.json({ success: true });
});

// ---------------- CARI & REKOMENDASI ----------------
router.get('/search', ...auth, async (req, res) => {
    const q = req.query.q;
    if (typeof q !== 'string' || !q.trim() || q.length > 30) return res.json([]);
    // Pencarian nama tetap boleh menemukan akun private (supaya bisa diikuti); yang disembunyikan hanya blokir dua arah
    const blockedBoth = new Set(req.user.blocked || []);
    const blockers = await User.find({ blocked: req.user.username }).select('username').lean();
    blockers.forEach((b) => blockedBoth.add(b.username));
    (await moderation.getRestrictedUsernames(User)).forEach((n) => blockedBoth.add(n));
    // ?limit=1..30 (default 8): overlay search memakai 8, tab AKUN di halaman pencarian meminta lebih banyak
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 8, 1), 30);
    const needle = q.trim();
    const esc = v.escapeRegex(needle);
    const base = { $options: 'i', $nin: [...blockedBoth] };
    const pick = (f) => f.select('username profilePic bio').limit(limit).lean();
    // yang diawali kata kunci didahulukan, baru yang sekadar mengandung
    const starts = await pick(User.find({ username: { $regex: '^' + esc, ...base } }));
    let users = starts;
    if (starts.length < limit) {
        const taken = new Set(starts.map((u) => u.username));
        const more = await pick(User.find({ username: { $regex: esc, $options: 'i', $nin: [...blockedBoth, ...taken] } }));
        users = starts.concat(more);
    }
    const lower = needle.toLowerCase();
    const rank = (u) => (u.username.toLowerCase() === lower ? 0 : u.username.toLowerCase().startsWith(lower) ? 1 : 2);
    users.sort((a, b) => rank(a) - rank(b) || a.username.length - b.username.length || a.username.localeCompare(b.username));
    const friends = new Set(req.user.friends || []);
    res.json(users.slice(0, limit).map((u) => ({ ...miniUser(u), isFriend: friends.has(u.username), isMe: u.username === req.user.username })));
});

router.get('/users/recommendations/:username', ...auth, async (req, res) => {
    const me = req.user;
    const blockers = await User.find({ blocked: me.username }).select('username').lean();
    const exclude = [me.username, ...(me.friends || []), ...(me.blocked || []), ...blockers.map((b) => b.username),
        ...(await moderation.getRestrictedUsernames(User))];
    const users = await User.aggregate([
        { $match: { username: { $nin: exclude } } },
        { $sample: { size: 5 } },
        { $project: { _id: 0, username: 1, profilePic: 1, bio: 1 } }
    ]);
    res.json(users.map(miniUser));
});

// Daftar teman satu akun. `mutual` = kamu juga berteman dengannya (ditaruh paling atas), `isMe` = dirimu sendiri.
// Field lama (username, profilePic) tetap ada, jadi pemakai lama endpoint ini tidak terganggu.
router.get('/users/:username/friends', ...auth, async (req, res) => {
    const name = usernameParam(req.params.username);
    const access = name ? await checkAccess(req.user, name) : { target: null };
    if (!access.target) return res.status(404).json({ error: 'User not found' });
    if (!access.ok) return res.json([]); // akun private: daftar teman hanya untuk teman
    const me = req.user.username;
    const myFriends = new Set(req.user.friends || []);
    const friends = await User.find({ username: { $in: access.target.friends || [] } }).select('username profilePic bio').lean();
    const rows = friends.map((f) => ({
        username: f.username,
        profilePic: avatarOf(f.profilePic),
        bio: (f.bio || '').slice(0, 80),
        isMe: f.username === me,
        mutual: f.username !== me && myFriends.has(f.username)
    }));
    const rank = (r) => (r.isMe ? 0 : r.mutual ? 1 : 2);
    rows.sort((a, b) => (rank(a) - rank(b)) || a.username.localeCompare(b.username, 'id', { sensitivity: 'base' }));
    res.json(rows);
});

// Daftar teman + status online dalam SATU query (panel "Teman" di home). Online = ping < 5 menit,
// dan hanya kalau teman itu tidak menyembunyikan status online (Settings). Online di urutan teratas.
router.get('/friends/overview', ...auth, async (req, res) => {
    const me = await User.findOne({ username: req.user.username }).select('friends').lean();
    const names = (me && me.friends) || [];
    const friends = await User.find({ username: { $in: names } }).select('username profilePic lastOnline settings').lean();
    const now = Date.now();
    // BBC (status 24 jam) milik teman ikut dikirim di sini, supaya klien tidak perlu 2 request per teman
    const bbcs = await Bbc.find({ username: { $in: names }, createdAt: { $gt: new Date(now - 24 * 3600 * 1000) } }).select('username text createdAt').lean();
    const bbcMap = new Map(bbcs.map((b) => [b.username, { text: b.text, createdAt: b.createdAt }]));
    const rows = friends.map((f) => {
        const visible = resolveSettings(f.settings).showOnline !== false;
        const online = visible && f.lastOnline && now - new Date(f.lastOnline).getTime() < 5 * 60 * 1000;
        return { username: f.username, profilePic: avatarOf(f.profilePic), online: Boolean(online), bbc: bbcMap.get(f.username) || null };
    });
    rows.sort((x, y) => (Number(y.online) - Number(x.online)) || x.username.localeCompare(y.username, 'id', { sensitivity: 'base' }));
    res.json(rows);
});

// ---------------- PERTEMANAN ----------------
// Alur: A menekan "Ikuti" -> B dapat notifikasi -> B menekan "Ikuti balik" -> keduanya berteman.
router.post('/users/add-friend', ...auth, async (req, res) => {
    const me = req.user.username;
    const friendUsername = req.body.friendUsername;
    if (typeof friendUsername !== 'string' || !friendUsername || friendUsername === me) {
        return res.status(400).json({ error: 'User tidak valid.' });
    }
    const friend = await User.findOne({ username: friendUsername }).select('username notifications friends').lean();
    if (!friend || await isBlockedBetween(me, friendUsername)) return res.status(404).json({ error: 'User tidak terdeteksi.' });
    if (isFriendOf(req.user, friendUsername)) return res.status(400).json({ error: 'Kalian sudah berteman!' });

    // Kalau dia sudah lebih dulu mengikuti aku, ini otomatis jadi "ikuti balik" -> langsung berteman
    const mine = await User.findOne({ username: me }).select('notifications').lean();
    const theyRequestedMe = (mine.notifications || []).some((n) => n.fromUser === friendUsername && n.type === 'FRIEND_REQUEST');
    if (theyRequestedMe) {
        await makeFriends(me, friendUsername);
        await notify(req.app.get('io'), { to: friendUsername, from: me, type: 'FRIEND_ACCEPT', message: 'mengikuti balik, kalian berteman sekarang!', icon: 'friend' });
        return res.json({ success: true, message: 'Kalian sekarang berteman!', relationship: 'friends' });
    }

    if ((friend.notifications || []).some((n) => n.fromUser === me && n.type === 'FRIEND_REQUEST')) {
        return res.status(400).json({ error: 'Request sudah terkirim!' });
    }
    await notify(req.app.get('io'), {
        to: friendUsername, from: me, type: 'FRIEND_REQUEST',
        message: 'mengirim permintaan pertemanan!', push: `@${me} mengirim permintaan pertemanan!`, icon: 'friend'
    });
    res.json({ success: true, message: 'Permintaan pertemanan terkirim!', relationship: 'requested' });
});

// Batalkan permintaan yang SUDAH kukirim (tombol MENUNGGU ditekan lagi)
router.post('/friend/cancel', ...auth, async (req, res) => {
    const me = req.user.username;
    const other = req.body.friendUsername;
    if (typeof other !== 'string' || !other || other === me) return res.status(400).json({ error: 'User tidak valid.' });
    const r = await User.updateOne({ username: other }, { $pull: { notifications: { fromUser: me, type: 'FRIEND_REQUEST' } } });
    const io = req.app.get('io');
    if (io && r.modifiedCount) io.to(other).emit('notif_changed', { reason: 'friend_request_cancelled', fromUser: me });
    res.json({ success: true, relationship: 'none' });
});

// Terima permintaan: hanya bisa kalau BENAR-BENAR ada request dari orang itu ke aku
router.post('/friend/accept', ...auth, async (req, res) => {
    const me = req.user.username;
    const friendUsername = req.body.friendUsername;
    if (typeof friendUsername !== 'string' || !friendUsername) return res.status(400).json({ error: 'User tidak valid.' });

    const hasRequest = await User.exists({
        username: me,
        notifications: { $elemMatch: { fromUser: friendUsername, type: 'FRIEND_REQUEST' } }
    });
    if (!hasRequest) return res.status(400).json({ error: 'Tidak ada permintaan dari user ini.' });
    if (await isBlockedBetween(me, friendUsername)) return res.status(404).json({ error: 'User tidak terdeteksi.' });

    await makeFriends(me, friendUsername);
    await notify(req.app.get('io'), { to: friendUsername, from: me, type: 'FRIEND_ACCEPT', message: 'menerima pertemananmu!', icon: 'friend' });
    res.json({ success: true, message: 'Pertemanan dikonfirmasi!' });
});

router.post('/friend/remove', ...auth, async (req, res) => {
    const me = req.user.username;
    const other = req.body.friendUsername;
    if (typeof other !== 'string' || !other) return res.status(400).json({ error: 'User tidak valid.' });
    await User.updateOne({ username: me }, { $pull: { friends: other } });
    await User.updateOne({ username: other }, { $pull: { friends: me } });
    await Relationship.deleteMany({ $or: [{ a: me, b: other }, { a: other, b: me }] });   // label hubungan ikut putus
    await syncFriendCounts(me, other);
    res.json({ success: true });
});

// ---------------- NOTIFIKASI ----------------
// ---- Notifikasi (versi kaya): foto pengirim, cuplikan post, status baca ----
const NOTIF_LIST_LIMIT = 100;
const isOid = (x) => typeof x === 'string' && /^[a-f\d]{24}$/i.test(x);

// Notifikasi reaksi lama menyimpan emoji biasa di dalam teks ("memberi reaksi 👍 pada ..."): ubah jadi nama reaksi
// supaya klien menampilkan emoji Medi (/assets/emojies/<nama>.png).
const OLD_REACTION_EMOJI = { '\u{1F44D}': 'like', '\u2764': 'love', '\u{1F602}': 'laugh', '\u{1F622}': 'sad', '\u{1F621}': 'angry', '\u{1F525}': 'fire', '\u{1F480}': 'skull' };
function normReaction(n) {
    let message = n.message || '';
    let reaction = n.reaction || '';
    if (n.type === 'REACTION') {
        message = message.replace(/\uFE0F/g, '');
        for (const [emo, name] of Object.entries(OLD_REACTION_EMOJI)) {
            if (message.includes(emo)) { if (!reaction) reaction = name; message = message.split(emo).join(''); }
        }
        message = message.replace(/^@\S+\s+/, '').replace(/\s{2,}/g, ' ').replace(/^memberi reaksi/, 'bereaksi').trim();
    }
    return { message, reaction };
}

router.get('/notifications', ...auth, async (req, res) => {
    const me = await User.findOne({ username: req.user.username }).select('notifications').lean();
    const all = (me && me.notifications) || [];
    const unread = all.filter((n) => n.isRead !== true).length;
    const list = all.slice(-NOTIF_LIST_LIMIT).reverse();
    const names = [...new Set(list.map((n) => n.fromUser).filter(Boolean))];
    const postIds = [...new Set(list.map((n) => n.postId).filter(isOid))];
    const [users, posts] = await Promise.all([
        names.length ? User.find({ username: { $in: names } }).select('username profilePic').lean() : [],
        postIds.length ? Post.find({ _id: { $in: postIds } }).select('content imageUrl images').lean() : []
    ]);
    const pic = new Map(users.map((u) => [u.username, avatarOf(u.profilePic)]));
    const postMap = new Map(posts.map((p) => [String(p._id), p]));
    res.json({
        unread,
        items: list.map((n) => {
            const p = n.postId ? postMap.get(n.postId) : null;
            return {
                id: String(n._id), type: n.type, fromUser: n.fromUser, profilePic: avatarOf(pic.get(n.fromUser)),
                ...normReaction(n), excerpt: n.excerpt || '',
                postId: n.postId || '', postGone: Boolean(n.postId) && !p,
                postText: p ? String(p.content || '').slice(0, 90) : '',
                postThumb: p ? ((p.images && p.images[0]) || p.imageUrl || '') : '',
                isRead: n.isRead === true, date: n.date
            };
        })
    });
});

router.get('/notifications/unread-count', ...auth, async (req, res) => {
    const me = await User.findOne({ username: req.user.username }).select('notifications.isRead').lean();
    res.json({ unread: ((me && me.notifications) || []).filter((n) => n.isRead !== true).length });
});

// body: { all: true } atau { ids: [...] }
router.post('/notifications/read', ...auth, async (req, res) => {
    const { all, ids } = req.body || {};
    if (all === true) {
        await User.updateOne({ username: req.user.username }, { $set: { 'notifications.$[].isRead': true } });
        return res.json({ success: true });
    }
    if (!Array.isArray(ids) || ids.length > 100 || !ids.every(isOid)) return res.status(400).json({ error: 'Data tidak valid.' });
    await User.updateOne({ username: req.user.username }, { $set: { 'notifications.$[n].isRead': true } }, { arrayFilters: [{ 'n._id': { $in: ids.map((i) => new mongoose.Types.ObjectId(i)) } }] });
    res.json({ success: true });
});

// hapus satu notifikasi (untuk FRIEND_REQUEST berarti menolak)
router.post('/notifications/delete', ...auth, async (req, res) => {
    const { id } = req.body || {};
    if (!isOid(id)) return res.status(400).json({ error: 'Data tidak valid.' });
    await User.updateOne({ username: req.user.username }, { $pull: { notifications: { _id: new mongoose.Types.ObjectId(id) } } });
    res.json({ success: true });
});

// bersihkan semua, kecuali permintaan pertemanan yang masih menunggu jawabanmu
router.post('/notifications/clear', ...auth, async (req, res) => {
    await User.updateOne({ username: req.user.username }, { $pull: { notifications: { type: { $ne: 'FRIEND_REQUEST' } } } });
    res.json({ success: true });
});

router.get('/notifications/:username', ...auth, async (req, res) => {
    if (req.params.username !== req.user.username) return res.status(403).json({ error: 'Bukan notifikasimu!' });
    const user = await User.findOne({ username: req.user.username }).select('notifications').lean();
    res.json((user && user.notifications ? user.notifications : []).slice().reverse());
});

router.post('/notifications/remove', ...auth, async (req, res) => {
    const { fromUser } = req.body;
    if (typeof fromUser !== 'string') return res.status(400).json({ error: 'Data tidak valid.' });
    await User.updateOne({ username: req.user.username }, { $pull: { notifications: { fromUser } } });
    res.json({ success: true });
});

// ---------------- MUTE ----------------
router.post('/users/mute', ...auth, async (req, res) => {
    const target = req.body.targetUsername;
    if (typeof target !== 'string' || !target || target === req.user.username) return res.status(400).json({ error: 'User tidak valid.' });
    await User.updateOne({ username: req.user.username }, { $addToSet: { muted: target } });
    res.json({ success: true });
});
router.post('/users/unmute', ...auth, async (req, res) => {
    const target = req.body.targetUsername;
    if (typeof target !== 'string') return res.status(400).json({ error: 'User tidak valid.' });
    await User.updateOne({ username: req.user.username }, { $pull: { muted: target } });
    res.json({ success: true });
});
router.get('/users/:username/muted', ...auth, async (req, res) => {
    if (req.params.username !== req.user.username) return res.status(403).json({ error: 'Bukan daftar mute-mu!' });
    res.json(req.user.muted || []);
});

// ---------------- BLOKIR ----------------
router.post('/users/block', ...auth, async (req, res) => {
    const me = req.user.username;
    const target = req.body.targetUsername;
    if (typeof target !== 'string' || !target || target === me) return res.status(400).json({ error: 'User tidak valid.' });
    if (!(await User.exists({ username: target }))) return res.status(404).json({ error: 'User tidak terdeteksi.' });

    await User.updateOne({ username: me }, {
        $addToSet: { blocked: target },
        $pull: { friends: target, notifications: { fromUser: target, type: 'FRIEND_REQUEST' } }
    });
    await User.updateOne({ username: target }, {
        $pull: { friends: me, notifications: { fromUser: me, type: 'FRIEND_REQUEST' } }
    });
    await Relationship.deleteMany({ $or: [{ a: me, b: target }, { a: target, b: me }] });
    await syncFriendCounts(me, target);
    res.json({ success: true });
});
router.post('/users/unblock', ...auth, async (req, res) => {
    const target = req.body.targetUsername;
    if (typeof target !== 'string') return res.status(400).json({ error: 'User tidak valid.' });
    await User.updateOne({ username: req.user.username }, { $pull: { blocked: target } });
    res.json({ success: true });
});
router.get('/blocked', ...auth, async (req, res) => {
    const users = await User.find({ username: { $in: req.user.blocked || [] } }).select('username profilePic').lean();
    res.json(users.map((u) => ({ username: u.username, profilePic: avatarOf(u.profilePic) })));
});

module.exports = router;
