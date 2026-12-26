/* =================================================
   POST MEDIA — carousel foto di post (dipakai home & profil).
   window.postMediaHtml(post) -> HTML; tombol ‹ ›, titik, swipe & panah keyboard lewat delegasi event.
   ================================================= */
(function () {
    'use strict';
    var esc = window.mediEscape || function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    function isHttp(u) { return typeof u === 'string' && /^https?:\/\//i.test(u); }

    /* ---------- carousel foto ---------- */
    var FULL = '<button type="button" class="pm-full" aria-label="Lihat foto penuh" hidden>&#10530; FULL</button>';
    var R_MIN = 4 / 5, R_MAX = 16 / 9;   // rasio bingkai: tidak lebih tinggi dari 4:5, tidak lebih lebar dari 16:9
    window.postMediaHtml = function (post) {
        if (post && post.video && isHttp(post.video.src)) return videoHtml(post.video);
        var imgs = (Array.isArray(post.images) && post.images.length ? post.images : (post.imageUrl ? [post.imageUrl] : [])).filter(isHttp);
        if (!imgs.length) return '';
        if (imgs.length === 1) {
            return '<div class="pm pm-one"><div class="pm-box"><img class="pm-img" src="' + esc(imgs[0]) + '" alt="Foto post" loading="lazy">' + FULL + '</div></div>';
        }
        var slides = imgs.map(function (u, i) { return '<div class="pm-slide"><img class="pm-img" src="' + esc(u) + '" alt="Foto ' + (i + 1) + ' dari ' + imgs.length + '" loading="' + (i ? 'lazy' : 'eager') + '" draggable="false"></div>'; }).join('');
        var dots = imgs.map(function (_, i) { return '<button type="button" class="pm-dot' + (i ? '' : ' on') + '" data-go="' + i + '" aria-label="Foto ' + (i + 1) + '"></button>'; }).join('');
        return '<div class="pm pm-multi" data-i="0" data-n="' + imgs.length + '"><div class="pm-view" tabindex="0" aria-roledescription="carousel" aria-label="Foto post">' +
            '<div class="pm-track">' + slides + '</div>' +
            '<button type="button" class="pm-nav l" data-d="-1" aria-label="Foto sebelumnya" hidden>&#8249;</button>' +
            '<button type="button" class="pm-nav r" data-d="1" aria-label="Foto berikutnya">&#8250;</button>' +
            '<div class="pm-count">1 / ' + imgs.length + '</div>' + FULL + '</div><div class="pm-dots">' + dots + '</div></div>';
    };
    // Setelah foto pertama termuat: bingkai mengikuti rasio aslinya, dibatasi 4:5 .. 16:9 (sisanya terpotong, bukan ruang putih).
    document.addEventListener('load', function (e) {
        var img = e.target; if (!img || img.tagName !== 'IMG' || !img.classList.contains('pm-img') || !img.naturalWidth) return;
        var pm = img.closest('.pm'); if (!pm) return;
        var r = img.naturalWidth / img.naturalHeight;
        var slide = img.closest('.pm-slide');
        if (!pm.hasAttribute('data-r') && (!slide || slide === pm.querySelector('.pm-slide'))) {
            var c = Math.min(Math.max(r, R_MIN), R_MAX);
            pm.setAttribute('data-r', c); pm.style.setProperty('--pm-r', c);
        }
        var fr = parseFloat(pm.getAttribute('data-r'));
        if (fr && Math.abs(r - fr) / fr > 0.02) pm.classList.add('pm-crop');
    }, true);
    // foto yang sudah ada di cache sebelum listener dipasang
    function scan() { Array.prototype.forEach.call(document.querySelectorAll('.pm-img'), function (i) { if (i.complete && i.naturalWidth && !i.closest('.pm').hasAttribute('data-r')) i.dispatchEvent(new Event('load')); }); }
    document.addEventListener('DOMContentLoaded', scan);


    /* ---------- video (satu per post): autoplay senyap saat terlihat, ketuk = jeda/main, tombol speaker = suara ---------- */
    function fmtDur(sec) { sec = Math.max(0, Math.round(+sec || 0)); return Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2); }
    function videoHtml(v) {
        var r = v.width && v.height ? Math.min(Math.max(v.width / v.height, R_MIN), R_MAX) : 16 / 9;
        var poster = isHttp(v.poster) ? ' poster="' + esc(v.poster) + '"' : '';
        return '<div class="pm pm-vid" data-r="' + r.toFixed(4) + '" style="--pm-r:' + r.toFixed(4) + '"><div class="pm-box">' +
            '<video class="pm-video" muted loop playsinline preload="none" webkit-playsinline' + poster + ' src="' + esc(v.src) + '"' + (isHttp(v.original) ? ' data-fallback="' + esc(v.original) + '"' : '') + '></video>' +
            '<button type="button" class="pm-vplay" aria-label="Putar video">&#9654;</button>' +
            '<button type="button" class="pm-vsnd" aria-label="Nyalakan suara" aria-pressed="false">' + ICON_MUTE + '</button>' +
            (v.duration ? '<div class="pm-vdur">' + fmtDur(v.duration) + '</div>' : '') +
            '</div></div>';
    }
    var ICON_SND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" aria-hidden="true">' + '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9c1.5 1.5 1.5 4.5 0 6M18.5 6.5c3 3 3 8 0 11"/></svg>', ICON_MUTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" aria-hidden="true">' + '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9l5 6M21 9l-5 6"/></svg>';
    var saveData = false;
    try { saveData = !!(navigator.connection && navigator.connection.saveData); } catch (_) { }
    var reduceMotion = false;
    try { reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { }
    var playing = null;
    function vState(vd) {
        var box = vd.closest('.pm'); if (!box) return;
        var pb = box.querySelector('.pm-vplay'); if (pb) pb.hidden = !vd.paused;
        var sb = box.querySelector('.pm-vsnd'); if (sb) { sb.innerHTML = vd.muted ? ICON_MUTE : ICON_SND; sb.setAttribute('aria-pressed', vd.muted ? 'false' : 'true'); sb.setAttribute('aria-label', vd.muted ? 'Nyalakan suara' : 'Matikan suara'); }
    }
    function vPlay(vd) {
        if (playing && playing !== vd) { try { playing.pause(); } catch (_) { } }
        playing = vd;
        var pr = vd.play(); if (pr && pr.catch) pr.catch(function () { vState(vd); });
    }
    var vio = null;
    function vObserve(vd) {
        if (vd._pmSeen) return; vd._pmSeen = true;
        vd.addEventListener('play', function () { vState(vd); }); vd.addEventListener('pause', function () { vState(vd); });
        vState(vd);
        if (vio) vio.observe(vd);
    }
    function vScan(root) { Array.prototype.forEach.call((root || document).querySelectorAll('.pm-video'), vObserve); }
    if ('IntersectionObserver' in window) {
        vio = new IntersectionObserver(function (entries) {
            entries.forEach(function (en) {
                var vd = en.target;
                if (en.intersectionRatio >= 0.6) { if (!saveData && !reduceMotion && !vd._pmUserPaused) vPlay(vd); }
                else if (!vd.paused) { try { vd.pause(); } catch (_) { } }
            });
        }, { threshold: [0, 0.6, 1] });
    }
    document.addEventListener('DOMContentLoaded', function () {
        vScan(document);
        if ('MutationObserver' in window) new MutationObserver(function (muts) {
            muts.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, function (n) { if (n.nodeType === 1) { if (n.classList && n.classList.contains('pm-video')) vObserve(n); else if (n.querySelector) vScan(n); } }); });
        }).observe(document.body, { childList: true, subtree: true });
    });
    // transkode MP4 belum selesai / gagal -> pakai file asli
    document.addEventListener('error', function (e) {
        var vd = e.target; if (!vd || vd.tagName !== 'VIDEO' || !vd.classList.contains('pm-video')) return;
        var fb = vd.getAttribute('data-fallback');
        if (fb && vd.getAttribute('src') !== fb) { vd.setAttribute('src', fb); vd.load(); if (!vd.paused || vd._pmWant) vPlay(vd); }
    }, true);
    document.addEventListener('click', function (e) {
        var t = e.target; if (!t.closest) return;
        var snd = t.closest('.pm-vsnd');
        var box = (snd || t).closest('.pm-vid'); if (!box) return;
        var vd = box.querySelector('.pm-video'); if (!vd) return;
        e.preventDefault(); e.stopPropagation();
        if (snd) { vd.muted = !vd.muted; vState(vd); return; }
        if (vd.paused) { vd._pmUserPaused = false; vd._pmWant = true; vPlay(vd); }
        else { vd._pmUserPaused = true; vd.pause(); }
    }, true);

    /* ---------- lightbox: foto penuh ---------- */
    var lb = null;
    function lbClose() { if (lb) { lb.el.remove(); lb = null; document.removeEventListener('keydown', lbKey, true); } }
    function lbShow(i) {
        i = (i + lb.list.length) % lb.list.length; lb.i = i;
        lb.img.src = lb.list[i];
        lb.count.textContent = lb.list.length > 1 ? (i + 1) + ' / ' + lb.list.length : '';
        lb.prev.hidden = lb.next.hidden = lb.list.length < 2;
    }
    function lbKey(e) {
        if (!lb) return;
        if (e.key === 'Escape') { e.stopPropagation(); lbClose(); }
        else if (e.key === 'ArrowRight') lbShow(lb.i + 1);
        else if (e.key === 'ArrowLeft') lbShow(lb.i - 1);
    }
    function lbOpen(list, i) {
        lbClose();
        var el = document.createElement('div'); el.className = 'pm-lb'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Foto penuh');
        el.innerHTML = '<button type="button" class="pm-lb-x" aria-label="Tutup">&#10005;</button><button type="button" class="pm-lb-n l" aria-label="Sebelumnya">&#8249;</button><img alt="Foto penuh"><button type="button" class="pm-lb-n r" aria-label="Berikutnya">&#8250;</button><div class="pm-lb-c"></div>';
        lb = { el: el, list: list, i: i, img: el.querySelector('img'), count: el.querySelector('.pm-lb-c'), prev: el.querySelector('.pm-lb-n.l'), next: el.querySelector('.pm-lb-n.r') };
        el.addEventListener('click', function (e) {
            if (e.target.closest('.pm-lb-x') || e.target === el) lbClose();
            else if (e.target.closest('.pm-lb-n.l')) lbShow(lb.i - 1);
            else if (e.target.closest('.pm-lb-n.r')) lbShow(lb.i + 1);
        });
        document.body.appendChild(el); document.addEventListener('keydown', lbKey, true); lbShow(i);
    }
    window.openPostLightbox = lbOpen;
    document.addEventListener('click', function (e) {
        var t = e.target; if (!t.closest || t.closest('.pm-nav, .pm-dot')) return;
        var hit = t.closest('.pm-full') || t.closest('.pm-img'); if (!hit) return;
        var pm = hit.closest('.pm'); if (!pm) return;
        var list = Array.prototype.map.call(pm.querySelectorAll('.pm-img'), function (i) { return i.currentSrc || i.src; }).filter(isHttp);
        if (!list.length) return;
        e.preventDefault(); e.stopPropagation();
        lbOpen(list, pm.classList.contains('pm-multi') ? +pm.getAttribute('data-i') : 0);
    }, true);

    function pmGo(pm, i) {
        var n = +pm.getAttribute('data-n'); i = Math.max(0, Math.min(n - 1, i));
        pm.setAttribute('data-i', i);
        pm.querySelector('.pm-track').style.transform = 'translateX(' + (-100 * i) + '%)';
        pm.querySelector('.pm-count').textContent = (i + 1) + ' / ' + n;
        pm.querySelector('.pm-nav.l').hidden = i === 0;
        pm.querySelector('.pm-nav.r').hidden = i === n - 1;
        Array.prototype.forEach.call(pm.querySelectorAll('.pm-dot'), function (d, k) { d.classList.toggle('on', k === i); });
    }
    document.addEventListener('click', function (e) {
        var nav = e.target.closest && e.target.closest('.pm-nav, .pm-dot'); if (!nav) return;
        var pm = nav.closest('.pm-multi'); if (!pm) return;
        var cur = +pm.getAttribute('data-i');
        pmGo(pm, nav.hasAttribute('data-go') ? +nav.getAttribute('data-go') : cur + (+nav.getAttribute('data-d')));
    });
    document.addEventListener('keydown', function (e) {
        if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || !e.target.closest) return;
        var pm = e.target.closest('.pm-multi'); if (!pm) return;
        e.preventDefault(); pmGo(pm, +pm.getAttribute('data-i') + (e.key === 'ArrowRight' ? 1 : -1));
    });
    // swipe di layar sentuh
    var sx = null, sy = null, spm = null;
    document.addEventListener('touchstart', function (e) { var pm = e.target.closest && e.target.closest('.pm-multi'); if (!pm || e.touches.length !== 1) { spm = null; return; } spm = pm; sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    document.addEventListener('touchend', function (e) {
        if (!spm) return; var t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4) pmGo(spm, +spm.getAttribute('data-i') + (dx < 0 ? 1 : -1));
        spm = null;
    }, { passive: true });


})();
