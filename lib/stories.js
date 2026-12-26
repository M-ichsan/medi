'use strict';
const { avatarOf } = require('./avatar');
// =================================================
// STORY — logika murni (tanpa database) supaya bisa diuji.
// =================================================

// Kelompokkan story (sudah dalam bentuk publicStory untuk si pelihat) menjadi baris "tray" ala Instagram:
//  - story milik sendiri paling depan
//  - lalu yang masih ada story BELUM dilihat (terbaru dulu), terakhir yang sudah dilihat semua
//  - di dalam satu orang: urut lama -> baru (urutan nonton)
function groupTray(stories, me, picMap = {}) {
    const byUser = new Map();
    for (const s of stories) {
        if (!byUser.has(s.username)) byUser.set(s.username, []);
        byUser.get(s.username).push(s);
    }
    const ts = (s) => new Date(s.createdAt).getTime() || 0;
    const groups = [];
    for (const [username, list] of byUser) {
        list.sort((a, b) => ts(a) - ts(b));
        groups.push({
            username,
            profilePic: avatarOf(picMap[username]),
            hasUnseen: list.some((s) => !s.seen),
            // ring hijau (ala "close friends") kalau ada story khusus teman yang belum dilihat
            hasFriendsOnly: list.some((s) => s.privacy === 'friends' && !s.seen),
            latestAt: ts(list[list.length - 1]),
            stories: list
        });
    }
    const rank = (g) => (g.username === me ? 0 : g.hasUnseen ? 1 : 2);
    groups.sort((a, b) => rank(a) - rank(b) || b.latestAt - a.latestAt);
    return groups;
}

module.exports = { groupTray };
