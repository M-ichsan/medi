'use strict';
// =================================================
// PRIVASI — siapa boleh melihat konten siapa.
// Aturan:
//  - milik sendiri: selalu boleh
//  - diblokir (dua arah): dianggap tidak ada
//  - akun private: hanya teman
//  - akun publik: semua orang yang login
//  - akun yang ditangguhkan/diblokir admin: dianggap tidak ada (lib/moderation.js)
// =================================================
const User = require('../User');
const moderation = require('./moderation');

const isFriendOf = (viewer, username) => Array.isArray(viewer.friends) && viewer.friends.includes(username);

// Cek satu akun. `viewer` = req.user. Mengembalikan { ok, reason, target }
async function checkAccess(viewer, targetUsername) {
    if (viewer.username === targetUsername) return { ok: true, reason: 'SELF', target: viewer };
    const target = await User.findOne({ username: targetUsername })
        .select('username profilePic bio mood banner location lastOnline friends blocked isPrivate settings.showOnline moderation').lean();
    if (!target || moderation.isRestricted(target)) return { ok: false, reason: 'NOT_FOUND', target: null };
    if ((viewer.blocked || []).includes(targetUsername) || (target.blocked || []).includes(viewer.username)) {
        return { ok: false, reason: 'BLOCKED', target: null }; // pura-pura tidak ada
    }
    if (target.isPrivate && !(target.friends || []).includes(viewer.username)) {
        return { ok: false, reason: 'PRIVATE', target };
    }
    return { ok: true, reason: 'OK', target };
}

// Daftar username yang KONTENnya tidak boleh dilihat viewer (untuk filter feed/story: { username: { $nin: hidden } })
async function getHiddenAuthors(viewer) {
    const [privateStrangers, blockedMe, restricted] = await Promise.all([
        User.find({ isPrivate: true, friends: { $ne: viewer.username }, username: { $ne: viewer.username } })
            .select('username').lean(),
        User.find({ blocked: viewer.username }).select('username').lean(),
        moderation.getRestrictedUsernames(User)
    ]);
    const hidden = new Set(viewer.blocked || []);
    privateStrangers.forEach((u) => hidden.add(u.username));
    blockedMe.forEach((u) => hidden.add(u.username));
    restricted.forEach((name) => hidden.add(name));
    hidden.delete(viewer.username);
    return [...hidden];
}

// Apakah a dan b saling blokir (salah satu arah)?
async function isBlockedBetween(a, b) {
    return Boolean(await User.exists({
        $or: [{ username: a, blocked: b }, { username: b, blocked: a }]
    }));
}

// Hubungan viewer -> target, buat label tombol di profil
//  'self' | 'friends' | 'requested' (aku sudah ikuti dia) | 'incoming' (dia ikuti aku) | 'none'
async function relationshipOf(viewer, targetUsername) {
    if (viewer.username === targetUsername) return 'self';
    if (isFriendOf(viewer, targetUsername)) return 'friends';
    const [sent, incoming] = await Promise.all([
        User.exists({ username: targetUsername, notifications: { $elemMatch: { fromUser: viewer.username, type: 'FRIEND_REQUEST' } } }),
        User.exists({ username: viewer.username, notifications: { $elemMatch: { fromUser: targetUsername, type: 'FRIEND_REQUEST' } } })
    ]);
    if (sent) return 'requested';
    if (incoming) return 'incoming';
    return 'none';
}

module.exports = { checkAccess, getHiddenAuthors, isBlockedBetween, relationshipOf, isFriendOf };
