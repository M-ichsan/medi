/* =================================================
   MEDI TOAST — pengganti alert(). Dipasang di semua halaman.
   MediToast.success|error|info|warn(pesan, {title, duration})
   MediToast.notify({ title, text, avatar, href, icon })   -> toast bergambar profil (notifikasi realtime)
   alert() bawaan browser DIALIHKAN ke sini (jenisnya ditebak dari isi pesan), jadi semua alert lama otomatis jadi toast.
   ================================================= */
(function () {
    'use strict';
    if (window.MediToast) return;

    var ICONS = {
        success: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
        error: '<path d="M6 6l12 12M18 6L6 18"/>',
        warn: '<path d="M12 4l9 16H3zM12 10v4.5M12 17.2v.3"/>',
        info: '<path d="M12 11v6M12 7.2v.3"/><circle cx="12" cy="12" r="9"/>',
        bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15zM10 21h4"/>'
    };
    var LABEL = { success: 'BERHASIL', error: 'GAGAL', warn: 'PERHATIAN', info: 'INFO', notify: 'NOTIF' };

    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function isHttp(u) { return typeof u === 'string' && /^(https?:\/\/|\/assets\/avatars\/)/i.test(u); }
    function svg(name) { return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">' + ICONS[name] + '</svg>'; }

    var css = [
        '#medi-toasts{position:fixed;top:16px;right:16px;z-index:2147483000;display:flex;flex-direction:column;gap:10px;width:min(360px,calc(100vw - 24px));pointer-events:none}',
        '.mt{pointer-events:auto;position:relative;display:flex;align-items:stretch;background:#111;color:#fff;border:2px solid #fff;box-shadow:4px 4px 0 rgba(0,0,0,.55);',
        'clip-path:polygon(10px 0,100% 0,100% calc(100% - 10px),calc(100% - 10px) 100%,0 100%,0 10px);animation:mt-in .26s cubic-bezier(.2,.9,.3,1.2) both;cursor:pointer;overflow:hidden;min-height:54px}',
        '.mt.out{animation:mt-out .22s ease-in forwards}',
        '.mt-ic{flex:0 0 52px;display:flex;align-items:center;justify-content:center;background:var(--ms-surface,#fff);color:var(--ms-ink,#111)}',
        '.mt.error .mt-ic{background:repeating-linear-gradient(135deg,var(--ms-surface,#fff) 0 6px,var(--ms-gbg-bbbbbb,#bbb) 6px 9px)}',
        '.mt.info .mt-ic,.mt.warn .mt-ic{background:var(--ms-gbg-d9d9d9,#d9d9d9)}',
        '.mt-av{flex:0 0 52px;background:var(--ms-gbg-555555,#555) center/cover no-repeat;border-right:2px solid #fff}',
        '.mt-b{flex:1;min-width:0;padding:9px 34px 11px 12px}',
        '.mt-t{font:700 .5rem/1.2 "Orbitron",sans-serif;letter-spacing:2.5px;color:var(--ms-gt-bbbbbb,#bbb);margin-bottom:4px}',
        '.mt-m{font:1.18rem/1.05 "VT323",monospace;overflow-wrap:anywhere;white-space:pre-line}',
        '.mt-m b{font-weight:400;background:linear-gradient(115deg,var(--ms-gbg-8a8a8a,#8a8a8a),var(--ms-surface,#fff) 30%,var(--ms-gbg-9a9a9a,#9a9a9a) 55%,var(--ms-surface,#fff) 80%);background-size:300% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;animation:mt-merc 5s ease-in-out infinite}',
        '.mt-x{position:absolute;top:4px;right:6px;width:24px;height:24px;border:0;background:none;color:var(--ms-gt-aaaaaa,#aaa);font:700 .8rem "Orbitron",sans-serif;cursor:pointer;padding:0}',
        '.mt-x:hover{color:#fff}',
        '.mt-bar{position:absolute;left:0;bottom:0;height:3px;width:100%;background:var(--ms-surface,#fff);transform-origin:left;animation:mt-bar linear forwards}',
        '.mt:hover .mt-bar{animation-play-state:paused}',
        '@keyframes mt-in{from{opacity:0;transform:translateX(40px) scale(.96)}to{opacity:1;transform:none}}',
        '@keyframes mt-out{to{opacity:0;transform:translateX(40px)}}',
        '@keyframes mt-bar{from{transform:scaleX(1)}to{transform:scaleX(0)}}',
        '@keyframes mt-merc{0%,100%{background-position:0 0}50%{background-position:100% 0}}',
        '@media (max-width:640px){#medi-toasts{top:10px;right:12px;left:12px;width:auto}}',
        '@media (prefers-reduced-motion:reduce){.mt,.mt.out{animation-duration:.01s}.mt-bar{display:none}.mt-m b{animation:none}}'
    ].join('');

    var box = null;
    function root() {
        if (box && box.isConnected) return box;
        var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
        box = document.createElement('div'); box.id = 'medi-toasts'; box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Notifikasi');
        document.body.appendChild(box);
        return box;
    }

    function dismiss(el) {
        if (!el || el._gone) return; el._gone = true;
        el.classList.add('out');
        setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 240);
    }

    // opts: { type, title, text(html aman), duration, avatar, href, onClick }
    function make(opts) {
        function go() {
            var r = root();
            while (r.children.length >= 4) r.removeChild(r.firstChild);
            var type = opts.type || 'info';
            var el = document.createElement('div');
            el.className = 'mt ' + type;
            el.setAttribute('role', type === 'error' || type === 'warn' ? 'alert' : 'status');
            var lead = isHttp(opts.avatar)
                ? '<div class="mt-av" style="background-image:url(\'' + encodeURI(opts.avatar).replace(/'/g, '%27') + '\')"></div>'
                : '<div class="mt-ic">' + svg(opts.icon || (type === 'notify' ? 'bell' : type)) + '</div>';
            var dur = opts.duration || (type === 'error' || type === 'warn' ? 5200 : 3600);
            el.innerHTML = lead + '<div class="mt-b"><div class="mt-t">' + esc(opts.title || LABEL[type] || 'INFO') + '</div><div class="mt-m">' + opts.html + '</div></div>' +
                '<button type="button" class="mt-x" aria-label="Tutup">&#10005;</button><div class="mt-bar" style="animation-duration:' + dur + 'ms"></div>';
            r.appendChild(el);
            var timer = setTimeout(function () { dismiss(el); }, dur);
            var bar = el.querySelector('.mt-bar');
            bar.addEventListener('animationend', function () { dismiss(el); });
            el.addEventListener('mouseenter', function () { clearTimeout(timer); });
            el.addEventListener('mouseleave', function () { timer = setTimeout(function () { dismiss(el); }, 1400); });
            el.addEventListener('click', function (e) {
                if (e.target.closest('.mt-x')) return dismiss(el);
                dismiss(el);
                if (typeof opts.onClick === 'function') opts.onClick();
                else if (opts.href) location.href = opts.href;
            });
            return el;
        }
        if (document.body) return go();
        document.addEventListener('DOMContentLoaded', go);
    }

    function plain(type) {
        return function (msg, o) { o = o || {}; return make({ type: type, title: o.title, duration: o.duration, html: esc(msg) }); };
    }

    var T = {
        success: plain('success'), error: plain('error'), info: plain('info'), warn: plain('warn'),
        // text: HTML yang SUDAH di-escape oleh pemanggil (boleh memakai <b>@user</b>)
        notify: function (o) { o = o || {}; return make({ type: 'notify', title: o.title || 'NOTIF', html: o.text || '', avatar: o.avatar, href: o.href, onClick: o.onClick, icon: o.icon, duration: o.duration || 5200 }); },
        show: function (msg, o) { return plain((o && o.type) || 'info')(msg, o); }
    };
    window.MediToast = T;

    // kompatibilitas: showToast({type, message}) dipakai menu post / aksi cepat
    var TITLES = { SAVE: 'TERSIMPAN', PIN: 'PIN', MUTE: 'MUTE', COPY: 'DISALIN', ERROR: 'GAGAL', REPORT: 'DILAPORKAN' };
    window.showToast = function (d) {
        d = d || {};
        var key = String(d.type || '').toUpperCase();
        var kind = /ERROR|FAIL|WARN/.test(key) ? 'error' : 'success';
        T[kind](String(d.message || ''), { title: TITLES[key] || (key && key.length < 14 ? key : undefined) });
    };

    // ---- alert() -> toast. Jenis ditebak dari isi pesan; prefix "[ SYSTEM_WARNING ]" dst dibuang ----
    var nativeAlert = window.alert ? window.alert.bind(window) : function () {};
    window.alert = function (msg) {
        try {
            var s = String(msg == null ? '' : msg).replace(/^\s*\[\s*SYSTEM[_ ]?(WARNING|ERROR)?\s*\]\s*/i, '').replace(/^SYSTEM ERROR:\s*/i, '').trim();
            if (!s) return;
            var low = s.toLowerCase(), type = 'info';
            if (/(^|\b)(gagal|error|salah|tidak (valid|bisa|ditemukan|cocok)|ditolak|offline|terlalu|minimal|maksimal|harus|wajib|login dulu|isi dulu|pilih)/.test(low)) type = 'error';
            else if (/(berhasil|sukses|disalin|dihapus|disimpan|terkirim|dikirim|diperbarui)/.test(low)) type = 'success';
            T[type](s);
        } catch (_) { nativeAlert(msg); }
    };
})();
