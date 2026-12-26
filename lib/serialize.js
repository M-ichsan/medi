'use strict';
const { avatarOf } = require('./avatar');
// =================================================
// SERIALIZER — memastikan data yang keluar ke client sudah "aman".
// Prinsip: whitelist field, jangan pernah mengirim dokumen mentah dari database.
// =================================================

function publicUser(u) {
    return {
        username: u.username,
        profilePic: avatarOf(u.profilePic),
        bio: u.bio || '',
        mood: u.mood || '',
        banner: u.banner || '',
        location: u.location || '',
        lastOnline: u.lastOnline || null,
        isPrivate: Boolean(u.isPrivate)
    };
}

// Versi ringkas untuk daftar (search, rekomendasi, teman)
function miniUser(u) {
    return { username: u.username, profilePic: avatarOf(u.profilePic), bio: u.bio || '' };
}

// Post -> bentuk yang aman. `picMap` = { username: profilePic }
// Dibuang: daftar pelapor (reports) dan daftar viewer (views, diganti jumlahnya).
// Post lama hanya punya imageUrl -> dianggap carousel 1 foto
function postImages(obj) {
    const list = Array.isArray(obj.images) ? obj.images.filter(Boolean) : [];
    if (list.length) return list;
    return obj.imageUrl ? [obj.imageUrl] : [];
}

// Reaksi komentar/balasan = reactions + like lama (array likes) yang belum punya reaksi, dibaca sebagai 'like'.
function mergeReactions(reactions, likes) {
    const out = (reactions || []).map((r) => ({ username: r.username, type: r.type }));
    const seen = new Set(out.map((r) => r.username));
    for (const u of likes || []) if (!seen.has(u)) { seen.add(u); out.push({ username: u, type: 'like' }); }
    return out;
}

function publicPost(p, picMap = {}) {
    const obj = typeof p.toObject === 'function' ? p.toObject() : p;
    const pic = (name) => avatarOf(picMap[name]);
    return {
        _id: obj._id,
        username: obj.username,
        profilePic: pic(obj.username),
        content: obj.content,
        imageUrl: obj.imageUrl || '',
        images: postImages(obj),
        video: require('./videos').publicVideo(obj.video),
        timestamp: obj.timestamp,
        likes: obj.likes || [],
        viewCount: (obj.views || []).length,
        pinned: Boolean(obj.pinned),
        reactions: (obj.reactions || []).map((r) => ({ username: r.username, type: r.type })),
        comments: (obj.comments || []).map((c) => ({
            _id: c._id,
            username: c.username,
            profilePic: pic(c.username),
            hidden: Boolean(c.hidden),
            text: c.hidden ? '' : c.text,                       // komentar yang dilaporkan banyak orang disamarkan sampai admin memutuskan
            media: c.hidden ? '' : (c.media || ''),
            date: c.date,
            likes: c.likes || [],
            reactions: mergeReactions(c.reactions, c.likes),
            replies: (c.replies || []).map((r) => ({
                _id: r._id,
                username: r.username,
                profilePic: pic(r.username),
                hidden: Boolean(r.hidden),
                text: r.hidden ? '' : r.text,
                media: r.hidden ? '' : (r.media || ''),
                date: r.date,
                likes: r.likes || [],
                reactions: mergeReactions(r.reactions, r.likes)
            }))
        }))
    };
}

// Kumpulkan semua username yang muncul di sekumpulan post (penulis, komentator, pembalas)
function collectUsernames(posts) {
    const names = new Set();
    for (const p of posts) {
        names.add(p.username);
        for (const c of p.comments || []) {
            names.add(c.username);
            for (const r of c.replies || []) names.add(r.username);
        }
    }
    names.delete(undefined);
    return [...names];
}

// Story -> bentuk aman untuk viewer tertentu.
// Pemilik melihat semuanya; orang lain hanya melihat jumlah + status miliknya sendiri.
function publicStory(s, viewerName) {
    const obj = typeof s.toObject === 'function' ? s.toObject() : s;
    const isOwner = obj.username === viewerName;
    const views = obj.views || [];
    const likes = obj.likes || [];
    const base = {
        _id: obj._id,
        username: obj.username,
        imageUrl: obj.imageUrl || '',
        storyType: obj.storyType,
        caption: obj.caption || '',
        privacy: obj.privacy,
        createdAt: obj.createdAt,
        viewCount: views.length,
        likeCount: likes.length,
        seen: isOwner || views.some((v) => v.username === viewerName),
        liked: likes.some((l) => l.username === viewerName)
    };
    if (isOwner) return { ...base, views, likes, replies: obj.replies || [] };
    return {
        ...base,
        views: views.filter((v) => v.username === viewerName),
        likes: likes.filter((l) => l.username === viewerName),
        replies: []
    };
}

module.exports = {
    mergeReactions, postImages, publicUser, miniUser, publicPost, collectUsernames, publicStory };
