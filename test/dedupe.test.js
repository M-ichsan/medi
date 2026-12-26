'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { claim, _reset } = require('../lib/dedupe');

test('klik ganda identik hanya lolos sekali', () => {
    _reset();
    assert.strictEqual(claim(['post', 'ani', 'halo', 0], 1000), true);
    assert.strictEqual(claim(['post', 'ani', 'halo', 0], 1000), false);
    assert.strictEqual(claim(['post', 'ani', 'halo', 0], 1000), false);
});
test('beda user / beda isi / beda jenis tidak saling blokir', () => {
    _reset();
    assert.ok(claim(['post', 'ani', 'halo', 0]));
    assert.ok(claim(['post', 'budi', 'halo', 0]));
    assert.ok(claim(['post', 'ani', 'halo lagi', 0]));
    assert.ok(claim(['comment', 'ani', 'halo', 0]));
});
test('setelah jendela waktu lewat boleh kirim lagi', async () => {
    _reset();
    assert.ok(claim(['x'], 20));
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(claim(['x'], 20));
});
