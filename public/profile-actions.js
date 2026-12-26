/* =================================================
   AKSI PROFIL ORANG LAIN: [ UNFOLLOW ] [ ⋯ ]
   Menu ⋯ (atas ke bawah): Kirim permintaan hubungan, Bagikan profil, Mute/Unmute, Blokir, Laporkan.
   ProfileActions.init({ user, me, report(), onBlocked() })
   Semua teks dari kode sendiri; username hanya masuk lewat textContent / encodeURIComponent.
   ================================================= */
(function () {
    'use strict';
    if (window.ProfileActions) return;
    var S = { user: '', me: '', muted: false, rel: { can: false, pending: 0 }, busy: false, opts: null };
    var $ = function (id) { return document.getElementById(id); };
    function api(method, url, body) {
        var init = { method: method, headers: {} };
        if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
        return fetch(url, init).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, data: d }; }); });
    }
    function toast(kind, msg, title) { if (window.MediToast && MediToast[kind]) MediToast[kind](msg, title ? { title: title } : undefined); }
    function ic(d) { return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square" aria-hidden="true">' + d + '</svg>'; }
    var IC = {
        rel: ic('<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>'),
        share: ic('<circle cx="6" cy="12" r="2.4"/><circle cx="18" cy="6" r="2.4"/><circle cx="18" cy="18" r="2.4"/><path d="M8.2 11l7.6-4M8.2 13l7.6 4"/>'),
        mute: ic('<path d="M3 9v6h4l5 4V5L7 9zM16 9l5 6M21 9l-5 6"/>'),
        unmute: ic('<path d="M3 9v6h4l5 4V5L7 9zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>'),
        block: ic('<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>'),
        flag: ic('<path d="M5 21V4M5 4h12l-2 4 2 4H5"/>')
    };

    function items() {
        var u = S.user, r = S.rel;
        return [
            { id: 'relation', t: 'KIRIM PERMINTAAN HUBUNGAN', s: r.can ? (r.pending ? '1 permintaan menunggu jawabanmu' : 'Orang dekat, bro, pasangan, atau buatan sendiri') : 'Harus saling berteman dulu', i: IC.rel, off: !r.can },
            { id: 'share', t: 'BAGIKAN PROFIL', s: 'Kirim atau salin link @' + u, i: IC.share },
            { id: 'mute', t: S.muted ? 'UNMUTE' : 'MUTE', s: S.muted ? 'Tampilkan lagi post @' + u + ' di feed' : 'Sembunyikan post @' + u + ' dari feed', i: S.muted ? IC.unmute : IC.mute },
            { id: 'block', t: 'BLOKIR', s: 'Putus pertemanan dan saling tak terlihat', i: IC.block },
            { id: 'report', t: 'LAPORKAN AKUN', s: 'Beritahu admin kalau melanggar aturan', i: IC.flag, sep: true }
        ];
    }

    var actions = {
        relation: function () { if (window.MediRelations && MediRelations.openDialog) MediRelations.openDialog(S.user); },
        share: function () {
            var url = location.origin + '/profile.html?user=' + encodeURIComponent(S.user);
            var done = function () { toast('success', 'Link profil @' + S.user + ' disalin.', 'DISALIN'); };
            if (navigator.share) {
                navigator.share({ title: '@' + S.user + ' di Medi', url: url }).catch(function (e) { if (e && e.name === 'AbortError') return; copy(url, done); });
            } else copy(url, done);
        },
        mute: function () {
            var was = S.muted;
            api('POST', was ? '/api/users/unmute' : '/api/users/mute', { targetUsername: S.user }).then(function (x) {
                if (!x.ok) { toast('error', 'Gagal. Coba lagi.'); return; }
                S.muted = !was;
                toast('info', was ? '@' + S.user + ' tidak di-mute lagi.' : 'Post @' + S.user + ' disembunyikan dari feedmu.', was ? 'UNMUTE' : 'MUTE');
            }).catch(function () { toast('error', 'Koneksi bermasalah.'); });
        },
        block: function () {
            var ask = window.mediConfirm ? window.mediConfirm({ title: 'BLOKIR', text: 'Blokir @' + S.user + '? Pertemananmu diputus dan kalian tidak saling melihat. Bisa dibuka lagi di Pengaturan.', ok: 'BLOKIR' }) : Promise.resolve(confirm('Blokir @' + S.user + '?'));
            ask.then(function (yes) {
                if (!yes) return;
                return api('POST', '/api/users/block', { targetUsername: S.user }).then(function (x) {
                    if (!x.ok) { toast('error', (x.data && x.data.error) || 'Gagal memblokir.'); return; }
                    toast('info', '@' + S.user + ' diblokir.', 'DIBLOKIR');
                    if (S.opts && S.opts.onBlocked) setTimeout(S.opts.onBlocked, 600);
                });
            }).catch(function () { toast('error', 'Koneksi bermasalah.'); });
        },
        report: function () { if (S.opts && S.opts.report) S.opts.report(); }
    };
    function copy(text, done) {
        function fallback() {
            var t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;left:-999px;top:0';
            document.body.appendChild(t); t.select(); var ok = false; try { ok = document.execCommand('copy'); } catch (_) {} t.remove();
            if (ok) done(); else toast('error', 'Tidak bisa menyalin. Link: ' + text);
        }
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
    }

    function init(o) {
        S.opts = o; S.user = o.user; S.me = o.me;
        var btn = $('btn-more'); if (!btn || btn.getAttribute('data-ready')) return;
        btn.setAttribute('data-ready', '1'); btn.hidden = false;
        if (window.MediRelations && MediRelations.state) S.rel = MediRelations.state;
        window.addEventListener('medi:relation-state', function (e) { if (e.detail) S.rel = e.detail; if (menu && !menu.hidden) fill(); });
        api('GET', '/api/users/' + encodeURIComponent(S.me) + '/muted').then(function (x) {
            if (x.ok && Array.isArray(x.data)) S.muted = x.data.indexOf(S.user) !== -1;
        }).catch(function () {});

        var menu = document.createElement('div');
        menu.id = 'pv-act-menu'; menu.className = 'pv-menu pv-amenu'; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Aksi untuk @' + S.user); menu.hidden = true;
        document.body.appendChild(menu);
        function fill() {
            menu.innerHTML = '';
            items().forEach(function (it) {
                var b = document.createElement('button');
                b.type = 'button'; b.setAttribute('role', 'menuitem'); b.setAttribute('data-m', it.id); b.className = 'pv-mi' + (it.sep ? ' sep' : '');
                if (it.off) { b.setAttribute('aria-disabled', 'true'); b.classList.add('off'); }
                b.innerHTML = it.i + '<span></span>';
                var sp = b.lastChild; sp.appendChild(document.createTextNode(it.t));
                var sm = document.createElement('small'); sm.textContent = it.s; sp.appendChild(sm);
                menu.appendChild(b);
            });
        }
        function place() {
            var r = btn.getBoundingClientRect(), w = menu.offsetWidth || 260, h = menu.offsetHeight || 300, vh = window.innerHeight;
            var top = r.bottom + 8;
            if (top + h > vh - 8) top = r.top - h - 8;          // tidak muat di bawah -> buka ke atas tombol
            top = Math.max(8, Math.min(top, vh - h - 8));
            menu.style.maxHeight = (vh - 16) + 'px'; menu.style.overflowY = 'auto';
            menu.style.top = Math.round(top) + 'px';
            menu.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, Math.round(r.right - w))) + 'px';
        }
        function open() { fill(); menu.hidden = false; place(); btn.setAttribute('aria-expanded', 'true'); var f = menu.querySelector('.pv-mi'); if (f) f.focus(); }
        function close(refocus) { if (menu.hidden) return; menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (refocus) btn.focus(); }
        btn.addEventListener('click', function (e) { e.stopPropagation(); menu.hidden ? open() : close(false); });
        menu.addEventListener('click', function (e) {
            var el = e.target.closest ? e.target.closest('.pv-mi') : null; if (!el) return;
            if (el.getAttribute('aria-disabled') === 'true') { toast('info', 'Kalian harus saling berteman dulu untuk mengajukan hubungan.'); return; }
            var fn = actions[el.getAttribute('data-m')]; close(false); if (fn) fn();
        });
        document.addEventListener('click', function (e) { if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) close(false); });
        document.addEventListener('keydown', function (e) {
            if (menu.hidden) return;
            if (e.key === 'Escape') { close(true); return; }
            var list = Array.prototype.slice.call(menu.querySelectorAll('.pv-mi')), i = list.indexOf(document.activeElement);
            if (e.key === 'ArrowDown') { list[(i + 1) % list.length].focus(); e.preventDefault(); }
            else if (e.key === 'ArrowUp') { list[(i + list.length - 1) % list.length].focus(); e.preventDefault(); }
            else if (e.key === 'Tab') close(false);
        });
        window.addEventListener('resize', function () { if (!menu.hidden) place(); });
        window.addEventListener('scroll', function () { if (!menu.hidden) place(); }, { passive: true });
    }
    window.ProfileActions = { init: init, _state: S };
})();
