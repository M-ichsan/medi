/* =================================================
   MEDI NOTIF — klien notifikasi (home, profil, chat, settings).
   - Socket realtime: toast bergambar profil + badge belum dibaca. Terhubung ulang otomatis; saat tersambung lagi / tab aktif lagi /
     tiap 60 detik jumlah belum-dibaca diambil dari server, jadi notifikasi tidak ada yang "hilang" walau socket sempat putus.
   - Panel notifikasi (MediNotif.open/close/toggle): avatar, cuplikan komentar/post, terima/tolak pertemanan, tandai dibaca.
   Elemen badge: apa saja yang punya atribut [data-notif-badge].
   ================================================= */
(function () {
    'use strict';
    if (window.MediNotif) return;
    var me = ''; try { me = localStorage.getItem('loggedInUser') || ''; } catch (_) {}
    if (!me || me === 'null') return;

    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function isHttp(u) { return typeof u === 'string' && /^(https?:\/\/|\/assets\/avatars\/)/i.test(u); }
    function bg(u) { return isHttp(u) ? ' style="background-image:url(\'' + encodeURI(u).replace(/'/g, '%27') + '\')"' : ''; }
    function api(method, url, body) {
        return fetch(url, { method: method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' })
            .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, data: d }; }); });
    }

    // ---------- ikon (SVG garis, hitam-putih) ----------
    var P = {
        heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.4A4 4 0 0 1 19 10c0 5.600-7 10-7 10z"/>',
        comment: '<path d="M4 5h16v11H9l-5 4z"/>',
        reply: '<path d="M10 7L4 12l6 5M4 12h10a6 6 0 0 1 6 6"/>',
        friend: '<circle cx="9" cy="8" r="3.5"/><path d="M2.500 20a6.500 6.500 0 0 1 13 0M17 6v6M14 9h6"/>',
        repost: '<path d="M4 11V8h14M15 4l4 4-4 4M20 13v3H6M9 20l-4-4 4-4"/>',
        mail: '<path d="M3 6h18v12H3zM3 7l9 7 9-7"/>',
        image: '<path d="M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.500 9.500v.1"/>',
        group: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.400"/><path d="M3 19a6 6 0 0 1 12 0M15.500 14.500A5 5 0 0 1 21 19"/>',
        story: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
        bbc: '<path d="M5 12a7 7 0 0 1 14 0M8 12a4 4 0 0 1 8 0M12 12v7"/><circle cx="12" cy="12" r="1"/>',
        bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l1.500 2h-15zM10 21h4"/>',
        check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
        x: '<path d="M6 6l12 12M18 6L6 18"/>',
        trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
        react: '<circle cx="12" cy="12" r="8.500"/><path d="M8.500 14a4 4 0 0 0 7 0M9 9.500v.1M15 9.500v.1"/>'
    };
    function ico(name, size) { return '<svg viewBox="0 0 24 24" width="' + (size || 16) + '" height="' + (size || 16) + '" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">' + (P[name] || P.bell) + '</svg>'; }
    function iconFor(n) {
        if (n.icon && P[n.icon]) return n.icon;
        return { LIKE: 'heart', COMMENT: 'comment', REPLY: 'reply', REACTION: 'react', FRIEND_REQUEST: 'friend', FRIEND_ACCEPT: 'friend', RELATION_REQUEST: 'friend', RELATION_ACCEPT: 'friend', REPOST: 'repost', DM: 'mail', BBC: 'bbc' }[n.type] || 'bell';
    }
    var TITLE = { LIKE: 'LIKE', COMMENT: 'KOMENTAR', REPLY: 'BALASAN', REACTION: 'REAKSI', FRIEND_REQUEST: 'PERMINTAAN TEMAN', FRIEND_ACCEPT: 'PERTEMANAN', RELATION_REQUEST: 'PERMINTAAN HUBUNGAN', RELATION_ACCEPT: 'HUBUNGAN', REPOST: 'REPOST', DM: 'PESAN', BBC: 'BROADCAST' };

    function ago(d) {
        var t = new Date(d).getTime(); if (!t) return '';
        var m = Math.floor((Date.now() - t) / 60000);
        if (m < 1) return 'BARU'; if (m < 60) return m + ' MNT'; if (m < 1440) return Math.floor(m / 60) + ' JAM'; if (m < 10080) return Math.floor(m / 1440) + ' HARI';
        return new Date(t).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
    }
    function dayKey(d) {
        var t = new Date(d), n = new Date(), s0 = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime(), x = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
        var diff = Math.round((s0 - x) / 86400000);
        return diff <= 0 ? 'HARI INI' : diff === 1 ? 'KEMARIN' : 'SEBELUMNYA';
    }
    function postHref(id) { return '/profile.html?user=' + encodeURIComponent(me) + '&post=' + encodeURIComponent(id); }
    // "bereaksi pada postinganmu!" -> "bereaksi [emoji Medi] pada postinganmu!"
    function withReact(msg, reaction, type) {
        msg = String(msg || '');
        var img = type === 'REACTION' ? reactImg(reaction) : '';
        var m = img && /^(bereaksi|memberi reaksi)\s*(.*)$/.exec(msg);
        return m ? esc(m[1]) + ' ' + img + ' ' + esc(m[2]) : esc(msg);
    }
    function reactImg(r) { return /^[a-z]{2,10}$/.test(r || '') ? '<img class="nf-react" src="/assets/emojies/' + r + '.png" alt="' + esc(r) + '">' : ''; }

    // ---------- CSS ----------
    var css = [
        '.nf-ov{position:fixed;inset:0;z-index:2147482000;background:rgba(0,0,0,.78);backdrop-filter:blur(3px);display:flex;align-items:flex-start;justify-content:center;padding:clamp(10px,6vh,60px) 12px 12px;animation:nf-fade .15s ease-out}',
        '.nf-box{position:relative;width:520px;max-width:100%;max-height:calc(100dvh - clamp(20px,12vh,120px));display:flex;flex-direction:column;background:linear-gradient(180deg,var(--ms-gbg-f4f4f4,#f4f4f4),var(--ms-gbg-dcdcdc,#dcdcdc));color:var(--ms-ink,#111);border:3px solid var(--ms-line,#111);box-shadow:7px 7px 0 var(--ms-shadow,#111);',
        'clip-path:polygon(16px 0,100% 0,100% 100%,16px 100%,0 calc(100% - 16px),0 16px)}',
        '.nf-head{display:flex;align-items:center;gap:10px;padding:14px 16px 12px;background:#111;color:#fff}',
        '.nf-title{font:900 1.05rem "Orbitron",sans-serif;letter-spacing:4px}',
        '.nf-count{font:700 .55rem "Orbitron",sans-serif;letter-spacing:1px;background:var(--ms-surface,#fff);color:var(--ms-ink,#111);padding:3px 7px;min-width:20px;text-align:center}',
        '.nf-count[hidden]{display:none}',
        '.nf-sp{flex:1}',
        '.nf-hb{border:2px solid #fff;background:transparent;color:#fff;cursor:pointer;font:700 .45rem "Orbitron",sans-serif;letter-spacing:1.500px;padding:7px 9px;display:inline-flex;align-items:center;gap:6px}',
        '.nf-hb:hover{background:var(--ms-surface,#fff);color:var(--ms-ink,#111)}',
        '.nf-hb[disabled]{opacity:.4;pointer-events:none}',
        '.nf-x{border:2px solid #fff;background:transparent;color:#fff;cursor:pointer;width:32px;height:32px;padding:0;display:flex;align-items:center;justify-content:center}',
        '.nf-x:hover{background:var(--ms-surface,#fff);color:var(--ms-ink,#111)}',
        '.nf-list{overflow-y:auto;overscroll-behavior:contain;padding:6px 0 10px;min-height:120px}',
        '.nf-day{font:700 .5rem "Orbitron",sans-serif;letter-spacing:3px;color:var(--ms-gt-666666,#666);padding:12px 16px 6px;display:flex;align-items:center;gap:10px}',
        '.nf-day::after{content:"";flex:1;height:1px;background:repeating-linear-gradient(90deg,var(--ms-gbg-888888,#888) 0 4px,transparent 4px 7px)}',
        '.nf-it{position:relative;display:flex;gap:12px;align-items:flex-start;padding:11px 16px 11px 18px;cursor:pointer;text-decoration:none;color:inherit;transition:background .1s}',
        '.nf-it:hover{background:rgba(0,0,0,.06)}',
        '.nf-it.unread{background:rgba(255,255,255,.7)}',
        '.nf-it.unread::before{content:"";position:absolute;left:0;top:0;bottom:0;width:5px;background:#111}',
        '.nf-av{position:relative;flex:0 0 46px;width:46px;height:46px;border:2px solid var(--ms-line,#111);background:var(--ms-gbg-9a9a9a,#9a9a9a) center/cover no-repeat}',
        '.nf-tp{position:absolute;right:-7px;bottom:-7px;width:22px;height:22px;background:#111;color:#fff;border:2px solid var(--ms-gb-efefef,#efefef);display:flex;align-items:center;justify-content:center}',
        '.nf-tp img.nf-react{width:14px;height:14px;object-fit:contain}',
        '.nf-ln img.nf-react,.mt-m img.nf-react{width:22px;height:22px;object-fit:contain;vertical-align:-6px;margin:0 2px}',
        '.nf-bd{flex:1;min-width:0}',
        '.nf-ln{font:1.28rem/1.05 "VT323",monospace;overflow-wrap:anywhere}',
        '.nf-ln .u{font-weight:700;font-family:"VT323",monospace;font-size:1.28rem}',
        '.nf-ex{margin-top:5px;padding:4px 8px;border-left:3px solid var(--ms-line,#111);background:rgba(0,0,0,.06);font:1.12rem/1.05 "VT323",monospace;color:var(--ms-gt-333333,#333);overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
        '.nf-tm{margin-top:5px;font:700 .45rem "Orbitron",sans-serif;letter-spacing:1.500px;color:var(--ms-gt-777777,#777)}',
        '.nf-th{flex:0 0 46px;width:46px;height:46px;border:2px solid var(--ms-line,#111);background:var(--ms-gbg-bbbbbb,#bbb) center/cover no-repeat}',
        '.nf-th.txt{display:flex;align-items:center;justify-content:center;font:1rem/1 "VT323",monospace;color:var(--ms-gt-555555,#555);background:var(--ms-gbg-e8e8e8,#e8e8e8);overflow:hidden;padding:2px;text-align:center}',
        '.nf-act{display:flex;gap:8px;margin-top:8px}',
        '.nf-b{cursor:pointer;border:2px solid var(--ms-line,#111);font:700 .5rem "Orbitron",sans-serif;letter-spacing:2px;padding:8px 14px;background:#111;color:#fff}',
        '.nf-b:hover{background:var(--ms-surface,#fff);color:var(--ms-ink,#111)}',
        '.nf-b.alt{background:var(--ms-surface,#fff);color:var(--ms-ink,#111)}.nf-b.alt:hover{background:#111;color:#fff}',
        '.nf-b[disabled]{opacity:.5;cursor:wait}',
        '.nf-dl{position:absolute;right:8px;top:6px;width:24px;height:24px;border:0;background:none;color:var(--ms-gt-888888,#888);cursor:pointer;opacity:0;padding:0;display:flex;align-items:center;justify-content:center}',
        '.nf-it:hover .nf-dl,.nf-dl:focus-visible{opacity:1}.nf-dl:hover{color:var(--ms-ink,#111)}',
        '@media (hover:none){.nf-dl{opacity:.6}}',
        '.nf-empty{text-align:center;padding:42px 20px;color:var(--ms-gt-555555,#555)}',
        '.nf-empty .big{display:inline-flex;width:64px;height:64px;border:2px dashed var(--ms-gb-888888,#888);align-items:center;justify-content:center;margin-bottom:12px}',
        '.nf-empty b{display:block;font:700 .65rem "Orbitron",sans-serif;letter-spacing:3px;color:var(--ms-ink,#111);margin-bottom:6px}',
        '.nf-empty span{font:1.2rem/1.1 "VT323",monospace}',
        '.nf-skel{height:62px;margin:8px 16px;background:linear-gradient(90deg,var(--ms-gbg-cfcfcf,#cfcfcf),var(--ms-gbg-e8e8e8,#e8e8e8),var(--ms-gbg-cfcfcf,#cfcfcf));background-size:200% 100%;animation:nf-sk 1.2s linear infinite}',
        '[data-notif-badge]{min-width:18px;height:18px;padding:0 5px;border-radius:0;background:#111;color:#fff;border:2px solid #fff;font:700 .5rem/14px "Orbitron",sans-serif;text-align:center;display:none;animation:mb-flash 4.5s ease-in-out infinite}',
        '@keyframes mb-flash{0%,82%,100%{background:#111;box-shadow:0 0 0 0 rgba(255,26,26,0)}84%{background:#ff1a1a;box-shadow:0 0 0 3px rgba(255,26,26,.5),0 0 14px 3px rgba(255,26,26,.9)}87%{background:#111;box-shadow:0 0 0 0 rgba(255,26,26,0)}89%{background:#ff1a1a;box-shadow:0 0 0 2px rgba(255,26,26,.4),0 0 10px 2px rgba(255,26,26,.7)}93%{background:#111;box-shadow:0 0 0 0 rgba(255,26,26,0)}}',
        '[data-notif-badge].on{display:inline-block}',
        '.mt-m .u,.nf-ln .u{background:linear-gradient(115deg,var(--ms-gbg-2a2a2a,#2a2a2a) 0%,var(--ms-gbg-8a8a8a,#8a8a8a) 12%,var(--ms-gbg-444444,#444) 24%,var(--ms-gbg-a8a8a8,#a8a8a8) 36%,var(--ms-gbg-1a1a1a,#1a1a1a) 48%,var(--ms-gbg-8f8f8f,#8f8f8f) 58%,var(--ms-gbg-3a3a3a,#3a3a3a) 72%,var(--ms-gbg-7c7c7c,#7c7c7c) 84%,var(--ms-gbg-2e2e2e,#2e2e2e) 100%);background-size:300% 300%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;animation:nf-merc 7s ease-in-out infinite}',
        '.mt-m .u{background-image:linear-gradient(115deg,var(--ms-gbg-9a9a9a,#9a9a9a),var(--ms-surface,#fff) 25%,var(--ms-gbg-8e8e8e,#8e8e8e) 50%,var(--ms-surface,#fff) 75%,var(--ms-gbg-a0a0a0,#a0a0a0));background-size:300% 100%}',
        '@keyframes nf-merc{0%,100%{background-position:0% 50%}50%{background-position:100% 50%}}',
        '@keyframes nf-fade{from{opacity:0}to{opacity:1}}@keyframes nf-sk{to{background-position:-200% 0}}',
        '@media (max-width:640px){.nf-ov{padding:0}.nf-box{width:100%;max-height:100dvh;height:100dvh;clip-path:none;border-width:0;box-shadow:none}.nf-hb span{display:none}.nf-th{display:none}}',
        '@media (prefers-reduced-motion:reduce){.nf-ov,.nf-skel,.nf-ln .u,.mt-m .u{animation:none}}'
    ].join('');
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

    // ---------- badge ----------
    var unread = 0;
    function paintBadge() {
        Array.prototype.forEach.call(document.querySelectorAll('[data-notif-badge]'), function (b) {
            b.textContent = unread > 9 ? '9+' : String(unread);
            b.classList.toggle('on', unread > 0);
        });
        var c = document.getElementById('nf-count'); if (c) { c.textContent = unread > 99 ? '99+' : String(unread); c.hidden = unread < 1; }
        var base = document.title.replace(/^\(\d+\+?\)\s*/, ''); document.title = (unread > 0 ? '(' + (unread > 9 ? '9+' : unread) + ') ' : '') + base;
    }
    function refreshCount() {
        return api('GET', '/api/notifications/unread-count').then(function (r) { if (r.ok && typeof r.data.unread === 'number') { unread = r.data.unread; paintBadge(); } }).catch(function () {});
    }

    // ---------- panel ----------
    var ov = null, items = [], loading = false;
    function line(n) {
        var who = '<span class="u">@' + esc(n.fromUser) + '</span>';
        return who + ' ' + withReact(n.message, n.reaction, n.type);
    }
    function itemHtml(n) {
        var excerpt = n.excerpt ? '<div class="nf-ex">' + esc(n.excerpt) + '</div>' : '';
        var thumb = '';
        if (n.postId && !n.postGone) thumb = isHttp(n.postThumb) ? '<div class="nf-th"' + bg(n.postThumb) + '></div>' : (n.postText ? '<div class="nf-th txt">' + esc(n.postText.slice(0, 24)) + '</div>' : '');
        var badge = n.type === 'REACTION' && reactImg(n.reaction) ? reactImg(n.reaction) : ico(iconFor(n), 12);
        var acts = n.type === 'FRIEND_REQUEST'
            ? '<div class="nf-act"><button type="button" class="nf-b" data-a="accept">TERIMA</button><button type="button" class="nf-b alt" data-a="decline">TOLAK</button></div>' : '';
        var gone = n.postGone ? '<div class="nf-tm" style="color:var(--ms-gt-999999,#999)">POST SUDAH DIHAPUS</div>' : '';
        return '<div class="nf-it' + (n.isRead ? '' : ' unread') + '" data-id="' + esc(n.id) + '" data-type="' + esc(n.type) + '" data-from="' + esc(n.fromUser) + '" data-post="' + esc(n.postGone ? '' : n.postId) + '" role="button" tabindex="0">' +
            '<div class="nf-av"' + bg(n.profilePic) + '><span class="nf-tp">' + badge + '</span></div>' +
            '<div class="nf-bd"><div class="nf-ln">' + line(n) + '</div>' + excerpt + gone + '<div class="nf-tm">' + esc(ago(n.date)) + '</div>' + acts + '</div>' + thumb +
            '<button type="button" class="nf-dl" data-a="del" aria-label="Hapus notifikasi" title="Hapus">' + ico('x', 14) + '</button></div>';
    }
    function renderList() {
        var list = ov && ov.querySelector('.nf-list'); if (!list) return;
        var hasAny = items.length > 0;
        ov.querySelector('[data-a="readall"]').disabled = !items.some(function (n) { return !n.isRead; });
        ov.querySelector('[data-a="clear"]').disabled = !items.some(function (n) { return n.type !== 'FRIEND_REQUEST'; });
        if (!hasAny) {
            list.innerHTML = '<div class="nf-empty"><div class="big">' + ico('bell', 28) + '</div><b>SEMUA BERSIH</b><span>Belum ada notifikasi. Like, komentar, dan permintaan teman akan muncul di sini.</span></div>';
            return;
        }
        var html = '', last = '';
        items.forEach(function (n) { var k = dayKey(n.date); if (k !== last) { html += '<div class="nf-day">' + k + '</div>'; last = k; } html += itemHtml(n); });
        list.innerHTML = html;
    }
    function load() {
        if (loading) return; loading = true;
        var list = ov.querySelector('.nf-list'); list.innerHTML = '<div class="nf-skel"></div><div class="nf-skel"></div><div class="nf-skel"></div>';
        api('GET', '/api/notifications').then(function (r) {
            loading = false; if (!ov) return;
            if (!r.ok) { list.innerHTML = '<div class="nf-empty"><b>GAGAL MEMUAT</b><span>Cek koneksi lalu buka lagi.</span></div>'; return; }
            items = r.data.items || []; unread = r.data.unread || 0; paintBadge(); renderList();
        }).catch(function () { loading = false; if (ov) list.innerHTML = '<div class="nf-empty"><b>OFFLINE</b><span>Tidak bisa terhubung ke server.</span></div>'; });
    }
    function markAllRead() {
        if (!items.some(function (n) { return !n.isRead; })) return;
        items.forEach(function (n) { n.isRead = true; }); unread = 0; paintBadge(); renderList();
        api('POST', '/api/notifications/read', { all: true });
    }
    function open() {
        if (ov) return;
        ov = document.createElement('div'); ov.className = 'nf-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Notifikasi');
        ov.innerHTML = '<div class="nf-box"><div class="nf-head"><span class="nf-title">NOTIFS</span><span class="nf-count" id="nf-count" hidden>0</span><span class="nf-sp"></span>' +
            '<button type="button" class="nf-hb" data-a="readall" title="Tandai semua dibaca">' + ico('check', 14) + '<span>DIBACA</span></button>' +
            '<button type="button" class="nf-hb" data-a="clear" title="Bersihkan">' + ico('trash', 14) + '<span>BERSIHKAN</span></button>' +
            '<button type="button" class="nf-x" data-a="close" aria-label="Tutup">' + ico('x', 16) + '</button></div><div class="nf-list"></div></div>';
        document.body.appendChild(ov);
        document.addEventListener('keydown', onKey, true);
        ov.addEventListener('click', onClick);
        paintBadge(); load();
    }
    function close() {
        if (!ov) return;
        var wasUnread = items.some(function (n) { return !n.isRead; });
        ov.remove(); ov = null; document.removeEventListener('keydown', onKey, true);
        if (wasUnread) { items.forEach(function (n) { n.isRead = true; }); unread = 0; paintBadge(); api('POST', '/api/notifications/read', { all: true }); }   // membuka panel = sudah dilihat
    }
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
    function find(id) { for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i]; }
    function removeLocal(id) { items = items.filter(function (n) { return n.id !== id; }); renderList(); }
    function onClick(e) {
        var t = e.target;
        if (t === ov) return close();
        var a = t.closest('[data-a]'); var row = t.closest('.nf-it');
        if (a && !row) {
            var act = a.getAttribute('data-a');
            if (act === 'close') close();
            else if (act === 'readall') markAllRead();
            else if (act === 'clear') {
                items = items.filter(function (n) { return n.type === 'FRIEND_REQUEST'; }); renderList();
                api('POST', '/api/notifications/clear').then(refreshCount);
            }
            return;
        }
        if (!row) return;
        var n = find(row.getAttribute('data-id')); if (!n) return;
        var act2 = a && a.getAttribute('data-a');
        if (act2 === 'del') { e.stopPropagation(); removeLocal(n.id); api('POST', '/api/notifications/delete', { id: n.id }).then(refreshCount); return; }
        if (act2 === 'accept') {
            a.disabled = true;
            api('POST', '/api/friend/accept', { friendUsername: n.fromUser }).then(function (r) {
                if (r.ok) { MediToast.success('Kamu sekarang berteman dengan @' + n.fromUser + '!', { title: 'TERHUBUNG' }); removeLocal(n.id); api('POST', '/api/notifications/delete', { id: n.id }).then(refreshCount); }
                else { a.disabled = false; MediToast.error(r.data.error || 'Gagal menerima.'); }
            });
            return;
        }
        if (act2 === 'decline') {
            a.disabled = true;
            api('POST', '/api/notifications/delete', { id: n.id }).then(function (r) { if (r.ok) { MediToast.info('Permintaan dari @' + n.fromUser + ' ditolak.', { title: 'DITOLAK' }); removeLocal(n.id); refreshCount(); } else { a.disabled = false; MediToast.error('Gagal.'); } });
            return;
        }
        // klik baris: tandai dibaca lalu buka tujuan
        if (!n.isRead) { n.isRead = true; api('POST', '/api/notifications/read', { ids: [n.id] }); }
        go(n);
    }
    function go(n) {
        if (n.postId && !n.postGone) { location.href = postHref(n.postId); return; }
        if (n.type === 'DM') { location.href = '/chat.html?user=' + encodeURIComponent(n.fromUser); return; }
        if (n.type === 'RELATION_REQUEST') { location.href = '/settings.html#sec-hubungan'; return; }
        location.href = '/profile.html?user=' + encodeURIComponent(n.fromUser);
    }
    ov = null;

    // ---------- socket realtime ----------
    function pushText(d) {
        var text = d.text || String(d.message || '').replace(/^@\S+\s*/, '');
        var html = '<b class="u">@' + esc(d.fromUser || '') + '</b> ' + withReact(text, d.reaction, d.type);
        if (d.excerpt) html += '<br><span style="color:var(--ms-gt-bbbbbb,#bbb)">&ldquo;' + esc(String(d.excerpt).slice(0, 90)) + '&rdquo;</span>';
        return html;
    }
    function onPush(d) {
        d = d || {};
        unread += 1; paintBadge();
        if (ov) { items = []; load(); return; }                           // panel terbuka: segarkan isinya, tidak perlu toast
        var href = d.postId ? postHref(d.postId) : d.type === 'DM' ? '/chat.html?user=' + encodeURIComponent(d.fromUser || '') : '/profile.html?user=' + encodeURIComponent(d.fromUser || '');
        if (d.type === 'DM' && /\/chat\.html/.test(location.pathname)) return;      // sudah di chat: pesan tampil di sana
        if (window.MediToast) MediToast.notify({ title: TITLE[d.type] || 'NOTIF', avatar: d.fromPic, text: pushText(d), href: href, icon: iconFor(d) });
    }
    function connect() {
        var s = null;
        try { if (typeof socket !== 'undefined' && socket && typeof socket.on === 'function') s = socket; } catch (e) { s = null; }   // halaman chat sudah punya koneksi: pakai itu
        if (!s) { if (typeof window.io !== 'function') return; s = window.io(); }
        s.on('push_notif', onPush);
        s.on('notif_changed', refreshCount);
        s.on('connect', refreshCount);                                    // tersambung / tersambung ulang -> sinkronkan angka dari server
    }
    document.addEventListener('visibilitychange', function () { if (!document.hidden) refreshCount(); });
    setInterval(function () { if (!document.hidden) refreshCount(); }, 60000);

    window.MediNotif = { open: open, close: close, toggle: function () { ov ? close() : open(); }, refresh: refreshCount, icon: ico };
    var ready = function () { paintBadge(); refreshCount(); connect(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
