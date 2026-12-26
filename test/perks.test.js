'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { canUploadBanner } = require('../lib/perks');
const { publicUser } = require('../lib/serialize');

test('perks: banner sekarang terbuka untuk semua akun (gerbang email dipasang nanti di satu tempat)', () => {
    assert.equal(canUploadBanner({ username: 'a' }), true);
});

test('publicUser membawa banner & lokasi (kosong kalau belum diisi)', () => {
    assert.equal(publicUser({ username: 'a' }).banner, '');
    assert.equal(publicUser({ username: 'a' }).location, '');
    assert.equal(publicUser({ username: 'a', banner: 'https://x/y.jpg', location: 'Jakarta' }).banner, 'https://x/y.jpg');
});

test('banner & location ikut terbaca saat memuat profil (proyeksi field tidak boleh membuangnya)', () => {
    const fs = require('node:fs'), path = require('node:path');
    const auth = fs.readFileSync(path.join(__dirname, '..', 'lib', 'auth.js'), 'utf8');
    const priv = fs.readFileSync(path.join(__dirname, '..', 'lib', 'privacy.js'), 'utf8');
    const viewer = auth.match(/VIEWER_FIELDS = '([^']+)'/)[1].split(' ');
    assert.ok(viewer.includes('banner') && viewer.includes('location'), 'VIEWER_FIELDS (profil sendiri)');
    const sel = priv.match(/\.select\('(username profilePic[^']+)'\)/)[1].split(' ');
    assert.ok(sel.includes('banner') && sel.includes('location'), 'checkAccess select (profil orang lain)');
});
