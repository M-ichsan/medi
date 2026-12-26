'use strict';
// Gaya "Modern": semua aturan harus terkunci di bawah html[data-ui="modern"] supaya gaya Y2K (default) tidak berubah.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const pub = path.join(__dirname, '..', 'public');
const css = fs.readFileSync(path.join(pub, 'modern.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

test('modern.css: setiap selector diawali html[data-ui="modern"]', () => {
    // buang blok @font-face (tidak punya selector), lalu cek tiap aturan
    const body = css.replace(/@font-face\s*\{[^}]*\}/g, '').replace(/@media[^{]*\{/g, '');   // @media hanya pembungkus; selector di dalamnya tetap dicek
    const rules = body.split('}').map(s => s.trim()).filter(Boolean);
    assert.ok(rules.length > 40, 'jumlah aturan terlalu sedikit');
    for (const r of rules) {
        const sel = r.split('{')[0];
        for (const part of sel.split(',').map(s => s.trim()).filter(Boolean)) {
            assert.ok(part.startsWith('html[data-ui="modern"]'), 'selector bocor ke Y2K: ' + part);
        }
    }
});

test('modern.css: tanpa hex mentah (warna ditulis rgb supaya tidak ditokenisasi)', () => {
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css), 'ada warna hex di modern.css');
});

test('halaman utama (termasuk vids) memuat modern.css dan theme-init', () => {
    const must = ['home', 'chat', 'profile', 'settings', 'explore', 'index'];
    for (const p of must) {
        const h = fs.readFileSync(path.join(pub, p + '.html'), 'utf8');
        assert.ok(h.includes('/modern.css'), p + ' belum memuat modern.css');
        assert.ok(h.includes('theme-init.js'), p + ' belum memuat theme-init.js');
    }
    const v = fs.readFileSync(path.join(pub, 'vids.html'), 'utf8');
    assert.ok(v.includes('/modern.css'), 'vids harus memuat modern.css');
    assert.ok(/<body class="vids-page"/.test(v), 'vids: body perlu kelas vids-page (latar tetap hitam di Modern)');
    assert.ok(/body\.vids-page \{ background: rgb\(0, 0, 0\) !important/.test(css), 'modern.css: latar vids harus tetap hitam');
});

test('theme-init: MediUI hanya menerima y2k/modern', () => {
    const src = fs.readFileSync(path.join(pub, 'theme-init.js'), 'utf8');
    assert.ok(src.includes("window.MediUI"));
    assert.ok(/=== 'modern' \? 'modern' : 'y2k'/.test(src));
});

test('settings: ada saklar GAYA MODERN', () => {
    const s = fs.readFileSync(path.join(pub, 'settings.html'), 'utf8');
    assert.ok(s.includes('id="modernUI"') && s.includes('MediUI.set'));
});

test('theme-init: default = Modern + terang; pilihan y2k yang tersimpan tetap dihormati', () => {
    const vm = require('node:vm');
    const src = fs.readFileSync(path.join(pub, 'theme-init.js'), 'utf8');
    const run = (stored, throwing) => {
        const attrs = {};
        const root = { setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } };
        const noop = () => ({ appendChild() {}, setAttribute() {} });
        const sb = {
            window: { addEventListener() {}, dispatchEvent() {} }, CustomEvent: function () {},
            document: { documentElement: root, head: { appendChild() {} }, querySelector: () => null, createElement: noop, getElementById: () => null },
            localStorage: { getItem: (k) => { if (throwing) throw new Error('blocked'); return stored[k] === undefined ? null : stored[k]; }, setItem() {} }
        };
        vm.runInNewContext(src, sb);
        return { ui: sb.window.MediUI.get(), theme: sb.window.MediTheme.get(), attrs };
    };
    let r = run({});
    assert.strictEqual(r.ui, 'modern'); assert.strictEqual(r.theme, 'light'); assert.strictEqual(r.attrs['data-ui'], 'modern'); assert.ok(!('data-theme' in r.attrs));
    r = run({ mediUI: 'y2k' }); assert.strictEqual(r.ui, 'y2k'); assert.ok(!('data-ui' in r.attrs));
    r = run({ mediUI: 'modern', mediTheme: 'dark' }); assert.strictEqual(r.ui, 'modern'); assert.strictEqual(r.theme, 'dark');
    r = run({ mediUI: 'aneh' }); assert.strictEqual(r.ui, 'modern');
    r = run({}, true); assert.strictEqual(r.ui, 'modern');              // localStorage diblokir
});
