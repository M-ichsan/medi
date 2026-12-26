'use strict';
// =================================================
// LABEL HUBUNGAN — katalog + aturan (murni, tanpa DB).
//  - Hanya antar TEMAN, dan SELALU dua arah: yang diajak harus menerima dulu.
//  - Tampil di profil sesuai pengaturan pemilik profil (everyone | friends | me).
//  - Pengumuman lewat postingan hanya jika KEDUA pihak setuju (pengaju mencentang saat mengajukan, penerima saat menerima).
// =================================================

const TYPES = {
    dekat:    { label: 'ORANG DEKAT', verb: 'orang dekat', exclusive: false },
    bro:      { label: 'BRO',         verb: 'bro',         exclusive: false },
    pasangan: { label: 'PASANGAN',    verb: 'pasangan',    exclusive: true },   // satu pasangan aktif per orang
    custom:   { label: 'BUAT SENDIRI', verb: '',           exclusive: false }   // nama + ikon dari pengaju (lihat cleanLabel/ICON_IDS); satu per pasangan
};
// Ikon bawaan tiap jenis (id ikon digambar di public/relations.js)
const TYPE_ICON = { dekat: 'star', bro: 'link', pasangan: 'heart', custom: 'smile' };
// Ikon yang boleh dipilih untuk label buatan sendiri (gambar SVG hitam-putih ada di public/relations.js — harus sinkron, ada tesnya)
const ICON_IDS = ['heart', 'star', 'bolt', 'skull', 'crown', 'flame', 'moon', 'sun', 'eye', 'key', 'lock', 'link',
    'music', 'game', 'ghost', 'diamond', 'anchor', 'rocket', 'coffee', 'book', 'paw', 'target', 'rings', 'smile'];
const LABEL_MIN = 2;
const LABEL_MAX = 24;
const TYPE_IDS = Object.keys(TYPES);
const VISIBILITY = ['everyone', 'friends', 'me'];

const MAX_PER_TYPE = 20;        // jumlah label sejenis (diterima + menunggu) per orang
const MAX_PENDING_OUT = 30;     // permintaan keluar yang masih menunggu
const PENDING_DAYS = 30;        // lewat ini tanpa jawaban -> hilang sendiri

const isType = (t) => typeof t === 'string' && Object.prototype.hasOwnProperty.call(TYPES, t) && TYPE_IDS.includes(t);
const normVisibility = (v) => (VISIBILITY.includes(v) ? v : 'everyone');
const isIcon = (i) => typeof i === 'string' && ICON_IDS.includes(i);

// Nama label buatan sendiri -> string bersih, atau null kalau tidak boleh.
//  2–24 huruf/angka/spasi/'/&/- (tanpa @ # . : / supaya tidak jadi mention/hashtag/tautan di postingan pengumuman),
//  tidak boleh sama dengan label bawaan (supaya tidak menyamar jadi PASANGAN resmi), tanda gabung maks 2 berturut-turut.
function cleanLabel(raw) {
    if (typeof raw !== 'string' || raw.length > 80) return null;
    const t = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
    const n = Array.from(t).length;
    if (n < LABEL_MIN || n > LABEL_MAX) return null;
    if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} '&-]*$/u.test(t)) return null;
    if (/\p{M}{3,}/u.test(t) || /(.)\1{5,}/u.test(t)) return null;
    const low = t.toLowerCase();
    for (const id of ['dekat', 'bro', 'pasangan']) if (low === TYPES[id].verb || low === TYPES[id].label.toLowerCase()) return null;
    return t;
}
// Nama yang ditampilkan: bawaan = katalog; custom = isi label (huruf besar, gaya Y2K)
const labelOf = (rel) => (rel.type === 'custom' ? String(rel.label || '').toLocaleUpperCase('id-ID') : (TYPES[rel.type] || {}).label || '');
const iconOf = (rel) => (rel.type === 'custom' ? (isIcon(rel.icon) ? rel.icon : TYPE_ICON.custom) : TYPE_ICON[rel.type] || 'smile');
const verbOf = (rel) => (rel.type === 'custom' ? String(rel.label || '') : (TYPES[rel.type] || {}).verb || '');
const isOid = (x) => typeof x === 'string' && /^[a-f\d]{24}$/i.test(x);
const expiryFrom = (now) => new Date((now instanceof Date ? now.getTime() : Date.now()) + PENDING_DAYS * 86400000);

// Boleh melihat daftar hubungan milik `owner`?
//  viewer === owner: selalu. blocked: tidak (diperiksa pemanggil). Selain itu menurut visibility pemilik.
function canSee({ viewer, owner, visibility, viewerIsFriend }) {
    if (viewer === owner) return true;
    const v = normVisibility(visibility);
    if (v === 'everyone') return true;
    if (v === 'friends') return Boolean(viewerIsFriend);
    return false;
}

// Teks postingan pengumuman (tanpa emoji; @mention biasa). a = pengaju, b = penerima
function announceText(type, a, b, label) {
    const t = TYPES[type];
    if (!t) return '';
    const verb = type === 'custom' ? cleanLabel(label) : t.verb;
    if (!verb) return '';
    return `@${a} dan @${b} sekarang resmi jadi ${verb} di Medi.`;
}

module.exports = { TYPES, TYPE_ICON, ICON_IDS, LABEL_MIN, LABEL_MAX, isIcon, cleanLabel, labelOf, iconOf, verbOf, TYPE_IDS, VISIBILITY, MAX_PER_TYPE, MAX_PENDING_OUT, PENDING_DAYS, isType, normVisibility, isOid, expiryFrom, canSee, announceText };
