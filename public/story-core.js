/* =================================================
   STORY CORE — matematika murni editor story (tanpa DOM), bisa diuji di Node.
   Semua posisi/ukuran dinyatakan RELATIF terhadap bingkai 9:16, jadi hasil di layar kecil (preview)
   dan di ekspor 1080x1920 selalu identik: tidak ada lagi gambar yang "kepotong sendiri".
   ================================================= */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.StoryCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var OUT_W = 1080, OUT_H = 1920, MAX_ZOOM = 6;

    function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

    // Skala dasar: "cover" = isi penuh bingkai (kelebihan terpotong, tapi pemakai melihatnya di editor),
    //              "contain" = seluruh gambar terlihat (sisanya latar blur)
    function baseScale(fw, fh, iw, ih, fit) {
        return fit === 'contain' ? Math.min(fw / iw, fh / ih) : Math.max(fw / iw, fh / ih);
    }

    // Persegi tempat gambar digambar di bingkai fw x fh. t = { fit, zoom, ox, oy } (ox/oy: pecahan lebar/tinggi bingkai)
    function imageRect(fw, fh, iw, ih, t) {
        var s = baseScale(fw, fh, iw, ih, t.fit) * t.zoom;
        var dw = iw * s, dh = ih * s;
        return { x: fw / 2 + t.ox * fw - dw / 2, y: fh / 2 + t.oy * fh - dh / 2, w: dw, h: dh };
    }

    // Batasi zoom & geser: mode cover tidak boleh menyisakan celah kosong, mode contain tidak boleh keluar bingkai.
    function clampTransform(fw, fh, iw, ih, t) {
        var zoom = clamp(Number(t.zoom) || 1, 1, MAX_ZOOM);
        var s = baseScale(fw, fh, iw, ih, t.fit) * zoom;
        var dw = iw * s, dh = ih * s;
        var mx = Math.abs(dw - fw) / 2 / fw, my = Math.abs(dh - fh) / 2 / fh;
        return {
            fit: t.fit === 'contain' ? 'contain' : 'cover',
            zoom: zoom,
            ox: clamp(Number(t.ox) || 0, -mx, mx),
            oy: clamp(Number(t.oy) || 0, -my, my)
        };
    }

    // Pecah teks menjadi baris yang muat di maxW. measure(str) -> lebar. Kata yang lebih panjang dari maxW dipecah per huruf.
    function wrapText(measure, text, maxW) {
        var out = [];
        String(text).split('\n').forEach(function (para) {
            if (para === '') { out.push(''); return; }
            var line = '';
            para.split(' ').forEach(function (word) {
                var test = line ? line + ' ' + word : word;
                if (measure(test) <= maxW) { line = test; return; }
                if (line) { out.push(line); line = ''; }
                if (measure(word) <= maxW) { line = word; return; }
                var chunk = '';
                Array.from(word).forEach(function (ch) {
                    if (measure(chunk + ch) > maxW && chunk) { out.push(chunk); chunk = ch; } else chunk += ch;
                });
                line = chunk;
            });
            out.push(line);
        });
        return out;
    }

    function hexToRgb(hex) {
        var h = String(hex).replace('#', '');
        if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
        var n = parseInt(h, 16);
        return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    }
    function luminance(hex) {
        var c = hexToRgb(hex);
        return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
    }
    // teks gelap di atas warna terang dan sebaliknya
    function contrastText(bgHex) { return luminance(bgHex) > 0.6 ? '#111111' : '#ffffff'; }

    // Ukuran font teks (pecahan lebar bingkai) dibatasi supaya tidak kecil/besar absurd
    function clampTextSize(sz) { return clamp(Number(sz) || 0.07, 0.03, 0.2); }

    return {
        OUT_W: OUT_W, OUT_H: OUT_H, MAX_ZOOM: MAX_ZOOM,
        clamp: clamp, baseScale: baseScale, imageRect: imageRect, clampTransform: clampTransform,
        wrapText: wrapText, hexToRgb: hexToRgb, luminance: luminance, contrastText: contrastText, clampTextSize: clampTextSize
    };
});
