'use strict';
// =================================================
// MEDI LINK PREVIEW — mengambil judul/gambar/logo sebuah link untuk kartu pratinjau di post & DM.
// Server membuka halaman atas nama user, jadi SEMUA yang bisa dipakai menyerang jaringan internal ditutup (anti-SSRF):
//   - hanya http/https, port bawaan (80/443), tanpa user:pass@ di URL
//   - nama host dipetakan ke IP lewat `lookup` kustom; IP privat/loopback/link-local/metadata DITOLAK, dan koneksi memakai IP yang sama
//     yang sudah divalidasi (tidak ada celah DNS-rebinding)
//   - redirect diikuti manual (maks 3) dan tiap lompatan divalidasi ulang
//   - batas waktu, batas ukuran, hanya HTML / gambar raster (SVG ditolak)
// Gambar/logo tidak di-hotlink ke browser: disajikan lewat /api/link-preview/img (IP user tidak bocor ke situs lain, CSP tetap ketat).
// =================================================
const dns = require('dns');
const net = require('net');
const http = require('http');
const https = require('https');
const crypto = require('crypto');

const LIMITS = { HTML_BYTES: 512 * 1024, IMAGE_BYTES: 1.5 * 1024 * 1024, ICON_BYTES: 256 * 1024, TIMEOUT_MS: 5000, MAX_REDIRECTS: 3, MAX_URL: 2048 };
const UA = 'Mozilla/5.0 (compatible; MediLinkPreview/1.0; +https://saturn24-medi.hf.space)';
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif', 'image/avif', 'image/x-icon', 'image/vnd.microsoft.icon'];

// ---------- IP yang tidak boleh dijangkau ----------
const blocked = new net.BlockList();
[['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
    ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]
    .forEach(([a, p]) => blocked.addSubnet(a, p, 'ipv4'));
[['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['2001:db8::', 32], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2002::', 16]]
    .forEach(([a, p]) => blocked.addSubnet(a, p, 'ipv6'));

function isPublicIp(ip) {
    const fam = net.isIP(ip);
    if (!fam) return false;
    try { return !blocked.check(ip, fam === 4 ? 'ipv4' : 'ipv6'); } catch (_) { return false; }
}

// ---------- validasi URL ----------
function parseUrl(raw) {
    if (typeof raw !== 'string' || !raw || raw.length > LIMITS.MAX_URL) return null;
    let u;
    try { u = new URL(raw.trim()); } catch (_) { return null; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    const port = u.port || (u.protocol === 'https:' ? '443' : '80');
    if (port !== '80' && port !== '443') return null;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if (!h) return null;
    if (net.isIP(h)) { if (!isPublicIp(h)) return null; }
    else if (!h.includes('.') || /\.(local|localhost|internal|lan|home|corp|intranet|arpa)$/.test(h) || h === 'localhost') return null;
    u.hash = '';
    return u;
}

// lookup untuk http(s).request: hanya alamat publik yang boleh dipakai untuk menyambung
function safeLookup(hostname, options, cb) {
    if (typeof options === 'function') { cb = options; options = {}; }
    dns.lookup(hostname, { all: true, verbatim: true }, (err, addrs) => {
        if (err) return cb(err);
        const ok = (addrs || []).filter((a) => isPublicIp(a.address));
        if (!ok.length) { const e = new Error('Alamat tujuan tidak diizinkan'); e.code = 'EBLOCKED'; return cb(e); }
        if (options && options.all) return cb(null, ok);
        cb(null, ok[0].address, ok[0].family);
    });
}

// ---------- ambil satu resource dengan batas ukuran/waktu; mengikuti redirect dengan validasi ulang ----------
// -> { url, status, type, body:Buffer, truncated }  | melempar Error
async function fetchLimited(rawUrl, { maxBytes, accept, types, stopAt }) {
    let current = parseUrl(rawUrl);
    if (!current) throw Object.assign(new Error('URL tidak diizinkan'), { code: 'EBADURL' });
    for (let hop = 0; hop <= LIMITS.MAX_REDIRECTS; hop++) {
        const r = await once(current, { maxBytes, accept, types, stopAt });
        if (r.redirect) {
            const next = parseUrl(new URL(r.redirect, current).toString());
            if (!next) throw Object.assign(new Error('Redirect tidak diizinkan'), { code: 'EBADURL' });
            current = next; continue;
        }
        return { url: current.toString(), ...r };
    }
    throw Object.assign(new Error('Terlalu banyak redirect'), { code: 'EREDIRECTS' });
}

function once(u, { maxBytes, accept, types, stopAt }) {
    return new Promise((resolve, reject) => {
        const mod = u.protocol === 'https:' ? https : http;
        let done = false;
        const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); fn(v); };
        const req = mod.request({
            protocol: u.protocol, hostname: u.hostname.replace(/^\[|\]$/g, ''), port: u.port || undefined, path: u.pathname + u.search, method: 'GET', lookup: safeLookup,
            headers: { 'User-Agent': UA, Accept: accept, 'Accept-Encoding': 'identity', 'Accept-Language': 'id,en;q=0.8' }
        }, (res) => {
            const status = res.statusCode || 0;
            if (status >= 300 && status < 400 && res.headers.location) { res.resume(); return finish(resolve, { redirect: String(res.headers.location) }); }
            if (status < 200 || status >= 300) { res.resume(); return finish(reject, Object.assign(new Error('Status ' + status), { code: 'ESTATUS', status })); }
            const enc = String(res.headers['content-encoding'] || 'identity').toLowerCase();
            if (enc !== 'identity') { res.resume(); return finish(reject, Object.assign(new Error('Encoding tidak didukung'), { code: 'EENCODING' })); }
            const type = String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
            if (!types.some((t) => type === t || (t.endsWith('/*') && type.startsWith(t.slice(0, -1))))) { res.resume(); return finish(reject, Object.assign(new Error('Jenis konten tidak didukung'), { code: 'ETYPE' })); }
            const len = Number(res.headers['content-length']);
            if (Number.isFinite(len) && len > maxBytes && !stopAt) { res.resume(); return finish(reject, Object.assign(new Error('Terlalu besar'), { code: 'ESIZE' })); }
            const chunks = []; let size = 0, truncated = false;
            res.on('data', (c) => {
                size += c.length;
                if (size > maxBytes) {
                    if (stopAt) { truncated = true; chunks.push(c.subarray(0, c.length - (size - maxBytes))); res.destroy(); return finish(resolve, { status, type, body: Buffer.concat(chunks), truncated }); }
                    res.destroy(); return finish(reject, Object.assign(new Error('Terlalu besar'), { code: 'ESIZE' }));
                }
                chunks.push(c);
                if (stopAt && /<\/head\s*>/i.test(Buffer.concat(chunks.slice(-3)).toString('latin1'))) { truncated = true; res.destroy(); finish(resolve, { status, type, body: Buffer.concat(chunks), truncated }); }
            });
            res.on('end', () => finish(resolve, { status, type, body: Buffer.concat(chunks), truncated }));
            res.on('error', (e) => finish(reject, e));
            res.on('close', () => finish(resolve, { status, type, body: Buffer.concat(chunks), truncated }));
        });
        const timer = setTimeout(() => { req.destroy(Object.assign(new Error('Waktu habis'), { code: 'ETIMEOUT' })); }, LIMITS.TIMEOUT_MS);
        req.on('error', (e) => finish(reject, e));
        req.end();
    });
}

// ---------- baca metadata dari HTML ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities(s) {
    return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
        if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
        return ENT[e.toLowerCase()] !== undefined ? ENT[e.toLowerCase()] : m;
    });
}
const clean = (s, max) => decodeEntities(s || '').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function attrs(tag) {
    const out = {}; const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g; let m;
    while ((m = re.exec(tag))) { const k = m[1].toLowerCase(); if (!(k in out)) out[k] = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : (m[4] || ''); }
    return out;
}
function decodeBody(buf, contentType) {
    const head = buf.subarray(0, 2048).toString('latin1');
    const m = /charset\s*=\s*["']?([\w-]+)/i.exec(head) || /charset\s*=\s*["']?([\w-]+)/i.exec(contentType || '');
    try { return new TextDecoder((m && m[1]) || 'utf-8').decode(buf); } catch (_) { return buf.toString('utf8'); }
}
function absHttp(base, ref) {
    if (!ref) return '';
    try { const u = new URL(String(ref).trim(), base); return (u.protocol === 'http:' || u.protocol === 'https:') && u.toString().length <= LIMITS.MAX_URL ? u.toString() : ''; } catch (_) { return ''; }
}

function extractMeta(html, finalUrl) {
    const meta = {}; const links = []; let title = '';
    const headEnd = html.search(/<\/head\s*>/i);
    const head = headEnd > 0 ? html.slice(0, headEnd) : html.slice(0, 200000);
    const tags = head.match(/<(meta|link)\b[^>]*>/gi) || [];
    for (const t of tags) {
        const a = attrs(t.replace(/^<\w+/, ''));
        if (/^<meta/i.test(t)) { const k = (a.property || a.name || '').toLowerCase(); if (k && a.content !== undefined && !(k in meta)) meta[k] = a.content; }
        else if (a.rel && a.href) links.push(a);
    }
    const tm = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head); if (tm) title = tm[1];
    const pick = (...ks) => { for (const k of ks) if (meta[k]) return meta[k]; return ''; };
    const iconLink = links.find((l) => /(^|\s)(shortcut\s+)?icon(\s|$)/i.test(l.rel)) || links.find((l) => /apple-touch-icon/i.test(l.rel));
    const host = new URL(finalUrl).hostname.replace(/^www\./, '');
    return {
        title: clean(pick('og:title', 'twitter:title') || title, 140),
        description: clean(pick('og:description', 'twitter:description', 'description'), 240),
        siteName: clean(pick('og:site_name'), 60) || host,
        image: absHttp(finalUrl, pick('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src')),
        icon: absHttp(finalUrl, iconLink && iconLink.href) || absHttp(finalUrl, '/favicon.ico')
    };
}

const keyOf = (url) => crypto.createHash('sha1').update(url).digest('hex').slice(0, 24);
const isKey = (k) => typeof k === 'string' && /^[a-f0-9]{24}$/.test(k);

const deps = { fetchLimited };

// -> { ok:true, key, url, host, title, description, siteName, image, icon } ; ok:false bila halaman tidak bisa dibaca
// Hasil "gagal" tetap dikembalikan dengan host saja supaya kartu minimal bisa tampil.
async function buildPreview(rawUrl) {
    const u = parseUrl(rawUrl);
    if (!u) return { ok: false, error: 'bad_url' };
    const inputUrl = u.toString();
    const host = u.hostname.replace(/^www\./, '');
    const key = keyOf(inputUrl);
    try {
        const r = await deps.fetchLimited(inputUrl, { maxBytes: LIMITS.HTML_BYTES, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1', types: ['text/html', 'application/xhtml+xml'], stopAt: true });
        const m = extractMeta(decodeBody(r.body, r.type), r.url);
        return { ok: true, key, url: inputUrl, host, ...m, title: m.title || host, final: r.url };
    } catch (err) {
        return { ok: false, key, url: inputUrl, host, error: err && err.code ? String(err.code) : 'fail' };
    }
}

// Gambar/logo untuk disajikan ke browser. -> { type, body } atau melempar
async function fetchImage(url, kind) {
    const maxBytes = kind === 'icon' ? LIMITS.ICON_BYTES : LIMITS.IMAGE_BYTES;
    const r = await deps.fetchLimited(url, { maxBytes, accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/*;q=0.5', types: IMAGE_TYPES });
    return { type: r.type === 'image/jpg' ? 'image/jpeg' : r.type, body: r.body };
}

module.exports = { LIMITS, IMAGE_TYPES, isPublicIp, parseUrl, safeLookup, fetchLimited, extractMeta, buildPreview, fetchImage, keyOf, isKey, decodeEntities, deps };
