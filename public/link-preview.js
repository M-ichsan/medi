/* =================================================
   MEDI LINKS — link bisa dipencet, kartu pratinjau (gambar/logo situs), dan peringatan "keluar dari Medi".
   window.MediLinks.format(teksMentah, fungsiTeksBiasa, {preview:true})  -> HTML aman
     - teksMentah = teks ASLI (belum di-escape); fungsiTeksBiasa(potongan) meng-escape + @mention/#hashtag untuk potongan non-link
     - preview:true menambah kartu untuk link PERTAMA (dimuat malas saat mendekati layar)
   window.MediLinks.open(url)   -> peringatan lalu buka
   window.MediLinks.resetSkip() -> munculkan lagi peringatan yang pernah di-"jangan tampilkan lagi"
   ================================================= */
(function () {
    'use strict';
    var SKIP_KEY = 'medi_ext_skip';
    var URL_RE = /https?:\/\/[^\s<>"'`]+/gi;
    var SLD = { co: 1, com: 1, net: 1, org: 1, gov: 1, edu: 1, ac: 1, go: 1, or: 1, web: 1, sch: 1, biz: 1, my: 1 };

    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function skipped() { try { return localStorage.getItem(SKIP_KEY) === '1'; } catch (_) { return false; } }
    function setSkip(on) { try { if (on) localStorage.setItem(SKIP_KEY, '1'); else localStorage.removeItem(SKIP_KEY); } catch (_) { } }

    // ---------- deteksi URL ----------
    function trimUrl(u) {
        for (;;) {
            var last = u.charAt(u.length - 1), cut = false;
            if (/[.,;:!?*_~]/.test(last)) cut = true;
            else if (last === ')' && (u.match(/\(/g) || []).length < (u.match(/\)/g) || []).length) cut = true;
            else if (last === ']' && (u.match(/\[/g) || []).length < (u.match(/\]/g) || []).length) cut = true;
            else if (last === '}' && (u.match(/\{/g) || []).length < (u.match(/\}/g) || []).length) cut = true;
            if (!cut) return u;
            u = u.slice(0, -1);
        }
    }
    function parse(u) {
        if (!u || u.length > 2048) return null;
        try {
            var p = new URL(u);
            if (p.protocol !== 'http:' && p.protocol !== 'https:') return null;
            if (p.username || p.password) return null;
            if (p.hostname.indexOf('.') < 0 && p.hostname.indexOf(':') < 0) return null;
            return p;
        } catch (_) { return null; }
    }
    function shortText(p) {
        var t = p.hostname.replace(/^www\./, '') + (p.pathname === '/' ? '' : p.pathname) + p.search;
        return t.length > 56 ? t.slice(0, 55) + '…' : t;
    }
    function linkHtml(p) {
        return '<a class="ml-link" href="' + esc(p.href) + '" data-ml-url="' + esc(p.href) + '" target="_blank" rel="noopener noreferrer nofollow ugc" title="' + esc(p.href) + '">' + esc(shortText(p)) + '</a>';
    }
    function cardHolder(href) { return '<div class="ml-card" data-ml-pv="' + esc(href) + '"></div>'; }

    function format(raw, plain, opts) {
        raw = String(raw == null ? '' : raw); plain = plain || esc;
        var out = '', last = 0, first = null, m;
        URL_RE.lastIndex = 0;
        while ((m = URL_RE.exec(raw))) {
            var u = trimUrl(m[0]), p = parse(u);
            if (!p) continue;
            out += plain(raw.slice(last, m.index)) + linkHtml(p);
            last = m.index + u.length; URL_RE.lastIndex = last;
            if (!first) first = p.href;
        }
        out += plain(raw.slice(last));
        if (opts && opts.preview && first) out += cardHolder(first);
        return out;
    }

    // ---------- dialog "keluar dari Medi?" ----------
    function hostHtml(p) {
        var labels = p.hostname.split('.'), n = labels.length;
        if (n < 2 || /^[\d.]+$/.test(p.hostname) || p.hostname.indexOf(':') >= 0) return '<b>' + esc(p.hostname) + '</b>';
        var take = (n >= 3 && SLD[labels[n - 2]] && labels[n - 1].length === 2) ? 3 : 2;
        return esc(labels.slice(0, n - take).join('.') + (n > take ? '.' : '')) + '<b>' + esc(labels.slice(n - take).join('.')) + '</b>';
    }
    var dlg = null;
    function closeDialog() {
        if (!dlg) return;
        document.removeEventListener('keydown', dlg.key, true);
        dlg.ov.remove(); document.documentElement.classList.remove('ml-lock');
        var f = dlg.opener; dlg = null;
        if (f && document.contains(f) && f.focus) { try { f.focus(); } catch (_) { } }
    }
    function visit(href, remember) {
        if (remember) setSkip(true);
        closeDialog();
        var w = window.open(href, '_blank', 'noopener,noreferrer');
        if (!w) location.href = href;                  // popup diblokir: buka di tab ini
    }
    function open(href) {
        var p = parse(href); if (!p) return;
        if (skipped()) return visit(p.href, false);
        closeDialog();
        var warns = [];
        if (p.protocol === 'http:') warns.push('Link ini tidak terenkripsi (http), isinya bisa disadap atau diubah.');
        if (/(^|\.)xn--/.test(p.hostname) || /[^\x00-\x7f]/.test(p.hostname)) warns.push('Nama situs memakai karakter khusus (punycode) dan bisa menyamar jadi situs lain. Periksa baik-baik alamatnya.');
        if (/^[\d.]+$/.test(p.hostname) || p.hostname.indexOf(':') >= 0) warns.push('Alamat berupa angka (IP), bukan nama situs. Hati-hati.');
        var ov = document.createElement('div'); ov.className = 'ml-ov';
        ov.innerHTML =
            '<div class="ml-dlg" role="dialog" aria-modal="true" aria-labelledby="ml-t">' +
            '<div class="ml-dh"><b id="ml-t">[ KELUAR DARI MEDI? ]</b></div>' +
            '<div class="ml-db">' +
            '<p>Kamu akan membuka situs di luar Medi. Medi tidak bisa memastikan isinya aman &mdash; link bisa berbahaya (penipuan, phishing, atau malware). Jangan masukkan password atau data pribadi kalau kamu ragu.</p>' +
            '<div class="ml-host" translate="no">' + hostHtml(p) + '</div>' +
            '<div class="ml-full" translate="no">' + esc(p.href.length > 200 ? p.href.slice(0, 199) + '…' : p.href) + '</div>' +
            (warns.length ? '<ul class="ml-warn">' + warns.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>' : '') +
            '<label class="ml-chk"><input type="checkbox" id="ml-never"> <span>Jangan tampilkan lagi</span></label>' +
            '</div>' +
            '<div class="ml-df"><button type="button" class="ml-btn" data-ml-act="close">TUTUP</button><button type="button" class="ml-btn pri" data-ml-act="go">BUKA LINK &#9656;</button></div>' +
            '</div>';
        document.body.appendChild(ov); document.documentElement.classList.add('ml-lock');
        var box = ov.querySelector('.ml-dlg'), never = ov.querySelector('#ml-never');
        var opener = document.activeElement;
        function key(e) {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeDialog(); return; }
            if (e.key !== 'Tab') return;
            var f = box.querySelectorAll('button, input'); if (!f.length) return;
            var a = f[0], z = f[f.length - 1];
            if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
            else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
            else if (!box.contains(document.activeElement)) { e.preventDefault(); a.focus(); }
        }
        document.addEventListener('keydown', key, true);
        dlg = { ov: ov, key: key, opener: opener };
        ov.addEventListener('mousedown', function (e) { if (e.target === ov) closeDialog(); });
        box.querySelector('[data-ml-act="close"]').onclick = closeDialog;
        box.querySelector('[data-ml-act="go"]').onclick = function () { visit(p.href, never.checked); };
        box.querySelector('[data-ml-act="close"]').focus();      // fokus awal di TUTUP (pilihan paling aman)
    }

    // semua link Medi: klik biasa, klik dengan Ctrl/Cmd/Shift, dan klik tengah lewat peringatan yang sama
    function intercept(e) {
        if (e.defaultPrevented && e.type === 'click') return;
        var a = e.target && e.target.closest ? e.target.closest('a[data-ml-url]') : null; if (!a) return;
        if (e.type === 'click' && e.button !== 0) return;
        if (e.type === 'auxclick' && e.button !== 1) return;
        e.preventDefault(); e.stopPropagation();
        open(a.getAttribute('data-ml-url'));
    }
    document.addEventListener('click', intercept, true);
    document.addEventListener('auxclick', intercept, true);

    // ---------- kartu pratinjau ----------
    var cache = {};
    function getPreview(url) {
        if (!cache[url]) {
            cache[url] = fetch('/api/link-preview?url=' + encodeURIComponent(url), { credentials: 'same-origin' }).then(function (r) {
                if (r.status === 401) return null;
                if (!r.ok) { if (r.status === 503) delete cache[url]; return null; }
                return r.json();
            }).catch(function () { delete cache[url]; return null; });
        }
        return cache[url];
    }
    function tile(host) { return '<span class="ml-ltr" aria-hidden="true">' + esc((host || '?').replace(/^www\./, '').charAt(0).toUpperCase()) + '</span>'; }
    function render(card, d, url) {
        var p = parse(url); if (!p) { card.remove(); return; }
        var host = (d && d.host) || p.hostname.replace(/^www\./, '');
        var title = (d && d.ok && d.title) || host;
        var desc = d && d.ok ? d.description : (p.href.length > 90 ? p.href.slice(0, 89) + '…' : p.href);
        var big = !!(d && d.ok && d.image);
        var logo = d && d.ok && d.icon ? '<img class="ml-i ml-logo" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(d.icon) + '" data-host="' + esc(host) + '">' : '';
        card.innerHTML =
            '<a class="ml-pv ' + (big ? 'big' : 'small') + '" href="' + esc(p.href) + '" data-ml-url="' + esc(p.href) + '" target="_blank" rel="noopener noreferrer nofollow ugc" aria-label="Buka link: ' + esc(title) + '">' +
            (big ? '<span class="ml-img"><img class="ml-i ml-hero" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(d.image) + '" data-host="' + esc(host) + '"></span>' : '<span class="ml-lg">' + (logo || tile(host)) + '</span>') +
            '<span class="ml-txt"><span class="ml-site">' + esc(d && d.ok && d.siteName ? d.siteName : host) + '</span>' +
            '<span class="ml-title">' + esc(title) + '</span>' +
            (desc ? '<span class="ml-desc">' + esc(desc) + '</span>' : '') + '</span></a>';
        card.setAttribute('data-ml-state', 'done');
        document.dispatchEvent(new CustomEvent('medi:link-preview', { detail: { el: card } }));
    }
    // gambar gagal dimuat: kartu besar turun jadi kartu kecil, logo gagal jadi huruf
    document.addEventListener('error', function (e) {
        var im = e.target; if (!im || im.tagName !== 'IMG' || !im.classList.contains('ml-i')) return;
        var a = im.closest('.ml-pv'); if (!a) return;
        var host = im.getAttribute('data-host') || '';
        if (im.classList.contains('ml-hero')) {
            a.classList.remove('big'); a.classList.add('small');
            var wrap = im.closest('.ml-img'); if (wrap) { var lg = document.createElement('span'); lg.className = 'ml-lg'; lg.innerHTML = tile(host); wrap.replaceWith(lg); }
        } else { var l = im.closest('.ml-lg'); if (l) l.innerHTML = tile(host); }
        document.dispatchEvent(new CustomEvent('medi:link-preview', { detail: { el: a } }));
    }, true);

    function hydrate(card) {
        if (card.getAttribute('data-ml-state')) return;
        card.setAttribute('data-ml-state', 'load');
        var url = card.getAttribute('data-ml-pv');
        getPreview(url).then(function (d) { if (document.contains(card)) render(card, d, url); });
    }
    var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { io.unobserve(en.target); hydrate(en.target); } });
    }, { rootMargin: '300px 0px' }) : null;
    function watch(card) { if (card.getAttribute('data-ml-state')) return; if (io) io.observe(card); else hydrate(card); }
    function scan(root) { Array.prototype.forEach.call((root || document).querySelectorAll('.ml-card[data-ml-pv]'), watch); }
    function start() {
        scan(document);
        if ('MutationObserver' in window) new MutationObserver(function (muts) {
            muts.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, function (n) {
                if (n.nodeType !== 1) return;
                if (n.matches && n.matches('.ml-card[data-ml-pv]')) watch(n); else if (n.querySelector) scan(n);
            }); });
        }).observe(document.body, { childList: true, subtree: true });
    }
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);

    window.MediLinks = { format: format, open: open, scan: scan, resetSkip: function () { setSkip(false); }, isSkipped: skipped, _parse: parse, _trim: trimUrl };
})();
