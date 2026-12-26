'use strict';
// GET dan tulis harus memakai penghitung TERPISAH (akun ramai memuat banyak data; GET tidak boleh kena batas tulis).
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const { methodAware } = require('../lib/security');

test('methodAware: GET/HEAD ke limiter baca, sisanya ke limiter tulis', () => {
    const hits = [];
    const w = () => hits.push('write');
    const r = () => hits.push('read');
    const mw = methodAware(w, r);
    for (const m of ['GET', 'HEAD']) mw({ method: m }, {}, null);
    for (const m of ['POST', 'PUT', 'DELETE', 'PATCH']) mw({ method: m }, {}, null);
    assert.deepEqual(hits, ['read', 'read', 'write', 'write', 'write', 'write']);
});
