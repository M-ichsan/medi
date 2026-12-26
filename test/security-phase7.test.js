'use strict';
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');

const lockout = require('../lib/lockout');
const devices = require('../lib/devices');
const seclog = require('../lib/seclog');
const { isAdmin } = require('../lib/admin');
const core = require('../lib/backup-core');
const backup = require('../lib/backup');

test('lockSeconds: bertahap & makin lama', () => {
    assert.strictEqual(lockout.lockSeconds(1), 0);
    assert.strictEqual(lockout.lockSeconds(4), 0);
    assert.strictEqual(lockout.lockSeconds(5), 60);
    assert.strictEqual(lockout.lockSeconds(7), 300);
    assert.strictEqual(lockout.lockSeconds(9), 900);
    assert.strictEqual(lockout.lockSeconds(30), 3600);
});

test('isStale: >1 jam tanpa salah dianggap kedaluwarsa', () => {
    const now = Date.now();
    assert.strictEqual(lockout.isStale(null, now), true);
    assert.strictEqual(lockout.isStale(new Date(now - 30 * 60 * 1000), now), false);
    assert.strictEqual(lockout.isStale(new Date(now - 61 * 60 * 1000), now), true);
});

test('remainingMessage: detik & menit', () => {
    const now = 1_000_000;
    assert.match(lockout.remainingMessage(now + 30_000, now).error, /30 detik/);
    assert.match(lockout.remainingMessage(now + 10 * 60_000, now).error, /10 menit/);
});

test('ghost (username tidak ada) terkunci sama seperti akun nyata', () => {
    lockout._resetGhosts();
    const now = 5_000_000;
    let r;
    for (let i = 0; i < 4; i++) r = lockout.ghostFail('hantu', now);
    assert.strictEqual(r.lockUntil, null);
    assert.strictEqual(lockout.ghostLockUntil('hantu', now), null);
    r = lockout.ghostFail('hantu', now);
    assert.strictEqual(r.lockUntil, now + 60_000);
    assert.strictEqual(lockout.ghostLockUntil('hantu', now + 1000), now + 60_000);
    assert.strictEqual(lockout.ghostLockUntil('hantu', now + 61_000), null);
    // kedaluwarsa setelah 1 jam
    assert.strictEqual(lockout.ghostLockUntil('hantu', now + 2 * 3600_000), null);
    lockout._resetGhosts();
});

test('deviceLabel mengenali browser & OS umum', () => {
    assert.strictEqual(devices.deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'), 'Chrome · Windows');
    assert.strictEqual(devices.deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'), 'Safari · iOS');
    assert.strictEqual(devices.deviceLabel('Mozilla/5.0 (Linux; Android 13) Chrome/120.0 Mobile Safari/537.36 EdgA/120.0'), 'Edge · Android');
    assert.strictEqual(devices.deviceLabel(''), 'Perangkat tidak dikenal');
});

test('maskIp menyamarkan separuh alamat', () => {
    assert.strictEqual(devices.maskIp('203.0.113.77'), '203.0.•.•');
    assert.strictEqual(devices.maskIp('::ffff:10.1.2.3'), '10.1.•.•');
    assert.strictEqual(devices.maskIp('2001:db8:85a3::8a2e:370:7334'), '2001:db8:…');
    assert.strictEqual(devices.maskIp(''), '');
});

test('shortId / isShortId', () => {
    const h = 'a'.repeat(64);
    assert.strictEqual(devices.shortId(h).length, 16);
    assert.ok(devices.isShortId('0123456789abcdef'));
    assert.ok(!devices.isShortId('0123456789abcdeg'));
    assert.ok(!devices.isShortId('../etc'));
    assert.ok(!devices.isShortId({ $ne: 1 }));
});

test('isAdmin: hanya username yang ada di daftar (tak peduli huruf besar)', () => {
    assert.strictEqual(isAdmin('Budi', ['budi']), true);
    assert.strictEqual(isAdmin('andi', ['budi']), false);
    assert.strictEqual(isAdmin('', ['']), false);
    assert.strictEqual(isAdmin(undefined, ['budi']), false);
    assert.strictEqual(isAdmin({ $ne: 1 }, ['budi']), false);
    assert.strictEqual(isAdmin('budi', []), false);
});

test('seclog.entryFrom memotong field & mengambil data dari req', () => {
    const req = { ip: '1.2.3.4', get: () => 'UA/1' };
    const e = seclog.entryFrom('login_failed', { username: 'x'.repeat(200), req, detail: 'd'.repeat(1000) });
    assert.strictEqual(e.username.length, 64);
    assert.strictEqual(e.detail.length, 300);
    assert.strictEqual(e.ip, '1.2.3.4');
    assert.strictEqual(e.userAgent, 'UA/1');
    assert.doesNotThrow(() => seclog.record('x', undefined)); // tidak pernah melempar error
});

// ---------- cadangan ----------
const fakeEJSON = { serialize: (d) => JSON.parse(JSON.stringify(d)), deserialize: (d) => d };
function fakeDb(data) {
    const store = JSON.parse(JSON.stringify(data));
    return {
        store,
        listCollections: () => ({ toArray: async () => Object.keys(store).map((name) => ({ name })) }),
        collection: (name) => ({
            find: () => (async function* () { for (const d of store[name]) yield d; })(),
            countDocuments: async () => store[name].length,
            deleteMany: async () => { store[name] = []; },
            insertMany: async (docs) => { store[name].push(...docs); }
        })
    };
}

test('backup-core: dump lalu restore ke DB kosong, sessions tidak ikut', async () => {
    const src = fakeDb({ users: [{ _id: 1, username: 'a' }, { _id: 2, username: 'b' }], posts: [{ _id: 3, content: 'hai' }], sessions: [{ _id: 9, tokenHash: 'rahasia' }] });
    const lines = [];
    for await (const l of core.dumpLines(src, fakeEJSON)) lines.push(l);
    assert.strictEqual(lines.length, 3);
    assert.ok(!lines.join('').includes('rahasia'));

    const dst = fakeDb({ users: [], posts: [] });
    const counts = await core.restoreLines(dst, (async function* () { yield* lines; })(), fakeEJSON);
    assert.deepStrictEqual(counts, { posts: 1, users: 2 });
    assert.deepStrictEqual(dst.store.users, src.store.users);
});

test('backup-core: restore menolak koleksi berisi kecuali --drop', async () => {
    const lines = ['{"c":"users","d":{"_id":1}}\n'];
    const dst = fakeDb({ users: [{ _id: 99 }] });
    await assert.rejects(core.restoreLines(dst, (async function* () { yield* lines; })(), fakeEJSON), /sudah berisi data/);
    assert.deepStrictEqual(dst.store.users, [{ _id: 99 }]);
    await core.restoreLines(dst, (async function* () { yield* lines; })(), fakeEJSON, { drop: true });
    assert.deepStrictEqual(dst.store.users, [{ _id: 1 }]);
});

test('backup-core: baris rusak ditolak', () => {
    assert.throws(() => core.parseLine('bukan json', fakeEJSON));
    assert.throws(() => core.parseLine('{"c":1,"d":{}}', fakeEJSON));
    assert.strictEqual(core.parseLine('   ', fakeEJSON), null);
});

test('splitLines menyambung potongan acak', async () => {
    const out = [];
    for await (const l of core.splitLines((async function* () { yield 'ab'; yield 'c\nde'; yield 'f\ng'; })())) out.push(l);
    assert.deepStrictEqual(out, ['abc', 'def', 'g']);
});

function fakeUploader(existing = []) {
    const u = { files: [...existing], uploaded: [], destroyed: [] };
    u.list = async () => u.files;
    u.upload = async (buf, id) => { u.uploaded.push({ buf, id }); };
    u.destroy = async (id) => { u.destroyed.push(id); };
    return u;
}
const quiet = { log() {}, warn() {}, error() {} };

test('backup.runOnce: unggah, isi bisa di-gunzip, yang >14 hari dihapus', async () => {
    const now = Date.parse('2026-12-11T05:00:00Z');
    const up = fakeUploader([{ publicId: 'medi-backups/lama', createdAt: new Date(now - 20 * 86400_000).toISOString() }]);
    const r = await backup.runOnce({ db: fakeDb({ users: [{ _id: 1 }] }), EJSON: fakeEJSON, uploader: up, now, log: quiet });
    assert.strictEqual(r.status, 'uploaded');
    assert.strictEqual(up.uploaded.length, 1);
    assert.match(up.uploaded[0].id, /^medi-backups\/medi-20261211-050000$/);
    assert.match(zlib.gunzipSync(up.uploaded[0].buf).toString(), /"c":"users"/);
    assert.deepStrictEqual(up.destroyed, ['medi-backups/lama']);
});

test('backup.runOnce: dilewati kalau cadangan terakhir <23 jam', async () => {
    const now = Date.now();
    const up = fakeUploader([{ publicId: 'medi-backups/baru', createdAt: new Date(now - 3600_000).toISOString() }]);
    const r = await backup.runOnce({ db: fakeDb({ users: [] }), EJSON: fakeEJSON, uploader: up, now, log: quiet });
    assert.strictEqual(r.status, 'skipped-recent');
    assert.strictEqual(up.uploaded.length, 0);
});
