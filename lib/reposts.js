'use strict';
// =================================================
// REPOST — logika murni (tanpa DB) untuk menggabungkan post asli + repost jadi satu feed.
// Aturan: satu entri per post asli. Kalau ada yang me-repost, entri naik ke waktu repost terbaru dan
// membawa daftar pe-repost (terbaru dulu), supaya klien bisa menulis "@a, @b +2 me-repost".
// =================================================

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const isObjectId = (v) => typeof v === 'string' && OBJECT_ID.test(v);
const ts = (d) => new Date(d).getTime();

// posts   : post asli (bentuk publicPost) yang tampil karena waktunya sendiri
// reposts : [{ username, postId, timestamp }]
// originals: Map(postId -> publicPost) untuk post yang di-repost (boleh sama dengan `posts`)
function mergeFeed({ posts, reposts, originals, limit }) {
    const map = new Map();
    for (const p of posts) map.set(String(p._id), { post: p, time: ts(p.timestamp), by: [] });
    for (const r of reposts) {
        const orig = originals.get(String(r.postId));
        if (!orig) continue;                                  // post asli sudah hilang / tidak boleh dilihat
        let e = map.get(String(r.postId));
        if (!e) { e = { post: orig, time: 0, by: [] }; map.set(String(r.postId), e); }
        e.by.push({ username: r.username, at: r.timestamp });
        e.time = Math.max(e.time, ts(r.timestamp));
    }
    const out = [...map.values()].sort((a, b) => b.time - a.time).slice(0, limit);
    return out.map((e) => {
        if (!e.by.length) return e.post;
        const by = e.by.sort((a, b) => ts(b.at) - ts(a.at));
        return { ...e.post, repost: { by, at: by[0].at } };
    });
}

module.exports = { mergeFeed, isObjectId };
