'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../public/story-core');

const FRAME = [{ w: 1080, h: 1920 }, { w: 270, h: 480 }];
const IMAGES = [[4000, 3000], [3000, 4000], [1080, 1920], [500, 500], [4000, 1000], [800, 3000]];

test('cover: gambar selalu menutup penuh bingkai (zoom 1), di ukuran preview maupun ekspor', () => {
    for (const f of FRAME) for (const [iw, ih] of IMAGES) {
        const r = C.imageRect(f.w, f.h, iw, ih, { fit: 'cover', zoom: 1, ox: 0, oy: 0 });
        assert.ok(r.x <= 1e-6 && r.y <= 1e-6 && r.x + r.w >= f.w - 1e-6 && r.y + r.h >= f.h - 1e-6, `${iw}x${ih} @ ${f.w}`);
    }
});

test('contain: seluruh gambar terlihat di dalam bingkai & rasio asli terjaga', () => {
    for (const f of FRAME) for (const [iw, ih] of IMAGES) {
        const r = C.imageRect(f.w, f.h, iw, ih, { fit: 'contain', zoom: 1, ox: 0, oy: 0 });
        assert.ok(r.x >= -1e-6 && r.y >= -1e-6 && r.x + r.w <= f.w + 1e-6 && r.y + r.h <= f.h + 1e-6);
        assert.ok(Math.abs(r.w / r.h - iw / ih) < 1e-6);
    }
});

test('hasil preview == hasil ekspor (skala seragam) untuk state yang sama', () => {
    const t = C.clampTransform(270, 480, 4000, 3000, { fit: 'cover', zoom: 2.3, ox: 0.2, oy: -0.1 });
    const a = C.imageRect(270, 480, 4000, 3000, t), b = C.imageRect(1080, 1920, 4000, 3000, t);
    for (const k of ['x', 'y', 'w', 'h']) assert.ok(Math.abs(a[k] * 4 - b[k]) < 1e-6, k);
});

test('clampTransform cover: geser sejauh apa pun tidak membuka celah kosong', () => {
    for (const [iw, ih] of IMAGES) for (const zoom of [1, 1.7, 4]) for (const o of [-9, -0.3, 0, 0.4, 9]) {
        const t = C.clampTransform(540, 960, iw, ih, { fit: 'cover', zoom, ox: o, oy: o });
        const r = C.imageRect(540, 960, iw, ih, t);
        assert.ok(r.x <= 1e-6 && r.y <= 1e-6 && r.x + r.w >= 540 - 1e-6 && r.y + r.h >= 960 - 1e-6, `${iw}x${ih} z${zoom} o${o}`);
    }
});

test('clampTransform contain: tetap di dalam bingkai saat digeser; zoom dibatasi 1..6', () => {
    const t = C.clampTransform(540, 960, 4000, 3000, { fit: 'contain', zoom: 1, ox: 5, oy: -5 });
    const r = C.imageRect(540, 960, 4000, 3000, t);
    assert.ok(r.x >= -1e-6 && r.y >= -1e-6 && r.x + r.w <= 540 + 1e-6 && r.y + r.h <= 960 + 1e-6);
    assert.equal(C.clampTransform(540, 960, 100, 100, { fit: 'cover', zoom: 99, ox: 0, oy: 0 }).zoom, C.MAX_ZOOM);
    assert.equal(C.clampTransform(540, 960, 100, 100, { fit: 'cover', zoom: 0.2, ox: 0, oy: 0 }).zoom, 1);
    assert.equal(C.clampTransform(540, 960, 100, 100, { fit: 'aneh', zoom: NaN, ox: NaN, oy: undefined }).fit, 'cover');
});

test('wrapText: tidak melebihi lebar, memecah kata panjang, menjaga baris baru', () => {
    const m = (s) => s.length * 10;
    for (const l of C.wrapText(m, 'halo dunia ini teks yang cukup panjang sekali', 100)) assert.ok(m(l) <= 100, l);
    const long = C.wrapText(m, 'supercalifragilistic', 80);
    assert.ok(long.length >= 3 && long.every((l) => m(l) <= 80));
    assert.equal(long.join(''), 'supercalifragilistic');
    assert.deepEqual(C.wrapText(m, 'a\n\nb', 100), ['a', '', 'b']);
});

test('contrastText & clampTextSize', () => {
    assert.equal(C.contrastText('#ffffff'), '#111111');
    assert.equal(C.contrastText('#000000'), '#ffffff');
    assert.equal(C.contrastText('#ffe600'), '#111111');
    assert.equal(C.contrastText('#3b82ff'), '#ffffff');
    assert.equal(C.clampTextSize(5), 0.2);
    assert.equal(C.clampTextSize(0.001), 0.03);
    assert.equal(C.clampTextSize(NaN), 0.07);
});
