'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseManaged, managedUrls, cleanupMedia } = require('../lib/media');
const { sweepOnce, dropLegacyTtlIndex, storyCutoff, DAY_MS } = require('../lib/story-sweeper');

const C = 'demo';
const U = (n) => `https://res.cloudinary.com/${C}/image/upload/v1700000000/medi-uploads/${n}.jpg`;

test('parseManaged: hanya file kita di folder medi-uploads', () => {
    assert.deepEqual(parseManaged(U('abc'), C), { publicId: 'medi-uploads/abc', resourceType: 'image' });
    assert.deepEqual(parseManaged(`https://res.cloudinary.com/${C}/image/upload/w_100,c_fill/v1/medi-uploads/x.png?a=1`, C), { publicId: 'medi-uploads/x', resourceType: 'image' });
    assert.deepEqual(parseManaged(`https://res.cloudinary.com/${C}/video/upload/medi-uploads/v.mp4`, C), { publicId: 'medi-uploads/v', resourceType: 'video' });
    for (const bad of [
        `https://res.cloudinary.com/other/image/upload/v1/medi-uploads/a.jpg`,        // akun lain
        `https://res.cloudinary.com/${C}/image/upload/v1/folder-lain/a.jpg`,          // folder lain
        `https://evil.com/https://res.cloudinary.com/${C}/image/upload/medi-uploads/a.jpg`,
        `https://res.cloudinary.com/${C}/image/upload/v1/medi-uploads/../x.jpg`,
        `https://res.cloudinary.com/${C}/image/upload/v1/medi-uploads/a%2F..%2Fb.jpg`,
        `https://res.cloudinary.com/${C}/image/upload/v1/medi-uploads/a/b.jpg`,       // terlalu dalam
        '', null, undefined, 42, {}, '/uploads/local.png'
    ]) assert.equal(parseManaged(bad, C), null, String(bad));
    assert.equal(parseManaged(U('a'), ''), null);
});

test('managedUrls: unik & tanpa yang bukan milik kita', () => {
    assert.deepEqual(managedUrls([U('a'), U('a'), '', null, 'https://x.com/a.jpg', U('b')], C), [U('a'), U('b')]);
});

// model palsu: find(...).select(...).lean() -> data tetap
const model = (rows) => ({ find: () => ({ select: () => ({ lean: async () => rows }) }) });
const models = (o = {}) => ({ Post: model(o.posts || []), Story: model(o.stories || []), Message: model(o.messages || []), User: model(o.users || []) });

test('cleanupMedia: menghapus yang tak dipakai, menahan yang masih dipakai dokumen lain', async () => {
    const destroyed = [];
    const r = await cleanupMedia([U('a'), U('b'), U('c'), U('d'), U('e')], {
        cloudName: C, destroy: async (id, type) => { destroyed.push(id + ':' + type); },
        models: models({
            posts: [{ images: [U('a')] }],                                  // masih dipakai post lain
            users: [{ profilePic: U('b') }],                                 // dipakai sebagai foto profil
            messages: [{ replyTo: { imageUrl: U('c') } }]                    // dikutip di balasan chat
        })
    });
    assert.deepEqual(destroyed.sort(), ['medi-uploads/d:image', 'medi-uploads/e:image']);
    assert.deepEqual(r, { deleted: 2, kept: 3, failed: 0 });
});

test('cleanupMedia: gagal hapus satu file tidak menghentikan yang lain; tidak melempar', async () => {
    const quiet = { error() {}, log() {} };
    const r = await cleanupMedia([U('a'), U('b')], { cloudName: C, log: quiet, models: models(), destroy: async (id) => { if (id.endsWith('a')) throw new Error('boom'); } });
    assert.deepEqual(r, { deleted: 1, kept: 0, failed: 1 });
});

test('cleanupMedia: cek referensi gagal -> tidak ada yang dihapus (fail-safe)', async () => {
    let called = 0;
    const bad = { find: () => { throw new Error('db down'); } };
    const r = await cleanupMedia([U('a')], { cloudName: C, log: { error() {} }, models: { Post: bad, Story: bad, Message: bad, User: bad }, destroy: async () => { called++; } });
    assert.equal(called, 0); assert.equal(r.failed, 1);
});

test('cleanupMedia: enabled=false & URL bukan milik kita -> tidak memanggil apa pun', async () => {
    let called = 0; const destroy = async () => { called++; };
    await cleanupMedia([U('a')], { cloudName: C, models: models(), destroy, enabled: false });
    await cleanupMedia(['https://x.com/a.jpg', '', null], { cloudName: C, models: models(), destroy });
    assert.equal(called, 0);
});

test('sweepOnce: hapus story >24 jam + jadwalkan pembersihan foto', async () => {
    const now = Date.parse('2026-12-10T00:00:00Z');
    const old = [{ _id: 1, imageUrl: U('s1') }, { _id: 2, imageUrl: '' }];
    let q, del, sched;
    const Story = {
        find: (f) => { q = f; return { select: () => ({ limit: () => ({ lean: async () => old }) }) }; },
        deleteMany: async (f) => { del = f; }
    };
    const n = await sweepOnce(Story, (u) => { sched = u; }, { now });
    assert.equal(n, 2);
    assert.equal(+q.createdAt.$lt, now - DAY_MS);
    assert.deepEqual(del, { _id: { $in: [1, 2] } });
    assert.deepEqual(sched, [U('s1'), '']);
    assert.equal(+storyCutoff(now), now - DAY_MS);
    const none = await sweepOnce({ find: () => ({ select: () => ({ limit: () => ({ lean: async () => [] }) }) }), deleteMany: async () => { throw new Error('x'); } }, () => { throw new Error('x'); });
    assert.equal(none, 0);
});

test('dropLegacyTtlIndex: hanya TTL pada createdAt yang dilepas; idempoten', async () => {
    const dropped = [];
    const mk = (ix) => ({ collection: { indexes: async () => ix, dropIndex: async (n) => { dropped.push(n); } } });
    assert.equal(await dropLegacyTtlIndex(mk([
        { name: '_id_', key: { _id: 1 } },
        { name: 'createdAt_1', key: { createdAt: 1 }, expireAfterSeconds: 86400 },
        { name: 'username_1_createdAt_-1', key: { username: 1, createdAt: -1 } }
    ])), true);
    assert.deepEqual(dropped, ['createdAt_1']);
    assert.equal(await dropLegacyTtlIndex(mk([{ name: 'createdAt_1', key: { createdAt: 1 } }])), false);
    const ns = { collection: { indexes: async () => { const e = new Error('ns'); e.codeName = 'NamespaceNotFound'; throw e; } } };
    assert.equal(await dropLegacyTtlIndex(ns), false);
});
