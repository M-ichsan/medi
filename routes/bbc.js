'use strict';
const express = require('express');

const Bbc = require('../Bbc');

const v = require('../lib/validate');
const { requireAuth } = require('../lib/auth');
const { limiters } = require('../lib/security');
const { checkAccess } = require('../lib/privacy');

const router = express.Router();
const auth = [requireAuth, limiters.write]; // dipasang di SETIAP route (wajib login)

// Buat / perbarui BBC milik sendiri
router.post('/bbc', ...auth, async (req, res) => {
    const me = req.user.username;
    const text = v.cleanText(req.body.text, { min: 1, max: 250 });
    if (text === null) return res.status(400).json({ error: 'Note 1-250 karakter!' });

    const bbc = await Bbc.findOneAndUpdate(
        { username: me },
        { text, createdAt: new Date() },
        { upsert: true, new: true }
    );
    const io = req.app.get('io');
    const message = `@${me} broadcast: "${text.slice(0, 40)}${text.length > 40 ? '…' : ''}"`;
    (req.user.friends || []).forEach((friendUsername) => {
        io.to(friendUsername).emit('push_notif', { type: 'BBC', fromUser: me, message, icon: 'bbc' });
    });
    res.json({ success: true, bbc });
});

router.get('/bbc/:username', ...auth, async (req, res) => {
    const name = req.params.username;
    if (typeof name !== 'string' || !name || name.length > 64) return res.status(404).json({ error: 'No BBC' });
    const access = await checkAccess(req.user, name);
    if (!access.ok) return res.status(404).json({ error: 'No BBC' });

    const bbc = await Bbc.findOne({ username: name });
    if (!bbc) return res.status(404).json({ error: 'No BBC' });
    // Auto-expire setelah 24 jam
    if ((Date.now() - new Date(bbc.createdAt)) / 3600000 > 24) {
        await Bbc.deleteOne({ username: name });
        return res.status(404).json({ error: 'BBC expired' });
    }
    res.json(bbc);
});

// Hapus BBC — hanya milik sendiri
router.delete('/bbc/:username', ...auth, async (req, res) => {
    if (req.params.username !== req.user.username) return res.status(403).json({ error: 'Bukan BBC kamu!' });
    await Bbc.deleteOne({ username: req.user.username });
    res.json({ success: true });
});

module.exports = router;
