'use strict';
// =================================================
// SESSION — login lewat cookie httpOnly, disimpan di MongoDB (tahan restart server)
// Cookie berisi token acak 256-bit; database hanya menyimpan hash-nya.
// =================================================
const crypto = require('crypto');
const Session = require('../Session');
const { config } = require('./config');
const { serializeCookie } = require('./cookies');

const DAY_MS = 24 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 60 * 60 * 1000; // perpanjang sesi paling sering 1x per jam

const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
const newExpiry = () => new Date(Date.now() + config.sessionTtlDays * DAY_MS);

function cookieOptions(req) {
    const secure = Boolean(req && req.secure) || config.cookieSameSite === 'None';
    return {
        httpOnly: true,
        secure,
        sameSite: config.cookieSameSite,
        partitioned: config.cookieSameSite === 'None', // CHIPS: tetap jalan di iframe tanpa third-party cookie
        path: '/'
    };
}

function setSessionCookie(res, req, token) {
    res.append('Set-Cookie', serializeCookie(config.cookieName, token, {
        ...cookieOptions(req), maxAgeSeconds: config.sessionTtlDays * DAY_MS / 1000
    }));
}

function clearSessionCookie(res, req) {
    res.append('Set-Cookie', serializeCookie(config.cookieName, '', { ...cookieOptions(req), maxAgeSeconds: 0 }));
}

async function createSession(username, req) {
    const token = crypto.randomBytes(32).toString('base64url');
    await Session.create({
        tokenHash: hashToken(token),
        username,
        expiresAt: newExpiry(),
        ip: String((req && req.ip) || '').slice(0, 64),
        userAgent: String((req && req.get && req.get('user-agent')) || '').slice(0, 200)
    });

    // batasi jumlah perangkat: sesi paling lama dibuang kalau melebihi batas
    const all = await Session.find({ username }).sort({ createdAt: -1 }).select('_id').lean();
    if (all.length > config.maxSessionsPerUser) {
        await Session.deleteMany({ _id: { $in: all.slice(config.maxSessionsPerUser).map((s) => s._id) } });
    }
    return token;
}

// Mengembalikan dokumen sesi kalau token valid & belum kedaluwarsa, selain itu null.
async function findSession(token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    const session = await Session.findOne({ tokenHash: hashToken(token) }).lean();
    if (!session) return null;
    if (session.expiresAt <= new Date()) {
        await Session.deleteOne({ _id: session._id });
        return null;
    }
    return session;
}

// true kalau sesi baru saja diperpanjang (supaya cookie ikut diperbarui)
async function touchSession(session) {
    if (Date.now() - new Date(session.lastUsedAt).getTime() < TOUCH_INTERVAL_MS) return false;
    await Session.updateOne({ _id: session._id }, { $set: { lastUsedAt: new Date(), expiresAt: newExpiry() } });
    return true;
}

const destroyByToken = (token) =>
    typeof token === 'string' && token ? Session.deleteOne({ tokenHash: hashToken(token) }) : Promise.resolve();

// Hapus semua sesi user, kecuali satu (mis. perangkat yang sedang dipakai ganti password)
function destroyAllForUser(username, exceptTokenHash = null) {
    const filter = { username };
    if (exceptTokenHash) filter.tokenHash = { $ne: exceptTokenHash };
    return Session.deleteMany(filter);
}

module.exports = {
    hashToken, createSession, findSession, touchSession, destroyByToken, destroyAllForUser,
    setSessionCookie, clearSessionCookie
};
