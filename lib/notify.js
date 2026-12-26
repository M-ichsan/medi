'use strict';
const mongoose = require('mongoose');
const User = require('../User');
const { allowsNotification } = require('./settings');
const { avatarOf } = require('./avatar');
const webpush = require('./webpush');

const MAX_NOTIFICATIONS = 300; // notifikasi lama otomatis terbuang, biar dokumen User tidak membengkak

// Simpan notifikasi ke penerima + kirim push real-time. Tidak mengirim ke diri sendiri.
//  message : teks TANPA "@user" di depan (UI menampilkan nama pengirim sendiri), mis. "menyukai postinganmu!"
//  excerpt : cuplikan isi (komentar / balasan) — opsional
//  reaction: jenis reaksi untuk tipe REACTION — opsional
//  icon    : NAMA ikon (heart, comment, reply, friend, repost, react, mail, image, group) — dipetakan ke SVG di klien
async function notify(io, { to, from, type, postId, message, push, icon, excerpt, reaction }) {
    if (!to || to === from) return;
    const recipient = await User.findOne({ username: to }).select('settings').lean();
    if (!recipient) return;
    const allowed = allowsNotification(recipient.settings, type);

    // Permintaan pertemanan SELALU disimpan (alur terima/ikuti balik bergantung padanya); pengaturan hanya mematikan toast-nya.
    // Tipe lain yang dimatikan user tidak disimpan sama sekali.
    if (!allowed && type !== 'FRIEND_REQUEST') return;
    const id = new mongoose.Types.ObjectId();
    const entry = { _id: id, fromUser: from, type, message };
    if (postId) entry.postId = String(postId);
    if (excerpt) entry.excerpt = String(excerpt).slice(0, 160);
    if (reaction) entry.reaction = String(reaction).slice(0, 12);
    await User.updateOne({ username: to }, { $push: { notifications: { $each: [entry], $slice: -MAX_NOTIFICATIONS } } });
    if (allowed) {
        const sender = await User.findOne({ username: from }).select('profilePic').lean();
        io.to(to).emit('push_notif', {
            id: String(id), type, fromUser: from, fromPic: avatarOf(sender && sender.profilePic),
            text: message, excerpt: entry.excerpt || '', reaction: entry.reaction || '', icon, postId: entry.postId || '',
            message: push || `@${from} ${message}`          // format lama, untuk klien yang belum diperbarui
        });
        // Web Push ke perangkat yang berlangganan (SW menyembunyikannya kalau aplikasi sedang dibuka & terlihat)
        webpush.sendToUser(to, webpush.payloadFor({ type, from, message, excerpt: entry.excerpt, postId: entry.postId, to })).catch(() => {});
    }
}

module.exports = { notify, MAX_NOTIFICATIONS };
