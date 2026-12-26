'use strict';
// Helper untuk daftar perangkat/sesi aktif: label dari User-Agent & IP yang disamarkan (murni, mudah dites).

function deviceLabel(ua) {
    const s = String(ua || '');
    if (!s) return 'Perangkat tidak dikenal';
    let browser = 'Browser';
    if (/Edg(e|A|iOS)?\//.test(s)) browser = 'Edge';
    else if (/OPR\/|Opera/.test(s)) browser = 'Opera';
    else if (/SamsungBrowser\//.test(s)) browser = 'Samsung Internet';
    else if (/Firefox\/|FxiOS\//.test(s)) browser = 'Firefox';
    else if (/Chrome\/|CriOS\//.test(s)) browser = 'Chrome';
    else if (/Safari\//.test(s)) browser = 'Safari';
    let os = '';
    if (/Windows/.test(s)) os = 'Windows';
    else if (/Android/.test(s)) os = 'Android';
    else if (/iPhone|iPad|iPod/.test(s)) os = 'iOS';
    else if (/Mac OS X|Macintosh/.test(s)) os = 'macOS';
    else if (/CrOS/.test(s)) os = 'ChromeOS';
    else if (/Linux/.test(s)) os = 'Linux';
    return os ? `${browser} · ${os}` : browser;
}

function maskIp(ip) {
    const s = String(ip || '').replace(/^::ffff:/, '');
    if (!s) return '';
    if (s.includes(':')) { // IPv6: tampilkan 2 blok pertama saja
        const parts = s.split(':').filter(Boolean);
        return parts.slice(0, 2).join(':') + ':…';
    }
    const p = s.split('.');
    return p.length === 4 ? `${p[0]}.${p[1]}.•.•` : '';
}

const SID_LEN = 16;
const shortId = (tokenHash) => String(tokenHash || '').slice(0, SID_LEN);
const isShortId = (v) => typeof v === 'string' && /^[a-f0-9]{16}$/.test(v);

module.exports = { deviceLabel, maskIp, shortId, isShortId, SID_LEN };
