'use strict';
const express = require('express');
const { avatarOf } = require('../lib/avatar');

const User = require('../User');
const Group = require('../Group');
const { decryptMessage } = require('../lib/dmcrypt');
const Message = require('../Message');

const v = require('../lib/validate');
const { requireAuth } = require('../lib/auth');
const { limiters } = require('../lib/security');
const { validateIdParams } = require('../lib/params');
const { upload } = require('../lib/upload');
const { postSystemMessage } = require('../lib/messaging');
const {
    MAX_MEMBERS, MAX_OWNED_GROUPS, GROUP_NAME_MAX, roomOf, memberOf, roleOf, canManage, canKick, canSetMod, nextOwner, cleanMemberList
} = require('../lib/groups');

const { scheduleCleanup } = require('../lib/cleanup');
const router = express.Router();
const auth = [requireAuth, limiters.write]; // dipasang di SETIAP route (wajib login)
validateIdParams(router, ['groupId']);

const io = (req) => req.app.get('io');
const at = (names) => names.map((n) => '@' + n).join(', ');

async function loadMyGroup(req, res) {
    const group = await Group.findById(req.params.groupId);
    if (!group || !memberOf(group, req.user.username)) {
        res.status(404).json({ error: 'Grup tidak ditemukan!' });
        return null;
    }
    return group;
}

function publicGroup(group) {
    return {
        id: String(group._id),
        name: group.name,
        owner: group.owner,
        mods: group.mods || [],
        avatar: group.avatar || '',
        createdAt: group.createdAt,
        members: group.members.map((m) => ({ username: m.username, joinedAt: m.joinedAt, role: roleOf(group, m.username) }))
    };
}

// Hanya teman si pengundang yang boleh ditambahkan, dan tidak boleh ada blokir di antara mereka.
async function checkInvitees(me, myFriends, names) {
    const notFriends = names.filter((n) => !myFriends.includes(n));
    if (notFriends.length) return `Hanya teman yang bisa ditambahkan: ${at(notFriends)}`;
    const users = await User.find({ username: { $in: names } }).select('username blocked').lean();
    if (users.length !== names.length) return 'Ada anggota yang tidak ditemukan.';
    const bad = users.filter((u) => (u.blocked || []).includes(me));
    if (bad.length) return `Tidak bisa menambahkan ${at(bad.map((u) => u.username))}.`;
    return null;
}

// beri tahu semua yang terkait supaya daftar chat mereka diperbarui
function announce(req, group, extraUsers = []) {
    const users = new Set([...group.members.map((m) => m.username), ...extraUsers]);
    users.forEach((u) => io(req).to(u).emit('group_updated', { id: String(group._id) }));
}

// ---------- BUAT GRUP ----------
router.post('/groups', ...auth, async (req, res) => {
    const me = req.user.username;
    const name = v.cleanText(req.body.name, { min: 1, max: GROUP_NAME_MAX });
    if (name === null) return res.status(400).json({ error: `Nama grup 1-${GROUP_NAME_MAX} karakter!` });
    const invitees = cleanMemberList(req.body.members, [me]);
    if (!invitees.length) return res.status(400).json({ error: 'Pilih minimal 1 anggota.' });
    if (invitees.length + 1 > MAX_MEMBERS) return res.status(400).json({ error: `Maksimal ${MAX_MEMBERS} anggota per grup.` });
    if (await Group.countDocuments({ owner: me }) >= MAX_OWNED_GROUPS) {
        return res.status(429).json({ error: `Kamu sudah punya ${MAX_OWNED_GROUPS} grup. Hapus/keluar dari sebagian dulu.` });
    }
    const problem = await checkInvitees(me, req.user.friends || [], invitees);
    if (problem) return res.status(400).json({ error: problem });

    const now = new Date();
    const group = await new Group({
        name, owner: me,
        members: [{ username: me, joinedAt: now, addedBy: me }, ...invitees.map((u) => ({ username: u, joinedAt: now, addedBy: me }))]
    }).save();

    group.members.forEach((m) => io(req).in(m.username).socketsJoin(roomOf(group._id)));
    await postSystemMessage(io(req), group._id, me, `membuat grup "${name}"`);
    announce(req, group);
    res.json({ success: true, group: publicGroup(group) });
});

// ---------- DETAIL ----------
router.get('/groups/:groupId', ...auth, async (req, res) => {
    const group = await loadMyGroup(req, res);
    if (!group) return;
    const users = await User.find({ username: { $in: group.members.map((m) => m.username) } }).select('username profilePic').lean();
    const pics = {}; users.forEach((u) => { pics[u.username] = avatarOf(u.profilePic); });
    const out = publicGroup(group);
    out.members = out.members.map((m) => ({ ...m, profilePic: avatarOf(pics[m.username]) }));
    res.json(out);
});

// ---------- GANTI NAMA (admin & moderator) ----------
router.put('/groups/:groupId', ...auth, async (req, res) => {
    const group = await loadMyGroup(req, res);
    if (!group) return;
    if (!canManage(group, req.user.username)) return res.status(403).json({ error: 'Hanya admin atau moderator yang bisa mengganti nama grup.' });
    const name = v.cleanText(req.body.name, { min: 1, max: GROUP_NAME_MAX });
    if (name === null) return res.status(400).json({ error: `Nama grup 1-${GROUP_NAME_MAX} karakter!` });
    if (name !== group.name) {
        group.name = name;
        await group.save();
        await postSystemMessage(io(req), group._id, req.user.username, `mengganti nama grup menjadi "${name}"`);
        announce(req, group);
    }
    res.json({ success: true, group: publicGroup(group) });
});

// ---------- TAMBAH ANGGOTA (admin & moderator; yang diundang harus temanmu) ----------
router.post('/groups/:groupId/members', ...auth, async (req, res) => {
    const me = req.user.username;
    const group = await loadMyGroup(req, res);
    if (!group) return;
    if (!canManage(group, me)) return res.status(403).json({ error: 'Hanya admin atau moderator yang bisa menambah anggota.' });

    const existing = group.members.map((m) => m.username);
    const names = cleanMemberList(req.body.usernames, existing);
    if (!names.length) return res.status(400).json({ error: 'Pilih minimal 1 teman yang belum jadi anggota.' });
    if (existing.length + names.length > MAX_MEMBERS) return res.status(400).json({ error: `Maksimal ${MAX_MEMBERS} anggota per grup.` });
    const problem = await checkInvitees(me, req.user.friends || [], names);
    if (problem) return res.status(400).json({ error: problem });

    const now = new Date();
    names.forEach((u) => group.members.push({ username: u, joinedAt: now, addedBy: me }));
    await group.save();
    names.forEach((u) => io(req).in(u).socketsJoin(roomOf(group._id)));
    await postSystemMessage(io(req), group._id, me, `menambahkan ${at(names)}`);
    announce(req, group);
    res.json({ success: true, group: publicGroup(group) });
});

// ---------- KELUARKAN ANGGOTA (sesuai peran) / KELUAR SENDIRI (siapa saja) ----------
router.delete('/groups/:groupId/members/:username', ...auth, async (req, res) => {
    const me = req.user.username;
    const group = await loadMyGroup(req, res);
    if (!group) return;
    const target = req.params.username;
    if (typeof target !== 'string' || !memberOf(group, target)) return res.status(404).json({ error: 'Anggota tidak ditemukan.' });
    if (target !== me && !canKick(group, me, target)) {
        return res.status(403).json({ error: 'Kamu tidak punya izin mengeluarkan @' + target + '. Moderator hanya bisa mengeluarkan anggota biasa.' });
    }

    const wasOwner = group.owner === target;
    const newOwner = wasOwner ? nextOwner(group, target) : group.owner;
    group.members = group.members.filter((m) => m.username !== target);
    group.mods = (group.mods || []).filter((u) => u !== target);

    if (!group.members.length) {                       // grup kosong -> hapus bersih
        const imgs = (await Message.find({ group: String(group._id), imageUrl: { $ne: '' } }).select('imageUrl').lean()).map((m) => m.imageUrl);
        await Message.deleteMany({ group: String(group._id) });
        await Group.deleteOne({ _id: group._id });
        scheduleCleanup(imgs);
        io(req).in(target).socketsLeave(roomOf(group._id));
        io(req).to(target).emit('group_updated', { id: String(group._id), removed: true });
        return res.json({ success: true, deleted: true });
    }
    if (wasOwner) { group.owner = newOwner; group.mods = group.mods.filter((u) => u !== newOwner); }
    await group.save();

    await postSystemMessage(io(req), group._id, me, target === me ? 'keluar dari grup' : `mengeluarkan @${target}`);
    io(req).in(target).socketsLeave(roomOf(group._id));
    io(req).to(target).emit('group_updated', { id: String(group._id), removed: true });
    if (wasOwner) await postSystemMessage(io(req), group._id, newOwner, 'sekarang menjadi admin grup');
    announce(req, group);
    res.json({ success: true });
});

// ---------- MODERATOR (hanya admin) ----------
router.put('/groups/:groupId/mods/:username', ...auth, async (req, res) => {
    const me = req.user.username;
    const group = await loadMyGroup(req, res);
    if (!group) return;
    const target = req.params.username;
    if (!canSetMod(group, me, target)) return res.status(403).json({ error: 'Hanya admin yang bisa mengatur moderator (dan bukan untuk admin sendiri).' });
    if (!(group.mods || []).includes(target)) {
        group.mods.push(target);
        await group.save();
        await postSystemMessage(io(req), group._id, me, `menjadikan @${target} moderator`);
        announce(req, group);
    }
    res.json({ success: true, group: publicGroup(group) });
});

router.delete('/groups/:groupId/mods/:username', ...auth, async (req, res) => {
    const me = req.user.username;
    const group = await loadMyGroup(req, res);
    if (!group) return;
    const target = req.params.username;
    if (!canSetMod(group, me, target)) return res.status(403).json({ error: 'Hanya admin yang bisa mengatur moderator.' });
    if ((group.mods || []).includes(target)) {
        group.mods = group.mods.filter((u) => u !== target);
        await group.save();
        await postSystemMessage(io(req), group._id, me, `mencabut moderator @${target}`);
        announce(req, group);
    }
    res.json({ success: true, group: publicGroup(group) });
});

// ---------- FOTO GRUP (admin & moderator) ----------
router.post('/groups/:groupId/avatar', requireAuth, limiters.upload, upload.single('image'), async (req, res) => {
    const group = await loadMyGroup(req, res);
    if (!group) return;
    if (!canManage(group, req.user.username)) return res.status(403).json({ error: 'Hanya admin atau moderator yang bisa mengganti foto grup.' });
    if (!req.file) return res.status(400).json({ error: 'Tidak ada gambar!' });
    group.avatar = req.file.path;
    await group.save();
    await postSystemMessage(io(req), group._id, req.user.username, 'mengganti foto grup');
    announce(req, group);
    res.json({ success: true, group: publicGroup(group) });
});

router.delete('/groups/:groupId/avatar', ...auth, async (req, res) => {
    const group = await loadMyGroup(req, res);
    if (!group) return;
    if (!canManage(group, req.user.username)) return res.status(403).json({ error: 'Hanya admin atau moderator yang bisa mengganti foto grup.' });
    if (group.avatar) {
        group.avatar = '';
        await group.save();
        announce(req, group);
    }
    res.json({ success: true, group: publicGroup(group) });
});

// ---------- PESAN ----------
router.get('/groups/:groupId/messages', ...auth, async (req, res) => {
    const me = req.user.username;
    const group = await loadMyGroup(req, res);
    if (!group) return;
    const since = memberOf(group, me).joinedAt;           // tidak melihat riwayat sebelum bergabung
    const msgs = await Message.find({ group: String(group._id), timestamp: { $gte: since }, deletedFor: { $ne: me } })
        .sort({ timestamp: -1 }).limit(1000);
    res.json(msgs.reverse());
});

router.post('/groups/:groupId/read', ...auth, async (req, res) => {
    const me = req.user.username;
    const group = await loadMyGroup(req, res);
    if (!group) return;
    await Message.updateMany({ group: String(group._id), readBy: { $ne: me } }, { $addToSet: { readBy: me } });
    res.json({ success: true });
});

router.get('/groups/:groupId/search', ...auth, async (req, res) => {
    const me = req.user.username;
    const group = await loadMyGroup(req, res);
    if (!group) return;
    const q = req.query.q;
    if (typeof q !== 'string' || !q.trim() || q.length > 50) return res.json([]);
    // teks terenkripsi di database: pindai pesan terbaru lalu cocokkan di server
    const rows = await Message.find({
        group: String(group._id), timestamp: { $gte: memberOf(group, me).joinedAt }, deletedFor: { $ne: me }, system: { $ne: true }
    }).sort({ timestamp: -1 }).limit(1500).lean();
    const needle = q.trim().toLowerCase();
    res.json(rows.map(decryptMessage).filter((m) => typeof m.text === 'string' && m.text.toLowerCase().includes(needle)).slice(0, 30));
});

// "Hapus semua pesan" di grup = hanya untuk akunmu
router.delete('/groups/:groupId/messages', ...auth, async (req, res) => {
    const me = req.user.username;
    const group = await loadMyGroup(req, res);
    if (!group) return;
    await Message.updateMany({ group: String(group._id) }, { $addToSet: { deletedFor: me } });
    res.json({ success: true });
});

module.exports = router;
