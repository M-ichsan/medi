'use strict';
// =================================================
// BORDER AVATAR (frame) — katalog + aturan unlock lewat pencapaian.
// Gambarnya TIDAK disimpan di sini: border digambar murni CSS di client (public/avatar-frame.css),
// bentuknya ikut gaya tampilan (bulat di Modern, kotak di Y2K). Server hanya menyimpan id yang dipilih
// (User.avatarFrame), memeriksa id-nya ada di katalog, dan memastikan syarat unlock terpenuhi.
// =================================================

// Syarat: kind = age (hari sejak daftar) | friends | posts | videos | likes (total like di postinganmu) | admin
const FRAMES = [
    { id: 'none',    name: 'TANPA BORDER', desc: 'Avatar polos.',                                         animated: false, req: [] },
    { id: 'line',    name: 'GARIS',        desc: 'Garis tegas, sederhana.',                                animated: false, req: [] },
    { id: 'dash',    name: 'PUTUS-PUTUS',  desc: 'Garis putus-putus ala tanda potong.',                    animated: false, req: [] },
    { id: 'double',  name: 'GANDA',        desc: 'Dua garis sejajar.',                                     animated: false, req: [{ kind: 'age', need: 3 }] },
    { id: 'signal',  name: 'SIGNAL',       desc: 'Garis perak bergradasi.',                                animated: false, req: [{ kind: 'age', need: 7 }] },
    { id: 'scan',    name: 'SCAN',         desc: 'Segmen garis yang berjalan mengitari avatar.',           animated: true,  req: [{ kind: 'posts', need: 3 }] },
    { id: 'orbit',   name: 'ORBIT',        desc: 'Satu titik mengorbit terus.',                            animated: true,  req: [{ kind: 'friends', need: 5 }] },
    { id: 'chrome',  name: 'CHROME',       desc: 'Kilau logam yang berputar.',                             animated: true,  req: [{ kind: 'age', need: 30 }] },
    { id: 'pulse',   name: 'PULSE',        desc: 'Gelombang yang memancar keluar.',                        animated: true,  req: [{ kind: 'likes', need: 20 }] },
    { id: 'glitch',  name: 'GLITCH',       desc: 'Garis yang sesekali bergeser seperti sinyal rusak.',     animated: true,  req: [{ kind: 'posts', need: 10 }] },
    { id: 'halo',    name: 'HALO',         desc: 'Cahaya lembut yang bernapas.',                           animated: true,  req: [{ kind: 'friends', need: 15 }] },
    { id: 'rec',     name: 'REC',          desc: 'Lampu rekam berkedip untuk pembuat video.',              animated: true,  req: [{ kind: 'videos', need: 1 }] },
    { id: 'sparkle', name: 'SPARKLE',      desc: 'Bintang kecil yang berkelip.',                           animated: true,  req: [{ kind: 'likes', need: 100 }] },
    { id: 'eclipse', name: 'ECLIPSE',      desc: 'Separuh gelap, separuh terang, berputar.',               animated: true,  req: [{ kind: 'age', need: 90 }] },
    { id: 'legend',  name: 'LEGEND',       desc: 'Berlapis-lapis. Untuk yang sudah lama dan aktif.',       animated: true,  req: [{ kind: 'age', need: 180 }, { kind: 'friends', need: 25 }, { kind: 'posts', need: 25 }] },
    { id: 'staff',   name: 'STAFF',        desc: 'Khusus admin Medi.',                                     animated: true,  req: [{ kind: 'admin', need: 1 }] }
];

const BY_ID = new Map(FRAMES.map((f) => [f.id, f]));
const LABEL = { age: 'hari akun', friends: 'teman', posts: 'postingan', videos: 'video', likes: 'like diterima', admin: 'admin' };

const isFrameId = (v) => typeof v === 'string' && BY_ID.has(v);
const getFrame = (id) => BY_ID.get(id) || null;

// stats: { age, friends, posts, videos, likes, admin(boolean) }
function progressFor(frame, stats) {
    const items = frame.req.map((r) => {
        const cur = r.kind === 'admin' ? (stats.admin ? 1 : 0) : Math.max(0, Math.floor(Number(stats[r.kind]) || 0));
        return { kind: r.kind, label: LABEL[r.kind], need: r.need, cur: Math.min(cur, r.need), done: cur >= r.need };
    });
    return { unlocked: items.every((i) => i.done), items };
}

function isUnlocked(id, stats) {
    const f = getFrame(id);
    return Boolean(f) && progressFor(f, stats || {}).unlocked;
}

function catalogFor(stats) {
    return FRAMES.map((f) => {
        const p = progressFor(f, stats || {});
        return { id: f.id, name: f.name, desc: f.desc, animated: f.animated, unlocked: p.unlocked, progress: p.items };
    });
}

module.exports = { FRAMES, isFrameId, getFrame, progressFor, isUnlocked, catalogFor };
