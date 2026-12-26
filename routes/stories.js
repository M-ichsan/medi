'use strict';
const express = require('express');
const { avatarOf } = require('../lib/avatar');

const User = require('../User');
const Story = require('../Story');

const v = require('../lib/validate');
const { requireAuth } = require('../lib/auth');
const { limiters } = require('../lib/security');
const { upload } = require('../lib/upload');
const { checkAccess, getHiddenAuthors, isFriendOf } = require('../lib/privacy');
const { publicStory } = require('../lib/serialize');
const { resolveSettings } = require('../lib/settings');
const { groupTray } = require('../lib/stories');
const { sendMessage, MessageError } = require('../lib/messaging');
const { sanitizeSticker } = require('../lib/refs');
const { notify } = require('../lib/notify');
const { claim } = require('../lib/dedupe');
const { validateIdParams } = require('../lib/params');

const { scheduleCleanup } = require('../lib/cleanup');
const { storyCutoff } = require('../lib/story-sweeper');
const router = express.Router();
const auth = [requireAuth, limiters.write]; // dipasang di SETIAP route (wajib login)
validateIdParams(router, ['id']);

const MAX_STORIES_PER_DAY = 30;
const PRIVACY = ['public', 'friends', 'only_me'];
const DAY_MS = 24 * 60 * 60 * 1000;

// Boleh lihat story ini? (akun private/blokir lewat checkAccess, story "friends" hanya untuk teman)
async function canSeeStory(req, story) {
    const me = req.user.username;
    if (story.username === me) return true;
    if (story.privacy === 'only_me') return false;
    const access = await checkAccess(req.user, story.username);
    if (!access.ok) return false;
    if (story.privacy === 'friends') return isFriendOf(req.user, story.username);
    return true;
}

async function loadVisibleStory(req, res) {
    const story = await Story.findById(req.params.id);
    // story lewat 24 jam dianggap sudah hilang walau sapuan berkala belum menghapusnya
    if (!story || story.createdAt < storyCutoff() || !(await canSeeStory(req, story))) {
        res.status(404).json({ error: 'Story tidak ditemukan!' });
        return null;
    }
    return story;
}

// ---------- BUAT STORY ----------
// Klien mengirim SATU gambar 9:16 (1080x1920) yang sudah "dipanggang" (foto + teks + filter),
// jadi tampilan di semua perangkat sama persis dengan yang dilihat pembuatnya di editor.
router.post('/stories', requireAuth, limiters.upload, upload.single('image'), async (req, res) => {
    const me = req.user.username;
    const b = req.body;
    if (!req.file) return res.status(400).json({ error: 'Gambar wajib ada!' });

    if (b.privacy !== undefined && !PRIVACY.includes(b.privacy)) {
        return res.status(400).json({ error: 'Privasi story tidak valid!' });
    }
    const caption = v.cleanText(b.caption === undefined ? '' : b.caption, { max: 300 });
    if (caption === null) return res.status(400).json({ error: 'Teks story maksimal 300 karakter!' });

    if (!claim(['story', me, caption, req.file.size || 0, b.privacy || ''], 12000)) {
        scheduleCleanup([req.file.path]);
        return res.json({ message: 'Story berhasil diposting!', duplicate: true });
    }
    const recent = await Story.countDocuments({ username: me, createdAt: { $gt: new Date(Date.now() - DAY_MS) } });
    if (recent >= MAX_STORIES_PER_DAY) return res.status(429).json({ error: `Maksimal ${MAX_STORIES_PER_DAY} story per hari.` });

    const story = await new Story({
        username: me,
        imageUrl: req.file.path,
        storyType: b.storyType === 'text' ? 'text' : 'photo',
        caption,
        privacy: b.privacy !== undefined ? b.privacy : resolveSettings(req.user.settings).defaultStoryPrivacy
    }).save();
    res.json({ message: 'Story berhasil dipost!', story: publicStory(story, me) });
});

// ---------- DAFTAR STORY (tray) ----------
router.get('/stories', ...auth, async (req, res) => {
    const me = req.user.username;
    const hidden = await getHiddenAuthors(req.user);
    const stories = await Story.find({
        username: { $nin: hidden },
        createdAt: { $gt: storyCutoff() },
        $or: [
            { privacy: 'public' },
            { privacy: 'friends', username: { $in: [...(req.user.friends || []), me] } },
            { username: me } // story milikku sendiri (termasuk "only_me")
        ]
    }).sort({ createdAt: -1 }).limit(500);

    const usernames = [...new Set(stories.map((x) => x.username))];
    const users = await User.find({ username: { $in: usernames } }).select('username profilePic').lean();
    const picMap = {};
    users.forEach((u) => { picMap[u.username] = avatarOf(u.profilePic); });

    res.json(groupTray(stories.map((x) => publicStory(x, me)), me, picMap));
});

// Statistik lengkap (penonton, like, balasan) hanya untuk pemilik story
router.get('/stories/:id/stats', ...auth, async (req, res) => {
    const story = await Story.findById(req.params.id);
    if (!story) return res.status(404).json({ error: 'Story tidak ditemukan!' });
    if (story.username !== req.user.username) return res.status(403).json({ error: 'Bukan story kamu!' });
    res.json({ views: story.views || [], likes: story.likes || [], replies: story.replies || [] });
});

router.get('/stories/:username', ...auth, async (req, res) => {
    const me = req.user.username;
    const name = req.params.username;
    if (typeof name !== 'string' || !name || name.length > 64) return res.json([]);
    const access = await checkAccess(req.user, name);
    if (!access.ok) return res.json([]);
    const filter = { username: name, createdAt: { $gt: storyCutoff() } };
    if (name !== me) filter.privacy = isFriendOf(req.user, name) ? { $in: ['public', 'friends'] } : 'public';
    const stories = await Story.find(filter).sort({ createdAt: 1 });
    res.json(stories.map((s) => publicStory(s, me)));
});

// Satu story (dipakai kartu di chat untuk membuka story). Aturan akses sama dengan melihat story biasa.
router.get('/story/:id', ...auth, async (req, res) => {
    const story = await loadVisibleStory(req, res);
    if (!story) return;
    res.json(publicStory(story, req.user.username));
});

// ---------- INTERAKSI ----------
router.post('/stories/:id/view', ...auth, async (req, res) => {
    const me = req.user.username;
    const story = await loadVisibleStory(req, res);
    if (!story) return;
    if (story.username !== me) {
        // atomik: dua tab/dua tap cepat tidak membuat penonton ganda
        await Story.updateOne(
            { _id: story._id, 'views.username': { $ne: me } },
            { $push: { views: { username: me, viewedAt: new Date() } } }
        );
    }
    res.json({ ok: true });
});

router.post('/stories/:id/like', ...auth, async (req, res) => {
    const me = req.user.username;
    const story = await loadVisibleStory(req, res);
    if (!story) return;
    const pulled = await Story.updateOne({ _id: story._id, 'likes.username': me }, { $pull: { likes: { username: me } } });
    let liked = false;
    if (!pulled.modifiedCount) {
        const pushed = await Story.updateOne(
            { _id: story._id, 'likes.username': { $ne: me } },
            { $push: { likes: { username: me, likedAt: new Date() } } }
        );
        liked = pushed.modifiedCount > 0;
        if (liked && story.username !== me) {
            await notify(req.app.get('io'), { to: story.username, from: me, type: 'LIKE', message: 'menyukai story-mu', icon: 'story' });
        }
    }
    const fresh = await Story.findById(story._id).select('likes').lean();
    res.json({ liked, likeCount: fresh ? (fresh.likes || []).length : 0 });
});

// Balasan story = DM ke pemilik story (seperti Instagram). Ikut aturan blokir & "siapa bisa DM".
router.post('/stories/:id/reply', ...auth, async (req, res) => {
    const me = req.user.username;
    // balasan = teks, ATAU stiker reaksi (gambar react bawaan Medi)
    const sticker = sanitizeSticker(req.body.sticker);
    if (req.body.sticker !== undefined && !sticker) return res.status(400).json({ error: 'Stiker tidak valid!' });
    const text = sticker ? '' : v.cleanText(req.body.text, { min: 1, max: 300 });
    if (text === null) return res.status(400).json({ error: 'Balasan 1-300 karakter!' });
    const story = await loadVisibleStory(req, res);
    if (!story) return;
    if (story.username === me) return res.status(400).json({ error: 'Tidak bisa membalas story sendiri.' });

    try {
        await sendMessage(req.app.get('io'), me, {
            to: story.username,
            text,
            sticker,
            // kartu story diisi SERVER dari data asli (bukan dari client): thumbnail + tautan ke story
            ref: { kind: 'story', id: String(story._id), owner: story.username, imageUrl: story.imageUrl || '', text: (story.caption || '').slice(0, 160) },
            notifText: sticker ? `@${me} bereaksi di story-mu` : `@${me} membalas story-mu`
        });
    } catch (err) {
        if (err instanceof MessageError) return res.status(err.status).json({ error: err.message });
        throw err;
    }
    await Story.updateOne({ _id: story._id }, { $push: { replies: { username: me, text: sticker ? ':' + sticker + ':' : text, isPrivate: true } } });
    res.json({ success: true });
});

router.delete('/stories/:id', ...auth, async (req, res) => {
    const story = await Story.findById(req.params.id);
    if (!story) return res.status(404).json({ error: 'Story tidak ditemukan!' });
    if (story.username !== req.user.username) return res.status(403).json({ error: 'Bukan story kamu!' });
    await Story.deleteOne({ _id: story._id });
    scheduleCleanup([story.imageUrl]);
    res.json({ message: 'Story dihapus!' });
});

module.exports = router;
