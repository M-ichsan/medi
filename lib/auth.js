'use strict';
// =================================================
// AUTH MIDDLEWARE — identitas user SELALU diambil dari sesi di server,
// tidak pernah dari body/query/param yang bisa dipalsukan client.
// =================================================
const User = require('../User');
const sessions = require('./sessions');
const { config } = require('./config');
const { parseCookies } = require('./cookies');
const moderation = require('./moderation');

// Field yang dibutuhkan hampir semua endpoint (tanpa password / notifikasi / recovery code)
const VIEWER_FIELDS = 'username profilePic bio mood banner location friends blocked muted isPrivate settings moderation';

// Dipakai HTTP maupun Socket.io: token cookie -> { session, user, restricted } atau null.
// Akun yang sedang ditangguhkan/diblokir DITOLAK (null) kecuali pemanggil minta { includeRestricted: true }
// (requireAuth memakainya supaya bisa membalas 403 ACCOUNT_RESTRICTED dengan alasan, bukan 401 biasa).
async function authenticateToken(token, { includeRestricted = false } = {}) {
    const session = await sessions.findSession(token);
    if (!session) return null;
    const user = await User.findOne({ username: session.username }).select(VIEWER_FIELDS).lean();
    if (!user) {
        await sessions.destroyAllForUser(session.username); // akun sudah dihapus
        return null;
    }
    const restricted = moderation.isRestricted(user);
    if (restricted && !includeRestricted) return null;
    return { session, user, restricted };
}

function tokenFromRequest(req) {
    return parseCookies(req.headers.cookie)[config.cookieName];
}

async function requireAuth(req, res, next) {
    const token = tokenFromRequest(req);
    const auth = await authenticateToken(token, { includeRestricted: true });
    if (!auth) {
        return res.status(401).json({ error: 'Sesi berakhir, silakan login lagi.', code: 'AUTH_REQUIRED' });
    }
    if (auth.restricted) {
        return res.status(403).json({ error: moderation.restrictionMessage(auth.restricted), code: 'ACCOUNT_RESTRICTED' });
    }
    req.user = auth.user;
    req.sessionToken = token;
    req.sessionHash = auth.session.tokenHash;
    if (await sessions.touchSession(auth.session)) sessions.setSessionCookie(res, req, token);
    next();
}

module.exports = { requireAuth, authenticateToken, tokenFromRequest, VIEWER_FIELDS };
