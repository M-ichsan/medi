'use strict';
// Moderasi akun: logika murni (lib/moderation.js) + laporan (lib/user-reports.js) + Turnstile (lib/turnstile.js).
require('./helpers/stubs');
const test = require('node:test');
const assert = require('node:assert');
const mod = require('../lib/moderation');
const reports = require('../lib/user-reports');
const ts = require('../lib/turnstile');

const NOW = new Date('2026-12-13T00:00:00Z');
const day = 86400000;

test('isRestricted: aktif / tangguhan berjalan / tangguhan habis / banned', () => {
    assert.strictEqual(mod.isRestricted({}), null);
    assert.strictEqual(mod.isRestricted({ moderation: { status: 'active' } }), null);
    const sus = mod.isRestricted({ moderation: { status: 'suspended', until: new Date(+NOW + day), reason: 'spam' } }, NOW);
    assert.strictEqual(sus.status, 'suspended');
    assert.strictEqual(mod.isRestricted({ moderation: { status: 'suspended', until: new Date(+NOW - 1) } }, NOW), null);  // habis sendiri
    assert.strictEqual(mod.isRestricted({ moderation: { status: 'suspended', until: null } }, NOW), null);               // data rusak -> jangan mengunci selamanya
    assert.strictEqual(mod.isRestricted({ moderation: { status: 'banned' } }, NOW).status, 'banned');
});

test('effectiveStatus membedakan tangguhan yang sudah habis', () => {
    assert.strictEqual(mod.effectiveStatus({ moderation: { status: 'suspended', until: new Date(+NOW - 1) } }, NOW), 'expired');
    assert.strictEqual(mod.effectiveStatus({ moderation: { status: 'banned' } }, NOW), 'banned');
    assert.strictEqual(mod.effectiveStatus({}, NOW), 'active');
});

test('restrictionMessage memuat alasan dan tanggal', () => {
    const b = mod.restrictionMessage({ status: 'banned', reason: 'penipuan' });
    assert.match(b, /diblokir permanen/); assert.match(b, /penipuan/);
    const s = mod.restrictionMessage({ status: 'suspended', until: new Date('2026-12-20T05:00:00Z'), reason: '' });
    assert.match(s, /ditangguhkan sampai/); assert.doesNotMatch(s, /Alasan/);
    assert.strictEqual(mod.restrictionMessage(null), '');
});

test('buildDecision: validasi lama tangguhan, potong alasan, pulihkan membersihkan data', () => {
    for (const bad of [0, -1, 366, 'x', NaN, undefined]) assert.ok(mod.buildDecision('suspended', { by: 'a', days: bad }).error, String(bad));
    const ok = mod.buildDecision('suspended', { by: 'adm', days: 7, reason: 'x'.repeat(500), now: NOW });
    assert.strictEqual(ok.value.reason.length, 200);
    assert.strictEqual(+ok.value.until, +NOW + 7 * day);
    const ban = mod.buildDecision('banned', { by: 'adm', reason: ' r ', now: NOW });
    assert.strictEqual(ban.value.until, null); assert.strictEqual(ban.value.reason, 'r');
    const back = mod.buildDecision('active', { by: 'adm', reason: 'abaikan', now: NOW });
    assert.deepStrictEqual([back.value.status, back.value.reason, back.value.until], ['active', '', null]);
});

test('restrictedFilter mencakup banned & tangguhan yang belum habis', () => {
    const f = mod.restrictedFilter(NOW);
    assert.strictEqual(f.$or.length, 2);
    assert.deepStrictEqual(f.$or[1]['moderation.until'], { $gt: NOW });
});

test('getRestrictedUsernames memakai cache singkat & invalidate()', async () => {
    mod.invalidate();
    const T = 1.8e12;
    let calls = 0;
    const User = { find: () => ({ select: () => ({ lean: async () => { calls++; return [{ username: 'x' }]; } }) }) };
    assert.deepStrictEqual(await mod.getRestrictedUsernames(User, T), ['x']);
    await mod.getRestrictedUsernames(User, T + 1000);
    assert.strictEqual(calls, 1);
    await mod.getRestrictedUsernames(User, T + 31000);
    assert.strictEqual(calls, 2);
    mod.invalidate();
    await mod.getRestrictedUsernames(User, T + 31500);
    assert.strictEqual(calls, 3);
    mod.invalidate();
});

// ---------------- laporan ----------------
test('parseReport: alasan wajib dari daftar, catatan dipotong 200', () => {
    assert.ok(reports.parseReport({}).error);
    assert.ok(reports.parseReport({ reason: 'bebas' }).error);
    assert.ok(reports.parseReport(null).error);
    const r = reports.parseReport({ reason: 'spam', note: 'y'.repeat(400) });
    assert.strictEqual(r.value.note.length, 200);
});

test('fileReport: upsert, batas harian untuk laporan baru, laporan ulang tetap boleh', async () => {
    const store = [];
    const model = {
        exists: async (k) => store.find((d) => d.target === k.target && d.reporter === k.reporter && d.kind === k.kind && d.ref === k.ref) || null,
        countDocuments: async () => store.length,
        findOneAndUpdate: async (k, u) => { const d = store.find((x) => x.target === k.target && x.reporter === k.reporter && x.kind === k.kind && x.ref === k.ref); if (d) Object.assign(d, u.$set); else store.push({ ...k, ...u.$set }); }
    };
    const base = { target: 't', reporter: 'r', kind: 'account', ref: '', reason: 'spam' };
    assert.deepStrictEqual(await reports.fileReport(model, base), { ok: true });
    assert.deepStrictEqual(await reports.fileReport(model, { ...base, reason: 'penipuan' }), { ok: true });
    assert.strictEqual(store.length, 1); assert.strictEqual(store[0].reason, 'penipuan');
    while (store.length < reports.DAILY_LIMIT) store.push({ target: 'z' + store.length, reporter: 'r', kind: 'account', ref: '' });
    assert.deepStrictEqual(await reports.fileReport(model, { ...base, target: 'baru' }), { ok: false, reason: 'limit' });
    assert.deepStrictEqual(await reports.fileReport(model, base), { ok: true });   // laporan lama diperbarui walau limit habis
});

// ---------------- Turnstile ----------------
const withEnv = async (env, fn) => {
    const old = { k: process.env.TURNSTILE_SITE_KEY, s: process.env.TURNSTILE_SECRET };
    process.env.TURNSTILE_SITE_KEY = env.k; process.env.TURNSTILE_SECRET = env.s;
    try { await fn(); } finally {
        for (const [k, v] of [['TURNSTILE_SITE_KEY', old.k], ['TURNSTILE_SECRET', old.s]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
};
const fakeRes = () => ({ code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });

test('turnstile: nonaktif kalau env kosong -> middleware langsung lanjut', async () => {
    await withEnv({ k: '', s: '' }, async () => {
        assert.strictEqual(ts.enabled(), false);
        let next = 0; ts.requireTurnstile({ body: {} }, fakeRes(), () => next++);
        assert.strictEqual(next, 1);
    });
});

test('turnstile.verify: sukses, ditolak, token kosong/terlalu panjang, Cloudflare error', async () => {
    await withEnv({ k: 'site', s: 'secret' }, async () => {
        let seen;
        const okFetch = async (url, init) => { seen = { url, body: String(init.body) }; return { ok: true, json: async () => ({ success: true }) }; };
        assert.deepStrictEqual(await ts.verify('tok', '9.9.9.9', okFetch), { ok: true });
        assert.match(seen.url, /challenges\.cloudflare\.com\/turnstile\/v0\/siteverify/);
        assert.match(seen.body, /secret=secret/); assert.match(seen.body, /response=tok/); assert.match(seen.body, /remoteip=9.9.9.9/);
        assert.strictEqual((await ts.verify('tok', '', async () => ({ ok: true, json: async () => ({ success: false }) }))).reason, 'rejected');
        assert.strictEqual((await ts.verify('', '', okFetch)).reason, 'missing');
        assert.strictEqual((await ts.verify('x'.repeat(3000), '', okFetch)).reason, 'missing');
        assert.strictEqual((await ts.verify('tok', '', async () => { throw new Error('net'); })).reason, 'unavailable');
        assert.strictEqual((await ts.verify('tok', '', async () => ({ ok: false }))).reason, 'unavailable');
    });
});

test('turnstile middleware aktif: tanpa token ditolak 400, Cloudflare mati 503 (fail-closed)', async () => {
    await withEnv({ k: 'site', s: 'secret' }, async () => {
        const realFetch = globalThis.fetch;
        try {
            globalThis.fetch = async () => ({ ok: true, json: async () => ({ success: true }) });
            let res = fakeRes(); let next = 0;
            ts.requireTurnstile({ body: {} }, res, () => next++);
            await new Promise((r) => setImmediate(r));
            assert.strictEqual(res.code, 400); assert.strictEqual(res.body.code, 'CAPTCHA_FAILED'); assert.strictEqual(next, 0);

            res = fakeRes();
            ts.requireTurnstile({ body: { turnstileToken: 'ok' }, ip: '1.1.1.1' }, res, () => next++);
            await new Promise((r) => setImmediate(r));
            assert.strictEqual(next, 1);

            globalThis.fetch = async () => { throw new Error('down'); };
            const realHttps = ts.postViaHttps; ts.postViaHttps = async () => { throw new Error('down juga'); };
            res = fakeRes();
            ts.requireTurnstile({ body: { turnstileToken: 'ok' } }, res, () => next++);
            await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
            assert.strictEqual(res.code, 503); assert.strictEqual(next, 1);
            ts.postViaHttps = realHttps;
        } finally { globalThis.fetch = realFetch; }
    });
});

test('CSP: Turnstile hanya diizinkan saat fitur aktif', async () => {
    const { buildCsp } = require('../lib/security');
    await withEnv({ k: '', s: '' }, async () => assert.doesNotMatch(buildCsp(), /challenges\.cloudflare\.com/));
    await withEnv({ k: 'site', s: 'secret' }, async () => {
        const csp = buildCsp();
        assert.match(csp, /script-src[^;]*challenges\.cloudflare\.com/);
        assert.match(csp, /frame-src https:\/\/challenges\.cloudflare\.com/);
        assert.match(csp, /connect-src[^;]*challenges\.cloudflare\.com/);
    });
});

test('turnstile.verify: fetch gagal (jaringan / 5xx) -> jalur cadangan https IPv4 menyelamatkan; keduanya gagal -> unavailable', async () => {
    await withEnv({ k: 'site', s: 'secret' }, async () => {
        const good = async () => ({ ok: true, json: async () => ({ success: true }) });
        const origErr = console.error; console.error = () => {};
        try {
            assert.deepStrictEqual(await ts.verify('tok', '', async () => { throw new Error('fetch failed'); }, good), { ok: true });
            assert.deepStrictEqual(await ts.verify('tok', '', async () => ({ ok: false, status: 502 }), good), { ok: true });
            assert.strictEqual((await ts.verify('tok', '', async () => { throw new Error('a'); }, async () => { throw new Error('b'); })).reason, 'unavailable');
            // cadangan memutuskan "ditolak" bila Cloudflare menjawab success:false
            assert.strictEqual((await ts.verify('tok', '', async () => { throw new Error('a'); }, async () => ({ ok: true, json: async () => ({ success: false, 'error-codes': ['invalid-input-secret'] }) }))).reason, 'rejected');
        } finally { console.error = origErr; }
    });
});
