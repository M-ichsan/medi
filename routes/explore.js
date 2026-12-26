'use strict';
// =================================================
// EXPLORE — trending hashtag, feed per hashtag, cari post, follow hashtag, post populer.
// Semua hasil memakai aturan privasi yang sama dengan feed: akun private (bukan teman) & yang saling blokir tidak muncul.
// =================================================
const express = require('express');
const { avatarOf } = require('../lib/avatar');

const User = require('../User');
const Post = require('../Post');

const v = require('../lib/validate');
const { requireAuth } = require('../lib/auth');
const { limiters } = require('../lib/security');
const { getHiddenAuthors } = require('../lib/privacy');
const { publicPost, collectUsernames } = require('../lib/serialize');
const { repostMeta, withMeta } = require('../lib/repost-meta');
const hashtags = require('../lib/hashtags');

const router = express.Router();
const auth = [requireAuth, limiters.write];

const DAY = 24 * 3600 * 1000;

// ---------- helper ----------
async function present(req, posts) {
    const names = collectUsernames(posts);
    const users = await User.find({ username: { $in: names } }).select('username profilePic').lean();
    const picMap = {};
    users.forEach((u) => { picMap[u.username] = avatarOf(u.profilePic); });
    const pub = posts.map((p) => publicPost(p, picMap));
    const meta = await repostMeta(pub.map((p) => p._id), req.user.username);
    return withMeta(pub, meta);
}

function pageFilter(req, hidden, extra = {}) {
    const filter = { ...extra };
    if (hidden.length) filter.username = { $nin: hidden };
    if (typeof req.query.before === 'string') {
        const d = new Date(req.query.before);
        if (!Number.isNaN(d.getTime())) filter.timestamp = { $lt: d };
    }
    return filter;
}
const pageLimit = (req) => v.clampInt(req.query.limit, 1, 40, 20);

async function postsPage(req, filter) {
    const posts = await Post.find(filter).sort({ timestamp: -1 }).limit(pageLimit(req)).maxTimeMS(5000).lean();
    return present(req, posts);
}

// cache trending singkat per user (hasilnya bergantung pada daftar penulis yang disembunyikan)
const trendCache = new Map();
const TREND_TTL = 60 * 1000;

async function computeTrending(hidden) {
    for (const w of hashtags.WINDOWS) {
        const match = { timestamp: { $gte: new Date(Date.now() - w.ms) }, 'tags.0': { $exists: true } };
        if (hidden.length) match.username = { $nin: hidden };
        const rows = await Post.aggregate([
            { $match: match },
            { $unwind: '$tags' },
            { $group: { _id: '$tags', posts: { $sum: 1 }, authors: { $addToSet: '$username' } } },
            { $project: { posts: 1, authorCount: { $size: '$authors' } } },
            { $addFields: { score: { $add: ['$posts', { $multiply: [2, '$authorCount'] }] } } },
            { $sort: { score: -1, _id: 1 } },
            { $limit: 15 }
        ]).option({ maxTimeMS: 5000 });
        if (rows.length >= hashtags.MIN_TRENDING || w === hashtags.WINDOWS[hashtags.WINDOWS.length - 1]) {
            return { window: w.key, tags: rows.map((r) => ({ tag: r._id, posts: r.posts, authors: r.authorCount })) };
        }
    }
    return { window: '30d', tags: [] };
}

// ---------- TRENDING ----------
router.get('/explore/trending', ...auth, async (req, res) => {
    const me = req.user.username;
    const hit = trendCache.get(me);
    if (hit && Date.now() - hit.at < TREND_TTL) return res.json(hit.data);
    const hidden = await getHiddenAuthors(req.user);
    const data = await computeTrending(hidden);
    if (trendCache.size > 500) trendCache.clear();
    trendCache.set(me, { at: Date.now(), data });
    res.json(data);
});

// ---------- POST POPULER (7 hari terakhir, urut keterlibatan) ----------
router.get('/explore/popular', ...auth, async (req, res) => {
    const hidden = await getHiddenAuthors(req.user);
    const match = { timestamp: { $gte: new Date(Date.now() - 7 * DAY) } };
    if (hidden.length) match.username = { $nin: hidden };
    const rows = await Post.aggregate([
        { $match: match },
        { $addFields: { heat: { $add: [{ $size: { $ifNull: ['$reactions', []] } }, { $size: { $ifNull: ['$likes', []] } }, { $multiply: [2, { $size: { $ifNull: ['$comments', []] } }] }] } } },
        { $match: { heat: { $gt: 0 } } },
        { $sort: { heat: -1, timestamp: -1 } },
        { $limit: 30 }
    ]).option({ maxTimeMS: 5000 });
    res.json({ posts: await present(req, rows) });
});

// ---------- TERBARU ----------
router.get('/explore/latest', ...auth, async (req, res) => {
    const hidden = await getHiddenAuthors(req.user);
    res.json({ posts: await postsPage(req, pageFilter(req, hidden)) });
});

// ---------- HASHTAG YANG DIIKUTI ----------
router.get('/explore/following', ...auth, async (req, res) => {
    const me = await User.findOne({ username: req.user.username }).select('followedTags').lean();
    const tags = (me && me.followedTags) || [];
    if (!tags.length) return res.json({ tags: [], posts: [] });
    const hidden = await getHiddenAuthors(req.user);
    res.json({ tags, posts: await postsPage(req, pageFilter(req, hidden, { tags: { $in: tags } })) });
});

// ---------- CARI POST ----------
router.get('/explore/search', ...auth, async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2 || q.length > 50) return res.json({ posts: [], tags: [] });
    const hidden = await getHiddenAuthors(req.user);

    const asTag = q.startsWith('#') ? hashtags.normalizeTag(q) : null;
    if (q.startsWith('#') && !asTag) return res.json({ posts: [], tags: [] });
    const filter = asTag
        ? pageFilter(req, hidden, { tags: asTag })
        : pageFilter(req, hidden, { content: { $regex: v.escapeRegex(q), $options: 'i' } });
    const posts = await postsPage(req, filter);

    // saran tag yang diawali kata pencarian (30 hari terakhir)
    let tags = [];
    const prefix = hashtags.normalizeTag(q);
    if (prefix && !req.query.before) {
        const match = { timestamp: { $gte: new Date(Date.now() - 30 * DAY) }, tags: { $regex: '^' + v.escapeRegex(prefix) } };
        if (hidden.length) match.username = { $nin: hidden };
        const rows = await Post.aggregate([
            { $match: match }, { $unwind: '$tags' },
            { $match: { tags: { $regex: '^' + v.escapeRegex(prefix) } } },
            { $group: { _id: '$tags', posts: { $sum: 1 } } }, { $sort: { posts: -1, _id: 1 } }, { $limit: 6 }
        ]).option({ maxTimeMS: 4000 });
        tags = rows.map((r) => ({ tag: r._id, posts: r.posts }));
    }
    res.json({ posts, tags });
});

// ---------- FEED SATU HASHTAG ----------
router.get('/explore/tag/:tag', ...auth, async (req, res) => {
    const tag = hashtags.normalizeTag(req.params.tag);
    if (!tag) return res.status(400).json({ error: 'Hashtag tidak valid.' });
    const hidden = await getHiddenAuthors(req.user);
    const first = !req.query.before;
    const [posts, total, me] = await Promise.all([
        postsPage(req, pageFilter(req, hidden, { tags: tag })),
        first ? Post.countDocuments({ tags: tag, ...(hidden.length ? { username: { $nin: hidden } } : {}) }).maxTimeMS(5000) : null,
        first ? User.findOne({ username: req.user.username }).select('followedTags').lean() : null
    ]);
    res.json({
        tag, posts,
        ...(first ? { total, following: Boolean(me && (me.followedTags || []).includes(tag)) } : {})
    });
});

// ---------- IKUTI / BERHENTI IKUTI HASHTAG ----------
router.post('/explore/tag/:tag/follow', ...auth, async (req, res) => {
    const tag = hashtags.normalizeTag(req.params.tag);
    if (!tag) return res.status(400).json({ error: 'Hashtag tidak valid.' });
    const me = req.user.username;
    // atomik: hanya menambah kalau belum ada dan belum mencapai batas
    const capKey = `followedTags.${hashtags.MAX_FOLLOWED - 1}`;
    const r = await User.updateOne({ username: me, followedTags: { $ne: tag }, [capKey]: { $exists: false } }, { $push: { followedTags: tag } });
    if (!r.modifiedCount) {
        const cur = await User.findOne({ username: me }).select('followedTags').lean();
        if (cur && (cur.followedTags || []).includes(tag)) return res.json({ success: true, following: true });
        return res.status(400).json({ error: `Maksimal ${hashtags.MAX_FOLLOWED} hashtag yang bisa diikuti.` });
    }
    res.json({ success: true, following: true });
});

router.delete('/explore/tag/:tag/follow', ...auth, async (req, res) => {
    const tag = hashtags.normalizeTag(req.params.tag);
    if (!tag) return res.status(400).json({ error: 'Hashtag tidak valid.' });
    await User.updateOne({ username: req.user.username }, { $pull: { followedTags: tag } });
    res.json({ success: true, following: false });
});

module.exports = router;
module.exports._trendCache = trendCache;
