'use strict';
// =================================================
// SOCKET.IO — koneksi hanya diterima dari browser yang punya sesi valid.
// Username socket SELALU berasal dari sesi, bukan dari event 'join' / field 'from' yang bisa dipalsukan.
// =================================================
const Message = require('./Message');
const Group = require('./Group');
const { authenticateToken } = require('./lib/auth');
const { parseCookies } = require('./lib/cookies');
const { config } = require('./lib/config');
const { isSameOrigin } = require('./lib/security');
const { sendMessage, MessageError } = require('./lib/messaging');
const { isBlockedBetween } = require('./lib/privacy');
const { parseGroupTarget, roomOf } = require('./lib/groups');

const VALID_REACTIONS = ['like', 'love', 'laugh', 'sad', 'angry', 'fire', 'skull'];

// Token bucket sederhana per socket: maksimal `limit` event per `windowMs`
function makeLimiter(limit, windowMs) {
    let count = 0;
    let resetAt = Date.now() + windowMs;
    return () => {
        const now = Date.now();
        if (now > resetAt) { count = 0; resetAt = now + windowMs; }
        count += 1;
        return count <= limit;
    };
}

// Putus semua koneksi milik user (kecuali sesi tertentu) — dipakai saat ganti password / logout
function disconnectUserSockets(io, username, exceptSidHash = null) {
    for (const socket of io.sockets.sockets.values()) {
        if (socket.data.username === username && socket.data.sidHash !== exceptSidHash) socket.disconnect(true);
    }
}

// Tolak handshake dari situs lain (cegah Cross-Site WebSocket Hijacking)
function allowRequest(req, callback) {
    if (!config.strictOriginCheck) return callback(null, true);
    const verdict = isSameOrigin(req);
    if (verdict === false) {
        console.warn(`[SECURITY] Socket ditolak (cek origin): origin=${req.headers.origin || '-'} host=${req.headers.host || '-'}`);
        return callback(null, false);
    }
    callback(null, true);
}

function attachSocket(io) {
    io.use(async (socket, next) => {
        try {
            const token = parseCookies(socket.handshake.headers.cookie)[config.cookieName];
            const auth = await authenticateToken(token);
            if (!auth) return next(new Error('AUTH_REQUIRED'));
            socket.data.username = auth.user.username;
            socket.data.sidHash = auth.session.tokenHash;
            next();
        } catch (err) {
            console.error('[SOCKET] Gagal autentikasi:', err);
            next(new Error('AUTH_ERROR'));
        }
    });

    io.on('connection', async (socket) => {
        const me = socket.data.username;
        socket.join(me);
        socket.join('sid:' + socket.data.sidHash);
        // masuk ke room semua grup yang kuikuti (daftar anggota dari database, bukan dari client)
        try {
            const groups = await Group.find({ 'members.username': me }).select('_id').lean();
            groups.forEach((g) => socket.join(roomOf(g._id)));
        } catch (err) { console.error('[SOCKET] Gagal gabung room grup:', err); }

        const canSend = makeLimiter(30, 10 * 1000);
        const canSignal = makeLimiter(60, 10 * 1000);

        // Client lama masih mengirim 'join' — diabaikan, room ditentukan dari sesi
        socket.on('join', () => {});

        socket.on('send_message', async (payload) => {
            try {
                if (!payload || typeof payload !== 'object') return;
                if (!canSend()) return socket.emit('message_error', { error: 'Terlalu cepat, pelan-pelan dulu.' });
                await sendMessage(io, me, {
                    to: payload.to, text: payload.text, imageUrl: payload.imageUrl, media: payload.media, replyTo: payload.replyTo
                });
            } catch (err) {
                if (err instanceof MessageError) return socket.emit('message_error', { error: err.message });
                console.error('[SOCKET] Gagal simpan pesan:', err);
            }
        });

        socket.on('message_read', async (payload) => {
            try {
                // grup: tandai dibaca lewat readBy, kabari anggota lain
                const gid = payload && typeof payload.group === 'string' ? payload.group : null;
                if (gid) {
                    if (!/^[a-f\d]{24}$/i.test(gid) || !socket.rooms.has(roomOf(gid))) return;
                    await Message.updateMany({ group: gid, readBy: { $ne: me } }, { $addToSet: { readBy: me } });
                    socket.to(roomOf(gid)).emit('group_read', { group: gid, by: me });
                    return;
                }
                const other = payload && payload.from; // pengirim pesan yang kubaca
                if (typeof other !== 'string' || !other) return;
                await Message.updateMany({ from: other, to: me, read: false }, { $set: { read: true, delivered: true } });
                io.to(other).emit('messages_read_by', { by: me });
            } catch (err) { console.error('[SOCKET] Gagal mark read:', err); }
        });

        const relay = (inEvent, outEvent) => socket.on(inEvent, async (payload) => {
            const to = payload && payload.to;
            if (typeof to !== 'string' || !to || to === me || !canSignal()) return;
            const gid = parseGroupTarget(to);
            if (gid) { // grup: hanya anggota (punya room) yang boleh, relay ke anggota lain
                if (!socket.rooms.has(roomOf(gid))) return;
                return socket.to(roomOf(gid)).emit(outEvent, { from: me, group: gid });
            }
            if (await isBlockedBetween(me, to)) return;
            io.to(to).emit(outEvent, { from: me });
        });
        relay('typing', 'user_typing');
        relay('stop_typing', 'user_stop_typing');

        socket.on('react_message', async (payload) => {
            try {
                if (!payload || typeof payload.msgId !== 'string' || !/^[a-f\d]{24}$/i.test(payload.msgId)) return;
                const reactionType = payload.reactionType;
                if (!VALID_REACTIONS.includes(reactionType)) return;
                if (!canSignal()) return;

                const msg = await Message.findById(payload.msgId);
                // hanya peserta percakapan yang boleh bereaksi
                if (!msg) return;
                const gid = msg.group || null;
                if (gid ? !socket.rooms.has(roomOf(gid)) : (msg.from !== me && msg.to !== me)) return;
                if (msg.system) return;
                if (!msg.reactions) msg.reactions = [];
                const idx = msg.reactions.findIndex((r) => r.username === me);
                if (idx !== -1) {
                    if (msg.reactions[idx].type === reactionType) msg.reactions.splice(idx, 1);
                    else msg.reactions[idx].type = reactionType;
                } else {
                    msg.reactions.push({ username: me, type: reactionType });
                }
                await msg.save();
                const out = { msgId: payload.msgId, reactions: msg.reactions };
                if (gid) return io.to(roomOf(gid)).emit('message_reacted', out);
                io.to(msg.from).emit('message_reacted', out);
                io.to(msg.to).emit('message_reacted', out);
            } catch (err) { console.error('[SOCKET] Gagal react pesan:', err); }
        });
    });
}

module.exports = { attachSocket, allowRequest, disconnectUserSockets };
