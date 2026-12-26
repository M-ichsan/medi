'use strict';
// =================================================
// BORDER AVATAR
//   GET /api/frames/me          katalog + progres unlock milikmu + border yang sedang dipakai + foto profil
//   PUT /api/frames/me {frame}  pakai border (hanya yang sudah terbuka)
//   GET /api/frames/of?users=a,b,c   border yang dipakai orang lain (maks 60 username; hanya id, tanpa data lain)
// =================================================
const express = require('express');

const User = require('../User');
const Post = require('../Post');
const frames = require('../lib/frames');
const { isAdmin } = require('../lib/admin');
const { requireAuth } = require('../lib/auth');
const { limiters } = require('../lib/security');
const { USERNAME_RE } = require('../lib/validate');

const router = express.Router();
const DAY = 24 * 3600 * 1000;

async function statsFor(user) {
    const age = user._id && typeof user._id.getTimestamp === 'function' ? Math.floor((Date.now() - user._id.getTimestamp().getTime()) / DAY) : 0;
    const [posts, videos, likeAgg] = await Promise.all([
        Post.countDocuments({ username: user.username }),
        Post.countDocuments({ username: user.username, hasVideo: true }),
        Post.aggregate([{ $match: { username: user.username } }, { $group: { _id: null, n: { $sum: { $size: { $ifNull: ['$likes', []] } } } } }])
    ]);
    return {
        age,
        friends: Array.isArray(user.friends) ? user.friends.length : 0,
        posts, videos,
        likes: (likeAgg && likeAgg[0] && likeAgg[0].n) || 0,
        admin: isAdmin(user.username)
    };
}

router.get('/frames/me', requireAuth, async (req, res) => {
    try {
        const me = await User.findOne({ username: req.user.username }).select('username friends avatarFrame profilePic').lean();
        if (!me) return res.status(404).json({ error: 'Akun tidak ditemukan.' });
        const stats = await statsFor(me);
        res.set('Cache-Control', 'no-store');
        res.json({ username: me.username, profilePic: me.profilePic || '', current: frames.isFrameId(me.avatarFrame) ? me.avatarFrame : 'none', frames: frames.catalogFor(stats) });
    } catch (e) {
        console.error('[FRAMES] me:', e.message);
        res.status(500).json({ error: 'Gagal memuat border.' });
    }
});

router.put('/frames/me', requireAuth, limiters.write, async (req, res) => {
    try {
        const id = req.body && req.body.frame;
        if (!frames.isFrameId(id)) return res.status(400).json({ error: 'Border tidak dikenal.' });
        const me = await User.findOne({ username: req.user.username }).select('username friends').lean();
        if (!me) return res.status(404).json({ error: 'Akun tidak ditemukan.' });
        // 'none' selalu boleh; selain itu syarat harus terpenuhi (diperiksa ulang di server, bukan percaya client)
        if (id !== 'none' && !frames.isUnlocked(id, await statsFor(me))) return res.status(403).json({ error: 'Border ini belum terbuka.' });
        await User.updateOne({ username: me.username }, { $set: { avatarFrame: id } });
        res.json({ ok: true, current: id });
    } catch (e) {
        console.error('[FRAMES] set:', e.message);
        res.status(500).json({ error: 'Gagal menyimpan border.' });
    }
});

router.get('/frames/of', requireAuth, async (req, res) => {
    try {
        const raw = typeof req.query.users === 'string' ? req.query.users : '';
        const names = [...new Set(raw.split(',').map((s) => s.trim()).filter((s) => USERNAME_RE.test(s)))].slice(0, 60);
        if (!names.length) return res.json({});
        const rows = await User.find({ username: { $in: names } }).select('username avatarFrame').lean();
        const out = {};
        for (const r of rows) if (frames.isFrameId(r.avatarFrame) && r.avatarFrame !== 'none') out[r.username] = r.avatarFrame;
        res.set('Cache-Control', 'private, max-age=60');
        res.json(out);
    } catch (e) {
        console.error('[FRAMES] of:', e.message);
        res.status(500).json({ error: 'Gagal memuat border.' });
    }
});

module.exports = router;
