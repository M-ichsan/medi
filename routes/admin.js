'use strict';
// =================================================
// ADMIN — antrean laporan, moderasi akun, log keamanan.
// Semua route: wajib login DAN username ada di ADMIN_USERNAMES.
// =================================================
const express = require('express');

const User = require('../User');
const Post = require('../Post');
const Repost = require('../Repost');
const SecurityLog = require('../SecurityLog');
const GifLibrary = require('../GifLibrary');
const Message = require('../Message');
const UserReport = require('../UserReport');
const { postMediaUrls } = require('../lib/videos');
const Feedback = require('../Feedback');

const { avatarOf } = require('../lib/avatar');
const { requireAuth } = require('../lib/auth');
const { requireAdmin, isAdmin } = require('../lib/admin');
const { limiters } = require('../lib/security');
const { scheduleCleanup } = require('../lib/cleanup');
const { validateIdParams } = require('../lib/params');
const seclog = require('../lib/seclog');
const sessions = require('../lib/sessions');
const moderation = require('../lib/moderation');
const v = require('../lib/validate');

const router = express.Router();
const guard = [requireAuth, requireAdmin, limiters.write];
validateIdParams(router, ['postId', 'gifId', 'commentId', 'replyId', 'feedbackId']);

const clip = (s, n) => String(s || '').slice(0, n);

// ---------- ANTREAN LAPORAN ----------
router.get('/admin/reports', ...guard, async (req, res) => {
    const posts = await Post.find({ 'reports.0': { $exists: true } })
        .select('username content imageUrl images reports date')
        .lean();
    posts.sort((a, b) => b.reports.length - a.reports.length);
    res.json(posts.slice(0, 100).map((p) => ({
        id: String(p._id),
        username: p.username,
        content: clip(p.content, 400),
        images: [p.imageUrl, ...(p.images || [])].filter(Boolean).slice(0, 4),
        date: p.date,
        reportCount: p.reports.length,
        reports: p.reports.slice(0, 20).map((r) => ({ by: r.username, reason: clip(r.reason, 100), date: r.date }))
    })));
});

// laporan dianggap tidak bermasalah -> kosongkan laporannya
router.post('/admin/reports/:postId/dismiss', ...guard, async (req, res) => {
    const r = await Post.updateOne({ _id: req.params.postId }, { $set: { reports: [] } });
    if (!r.matchedCount && !r.n) return res.status(404).json({ error: 'Post tidak ditemukan.' });
    seclog.record(seclog.TYPES.ADMIN_ACTION, { username: req.user.username, req, detail: `dismiss laporan post ${req.params.postId}` });
    res.json({ success: true });
});

// hapus post yang dilaporkan (sama seperti hapus biasa, termasuk repost & file gambar)
router.delete('/admin/posts/:postId', ...guard, async (req, res) => {
    const post = await Post.findById(req.params.postId).select('username imageUrl images video').lean();
    if (!post) return res.status(404).json({ error: 'Post tidak ditemukan.' });
    await Post.deleteOne({ _id: post._id });
    await Repost.deleteMany({ postId: String(post._id) });
    await User.updateOne({ username: post.username }, { $inc: { postsCount: -1 } });
    scheduleCleanup(postMediaUrls(post));
    seclog.record(seclog.TYPES.ADMIN_ACTION, { username: req.user.username, req, detail: `hapus post ${post._id} milik ${post.username}` });
    res.json({ success: true });
});

// ---------- KOMENTAR DILAPORKAN ----------
//   GET    /admin/comment-reports                              antrean (yang disamarkan otomatis di atas)
//   POST   /admin/comment-reports/:postId/:commentId[/:replyId]/restore   laporan dikosongkan, tampil lagi
//   DELETE /admin/comment-reports/:postId/:commentId[/:replyId]           hapus komentar/balasan
router.get('/admin/comment-reports', ...guard, async (req, res) => {
    const posts = await Post.find({ $or: [{ 'comments.reports.0': { $exists: true } }, { 'comments.replies.reports.0': { $exists: true } }] })
        .select('username comments').limit(100).lean();
    const out = [];
    for (const p of posts) {
        for (const c of p.comments || []) {
            const push = (n, replyId) => {
                if (!(n.reports || []).length) return;
                out.push({ postId: String(p._id), commentId: String(c._id), replyId: replyId ? String(replyId) : '', postOwner: p.username, author: n.username,
                    text: clip(n.text, 300), media: /^https:\/\//.test(n.media || '') ? n.media : '', reports: n.reports.length, hidden: !!n.hidden, date: n.date,
                    reporters: n.reports.slice(0, 10) });
            };
            push(c, null);
            for (const r of c.replies || []) push(r, r._id);
        }
    }
    out.sort((a, b) => (b.hidden - a.hidden) || (b.reports - a.reports));
    res.json(out.slice(0, 100));
});

function commentTarget(req) {
    const { postId, commentId, replyId } = req.params;
    const filter = { _id: postId, 'comments._id': commentId };
    return { filter, commentId, replyId };
}
async function restoreComment(req, res) {
    const { filter, commentId, replyId } = commentTarget(req);
    const r = replyId
        ? await Post.updateOne(filter, { $set: { 'comments.$[c].replies.$[r].reports': [], 'comments.$[c].replies.$[r].hidden': false } }, { arrayFilters: [{ 'c._id': commentId }, { 'r._id': replyId }] })
        : await Post.updateOne(filter, { $set: { 'comments.$.reports': [], 'comments.$.hidden': false } });
    if (!r.matchedCount && !r.n) return res.status(404).json({ error: 'Komentar tidak ditemukan.' });
    seclog.record(seclog.TYPES.ADMIN_ACTION, { username: req.user.username, req, detail: `pulihkan komentar ${req.params.postId}/${commentId}${replyId ? '/' + replyId : ''}` });
    res.json({ success: true });
}
async function deleteComment(req, res) {
    const { filter, commentId, replyId } = commentTarget(req);
    const r = replyId
        ? await Post.updateOne(filter, { $pull: { 'comments.$[c].replies': { _id: replyId } } }, { arrayFilters: [{ 'c._id': commentId }] })
        : await Post.updateOne(filter, { $pull: { comments: { _id: commentId } } });
    if (!r.matchedCount && !r.n) return res.status(404).json({ error: 'Komentar tidak ditemukan.' });
    seclog.record(seclog.TYPES.ADMIN_ACTION, { username: req.user.username, req, detail: `hapus komentar ${req.params.postId}/${commentId}${replyId ? '/' + replyId : ''}` });
    res.json({ success: true });
}
router.post('/admin/comment-reports/:postId/:commentId/restore', ...guard, restoreComment);
router.post('/admin/comment-reports/:postId/:commentId/:replyId/restore', ...guard, restoreComment);
router.delete('/admin/comment-reports/:postId/:commentId', ...guard, deleteComment);
router.delete('/admin/comment-reports/:postId/:commentId/:replyId', ...guard, deleteComment);

// ---------- MEDI GIFS: lihat, antrean laporan, pulihkan & blokir ----------
//   GET /admin/gifs                 GIF terbaru
//   GET /admin/gifs?view=reported   antrean laporan (yang disembunyikan otomatis di urutan atas)
router.get('/admin/gifs', ...guard, async (req, res) => {
    const reported = req.query.view === 'reported';
    const filter = reported ? { blocked: { $ne: true }, 'reports.0': { $exists: true } } : { blocked: { $ne: true }, kind: { $ne: 'image' } };
    const rows = await GifLibrary.find(filter).sort({ createdAt: -1 }).limit(120).select('url kind addedBy uses createdAt reports hidden').lean();
    let out = rows.map((g) => ({ id: String(g._id), url: g.url, kind: g.kind || 'gif', addedBy: g.addedBy, uses: g.uses, createdAt: g.createdAt, reports: (g.reports || []).length, hidden: !!g.hidden }));
    if (reported) out = out.sort((a, b) => (b.hidden - a.hidden) || (b.reports - a.reports));
    res.json(out);
});

// pulihkan: laporan dianggap tidak beralasan -> tampil lagi di perpustakaan, hitungan laporan dikosongkan
router.post('/admin/gifs/:gifId/restore', ...guard, async (req, res) => {
    const gif = await GifLibrary.findById(req.params.gifId).select('url').lean();
    if (!gif) return res.status(404).json({ error: 'GIF tidak ditemukan.' });
    await GifLibrary.updateOne({ _id: gif._id }, { $set: { hidden: false, reports: [] } });
    seclog.record(seclog.TYPES.ADMIN_ACTION, { username: req.user.username, req, detail: `pulihkan GIF ${gif.url}` });
    res.json({ success: true });
});

// blokir GIF: hilang dari perpustakaan, tidak bisa ditambahkan lagi, dan dicabut dari komentar/balasan yang sudah memakainya
router.delete('/admin/gifs/:gifId', ...guard, async (req, res) => {
    const gif = await GifLibrary.findById(req.params.gifId).select('url').lean();
    if (!gif) return res.status(404).json({ error: 'GIF tidak ditemukan.' });
    await GifLibrary.updateOne({ _id: gif._id }, { $set: { blocked: true } });
    await Post.updateMany({ 'comments.media': gif.url }, { $set: { 'comments.$[c].media': '' } }, { arrayFilters: [{ 'c.media': gif.url }] });
    await Post.updateMany({ 'comments.replies.media': gif.url }, { $set: { 'comments.$[].replies.$[r].media': '' } }, { arrayFilters: [{ 'r.media': gif.url }] });
    await Message.updateMany({ media: gif.url }, { $set: { media: '' } });   // chat juga
    seclog.record(seclog.TYPES.ADMIN_ACTION, { username: req.user.username, req, detail: `blokir GIF ${gif.url}` });
    res.json({ success: true });
});

// ---------- MODERASI AKUN ----------
//   GET  /admin/users?q=nama              cari akun (q kosong = akun yang sedang dibatasi + paling banyak dilaporkan)
//   GET  /admin/user-reports              antrean akun yang dilaporkan (laporan akun & pesan chat)
//   POST /admin/users/:username/suspend   { days: 1-365, reason }
//   POST /admin/users/:username/ban       { reason }
//   POST /admin/users/:username/restore
//   POST /admin/user-reports/:username/dismiss   tandai semua laporan akun itu selesai tanpa sanksi
const SORT_TARGET = (name) => (typeof name === 'string' && /^[A-Za-z0-9._]{1,20}$/.test(name)) ? name : null;

async function openReportCounts(names) {
    if (!names.length) return new Map();
    const rows = await UserReport.aggregate([
        { $match: { target: { $in: names }, status: 'open' } },
        { $group: { _id: '$target', n: { $sum: 1 } } }
    ]);
    return new Map(rows.map((r) => [r._id, r.n]));
}
const userRow = (u, counts) => {
    const m = u.moderation || {};
    return {
        username: u.username, profilePic: avatarOf(u.profilePic), bio: clip(u.bio, 80),
        status: moderation.effectiveStatus(u), until: m.until || null, reason: m.reason || '', by: m.by || '',
        at: m.at || null, openReports: counts.get(u.username) || 0, isAdmin: isAdmin(u.username)
    };
};

router.get('/admin/users', ...guard, async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 30) : '';
    let users;
    if (q) {
        users = await User.find({ username: { $regex: v.escapeRegex(q), $options: 'i' } })
            .select('username profilePic bio moderation').limit(20).lean();
    } else {
        const reported = (await UserReport.aggregate([{ $match: { status: 'open' } }, { $group: { _id: '$target' } }, { $limit: 30 }])).map((r) => r._id);
        users = await User.find({ $or: [moderation.restrictedFilter(), { username: { $in: reported } }] })
            .select('username profilePic bio moderation').limit(40).lean();
    }
    const counts = await openReportCounts(users.map((u) => u.username));
    res.json(users.map((u) => userRow(u, counts)));
});

router.get('/admin/user-reports', ...guard, async (req, res) => {
    const rows = await UserReport.find({ status: 'open' }).sort({ createdAt: -1 }).limit(400).lean();
    const byTarget = new Map();
    for (const r of rows) {
        if (!byTarget.has(r.target)) byTarget.set(r.target, []);
        byTarget.get(r.target).push(r);
    }
    const names = [...byTarget.keys()];
    const users = await User.find({ username: { $in: names } }).select('username profilePic bio moderation').lean();
    const uMap = new Map(users.map((u) => [u.username, u]));
    const out = names.map((name) => {
        const list = byTarget.get(name);
        const u = uMap.get(name);
        const reasons = {};
        list.forEach((r) => { reasons[r.reason] = (reasons[r.reason] || 0) + 1; });
        return {
            username: name, exists: Boolean(u), profilePic: avatarOf(u && u.profilePic), bio: clip(u && u.bio, 80),
            status: u ? moderation.effectiveStatus(u) : 'gone', count: list.length, reasons,
            items: list.slice(0, 8).map((r) => ({ kind: r.kind, reason: r.reason, note: r.note, snapshot: r.snapshot, reporter: r.reporter, at: r.createdAt }))
        };
    });
    out.sort((a, b) => b.count - a.count);
    res.json(out.slice(0, 60));
});

async function loadModTarget(req, res) {
    const name = SORT_TARGET(req.params.username);
    if (!name) { res.status(400).json({ error: 'Username tidak valid.' }); return null; }
    if (name === req.user.username) { res.status(400).json({ error: 'Tidak bisa memberi sanksi ke akunmu sendiri.' }); return null; }
    if (isAdmin(name)) { res.status(403).json({ error: 'Akun admin tidak bisa diberi sanksi dari sini.' }); return null; }
    const target = await User.findOne({ username: name }).select('username').lean();
    if (!target) { res.status(404).json({ error: 'Akun tidak ditemukan.' }); return null; }
    return target;
}

async function applyDecision(req, res, status) {
    const target = await loadModTarget(req, res);
    if (!target) return;
    const decision = moderation.buildDecision(status, { by: req.user.username, reason: req.body && req.body.reason, days: req.body && req.body.days });
    if (decision.error) return res.status(400).json({ error: decision.error });
    await User.updateOne({ _id: target._id }, { $set: { moderation: decision.value } });
    moderation.invalidate();
    if (status !== moderation.STATUS.ACTIVE) {
        await sessions.destroyAllForUser(target.username);                       // semua perangkat langsung keluar
        const io = req.app.get('io');
        if (io && io.in) { try { io.in(target.username).disconnectSockets(true); } catch (_) { /* socket bukan hal kritis */ } }
        await UserReport.updateMany({ target: target.username, status: 'open' }, { $set: { status: 'done' } });
    }
    const detail = status === moderation.STATUS.SUSPENDED ? `tangguhkan ${target.username} s/d ${decision.value.until.toISOString()} (${decision.value.reason})`
        : status === moderation.STATUS.BANNED ? `blokir permanen ${target.username} (${decision.value.reason})`
        : `pulihkan akun ${target.username}`;
    seclog.record(seclog.TYPES.ADMIN_ACTION, { username: req.user.username, req, detail });
    res.json({ success: true, status, until: decision.value.until });
}
router.post('/admin/users/:username/suspend', ...guard, (req, res) => applyDecision(req, res, moderation.STATUS.SUSPENDED));
router.post('/admin/users/:username/ban', ...guard, (req, res) => applyDecision(req, res, moderation.STATUS.BANNED));
router.post('/admin/users/:username/restore', ...guard, (req, res) => applyDecision(req, res, moderation.STATUS.ACTIVE));

router.post('/admin/user-reports/:username/dismiss', ...guard, async (req, res) => {
    const name = SORT_TARGET(req.params.username);
    if (!name) return res.status(400).json({ error: 'Username tidak valid.' });
    const r = await UserReport.updateMany({ target: name, status: 'open' }, { $set: { status: 'done' } });
    seclog.record(seclog.TYPES.ADMIN_ACTION, { username: req.user.username, req, detail: `abaikan laporan akun ${name}` });
    res.json({ success: true, closed: r.modifiedCount || r.nModified || 0 });
});

// ---------- MASUKAN PENGGUNA ----------
//   GET  /admin/feedback?status=open|done      terbaru dulu, maksimal 100
//   POST /admin/feedback/:feedbackId/done      tandai sudah dibaca / ditangani
router.get('/admin/feedback', ...guard, async (req, res) => {
    const status = req.query.status === 'done' ? 'done' : 'open';
    const rows = await Feedback.find({ status }).sort({ createdAt: -1 }).limit(100).lean();
    res.json(rows.map((f) => ({ id: String(f._id), username: f.username, kind: f.kind, text: f.text, page: f.page, status: f.status, at: f.createdAt })));
});
router.post('/admin/feedback/:feedbackId/done', ...guard, async (req, res) => {
    const r = await Feedback.updateOne({ _id: req.params.feedbackId }, { $set: { status: 'done' } });
    if (!r.matchedCount && !r.n) return res.status(404).json({ error: 'Masukan tidak ditemukan.' });
    res.json({ success: true });
});

// ---------- LOG KEAMANAN ----------
router.get('/admin/security-log', ...guard, async (req, res) => {
    const filter = {};
    if (typeof req.query.type === 'string' && /^[a-z_]{1,40}$/.test(req.query.type)) filter.type = req.query.type;
    if (typeof req.query.username === 'string' && /^[A-Za-z0-9._]{1,20}$/.test(req.query.username)) filter.username = req.query.username;
    const rows = await SecurityLog.find(filter).sort({ at: -1 }).limit(150).lean();
    res.json(rows.map((r) => ({ type: r.type, username: r.username, ip: r.ip, userAgent: clip(r.userAgent, 120), detail: r.detail, at: r.at })));
});

module.exports = router;
