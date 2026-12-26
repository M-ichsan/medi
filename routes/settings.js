'use strict';
const express = require('express');
const mongoose = require('mongoose');

const User = require('../User');
const Post = require('../Post');
const Repost = require('../Repost');
const Story = require('../Story');
const Bbc = require('../Bbc');
const Message = require('../Message');
const Session = require('../Session');
const Relationship = require('../Relationship');
const Group = require('../Group');

const v = require('../lib/validate');
const { requireAuth } = require('../lib/auth');
const { limiters } = require('../lib/security');
const { verifyPassword } = require('../lib/passwords');
const { resolveSettings, buildSettingsUpdate } = require('../lib/settings');
const { renameUser } = require('../lib/rename');
const devices = require('../lib/devices');
const seclog = require('../lib/seclog');
const { isAdmin } = require('../lib/admin');

const router = express.Router();
const auth = [requireAuth, limiters.write]; // dipasang di SETIAP route (wajib login)

const USERNAME_COOLDOWN_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

// ---------- DAFTAR PERANGKAT (SESI AKTIF) ----------
router.get('/sessions', ...auth, async (req, res) => {
    const list = await Session.find({ username: req.user.username, expiresAt: { $gt: new Date() } })
        .sort({ lastUsedAt: -1 }).select('tokenHash createdAt lastUsedAt ip userAgent').lean();
    res.json(list.map((s) => ({
        id: devices.shortId(s.tokenHash),
        label: devices.deviceLabel(s.userAgent),
        ip: devices.maskIp(s.ip),
        createdAt: s.createdAt,
        lastUsedAt: s.lastUsedAt,
        current: s.tokenHash === req.sessionHash
    })));
});

// Keluarkan satu perangkat. Perangkat yang sedang dipakai harus lewat tombol "Keluar".
router.delete('/sessions/:id', ...auth, async (req, res) => {
    const id = req.params.id;
    if (!devices.isShortId(id)) return res.status(400).json({ error: 'ID perangkat tidak valid.' });
    const mine = await Session.find({ username: req.user.username }).select('tokenHash').lean();
    const target = mine.find((s) => s.tokenHash.startsWith(id));
    if (!target) return res.status(404).json({ error: 'Perangkat tidak ditemukan.' });
    if (target.tokenHash === req.sessionHash) return res.status(400).json({ error: 'Ini perangkat yang sedang kamu pakai. Gunakan tombol Keluar.' });
    await Session.deleteOne({ tokenHash: target.tokenHash, username: req.user.username });
    const io = req.app.get('io');
    if (io) io.in('sid:' + target.tokenHash).disconnectSockets(true);
    seclog.record(seclog.TYPES.SESSION_REVOKED, { username: req.user.username, req, detail: id });
    res.json({ success: true });
});

// ---------- BACA PENGATURAN ----------
router.get('/settings', ...auth, async (req, res) => {
    const me = await User.findOne({ username: req.user.username }).select('usernameChangedAt').lean();
    const last = me && me.usernameChangedAt ? new Date(me.usernameChangedAt) : null;
    const availableAt = last ? new Date(last.getTime() + USERNAME_COOLDOWN_DAYS * DAY_MS) : null;
    res.json({
        username: req.user.username,
        isPrivate: Boolean(req.user.isPrivate),
        settings: resolveSettings(req.user.settings),
        usernameChangeAvailableAt: availableAt && availableAt > new Date() ? availableAt : null,
        isAdmin: isAdmin(req.user.username),
        counts: { blocked: (req.user.blocked || []).length, muted: (req.user.muted || []).length }
    });
});

// ---------- UBAH PENGATURAN ----------
router.put('/settings', ...auth, async (req, res) => {
    const result = buildSettingsUpdate(req.body);
    if (result.error) return res.status(400).json({ error: result.error });
    await User.updateOne({ username: req.user.username }, { $set: result.set });
    const fresh = await User.findOne({ username: req.user.username }).select('isPrivate settings').lean();
    res.json({ success: true, isPrivate: Boolean(fresh.isPrivate), settings: resolveSettings(fresh.settings) });
});

// ---------- GANTI USERNAME ----------
router.post('/account/username', requireAuth, limiters.sensitive, async (req, res) => {
    const oldName = req.user.username;
    const check = v.validateUsername(req.body.newUsername);
    if (!check.ok) return res.status(400).json({ error: check.error });
    const newName = check.value;
    if (newName === oldName) return res.status(400).json({ error: 'Username baru sama dengan yang sekarang.' });

    const user = await User.findOne({ username: oldName }).select('password usernameChangedAt');
    if (!user || !(await verifyPassword(user, req.body.password))) return res.status(401).json({ error: 'Password salah!' });

    if (user.usernameChangedAt) {
        const nextOk = new Date(user.usernameChangedAt).getTime() + USERNAME_COOLDOWN_DAYS * DAY_MS;
        if (nextOk > Date.now()) {
            return res.status(429).json({ error: `Username baru bisa diganti lagi setelah ${new Date(nextOk).toLocaleDateString('id-ID')}.` });
        }
    }

    // unik tanpa peduli huruf besar/kecil (mengganti huruf besar/kecil nama sendiri tetap boleh)
    const taken = await User.exists({ username: newName, _id: { $ne: user._id } }).collation({ locale: 'en', strength: 2 });
    if (taken) return res.status(409).json({ error: 'Username sudah dipakai!' });

    try {
        await renameUser(mongoose, { User, Post, Repost, Story, Bbc, Message, Group, Session, Relationship }, oldName, newName);
    } catch (err) {
        if (err && err.code === 11000) return res.status(409).json({ error: 'Username sudah dipakai!' });
        console.error('[RENAME] Gagal ganti username', oldName, '->', newName, err);
        return res.status(500).json({ error: 'Gagal mengganti username. Coba lagi; kalau berulang, hubungi admin.' });
    }

    // koneksi socket lama memakai nama lama: putus, browser akan tersambung ulang dengan nama baru dari sesi
    const io = req.app.get('io');
    if (io) io.in(oldName).disconnectSockets(true);
    res.json({ success: true, username: newName });
});

module.exports = router;
