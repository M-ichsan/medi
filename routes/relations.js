'use strict';
// =================================================
// LABEL HUBUNGAN (orang dekat / bro / pasangan / buatan sendiri) — selalu butuh persetujuan dua arah.
//   GET    /api/relations/mine            milikku: diterima + masuk + keluar + pengaturan tampil
//   GET    /api/relations/of/:username    yang boleh kulihat di profil seseorang + status antara aku dan dia
//   POST   /api/relations/request         {to, type, announce, label?, icon?}  ajukan (hanya ke teman; type 'custom' = nama + ikon buatan sendiri)
//   POST   /api/relations/:id/accept      {announce}            terima (pengumuman jika kedua pihak setuju)
//   POST   /api/relations/:id/decline     tolak
//   DELETE /api/relations/:id             batalkan permintaan / putuskan label (salah satu pihak)
//   PUT    /api/relations/visibility      {value: everyone|friends|me}
// =================================================
const express = require('express');

const User = require('../User');
const Post = require('../Post');
const Relationship = require('../Relationship');
const R = require('../lib/relations');
const { requireAuth } = require('../lib/auth');
const { limiters } = require('../lib/security');
const { USERNAME_RE } = require('../lib/validate');
const { notify } = require('../lib/notify');
const { checkAccess } = require('../lib/privacy');

const router = express.Router();
const auth = [requireAuth, limiters.write];

const other = (rel, me) => (rel.a === me ? rel.b : rel.a);
const rowOf = (rel, me) => ({
    id: String(rel._id), type: rel.type, label: R.labelOf(rel), icon: R.iconOf(rel), with: other(rel, me),
    status: rel.status, direction: rel.a === me ? 'out' : 'in', since: rel.acceptedAt || rel.createdAt,
    announce: rel.b === me && rel.status === 'pending' && rel.announce === true     // hanya penerima yang perlu tahu: apakah pengaju mau diumumkan
});
const typeList = () => R.TYPE_IDS.map((id) => ({ id, label: R.TYPES[id].label, icon: R.TYPE_ICON[id], custom: id === 'custom' }));
const areFriends = (u, name) => Array.isArray(u.friends) && u.friends.includes(name);

router.get('/relations/mine', requireAuth, async (req, res) => {
    try {
        const me = req.user.username;
        const [rows, u] = await Promise.all([
            Relationship.find({ $or: [{ a: me }, { b: me }] }).sort({ createdAt: -1 }).limit(200).lean(),
            User.findOne({ username: me }).select('relationsVisibility').lean()
        ]);
        const mapped = rows.map((r) => rowOf(r, me));
        res.set('Cache-Control', 'no-store');
        res.json({
            visibility: R.normVisibility(u && u.relationsVisibility),
            accepted: mapped.filter((r) => r.status === 'accepted'),
            incoming: mapped.filter((r) => r.status === 'pending' && r.direction === 'in'),
            outgoing: mapped.filter((r) => r.status === 'pending' && r.direction === 'out'),
            types: typeList()
        });
    } catch (e) {
        console.error('[RELATIONS] mine:', e.message);
        res.status(500).json({ error: 'Gagal memuat hubungan.' });
    }
});

router.get('/relations/of/:username', requireAuth, async (req, res) => {
    try {
        const me = req.user.username;
        const name = req.params.username;
        if (typeof name !== 'string' || !USERNAME_RE.test(name)) return res.status(400).json({ error: 'User tidak valid.' });
        const access = await checkAccess(req.user, name);
        if (!access.ok && access.reason !== 'PRIVATE') return res.status(404).json({ error: 'User tidak ditemukan.' });
        const target = name === me ? await User.findOne({ username: me }).select('username friends relationsVisibility').lean()
            : await User.findOne({ username: name }).select('username friends relationsVisibility').lean();
        if (!target) return res.status(404).json({ error: 'User tidak ditemukan.' });
        const viewerIsFriend = areFriends(target, me);
        const visible = R.canSee({ viewer: me, owner: name, visibility: target.relationsVisibility, viewerIsFriend });

        const out = { items: [], hidden: !visible, mine: [], canRequest: false, types: typeList() };
        if (visible && (access.ok || name === me)) {
            const rows = await Relationship.find({ status: 'accepted', $or: [{ a: name }, { b: name }] }).sort({ acceptedAt: -1 }).limit(60).lean();
            out.items = rows.map((r) => ({ id: String(r._id), type: r.type, label: R.labelOf(r), icon: R.iconOf(r), with: other(r, name), since: r.acceptedAt || r.createdAt }));
        } else if (visible) out.hidden = true;           // akun private yang belum berteman: jangan bocorkan
        if (name !== me) {
            const mine = await Relationship.find({ $or: [{ a: me, b: name }, { a: name, b: me }] }).lean();
            out.mine = mine.map((r) => rowOf(r, me));
            out.canRequest = viewerIsFriend && areFriends(req.user, name);
        }
        res.set('Cache-Control', 'no-store');
        res.json(out);
    } catch (e) {
        console.error('[RELATIONS] of:', e.message);
        res.status(500).json({ error: 'Gagal memuat hubungan.' });
    }
});

router.post('/relations/request', ...auth, async (req, res) => {
    try {
        const me = req.user.username;
        const b = req.body || {};
        const to = b.to;
        if (typeof to !== 'string' || !USERNAME_RE.test(to) || to === me) return res.status(400).json({ error: 'User tidak valid.' });
        if (!R.isType(b.type)) return res.status(400).json({ error: 'Jenis hubungan tidak dikenal.' });
        const announce = b.announce === true;
        let label = '', icon = '';
        if (b.type === 'custom') {
            label = R.cleanLabel(b.label);
            if (!label) return res.status(400).json({ error: 'Nama hubungan tidak valid (2–' + R.LABEL_MAX + ' huruf/angka; tanpa @ # titik; bukan nama bawaan).' });
            if (!R.isIcon(b.icon)) return res.status(400).json({ error: 'Ikon tidak dikenal.' });
            icon = b.icon;
        }

        const [mine, target] = await Promise.all([
            User.findOne({ username: me }).select('username friends blocked').lean(),
            User.findOne({ username: to }).select('username friends blocked').lean()
        ]);
        if (!mine || !target) return res.status(404).json({ error: 'User tidak ditemukan.' });
        if ((mine.blocked || []).includes(to) || (target.blocked || []).includes(me)) return res.status(404).json({ error: 'User tidak ditemukan.' });
        if (!areFriends(mine, to) || !areFriends(target, me)) return res.status(403).json({ error: 'Label hubungan hanya bisa untuk teman.' });

        const between = await Relationship.find({ $or: [{ a: me, b: to }, { a: to, b: me }] }).lean();
        if (between.some((r) => r.type === b.type)) return res.status(409).json({ error: b.type === 'custom' ? 'Kalian sudah punya (atau sedang menunggu) hubungan buatan sendiri. Putuskan dulu untuk membuat yang baru.' : 'Sudah ada atau sedang menunggu jawaban.' });

        const mineAll = await Relationship.find({ $or: [{ a: me }, { b: me }] }).select('a b type status').lean();
        if (mineAll.filter((r) => r.status === 'pending' && r.a === me).length >= R.MAX_PENDING_OUT) return res.status(429).json({ error: 'Terlalu banyak permintaan yang belum dijawab.' });
        if (mineAll.filter((r) => r.type === b.type).length >= R.MAX_PER_TYPE) return res.status(409).json({ error: 'Jumlah label ini sudah mencapai batas.' });

        if (R.TYPES[b.type].exclusive) {
            const has = async (name) => Boolean(await Relationship.exists({ type: b.type, status: 'accepted', $or: [{ a: name }, { b: name }] }));
            if (await has(me)) return res.status(409).json({ error: 'Kamu sudah punya ' + R.TYPES[b.type].verb + '. Putuskan dulu.' });
            if (await has(to)) return res.status(409).json({ error: 'Dia sudah punya ' + R.TYPES[b.type].verb + '.' });
        }

        const rel = await Relationship.create({ a: me, b: to, type: b.type, label, icon, status: 'pending', announce, expiresAt: R.expiryFrom(new Date()) });
        const verb = R.verbOf(rel);
        await notify(req.app.get('io'), {
            to, from: me, type: 'RELATION_REQUEST',
            message: 'ingin menjadi ' + verb + ' denganmu', push: `@${me} ingin menjadi ${verb} denganmu`, icon: 'friend'
        });
        res.json({ ok: true, id: String(rel._id) });
    } catch (e) {
        if (e && e.code === 11000) return res.status(409).json({ error: 'Sudah ada atau sedang menunggu jawaban.' });
        console.error('[RELATIONS] request:', e.message);
        res.status(500).json({ error: 'Gagal mengajukan.' });
    }
});

router.post('/relations/:id/accept', ...auth, async (req, res) => {
    try {
        const me = req.user.username;
        if (!R.isOid(req.params.id)) return res.status(400).json({ error: 'ID tidak valid.' });
        const rel = await Relationship.findOne({ _id: req.params.id, b: me, status: 'pending' }).lean();
        if (!rel) return res.status(404).json({ error: 'Permintaan tidak ditemukan.' });

        const [mine, theirs] = await Promise.all([
            User.findOne({ username: me }).select('friends blocked').lean(),
            User.findOne({ username: rel.a }).select('friends blocked').lean()
        ]);
        if (!theirs || !areFriends(mine || {}, rel.a) || !areFriends(theirs, me) || (mine.blocked || []).includes(rel.a) || (theirs.blocked || []).includes(me)) {
            await Relationship.deleteOne({ _id: rel._id });
            return res.status(409).json({ error: 'Kalian sudah tidak berteman.' });
        }
        // sudah ada label sejenis yang diterima di antara kalian (permintaan silang) -> buang yang ini
        if (await Relationship.exists({ type: rel.type, status: 'accepted', _id: { $ne: rel._id }, $or: [{ a: me, b: rel.a }, { a: rel.a, b: me }] })) {
            await Relationship.deleteOne({ _id: rel._id });
            return res.status(409).json({ error: 'Kalian sudah punya label ini.' });
        }
        if (R.TYPES[rel.type].exclusive) {
            for (const name of [me, rel.a]) {
                if (await Relationship.exists({ type: rel.type, status: 'accepted', $or: [{ a: name }, { b: name }] })) {
                    return res.status(409).json({ error: (name === me ? 'Kamu' : 'Dia') + ' sudah punya ' + R.TYPES[rel.type].verb + '.' });
                }
            }
        }
        const upd = await Relationship.updateOne({ _id: rel._id, status: 'pending' }, { $set: { status: 'accepted', acceptedAt: new Date(), expiresAt: null } });
        if (upd && upd.modifiedCount === 0) return res.status(409).json({ error: 'Permintaan sudah diproses.' });

        await notify(req.app.get('io'), {
            to: rel.a, from: me, type: 'RELATION_ACCEPT',
            message: 'menerima: kalian sekarang ' + R.verbOf(rel), push: `@${me} menerima: kalian sekarang ${R.verbOf(rel)}`, icon: 'friend'
        });
        let announced = false;
        if (rel.announce === true && req.body && req.body.announce === true) {
            await Post.create({ username: me, content: R.announceText(rel.type, rel.a, me, rel.label) });
            announced = true;
        }
        res.json({ ok: true, announced });
    } catch (e) {
        console.error('[RELATIONS] accept:', e.message);
        res.status(500).json({ error: 'Gagal menerima.' });
    }
});

router.post('/relations/:id/decline', ...auth, async (req, res) => {
    try {
        if (!R.isOid(req.params.id)) return res.status(400).json({ error: 'ID tidak valid.' });
        const r = await Relationship.deleteOne({ _id: req.params.id, b: req.user.username, status: 'pending' });
        if (!r || r.deletedCount === 0) return res.status(404).json({ error: 'Permintaan tidak ditemukan.' });
        res.json({ ok: true });
    } catch (e) {
        console.error('[RELATIONS] decline:', e.message);
        res.status(500).json({ error: 'Gagal menolak.' });
    }
});

router.delete('/relations/:id', ...auth, async (req, res) => {
    try {
        const me = req.user.username;
        if (!R.isOid(req.params.id)) return res.status(400).json({ error: 'ID tidak valid.' });
        const r = await Relationship.deleteOne({ _id: req.params.id, $or: [{ a: me }, { b: me }] });
        if (!r || r.deletedCount === 0) return res.status(404).json({ error: 'Tidak ditemukan.' });
        res.json({ ok: true });
    } catch (e) {
        console.error('[RELATIONS] delete:', e.message);
        res.status(500).json({ error: 'Gagal menghapus.' });
    }
});

router.put('/relations/visibility', ...auth, async (req, res) => {
    try {
        const v = req.body && req.body.value;
        if (!R.VISIBILITY.includes(v)) return res.status(400).json({ error: 'Pilihan tidak valid.' });
        await User.updateOne({ username: req.user.username }, { $set: { relationsVisibility: v } });
        res.json({ ok: true, visibility: v });
    } catch (e) {
        console.error('[RELATIONS] visibility:', e.message);
        res.status(500).json({ error: 'Gagal menyimpan.' });
    }
});

module.exports = router;
