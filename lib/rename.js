'use strict';
// =================================================
// GANTI USERNAME — semua data di Medi menunjuk ke user lewat USERNAME (bukan ID),
// jadi ganti nama = perbarui SEMUA tempat itu. Daftar operasi dibuat murni (buildRenameOps) supaya bisa diuji,
// lalu dijalankan dalam transaksi (kalau database mendukung) supaya tidak setengah jadi.
// =================================================

const arr = (path, key, oldName, newName) => ({
    // $set ke elemen array yang cocok. key = kata pengenal arrayFilter
    update: { $set: { [path]: newName } },
    options: { arrayFilters: [{ [key]: oldName }] }
});

// Daftar operasi, urutan penting: dokumen User sendiri paling awal (unique index jadi "kunci" nama baru)
function buildRenameOps(oldName, newName, now = new Date()) {
    const ops = [];
    const add = (model, filter, update, options = {}) => ops.push({ model, method: 'updateMany', filter, update, options });

    ops.push({
        model: 'User', method: 'updateOne', filter: { username: oldName },
        update: { $set: { username: newName, usernameChangedAt: now } }, options: {}
    });

    // --- User lain: daftar teman / mute / blokir / notifikasi ---
    for (const field of ['friends', 'muted', 'blocked']) {
        const a = arr(`${field}.$[e]`, 'e', oldName, newName);
        add('User', { [field]: oldName }, a.update, a.options);
    }
    add('User', { 'notifications.fromUser': oldName },
        { $set: { 'notifications.$[n].fromUser': newName } }, { arrayFilters: [{ 'n.fromUser': oldName }] });

    // --- Post, komentar, balasan ---
    add('Post', { username: oldName }, { $set: { username: newName } });
    for (const field of ['likes', 'views']) {
        const a = arr(`${field}.$[e]`, 'e', oldName, newName);
        add('Post', { [field]: oldName }, a.update, a.options);
    }
    add('Post', { 'reactions.username': oldName },
        { $set: { 'reactions.$[r].username': newName } }, { arrayFilters: [{ 'r.username': oldName }] });
    add('Post', { 'reports.username': oldName },
        { $set: { 'reports.$[r].username': newName } }, { arrayFilters: [{ 'r.username': oldName }] });
    add('Post', { 'comments.username': oldName },
        { $set: { 'comments.$[c].username': newName } }, { arrayFilters: [{ 'c.username': oldName }] });
    add('Post', { 'comments.likes': oldName },
        { $set: { 'comments.$[].likes.$[l]': newName } }, { arrayFilters: [{ l: oldName }] });
    add('Post', { 'comments.reactions.username': oldName },
        { $set: { 'comments.$[].reactions.$[x].username': newName } }, { arrayFilters: [{ 'x.username': oldName }] });
    add('Post', { 'comments.replies.reactions.username': oldName },
        { $set: { 'comments.$[].replies.$[].reactions.$[x].username': newName } }, { arrayFilters: [{ 'x.username': oldName }] });
    add('Post', { 'comments.replies.username': oldName },
        { $set: { 'comments.$[].replies.$[r].username': newName } }, { arrayFilters: [{ 'r.username': oldName }] });
    add('Post', { 'comments.replies.likes': oldName },
        { $set: { 'comments.$[].replies.$[].likes.$[l]': newName } }, { arrayFilters: [{ l: oldName }] });

    // --- Repost ---
    add('Repost', { username: oldName }, { $set: { username: newName } });

    // --- Story ---
    add('Story', { username: oldName }, { $set: { username: newName } });
    for (const field of ['views', 'likes', 'replies']) {
        add('Story', { [`${field}.username`]: oldName },
            { $set: { [`${field}.$[x].username`]: newName } }, { arrayFilters: [{ 'x.username': oldName }] });
    }

    // --- BBC ---
    add('Bbc', { username: oldName }, { $set: { username: newName } });

    // --- Pesan ---
    add('Message', { from: oldName }, { $set: { from: newName } });
    add('Message', { to: oldName }, { $set: { to: newName } });
    add('Message', { deletedFor: oldName }, { $set: { 'deletedFor.$[e]': newName } }, { arrayFilters: [{ e: oldName }] });
    add('Message', { 'replyTo.from': oldName }, { $set: { 'replyTo.from': newName } });
    add('Message', { 'reactions.username': oldName },
        { $set: { 'reactions.$[r].username': newName } }, { arrayFilters: [{ 'r.username': oldName }] });

    add('Message', { readBy: oldName }, { $set: { 'readBy.$[e]': newName } }, { arrayFilters: [{ e: oldName }] });
    add('Message', { 'ref.owner': oldName }, { $set: { 'ref.owner': newName } });

    // --- Grup ---
    add('Group', { owner: oldName }, { $set: { owner: newName } });
    add('Group', { 'members.username': oldName },
        { $set: { 'members.$[m].username': newName } }, { arrayFilters: [{ 'm.username': oldName }] });
    add('Group', { mods: oldName }, { $set: { 'mods.$[e]': newName } }, { arrayFilters: [{ e: oldName }] });
    add('Group', { 'members.addedBy': oldName },
        { $set: { 'members.$[m].addedBy': newName } }, { arrayFilters: [{ 'm.addedBy': oldName }] });

    // --- Label hubungan ---
    add('Relationship', { a: oldName }, { $set: { a: newName } });
    add('Relationship', { b: oldName }, { $set: { b: newName } });

    // --- Sesi login tetap berlaku, hanya nama yang ikut ---
    add('Session', { username: oldName }, { $set: { username: newName } });
    return ops;
}

async function runOps(models, ops, session) {
    for (const op of ops) {
        const options = { ...op.options };
        if (session) options.session = session;
        await models[op.model][op.method](op.filter, op.update, options);
    }
}

const noTransactionSupport = (err) =>
    err && (err.code === 20 || /replica set|Transaction numbers/i.test(String(err.message)));

// mongoose: modul mongoose; models: { User, Post, Repost, Story, Bbc, Message, Group, Session, Relationship }
async function renameUser(mongoose, models, oldName, newName) {
    const ops = buildRenameOps(oldName, newName);
    const session = await mongoose.startSession();
    try {
        await session.withTransaction(() => runOps(models, ops, session));
    } catch (err) {
        if (!noTransactionSupport(err)) throw err;
        // Database standalone (mis. MongoDB lokal) tidak punya transaksi: jalankan biasa.
        await runOps(models, ops, null);
    } finally {
        session.endSession();
    }
}

module.exports = { buildRenameOps, renameUser, runOps };
