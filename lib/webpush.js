'use strict';
// =================================================
// WEB PUSH tanpa dependency (hanya modul `crypto` bawaan Node).
//  - Enkripsi isi pesan: RFC 8291 (aes128gcm)
//  - Identitas server: VAPID (RFC 8292), JWT ES256
// Kunci VAPID: dari env VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY (opsional) atau dibuat otomatis sekali & disimpan di DB (ServerKey).
// Semua dependency (fetch, model) bisa di-inject supaya bisa diuji tanpa jaringan / MongoDB.
// =================================================
const crypto = require('crypto');

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s || ''), 'base64url');

// Hanya layanan push resmi browser yang boleh dihubungi (cegah SSRF lewat endpoint buatan penyerang).
const HOST_OK = [
    /^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/,
    /(^|\.)push\.services\.mozilla\.com$/,
    /(^|\.)push\.apple\.com$/,
    /(^|\.)notify\.windows\.com$/
];
function validEndpoint(ep) {
    if (typeof ep !== 'string' || ep.length > 700) return false;
    let u; try { u = new URL(ep); } catch (_) { return false; }
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return false;
    return HOST_OK.some((re) => re.test(u.hostname));
}
function validKeys(p256dh, auth) {
    const k = unb64u(p256dh), a = unb64u(auth);
    return k.length === 65 && k[0] === 4 && a.length === 16;
}

// ---------------- enkripsi RFC 8291 ----------------
// opts.salt / opts.ephemeral hanya untuk uji (vektor resmi RFC)
function encrypt(plaintext, p256dh, auth, opts = {}) {
    const uaPub = unb64u(p256dh), authSecret = unb64u(auth);
    const ecdh = crypto.createECDH('prime256v1');
    if (opts.ephemeral) ecdh.setPrivateKey(opts.ephemeral); else ecdh.generateKeys();
    const asPub = ecdh.getPublicKey();
    const shared = ecdh.computeSecret(uaPub);
    const salt = opts.salt || crypto.randomBytes(16);
    const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]);
    const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, keyInfo, 32));
    const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const data = Buffer.concat([Buffer.from(plaintext), Buffer.from([2])]);          // 0x02 = penanda record terakhir
    if (data.length > 3990) throw new Error('payload terlalu besar');
    const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
    const body = Buffer.concat([c.update(data), c.final(), c.getAuthTag()]);
    const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
    return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, body]);
}

// ---------------- VAPID ----------------
function publicJwkOf(pubBuf) { return { kty: 'EC', crv: 'P-256', x: b64u(pubBuf.subarray(1, 33)), y: b64u(pubBuf.subarray(33, 65)) }; }

function vapidSubject() {
    if (process.env.VAPID_SUBJECT) return process.env.VAPID_SUBJECT;
    if (process.env.SPACE_HOST) return 'https://' + process.env.SPACE_HOST;     // Hugging Face Spaces mengisinya otomatis
    return 'https://saturn24-medi.hf.space';
}

function jwtFor(endpoint, keys, now = Date.now()) {
    const aud = new URL(endpoint).origin;
    const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
    const claims = b64u(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: vapidSubject() }));
    const sig = crypto.sign('sha256', Buffer.from(head + '.' + claims), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' });
    return head + '.' + claims + '.' + b64u(sig);
}

function makeKeys() {
    const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
    return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
}
function loadKeys(pub, priv) {
    const pubBuf = unb64u(pub), d = unb64u(priv);
    if (pubBuf.length !== 65 || d.length !== 32) throw new Error('kunci VAPID tidak valid');
    const privateKey = crypto.createPrivateKey({ key: { ...publicJwkOf(pubBuf), d: b64u(d) }, format: 'jwk' });
    return { publicKey: b64u(pubBuf), privateKey };
}

const deps = {
    fetch: (...a) => fetch(...a),
    models: () => ({ PushSub: require('../PushSub'), ServerKey: require('../ServerKey') }),
    ready: () => require('mongoose').connection.readyState === 1
};

let keyPromise = null;
function getKeys() {
    if (keyPromise) return keyPromise;
    keyPromise = (async () => {
        if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) return loadKeys(process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
        const { ServerKey } = deps.models();
        let row = await ServerKey.findOne({ name: 'vapid' }).lean();
        if (!row) {
            const fresh = makeKeys();
            await ServerKey.updateOne({ name: 'vapid' }, { $setOnInsert: { name: 'vapid', data: fresh } }, { upsert: true });
            row = await ServerKey.findOne({ name: 'vapid' }).lean();      // kalau dua proses balapan, semua pakai yang tersimpan
        }
        return loadKeys(row.data.publicKey, row.data.privateKey);
    })();
    keyPromise.catch(() => { keyPromise = null; });
    return keyPromise;
}
async function publicKey() { return (await getKeys()).publicKey; }

// ---------------- kirim ----------------
// -> 'ok' | 'gone' | 'fail'
async function sendOne(sub, payload, { urgency = 'normal', ttl = 86400 } = {}) {
    if (!validEndpoint(sub.endpoint)) return 'gone';
    const keys = await getKeys();
    const body = encrypt(JSON.stringify(payload), sub.p256dh, sub.auth);
    const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 8000);
    try {
        const res = await deps.fetch(sub.endpoint, {
            method: 'POST', signal: ac.signal, body,
            headers: {
                'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', 'Content-Length': String(body.length),
                TTL: String(ttl), Urgency: urgency,
                Authorization: `vapid t=${jwtFor(sub.endpoint, keys)}, k=${keys.publicKey}`
            }
        });
        if (res.status >= 200 && res.status < 300) return 'ok';
        if (res.status === 404 || res.status === 410) return 'gone';
        if (res.status === 401 || res.status === 403) console.error('[PUSH] ditolak layanan push', res.status, '(kunci VAPID berubah?)');
        return 'fail';
    } catch (_) { return 'fail'; } finally { clearTimeout(timer); }
}

// Kirim ke semua perangkat milik user. Tidak pernah melempar error (aman dipanggil tanpa await).
async function sendToUser(username, payload, opts) {
    try {
        if (!deps.ready()) return { sent: 0 };
        const { PushSub } = deps.models();
        const subs = await PushSub.find({ username }).limit(10).lean();
        if (!subs.length) return { sent: 0 };
        const out = await Promise.all(subs.map((s) => sendOne(s, payload, opts).then((r) => [s, r])));
        const dead = out.filter(([, r]) => r === 'gone').map(([s]) => s._id);
        const ok = out.filter(([, r]) => r === 'ok').map(([s]) => s._id);
        const bad = out.filter(([, r]) => r === 'fail').map(([s]) => s._id);
        if (dead.length) await PushSub.deleteMany({ _id: { $in: dead } });
        if (ok.length) await PushSub.updateMany({ _id: { $in: ok } }, { $set: { fails: 0, lastSeenAt: new Date() } });
        if (bad.length) {
            await PushSub.updateMany({ _id: { $in: bad } }, { $inc: { fails: 1 } });
            await PushSub.deleteMany({ _id: { $in: bad }, fails: { $gte: 8 } });       // gagal terus-menerus: buang
        }
        return { sent: ok.length };
    } catch (e) { console.error('[PUSH]', e && e.message); return { sent: 0 }; }
}

// Isi notifikasi untuk layar kunci: ringkas & tanpa isi pesan pribadi
function payloadFor({ type, from, message, excerpt, postId, to }) {
    const clean = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
    let url = '/profile.html?user=' + encodeURIComponent(from || '');
    if (type === 'DM') url = '/chat.html?user=' + encodeURIComponent(from || '');
    else if (type === 'RELATION_REQUEST') url = '/settings.html#sec-hubungan';
    else if (postId && to) url = '/profile.html?user=' + encodeURIComponent(to) + '&post=' + encodeURIComponent(postId);
    const body = type === 'DM' ? '@' + from + ' mengirim pesan baru' : '@' + from + ' ' + clean(message, 90) + (excerpt ? ': ' + clean(excerpt, 80) : '');
    return { title: 'MEDI', body: clean(body, 200), url, tag: (type || 'N') + ':' + (from || ''), type: type || 'N' };
}

module.exports = { encrypt, validEndpoint, validKeys, jwtFor, makeKeys, loadKeys, publicKey, getKeys, sendOne, sendToUser, payloadFor, deps, b64u, unb64u, _reset() { keyPromise = null; } };
