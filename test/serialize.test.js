'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { postImages, publicPost, publicStory, publicUser, miniUser, collectUsernames } = require('../lib/serialize');

test('publicUser/miniUser: tidak pernah membawa password/notifikasi', () => {
    const doc = { username: 'a', password: '$2b$x', notifications: [{}], friends: ['b'], recoveryCodes: [{ hash: 'h' }], profilePic: 'p', bio: 'b' };
    for (const out of [publicUser(doc), miniUser(doc)]) {
        for (const secret of ['password', 'notifications', 'friends', 'recoveryCodes']) assert.ok(!(secret in out), secret);
    }
});

test('publicPost: buang reports & daftar viewer', () => {
    const p = {
        _id: '1', username: 'a', content: 'x', views: ['u1', 'u2'], reports: [{ username: 'pelapor', reason: 'r' }],
        comments: [{ _id: 'c', username: 'b', text: 't', replies: [{ _id: 'r', username: 'c', text: 'rr' }] }]
    };
    const out = publicPost(p, { a: 'picA', b: 'picB', c: 'picC' });
    assert.ok(!('reports' in out) && !('views' in out));
    assert.equal(out.viewCount, 2);
    assert.equal(out.profilePic, 'picA');
    assert.equal(out.comments[0].profilePic, 'picB');
    assert.equal(out.comments[0].replies[0].profilePic, 'picC');
});

test('collectUsernames', () => {
    const names = collectUsernames([{ username: 'a', comments: [{ username: 'b', replies: [{ username: 'c' }] }] }]);
    assert.deepEqual(names.sort(), ['a', 'b', 'c']);
});

test('publicStory: pemilik lihat semua, orang lain hanya miliknya sendiri', () => {
    const s = {
        _id: 's', username: 'owner', views: [{ username: 'x' }, { username: 'me' }],
        likes: [{ username: 'x' }], replies: [{ username: 'x', text: 'rahasia', isPrivate: true }]
    };
    const asOwner = publicStory(s, 'owner');
    assert.equal(asOwner.views.length, 2);
    assert.equal(asOwner.replies.length, 1);

    const asMe = publicStory(s, 'me');
    assert.deepEqual(asMe.views, [{ username: 'me' }]);
    assert.deepEqual(asMe.likes, []);
    assert.deepEqual(asMe.replies, []);
    assert.equal(asMe.viewCount, 2, 'jumlah tetap tampil');
    assert.equal(asMe.likeCount, 1);
    assert.ok(!JSON.stringify(asMe).includes('rahasia'));
});

test('postImages / publicPost: post lama (hanya imageUrl) tetap tampil sebagai 1 foto; post baru membawa semua foto', () => {
    assert.deepEqual(postImages({ imageUrl: '', images: [] }), []);
    assert.deepEqual(postImages({ imageUrl: 'u0' }), ['u0']);
    assert.deepEqual(postImages({ imageUrl: 'u1', images: ['u1', 'u2', '', 'u3'] }), ['u1', 'u2', 'u3']);
    const out = publicPost({ _id: '1', username: 'a', content: '', imageUrl: 'u1', images: ['u1', 'u2'], comments: [] }, {});
    assert.deepEqual(out.images, ['u1', 'u2']);
    assert.equal(out.imageUrl, 'u1');
    assert.deepEqual(publicPost({ _id: '2', username: 'a', content: 'x', imageUrl: 'old', comments: [] }, {}).images, ['old']);
});
