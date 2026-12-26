'use strict';
// =================================================
// MEDI GIFS — perpustakaan GIF bersama (hanya URL).
//   GET  /api/gifs?sort=popular|recent&page=0   daftar untuk pemilih GIF
//   POST /api/gifs {url}                        tambah GIF lewat link (juga otomatis saat dipakai di komentar/chat)
//   POST /api/gifs/report {url}                 laporkan GIF/gambar; >= 3 pelapor berbeda -> disembunyikan sampai admin memutuskan
// =================================================
const express = require('express');

const GifLibrary = require('../GifLibrary');
const v = require('../lib/validate');
const { requireAuth } = require('../lib/auth');
const { limiters } = require('../lib/security');
const { parseMediaUrl } = require('../lib/media-url');
const { addToLibrary, reportMedia } = require('../lib/gifs');

const router = express.Router();
const auth = [requireAuth, limiters.write];
const PAGE = 24;

router.get('/gifs', ...auth, async (req, res) => {
    const sort = req.query.sort === 'recent' ? { createdAt: -1 } : { uses: -1, createdAt: -1 };
    const page = v.clampInt(req.query.page, 0, 40, 0);
    const rows = await GifLibrary.find({ blocked: { $ne: true }, hidden: { $ne: true }, kind: { $ne: 'image' } }).sort(sort).skip(page * PAGE).limit(PAGE + 1).select('url uses').lean();
    res.json({ gifs: rows.slice(0, PAGE).map((g) => ({ id: String(g._id), url: g.url, uses: g.uses })), more: rows.length > PAGE });
});

router.post('/gifs', ...auth, async (req, res) => {
    const media = parseMediaUrl(req.body && req.body.url);
    if (!media) return res.status(400).json({ error: 'Link tidak didukung. Pakai link langsung GIF (berakhiran .gif) dari Giphy, Tenor, Imgur, dsb.' });
    if (media.kind !== 'gif') return res.status(400).json({ error: 'Hanya GIF yang bisa masuk Medi GIFs. Gambar biasa cukup ditempel langsung di komentar.', code: 'NOT_GIF', url: media.url });
    const r = await addToLibrary(GifLibrary, media.url, req.user.username, { count: false });
    if (!r.ok && r.reason === 'blocked') return res.status(400).json({ error: 'GIF ini diblokir.' });
    if (!r.ok && r.reason === 'limit') return res.status(429).json({ error: 'Terlalu banyak GIF baru hari ini. Coba lagi besok.' });
    if (!r.ok) return res.status(500).json({ error: 'Gagal menyimpan GIF.' });
    res.json({ url: media.url, created: r.created });
});

router.post('/gifs/report', ...auth, async (req, res) => {
    const media = parseMediaUrl(req.body && req.body.url);
    if (!media) return res.status(400).json({ error: 'Link tidak valid.' });
    const r = await reportMedia(GifLibrary, media, req.user.username);
    if (!r.ok) return res.status(500).json({ error: 'Gagal mengirim laporan.' });
    res.json({ success: true });   // jumlah laporan & status sembunyi sengaja tidak dibocorkan ke pelapor
});

module.exports = router;
