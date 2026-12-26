'use strict';
const test = require('node:test');
const assert = require('node:assert');
const v = require('../lib/validate');

test('username: format & reserved', () => {
    assert.ok(v.validateUsername('budi_99').ok);
    assert.ok(v.validateUsername('a.b').ok);
    for (const bad of ['ab', 'a'.repeat(21), 'bud i', 'budi!', 'admin', 'Admin', 'null', '', '<script>', { $ne: 1 }, null, 42]) {
        assert.equal(v.validateUsername(bad).ok, false, `harus ditolak: ${JSON.stringify(bad)}`);
    }
});

test('password: aturan dasar', () => {
    assert.ok(v.validatePassword('kopiSusu2026', 'budi').ok);
    assert.equal(v.validatePassword('short1', 'budi').ok, false);
    assert.equal(v.validatePassword('password', 'budi').ok, false);
    assert.equal(v.validatePassword('12345678', 'budi').ok, false);
    assert.equal(v.validatePassword('aaaaaaaaaa', 'budi').ok, false);
    assert.equal(v.validatePassword('BudiBudi', 'budibudi').ok, false);
    assert.equal(v.validatePassword('x'.repeat(73), 'budi').ok, false);
    assert.equal(v.validatePassword('é'.repeat(37), 'budi').ok, false, 'batas 72 BYTE, bukan karakter');
    assert.equal(v.validatePassword({ $ne: '' }, 'budi').ok, false);
});

test('cleanText: trim, batas, tipe, karakter kontrol', () => {
    assert.equal(v.cleanText('  halo  ', { max: 10 }), 'halo');
    assert.equal(v.cleanText('x'.repeat(11), { max: 10 }), null);
    assert.equal(v.cleanText('', { min: 1, max: 10 }), null);
    assert.equal(v.cleanText('   ', { min: 1, max: 10 }), null);
    assert.equal(v.cleanText({ a: 1 }, { max: 10 }), null);
    assert.equal(v.cleanText('a\u0000b\u0007c', { max: 10 }), 'abc');
    assert.equal(v.cleanText('baris1\nbaris2', { max: 20 }), 'baris1\nbaris2');
});

test('escapeRegex: input user tidak bisa jadi regex', () => {
    const re = new RegExp(v.escapeRegex('(a+)+$'), 'i');
    assert.ok(re.test('xx(a+)+$xx'));
    assert.ok(!re.test('aaaa'));
});

test('isOwnImageUrl: hanya Cloudinary akun sendiri atau /uploads', () => {
    assert.ok(v.isOwnImageUrl('', 'mycloud'));
    assert.ok(v.isOwnImageUrl('https://res.cloudinary.com/mycloud/image/upload/a.jpg', 'mycloud'));
    assert.ok(v.isOwnImageUrl('/uploads/user-123', 'mycloud'));
    assert.equal(v.isOwnImageUrl('https://res.cloudinary.com/other/image/upload/a.jpg', 'mycloud'), false);
    assert.equal(v.isOwnImageUrl('https://evil.example/track.gif', 'mycloud'), false);
    assert.equal(v.isOwnImageUrl('javascript:alert(1)', 'mycloud'), false);
    assert.equal(v.isOwnImageUrl('/uploads/../../etc/passwd', 'mycloud'), false);
    assert.equal(v.isOwnImageUrl('https://res.cloudinary.com/mycloud/x', undefined), false);
});

test('clamp, token, hex, objectId', () => {
    assert.equal(v.clampNumber('999', 0, 100, 50), 100);
    assert.equal(v.clampNumber('abc', 0, 100, 50), 50);
    assert.equal(v.clampNumber('0', 0, 100, 50), 0, 'nol tidak berubah jadi default');
    assert.equal(v.clampInt('7.6', 1, 10, 5), 8);
    assert.ok(v.isToken('grd-bw') && !v.isToken('a b') && !v.isToken('x'.repeat(40)));
    assert.ok(v.isHexColor('#fff') && v.isHexColor('#ffcc00') && !v.isHexColor('red') && !v.isHexColor('url(x)'));
    assert.ok(v.isObjectIdString('507f1f77bcf86cd799439011') && !v.isObjectIdString('xyz') && !v.isObjectIdString({}));
});
