'use strict';
// =================================================
// MIGRASI OTOMATIS saat server start (aman dijalankan berkali-kali).
// 1. Password yang masih plaintext (akun lama yang belum pernah login sejak hashing dipasang) -> di-hash bcrypt.
// 2. TTL index lama Story.createdAt dilepas (diganti lib/story-sweeper.js).
// =================================================
const User = require('../User');
const { hashPassword } = require('./passwords');
const Story = require('../Story');
const { dropLegacyTtlIndex } = require('./story-sweeper');
const Post = require('../Post');
const { extractTags } = require('./hashtags');

async function hashLegacyPasswords() {
    const legacy = await User.find({ password: { $not: /^\$2[aby]\$/ } }).select('_id password').lean();
    if (!legacy.length) return 0;
    console.log(`[MIGRASI] ${legacy.length} akun dengan password plaintext, mulai di-hash...`);
    let done = 0;
    for (const u of legacy) {
        // updateOne bersyarat: kalau user sempat ganti password di tengah migrasi, tidak ditimpa
        const res = await User.updateOne({ _id: u._id, password: u.password }, { $set: { password: await hashPassword(u.password) } });
        if (res.modifiedCount) done += 1;
    }
    console.log(`[MIGRASI] Selesai: ${done} password di-hash.`);
    return done;
}

// 3. Post lama yang punya #hashtag di isinya tapi belum punya Post.tags -> isi tags (supaya muncul di explore/trending)
async function backfillPostTags() {
    const cursor = Post.find({ content: /#[a-zA-Z0-9_]/, 'tags.0': { $exists: false } }).select('_id content').lean().cursor();
    let ops = [];
    let done = 0;
    const flush = async () => {
        if (!ops.length) return;
        const r = await Post.bulkWrite(ops, { ordered: false });
        done += r.modifiedCount || 0;
        ops = [];
    };
    for await (const p of cursor) {
        const tags = extractTags(p.content);
        if (!tags.length) continue;
        ops.push({ updateOne: { filter: { _id: p._id }, update: { $set: { tags } } } });
        if (ops.length >= 500) await flush();
    }
    await flush();
    if (done) console.log(`[MIGRASI] ${done} post lama diberi tag hashtag.`);
    return done;
}

async function runMigrations() {
    try { await hashLegacyPasswords(); }
    catch (err) { console.error('[MIGRASI] Gagal:', err); }
    try { await backfillPostTags(); }
    catch (err) { console.error('[MIGRASI] Gagal mengisi tag post lama:', err); }
    // 2. TTL index lama pada Story.createdAt dilepas: penghapusan story 24 jam sekarang lewat lib/story-sweeper.js (foto ikut terhapus)
    try { if (await dropLegacyTtlIndex(Story)) console.log('[MIGRASI] TTL index Story dilepas (diganti sapuan berkala).'); }
    catch (err) { console.error('[MIGRASI] Gagal melepas TTL index Story:', err); }
}

module.exports = { runMigrations, hashLegacyPasswords, backfillPostTags };
