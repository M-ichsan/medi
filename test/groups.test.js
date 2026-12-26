'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseGroupTarget, groupTarget, roomOf, memberOf, roleOf, canManage, canKick, canSetMod, nextOwner, cleanMemberList } = require('../lib/groups');
const { sanitizeRef, sanitizeSticker, STICKERS } = require('../lib/refs');

const ID = 'a'.repeat(24);

test('parseGroupTarget: hanya format g:<24 hex>', () => {
    assert.equal(parseGroupTarget('g:' + ID), ID);
    assert.equal(parseGroupTarget(groupTarget(ID)), ID);
    for (const bad of ['g:123', 'G:' + 'z'.repeat(24), ID, 'budi', '', null, undefined, {}, ['g:' + ID], 'g:' + ID + 'x']) {
        assert.equal(parseGroupTarget(bad), null, String(bad));
    }
    assert.equal(roomOf(ID), 'grp:' + ID);
});

test('memberOf & nextOwner', () => {
    const g = { members: [
        { username: 'a', joinedAt: '2026-01-03' }, { username: 'b', joinedAt: '2026-01-01' }, { username: 'c', joinedAt: '2026-01-02' }
    ] };
    assert.equal(memberOf(g, 'b').username, 'b');
    assert.equal(memberOf(g, 'x'), null);
    assert.equal(nextOwner(g, 'b'), 'c');      // yang paling lama setelah b keluar
    assert.equal(nextOwner(g, 'a'), 'b');
    assert.equal(nextOwner({ members: [{ username: 'a', joinedAt: new Date() }] }, 'a'), null);
});

test('cleanMemberList: unik, hanya string, tanpa yang dikecualikan, dibatasi', () => {
    assert.deepEqual(cleanMemberList(['a', ' b ', 'a', 'me', 5, null, '', 'c'], ['me']), ['a', 'b', 'c']);
    assert.deepEqual(cleanMemberList('x'), []);
    assert.deepEqual(cleanMemberList({ 0: 'a' }), []);
    assert.equal(cleanMemberList(Array.from({ length: 500 }, (_, i) => 'u' + i)).length, 60);
    assert.deepEqual(cleanMemberList(['x'.repeat(65)]), []);
});

test('sanitizeRef: hanya story/post, panjang dibatasi', () => {
    assert.equal(sanitizeRef(null), null);
    assert.equal(sanitizeRef({ kind: 'evil', id: '1' }), null);
    const r = sanitizeRef({ kind: 'post', id: 'abc', owner: 'x'.repeat(100), imageUrl: 'https://res.cloudinary.com/a.jpg', text: 'y'.repeat(999), extra: 1 });
    assert.equal(r.kind, 'post');
    assert.equal(r.owner.length, 30);
    assert.equal(r.text.length, 160);
    assert.equal('extra' in r, false);
});

const G = { owner: 'adm', mods: ['mod1', 'mod2'], members: ['adm', 'mod1', 'mod2', 'u1', 'u2'].map((u, i) => ({ username: u, joinedAt: new Date(2026, 0, i + 1) })) };

test('roleOf & canManage', () => {
    assert.equal(roleOf(G, 'adm'), 'admin');
    assert.equal(roleOf(G, 'mod1'), 'mod');
    assert.equal(roleOf(G, 'u1'), 'member');
    assert.equal(roleOf(G, 'orang'), null);
    assert.equal(roleOf({ owner: 'adm', members: [{ username: 'adm' }] }, 'adm'), 'admin'); // grup lama tanpa mods
    assert.deepEqual(['adm', 'mod1', 'u1', 'x'].map((u) => canManage(G, u)), [true, true, false, false]);
});

test('canKick: admin semua, moderator hanya anggota biasa, anggota tidak bisa', () => {
    assert.equal(canKick(G, 'adm', 'mod1'), true);
    assert.equal(canKick(G, 'adm', 'u1'), true);
    assert.equal(canKick(G, 'adm', 'adm'), false);
    assert.equal(canKick(G, 'mod1', 'u1'), true);
    assert.equal(canKick(G, 'mod1', 'mod2'), false);   // sesama moderator
    assert.equal(canKick(G, 'mod1', 'adm'), false);    // admin
    assert.equal(canKick(G, 'u1', 'u2'), false);
    assert.equal(canKick(G, 'x', 'u1'), false);        // bukan anggota
    assert.equal(canKick(G, 'adm', 'x'), false);       // target bukan anggota
});

test('canSetMod: hanya admin, bukan untuk admin / non-anggota', () => {
    assert.equal(canSetMod(G, 'adm', 'u1'), true);
    assert.equal(canSetMod(G, 'adm', 'mod1'), true);
    assert.equal(canSetMod(G, 'adm', 'adm'), false);
    assert.equal(canSetMod(G, 'mod1', 'u1'), false);
    assert.equal(canSetMod(G, 'u1', 'u2'), false);
    assert.equal(canSetMod(G, 'adm', 'x'), false);
});

test('nextOwner mendahulukan moderator', () => {
    assert.equal(nextOwner(G, 'adm'), 'mod1');
    assert.equal(nextOwner({ owner: 'a', members: G.members, mods: [] }, 'adm'), 'mod1'); // paling lama setelah adm
    assert.equal(nextOwner({ owner: 'a', mods: [], members: [{ username: 'a', joinedAt: new Date() }] }, 'a'), null);
});

test('sanitizeSticker: hanya jenis reaksi bawaan Medi', () => {
    STICKERS.forEach((t) => assert.equal(sanitizeSticker(t), t));
    assert.equal(STICKERS.length, 7);
    for (const bad of ['', 'bogus', '../x', 'LIKE', null, undefined, 5, {}, ['like']]) assert.equal(sanitizeSticker(bad), null);
});
