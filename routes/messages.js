'use strict';
const express = require('express');
const { avatarOf } = require('../lib/avatar');

const User = require('../User');
const Message = require('../Message');
const Group = require('../Group');

const v = require('../lib/validate');
const { requireAuth } = require('../lib/auth');
const { limiters } = require('../lib/security');
const { upload } = require('../lib/upload');
const { sendMessage } = require('../lib/messaging');
const { decryptMessage } = require('../lib/dmcrypt');
const { validateIdParams } = require('../lib/params');
const { roomOf } = require('../lib/groups');
const { resolveSettings } = require('../lib/settings');
const UserReport = require('../UserReport');
const userReports = require('../lib/user-reports');

const { scheduleCleanup } = require('../lib/cleanup');
const router = express.Router();
const auth = [requireAuth, limiters.write]; // dipasang di SETIAP route (wajib login)
validateIdParams(router, ['msgId']);

// Hanya peserta percakapan yang boleh membukanya: salah satu dari userA/userB HARUS akun yang sedang login.
// Mengembalikan username lawan bicara, atau null (dan sudah membalas error).
function otherParty(req, res) {
    const me = req.user.username;
    const { userA, userB } = req.params;
    if (typeof userA !== 'string' || typeof userB !== 'string') { res.status(400).json({ error: 'Data tidak valid.' }); return null; }
    if (userA !== me && userB !== me) { res.status(403).json({ error: 'Bukan percakapanmu!' }); return null; }
    const other = userA === me ? userB : userA;
    if (other === me) { res.status(400).json({ error: 'Data tidak valid.' }); return null; }
    return other;
}

const pairFilter = (me, other) => ({
    $or: [{ from: me, to: other }, { from: other, to: me }],
    deletedFor: { $ne: me }
});

router.post('/messages/mark-read', ...auth, async (req, res) => {
    const me = req.user.username;
    const other = req.body.from; // pengirim pesan yang baru saja kubaca
    if (typeof other !== 'string' || !other) return res.status(400).json({ error: 'Data tidak valid.' });
    await Message.updateMany({ from: other, to: me, read: false }, { $set: { read: true, delivered: true } });
    req.app.get('io').to(other).emit('messages_read_by', { by: me });
    res.json({ success: true });
});

// Laporkan pesan orang lain (DM yang ditujukan kepadamu, atau pesan di grup yang kamu ikuti). Isi pesan disalin sebagai bukti.
router.post('/messages/:msgId/report', ...auth, async (req, res) => {
    const me = req.user.username;
    const msg = await Message.findById(req.params.msgId).lean();
    if (!msg || msg.system || msg.from === me) return res.status(404).json({ error: 'Pesan tidak ditemukan' });
    const canSee = msg.group
        ? Boolean(await Group.exists({ _id: msg.group, 'members.username': me }))
        : msg.to === me;
    if (!canSee) return res.status(404).json({ error: 'Pesan tidak ditemukan' });
    const parsed = userReports.parseReport(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const snapshot = decryptMessage(msg).text || (msg.sticker ? '[stiker]' : (msg.media || msg.imageUrl) ? '[gambar/GIF]' : '');
    const r = await userReports.fileReport(UserReport, { target: msg.from, reporter: me, kind: 'message', ref: String(msg._id), snapshot, ...parsed.value });
    if (!r.ok) return res.status(r.reason === 'limit' ? 429 : 500).json({ error: r.reason === 'limit' ? 'Terlalu banyak laporan hari ini. Coba lagi besok.' : 'Gagal mengirim laporan.' });
    res.json({ success: true });
});

// Tarik pesan (unsend) — hanya pengirim
router.delete('/messages/:msgId', ...auth, async (req, res) => {
    const msg = await Message.findById(req.params.msgId);
    if (!msg) return res.status(404).json({ error: 'Pesan tidak ditemukan' });
    if (msg.from !== req.user.username) return res.status(403).json({ error: 'Bukan pesan kamu!' });
    if (msg.system) return res.status(400).json({ error: 'Pesan sistem tidak bisa ditarik.' });
    await Message.deleteOne({ _id: msg._id });
    scheduleCleanup([msg.imageUrl]);
    const io = req.app.get('io');
    if (msg.group) { io.to(roomOf(msg.group)).emit('message_deleted', { msgId: req.params.msgId, group: msg.group }); return res.json({ success: true }); }
    io.to(msg.to).emit('message_deleted', { msgId: req.params.msgId });
    io.to(msg.from).emit('message_deleted', { msgId: req.params.msgId });
    res.json({ success: true });
});

const SEARCH_SCAN = 1500;      // jumlah pesan terbaru yang dipindai per pencarian
function matchMessages(rows, q, limit = 30) {
    const needle = q.trim().toLowerCase();
    const out = [];
    for (const r of rows) {
        decryptMessage(r);
        if (r.system || typeof r.text !== 'string' || !r.text.toLowerCase().includes(needle)) continue;
        out.push(r);
        if (out.length >= limit) break;
    }
    return out;
}

router.get('/messages/search/:userA/:userB', ...auth, async (req, res) => {
    const other = otherParty(req, res);
    if (!other) return;
    const q = req.query.q;
    if (typeof q !== 'string' || !q.trim() || q.length > 50) return res.json([]);
    // Teks tersimpan terenkripsi, jadi tidak bisa dicari lewat regex di database: ambil riwayat terbaru lalu cocokkan di server.
    const rows = await Message.find(pairFilter(req.user.username, other)).sort({ timestamp: -1 }).limit(SEARCH_SCAN).lean();
    res.json(matchMessages(rows, q));
});

// Kirim gambar di DM
router.post('/messages/image', requireAuth, limiters.upload, upload.single('image'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Tidak ada gambar!' });
    let replyTo = null;
    if (req.body.replyTo) { try { replyTo = JSON.parse(req.body.replyTo); } catch (_) { replyTo = null; } }
    const msg = await sendMessage(req.app.get('io'), req.user.username, {
        to: req.body.to, text: req.body.text, imageUrl: req.file.path, replyTo,
        notifText: `@${req.user.username} mengirim gambar!`
    });
    res.json({ success: true, msg });
});

router.get('/messages/:userA/:userB', ...auth, async (req, res) => {
    const other = otherParty(req, res);
    if (!other) return;
    const messages = await Message.find(pairFilter(req.user.username, other)).sort({ timestamp: 1 }).limit(1000);
    res.json(messages);
});

router.get('/conversations/:username', ...auth, async (req, res) => {
    const me = req.user.username;
    if (req.params.username !== me) return res.status(403).json({ error: 'Bukan percakapanmu!' });
    const match = { $match: { $or: [{ from: me }, { to: me }], deletedFor: { $ne: me }, group: null } };
    const partner = { $cond: [{ $eq: ['$from', me] }, '$to', '$from'] };
    let rows;
    try {
        // $top: pesan terakhir per lawan bicara tanpa mengurutkan SELURUH riwayat (aman untuk akun yang DM-nya ribuan)
        rows = await Message.aggregate([
            match,
            { $group: { _id: partner, lastMessage: { $top: { sortBy: { timestamp: -1 }, output: '$$ROOT' } } } },
            { $sort: { 'lastMessage.timestamp': -1 } },
            { $limit: 200 }
        ]);
    } catch (_) { // MongoDB lama tanpa $top
        rows = await Message.aggregate([
            match,
            { $sort: { timestamp: -1 } },
            { $group: { _id: partner, lastMessage: { $first: '$$ROOT' } } },
            { $sort: { 'lastMessage.timestamp': -1 } },
            { $limit: 200 }
        ]).allowDiskUse(true);
    }
    // foto profil & status online ikut dikirim, supaya klien tidak perlu memanggil /api/profile/<nama> untuk tiap percakapan
    const people = await User.find({ username: { $in: rows.map((r) => r._id) } }).select('username profilePic lastOnline settings').lean();
    const info = new Map(people.map((u) => [u.username, u]));
    const dms = rows.map((r) => {
        const u = info.get(r._id);
        const hideOnline = u && resolveSettings(u.settings).showOnline === false;
        return { with: r._id, lastMessage: decryptMessage(r.lastMessage), profilePic: avatarOf(u && u.profilePic), lastOnline: hideOnline ? null : ((u && u.lastOnline) || null) };
    });

    // grup yang kuikuti: pesan terakhir (sejak aku bergabung) + jumlah belum dibaca
    const groups = await Group.find({ 'members.username': me }).lean();
    const grpRows = await Promise.all(groups.map(async (g) => {
        const since = g.members.find((m) => m.username === me).joinedAt;
        const base = { group: String(g._id), timestamp: { $gte: since }, deletedFor: { $ne: me } };
        const [last, unread] = await Promise.all([
            Message.findOne(base).sort({ timestamp: -1 }),
            Message.countDocuments({ ...base, from: { $ne: me }, readBy: { $ne: me }, system: { $ne: true } })
        ]);
        return {
            with: 'g:' + g._id, isGroup: true, lastMessage: last || null, unread,
            group: { id: String(g._id), name: g.name, avatar: g.avatar || '', owner: g.owner, mods: g.mods || [], members: g.members.map((m) => m.username) }
        };
    }));
    const all = [...dms, ...grpRows].sort((a, b) => {
        const ta = a.lastMessage ? new Date(a.lastMessage.timestamp) : new Date(0);
        const tb = b.lastMessage ? new Date(b.lastMessage.timestamp) : new Date(0);
        return tb - ta;
    });
    res.json(all);
});

// "Hapus chat" hanya menyembunyikan percakapan untuk akunmu — riwayat lawan bicara tidak ikut terhapus
router.delete('/conversations/:userA/:userB', ...auth, async (req, res) => {
    const other = otherParty(req, res);
    if (!other) return;
    const me = req.user.username;
    await Message.updateMany(
        { $or: [{ from: me, to: other }, { from: other, to: me }] },
        { $addToSet: { deletedFor: me } }
    );
    res.json({ success: true, message: 'Chat dihapus!' });
});

module.exports = router;
module.exports.matchMessages = matchMessages;
