'use strict';
// Kartu story/post di pesan. Nilainya HANYA boleh diisi server dari data asli; ini cuma pembatas panjang/bentuk.
function sanitizeRef(raw) {
    if (!raw || typeof raw !== 'object' || !['story', 'post'].includes(raw.kind)) return null;
    const clip = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : null);
    return { kind: raw.kind, id: clip(String(raw.id || ''), 40), owner: clip(raw.owner, 30), imageUrl: clip(raw.imageUrl, 500), text: clip(raw.text, 160) };
}

// Stiker = gambar reaksi bawaan Medi (/assets/emojies/<jenis>.png). Hanya jenis yang dikenal yang lolos.
const STICKERS = ['like', 'love', 'laugh', 'sad', 'angry', 'fire', 'skull'];
function sanitizeSticker(raw) {
    return typeof raw === 'string' && STICKERS.includes(raw) ? raw : null;
}

module.exports = { sanitizeRef, sanitizeSticker, STICKERS };
