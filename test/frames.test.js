'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
require('./helpers/stubs');

const frames = require('../lib/frames');
const fake = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
const chain = (value) => { const p = Promise.resolve(value); ['select', 'lean', 'sort', 'limit'].forEach((m) => { p[m] = () => p; }); return p; };

test('katalog: id unik, huruf kecil pendek, none/line/dash gratis, hanya satu syarat admin', () => {
    const ids = frames.FRAMES.map((f) => f.id);
    assert.strictEqual(new Set(ids).size, ids.length);
    for (const id of ids) assert.match(id, /^[a-z]{3,10}$/);
    for (const id of ['none', 'line', 'dash']) assert.strictEqual(frames.getFrame(id).req.length, 0);
    assert.ok(frames.FRAMES.filter((f) => f.req.some((r) => r.kind === 'admin')).length === 1);
    assert.ok(frames.FRAMES.some((f) => f.animated) && frames.FRAMES.some((f) => !f.animated));
});

test('isFrameId menolak apa pun selain id katalog', () => {
    for (const bad of [undefined, null, 5, {}, [], '', 'NONE', 'x', '__proto__', 'constructor', 'toString', '<img>', 'line ', 'orbit\n']) assert.strictEqual(frames.isFrameId(bad), false, String(bad));
    assert.strictEqual(frames.isFrameId('orbit'), true);
});

test('unlock: batas tepat, tiap syarat, gabungan (legend) dan admin', () => {
    const s = { age: 0, friends: 0, posts: 0, videos: 0, likes: 0, admin: false };
    assert.ok(frames.isUnlocked('line', s));
    assert.ok(!frames.isUnlocked('orbit', { ...s, friends: 4 }));
    assert.ok(frames.isUnlocked('orbit', { ...s, friends: 5 }));
    assert.ok(!frames.isUnlocked('chrome', { ...s, age: 29 }) && frames.isUnlocked('chrome', { ...s, age: 30 }));
    assert.ok(frames.isUnlocked('rec', { ...s, videos: 1 }));
    assert.ok(frames.isUnlocked('sparkle', { ...s, likes: 100 }) && !frames.isUnlocked('sparkle', { ...s, likes: 99 }));
    assert.ok(!frames.isUnlocked('legend', { ...s, age: 999, friends: 99, posts: 24 }));
    assert.ok(frames.isUnlocked('legend', { ...s, age: 180, friends: 25, posts: 25 }));
    assert.ok(!frames.isUnlocked('staff', s) && frames.isUnlocked('staff', { ...s, admin: true }));
    assert.ok(!frames.isUnlocked('nope', s));
    assert.ok(!frames.isUnlocked('orbit', { ...s, friends: 'abc' }) && !frames.isUnlocked('orbit', { ...s, friends: NaN }));
});

test('catalogFor: progres tidak melebihi target dan memuat label', () => {
    const c = frames.catalogFor({ age: 500, friends: 2, posts: 0, videos: 0, likes: 0, admin: false });
    const leg = c.find((f) => f.id === 'legend');
    assert.strictEqual(leg.unlocked, false);
    assert.deepStrictEqual(leg.progress.map((p) => [p.kind, p.cur, p.need, p.done]), [['age', 180, 180, true], ['friends', 2, 25, false], ['posts', 0, 25, false]]);
    assert.ok(c.every((f) => typeof f.name === 'string' && typeof f.desc === 'string'));
});

// ---- route ----
const users = new Map();
let aggN = 0, postCount = 0, videoCount = 0, updates = [];
fake('User', {
    findOne: (f) => chain(users.get(f.username) ? { ...users.get(f.username) } : null),
    find: (f) => chain([...users.values()].filter((u) => f.username.$in.includes(u.username)).map((u) => ({ ...u }))),
    updateOne: async (f, u) => { updates.push([f, u]); Object.assign(users.get(f.username), u.$set); return {}; }
});
fake('Post', {
    countDocuments: async (f) => (f.hasVideo ? videoCount : postCount),
    aggregate: async () => (aggN ? [{ _id: null, n: aggN }] : [])
});
fake('lib/admin', { isAdmin: (u) => u === 'boss' });
fake('lib/auth', { requireAuth: function requireAuth() {} });
fake('lib/security', { limiters: new Proxy({}, { get: () => function lim() {} }) });
const router = require('../routes/frames');
const handler = (p, m = 'GET') => router.routes.find((r) => r.path === p && r.method === m).handlers.slice(-1)[0];
const mkRes = () => ({ code: 200, body: null, headers: {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, set(h, v) { this.headers[h] = v; return this; } });
const oid = (daysAgo) => ({ getTimestamp: () => new Date(Date.now() - daysAgo * 86400000) });

test('route: semua endpoint pakai requireAuth', () => {
    for (const r of router.routes) assert.ok(r.handlers.some((h) => h.name === 'requireAuth'), r.method + ' ' + r.path);
});

test('GET /frames/me: katalog + current + foto', async () => {
    users.set('ani', { _id: oid(40), username: 'ani', friends: ['a', 'b', 'c', 'd', 'e', 'f'], avatarFrame: 'orbit', profilePic: 'http://x/p.png' });
    postCount = 4; videoCount = 0; aggN = 25;
    const res = mkRes(); await handler('/frames/me')({ user: { username: 'ani' } }, res);
    assert.strictEqual(res.code, 200);
    assert.strictEqual(res.body.current, 'orbit');
    const u = (id) => res.body.frames.find((f) => f.id === id).unlocked;
    assert.ok(u('chrome') && u('orbit') && u('scan') && u('pulse'));
    assert.ok(!u('glitch') && !u('halo') && !u('staff') && !u('rec'));
    assert.strictEqual(res.headers['Cache-Control'], 'no-store');
});

test('GET /frames/me: nilai tersimpan yang tidak valid dibaca sebagai none', async () => {
    users.set('bad', { _id: oid(1), username: 'bad', friends: [], avatarFrame: '<script>' });
    const res = mkRes(); await handler('/frames/me')({ user: { username: 'bad' } }, res);
    assert.strictEqual(res.body.current, 'none');
});

test('PUT /frames/me: validasi id, syarat server, none selalu boleh', async () => {
    users.set('cio', { _id: oid(2), username: 'cio', friends: [], avatarFrame: 'none' });
    postCount = 0; videoCount = 0; aggN = 0; updates = [];
    const put = async (frame, who = 'cio') => { const res = mkRes(); await handler('/frames/me', 'PUT')({ user: { username: who }, body: { frame } }, res); return res; };
    for (const bad of [undefined, 5, '', 'hack', { $ne: 1 }, ['orbit']]) assert.strictEqual((await put(bad)).code, 400);
    assert.strictEqual((await put('orbit')).code, 403);
    assert.strictEqual((await put('legend')).code, 403);
    assert.strictEqual(updates.length, 0);
    const ok = await put('line');
    assert.strictEqual(ok.code, 200); assert.strictEqual(users.get('cio').avatarFrame, 'line');
    assert.strictEqual((await put('none')).code, 200); assert.strictEqual(users.get('cio').avatarFrame, 'none');
    users.set('boss', { _id: oid(1), username: 'boss', friends: [], avatarFrame: 'none' });
    assert.strictEqual((await put('staff', 'boss')).code, 200);
    assert.strictEqual((await put('staff', 'cio')).code, 403);
});

test('GET /frames/of: hanya id valid non-none, username difilter, maks 60', async () => {
    users.set('dd1', { _id: oid(1), username: 'dd1', avatarFrame: 'chrome' });
    users.set('dd2', { _id: oid(1), username: 'dd2', avatarFrame: 'none' });
    users.set('dd3', { _id: oid(1), username: 'dd3', avatarFrame: 'rusak' });
    const res = mkRes(); await handler('/frames/of')({ query: { users: 'dd1,dd2,dd3,xx,<b>,dd1, ' + 'z'.repeat(30) } }, res);
    assert.deepStrictEqual(res.body, { dd1: 'chrome' });
    const e1 = mkRes(); await handler('/frames/of')({ query: {} }, e1); assert.deepStrictEqual(e1.body, {});
    const e2 = mkRes(); await handler('/frames/of')({ query: { users: ['dd1'] } }, e2); assert.deepStrictEqual(e2.body, {});
    let seen = 0; const origFind = require('../User').find; require('../User').find = (f) => { seen = f.username.$in.length; return origFind(f); };
    const many = Array.from({ length: 100 }, (_, i) => 'user' + String(i).padStart(3, '0')).join(',');
    await handler('/frames/of')({ query: { users: many } }, mkRes()); assert.strictEqual(seen, 60);
});
