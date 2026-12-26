'use strict';
// Tema gelap: token peran, skrip awal (anti-kedip), dan konsistensi file frontend.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PUB = path.join(__dirname, '..', 'public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');
const theme = read('theme.css');
const pages = fs.readdirSync(PUB).filter((f) => f.endsWith('.html'));
const sources = fs.readdirSync(PUB).filter((f) => /\.(html|css|js)$/.test(f) && f !== 'theme.css');

test('semua halaman yang memakai theme.css memuat theme-init.js SEBELUM theme.css (tanpa kedip)', () => {
    let n = 0;
    for (const p of pages) {
        const s = read(p);
        if (!s.includes('/theme.css')) continue;
        n++;
        const a = s.indexOf('/theme-init.js'), b = s.indexOf('/theme.css');
        assert.ok(a !== -1, `${p}: theme-init.js tidak ada`);
        assert.ok(a < b, `${p}: theme-init.js harus sebelum theme.css`);
    }
    assert.ok(n >= 8, 'minimal 8 halaman');
});

test('setiap token peran yang dipakai punya nilai bawaan terang & nilai gelap bila perlu', () => {
    const light = theme.slice(0, theme.indexOf(':root[data-theme="dark"]{'));
    const used = new Set();
    for (const f of sources) for (const m of read(f).matchAll(/--ms-(gbg|gt|gb)-([0-9a-f]{6})/g)) used.add(m[0]);
    assert.ok(used.size > 20);
    for (const t of used) assert.ok(light.includes(`${t}:#`), `${t} tidak didefinisikan di tema terang`);
});

test('tema gelap mendefinisikan token semantik utama dan hitam tetap hitam', () => {
    const dark = theme.slice(theme.indexOf(':root[data-theme="dark"]{'));
    for (const k of ['--ms-ink', '--ms-line', '--ms-shadow', '--ms-dark', '--ms-surface', '--ms-tblack', '--panel', '--soft']) {
        assert.ok(new RegExp(`${k}:`).test(dark), `${k} belum dioverride`);
    }
    const hex = (k) => (dark.match(new RegExp(`${k}:(#[0-9a-f]{6})`)) || [])[1];
    const lum = (h) => parseInt(h.slice(1, 3), 16);
    assert.ok(lum(hex('--ms-dark')) <= 0x20, 'tombol/elemen gelap harus tetap hitam');
    assert.ok(lum(hex('--ms-surface')) <= 0x40, 'permukaan terang harus jadi gelap');
    assert.ok(lum(hex('--ms-ink')) >= 0xd0, 'teks harus terang');
});

test('tidak ada lagi token abu polos (--ms-g-) di properti background/color/border (harus lewat peran)', () => {
    const re = /(?<![\w-])(background(?:-color|-image)?|color|border(?:-top|-right|-bottom|-left)?(?:-color)?|outline(?:-color)?)\s*:\s*[^;{}"'`]*var\(--ms-g-/;
    for (const f of sources) assert.ok(!re.test(read(f)), `${f}: masih ada --ms-g- di properti berperan; jalankan tools/split-roles.py`);
});

test('theme-init.js: set/get/toggle, atribut data-theme, dan penyimpanan', () => {
    const store = {}; const attrs = {}; const events = [];
    const root = { setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } };
    const win = {
        addEventListener() {}, dispatchEvent: (e) => events.push(e.detail), CustomEvent: class { constructor(n, o) { this.detail = o.detail; } },
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    };
    const doc = { documentElement: root, head: { appendChild() {} }, querySelector: () => null, createElement: () => ({}) };
    const ctx = vm.createContext({ window: win, document: doc, localStorage: win.localStorage, CustomEvent: win.CustomEvent });
    vm.runInContext(read('theme-init.js'), ctx);
    assert.strictEqual(win.MediTheme.get(), 'light');
    assert.strictEqual(attrs['data-theme'], undefined);
    win.MediTheme.set('dark');
    assert.strictEqual(attrs['data-theme'], 'dark');
    assert.strictEqual(store.mediTheme, 'dark');
    assert.deepStrictEqual(events, ['dark']);
    assert.strictEqual(win.MediTheme.toggle(), 'light');
    assert.strictEqual(attrs['data-theme'], undefined);
    win.MediTheme.set('apa-saja');          // nilai tak dikenal -> terang
    assert.strictEqual(win.MediTheme.get(), 'light');
});

test('theme-init.js membaca pilihan tersimpan saat dimuat (anti-kedip)', () => {
    const attrs = {};
    const root = { setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute() {} };
    const win = { addEventListener() {}, localStorage: { getItem: () => 'dark', setItem() {} } };
    const ctx = vm.createContext({ window: win, document: { documentElement: root, head: { appendChild() {} }, querySelector: () => null, createElement: () => ({}) }, localStorage: win.localStorage });
    vm.runInContext(read('theme-init.js'), ctx);
    assert.strictEqual(attrs['data-theme'], 'dark');
});
