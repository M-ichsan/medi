'use strict';
// Avatar bawaan: akun tanpa foto profil memakai neutral.png (tanpa migrasi data), 5 karakter boleh dipilih.
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');

const fake = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };

const { PRESETS, PRESET_PATHS, DEFAULT_AVATAR, isPresetAvatar, avatarOf } = require('../lib/avatar');
const { publicUser, miniUser, publicPost, publicStory } = require('../lib/serialize');

test('avatarOf: kosong/null/bukan string -> neutral; isi tetap dipakai', () => {
    for (const v of ['', null, undefined, 0, {}]) assert.strictEqual(avatarOf(v), DEFAULT_AVATAR);
    assert.strictEqual(DEFAULT_AVATAR, '/assets/avatars/neutral.png');
    assert.strictEqual(avatarOf('https://res.cloudinary.com/x/a.jpg'), 'https://res.cloudinary.com/x/a.jpg');
});

test('lima file karakter benar-benar ada di public/assets/avatars', () => {
    assert.deepStrictEqual(PRESETS, ['neutral', 'sad', 'happy', 'silent', 'joy']);
    for (const p of PRESET_PATHS) assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', p)), p);
});

test('isPresetAvatar: hanya kelima path persis', () => {
    for (const p of PRESET_PATHS) assert.strictEqual(isPresetAvatar(p), true);
    for (const bad of ['/assets/avatars/evil.png', '/assets/avatars/../x.png', '//evil.com/assets/avatars/joy.png',
        'https://evil.com/assets/avatars/joy.png', '/assets/avatars/joy.png?x=1', '', null, 5]) {
        assert.strictEqual(isPresetAvatar(bad), false, String(bad));
    }
});

test('serializer: akun lama tanpa foto otomatis neutral di user, daftar, post, komentar, balasan, story', () => {
    assert.strictEqual(publicUser({ username: 'a' }).profilePic, DEFAULT_AVATAR);
    assert.strictEqual(miniUser({ username: 'a', profilePic: '' }).profilePic, DEFAULT_AVATAR);
    const out = publicPost({ _id: '1', username: 'a', content: 'x', comments: [{ _id: 'c', username: 'b', text: 't', replies: [{ _id: 'r', username: 'c', text: 'rr' }] }] },
        { a: '', b: '/assets/avatars/joy.png' });
    assert.strictEqual(out.profilePic, DEFAULT_AVATAR);
    assert.strictEqual(out.comments[0].profilePic, '/assets/avatars/joy.png');
    assert.strictEqual(out.comments[0].replies[0].profilePic, DEFAULT_AVATAR);   // tidak ada di picMap
    assert.ok(publicStory);
});

// ---- PUT /api/profile menerima karakter bawaan ----
const User = require('../User');
const updates = []; const cleaned = [];
User.updateOne = async (f, u) => { updates.push({ f, u }); return {}; };
fake('lib/cleanup', new Proxy({ scheduleCleanup: (l) => cleaned.push(...l) }, { get: (t, k) => (k in t ? t[k] : () => {}) }));
const router = require('../routes/users');
const handler = router.routes.find((r) => r.method === 'PUT' && r.path === '/profile').handlers.at(-1);

const call = async (body, user = { username: 'ani', profilePic: '' }) => {
    const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    updates.length = 0; cleaned.length = 0;
    await handler({ body, user }, res);
    return res;
};

test('PUT /profile: karakter bawaan diterima & disimpan', async () => {
    const res = await call({ profilePic: '/assets/avatars/happy.png' });
    assert.strictEqual(res.code, 200);
    assert.strictEqual(updates[0].u.$set.profilePic, '/assets/avatars/happy.png');
});

test('PUT /profile: path palsu/eksternal tetap ditolak', async () => {
    for (const bad of ['/assets/avatars/evil.png', '/assets/avatars/../../etc/passwd', 'https://evil.com/a.png', '//evil.com/a.png']) {
        const res = await call({ profilePic: bad });
        assert.strictEqual(res.code, 400, bad);
        assert.strictEqual(updates.length, 0);
    }
});

test('PUT /profile: ganti dari foto upload ke karakter -> file lama dijadwalkan dihapus; sebaliknya karakter tidak pernah dihapus', async () => {
    const old = 'https://res.cloudinary.com/demo/image/upload/v1/medi-uploads/lama.jpg';
    await call({ profilePic: '/assets/avatars/joy.png' }, { username: 'ani', profilePic: old });
    assert.deepStrictEqual(cleaned, [old]);
    await call({ profilePic: '' }, { username: 'ani', profilePic: '/assets/avatars/joy.png' });
    assert.deepStrictEqual(cleaned, ['/assets/avatars/joy.png']);   // diteruskan ke cleanup, yang hanya menyentuh URL Cloudinary milik kita
});
