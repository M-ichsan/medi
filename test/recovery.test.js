'use strict';
const test = require('node:test');
const assert = require('node:assert');
const recovery = require('../lib/recovery');

test('generate: 8 kode unik, format XXXX-XXXX-XXXX-XXXX, tanpa karakter ambigu', () => {
    const { codes, records } = recovery.generate();
    assert.equal(codes.length, 8);
    assert.equal(new Set(codes).size, 8);
    for (const c of codes) assert.match(c, /^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){3}$/);
    assert.equal(records.length, 8);
    records.forEach((r, i) => {
        assert.match(r.hash, /^[a-f0-9]{64}$/);
        assert.equal(r.hash, recovery.hashCode(codes[i]));
        assert.equal(r.usedAt, null);
    });
});

test('hashCode: toleran huruf kecil/spasi/strip, tolak bentuk salah', () => {
    const code = recovery.generateCode();
    const h = recovery.hashCode(code);
    assert.equal(recovery.hashCode(code.toLowerCase()), h);
    assert.equal(recovery.hashCode(code.replace(/-/g, ' ')), h);
    assert.equal(recovery.hashCode(code.replace(/-/g, '')), h);
    for (const bad of ['', 'ABCD', 'ABCD-EFGH-IJKL-MNOP', code + 'A', null, undefined, 123, { a: 1 }]) {
        assert.equal(recovery.hashCode(bad), null, `harus null: ${JSON.stringify(bad)}`);
    }
});

test('kode berbeda -> hash berbeda', () => {
    assert.notEqual(recovery.hashCode(recovery.generateCode()), recovery.hashCode(recovery.generateCode()));
});
