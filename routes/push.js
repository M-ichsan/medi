'use strict';
// Web Push: kunci publik, daftar/hapus perangkat, dan tes kirim. Semua wajib login.
const express = require('express');

const PushSub = require('../PushSub');
const { requireAuth } = require('../lib/auth');
const { limiters } = require('../lib/security');
const webpush = require('../lib/webpush');

const router = express.Router();
const auth = [requireAuth, limiters.write];
const MAX_DEVICES = 8;

router.get('/push/key', ...auth, async (req, res) => {
    try { res.json({ key: await webpush.publicKey() }); }
    catch (e) { console.error('[PUSH] kunci:', e && e.message); res.status(503).json({ error: 'Push belum siap.' }); }
});

router.post('/push/subscribe', ...auth, async (req, res) => {
    const sub = req.body && req.body.subscription;
    const ep = sub && sub.endpoint, k = sub && sub.keys;
    if (!webpush.validEndpoint(ep) || !k || !webpush.validKeys(k.p256dh, k.auth)) return res.status(400).json({ error: 'Langganan push tidak valid.' });
    const me = req.user.username;
    const ua = String(req.get('user-agent') || '').slice(0, 160);
    await PushSub.updateOne({ endpoint: ep }, { $set: { username: me, p256dh: k.p256dh, auth: k.auth, ua, fails: 0, lastSeenAt: new Date() } }, { upsert: true });
    // batasi jumlah perangkat per akun: yang paling lama dibuang
    const mine = await PushSub.find({ username: me }).sort({ lastSeenAt: -1 }).select('_id').lean();
    if (mine.length > MAX_DEVICES) await PushSub.deleteMany({ _id: { $in: mine.slice(MAX_DEVICES).map((x) => x._id) } });
    res.json({ success: true });
});

router.post('/push/unsubscribe', ...auth, async (req, res) => {
    const ep = req.body && req.body.endpoint;
    if (typeof ep !== 'string' || ep.length > 700) return res.status(400).json({ error: 'Endpoint tidak valid.' });
    await PushSub.deleteOne({ endpoint: ep, username: req.user.username });
    res.json({ success: true });
});

router.post('/push/test', ...auth, async (req, res) => {
    const n = await PushSub.countDocuments({ username: req.user.username });
    if (!n) return res.status(409).json({ error: 'Belum ada perangkat yang mengaktifkan push.' });
    const r = await webpush.sendToUser(req.user.username, { title: 'MEDI', body: 'Tes notifikasi berhasil. Push aktif di perangkat ini.', url: '/home.html', tag: 'test', type: 'TEST' }, { urgency: 'high', ttl: 300 });
    res.json({ success: true, sent: r.sent });
});

module.exports = router;
