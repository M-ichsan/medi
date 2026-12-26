'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { groupTray } = require('../lib/stories');
const { publicStory } = require('../lib/serialize');

const T = (min) => new Date(Date.UTC(2026, 0, 1, 0, min)).toISOString();
const st = (username, min, extra = {}) => ({ _id: username + min, username, createdAt: T(min), seen: false, privacy: 'public', ...extra });

test('groupTray: milik sendiri dulu, lalu belum dilihat (terbaru dulu), lalu sudah dilihat', () => {
    const g = groupTray([
        st('seen1', 50, { seen: true }),
        st('lama', 10), st('baru', 40), st('me', 5, { seen: true })
    ], 'me');
    assert.deepEqual(g.map((x) => x.username), ['me', 'baru', 'lama', 'seen1']);
    assert.equal(g[0].hasUnseen, false);
    assert.equal(g[1].hasUnseen, true);
    assert.equal(g[3].hasUnseen, false);
});

test('groupTray: story satu orang urut lama -> baru, ring tetap menyala kalau ada yang belum dilihat', () => {
    const g = groupTray([st('a', 30), st('a', 10, { seen: true }), st('a', 20, { seen: true })], 'me', { a: 'pic.jpg' });
    assert.equal(g.length, 1);
    assert.deepEqual(g[0].stories.map((s) => s._id), ['a10', 'a20', 'a30']);
    assert.equal(g[0].hasUnseen, true);
    assert.equal(g[0].profilePic, 'pic.jpg');
});

test('groupTray: penanda ring "teman" hanya untuk story friends yang belum dilihat', () => {
    const g = groupTray([st('a', 1, { privacy: 'friends' }), st('b', 2, { privacy: 'friends', seen: true }), st('c', 3)], 'me');
    const by = Object.fromEntries(g.map((x) => [x.username, x]));
    assert.equal(by.a.hasFriendsOnly, true);
    assert.equal(by.b.hasFriendsOnly, false);
    assert.equal(by.c.hasFriendsOnly, false);
});

test('groupTray: kosong', () => assert.deepEqual(groupTray([], 'me'), []));

test('publicStory: seen/liked dihitung untuk pelihat, daftar penonton lain tidak bocor', () => {
    const s = {
        _id: '1', username: 'owner', imageUrl: 'u', createdAt: T(1), privacy: 'public',
        views: [{ username: 'x' }, { username: 'me' }], likes: [{ username: 'x' }],
        replies: [{ username: 'x', text: 'rahasia' }]
    };
    const asMe = publicStory(s, 'me');
    assert.equal(asMe.seen, true);
    assert.equal(asMe.liked, false);
    assert.equal(asMe.viewCount, 2);
    assert.deepEqual(asMe.views.map((v) => v.username), ['me']);
    assert.deepEqual(asMe.replies, []);

    const asOther = publicStory(s, 'zzz');
    assert.equal(asOther.seen, false);

    const asOwner = publicStory(s, 'owner');
    assert.equal(asOwner.seen, true);
    assert.equal(asOwner.views.length, 2);
    assert.equal(asOwner.replies.length, 1);
});

test('publicStory: tidak lagi membawa parameter gaya lama (posisi/skala gambar)', () => {
    const out = publicStory({ _id: '1', username: 'a', imageX: 99, imageScale: 3, bgType: 'x', views: [], likes: [] }, 'a');
    for (const k of ['imageX', 'imageScale', 'bgType', 'captionX']) assert.ok(!(k in out), k);
});
