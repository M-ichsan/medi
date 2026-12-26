'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseCookies, serializeCookie } = require('../lib/cookies');

test('parseCookies', () => {
    assert.deepEqual(parseCookies('a=1; b=hello%20world; c="q"'), { a: '1', b: 'hello world', c: 'q' });
    assert.deepEqual(parseCookies(undefined), {});
    assert.deepEqual(parseCookies('broken; x=1'), { x: '1' });
    assert.equal(parseCookies('a=1; a=2').a, '1', 'cookie pertama menang');
    assert.doesNotThrow(() => parseCookies('a=%E0%A4%A'));
});

test('serializeCookie: atribut keamanan', () => {
    const c = serializeCookie('sid', 'tok', { httpOnly: true, secure: true, sameSite: 'Lax', maxAgeSeconds: 60 });
    assert.match(c, /^sid=tok; Path=\//);
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Max-Age=60']) assert.ok(c.includes(part), part);
    assert.ok(serializeCookie('s', 'v', { partitioned: true }).includes('Partitioned'));
    assert.ok(serializeCookie('s', 'v', { maxAgeSeconds: 0 }).includes('Max-Age=0'));
});
