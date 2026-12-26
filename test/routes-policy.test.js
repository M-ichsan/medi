'use strict';
// Uji statis: tidak boleh ada endpoint /api yang lupa dipasangi requireAuth.
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const { requireAuth } = require('../lib/auth');

const files = ['auth', 'users', 'posts', 'messages', 'stories', 'bbc', 'settings', 'groups', 'explore', 'gifs', 'links', 'frames', 'relations', 'push', 'admin'];
const routes = files.flatMap((f) => require(`../routes/${f}`).routes.map((r) => ({ ...r, file: f })));

// Satu-satunya endpoint yang boleh diakses tanpa sesi login
const PUBLIC = new Set(['POST /register', 'POST /login', 'POST /logout', 'POST /password/reset']);

test('ada route yang terdaftar', () => {
    assert.ok(routes.length > 60, `hanya ${routes.length} route terbaca`);
});

test('semua route kecuali daftar publik memakai requireAuth', () => {
    const unguarded = routes
        .filter((r) => !r.handlers.includes(requireAuth))
        .map((r) => `${r.method} ${r.path}`);
    assert.deepEqual(unguarded.sort(), [...PUBLIC].sort());
});

test('upload: requireAuth harus SEBELUM multer (jangan upload ke Cloudinary dulu baru cek login)', () => {
    const uploads = routes.filter((r) => ['/posts', '/upload', '/messages/image', '/stories'].includes(r.path) && r.method === 'POST');
    assert.equal(uploads.length, 4);
    for (const r of uploads) {
        const authIdx = r.handlers.indexOf(requireAuth);
        const multerIdx = r.handlers.findIndex((h) => h.name === 'multerSingle' || h.name === 'multerFields');
        assert.ok(authIdx >= 0 && multerIdx > authIdx, `${r.method} ${r.path}`);
    }
});

test('endpoint berbahaya lama sudah dihapus', () => {
    const paths = routes.map((r) => `${r.method} ${r.path}`);
    for (const gone of ['GET /fix-db', 'POST /admin/reset-lastonline']) assert.ok(!paths.includes(gone), gone);
});

test('tidak ada path duplikat (method + path)', () => {
    const seen = new Set();
    for (const r of routes) {
        const key = `${r.method} ${r.path}`;
        assert.ok(!seen.has(key), `duplikat: ${key}`);
        seen.add(key);
    }
});

test('semua route punya handler akhir berupa fungsi', () => {
    for (const r of routes) assert.equal(typeof r.handlers[r.handlers.length - 1], 'function', `${r.method} ${r.path}`);
});
