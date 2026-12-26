'use strict';
// Jumlah repost + apakah aku sudah me-repost, untuk sekumpulan id post (1 query). Dipakai routes/posts.js & routes/explore.js.
const Repost = require('../Repost');
const { isObjectId } = require('./reposts');

async function repostMeta(ids, me) {
    const meta = new Map();
    const clean = [...new Set(ids.map(String).filter(isObjectId))];
    if (!clean.length) return meta;
    const rows = await Repost.aggregate([
        { $match: { postId: { $in: clean } } },
        { $group: { _id: '$postId', n: { $sum: 1 }, mine: { $max: { $cond: [{ $eq: ['$username', me] }, 1, 0] } } } }
    ]);
    rows.forEach((r) => meta.set(r._id, { count: r.n, mine: r.mine === 1 }));
    return meta;
}
function withMeta(list, meta) {
    return list.map((p) => {
        const m = meta.get(String(p._id)) || { count: 0, mine: false };
        return { ...p, repostCount: m.count, repostedByMe: m.mine };
    });
}

module.exports = { repostMeta, withMeta };
