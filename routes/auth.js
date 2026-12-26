'use strict';
const express = require('express');
const bcrypt = require('bcrypt');
const { avatarOf } = require('../lib/avatar');

const User = require('../User');
const sessions = require('../lib/sessions');
const recovery = require('../lib/recovery');
const { hashPassword, verifyPassword } = require('../lib/passwords');
const v = require('../lib/validate');
const { requireAuth, tokenFromRequest } = require('../lib/auth');
const { limiters } = require('../lib/security');
const lockout = require('../lib/lockout');
const seclog = require('../lib/seclog');
const moderation = require('../lib/moderation');
const { requireTurnstile } = require('../lib/turnstile');

const router = express.Router();

const MAX_FAILED_RESETS = 5;
const LOCK_MINUTES = 10; // kunci untuk percobaan reset password (login memakai lib/lockout.js)

// Dipakai untuk membandingkan password palsu saat username tidak ada,
// supaya waktu respons tidak membocorkan apakah username terdaftar.
const DUMMY_HASH = bcrypt.hashSync('medi-dummy-password-not-real', 10);

const lockedMessage = 'Akun dikunci sementara karena terlalu banyak percobaan. Coba lagi beberapa menit lagi.';
const genericLoginError = { error: 'Username atau password salah!' };

function disconnectOtherDevices(req, username, exceptSidHash) {
    const io = req.app.get('io');
    const disconnect = req.app.get('disconnectUserSockets');
    if (io && disconnect) disconnect(io, username, exceptSidHash);
}

// ---------------- REGISTER ----------------
router.post('/register', limiters.register, requireTurnstile, async (req, res) => {
    const u = v.validateUsername(req.body.username);
    if (!u.ok) return res.status(400).json({ error: u.error });
    const p = v.validatePassword(req.body.password, u.value);
    if (!p.ok) return res.status(400).json({ error: p.error });

    // unik tanpa peduli huruf besar/kecil: "Budi" dan "budi" dianggap sama
    const taken = await User.exists({ username: u.value }).collation({ locale: 'en', strength: 2 });
    if (taken) return res.status(409).json({ error: 'Username sudah dipakai!' });

    const { codes, records } = recovery.generate();
    try {
        await new User({
            username: u.value,
            password: await hashPassword(p.value),
            lastOnline: new Date('2000-01-01'),
            recoveryCodes: records,
            recoveryCodesGeneratedAt: new Date()
        }).save();
    } catch (err) {
        if (err && err.code === 11000) return res.status(409).json({ error: 'Username sudah dipakai!' });
        throw err;
    }
    // Kode pemulihan hanya ditampilkan SEKALI di sini.
    res.status(201).json({ message: 'Akun Medi Terdaftar!', recoveryCodes: codes });
});

// ---------------- LOGIN ----------------
router.post('/login', limiters.login, async (req, res) => {
    const { username, password } = req.body;
    if (typeof username !== 'string' || typeof password !== 'string' ||
        !username || !password || username.length > 64 || password.length > 200) {
        return res.status(400).json({ error: 'Username dan password wajib diisi!' });
    }

    const ghostKey = username.toLowerCase();
    const user = await User.findOne({ username });
    if (!user) {
        // akun tidak ada: perilakunya dibuat sama persis dengan akun nyata (waktu respons & penguncian)
        const gl = lockout.ghostLockUntil(ghostKey);
        if (gl) return res.status(429).json({ error: lockout.remainingMessage(gl).error });
        await bcrypt.compare(password, DUMMY_HASH);
        const g = lockout.ghostFail(ghostKey);
        if (g.lockUntil) return res.status(429).json({ error: lockout.remainingMessage(g.lockUntil).error });
        return res.status(401).json(genericLoginError);
    }
    if (user.lockUntil && user.lockUntil > new Date()) {
        seclog.record(seclog.TYPES.LOGIN_LOCKED, { username: user.username, req, detail: 'login saat terkunci' });
        return res.status(429).json({ error: lockout.remainingMessage(user.lockUntil).error });
    }

    if (!(await verifyPassword(user, password))) {
        // hitungan lama (>1 jam tanpa salah) dianggap kedaluwarsa
        if (user.failedLogins && lockout.isStale(user.lastFailedLogin)) {
            await User.updateOne({ _id: user._id, lastFailedLogin: user.lastFailedLogin }, { $set: { failedLogins: 0 } });
        }
        const updated = await User.findOneAndUpdate({ _id: user._id },
            { $inc: { failedLogins: 1 }, $set: { lastFailedLogin: new Date() } }, { new: true }).select('failedLogins');
        const secs = updated ? lockout.lockSeconds(updated.failedLogins) : 0;
        seclog.record(seclog.TYPES.LOGIN_FAILED, { username: user.username, req, detail: `salah ke-${updated ? updated.failedLogins : '?'}` });
        if (secs) {
            const until = new Date(Date.now() + secs * 1000);
            await User.updateOne({ _id: user._id }, { $set: { lockUntil: until } });
            seclog.record(seclog.TYPES.LOGIN_LOCKED, { username: user.username, req, detail: `dikunci ${secs} detik` });
            return res.status(429).json({ error: lockout.remainingMessage(until).error });
        }
        return res.status(401).json(genericLoginError);
    }

    if (user.failedLogins || user.lockUntil) {
        await User.updateOne({ _id: user._id }, { $set: { failedLogins: 0, lockUntil: null, lastFailedLogin: null } });
    }
    // Password benar tapi akun sedang ditangguhkan/diblokir: jangan buat sesi. Alasan baru ditunjukkan SETELAH password terbukti benar,
    // jadi orang asing tidak bisa memakai pesan ini untuk mengetahui akun mana yang kena sanksi.
    const restricted = moderation.isRestricted(user);
    if (restricted) {
        seclog.record(seclog.TYPES.LOGIN_RESTRICTED, { username: user.username, req, detail: restricted.status });
        return res.status(403).json({ error: moderation.restrictionMessage(restricted), code: 'ACCOUNT_RESTRICTED' });
    }
    seclog.record(seclog.TYPES.LOGIN_OK, { username: user.username, req });
    const token = await sessions.createSession(user.username, req);
    sessions.setSessionCookie(res, req, token);
    res.json({ message: 'Login Berhasil!', username: user.username });
});

// ---------------- SESI ----------------
router.get('/me', requireAuth, (req, res) => {
    const u = req.user;
    res.json({
        username: u.username, profilePic: avatarOf(u.profilePic), bio: u.bio || '',
        mood: u.mood || '', isPrivate: Boolean(u.isPrivate)
    });
});

// Logout jalan walau sesi sudah invalid, jadi tidak pakai requireAuth
router.post('/logout', async (req, res) => {
    const token = tokenFromRequest(req);
    if (token) {
        await sessions.destroyByToken(token);
        const io = req.app.get('io');
        if (io) io.in('sid:' + sessions.hashToken(token)).disconnectSockets(true);
    }
    sessions.clearSessionCookie(res, req);
    res.json({ success: true });
});

router.post('/logout-all', requireAuth, async (req, res) => {
    await sessions.destroyAllForUser(req.user.username);
    seclog.record(seclog.TYPES.LOGOUT_ALL, { username: req.user.username, req });
    const io = req.app.get('io');
    if (io) io.in(req.user.username).disconnectSockets(true);
    sessions.clearSessionCookie(res, req);
    res.json({ success: true });
});

// ---------------- GANTI PASSWORD ----------------
router.post('/change-password', requireAuth, limiters.sensitive, async (req, res) => {
    const { oldPassword, newPassword } = req.body;
    if (typeof oldPassword !== 'string' || typeof newPassword !== 'string') {
        return res.status(400).json({ error: 'Data tidak valid!' });
    }
    const user = await User.findOne({ username: req.user.username });
    if (!user) return res.status(404).json({ error: 'User tidak ditemukan!' });
    if (!(await verifyPassword(user, oldPassword))) return res.status(401).json({ error: 'Password lama salah!' });

    const p = v.validatePassword(newPassword, user.username);
    if (!p.ok) return res.status(400).json({ error: p.error });

    user.password = await hashPassword(p.value);
    user.passwordChangedAt = new Date();
    await user.save();

    // perangkat lain otomatis logout, perangkat ini tetap login
    await sessions.destroyAllForUser(user.username, req.sessionHash);
    disconnectOtherDevices(req, user.username, req.sessionHash);
    seclog.record(seclog.TYPES.PASSWORD_CHANGED, { username: user.username, req });
    res.json({ message: 'Password berhasil diubah! Perangkat lain sudah di-logout.' });
});

// ---------------- KODE PEMULIHAN ----------------
router.get('/account/recovery-codes', requireAuth, async (req, res) => {
    const user = await User.findOne({ username: req.user.username }).select('recoveryCodes recoveryCodesGeneratedAt').lean();
    const codes = (user && user.recoveryCodes) || [];
    res.json({
        total: codes.length,
        remaining: codes.filter((c) => !c.usedAt).length,
        generatedAt: (user && user.recoveryCodesGeneratedAt) || null
    });
});

// Bikin set kode baru (yang lama otomatis hangus). Wajib konfirmasi password.
router.post('/account/recovery-codes', requireAuth, limiters.sensitive, async (req, res) => {
    const { password } = req.body;
    if (typeof password !== 'string' || !password) return res.status(400).json({ error: 'Password wajib diisi!' });
    const user = await User.findOne({ username: req.user.username });
    if (!user || !(await verifyPassword(user, password))) return res.status(401).json({ error: 'Password salah!' });

    const { codes, records } = recovery.generate();
    user.recoveryCodes = records;
    user.recoveryCodesGeneratedAt = new Date();
    await user.save();
    seclog.record(seclog.TYPES.RECOVERY_REGENERATED, { username: user.username, req });
    res.json({ recoveryCodes: codes });
});

// Reset password pakai kode pemulihan (tidak perlu login)
router.post('/password/reset', limiters.reset, requireTurnstile, async (req, res) => {
    const { username, code, newPassword } = req.body;
    const fail = () => res.status(400).json({ error: 'Username atau kode pemulihan salah.' });
    if (typeof username !== 'string' || typeof code !== 'string' || typeof newPassword !== 'string') return fail();

    const user = await User.findOne({ username }).select('username resetLockUntil failedResets');
    const codeHash = recovery.hashCode(code);
    if (!user || !codeHash) return fail();
    if (user.resetLockUntil && user.resetLockUntil > new Date()) {
        return res.status(429).json({ error: lockedMessage });
    }

    const p = v.validatePassword(newPassword, user.username);
    if (!p.ok) return res.status(400).json({ error: p.error });

    // Tandai kode terpakai + ganti password dalam SATU operasi atomik (kode tidak bisa dipakai dua kali)
    const updated = await User.findOneAndUpdate(
        { _id: user._id, recoveryCodes: { $elemMatch: { hash: codeHash, usedAt: null } } },
        {
            $set: {
                password: await hashPassword(p.value),
                passwordChangedAt: new Date(),
                'recoveryCodes.$.usedAt': new Date(),
                failedLogins: 0, lockUntil: null, lastFailedLogin: null, failedResets: 0, resetLockUntil: null
            }
        },
        { new: true }
    ).select('username');

    if (!updated) {
        const bumped = await User.findOneAndUpdate({ _id: user._id }, { $inc: { failedResets: 1 } }, { new: true })
            .select('failedResets');
        if (bumped && bumped.failedResets >= MAX_FAILED_RESETS) {
            await User.updateOne({ _id: user._id }, {
                $set: { failedResets: 0, resetLockUntil: new Date(Date.now() + LOCK_MINUTES * 60 * 1000) }
            });
        }
        return fail();
    }

    seclog.record(seclog.TYPES.PASSWORD_RESET, { username: user.username, req, detail: 'lewat kode pemulihan' });
    await sessions.destroyAllForUser(user.username);
    const io = req.app.get('io');
    if (io) io.in(user.username).disconnectSockets(true);
    res.json({ message: 'Password berhasil diubah! Silakan login dengan password baru.' });
});

module.exports = router;
