'use strict';
// =================================================
// MEDI LINKS — pratinjau link untuk post & DM.
//   GET /api/link-preview?url=...            metadata (judul, deskripsi, nama situs, gambar, logo); di-cache di DB
//   GET /api/link-preview/img/:key/:kind     gambar/logo (kind = image | icon) dari cache, diambil server (bukan hotlink)
// Semua butuh login. Pengambilan halaman dijaga anti-SSRF di lib/link-preview.js.
// =================================================
const express = require('express');

const LinkPreview = require('../LinkPreview');
const lp = require('../lib/link-preview');
const { requireAuth } = require('../lib/auth');
const { limiters } = require('../lib/security');

const router = express.Router();
const OK_TTL = 7 * 24 * 3600 * 1000, FAIL_TTL = 6 * 3600 * 1000;
const inflight = new Map();           // key -> Promise (permintaan yang sama dari banyak user digabung)
let active = 0; const MAX_ACTIVE = 6;  // paling banyak 6 pengambilan halaman bersamaan di server

const imgUrl = (key, kind) => `/api/link-preview/img/${key}/${kind}`;
const publicDoc = (d) => ({
    ok: Boolean(d.ok), url: d.url, host: d.host, title: d.title || d.host, description: d.description || '', siteName: d.siteName || d.host,
    image: d.ok && d.image ? imgUrl(d.key, 'image') : '', icon: d.ok && d.icon ? imgUrl(d.key, 'icon') : ''
});

async function resolvePreview(rawUrl) {
    const u = lp.parseUrl(rawUrl);
    if (!u) return null;
    const key = lp.keyOf(u.toString());
    const cached = await LinkPreview.findOne({ key, expiresAt: { $gt: new Date() } }).lean();
    if (cached) return cached;
    if (inflight.has(key)) return inflight.get(key);
    if (active >= MAX_ACTIVE) return { busy: true };
    active++;
    const p = (async () => {
        try {
            const r = await lp.buildPreview(u.toString());
            const doc = { key: r.key || key, url: r.url || u.toString(), host: r.host || '', ok: Boolean(r.ok), title: r.title || '', description: r.description || '', siteName: r.siteName || '', image: r.image || '', icon: r.icon || '', expiresAt: new Date(Date.now() + (r.ok ? OK_TTL : FAIL_TTL)) };
            await LinkPreview.findOneAndUpdate({ key: doc.key }, { $set: doc }, { upsert: true });
            return doc;
        } finally { active--; inflight.delete(key); }
    })();
    inflight.set(key, p);
    return p;
}

router.get('/link-preview', requireAuth, limiters.preview, async (req, res) => {
    const url = typeof req.query.url === 'string' ? req.query.url : '';
    if (!lp.parseUrl(url)) return res.status(400).json({ error: 'Link tidak valid.' });
    let d;
    try { d = await resolvePreview(url); } catch (err) { console.error('[LINKS] pratinjau gagal:', err && err.message); return res.status(502).json({ error: 'Pratinjau tidak tersedia.' }); }
    if (!d) return res.status(400).json({ error: 'Link tidak valid.' });
    if (d.busy) return res.status(503).json({ error: 'Pratinjau sedang ramai, coba lagi sebentar.' });
    res.set('Cache-Control', 'private, max-age=3600');
    res.json(publicDoc(d));
});

// cache gambar kecil di memori (hindari mengunduh ulang dari situs asal untuk tiap penonton)
const lru = new Map(); let lruBytes = 0; const LRU_MAX = 12 * 1024 * 1024;
function lruGet(k) { const v = lru.get(k); if (v) { lru.delete(k); lru.set(k, v); } return v; }
function lruSet(k, v) {
    if (v.body.length > 1024 * 1024) return;
    lru.set(k, v); lruBytes += v.body.length;
    while (lruBytes > LRU_MAX || lru.size > 60) { const [ok, ov] = lru.entries().next().value; lru.delete(ok); lruBytes -= ov.body.length; }
}

router.get('/link-preview/img/:key/:kind', requireAuth, limiters.write, async (req, res) => {
    const { key, kind } = req.params;
    if (!lp.isKey(key) || (kind !== 'image' && kind !== 'icon')) return res.status(404).end();
    const ck = key + ':' + kind;
    let hit = lruGet(ck);
    if (!hit) {
        const d = await LinkPreview.findOne({ key, ok: true, expiresAt: { $gt: new Date() } }).select('image icon').lean();
        const src = d && d[kind];
        if (!src) return res.status(404).end();
        try { hit = await lp.fetchImage(src, kind); } catch (err) { return res.status(404).end(); }
        lruSet(ck, hit);
    }
    res.set({
        'Content-Type': hit.type, 'Content-Length': String(hit.body.length), 'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'same-origin'
    });
    res.end(hit.body);
});

module.exports = router;
