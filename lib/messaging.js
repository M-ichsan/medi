'use strict';
// =================================================
// Logika kirim pesan yang dipakai bersama oleh HTTP (gambar, balasan story, bagikan post) dan Socket.io (teks).
// Pengirim SELALU berasal dari sesi, bukan dari data yang dikirim client.
// `opts.ref` (kartu story/post) hanya boleh diisi oleh kode server, tidak pernah diteruskan dari payload client.
// =================================================
const Message = require('../Message');
const User = require('../User');
const Group = require('../Group');
const { cleanText, isOwnImageUrl } = require('./validate');
const { isBlockedBetween } = require('./privacy');
const { resolveSettings } = require('./settings');
const { parseGroupTarget, roomOf, memberOf } = require('./groups');
const { sanitizeRef, sanitizeSticker } = require('./refs');
const { config } = require('./config');
const { parseMediaUrl, extractMedia } = require('./media-url');
const GifLibrary = require('../GifLibrary');
const { addToLibrary, isBlocked } = require('./gifs');
const { avatarOf } = require('./avatar');
const webpush = require('./webpush');
const dmcrypt = require('./dmcrypt');

class MessageError extends Error {
    constructor(message, status = 400) { super(message); this.status = status; }
}

function sanitizeReplyTo(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.msgId !== 'string') return null;
    const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : null);
    return {
        msgId: clip(raw.msgId, 40),
        from: clip(raw.from, 30),
        text: clip(raw.text, 200),
        imageUrl: isOwnImageUrl(raw.imageUrl, config.cloudName) && raw.imageUrl ? raw.imageUrl : null
    };
}

// Kartu rujukan: dibangun server dari data asli. Di sini hanya dirapikan panjangnya.

function parseContent(opts) {
    if (!dmcrypt.ready()) throw new MessageError('Keamanan pesan sedang disiapkan. Coba lagi sebentar.', 503);
    let text = opts.text === undefined || opts.text === '' ? '' : cleanText(opts.text, { max: 2000 });
    if (text === null) throw new MessageError('Pesan terlalu panjang!');
    const imageUrl = opts.imageUrl || '';
    if (imageUrl && !isOwnImageUrl(imageUrl, config.cloudName)) throw new MessageError('Gambar tidak valid!');
    // GIF/gambar dari link: eksplisit (pemilih GIF) atau link pertama yang ditempel di teks
    let media = null;
    if (opts.media) {
        media = parseMediaUrl(opts.media);
        if (!media) throw new MessageError('Link GIF/gambar tidak didukung.');
    } else if (!imageUrl && text) {
        const ex = extractMedia(text);
        if (ex) { media = ex.media; text = ex.text; }
    }
    if (media && imageUrl) throw new MessageError('Kirim satu gambar saja per pesan.');
    const ref = sanitizeRef(opts.ref);
    const sticker = sanitizeSticker(opts.sticker);
    if (!text && !imageUrl && !media && !ref && !sticker) throw new MessageError('Pesan kosong!');
    return { text, imageUrl, media, ref, sticker };
}

// GIF yang diblokir admin tidak boleh dikirim lagi; GIF yang dikirim ikut masuk perpustakaan Medi GIFs
async function checkMedia(media) {
    if (media && await isBlocked(GifLibrary, media.url)) throw new MessageError('GIF/gambar ini diblokir.');
}
const libraryHook = (media, username) => { if (media && media.kind === 'gif') addToLibrary(GifLibrary, media.url, username).catch(() => {}); };
const mediaLabel = (media) => (media && media.kind === 'gif' ? 'mengirim GIF' : 'mengirim gambar');

// opsi: { to, text, imageUrl, replyTo, ref, notifText }
async function sendMessage(io, fromUsername, opts) {
    const groupId = parseGroupTarget(opts.to);
    if (groupId) return sendGroupMessage(io, fromUsername, groupId, opts);

    const to = opts.to;
    if (typeof to !== 'string' || !to || to === fromUsername) throw new MessageError('Penerima tidak valid!');
    const { text, imageUrl, media, ref, sticker } = parseContent(opts);
    await checkMedia(media);

    const recipient = await User.findOne({ username: to }).select('username friends settings').lean();
    if (!recipient) throw new MessageError('User tidak ditemukan!', 404);
    if (await isBlockedBetween(fromUsername, to)) throw new MessageError('Pesan tidak bisa dikirim.', 403);
    const prefs = resolveSettings(recipient.settings);
    if (prefs.whoCanDm === 'friends' && !(recipient.friends || []).includes(fromUsername)) {
        throw new MessageError('User ini hanya menerima pesan dari teman.', 403);
    }

    const msgData = { from: fromUsername, to, text, delivered: false };
    if (imageUrl) msgData.imageUrl = imageUrl;
    if (media) msgData.media = media.url;
    if (ref) msgData.ref = ref;
    if (sticker) msgData.sticker = sticker;
    const replyTo = sanitizeReplyTo(opts.replyTo);
    if (replyTo) msgData.replyTo = replyTo;

    const msg = await new Message(msgData).save();
    libraryHook(media, fromUsername);

    const toRoom = io.sockets.adapter.rooms.get(to);
    if (toRoom && toRoom.size > 0) {
        await Message.findByIdAndUpdate(msg._id, { delivered: true });
        msg.delivered = true;
    }

    const msgObj = msg.toObject();
    io.to(to).emit('receive_message', msgObj);
    if (prefs.notifications.dm) {
        const sender = await User.findOne({ username: fromUsername }).select('profilePic').lean();
        io.to(to).emit('push_notif', {
            type: 'DM', fromUser: fromUsername, fromPic: avatarOf(sender && sender.profilePic),
            text: opts.notifText ? opts.notifText.replace(/^@\S+\s*/, '') : (imageUrl || media ? mediaLabel(media || { kind: 'image' }) : 'mengirim pesan baru'),
            excerpt: sticker ? '' : String(text || '').slice(0, 120),
            message: opts.notifText || `@${fromUsername} mengirim pesan baru!`,
            icon: imageUrl || media ? 'image' : 'mail'
        });
        // Web Push (layar kunci hanya "@x mengirim pesan baru": isi pesan tidak ikut dikirim)
        if (fromUsername !== to) webpush.sendToUser(to, webpush.payloadFor({ type: 'DM', from: fromUsername, to }), { urgency: 'high' }).catch(() => {});
    }
    if (fromUsername !== to) io.to(fromUsername).emit('receive_message', msgObj);
    io.to(fromUsername).emit('message_status', { msgId: msg._id, delivered: msg.delivered, read: msg.read });
    return msgObj;
}

async function sendGroupMessage(io, fromUsername, groupId, opts) {
    const { text, imageUrl, media, ref, sticker } = parseContent(opts);
    await checkMedia(media);
    const group = await Group.findById(groupId).lean();
    if (!group || !memberOf(group, fromUsername)) throw new MessageError('Kamu bukan anggota grup ini.', 403);

    const msgData = { from: fromUsername, to: 'g:' + groupId, group: String(groupId), text, readBy: [fromUsername], delivered: true };
    if (imageUrl) msgData.imageUrl = imageUrl;
    if (media) msgData.media = media.url;
    if (ref) msgData.ref = ref;
    if (sticker) msgData.sticker = sticker;
    const replyTo = sanitizeReplyTo(opts.replyTo);
    if (replyTo) msgData.replyTo = replyTo;

    const msg = await new Message(msgData).save();
    libraryHook(media, fromUsername);
    const msgObj = msg.toObject();
    io.to(roomOf(groupId)).emit('receive_message', msgObj);

    // pop-up untuk anggota lain (menghormati pengaturan notifikasi DM masing-masing)
    const others = group.members.map((m) => m.username).filter((u) => u !== fromUsername);
    const users = await User.find({ username: { $in: others } }).select('username settings').lean();
    const senderDoc = await User.findOne({ username: fromUsername }).select('profilePic').lean();
    users.forEach((u) => {
        if (!resolveSettings(u.settings).notifications.dm) return;
        io.to(u.username).emit('push_notif', {
            type: 'DM', fromUser: fromUsername, fromPic: avatarOf(senderDoc && senderDoc.profilePic),
            text: `di grup "${group.name}"${imageUrl || media ? ' ' + mediaLabel(media || { kind: 'image' }) : ''}`,
            excerpt: String(text || '').slice(0, 120),
            message: opts.notifText || `@${fromUsername} di grup "${group.name}"${imageUrl || media ? ' ' + mediaLabel(media || { kind: 'image' }) : ''}`,
            icon: 'group'
        });
    });
    return msgObj;
}

// Pesan sistem di grup ("@a menambahkan @b") — tampil di tengah, tidak bisa ditarik/dibalas
async function postSystemMessage(io, groupId, actor, text) {
    const msg = await new Message({
        from: actor, to: 'g:' + groupId, group: String(groupId), text, system: true, readBy: [actor], delivered: true
    }).save();
    const obj = msg.toObject();
    io.to(roomOf(groupId)).emit('receive_message', obj);
    return obj;
}

module.exports = { sendMessage, sendGroupMessage, postSystemMessage, MessageError, sanitizeRef };
