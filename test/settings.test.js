'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { resolveSettings, allowsNotification, buildSettingsUpdate, DEFAULTS } = require('../lib/settings');
const { buildRenameOps, renameUser } = require('../lib/rename');

test('resolveSettings: dokumen lama tanpa settings dapat default', () => {
    assert.deepEqual(resolveSettings(undefined), DEFAULTS);
    assert.deepEqual(resolveSettings(null), DEFAULTS);
    assert.deepEqual(resolveSettings({}), DEFAULTS);
});

test('resolveSettings: nilai rusak diabaikan, nilai sah dipakai', () => {
    const r = resolveSettings({ showOnline: 'no', whoCanDm: 'hacker', defaultStoryPrivacy: 'friends', notifications: { likes: false, dm: 'x' } });
    assert.equal(r.showOnline, true);
    assert.equal(r.whoCanDm, 'everyone');
    assert.equal(r.defaultStoryPrivacy, 'friends');
    assert.equal(r.notifications.likes, false);
    assert.equal(r.notifications.dm, true);
});

test('allowsNotification: memetakan tipe ke pengaturan', () => {
    const off = { notifications: { likes: false, comments: false, friends: false } };
    assert.equal(allowsNotification(off, 'LIKE'), false);
    assert.equal(allowsNotification(off, 'COMMENT'), false);
    assert.equal(allowsNotification(off, 'REPLY'), false);
    assert.equal(allowsNotification(off, 'FRIEND_ACCEPT'), false);
    assert.equal(allowsNotification(off, 'REACTION'), true);
    assert.equal(allowsNotification(off, 'TIPE_BARU'), true);
    assert.equal(allowsNotification(undefined, 'LIKE'), true);
});

test('buildSettingsUpdate: menerima field sah saja', () => {
    const r = buildSettingsUpdate({ isPrivate: true, settings: { whoCanDm: 'friends', notifications: { likes: false }, admin: true }, role: 'admin' });
    assert.deepEqual(r.set, { isPrivate: true, 'settings.whoCanDm': 'friends', 'settings.notifications.likes': false });
});

test('buildSettingsUpdate: menolak tipe salah / nilai di luar daftar / kosong', () => {
    for (const bad of [
        { isPrivate: 'true' }, { isPrivate: 1 },
        { settings: { showOnline: 'ya' } }, { settings: { whoCanDm: 'semua' } },
        { settings: { defaultStoryPrivacy: 'x' } }, { settings: { notifications: { dm: 'y' } } },
        { settings: [] }, { settings: 'x' }, { settings: { notifications: [] } },
        {}, null, undefined, { foo: 1 }
    ]) {
        assert.ok(buildSettingsUpdate(bad).error, JSON.stringify(bad));
    }
});

test('buildRenameOps: User sendiri pertama, semua arrayFilter konsisten dengan path', () => {
    const ops = buildRenameOps('lama', 'baru');
    assert.equal(ops[0].model, 'User');
    assert.equal(ops[0].method, 'updateOne');
    assert.equal(ops[0].update.$set.username, 'baru');
    assert.ok(ops[0].update.$set.usernameChangedAt instanceof Date);

    for (const op of ops) {
        const paths = Object.keys(op.update.$set);
        const used = new Set();
        for (const p of paths) for (const m of p.matchAll(/\$\[(\w+)\]/g)) used.add(m[1]);
        const declared = new Set();
        for (const f of op.options.arrayFilters || []) {
            for (const k of Object.keys(f)) declared.add(k.split('.')[0]);
        }
        assert.deepEqual([...used].sort(), [...declared].sort(), `${op.model} ${JSON.stringify(op.filter)}`);
        // tidak ada nilai selain nama baru yang ditulis (kecuali timestamp)
        for (const [k, val] of Object.entries(op.update.$set)) {
            assert.ok(val === 'baru' || val instanceof Date, k);
        }
        // nama lama hanya muncul sebagai nilai pencarian
        for (const f of op.options.arrayFilters || []) {
            assert.ok(Object.values(f).every((x) => x === 'lama'));
        }
    }
});

test('buildRenameOps: mencakup semua koleksi yang menyimpan username', () => {
    const ops = buildRenameOps('lama', 'baru');
    const models = new Set(ops.map((o) => o.model));
    for (const m of ['User', 'Post', 'Repost', 'Story', 'Bbc', 'Message', 'Group', 'Session', 'Relationship']) assert.ok(models.has(m), m);
    const f = (m) => ops.filter((o) => o.model === m).map((o) => Object.keys(o.filter)[0]);
    assert.ok(f('User').includes('friends') && f('User').includes('blocked') && f('User').includes('muted'));
    assert.ok(f('Message').includes('from') && f('Message').includes('to'));
    assert.ok(f('Message').includes('readBy') && f('Message').includes('ref.owner'));
    assert.ok(f('Group').includes('owner') && f('Group').includes('members.username') && f('Group').includes('members.addedBy'));
});

test('renameUser: fallback tanpa transaksi menjalankan semua operasi', async () => {
    const calls = [];
    const mk = (name) => new Proxy({}, { get: (_, method) => async (filter, update, options) => { calls.push([name, method]); } });
    const models = { User: mk('User'), Post: mk('Post'), Repost: mk('Repost'), Story: mk('Story'), Bbc: mk('Bbc'), Message: mk('Message'), Group: mk('Group'), Session: mk('Session'), Relationship: mk('Relationship') };
    const mongoose = {
        startSession: async () => ({
            withTransaction: async () => { const e = new Error('Transaction numbers are only allowed on a replica set member'); e.code = 20; throw e; },
            endSession() {}
        })
    };
    await renameUser(mongoose, models, 'lama', 'baru');
    assert.equal(calls.length, buildRenameOps('lama', 'baru').length);
});

test('renameUser: error lain dilempar ulang', async () => {
    const mongoose = { startSession: async () => ({ withTransaction: async () => { throw new Error('boom'); }, endSession() {} }) };
    await assert.rejects(() => renameUser(mongoose, {}, 'a', 'b'), /boom/);
});
