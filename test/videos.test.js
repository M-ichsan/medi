'use strict';
// Fase 17 (Medi Vids): tanda tangan upload, verifikasi di server, tiket, feed VIDS, pembersihan file.
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const crypto = require('node:crypto');

process.env.CLOUDINARY_CLOUD_NAME = 'democloud';
const fake = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
const chain = (value) => { const p = Promise.resolve(value); ['select', 'lean', 'sort', 'limit'].forEach((m) => { p[m] = () => p; }); return p; };

const videos = require('../lib/videos');
const media = require('../lib/media');
const { buildCsp } = require('../lib/security');
const CLOUD = 'democloud';
const HEX = 'a1b2c3d4e5f6a1b2c3d4e5f6';
const PID = `medi-uploads/${HEX}`;
const goodResource = (o = {}) => ({ resource_type: 'video', public_id: PID, format: 'mp4', duration: 42.46, bytes: 9e6, width: 720, height: 1280, version: 1700000000, ...o });
const oldUser = (name = 'ani') => ({ username: name, _id: { getTimestamp: () => new Date(Date.now() - 10 * 86400000) } });
const newUser = (name = 'baru') => ({ username: name, _id: { getTimestamp: () => new Date(Date.now() - 3600000) } });

// ---------- lib/videos ----------
test('signParams: urut alfabet, deterministik, sama dengan SHA-1 resmi Cloudinary', () => {
    const sig = videos.signParams({ timestamp: 1, folder: 'f', public_id: 'x' }, 'sekret');
    assert.strictEqual(sig, crypto.createHash('sha1').update('folder=f&public_id=x&timestamp=1sekret').digest('hex'));
    assert.strictEqual(sig, videos.signParams({ public_id: 'x', folder: 'f', timestamp: 1 }, 'sekret'));
    assert.notStrictEqual(sig, videos.signParams({ timestamp: 1, folder: 'f', public_id: 'x' }, 'lain'));
});

test('buildUploadTicket: public_id acak di folder medi-uploads, format dibatasi, transkode async, tanda tangan cocok', () => {
    const t = videos.buildUploadTicket({ apiSecret: 's3', now: 1700000000999, hex: HEX });
    assert.strictEqual(t.publicId, PID);
    assert.ok(videos.isTicketId(t.publicId));
    assert.strictEqual(t.params.folder, 'medi-uploads');
    assert.strictEqual(t.params.public_id, HEX);
    assert.strictEqual(t.params.timestamp, 1700000000);
    assert.strictEqual(t.params.eager_async, 'true');
    assert.match(t.params.allowed_formats, /mp4/); assert.doesNotMatch(t.params.allowed_formats, /exe|php|svg/);
    assert.strictEqual(t.signature, videos.signParams(t.params, 's3'));
    assert.notStrictEqual(videos.buildUploadTicket({ apiSecret: 's3' }).publicId, videos.buildUploadTicket({ apiSecret: 's3' }).publicId);
});

test('isTicketId: hanya medi-uploads/<24 hex>', () => {
    ['medi-uploads/../x', 'medi-uploads/zzz', 'other/' + HEX, PID + '/x', '', null, undefined, 5].forEach((x) => assert.strictEqual(videos.isTicketId(x), false, String(x)));
    assert.strictEqual(videos.isTicketId(PID), true);
});

test('accountOldEnough: akun < 3 hari ditolak', () => {
    assert.strictEqual(videos.accountOldEnough(oldUser()), true);
    assert.strictEqual(videos.accountOldEnough(newUser()), false);
    assert.strictEqual(videos.accountOldEnough({}), false);
    assert.strictEqual(videos.accountOldEnough(null), false);
});

test('checkResource: terima video sah (toleransi 0,5 dtk) & bangun URL di server', () => {
    const r = videos.checkResource(goodResource(), CLOUD);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.video.publicId, PID);
    assert.strictEqual(r.video.url, `https://res.cloudinary.com/${CLOUD}/video/upload/v1700000000/${PID}.mp4`);
    assert.ok(r.video.play.startsWith(`https://res.cloudinary.com/${CLOUD}/video/upload/${videos.PLAY_TRANSFORM}/v1700000000/${PID}.mp4`));
    assert.ok(r.video.poster.endsWith(`/${PID}.jpg`));
    assert.strictEqual(r.video.duration, 42.5);
    assert.strictEqual(videos.checkResource(goodResource({ duration: 60.4 }), CLOUD).ok, true);
});

test('checkResource: tolak durasi >60 dtk, >40 MB, format/jenis/ID salah, durasi tak terbaca', () => {
    const bad = (o, discard = true) => { const r = videos.checkResource(goodResource(o), CLOUD); assert.strictEqual(r.ok, false); assert.strictEqual(r.discard, discard); assert.ok(r.error); return r; };
    assert.match(bad({ duration: 61 }).error, /60 detik/);
    bad({ duration: 0 }, false); bad({ duration: 'abc' }, false); bad({ duration: undefined }, false);
    assert.match(bad({ bytes: 40 * 1048576 + 1 }).error, /40 MB/);
    bad({ bytes: 0 });
    bad({ format: 'exe' }); bad({ format: 'gif' });
    bad({ resource_type: 'image' }); bad({ resource_type: 'raw' });
    bad({ public_id: 'medi-uploads/../../x' }); bad({ public_id: 'orang-lain/' + HEX });
    assert.strictEqual(videos.checkResource(null, CLOUD).ok, false);
});

test('publicVideo & postMediaUrls', () => {
    const { video } = videos.checkResource(goodResource(), CLOUD);
    const pub = videos.publicVideo(video);
    assert.deepStrictEqual(Object.keys(pub).sort(), ['duration', 'height', 'original', 'poster', 'src', 'width']);
    assert.strictEqual(pub.src, video.play); assert.strictEqual(pub.original, video.url);
    assert.strictEqual(videos.publicVideo(null), null);
    assert.strictEqual(videos.publicVideo({}), null);
    const urls = videos.postMediaUrls({ imageUrl: 'a', images: ['a', 'b'], video });
    assert.deepStrictEqual(urls, ['a', 'a', 'b', video.url]);
    assert.deepStrictEqual(videos.postMediaUrls({}), []);
    // URL video milik kita dikenali pembersih media (file asli dihapus sebagai resource_type video)
    assert.deepStrictEqual(media.parseManaged(video.url, CLOUD), { publicId: PID, resourceType: 'video' });
});

test('findReferenced: URL video yang masih dipakai post tidak dihapus', async () => {
    const { video } = videos.checkResource(goodResource(), CLOUD);
    const none = { find: () => chain([]) };
    const Post = { find: () => chain([{ video }]) };
    const used = await media.findReferenced([video.url], { Post, Story: none, Message: none, User: none });
    assert.ok(used.has(video.url));
});

test('CSP: browser boleh unggah langsung ke api.cloudinary.com dan memutar video dari res.cloudinary.com', () => {
    const csp = buildCsp();
    const connect = csp.split(';').find((d) => d.trim().startsWith('connect-src'));
    assert.match(connect, /https:\/\/api\.cloudinary\.com/);
    assert.match(csp.split(';').find((d) => d.trim().startsWith('media-src')), /res\.cloudinary\.com/);
});

test('reapStale: file tiket basi dihapus sekali saja & ditandai reaped', async () => {
    const destroyed = []; const orig = videos.deps.destroy; videos.deps.destroy = async (id) => { destroyed.push(id); };
    const claimed = new Set();
    const VT = {
        find: () => chain([{ _id: 1, publicId: 'medi-uploads/aaaaaaaaaaaaaaaaaaaaaaaa' }, { _id: 2, publicId: 'medi-uploads/bbbbbbbbbbbbbbbbbbbbbbbb' }]),
        findOneAndUpdate: async (f) => { if (claimed.has(f._id)) return null; claimed.add(f._id); return f._id === 2 ? null : { _id: f._id }; }
    };
    try { await videos.reapStale(VT, Date.now(), { error() {} }); } finally { videos.deps.destroy = orig; }
    assert.deepStrictEqual(destroyed, ['medi-uploads/aaaaaaaaaaaaaaaaaaaaaaaa']);   // #2 sudah diklaim proses lain
});

// ---------- route ----------
const db = { tickets: [], posts: [], savedPosts: [], destroyed: [], resource: undefined };
class FakePost {
    constructor(d) { Object.assign(this, d); this._id = 'p' + (db.posts.length + 1); this.timestamp = new Date(); }
    async save() { db.posts.push(this); return this; }
}
FakePost.find = (f) => { db.lastFind = f; const p = chain(db.posts.filter((x) => x.hasVideo)); return p; };
fake('VideoTicket', {
    countDocuments: async (f) => db.tickets.filter((t) => t.username === f.username).length,
    create: async (d) => { db.tickets.push({ ...d }); },
    find: () => chain([]),
    findOneAndUpdate: async (f, u) => {
        const t = db.tickets.find((x) => x.publicId === f.publicId && (!f.username || x.username === f.username) && (!f.status || x.status === f.status));
        if (t && u && u.$set) Object.assign(t, u.$set); return t || null;
    },
    updateOne: async (f, u) => { const t = db.tickets.find((x) => x._id === f._id); if (t) Object.assign(t, u.$set); }
});
fake('Post', FakePost);
fake('User', { find: () => chain([]), updateOne: async () => {} });
fake('lib/privacy', { checkAccess: async () => ({ ok: true }), getHiddenAuthors: async () => ['disembunyi'] });
fake('lib/repost-meta', { repostMeta: async () => ({}), withMeta: (posts) => posts });
fake('lib/cleanup', { scheduleCleanup: (u) => { db.cleaned = u; } });
fake('lib/dedupe', { claim: () => true });

const posts = require('../routes/posts');
const last = (method, p) => { const r = posts.routes.find((x) => x.method === method && x.path === p); assert.ok(r, `${method} ${p}`); return r.handlers[r.handlers.length - 1]; };
const mkRes = () => ({ code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });
const reqOf = (user, extra = {}) => ({ user, body: {}, query: {}, params: {}, files: {}, ...extra, app: { get: () => null } });
const useDeps = () => {
    videos.deps.apiSecret = () => 'rahasia'; videos.deps.apiKey = () => '999'; videos.deps.cloudName = () => CLOUD;
    videos.deps.fetchResource = async () => db.resource; videos.deps.destroy = async (id) => { db.destroyed.push(id); };
};
const reset = () => { db.tickets.length = 0; db.posts.length = 0; db.destroyed.length = 0; db.resource = undefined; db.cleaned = null; useDeps(); };
const process_ = (p) => new Promise((r) => setImmediate(r));

test('POST /videos/sign: akun baru ditolak 403, tanpa tiket', async () => {
    reset(); const res = mkRes();
    await last('POST', '/videos/sign')(reqOf(newUser()), res);
    assert.strictEqual(res.code, 403); assert.match(res.body.error, /3 hari/); assert.strictEqual(db.tickets.length, 0);
});

test('POST /videos/sign: tanpa kunci Cloudinary -> 503', async () => {
    reset(); videos.deps.apiSecret = () => ''; const res = mkRes();
    await last('POST', '/videos/sign')(reqOf(oldUser()), res); assert.strictEqual(res.code, 503);
});

test('POST /videos/sign: tiket dibuat, respons berisi parameter bertanda tangan & TIDAK membocorkan api secret', async () => {
    reset(); const res = mkRes();
    await last('POST', '/videos/sign')(reqOf(oldUser()), res);
    assert.strictEqual(res.code, 200);
    assert.strictEqual(res.body.uploadUrl, `https://api.cloudinary.com/v1_1/${CLOUD}/video/upload`);
    assert.strictEqual(res.body.apiKey, '999');
    assert.strictEqual(res.body.signature, videos.signParams(res.body.params, 'rahasia'));
    assert.strictEqual(res.body.ticket, `${res.body.params.folder}/${res.body.params.public_id}`);
    assert.doesNotMatch(JSON.stringify(res.body), /rahasia/);
    assert.deepStrictEqual(db.tickets.map((t) => [t.username, t.publicId, t.status]), [['ani', res.body.ticket, 'pending']]);
});

test('POST /videos/sign: maksimal 5 tiket per 24 jam -> 429', async () => {
    reset(); for (let i = 0; i < videos.LIMITS.DAILY_TICKETS; i++) db.tickets.push({ username: 'ani', publicId: 'x' + i, status: 'used' });
    const res = mkRes(); await last('POST', '/videos/sign')(reqOf(oldUser()), res);
    assert.strictEqual(res.code, 429); assert.strictEqual(db.tickets.length, videos.LIMITS.DAILY_TICKETS);
});

const ticket = (username = 'ani', status = 'pending') => { db.tickets.push({ _id: 't' + db.tickets.length, username, publicId: PID, status }); };

test('POST /posts + video: sukses -> post tersimpan dengan data video yang dibangun SERVER, tiket jadi used', async () => {
    reset(); ticket(); db.resource = goodResource();
    const res = mkRes();
    await last('POST', '/posts')(reqOf(oldUser(), { body: { content: 'klip #seru', videoTicket: PID, 'video[url]': 'https://evil.example/x.mp4', video: { url: 'https://evil.example/x.mp4' } } }), res);
    assert.strictEqual(res.code, 200, JSON.stringify(res.body));
    assert.strictEqual(db.posts.length, 1);
    assert.strictEqual(db.posts[0].hasVideo, true);
    assert.strictEqual(db.posts[0].video.publicId, PID);
    assert.ok(db.posts[0].video.url.startsWith(`https://res.cloudinary.com/${CLOUD}/`));
    assert.strictEqual(db.tickets[0].status, 'used');
    assert.deepStrictEqual(db.posts[0].images, []);
});

test('POST /posts + video: tanpa caption boleh', async () => {
    reset(); ticket(); db.resource = goodResource(); const res = mkRes();
    await last('POST', '/posts')(reqOf(oldUser(), { body: { videoTicket: PID } }), res);
    assert.strictEqual(res.code, 200); assert.strictEqual(db.posts.length, 1);
});

test('POST /posts + video: tiket milik orang lain / sudah dipakai / tak dikenal -> 400, tidak ada post', async () => {
    for (const setup of [() => ticket('orang-lain'), () => ticket('ani', 'used'), () => {}]) {
        reset(); setup(); db.resource = goodResource(); const res = mkRes();
        await last('POST', '/posts')(reqOf(oldUser(), { body: { videoTicket: PID } }), res);
        assert.strictEqual(res.code, 400); assert.strictEqual(db.posts.length, 0);
    }
});

test('POST /posts + video: public_id sembarangan ditolak sebelum menyentuh DB', async () => {
    reset(); const res = mkRes();
    await last('POST', '/posts')(reqOf(oldUser(), { body: { videoTicket: 'medi-uploads/../../hack' } }), res);
    assert.strictEqual(res.code, 400); assert.strictEqual(db.posts.length, 0);
});

test('POST /posts + video: akun baru ditolak 403 walau punya tiket', async () => {
    reset(); ticket('baru'); db.resource = goodResource(); const res = mkRes();
    await last('POST', '/posts')(reqOf(newUser(), { body: { videoTicket: PID } }), res);
    assert.strictEqual(res.code, 403); assert.strictEqual(db.posts.length, 0);
});

test('POST /posts + video: file belum ada di Cloudinary -> 400 & tiket kembali pending (bisa dicoba lagi)', async () => {
    reset(); ticket(); db.resource = null; const res = mkRes();
    await last('POST', '/posts')(reqOf(oldUser(), { body: { videoTicket: PID } }), res);
    assert.strictEqual(res.code, 400); assert.match(res.body.error, /belum selesai/);
    assert.strictEqual(db.tickets[0].status, 'pending'); assert.strictEqual(db.posts.length, 0);
});

test('POST /posts + video: Cloudinary error -> 502 & tiket kembali pending', async () => {
    reset(); ticket(); videos.deps.fetchResource = async () => { throw new Error('boom'); };
    const orig = console.error; console.error = () => {};
    const res = mkRes();
    try { await last('POST', '/posts')(reqOf(oldUser(), { body: { videoTicket: PID } }), res); } finally { console.error = orig; }
    assert.strictEqual(res.code, 502); assert.strictEqual(db.tickets[0].status, 'pending');
});

test('POST /posts + video: durasi 90 dtk (dipalsukan lewat upload langsung) -> ditolak, file DIHAPUS, tiket rejected', async () => {
    reset(); ticket(); db.resource = goodResource({ duration: 90 }); const res = mkRes();
    await last('POST', '/posts')(reqOf(oldUser(), { body: { videoTicket: PID } }), res);
    await process_();
    assert.strictEqual(res.code, 400); assert.match(res.body.error, /60 detik/);
    assert.strictEqual(db.tickets[0].status, 'rejected'); assert.deepStrictEqual(db.destroyed, [PID]); assert.strictEqual(db.posts.length, 0);
});

test('POST /posts + video: dikirim bersama foto -> 400 & foto dibersihkan', async () => {
    reset(); ticket(); db.resource = goodResource(); const res = mkRes();
    await last('POST', '/posts')(reqOf(oldUser(), { body: { videoTicket: PID }, files: { images: [{ path: 'https://res.cloudinary.com/democloud/image/upload/v1/medi-uploads/foto1.jpg' }] } }), res);
    assert.strictEqual(res.code, 400); assert.strictEqual(db.posts.length, 0); assert.strictEqual(db.tickets[0].status, 'pending');
    assert.deepStrictEqual(db.cleaned, ['https://res.cloudinary.com/democloud/image/upload/v1/medi-uploads/foto1.jpg']);
});

test('GET /videos: hanya post video, penulis tersembunyi disaring, limit dibatasi, cursor before dipakai', async () => {
    reset();
    db.posts.push({ _id: 'a', username: 'x', hasVideo: true, video: goodResource() && videos.checkResource(goodResource(), CLOUD).video, timestamp: new Date(), comments: [], likes: [] });
    const res = mkRes();
    await last('GET', '/videos')(reqOf(oldUser(), { query: { limit: '999', before: '2026-12-01T00:00:00.000Z' } }), res);
    assert.strictEqual(res.code, 200);
    assert.strictEqual(db.lastFind.hasVideo, true);
    assert.deepStrictEqual(db.lastFind.username, { $nin: ['disembunyi'] });
    assert.ok(db.lastFind.timestamp.$lt instanceof Date);
    assert.strictEqual(res.body.length, 1);
    assert.ok(res.body[0].video && res.body[0].video.src);
    assert.strictEqual(res.body[0].video.publicId, undefined);
    const bad = mkRes(); await last('GET', '/videos')(reqOf(oldUser(), { query: { before: 'bukan-tanggal' } }), bad);
    assert.strictEqual(bad.code, 200); assert.strictEqual(db.lastFind.timestamp, undefined);
});

test('durasi: dicari di beberapa field Cloudinary; cadangan memakai hint dari browser; tanpa keduanya tidak dihapus', () => {
    const noDur = goodResource({ duration: undefined });
    assert.strictEqual(videos.checkResource({ ...noDur, video: { duration: 30 } }, CLOUD).ok, true);
    assert.strictEqual(videos.checkResource({ ...noDur, media_metadata: { duration: '12.5' } }, CLOUD).video.duration, 12.5);
    const withHint = videos.checkResource(noDur, CLOUD, 20.04);
    assert.strictEqual(withHint.ok, true); assert.strictEqual(withHint.video.duration, 20);
    assert.match(videos.checkResource(noDur, CLOUD, 75).error, /60 detik/);           // hint pun tetap kena batas
    assert.strictEqual(videos.checkResource(noDur, CLOUD, 99999).ok, false);
    const none = videos.checkResource(noDur, CLOUD);
    assert.strictEqual(none.ok, false); assert.strictEqual(none.discard, false); assert.strictEqual(none.noDuration, true);
    // durasi resmi dari Cloudinary menang atas hint
    assert.match(videos.checkResource(goodResource({ duration: 90 }), CLOUD, 10).error, /60 detik/);
});

test('POST /posts + video: durasi tak ada di Cloudinary tapi browser melaporkan -> sukses; tanpa laporan -> 400 TANPA menghapus file', async () => {
    reset(); ticket(); db.resource = goodResource({ duration: undefined }); let res = mkRes();
    await last('POST', '/posts')(reqOf(oldUser(), { body: { videoTicket: PID, videoDuration: '25.2' } }), res);
    assert.strictEqual(res.code, 200); assert.strictEqual(db.posts[0].video.duration, 25.2);
    reset(); ticket(); db.resource = goodResource({ duration: undefined }); res = mkRes();
    const orig = console.error; console.error = () => {};
    try { await last('POST', '/posts')(reqOf(oldUser(), { body: { videoTicket: PID } }), res); } finally { console.error = orig; }
    await process_();
    assert.strictEqual(res.code, 400); assert.match(res.body.error, /Durasi video tidak terbaca/);
    assert.deepStrictEqual(db.destroyed, []); assert.strictEqual(db.tickets[0].status, 'pending');
});
