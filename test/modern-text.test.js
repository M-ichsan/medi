'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('../public/modern-text.js');

test('label Y2K dibersihkan jadi teks biasa', () => {
    const c = (s, chrome = true) => T.clean(s, chrome);
    assert.strictEqual(c('[005] USER_POSTS_'), 'Postingan');
    assert.strictEqual(c('[ SEARCH_INTERFACE ]'), 'Pencarian');
    assert.strictEqual(c('// BIO'), 'Bio');
    assert.strictEqual(c('[008] CONFIG_SYSTEM_ // EDIT'), 'Edit profil');
    assert.strictEqual(c('NETWORK_STATUS: ONLINE'), 'Online');
    assert.strictEqual(c('> SYSTEM_USER:'), 'Masuk sebagai:');
    assert.strictEqual(c('[ LOAD MORE · 6 ]'), 'Muat lainnya · 6');
    assert.strictEqual(c('TAMPILAN_'), 'Tampilan');
    assert.strictEqual(c('SESI & BAHAYA_'), 'Sesi & bahaya');
    assert.strictEqual(c('// GANTI PASSWORD (opsional)'), 'Ganti password (opsional)');
    assert.strictEqual(c('[ ⏻ LOG OUT ]'), 'Keluar');
    assert.strictEqual(c('OFFLINE 5M AGO'), 'Offline 5 mnt lalu');
    assert.strictEqual(c('LOADING_SIGNAL...'), 'Memuat…');
    assert.strictEqual(c('[ SECURE_CHANNEL ] — TERENKRIPSI'), 'Terenkripsi di server');
});

test('klaim end-to-end tidak muncul di label chat (enkripsi hanya di server)', () => {
    const chat = fs.readFileSync(path.join(__dirname, '../public/chat.html'), 'utf8');
    assert.ok(!/END_TO_END/.test(chat));
    assert.strictEqual(T.clean('[ SECURE_CHANNEL ] — END_TO_END', true), 'Pesan');
});

test('teks biasa & isi pengguna tidak disentuh; spasi di sekitar dipertahankan', () => {
    assert.strictEqual(T.clean('Halo dunia', true), null);
    assert.strictEqual(T.clean('@budi', true), null);
    assert.strictEqual(T.clean('Pilih alasan:', false), null);
    assert.strictEqual(T.clean('  [ CANCEL ]  ', false), '  Batal  ');
    assert.strictEqual(T.clean('x'.repeat(200), true), null);
});

test('huruf besar semua hanya diturunkan di elemen label (chrome) kecuali bertanda Y2K', () => {
    assert.strictEqual(T.clean('TEMA GELAP', true), 'Tema gelap');
    assert.strictEqual(T.clean('TEMA GELAP', false), null);
    assert.strictEqual(T.clean('KIRIM KE DM', true), 'Kirim ke DM');
});

test('semua halaman memuat modern-text.js; modern.css menyembunyikan label pojokan', () => {
    const dir = path.join(__dirname, '../public');
    for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.html') && x !== 'offline.html')) {
        assert.ok(fs.readFileSync(path.join(dir, f), 'utf8').includes('/modern-text.js'), f);
    }
    const css = fs.readFileSync(path.join(dir, 'modern.css'), 'utf8');
    for (const sel of ['.search-box::after', '.custom-upload::after', '.post-box::after', '.mu-tag b']) {
        assert.ok(css.includes('html[data-ui="modern"] ' + sel), sel);
    }
});
