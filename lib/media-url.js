'use strict';
// =================================================
// LINK GAMBAR / GIF DI KOMENTAR
// Hanya https, hanya host yang ada di daftar (supaya tidak jadi "pixel pelacak" sembarang situs),
// dan path-nya harus berakhiran ekstensi gambar. Daftar yang sama dipakai untuk CSP img-src.
// Tambah host lewat env MEDIA_URL_HOSTS (pisahkan koma; boleh "*.contoh.com").
// =================================================
const DEFAULT_HOSTS = [
    '*.giphy.com', 'media.tenor.com', 'c.tenor.com',
    'i.imgur.com', 'cdn.discordapp.com', 'media.discordapp.net',
    'i.ibb.co', 'i.postimg.cc', 'upload.wikimedia.org', 'res.cloudinary.com'
];
const EXTRA = String(process.env.MEDIA_URL_HOSTS || '').split(',').map((s) => s.trim().toLowerCase())
    .filter((s) => /^(\*\.)?[a-z0-9.-]+\.[a-z]{2,}$/.test(s));
const HOSTS = Array.from(new Set(DEFAULT_HOSTS.concat(EXTRA)));
const EXTS = new Set(['gif', 'webp', 'png', 'jpg', 'jpeg', 'avif']);
const MAX_URL = 500;

function hostAllowed(host, hosts = HOSTS) {
    return hosts.some((p) => (p.startsWith('*.') ? host.endsWith(p.slice(1)) && host.length > p.length - 1 : host === p));
}

// -> { url, kind: 'gif' | 'image' } atau null
function parseMediaUrl(raw, hosts = HOSTS) {
    if (typeof raw !== 'string') return null;
    const s = raw.trim();
    if (!s || s.length > MAX_URL || /[\s<>"'\\]/.test(s)) return null;
    let u;
    try { u = new URL(s); } catch (_) { return null; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    if (!hostAllowed(u.hostname.toLowerCase(), hosts)) return null;
    const ext = (u.pathname.split('.').pop() || '').toLowerCase();
    if (!EXTS.has(ext)) return null;
    u.hash = '';
    const href = u.href;
    if (href.length > MAX_URL) return null;
    const host = u.hostname.toLowerCase();
    const kind = ext === 'gif' || /(^|\.)giphy\.com$|(^|\.)tenor\.com$/.test(host) ? 'gif' : 'image';
    return { url: href, kind };
}

// Cari link gambar/GIF pertama di dalam teks. -> { media: {url, kind}, text } (teks tanpa link itu) atau null
function extractMedia(text, hosts = HOSTS) {
    const t = String(text || '');
    const re = /https:\/\/[^\s<>"']+/g;
    let m;
    while ((m = re.exec(t))) {
        const cand = m[0].replace(/[),.!?;:]+$/, '');
        const media = parseMediaUrl(cand, hosts);
        if (media) {
            const rest = (t.slice(0, m.index) + t.slice(m.index + cand.length)).replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.!?;:])/g, '$1').trim();
            return { media, text: rest };
        }
    }
    return null;
}

const cspSources = () => HOSTS.map((h) => `https://${h}`);

module.exports = { parseMediaUrl, extractMedia, hostAllowed, cspSources, HOSTS, MAX_URL };
