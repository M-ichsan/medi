/* =================================================
   MEDI POST COMPOSER — buat postingan "campuran IG + FB":
   - banyak foto (maks 10) -> tampil sebagai carousel < > di feed
   - editor per foto: FILTER, UKURAN (rasio + zoom + geser/crop), TEKS (gambar + teks), urutkan/hapus
   - satu fungsi render() dipakai preview & ekspor, jadi hasil di layar = hasil yang diunggah
   Bergantung pada: story-core.js (matematika crop), medi-core.js (mediEscape). Dibuka lewat MediComposer.open().
   ================================================= */
(function () {
    'use strict';
    var C = window.StoryCore;
    if (!C) { console.warn('post-composer: StoryCore tidak ada'); return; }

    var MAX_VIDEO_S = 60, MAX_VIDEO_BYTES = 40 * 1024 * 1024;
    var MAX_PHOTOS = 10, OUT_W = 1080, SRC_MAX = 2560, MAX_CAPTION = 2000, MAX_TEXTS = 8;
    var SANS = '"Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif';
    var COLORS = ['#ffffff', '#111111', '#00e5ff', '#ff3df2', '#ffe600', '#18d66b', '#ff3b5c', '#3b82ff'];
    var TEXT_STYLES = [['plain', 'POLOS'], ['box', 'KOTAK'], ['outline', 'OUTLINE'], ['y2k', 'Y2K'], ['neon', 'NEON']];
    var FILTERS = [['none', 'ASLI'], ['mono', 'MONO'], ['noir', 'NOIR'], ['warm', 'HANGAT'], ['cool', 'DINGIN'], ['fade', 'PUDAR'],
        ['vivid', 'VIVID'], ['dream', 'DREAM'], ['chrome', 'CHROME'], ['scan', 'SCAN'], ['vig', 'VIGNET'], ['grain', 'GRAIN']];
    var ASPECTS = [['orig', 'ASLI'], ['1:1', '1:1'], ['4:5', '4:5'], ['16:9', '16:9']];
    var ASPECT_VAL = { '1:1': 1, '4:5': 0.8, '16:9': 16 / 9 };

    var S = null;            // state sesi composer (null = tertutup)
    var R = {};              // referensi DOM
    var nextId = 1;

    // ---------- util ----------
    function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
    function btn(label, cls, fn) { var b = el('button', cls, label); b.type = 'button'; b.onclick = fn; return b; }
    function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
    var toastTimer;
    function toast(msg, bad) {
        if (!R.toast) return;
        R.toast.textContent = msg; R.toast.className = 'pc-toast show' + (bad ? ' bad' : '');
        clearTimeout(toastTimer); toastTimer = setTimeout(function () { R.toast.className = 'pc-toast'; }, 2800);
    }
    function getMe() { try { return localStorage.getItem('loggedInUser'); } catch (_) { return null; } }
    function cur() { return S && S.photos[S.cur] || null; }
    function selText(ph) { return ph && ph.texts.find(function (t) { return t.id === ph.sel; }) || null; }
    function dirty() { return !!S && !S.done && (S.photos.length > 0 || !!S.video || R.caption.value.trim().length > 0); }

    // rasio bingkai: ASLI = rasio foto, dibatasi 4:5 .. 1.91:1 (seperti IG) supaya post tidak jadi sangat tinggi/lebar
    function ratioOf(ph) {
        if (ASPECT_VAL[ph.aspect]) return ASPECT_VAL[ph.aspect];
        return clamp(ph.src.width / ph.src.height, 0.8, 1.91);
    }

    // ---------- filter (operasi blend kanvas: hasil identik di preview & ekspor) ----------
    var noiseTile = null;
    function getNoise() {
        if (noiseTile) return noiseTile;
        var n = document.createElement('canvas'); n.width = n.height = 160;
        var x = n.getContext('2d'), d = x.createImageData(160, 160);
        for (var i = 0; i < d.data.length; i += 4) { var v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
        x.putImageData(d, 0, 0); noiseTile = n; return n;
    }
    function fillBlend(c, W, H, fill, mode, alpha) { c.save(); c.globalCompositeOperation = mode; c.globalAlpha = alpha == null ? 1 : alpha; c.fillStyle = fill; c.fillRect(0, 0, W, H); c.restore(); }
    function selfBlend(c, W, H, mode, alpha) { c.save(); c.globalCompositeOperation = mode; c.globalAlpha = alpha; c.drawImage(c.canvas, 0, 0, W, H); c.restore(); }
    function vignette(c, W, H, a) {
        var g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.hypot(W, H) / 2);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,' + a + ')');
        fillBlend(c, W, H, g, 'source-over', 1);
    }
    function applyFilter(c, W, H, key) {
        switch (key) {
            case 'mono': fillBlend(c, W, H, '#808080', 'saturation', 1); break;
            case 'noir': fillBlend(c, W, H, '#808080', 'saturation', 1); selfBlend(c, W, H, 'overlay', 0.55); vignette(c, W, H, 0.55); break;
            case 'warm': fillBlend(c, W, H, '#ff9a3c', 'soft-light', 0.6); fillBlend(c, W, H, '#ffb347', 'overlay', 0.1); break;
            case 'cool': fillBlend(c, W, H, '#3c8cff', 'soft-light', 0.6); break;
            case 'fade': fillBlend(c, W, H, '#808080', 'saturation', 0.35); fillBlend(c, W, H, '#ffffff', 'source-over', 0.14); break;
            case 'vivid': selfBlend(c, W, H, 'soft-light', 0.7); selfBlend(c, W, H, 'overlay', 0.2); break;
            case 'dream': {
                var g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#ff3df2'); g.addColorStop(1, '#00e5ff');
                fillBlend(c, W, H, g, 'soft-light', 0.85); fillBlend(c, W, H, '#ffffff', 'source-over', 0.05); break;
            }
            case 'chrome': {
                var g2 = c.createLinearGradient(0, 0, 0, H);
                g2.addColorStop(0, 'rgba(255,255,255,.28)'); g2.addColorStop(0.45, 'rgba(255,255,255,0)'); g2.addColorStop(1, 'rgba(0,0,0,.22)');
                fillBlend(c, W, H, '#9fb8c8', 'soft-light', 0.4); fillBlend(c, W, H, g2, 'source-over', 1); break;
            }
            case 'scan': {
                var p = Math.max(2, W * 0.008);
                c.save(); c.fillStyle = 'rgba(0,0,0,.2)';
                for (var y = 0; y < H; y += p) c.fillRect(0, y, W, p * 0.4);
                c.restore(); break;
            }
            case 'vig': vignette(c, W, H, 0.6); break;
            case 'grain': {
                c.save(); c.globalCompositeOperation = 'overlay'; c.globalAlpha = 0.4;
                var s = W / 1080; c.scale(s, s); c.fillStyle = c.createPattern(getNoise(), 'repeat'); c.fillRect(0, 0, W / s, H / s); c.restore(); break;
            }
        }
    }

    // ---------- teks di atas foto ----------
    function fontFor(style, fs) {
        if (style === 'y2k') return (fs * 1.15) + 'px VT323, "Courier New", monospace';
        if (style === 'neon') return '900 ' + (fs * 0.9) + 'px Orbitron, ' + SANS;
        return '700 ' + fs + 'px ' + SANS;
    }
    function layoutText(c, it, W) {
        var fs = it.size * W, boxy = it.style === 'box' || it.style === 'y2k';
        var padX = boxy ? fs * 0.5 : fs * 0.1, padY = boxy ? fs * 0.28 : fs * 0.05;
        c.font = fontFor(it.style, fs);
        var lines = C.wrapText(function (s) { return c.measureText(s).width; }, it.text || ' ', W * 0.86 - padX * 2);
        var lh = fs * 1.22, tw = 0;
        lines.forEach(function (l) { tw = Math.max(tw, c.measureText(l).width); });
        return { fs: fs, lines: lines, lh: lh, w: tw + padX * 2, h: lines.length * lh + padY * 2, padX: padX, padY: padY };
    }
    function roundRect(c, x, y, w, h, r) {
        r = Math.min(r, w / 2, h / 2);
        c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
    }
    function drawText(c, it, W, H) {
        var L = layoutText(c, it, W), cx = it.x * W, cy = it.y * H;
        c.save(); c.translate(cx, cy); c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = fontFor(it.style, L.fs);
        if (it.style === 'box') { c.fillStyle = it.color; roundRect(c, -L.w / 2, -L.h / 2, L.w, L.h, L.fs * 0.3); c.fill(); }
        if (it.style === 'y2k') {
            c.fillStyle = 'rgba(10,10,10,.88)'; c.fillRect(-L.w / 2, -L.h / 2, L.w, L.h);
            c.lineWidth = Math.max(2, L.fs * 0.07); c.strokeStyle = it.color; c.strokeRect(-L.w / 2, -L.h / 2, L.w, L.h);
        }
        var y0 = -L.h / 2 + L.padY + L.lh / 2;
        L.lines.forEach(function (line, i) {
            var y = y0 + i * L.lh;
            if (it.style === 'plain') {
                c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = L.fs * 0.14; c.shadowOffsetY = L.fs * 0.04;
                c.fillStyle = it.color; c.fillText(line, 0, y);
            } else if (it.style === 'box') {
                c.fillStyle = C.contrastText(it.color); c.fillText(line, 0, y);
            } else if (it.style === 'outline') {
                c.lineJoin = 'round'; c.lineWidth = L.fs * 0.16; c.strokeStyle = it.color === '#111111' ? '#ffffff' : '#000000';
                c.strokeText(line, 0, y); c.fillStyle = it.color; c.fillText(line, 0, y);
            } else if (it.style === 'y2k') {
                c.fillStyle = it.color; c.fillText(line, 0, y);
            } else if (it.style === 'neon') {
                c.shadowColor = it.color; c.shadowBlur = L.fs * 0.5; c.fillStyle = '#ffffff';
                c.fillText(line, 0, y); c.fillText(line, 0, y);
            }
        });
        c.restore();
        return { x: (cx - L.w / 2) / W, y: (cy - L.h / 2) / H, w: L.w / W, h: L.h / H };
    }

    // ---------- RENDER: satu fungsi untuk preview, thumbnail, dan ekspor ----------
    function render(c, W, H, ph, o) {
        o = o || {};
        c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.shadowColor = 'transparent'; c.shadowBlur = 0;
        c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
        c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
        var t = C.clampTransform(W, H, ph.src.width, ph.src.height, { fit: 'cover', zoom: ph.zoom, ox: ph.ox, oy: ph.oy });
        var r = C.imageRect(W, H, ph.src.width, ph.src.height, t);
        c.drawImage(ph.src, r.x, r.y, r.w, r.h);
        applyFilter(c, W, H, o.filter || ph.filter);
        var nb = {};
        if (!o.noText) ph.texts.forEach(function (it) { nb[it.id] = drawText(c, it, W, H); });
        if (o.preview) {
            ph.bounds = nb;
            var s = selText(ph);
            if (s && nb[s.id]) {
                var b = nb[s.id]; c.save(); c.setLineDash([W * 0.015, W * 0.012]); c.lineWidth = Math.max(1.5, W * 0.004); c.strokeStyle = '#ffffff'; c.shadowColor = 'rgba(0,0,0,.8)'; c.shadowBlur = Math.max(2, W * 0.006);
                var pad = W * 0.012; c.strokeRect(b.x * W - pad, b.y * H - pad, b.w * W + pad * 2, b.h * H + pad * 2); c.restore();
            }
        }
    }

    // ---------- memuat foto ----------
    function loadFiles(list) {
        if (!S) return;
        var files = Array.prototype.slice.call(list || []);
        if (!files.length) return;
        if (S.video) return toast('Satu post: foto ATAU video. Hapus videonya dulu kalau mau pakai foto.', true);
        var room = MAX_PHOTOS - S.photos.length;
        if (room <= 0) return toast('Maksimal ' + MAX_PHOTOS + ' foto per post.', true);
        if (files.length > room) { toast('Hanya ' + room + ' foto lagi yang muat (maks ' + MAX_PHOTOS + ').', true); files = files.slice(0, room); }
        var chain = Promise.resolve(), firstNew = S.photos.length;
        files.forEach(function (f) { chain = chain.then(function () { return loadOne(f); }); });
        // pilih foto pertama yang baru ditambah (kalau tidak ada yang berhasil dimuat, tetap di posisi lama)
        chain.then(function () { if (S) { if (S.photos.length > firstNew) S.cur = firstNew; refresh(); } });
    }
    function loadOne(file) {
        return new Promise(function (resolve) {
            if (!/^image\/(jpeg|png|gif|webp)$/.test(file.type)) { toast('Format tidak didukung (pakai JPG, PNG, GIF, WEBP).', true); return resolve(); }
            var isGif = file.type === 'image/gif';
            if (isGif && file.size > 8 * 1024 * 1024) { toast('GIF maksimal 8 MB.', true); return resolve(); }
            var url = URL.createObjectURL(file), img = new Image();
            img.onload = function () {
                URL.revokeObjectURL(url);
                var k = Math.min(1, SRC_MAX / Math.max(img.naturalWidth, img.naturalHeight));
                var c = document.createElement('canvas');
                c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                if (S) S.photos.push({ id: nextId++, src: c, rawFile: isGif ? file : null, aspect: 'orig', zoom: 1, ox: 0, oy: 0, filter: 'none', texts: [], sel: null, bounds: {} });
                resolve();
            };
            img.onerror = function () { URL.revokeObjectURL(url); toast('Foto tidak bisa dibuka.', true); resolve(); };
            img.src = url;
        });
    }

    // ---------- video (maks 60 dtk, 40 MB; diunggah langsung ke Cloudinary lewat tiket bertanda tangan) ----------
    function loadVideo(file) {
        if (!S || !file) return;
        if (S.photos.length) return toast('Satu post: foto ATAU video. Hapus fotonya dulu kalau mau pakai video.', true);
        if (!/^video\//.test(file.type) && !/\.(mp4|mov|webm|m4v|3gp)$/i.test(file.name || '')) return toast('Itu bukan file video.', true);
        if (file.size > MAX_VIDEO_BYTES) return toast('Video maksimal 40 MB (sekarang ' + (file.size / 1048576).toFixed(1) + ' MB). Kompres atau potong dulu.', true);
        var url = URL.createObjectURL(file), probe = document.createElement('video');
        probe.preload = 'metadata'; probe.muted = true;
        var settled = false;
        function accept(d) {
            if (settled || !S) { if (!S) URL.revokeObjectURL(url); return; }
            settled = true;
            if (d && d > MAX_VIDEO_S + 0.5) { URL.revokeObjectURL(url); return toast('Video maksimal ' + MAX_VIDEO_S + ' detik (sekarang ' + Math.round(d) + ' dtk). Potong dulu.', true); }
            // durasi tidak terbaca browser (sebagian MP4): tetap boleh, server yang memeriksa durasi sebenarnya
            S.video = { file: file, url: url, duration: d || 0 };
            refresh();
        }
        probe.onloadedmetadata = function () {
            var d = probe.duration;
            if (isFinite(d) && d > 0) return accept(d);
            // trik: loncat jauh supaya browser menghitung durasi sebenarnya (MP4 dengan metadata di belakang)
            probe.ontimeupdate = function () { probe.ontimeupdate = null; var dd = probe.duration; accept(isFinite(dd) && dd > 0 ? dd : 0); };
            try { probe.currentTime = 1e101; } catch (_) { accept(0); }
            setTimeout(function () { accept(0); }, 2500);
        };
        probe.onerror = function () { URL.revokeObjectURL(url); toast('Video tidak bisa dibuka di browser ini. Coba format MP4.', true); };
        probe.src = url;
    }
    function dropVideo() {
        if (!S || !S.video || S.busy) return;
        try { R.vplayer.pause(); } catch (_) { }
        URL.revokeObjectURL(S.video.url); S.video = null; R.vplayer.removeAttribute('src'); R.vplayer.load(); refresh();
    }
    function fmtDur(s) { s = Math.round(s); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
    function postJson(url) {
        return fetch(url, { method: 'POST' }).then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (d) { if (!res.ok) throw new Error(d.error || 'Gagal menyiapkan unggahan video.'); return d; });
        });
    }
    // XHR (bukan fetch) supaya ada progres unggah
    function uploadToCloudinary(sig, file, onProgress) {
        return new Promise(function (resolve, reject) {
            var fd = new FormData();
            Object.keys(sig.params).forEach(function (k) { fd.append(k, sig.params[k]); });
            fd.append('api_key', sig.apiKey); fd.append('signature', sig.signature); fd.append('file', file);
            var x = new XMLHttpRequest(); S.xhr = x;
            x.open('POST', sig.uploadUrl);
            x.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded / e.total); };
            x.onload = function () {
                S.xhr = null;
                if (x.status >= 200 && x.status < 300) { var up = {}; try { up = JSON.parse(x.responseText); } catch (_) { } return resolve(up); }
                var msg = ''; try { msg = JSON.parse(x.responseText).error.message; } catch (_) { }
                reject(new Error(msg ? 'Unggah ditolak: ' + msg : 'Unggah video gagal (' + x.status + ').'));
            };
            x.onerror = function () { S.xhr = null; reject(new Error('Koneksi putus saat mengunggah video.')); };
            x.onabort = function () { S.xhr = null; reject(new Error('Unggahan dibatalkan.')); };
            x.send(fd);
        });
    }
    function submitVideo(caption) {
        R.prog.textContent = 'Menyiapkan unggahan…';
        postJson('/api/videos/sign').then(function (sig) {
            return uploadToCloudinary(sig, S.video.file, function (f) { R.prog.textContent = 'Mengunggah video… ' + Math.round(f * 100) + '%'; }).then(function (up) { sig.reported = up && Number(up.duration) > 0 ? Number(up.duration) : (S.video.duration || 0); return sig; });
        }).then(function (sig) {
            R.prog.textContent = 'Memposting…';
            var fd = new FormData(); fd.append('content', caption); fd.append('videoTicket', sig.ticket); if (sig.reported) fd.append('videoDuration', String(sig.reported));
            return fetch('/api/posts', { method: 'POST', body: fd });
        }).then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (d) { return { ok: res.ok, data: d }; });
        }).then(function (r) {
            if (!S) return;
            if (!r.ok) throw new Error(r.data && r.data.error || 'Gagal memposting.');
            S.done = true; close(true);
            if (typeof window.loadFeed === 'function') window.loadFeed();
        }).catch(function (err) {
            if (!S) return;
            S.busy = false; R.post.disabled = false; R.post.textContent = 'POSTING ▶'; R.prog.hidden = true;
            toast(err && err.message ? err.message : 'Koneksi bermasalah.', true);
        });
    }

    // ---------- ukuran kanvas preview ----------
    var pending = false;
    function schedule() { if (pending) return; pending = true; requestAnimationFrame(function () { pending = false; draw(); }); }
    function layoutCanvas() {
        var ph = cur(); if (!ph) return;
        var area = R.stageBox, maxW = Math.max(120, area.clientWidth - 4);
        var maxH = Math.max(200, Math.min(window.innerHeight * 0.5, 560));
        var r = ratioOf(ph), w = Math.min(maxW, maxH * r), h = w / r, dpr = Math.min(window.devicePixelRatio || 1, 2);
        R.cv.style.width = Math.round(w) + 'px'; R.cv.style.height = Math.round(h) + 'px';
        R.cv.width = Math.max(2, Math.round(w * dpr)); R.cv.height = Math.max(2, Math.round(h * dpr));
    }
    function draw() { var ph = cur(); if (S && ph) render(R.cv.getContext('2d'), R.cv.width, R.cv.height, ph, { preview: true }); }

    // ---------- render ulang UI ----------
    function refresh() {
        if (!S) return;
        var has = S.photos.length > 0, vid = !!S.video;
        R.drop.hidden = has || vid; R.stageWrap.hidden = !has; R.strip.hidden = !has; R.tabs.hidden = !has; R.pbody.hidden = !has;
        R.vwrap.hidden = !vid;
        R.hintNoPhoto.hidden = has || vid;
        if (vid) {
            if (R.vplayer.getAttribute('src') !== S.video.url) R.vplayer.src = S.video.url;
            R.vmeta.textContent = S.video.file.name + ' · ' + (S.video.duration ? fmtDur(S.video.duration) : '? dtk') + ' · ' + (S.video.file.size / 1048576).toFixed(1) + ' MB';
        }
        if (!has) { S.cur = 0; return; }
        S.cur = clamp(S.cur, 0, S.photos.length - 1);
        R.counter.textContent = (S.cur + 1) + ' / ' + S.photos.length;
        R.prev.hidden = R.next.hidden = S.photos.length < 2;
        R.prev.disabled = S.cur === 0; R.next.disabled = S.cur === S.photos.length - 1;
        buildStrip(); buildTabs(); buildPanel(); layoutCanvas(); schedule();
    }

    function buildStrip() {
        R.strip.textContent = '';
        S.photos.forEach(function (ph, i) {
            var b = el('button', 'pc-th' + (i === S.cur ? ' on' : '')); b.type = 'button'; b.setAttribute('aria-label', 'Foto ' + (i + 1));
            var c = document.createElement('canvas'), r = ratioOf(ph), h = 52, w = Math.round(h * r);
            c.width = w * 2; c.height = h * 2; c.style.width = w + 'px'; c.style.height = h + 'px';
            render(c.getContext('2d'), c.width, c.height, ph, {});
            b.appendChild(c);
            b.appendChild(el('i', '', String(i + 1)));
            b.onclick = function () { S.cur = i; refresh(); };
            R.strip.appendChild(b);
        });
        if (S.photos.length < MAX_PHOTOS) R.strip.appendChild(btn('+', 'pc-th pc-th-add', function () { R.file.click(); }));
    }

    function buildTabs() {
        R.tabs.textContent = '';
        var ph = cur();
        [['filter', 'FILTER'], ['fit', 'UKURAN'], ['text', 'TEKS'], ['photo', 'FOTO']].forEach(function (t) {
            R.tabs.appendChild(btn(t[1], 'pc-tab' + (S.tab === t[0] ? ' on' : ''), function () { S.tab = t[0]; buildTabs(); buildPanel(); }));
        });
        if (ph && ph.rawFile) S.tab = S.tab === 'photo' ? 'photo' : 'photo';
    }

    function buildPanel() {
        var p = R.pbody, ph = cur(); p.textContent = '';
        if (!ph) return;
        if (ph.rawFile && S.tab !== 'photo') {
            p.appendChild(el('div', 'pc-hint', 'GIF diunggah apa adanya (animasi tetap jalan), jadi tidak bisa difilter / dicrop / diberi teks. Pakai tab FOTO untuk mengatur urutan atau menghapus.'));
            return;
        }
        if (S.tab === 'filter') panelFilter(p, ph);
        else if (S.tab === 'fit') panelFit(p, ph);
        else if (S.tab === 'text') panelText(p, ph);
        else panelPhoto(p, ph);
    }

    function panelFilter(p, ph) {
        var row = el('div', 'pc-thumbs');
        FILTERS.forEach(function (f) {
            var b = el('button', 'pc-fth' + (ph.filter === f[0] ? ' on' : '')); b.type = 'button';
            var c = document.createElement('canvas'); c.width = 112; c.height = 112;
            // thumbnail filter: potongan tengah foto (persegi)
            var cx = c.getContext('2d'), m = Math.min(ph.src.width, ph.src.height);
            cx.drawImage(ph.src, (ph.src.width - m) / 2, (ph.src.height - m) / 2, m, m, 0, 0, 112, 112);
            applyFilter(cx, 112, 112, f[0]);
            b.appendChild(c); b.appendChild(el('span', '', f[1]));
            b.onclick = function () { ph.filter = f[0]; buildPanel(); buildStrip(); schedule(); };
            row.appendChild(b);
        });
        p.appendChild(row);
    }

    function panelFit(p, ph) {
        var r1 = el('div', 'pc-row'); r1.appendChild(el('span', 'pc-lbl', 'RASIO'));
        ASPECTS.forEach(function (a) {
            r1.appendChild(btn(a[1], 'pc-chip' + (ph.aspect === a[0] ? ' on' : ''), function () { ph.aspect = a[0]; ph.ox = ph.oy = 0; ph.zoom = 1; buildPanel(); buildStrip(); layoutCanvas(); schedule(); }));
        });
        var r2 = el('div', 'pc-row'); r2.appendChild(el('span', 'pc-lbl', 'ZOOM'));
        var rg = el('input'); rg.type = 'range'; rg.min = '1'; rg.max = '4'; rg.step = '0.01'; rg.value = String(ph.zoom); rg.setAttribute('aria-label', 'Zoom');
        rg.oninput = function () { ph.zoom = parseFloat(rg.value); schedule(); };
        rg.onchange = function () { buildStrip(); };
        r2.appendChild(rg);
        r2.appendChild(btn('RESET', 'pc-chip', function () { ph.zoom = 1; ph.ox = ph.oy = 0; buildPanel(); buildStrip(); schedule(); }));
        p.appendChild(r1); p.appendChild(r2);
        p.appendChild(el('div', 'pc-hint', 'Geser foto di kanvas untuk memilih bagian yang dipotong. Scroll mouse / slider untuk zoom.'));
        ph._zoomInput = rg;
    }

    function panelText(p, ph) {
        var sel = selText(ph);
        var addRow = el('div', 'pc-row');
        var add = btn('+ TAMBAH TEKS', 'pc-btn acc', function () {
            if (ph.texts.length >= MAX_TEXTS) return toast('Maksimal ' + MAX_TEXTS + ' teks per foto.', true);
            var it = { id: nextId++, text: 'Teks', x: 0.5, y: 0.5, size: 0.08, color: '#ffffff', style: 'plain' };
            ph.texts.push(it); ph.sel = it.id; buildPanel(); buildStrip(); schedule();
            setTimeout(function () { var i = p.querySelector('.pc-tin'); if (i) { i.focus(); i.select(); } }, 30);
        });
        addRow.appendChild(add);
        if (ph.texts.length > 1) {
            ph.texts.forEach(function (t, i) {
                addRow.appendChild(btn(String(i + 1), 'pc-chip' + (ph.sel === t.id ? ' on' : ''), function () { ph.sel = t.id; buildPanel(); schedule(); }));
            });
        }
        p.appendChild(addRow);
        if (!sel) { p.appendChild(el('div', 'pc-hint', 'Tambah teks, lalu seret di kanvas untuk memindahkannya. Pilih gaya Y2K / NEON biar tetap sharp.')); return; }
        var ti = el('textarea', 'pc-tin'); ti.rows = 2; ti.maxLength = 120; ti.value = sel.text; ti.placeholder = 'Ketik teks…';
        ti.oninput = function () { sel.text = ti.value; schedule(); };
        ti.onchange = function () { buildStrip(); };
        p.appendChild(ti);
        var r1 = el('div', 'pc-row');
        TEXT_STYLES.forEach(function (s) { r1.appendChild(btn(s[1], 'pc-chip' + (sel.style === s[0] ? ' on' : ''), function () { sel.style = s[0]; buildPanel(); buildStrip(); schedule(); })); });
        var r2 = el('div', 'pc-row');
        COLORS.forEach(function (c) { var d = btn('', 'pc-dot' + (sel.color === c ? ' on' : ''), function () { sel.color = c; buildPanel(); buildStrip(); schedule(); }); d.style.background = c; d.setAttribute('aria-label', 'Warna ' + c); r2.appendChild(d); });
        var r3 = el('div', 'pc-row'); r3.appendChild(el('span', 'pc-lbl', 'UKURAN'));
        var rg = el('input'); rg.type = 'range'; rg.min = '3'; rg.max = '20'; rg.step = '0.5'; rg.value = String(Math.round(sel.size * 100)); rg.setAttribute('aria-label', 'Ukuran teks');
        rg.oninput = function () { sel.size = C.clampTextSize(parseFloat(rg.value) / 100); schedule(); };
        rg.onchange = function () { buildStrip(); };
        r3.appendChild(rg);
        r3.appendChild(btn('HAPUS', 'pc-chip', function () { ph.texts = ph.texts.filter(function (t) { return t.id !== sel.id; }); ph.sel = ph.texts.length ? ph.texts[ph.texts.length - 1].id : null; buildPanel(); buildStrip(); schedule(); }));
        p.appendChild(r1); p.appendChild(r2); p.appendChild(r3);
    }

    function panelPhoto(p, ph) {
        var i = S.cur, n = S.photos.length;
        var r = el('div', 'pc-row');
        var left = btn('◀ GESER', 'pc-chip', function () { var t = S.photos[i - 1]; S.photos[i - 1] = S.photos[i]; S.photos[i] = t; S.cur = i - 1; refresh(); });
        var right = btn('GESER ▶', 'pc-chip', function () { var t = S.photos[i + 1]; S.photos[i + 1] = S.photos[i]; S.photos[i] = t; S.cur = i + 1; refresh(); });
        left.disabled = i === 0; right.disabled = i === n - 1;
        r.appendChild(left); r.appendChild(right);
        r.appendChild(btn('HAPUS FOTO', 'pc-chip bad', function () { S.photos.splice(i, 1); S.cur = Math.max(0, i - 1); refresh(); }));
        p.appendChild(r);
        var r2 = el('div', 'pc-row');
        var add = btn('+ TAMBAH FOTO (' + n + '/' + MAX_PHOTOS + ')', 'pc-btn', function () { R.file.click(); });
        add.disabled = n >= MAX_PHOTOS;
        r2.appendChild(add);
        p.appendChild(r2);
        p.appendChild(el('div', 'pc-hint', 'Urutan foto = urutan geser < > di feed.'));
    }

    // ---------- interaksi kanvas: seret teks / geser foto, scroll = zoom ----------
    var drag = null;
    function localXY(e) { var b = R.cv.getBoundingClientRect(); return { x: (e.clientX - b.left) / b.width, y: (e.clientY - b.top) / b.height, w: b.width, h: b.height }; }
    function hitText(ph, pt) {
        for (var i = ph.texts.length - 1; i >= 0; i--) {
            var b = ph.bounds && ph.bounds[ph.texts[i].id];
            if (b && pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) return ph.texts[i];
        }
        return null;
    }
    function bindCanvas() {
        var cv = R.cv;
        cv.addEventListener('pointerdown', function (e) {
            var ph = cur(); if (!ph) return;
            cv.setPointerCapture(e.pointerId);
            var pt = localXY(e), t = ph.rawFile ? null : hitText(ph, pt);
            if (t) {
                ph.sel = t.id; drag = { kind: 'text', t: t, dx: t.x - pt.x, dy: t.y - pt.y };
                if (S.tab === 'text') buildPanel();
            } else if (!ph.rawFile) {
                drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: ph.ox, oy: ph.oy, w: pt.w, h: pt.h };
                if (ph.sel) { ph.sel = null; if (S.tab === 'text') buildPanel(); }
            }
            schedule();
        });
        cv.addEventListener('pointermove', function (e) {
            var ph = cur(); if (!drag || !ph) return;
            if (drag.kind === 'text') {
                var pt = localXY(e);
                drag.t.x = clamp(pt.x + drag.dx, 0.04, 0.96); drag.t.y = clamp(pt.y + drag.dy, 0.04, 0.96);
            } else {
                ph.ox = drag.ox + (e.clientX - drag.sx) / drag.w; ph.oy = drag.oy + (e.clientY - drag.sy) / drag.h;
                var t = C.clampTransform(R.cv.width, R.cv.height, ph.src.width, ph.src.height, { fit: 'cover', zoom: ph.zoom, ox: ph.ox, oy: ph.oy });
                ph.ox = t.ox; ph.oy = t.oy;
            }
            schedule();
        });
        function up() { if (drag) { drag = null; buildStrip(); } }
        cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
        cv.addEventListener('wheel', function (e) {
            var ph = cur(); if (!ph || ph.rawFile) return;
            e.preventDefault();
            ph.zoom = clamp(ph.zoom * (e.deltaY < 0 ? 1.06 : 1 / 1.06), 1, 4);
            var t = C.clampTransform(R.cv.width, R.cv.height, ph.src.width, ph.src.height, { fit: 'cover', zoom: ph.zoom, ox: ph.ox, oy: ph.oy });
            ph.ox = t.ox; ph.oy = t.oy;
            if (ph._zoomInput) ph._zoomInput.value = String(ph.zoom);
            schedule();
        }, { passive: false });
    }

    // ---------- kirim ----------
    function exportPhoto(ph, idx) {
        return new Promise(function (resolve, reject) {
            if (ph.rawFile) return resolve(ph.rawFile);
            var r = ratioOf(ph), W = OUT_W, H = Math.round(W / r), c = document.createElement('canvas');
            c.width = W; c.height = H;
            render(c.getContext('2d'), W, H, ph, {});
            c.toBlob(function (b) {
                if (!b) return reject(new Error('export'));
                resolve(new File([b], 'post-' + (idx + 1) + '.jpg', { type: 'image/jpeg' }));
            }, 'image/jpeg', 0.9);
        });
    }

    function submit() {
        if (!S || S.busy) return;
        var caption = R.caption.value.trim();
        if (!caption && !S.photos.length && !S.video) return toast('Tulis sesuatu atau tambahkan foto / video dulu.', true);
        if (caption.length > MAX_CAPTION) return toast('Caption maksimal ' + MAX_CAPTION + ' karakter.', true);
        S.busy = true; R.post.disabled = true; R.post.textContent = 'MENGUNGGAH…';
        if (S.video) { R.prog.hidden = false; return submitVideo(caption); }
        R.prog.hidden = false; R.prog.textContent = S.photos.length ? 'Menyiapkan ' + S.photos.length + ' foto…' : '';
        Promise.all(S.photos.map(exportPhoto)).then(function (files) {
            var fd = new FormData();
            fd.append('content', caption);
            files.forEach(function (f) { fd.append('images', f, f.name); });
            if (files.length) R.prog.textContent = 'Mengunggah ' + files.length + ' foto…';
            return fetch('/api/posts', { method: 'POST', body: fd });
        }).then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (d) { return { ok: res.ok, data: d }; });
        }).then(function (r) {
            if (!S) return;
            if (!r.ok) throw new Error(r.data && r.data.error || 'Gagal memposting.');
            S.done = true; close(true);
            if (typeof window.loadFeed === 'function') window.loadFeed();
        }).catch(function (err) {
            if (!S) return;
            S.busy = false; R.post.disabled = false; R.post.textContent = 'POSTING ▶'; R.prog.hidden = true;
            toast(err && err.message ? err.message : 'Koneksi bermasalah.', true);
        });
    }

    // ---------- bangun & buka/tutup ----------
    function injectCss() {
        if (document.getElementById('pc-css')) return;
        var st = el('style'); st.id = 'pc-css';
        st.textContent = [
            '.pc-overlay{position:fixed;inset:0;z-index:100050;background:rgba(0,0,0,.78);display:flex;align-items:center;justify-content:center;padding:14px;backdrop-filter:blur(3px)}',
            '.pc-overlay *{box-sizing:border-box}',
            '.pc-overlay [hidden]{display:none !important}',
            '.pc-head,.pc-stagebox,.pc-tabs,.pc-strip{user-select:none;-webkit-user-select:none}',
            '.pc-box{position:relative;width:min(960px,100%);max-height:calc(100dvh - 28px);display:flex;flex-direction:column;background:linear-gradient(180deg,var(--ms-gbg-f7f7f7,#f7f7f7),var(--ms-gbg-dcdcdc,#dcdcdc));border:3px solid var(--ms-line,#111);box-shadow:6px 6px 0 var(--ms-shadow,#111);color:var(--ms-ink,#111);font-family:"VT323",monospace;clip-path:polygon(14px 0,100% 0,100% calc(100% - 14px),calc(100% - 14px) 100%,0 100%,0 14px)}',
            '.pc-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;background:#111;color:#fff;flex:0 0 auto}',
            '.pc-head b{font-family:"Orbitron",sans-serif;font-size:.7rem;letter-spacing:3px;font-weight:700}',
            '.pc-x{background:none;border:0;color:#fff;font-size:1.3rem;cursor:pointer;min-width:36px;min-height:36px;line-height:1}',
            '.pc-body{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:16px;padding:16px;overflow-y:auto;min-height:0}',
            '.pc-col{min-width:0;display:flex;flex-direction:column;gap:10px}',
            '.pc-drop{border:2px dashed var(--ms-line,#111);background:rgba(255,255,255,.7);min-height:260px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;text-align:center;padding:20px}',
            '.pc-drop.drag{background:var(--ms-surface,#fff);outline:3px solid var(--ms-line,#111);outline-offset:-6px}',
            '.pc-drop .big{font-family:"Orbitron",sans-serif;font-size:.7rem;letter-spacing:2px}',
            '.pc-drop .sub{color:var(--ms-gt-555555,#555);font-size:1.15rem}',
            '.pc-stagewrap{position:relative;display:flex;flex-direction:column;gap:8px}',
            '.pc-stagebox{display:flex;align-items:center;justify-content:center;background:#111;padding:8px;position:relative;min-height:200px}',
            '.pc-cv{display:block;touch-action:none;background:#000;cursor:grab;box-shadow:0 0 0 2px #fff}',
            '.pc-cv:active{cursor:grabbing}',
            '.pc-nav{position:absolute;top:50%;transform:translateY(-50%);width:36px;height:52px;background:rgba(17,17,17,.82);color:#fff;border:2px solid #fff;font-size:1.5rem;cursor:pointer;z-index:2;line-height:1}',
            '.pc-nav:disabled{opacity:.3;cursor:default}',
            '.pc-nav.l{left:10px}.pc-nav.r{right:10px}',
            '.pc-counter{position:absolute;top:14px;right:14px;background:rgba(17,17,17,.85);color:#fff;font-family:"Orbitron",sans-serif;font-size:.5rem;letter-spacing:1px;padding:5px 8px;z-index:2}',
            '.pc-strip{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 6px;scrollbar-width:thin}',
            '.pc-th{flex:0 0 auto;position:relative;background:var(--ms-surface,#fff);border:2px solid var(--ms-line,#111);padding:0;cursor:pointer;display:block;line-height:0}',
            '.pc-th canvas{display:block}',
            '.pc-th i{position:absolute;left:0;top:0;background:#111;color:#fff;font:normal .75rem "Orbitron",sans-serif;padding:1px 4px;line-height:1.2}',
            '.pc-th.on{box-shadow:0 0 0 2px #fff,0 0 0 5px var(--ms-shadow,#111)}',
            '.pc-th-add{width:52px;height:56px;font:700 1.6rem "Orbitron",sans-serif;line-height:1;color:var(--ms-ink,#111);background:var(--ms-gbg-eeeeee,#eee)}',
            '.pc-user{display:flex;align-items:center;gap:10px;font-family:"Orbitron",sans-serif;font-size:.62rem;letter-spacing:1px}',
            '.pc-av{width:34px;height:34px;border:2px solid var(--ms-line,#111);background:var(--ms-gbg-bbbbbb,#bbb) center/cover no-repeat;flex:0 0 auto}',
            '.pc-cap{width:100%;min-height:96px;max-height:200px;resize:vertical;background:var(--ms-surface,#fff);border:2px solid var(--ms-line,#111);padding:10px 12px;font:1.3rem/1.2 "VT323",monospace;color:var(--ms-ink,#111);outline:none}',
            '.pc-cap:focus{box-shadow:3px 3px 0 var(--ms-shadow,#111)}',
            '.pc-capmeta{display:flex;justify-content:space-between;font-family:"Orbitron",sans-serif;font-size:.42rem;letter-spacing:1px;color:var(--ms-gt-666666,#666)}',
            '.pc-tabs{display:flex;gap:6px}',
            '.pc-tab{flex:1;min-height:38px;background:var(--ms-gbg-e9e9e9,#e9e9e9);border:2px solid var(--ms-line,#111);font:700 .5rem "Orbitron",sans-serif;letter-spacing:1.5px;cursor:pointer;color:var(--ms-ink,#111)}',
            '.pc-tab.on{background:#111;color:#fff}',
            '.pc-pbody{height:178px;overflow-y:auto;overflow-x:hidden;background:rgba(255,255,255,.55);border:2px solid var(--ms-line,#111);padding:10px}',
            '.pc-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.pc-row+.pc-row{margin-top:10px}',
            '.pc-lbl{font:700 .45rem "Orbitron",sans-serif;letter-spacing:1.5px;color:var(--ms-gt-555555,#555);min-width:48px}',
            '.pc-chip{min-height:34px;padding:0 10px;background:var(--ms-surface,#fff);border:2px solid var(--ms-line,#111);font:700 .45rem "Orbitron",sans-serif;letter-spacing:1px;cursor:pointer;color:var(--ms-ink,#111)}',
            '.pc-chip.on{background:#111;color:#fff}.pc-chip:disabled{opacity:.35;cursor:default}',
            '.pc-chip.bad{color:#c00;border-color:#c00}',
            '.pc-dot{width:28px;height:28px;border-radius:50%;border:2px solid var(--ms-line,#111);padding:0;cursor:pointer}',
            '.pc-dot.on{box-shadow:0 0 0 2px #fff,0 0 0 5px var(--ms-shadow,#111)}',
            '.pc-pbody input[type=range]{flex:1;min-width:110px;accent-color:#111}',
            '.pc-hint{color:var(--ms-gt-555555,#555);font-size:1.1rem;line-height:1.1;margin-top:8px}',
            '.pc-tin{width:100%;margin:8px 0;background:var(--ms-surface,#fff);border:2px solid var(--ms-line,#111);padding:6px 8px;font:1.2rem/1.1 "VT323",monospace;resize:none;outline:none;color:var(--ms-ink,#111)}',
            '.pc-thumbs{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 6px}',
            '.pc-fth{flex:0 0 auto;width:64px;background:none;border:2px solid transparent;padding:2px;display:flex;flex-direction:column;align-items:center;gap:3px;cursor:pointer}',
            '.pc-fth canvas{width:56px;height:56px;display:block;background:var(--ms-gbg-cccccc,#ccc)}',
            '.pc-fth span{font:700 .4rem "Orbitron",sans-serif;letter-spacing:1px;color:var(--ms-gt-444444,#444)}',
            '.pc-fth.on{border-color:var(--ms-line,#111);background:var(--ms-surface,#fff)}',
            '.pc-foot{display:flex;align-items:center;gap:10px;padding:12px 16px;border-top:2px solid var(--ms-line,#111);background:rgba(255,255,255,.6);flex:0 0 auto}',
            '.pc-vwrap{display:flex;flex-direction:column;gap:8px}',
            '.pc-vplayer{display:block;width:100%;max-height:min(56dvh,520px);background:#000;border:2px solid var(--ms-line,#111);box-shadow:0 0 0 2px #fff}',
            '.pc-prog{flex:1;color:var(--ms-gt-555555,#555);font-size:1.1rem}',
            '.pc-btn{min-height:42px;padding:0 16px;background:var(--ms-surface,#fff);border:2px solid var(--ms-line,#111);font:700 .55rem "Orbitron",sans-serif;letter-spacing:2px;cursor:pointer;color:var(--ms-ink,#111);clip-path:polygon(8px 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%,0 8px)}',
            '.pc-btn.acc{background:#111;color:#fff}.pc-btn:disabled{opacity:.45;cursor:default}',
            '.pc-toast{position:absolute;left:50%;bottom:72px;transform:translateX(-50%) translateY(8px);background:#111;color:#fff;padding:9px 14px;font:1.15rem "VT323",monospace;opacity:0;pointer-events:none;transition:.2s;max-width:90%;text-align:center;z-index:5;border:2px solid #fff}',
            '.pc-toast.show{opacity:1;transform:translateX(-50%)}.pc-toast.bad{border-color:#ff3b5c}',
            '@media (max-width:760px){.pc-overlay{padding:0;align-items:stretch}.pc-box{max-height:100dvh;height:100dvh;clip-path:none;border-width:0;box-shadow:none}.pc-body{grid-template-columns:1fr;padding:12px}.pc-pbody{height:168px}}'
        ].join('\n');
        document.head.appendChild(st);
    }

    function build() {
        injectCss();
        var ov = el('div', 'pc-overlay'); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Postingan baru');
        var box = el('div', 'pc-box');
        var head = el('div', 'pc-head'); head.appendChild(el('b', '', '[ POSTINGAN_BARU ]'));
        var x = el('button', 'pc-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Tutup'); x.onclick = function () { close(false); }; head.appendChild(x);

        var body = el('div', 'pc-body');
        // kolom kiri: foto
        var left = el('div', 'pc-col');
        R.drop = el('div', 'pc-drop');
        R.drop.appendChild(el('div', 'big', '[ TAMBAH FOTO ]'));
        R.drop.appendChild(el('div', 'sub', 'Seret foto ke sini, tempel (Ctrl+V), atau pilih dari galeri. Sampai ' + MAX_PHOTOS + ' foto.'));
        var dropBtns = el('div', 'pc-row'); dropBtns.style.justifyContent = 'center';
        dropBtns.append(btn('PILIH FOTO', 'pc-btn acc', function () { R.file.click(); }), btn('PILIH VIDEO', 'pc-btn', function () { R.vfile.click(); }));
        R.drop.appendChild(dropBtns);
        R.drop.appendChild(el('div', 'sub', 'Video: maks 60 detik / 40 MB (MP4, MOV, WEBM). Akun minimal 3 hari.'));
        R.vwrap = el('div', 'pc-vwrap'); R.vwrap.hidden = true;
        R.vplayer = el('video', 'pc-vplayer'); R.vplayer.controls = true; R.vplayer.playsInline = true; R.vplayer.muted = true; R.vplayer.setAttribute('aria-label', 'Pratinjau video');
        R.vmeta = el('div', 'pc-hint');
        var vrow = el('div', 'pc-row'); vrow.append(btn('GANTI / HAPUS VIDEO', 'pc-chip bad', dropVideo));
        R.vwrap.append(R.vplayer, R.vmeta, vrow);
        R.stageWrap = el('div', 'pc-stagewrap');
        R.stageBox = el('div', 'pc-stagebox');
        R.cv = el('canvas', 'pc-cv'); R.cv.setAttribute('aria-label', 'Pratinjau foto');
        R.prev = btn('‹', 'pc-nav l', function () { S.cur = Math.max(0, S.cur - 1); refresh(); }); R.prev.setAttribute('aria-label', 'Foto sebelumnya');
        R.next = btn('›', 'pc-nav r', function () { S.cur = Math.min(S.photos.length - 1, S.cur + 1); refresh(); }); R.next.setAttribute('aria-label', 'Foto berikutnya');
        R.counter = el('div', 'pc-counter');
        R.stageBox.append(R.cv, R.prev, R.next, R.counter);
        R.strip = el('div', 'pc-strip');
        R.stageWrap.appendChild(R.stageBox);
        left.append(R.drop, R.vwrap, R.stageWrap, R.strip);

        // kolom kanan: caption + alat
        var right = el('div', 'pc-col');
        var user = el('div', 'pc-user');
        R.av = el('div', 'pc-av'); user.append(R.av, el('span', '', '> @' + (getMe() || '')));
        var capWrap = el('div'); capWrap.style.position = 'relative';
        R.caption = el('textarea', 'pc-cap'); R.caption.maxLength = MAX_CAPTION; R.caption.placeholder = 'Apa yang lagi kamu pikirin? Pakai @mention atau #hashtag…';
        var acDrop = el('div', 'autocomplete-dropdown'); acDrop.id = 'pc-ac'; acDrop.style.cssText = 'display:none;bottom:auto;top:100%;left:0;z-index:100060;';
        capWrap.append(R.caption, acDrop);
        var meta = el('div', 'pc-capmeta'); R.cnt = el('span', '', '0/' + MAX_CAPTION); meta.append(el('span', '', 'CAPTION'), R.cnt);
        R.caption.addEventListener('input', function () {
            R.cnt.textContent = R.caption.value.length + '/' + MAX_CAPTION;
            if (typeof window.handleAutocomplete === 'function') window.handleAutocomplete(R.caption, 'pc-ac');
        });
        R.hintNoPhoto = el('div', 'pc-hint', 'Post teks saja juga boleh. Tambah foto atau satu video (maks 60 detik) kalau mau.');
        R.tabs = el('div', 'pc-tabs'); R.pbody = el('div', 'pc-pbody');
        right.append(user, capWrap, meta, R.hintNoPhoto, R.tabs, R.pbody);
        body.append(left, right);

        var foot = el('div', 'pc-foot');
        R.prog = el('div', 'pc-prog'); R.prog.hidden = true;
        var cancel = btn('BATAL', 'pc-btn', function () { close(false); });
        R.post = btn('POSTING ▶', 'pc-btn acc', submit);
        foot.append(R.prog, cancel, R.post);

        R.toast = el('div', 'pc-toast'); R.toast.setAttribute('role', 'status');
        R.file = el('input'); R.file.type = 'file'; R.file.accept = 'image/jpeg,image/png,image/gif,image/webp'; R.file.multiple = true; R.file.hidden = true;
        R.file.onchange = function () { loadFiles(R.file.files); R.file.value = ''; };
        R.vfile = el('input'); R.vfile.type = 'file'; R.vfile.accept = 'video/mp4,video/quicktime,video/webm,video/x-m4v,video/3gpp,.mp4,.mov,.webm,.m4v,.3gp'; R.vfile.hidden = true;
        R.vfile.onchange = function () { loadVideo(R.vfile.files && R.vfile.files[0]); R.vfile.value = ''; };

        box.append(head, body, foot, R.toast, R.file, R.vfile);
        ov.appendChild(box);
        R.overlay = ov;

        // seret & lepas / tempel
        ['dragenter', 'dragover'].forEach(function (ev) { ov.addEventListener(ev, function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) { e.preventDefault(); R.drop.classList.add('drag'); } }); });
        ['dragleave', 'drop'].forEach(function (ev) { ov.addEventListener(ev, function () { R.drop.classList.remove('drag'); }); });
        ov.addEventListener('drop', function (e) {
            if (!(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length)) return;
            e.preventDefault();
            var f0 = e.dataTransfer.files[0];
            if (f0 && /^video\//.test(f0.type)) loadVideo(f0); else loadFiles(e.dataTransfer.files);
        });
        bindCanvas();
        document.body.appendChild(ov);
    }

    function onKey(e) { if (e.key === 'Escape' && S) { e.preventDefault(); close(false); } }
    function onPaste(e) {
        if (!S || !e.clipboardData) return;
        var imgs = Array.prototype.filter.call(e.clipboardData.files || [], function (f) { return /^image\//.test(f.type); });
        if (imgs.length) { e.preventDefault(); loadFiles(imgs); }
    }
    function onResize() { if (S && cur()) { layoutCanvas(); schedule(); } }

    function open() {
        if (S) return;
        var me = getMe();
        if (!me || me === 'null') { alert('[ SYSTEM_WARNING ]\nLogin dulu sebelum posting!'); return; }
        S = { photos: [], cur: 0, tab: 'filter', busy: false, done: false };
        build();
        // foto profil sendiri
        var src = document.getElementById('post-my-avatar');
        if (src && src.style.backgroundImage && src.style.backgroundImage !== 'none') R.av.style.backgroundImage = src.style.backgroundImage;
        refresh();
        document.addEventListener('keydown', onKey); document.addEventListener('paste', onPaste); window.addEventListener('resize', onResize);
        // font Y2K harus sudah siap sebelum dipakai di kanvas
        if (document.fonts && document.fonts.load) { document.fonts.load('20px VT323'); document.fonts.load('900 20px Orbitron'); }
        setTimeout(function () { R.caption.focus(); }, 50);
    }

    function close(force) {
        if (!S) return;
        if (!force && dirty() && !confirm('Buang postingan yang belum dikirim?')) return;
        document.removeEventListener('keydown', onKey); document.removeEventListener('paste', onPaste); window.removeEventListener('resize', onResize);
        if (S.xhr) { try { S.xhr.abort(); } catch (_) { } }
        if (S.video) { try { URL.revokeObjectURL(S.video.url); } catch (_) { } }
        if (R.overlay) R.overlay.remove();
        S = null; R = {}; drag = null;
    }

    window.MediComposer = { open: open, close: function () { close(true); }, _state: function () { return S; } };
})();
