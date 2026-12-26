'use strict';
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const { sameOriginGuard, isSameOrigin, hasOperatorKey, rejectOperators, buildCsp, securityHeaders } = require('../lib/security');

function run(guard, req) {
    let status = 200; let nexted = false; let body;
    const res = { status(s) { status = s; return this; }, json(b) { body = b; return this; } };
    guard({ path: '/api/x', ...req }, res, () => { nexted = true; });
    return { status, nexted, body };
}
const post = (headers) => ({ method: 'POST', headers });

test('CSRF guard: POST dari situs lain ditolak', () => {
    const r = run(sameOriginGuard, post({ origin: 'https://evil.example', host: 'medi.hf.space' }));
    assert.equal(r.nexted, false);
    assert.equal(r.status, 403);
});

test('CSRF guard: origin sama diterima (juga lewat x-forwarded-host)', () => {
    assert.ok(run(sameOriginGuard, post({ origin: 'https://medi.hf.space', host: 'medi.hf.space' })).nexted);
    assert.ok(run(sameOriginGuard, post({ origin: 'https://medi.hf.space', host: 'internal:7860', 'x-forwarded-host': 'medi.hf.space' })).nexted);
});

test('CSRF guard: Origin "null" (iframe sandbox) ditolak', () => {
    assert.equal(run(sameOriginGuard, post({ origin: 'null', host: 'medi.hf.space' })).nexted, false);
});

test('CSRF guard: tanpa Origin -> pakai Sec-Fetch-Site', () => {
    assert.equal(run(sameOriginGuard, post({ host: 'm', 'sec-fetch-site': 'cross-site' })).nexted, false);
    assert.equal(run(sameOriginGuard, post({ host: 'm', 'sec-fetch-site': 'same-site' })).nexted, false);
    assert.ok(run(sameOriginGuard, post({ host: 'm', 'sec-fetch-site': 'same-origin' })).nexted);
    assert.ok(run(sameOriginGuard, post({ host: 'm' })).nexted, 'curl / klien non-browser');
});

test('CSRF guard: GET tidak dicek, host mirip tidak lolos', () => {
    assert.ok(run(sameOriginGuard, { method: 'GET', headers: { origin: 'https://evil.example', host: 'm' } }).nexted);
    assert.equal(run(sameOriginGuard, post({ origin: 'https://medi.hf.space.evil.com', host: 'medi.hf.space' })).nexted, false);
    assert.equal(run(sameOriginGuard, post({ origin: 'https://evilmedi.hf.space', host: 'medi.hf.space' })).nexted, false);
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
        assert.equal(run(sameOriginGuard, { method, headers: { origin: 'https://evil.example', host: 'm' } }).nexted, false, method);
    }
});

test('isSameOrigin: null kalau tidak ada header Origin', () => {
    assert.equal(isSameOrigin({ headers: { host: 'm' } }), null);
    assert.equal(isSameOrigin({ headers: { origin: 'bukan url', host: 'm' } }), false);
});

test('operator Mongo di input ditolak', () => {
    assert.ok(hasOperatorKey({ username: { $ne: null } }));
    assert.ok(hasOperatorKey({ a: [{ b: { $gt: '' } }] }));
    assert.ok(hasOperatorKey({ 'a.b': 1 }));
    assert.ok(!hasOperatorKey({ username: 'budi', text: 'harga $5' }));
    assert.ok(!hasOperatorKey(null) && !hasOperatorKey('str'));
    let status = 200; let nexted = false;
    const res = { status(s) { status = s; return this; }, json() { return this; } };
    rejectOperators({ body: { password: { $gt: '' } }, query: {} }, res, () => { nexted = true; });
    assert.equal(status, 400); assert.equal(nexted, false);
    rejectOperators({ body: { a: 1 }, query: { q: 'x' } }, res, () => { nexted = true; });
    assert.ok(nexted);
});

test('CSP & header keamanan', () => {
    const csp = buildCsp();
    for (const d of ["object-src 'none'", "base-uri 'self'", "form-action 'self'", 'frame-ancestors']) assert.ok(csp.includes(d), d);
    assert.ok(!csp.includes('*.cloudinary') && csp.includes('https://res.cloudinary.com'));
    const headers = {};
    const res = { setHeader: (k, val) => { headers[k] = val; }, removeHeader() {} };
    securityHeaders()({ secure: true }, res, () => {});
    assert.equal(headers['X-Content-Type-Options'], 'nosniff');
    assert.ok(headers['Strict-Transport-Security']);
    assert.ok(headers['Content-Security-Policy']);
});
