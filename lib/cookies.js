'use strict';
// Parser/serializer cookie kecil (tanpa dependency tambahan).

function parseCookies(header) {
    const out = {};
    if (typeof header !== 'string' || !header) return out;
    for (const part of header.split(';')) {
        const idx = part.indexOf('=');
        if (idx < 0) continue;
        const key = part.slice(0, idx).trim();
        if (!key || key in out) continue; // cookie pertama menang
        let val = part.slice(idx + 1).trim();
        if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
        try { out[key] = decodeURIComponent(val); } catch (_) { out[key] = val; }
    }
    return out;
}

function serializeCookie(name, value, opts = {}) {
    const parts = [`${name}=${encodeURIComponent(value)}`];
    parts.push(`Path=${opts.path || '/'}`);
    if (opts.maxAgeSeconds !== undefined) {
        parts.push(`Max-Age=${Math.max(0, Math.floor(opts.maxAgeSeconds))}`);
        parts.push(`Expires=${new Date(Date.now() + opts.maxAgeSeconds * 1000).toUTCString()}`);
    }
    if (opts.httpOnly) parts.push('HttpOnly');
    if (opts.secure) parts.push('Secure');
    if (opts.sameSite) parts.push(`SameSite=${opts.sameSite}`);
    if (opts.partitioned) parts.push('Partitioned');
    return parts.join('; ');
}

module.exports = { parseCookies, serializeCookie };
