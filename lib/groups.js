'use strict';
// =================================================
// GRUP — logika murni (tanpa database) supaya bisa diuji.
// Pesan grup disimpan dengan to = 'g:<idGrup>' (username tidak boleh mengandung ':', jadi tidak bisa bentrok).
// =================================================
const MAX_MEMBERS = 30;
const MAX_OWNED_GROUPS = 30;
const GROUP_NAME_MAX = 40;

const GROUP_RE = /^g:([a-f\d]{24})$/i;
const groupTarget = (id) => 'g:' + String(id);
const parseGroupTarget = (s) => { const m = typeof s === 'string' && GROUP_RE.exec(s); return m ? m[1] : null; };
const roomOf = (id) => 'grp:' + String(id);

const memberOf = (group, username) => (group.members || []).find((m) => m.username === username) || null;

// ---- Peran: 'admin' (pemilik) > 'mod' > 'member'; null kalau bukan anggota ----
function roleOf(group, username) {
    if (!memberOf(group, username)) return null;
    if (group.owner === username) return 'admin';
    return (group.mods || []).includes(username) ? 'mod' : 'member';
}
// Admin & moderator boleh: tambah anggota, ganti nama, ganti foto
const canManage = (group, username) => ['admin', 'mod'].includes(roleOf(group, username));
// Mengeluarkan orang lain: admin siapa saja (kecuali dirinya), moderator hanya anggota biasa
function canKick(group, actor, target) {
    if (actor === target) return false;
    const a = roleOf(group, actor), t = roleOf(group, target);
    if (!a || !t) return false;
    if (a === 'admin') return true;
    return a === 'mod' && t === 'member';
}
// Menjadikan / mencabut moderator: hanya admin, target harus anggota biasa / moderator (bukan admin)
const canSetMod = (group, actor, target) => roleOf(group, actor) === 'admin' && ['member', 'mod'].includes(roleOf(group, target));

// Admin baru kalau admin keluar: moderator paling lama dulu, kalau tidak ada anggota paling lama. null kalau grup kosong.
function nextOwner(group, leaving) {
    const rest = (group.members || []).filter((m) => m.username !== leaving)
        .sort((a, b) => new Date(a.joinedAt) - new Date(b.joinedAt));
    const mod = rest.find((m) => (group.mods || []).includes(m.username));
    return mod ? mod.username : (rest.length ? rest[0].username : null);
}

// Daftar username dari input client: unik, string, tidak kosong, bukan yang dikecualikan, maksimal `cap` item
function cleanMemberList(raw, exclude = [], cap = 60) {
    if (!Array.isArray(raw)) return [];
    const skip = new Set(exclude);
    const out = [];
    for (const item of raw.slice(0, cap)) {
        if (typeof item !== 'string') continue;
        const name = item.trim();
        if (!name || name.length > 64 || skip.has(name) || out.includes(name)) continue;
        out.push(name);
    }
    return out;
}

module.exports = {
    MAX_MEMBERS, MAX_OWNED_GROUPS, GROUP_NAME_MAX,
    groupTarget, parseGroupTarget, roomOf, memberOf, roleOf, canManage, canKick, canSetMod, nextOwner, cleanMemberList
};
