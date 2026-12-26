'use strict';
// =================================================
// HASHTAG — ekstraksi tag dari teks, dan pengaturan jendela waktu "trending".
// Tag disimpan di Post.tags (huruf kecil, unik, maks 10 per post) supaya bisa di-index,
// bukan memindai isi semua post dengan regex setiap kali.
// =================================================
const TAG_RE = /#([a-zA-Z0-9_]{1,30})(?![a-zA-Z0-9_])/g;
const VALID_TAG = /^[a-zA-Z0-9_]{1,30}$/;
const MAX_TAGS_PER_POST = 10;
const MAX_FOLLOWED = 50;

function extractTags(text) {
    const out = [];
    const seen = new Set();
    for (const m of String(text || '').matchAll(TAG_RE)) {
        const t = m[1].toLowerCase();
        if (/^\d+$/.test(t)) continue;           // "#123" bukan hashtag
        if (seen.has(t)) continue;
        seen.add(t); out.push(t);
        if (out.length >= MAX_TAGS_PER_POST) break;
    }
    return out;
}

// dari input URL/query -> tag bersih (huruf kecil) atau null
function normalizeTag(raw) {
    if (typeof raw !== 'string') return null;
    const t = raw.replace(/^#/, '');
    return VALID_TAG.test(t) ? t.toLowerCase() : null;
}

// Trending: coba 24 jam; kalau terlalu sepi lebar-kan ke 7 hari, lalu 30 hari.
const WINDOWS = [
    { key: '24h', ms: 24 * 3600 * 1000 },
    { key: '7d', ms: 7 * 24 * 3600 * 1000 },
    { key: '30d', ms: 30 * 24 * 3600 * 1000 }
];
const MIN_TRENDING = 5;

// skor: banyak post + bonus untuk banyak penulis berbeda (mencegah satu orang spam satu tag menguasai trending)
const score = (posts, authors) => posts + 2 * authors;

module.exports = { extractTags, normalizeTag, VALID_TAG, MAX_TAGS_PER_POST, MAX_FOLLOWED, WINDOWS, MIN_TRENDING, score };
