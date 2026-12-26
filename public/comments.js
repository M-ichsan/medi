/* =================================================
   MEDI COMMENTS — komentar bersama untuk home & profil.
   - Reaksi 7 jenis di komentar & balasan (hover / tekan lama / klik = like)
   - Balasan (dilipat kalau banyak), hapus, @mention/#hashtag klik
   - GIF / gambar lewat link (pemilih GIF + perpustakaan bersama "Medi GIFs"; link yang ditempel di teks juga otomatis jadi gambar)
   - Inline hanya menampilkan 5 komentar terbaru; "LIHAT KOMENTAR LAINNYA" membuka pop-up yang bisa di-scroll sendiri
   Semua event lewat delegasi di document. Teks selalu di-escape. Gambar eksternal dimuat tanpa referrer.

   Pakai:  MediComments.html(post)  -> string HTML (taruh di mana saja; update sendiri setelah ada perubahan)
           MediComments.openThread(postId)
   Event:  document 'medi:comments' {detail: {postId, total}} setiap daftar komentar berubah (host memperbarui angka COMMENT)
   Bergantung pada: comments.css, post-media.js (lightbox, opsional), handleAutocomplete (home, opsional).
   ================================================= */
(function () {
    'use strict';
    var me = '';
    try { me = localStorage.getItem('loggedInUser') || ''; } catch (_) {}
    if (me === 'null') me = '';

    var TYPES = ['like', 'love', 'laugh', 'sad', 'angry', 'fire', 'skull'];
    var INLINE_MAX = 5;          // komentar yang tampil inline
    var REPLIES_FOLDED = 2;      // balasan yang tampil sebelum dilipat
    var posts = {};              // id -> post (comments selalu yang terbaru)
    var uid = 0;

    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
    function isHttps(u) { return typeof u === 'string' && /^https:\/\//i.test(u); }
    function bg(u) { return /^(https?:\/\/|\/assets\/avatars\/)/i.test(u || '') ? "background-image:url('" + encodeURI(u).replace(/'/g, '%27') + "')" : ''; }
    function profileHref(u) { return '/profile.html?user=' + encodeURIComponent(u); }
    function icon(type, size) { return '<img src="/assets/emojies/' + esc(type) + '.png" alt="' + esc(type) + '" width="' + size + '" height="' + size + '" draggable="false">'; }
    function fmtTime(t) {
        if (!t) return '';
        var s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000);
        if (s < 60) return 'baru saja';
        if (s < 3600) return Math.floor(s / 60) + ' mnt';
        if (s < 86400) return Math.floor(s / 3600) + ' jam';
        if (s < 7 * 86400) return Math.floor(s / 86400) + ' hari';
        return new Date(t).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    function parseText(text) {
        if (!text) return '';
        var s = esc(text);
        s = s.replace(/@([a-zA-Z0-9_]+)/g, function (m, u) { return '<a class="mention" href="' + profileHref(u) + '">' + m + '</a>'; });
        s = s.replace(/#([a-zA-Z0-9_]+)/g, function (m, t) { return '<a class="hashtag" href="/explore.html?tag=' + encodeURIComponent(t) + '">' + m + '</a>'; });
        return s;
    }
    function api(method, url, body) {
        var init = { method: method, headers: {} };
        if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
        return fetch(url, init).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, data: d }; }); })
            .catch(function () { return { ok: false, status: 0, data: { error: 'Koneksi bermasalah.' } }; });
    }
    function toast(msg, bad) {
        if (window.MediToast) { (bad ? MediToast.error : MediToast.success || MediToast.info || MediToast.error).call(MediToast, msg); return; }
        try { alert(msg); } catch (_) {}
    }
    function total(post) { return (post.comments || []).reduce(function (t, c) { return t + 1 + (c.replies ? c.replies.length : 0); }, 0); }

    // ---------- reaksi ----------
    function myType(rs) { var r = (rs || []).filter(function (x) { return x.username === me; })[0]; return r ? r.type : ''; }
    function reactBtn(node, attrs) {
        var rs = node.reactions || [], mine = myType(rs), freq = {};
        rs.forEach(function (r) { if (TYPES.indexOf(r.type) >= 0) freq[r.type] = (freq[r.type] || 0) + 1; });
        var top = Object.keys(freq).sort(function (a, b) { return freq[b] - freq[a]; }).slice(0, 3);
        var icons = top.length ? top.map(function (t) { return '<span class="mc-ric">' + icon(t, 16) + '</span>'; }).join('') : '<span class="mc-heart">♡</span>';
        return '<span class="mc-react"><button type="button" class="mc-btn' + (mine ? ' mine' : '') + '" data-mc-act="react-quick" ' + attrs + ' aria-label="Reaksi">' + icons + (rs.length ? '<span>' + rs.length + '</span>' : '') + '</button>' +
            '<span class="mc-picker" role="menu">' + TYPES.map(function (t) { return '<button type="button" class="mc-popt' + (mine === t ? ' on' : '') + '" data-mc-act="react" data-type="' + t + '" ' + attrs + ' title="' + t + '">' + icon(t, 26) + '</button>'; }).join('') + '</span></span>';
    }
    function mediaHtml(url, owner) {
        if (!isHttps(url)) return '';
        var rep = owner && owner !== me && me
            ? '<button type="button" class="mc-mrep" data-mc-act="report-media" data-src="' + esc(url) + '" title="Laporkan GIF/gambar ini" aria-label="Laporkan GIF atau gambar">&#9873;</button>' : '';
        return '<div class="mc-mwrap"><button type="button" class="mc-media" data-mc-act="zoom" data-src="' + esc(url) + '" aria-label="Lihat gambar"><img src="' + esc(url) + '" alt="GIF/gambar" loading="lazy" decoding="async" referrerpolicy="no-referrer"></button>' + rep + '</div>';
    }

    // Laporkan GIF/gambar: klik pertama minta konfirmasi (tombol berubah), klik kedua mengirim. >= 3 pelapor berbeda -> GIF disembunyikan sampai admin memutuskan.
    function reportMedia(btn, url) {
        if (!me) return toast('Login dulu ya!', true);
        if (!btn._arm) {
            btn._arm = true; btn.classList.add('arm'); btn.textContent = 'LAPOR?'; 
            btn._t = setTimeout(function () { btn._arm = false; btn.classList.remove('arm'); btn.innerHTML = '&#9873;'; }, 3500);
            return;
        }
        clearTimeout(btn._t); btn.disabled = true;
        api('POST', '/api/gifs/report', { url: url }).then(function (r) {
            if (r.ok) { btn.classList.remove('arm'); btn.classList.add('done'); btn.textContent = 'TERLAPOR'; toast('Laporan terkirim. Makasih!'); }
            else { btn.disabled = false; btn._arm = false; btn.classList.remove('arm'); btn.innerHTML = '&#9873;'; toast((r.data && r.data.error) || 'Gagal melapor.', true); }
        });
    }

    // ---------- HTML ----------
    // isi komentar: disamarkan kalau banyak yang melapor (server sudah mengosongkan text/media)
    function bodyHtml(n) {
        if (n.hidden) return '<div class="mc-text mc-hid">[ DISEMBUNYIKAN &mdash; SEDANG DIREVIEW ADMIN' + (n.username === me ? ' &middot; INI KOMENTARMU' : '') + ' ]</div>';
        return (n.text ? '<div class="mc-text">' + (window.MediLinks ? MediLinks.format(n.text, parseText) : parseText(n.text)) + '</div>' : '') + mediaHtml(n.media, n.username);
    }
    function reportBtn(n, attrs) {
        return me && n.username !== me && !n.hidden ? '<button type="button" class="mc-btn" data-mc-act="report-node" ' + attrs + ' title="Laporkan komentar ini" aria-label="Laporkan komentar ini">&#9873; LAPOR</button>' : '';
    }
    function replyHtml(c, r) {
        var attrs = 'data-cid="' + esc(c._id) + '" data-rid="' + esc(r._id) + '"';
        return '<div class="mc-r" data-rid="' + esc(r._id) + '"><a class="mc-av" data-fr="' + esc(r.username) + '" href="' + profileHref(r.username) + '" style="' + bg(r.profilePic) + '" aria-label="@' + esc(r.username) + '"></a>' +
            '<div class="mc-body"><div class="mc-bubble"><div class="mc-head"><a class="mc-name" href="' + profileHref(r.username) + '">@' + esc(r.username) + '</a><span class="mc-time">' + esc(fmtTime(r.date)) + '</span></div>' +
            bodyHtml(r) + '</div>' +
            '<div class="mc-acts">' + (r.hidden ? '' : reactBtn(r, attrs)) + '<button type="button" class="mc-btn" data-mc-act="reply-open" data-cid="' + esc(c._id) + '" data-user="' + esc(r.username) + '">↩ BALAS</button>' +
            (r.username === me ? '<button type="button" class="mc-btn bad" data-mc-act="del-reply" ' + attrs + '>HAPUS</button>' : '') + reportBtn(r, attrs) + '</div></div></div>';
    }
    function commentHtml(c) {
        var reps = c.replies || [], folded = reps.length > REPLIES_FOLDED;
        var attrs = 'data-cid="' + esc(c._id) + '"';
        var repHtml = reps.map(function (r, i) { return replyHtml(c, r).replace('class="mc-r"', 'class="mc-r"' + (folded && i < reps.length - REPLIES_FOLDED ? ' data-fold="1" hidden' : '')); }).join('');
        return '<div class="mc-c" data-cid="' + esc(c._id) + '"><a class="mc-av" data-fr="' + esc(c.username) + '" href="' + profileHref(c.username) + '" style="' + bg(c.profilePic) + '" aria-label="@' + esc(c.username) + '"></a>' +
            '<div class="mc-body"><div class="mc-bubble"><div class="mc-head"><a class="mc-name" href="' + profileHref(c.username) + '">@' + esc(c.username) + '</a><span class="mc-time">' + esc(fmtTime(c.date)) + '</span></div>' +
            bodyHtml(c) + '</div>' +
            '<div class="mc-acts">' + (c.hidden ? '' : reactBtn(c, attrs)) + '<button type="button" class="mc-btn" data-mc-act="reply-open" data-cid="' + esc(c._id) + '" data-user="' + esc(c.username) + '">↩ BALAS</button>' +
            (c.username === me ? '<button type="button" class="mc-btn bad" data-mc-act="del-comment" ' + attrs + '>HAPUS</button>' : '') + reportBtn(c, attrs) + '</div>' +
            (reps.length ? '<div class="mc-replies">' + (folded ? '<button type="button" class="mc-togg" data-mc-act="fold" data-n="' + (reps.length - REPLIES_FOLDED) + '">LIHAT ' + (reps.length - REPLIES_FOLDED) + ' BALASAN LAINNYA</button>' : '') + repHtml + '</div>' : '') +
            '<div class="mc-replybox" hidden data-cid="' + esc(c._id) + '">' + composerHtml('Tulis balasan...', true) + '</div></div></div>';
    }
    function composerHtml(placeholder, mini) {
        var id = 'mc-in-' + (++uid);
        return '<div class="mc-compose' + (mini ? ' mini' : '') + '"><div class="mc-attach" hidden><img alt="Lampiran" referrerpolicy="no-referrer"><button type="button" data-mc-act="attach-x" aria-label="Hapus lampiran">✕</button></div>' +
            '<div class="mc-row"><div class="mc-inwrap"><input type="text" id="' + id + '" class="mc-input" maxlength="500" placeholder="' + esc(placeholder) + '" aria-label="' + esc(placeholder) + '" autocomplete="off"><div id="ac-' + id + '" class="autocomplete-dropdown" style="display:none"></div></div>' +
            '<button type="button" class="mc-gifbtn" data-mc-act="gif" title="Pilih GIF / tempel link gambar" aria-label="Pilih GIF">GIF</button>' +
            '<button type="button" class="mc-send" data-mc-act="send">' + (mini ? 'BALAS' : 'KIRIM') + '</button></div></div>';
    }
    function listHtml(post, mode) {
        var cs = post.comments || [];
        if (!cs.length) return '<div class="mc-empty">Belum ada komentar. Jadilah yang pertama!</div>';
        var shown = cs, more = '';
        if (mode === 'inline' && cs.length > INLINE_MAX) {
            shown = cs.slice(cs.length - INLINE_MAX);
            more = '<button type="button" class="mc-more" data-mc-act="thread">LIHAT ' + (cs.length - INLINE_MAX) + ' KOMENTAR LAINNYA</button>';
        }
        return more + shown.map(commentHtml).join('');
    }
    function html(post, mode) {
        mode = mode || 'inline';
        posts[post._id] = post;
        return '<div class="mc" data-mc="' + esc(post._id) + '" data-mode="' + mode + '"><div class="mc-list">' + listHtml(post, mode) + '</div>' + composerHtml('Tulis komentar...', false) + '</div>';
    }

    // ---------- render ulang daftar (menjaga balasan yang dibuka & draft) ----------
    function rerender(pid) {
        var post = posts[pid]; if (!post) return;
        document.querySelectorAll('.mc[data-mc="' + pid + '"]').forEach(function (root) {
            var list = root.querySelector('.mc-list'), mode = root.getAttribute('data-mode');
            var unfolded = {}, drafts = {}, openBoxes = {}, scroll = list.scrollTop;
            list.querySelectorAll('.mc-c').forEach(function (cn) {
                var cid = cn.getAttribute('data-cid');
                var t = cn.querySelector('[data-mc-act="fold"]'); if (t && t.hidden) unfolded[cid] = true;
                var box = cn.querySelector('.mc-replybox');
                if (box && !box.hidden) { openBoxes[cid] = true; drafts[cid] = box.querySelector('.mc-input').value; }
            });
            list.innerHTML = listHtml(post, mode);
            list.querySelectorAll('.mc-c').forEach(function (cn) {
                var cid = cn.getAttribute('data-cid');
                if (unfolded[cid]) unfold(cn);
                if (openBoxes[cid]) { var box = cn.querySelector('.mc-replybox'); box.hidden = false; box.querySelector('.mc-input').value = drafts[cid]; wireAutocomplete(box.querySelector('.mc-input')); }
            });
            list.scrollTop = scroll;
        });
        document.dispatchEvent(new CustomEvent('medi:comments', { detail: { postId: pid, total: total(post) } }));
    }
    function unfold(cn) {
        cn.querySelectorAll('.mc-r[data-fold]').forEach(function (r) { r.hidden = false; });
        var t = cn.querySelector('[data-mc-act="fold"]'); if (t) t.hidden = true;
    }
    function applyPost(pid, data) {
        if (!posts[pid] || !data || !Array.isArray(data.comments)) return;
        posts[pid].comments = data.comments;
        rerender(pid);
    }
    function findNode(pid, cid, rid) {
        var post = posts[pid]; if (!post) return null;
        var c = (post.comments || []).filter(function (x) { return String(x._id) === cid; })[0];
        if (!c || !rid) return c || null;
        return (c.replies || []).filter(function (x) { return String(x._id) === rid; })[0] || null;
    }

    // ---------- @mention autocomplete (hanya kalau halaman punya handleAutocomplete) ----------
    function wireAutocomplete(input) {
        if (!input || input._acWired || typeof window.handleAutocomplete !== 'function') return;
        input._acWired = true;
        input.addEventListener('input', function () { window.handleAutocomplete(input, 'ac-' + input.id); });
    }
    document.addEventListener('focusin', function (e) { if (e.target.classList && e.target.classList.contains('mc-input')) wireAutocomplete(e.target); });

    // ---------- kirim ----------
    function needLogin() { if (me) return false; toast('Login dulu ya!', true); return true; }
    function composeOf(t) { return t.closest('.mc-compose'); }
    function setAttach(compose, url) {
        compose._media = url || '';
        var box = compose.querySelector('.mc-attach'), img = box.querySelector('img');
        box.hidden = !url; if (url) img.src = url; else img.removeAttribute('src');
    }
    function send(t) {
        if (needLogin()) return;
        var root = t.closest('.mc'), pid = root.getAttribute('data-mc'), compose = composeOf(t);
        var input = compose.querySelector('.mc-input'), text = input.value.trim(), media = compose._media || '';
        if (!text && !media) return;
        var rbox = t.closest('.mc-replybox');
        var url = '/api/posts/' + encodeURIComponent(pid) + '/comment' + (rbox ? '/' + encodeURIComponent(rbox.getAttribute('data-cid')) + '/reply' : '');
        var body = { text: text }; if (media) body.media = media;
        t.disabled = true;
        api('POST', url, body).then(function (r) {
            t.disabled = false;
            if (!r.ok) return toast((r.data && r.data.error) || 'Gagal mengirim.', true);
            input.value = ''; setAttach(compose, '');
            if (rbox) rbox.hidden = true;
            applyPost(pid, r.data);
            if (root.getAttribute('data-mode') === 'full') { var l = root.querySelector('.mc-list'); l.scrollTop = rbox ? l.scrollTop : l.scrollHeight; }
        });
    }
    function react(t, type) {
        if (needLogin()) return;
        var root = t.closest('.mc'), pid = root.getAttribute('data-mc'), cid = t.getAttribute('data-cid'), rid = t.getAttribute('data-rid');
        var node = findNode(pid, cid, rid); if (!node) return;
        if (!type) type = myType(node.reactions) || 'like';       // klik tombol = like, atau cabut reaksiku
        var url = '/api/posts/' + encodeURIComponent(pid) + '/comment/' + encodeURIComponent(cid) + (rid ? '/reply/' + encodeURIComponent(rid) : '') + '/react';
        api('POST', url, { type: type }).then(function (r) {
            if (!r.ok) return toast((r.data && r.data.error) || 'Gagal bereaksi.', true);
            node.reactions = r.data.reactions || [];
            rerender(pid);
        });
    }
    // Laporkan komentar/balasan: klik pertama minta konfirmasi (tombol berubah), klik kedua mengirim.
    function reportNodeBtn(btn) {
        if (!me) return toast('Login dulu ya!', true);
        if (!btn._arm) {
            btn._arm = true; btn.classList.add('bad'); btn.textContent = 'YAKIN LAPOR?';
            btn._t = setTimeout(function () { btn._arm = false; btn.classList.remove('bad'); btn.innerHTML = '&#9873; LAPOR'; }, 3500);
            return;
        }
        clearTimeout(btn._t); btn.disabled = true;
        var pid = btn.closest('.mc').getAttribute('data-mc'), cid = btn.getAttribute('data-cid'), rid = btn.getAttribute('data-rid');
        api('POST', '/api/posts/' + encodeURIComponent(pid) + '/comment/' + encodeURIComponent(cid) + (rid ? '/reply/' + encodeURIComponent(rid) : '') + '/report').then(function (r) {
            if (r.ok) { btn.classList.remove('bad'); btn.textContent = 'TERLAPOR'; toast('Laporan terkirim. Makasih!'); }
            else { btn.disabled = false; btn._arm = false; btn.classList.remove('bad'); btn.innerHTML = '&#9873; LAPOR'; toast((r.data && r.data.error) || 'Gagal melapor.', true); }
        });
    }

    function del(t, isReply) {
        if (!confirm(isReply ? 'Hapus balasan ini?' : 'Hapus komentar ini?')) return;
        var pid = t.closest('.mc').getAttribute('data-mc'), cid = t.getAttribute('data-cid'), rid = t.getAttribute('data-rid');
        api('DELETE', '/api/posts/' + encodeURIComponent(pid) + '/comment/' + encodeURIComponent(cid) + (isReply ? '/reply/' + encodeURIComponent(rid) : '')).then(function (r) {
            if (!r.ok) return toast((r.data && r.data.error) || 'Gagal menghapus.', true);
            api('GET', '/api/posts/' + encodeURIComponent(pid) + '/comments').then(function (x) { if (x.ok) applyPost(pid, x.data); });
        });
    }

    // ---------- pemilih GIF ----------
    var picker = null;
    function closePicker() { if (picker) { picker.ov.remove(); document.removeEventListener('keydown', pickerKey, true); picker = null; } }
    function pickerKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closePicker(); } }
    function openPicker(onChoose) {
        closePicker();
        var ov = el('div', 'mc-gif-ov'); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Pilih GIF');
        var box = el('div', 'mc-gif');
        var head = el('div', 'mc-gif-head'); head.appendChild(el('b', '', '[ MEDI GIFS ]'));
        var x = el('button', 'mc-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Tutup'); x.onclick = closePicker; head.appendChild(x);
        var tabs = el('div', 'mc-gif-tabs'), tp = el('button', 'mc-tab on', 'POPULER'), tr = el('button', 'mc-tab', 'TERBARU'); tp.type = tr.type = 'button'; tabs.appendChild(tp); tabs.appendChild(tr);
        var paste = el('div', 'mc-gif-paste'), inp = document.createElement('input'); inp.type = 'text'; inp.placeholder = 'Tempel link GIF / gambar (.gif .png .jpg .webp)'; inp.maxLength = 500; inp.setAttribute('aria-label', 'Link GIF atau gambar');
        var useBtn = el('button', '', 'PAKAI'); useBtn.type = 'button'; paste.appendChild(inp); paste.appendChild(useBtn);
        var hint = el('div', 'mc-gif-hint', 'Link dari Giphy, Tenor, Imgur, dll. GIF yang kamu pakai masuk ke Medi GIFs dan bisa dipakai semua orang.');
        var grid = el('div', 'mc-gif-grid');
        box.appendChild(head); box.appendChild(tabs); box.appendChild(paste); box.appendChild(hint); box.appendChild(grid);
        ov.appendChild(box); document.body.appendChild(ov);
        ov.addEventListener('mousedown', function (e) { if (e.target === ov) closePicker(); });
        document.addEventListener('keydown', pickerKey, true);
        picker = { ov: ov };

        var sort = 'popular', page = 0;
        function choose(url) { closePicker(); onChoose(url); }
        function load(reset) {
            if (reset) { page = 0; grid.textContent = ''; }
            var loading = grid.querySelector('.mc-gif-msg'); if (loading) loading.remove();
            var msg = el('div', 'mc-gif-msg', 'Memuat…'); grid.appendChild(msg);
            api('GET', '/api/gifs?sort=' + sort + '&page=' + page).then(function (r) {
                msg.remove();
                var oldMore = grid.querySelector('.mc-gif-more'); if (oldMore) oldMore.remove();
                if (!r.ok) { grid.appendChild(el('div', 'mc-gif-msg', (r.data && r.data.error) || 'Gagal memuat.')); return; }
                r.data.gifs.forEach(function (g) {
                    if (!isHttps(g.url)) return;
                    var b = el('button', 'mc-gif-item'); b.type = 'button'; b.setAttribute('aria-label', 'Pilih GIF');
                    var im = document.createElement('img'); im.src = g.url; im.alt = 'GIF'; im.loading = 'lazy'; im.decoding = 'async'; im.referrerPolicy = 'no-referrer';
                    b.appendChild(im); b.onclick = function () { choose(g.url); };
                    var cell = el('div', 'mc-gif-cell'); cell.appendChild(b);
                    var fl = el('button', 'mc-mrep', '\u2691'); fl.type = 'button'; fl.title = 'Laporkan GIF ini'; fl.setAttribute('aria-label', 'Laporkan GIF ini');
                    fl.onclick = function (ev) { ev.stopPropagation(); reportMedia(fl, g.url); };
                    cell.appendChild(fl); grid.appendChild(cell);
                });
                if (!grid.querySelector('.mc-gif-item')) grid.appendChild(el('div', 'mc-gif-msg', 'Belum ada GIF. Tempel link GIF di atas untuk memulai koleksi!'));
                if (r.data.more) { var m = el('button', 'mc-tab mc-gif-more', 'MUAT LAGI'); m.type = 'button'; m.onclick = function () { page++; load(false); }; grid.appendChild(m); }
            });
        }
        tp.onclick = function () { sort = 'popular'; tp.classList.add('on'); tr.classList.remove('on'); load(true); };
        tr.onclick = function () { sort = 'recent'; tr.classList.add('on'); tp.classList.remove('on'); load(true); };
        function useLink() {
            var url = inp.value.trim(); if (!url) return;
            useBtn.disabled = true;
            api('POST', '/api/gifs', { url: url }).then(function (r) {
                useBtn.disabled = false;
                if (r.ok) return choose(r.data.url);
                if (r.data && r.data.code === 'NOT_GIF' && r.data.url) return choose(r.data.url);   // gambar biasa: dipakai langsung, tidak masuk perpustakaan
                toast((r.data && r.data.error) || 'Link tidak bisa dipakai.', true);
            });
        }
        useBtn.onclick = useLink;
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); useLink(); } });
        load(true);
        setTimeout(function () { inp.focus(); }, 30);
    }

    // ---------- pop-up komentar ----------
    var thread = null;
    function closeThread() {
        if (!thread) return;
        thread.ov.remove(); document.documentElement.classList.remove('mc-lock');
        document.removeEventListener('keydown', threadKey);
        if (thread.opener && document.contains(thread.opener)) thread.opener.focus();
        thread = null;
    }
    function threadKey(e) { if (e.key === 'Escape' && !picker) closeThread(); }
    function openThread(pid, opener) {
        var post = posts[pid]; if (!post) return;
        closeThread();
        var ov = el('div', 'mc-ov'), dlg = el('div', 'mc-dialog'); dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-label', 'Komentar');
        var head = el('div', 'mc-dhead'); head.appendChild(el('b', '', '[ KOMENTAR · ' + total(post) + ' ]'));
        var x = el('button', 'mc-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Tutup'); x.onclick = closeThread; head.appendChild(x);
        dlg.appendChild(head);
        var summary = el('div', 'mc-dpost'); summary.appendChild(el('b', '', '@' + post.username));
        summary.appendChild(document.createTextNode((post.content || (post.imageUrl ? '[foto]' : '')).slice(0, 300)));
        dlg.appendChild(summary);
        dlg.insertAdjacentHTML('beforeend', html(post, 'full'));
        ov.appendChild(dlg); document.body.appendChild(ov); document.documentElement.classList.add('mc-lock');
        ov.addEventListener('mousedown', function (e) { if (e.target === ov) closeThread(); });
        document.addEventListener('keydown', threadKey);
        thread = { ov: ov, opener: opener || null };
        var list = dlg.querySelector('.mc-list'); list.scrollTop = list.scrollHeight;
        var inp = dlg.querySelector('.mc-compose .mc-input'); if (inp) inp.focus();
        // data terbaru dari server
        api('GET', '/api/posts/' + encodeURIComponent(pid) + '/comments').then(function (r) {
            if (r.ok && thread && thread.ov === ov) { posts[pid].comments = r.data.comments; rerender(pid); var l = dlg.querySelector('.mc-list'); if (l) l.scrollTop = l.scrollHeight; head.firstChild.textContent = '[ KOMENTAR · ' + total(posts[pid]) + ' ]'; }
        });
    }
    document.addEventListener('medi:comments', function (e) {
        if (thread && e.detail && posts[e.detail.postId]) { var b = thread.ov.querySelector('.mc-dhead b'); if (b) b.textContent = '[ KOMENTAR · ' + e.detail.total + ' ]'; }
    });

    // ---------- event ----------
    var pressTimer = null;
    document.addEventListener('click', function (e) {
        var t = e.target.closest && e.target.closest('[data-mc-act]'); if (!t || !t.closest('.mc')) return;
        var act = t.getAttribute('data-mc-act');
        if (act === 'react-quick') { var wrap = t.closest('.mc-react'); if (wrap.classList.contains('open')) { wrap.classList.remove('open'); return; } return react(t, ''); }
        if (act === 'react') { t.closest('.mc-react').classList.remove('open'); return react(t, t.getAttribute('data-type')); }
        if (act === 'send') return send(t);
        if (act === 'gif') { var cp = composeOf(t); return openPicker(function (url) { setAttach(cp, url); var i = cp.querySelector('.mc-input'); if (i) i.focus(); }); }
        if (act === 'report-media') { e.preventDefault(); e.stopPropagation(); return reportMedia(t, t.getAttribute('data-src')); }
        if (act === 'attach-x') return setAttach(composeOf(t), '');
        if (act === 'thread') return openThread(t.closest('.mc').getAttribute('data-mc'), t);
        if (act === 'fold') return unfold(t.closest('.mc-c'));
        if (act === 'report-node') return reportNodeBtn(t);
        if (act === 'del-comment') return del(t, false);
        if (act === 'del-reply') return del(t, true);
        if (act === 'zoom') { var src = t.getAttribute('data-src'); if (window.openPostLightbox) { e.preventDefault(); e.stopPropagation(); window.openPostLightbox([src], 0); } else window.open(src, '_blank', 'noopener'); return; }
        if (act === 'reply-open') {
            var cn = t.closest('.mc-c'), box = cn.querySelector('.mc-replybox'), input = box.querySelector('.mc-input'), user = t.getAttribute('data-user');
            box.hidden = false; wireAutocomplete(input);
            if (input.value.indexOf('@' + user) !== 0) input.value = '@' + user + ' ';
            input.focus(); input.setSelectionRange(input.value.length, input.value.length);
        }
    });
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' || e.isComposing || !e.target.classList || !e.target.classList.contains('mc-input')) return;
        if (document.querySelector('.autocomplete-dropdown[style*="block"]') && e.target.parentNode.querySelector('.autocomplete-dropdown[style*="block"]')) return; // Enter dipakai memilih saran
        e.preventDefault();
        var s = composeOf(e.target).querySelector('.mc-send'); if (s) s.click();
    });
    // tekan lama di layar sentuh -> buka picker reaksi
    document.addEventListener('touchstart', function (e) {
        var b = e.target.closest && e.target.closest('.mc-react > .mc-btn'); if (!b) return;
        pressTimer = setTimeout(function () { b.parentNode.classList.add('open'); b._long = true; }, 420);
    }, { passive: true });
    ['touchend', 'touchmove', 'touchcancel'].forEach(function (n) { document.addEventListener(n, function () { clearTimeout(pressTimer); }, { passive: true }); });
    document.addEventListener('click', function (e) { if (!e.target.closest || !e.target.closest('.mc-react')) document.querySelectorAll('.mc-react.open').forEach(function (n) { n.classList.remove('open'); }); }, true);

    window.MediComments = { pickGif: openPicker, reportMedia: reportMedia, html: html, openThread: openThread, total: total, rerender: rerender, _posts: posts };
})();
