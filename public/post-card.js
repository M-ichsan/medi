/* =================================================
   MEDI POST CARD — kartu post lengkap (sama dengan kartu post di home) untuk halaman lain, mis. profil.
   Fitur: reaksi 7 jenis (hover / tekan lama), komentar + balasan + hapus, share ke chat, menu •••
   (statistik, pin, edit caption, hapus, DM, mute, salin link, simpan, laporkan), carousel foto.
   Semua event lewat delegasi (data-act) jadi kartu bisa dipakai di mana saja (daftar, modal grid).
   Bergantung pada: medi-core.js (mediEscape), post-media.js (carousel), share-post.js (opsional, tombol SHARE).

   Pakai:  MediPost.ready.then(() => { el.innerHTML = posts.map(p => MediPost.html(p)).join(''); });
           MediPost.configure({ onDelete(id){}, onChange(post){}, onSaveChange(id, saved){} });
           MediPost.openModal(post)  // kartu dalam modal (dipakai tampilan grid)
   ================================================= */
(function () {
    'use strict';
    var me = '';
    try { me = localStorage.getItem('loggedInUser') || ''; } catch (_) {}
    if (me === 'null') me = '';

    var TYPES = ['like', 'love', 'laugh', 'sad', 'angry', 'fire', 'skull'];
    var REPORT_REASONS = ['Konten tidak pantas', 'Spam atau iklan', 'Informasi palsu', 'Pelecehan atau bullying', 'Lainnya'];
    var hooks = { onDelete: null, onChange: null, onSaveChange: null };
    var saved = new Set(), muted = new Set();
    var cache = {};            // id -> data post terbaru (untuk modal statistik/reaksi/edit)

    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
    function isHttp(u) { return typeof u === 'string' && /^(https?:\/\/|\/assets\/avatars\/)/i.test(u); }
    function bgStyle(u) { return isHttp(u) ? "background-image:url('" + encodeURI(u).replace(/'/g, '%27') + "')" : ''; }
    function profileHref(u) { return '/profile.html?user=' + encodeURIComponent(u); }
    function fmtTime(t) {
        if (!t) return '';
        var d = new Date(t);
        return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) + ' | ' + d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    }
    function api(method, url, body) {
        var init = { method: method, headers: {} };
        if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
        return fetch(url, init).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, data: d }; }); })
            .catch(function () { return { ok: false, status: 0, data: { error: 'Koneksi bermasalah.' } }; });
    }

    // ---------- toast ----------
    var toastEl, toastTimer;
    function toast(msg, bad) {
        if (!toastEl) { toastEl = el('div', 'mp-toast'); toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
        toastEl.textContent = msg; toastEl.className = 'mp-toast show' + (bad ? ' bad' : '');
        clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.className = 'mp-toast'; }, 2600);
    }

    // ---------- teks: escape dulu, baru @mention / #hashtag ----------
    function parseContent(text) {
        if (!text) return '';
        var s = esc(text);
        s = s.replace(/@([a-zA-Z0-9_]+)/g, function (m, u) { return '<a class="mention mp-mention" href="' + profileHref(u) + '">' + m + '</a>'; });
        s = s.replace(/#([a-zA-Z0-9_]+)/g, function (m, t) { return '<a class="hashtag mp-hash" href="/explore.html?tag=' + encodeURIComponent(t) + '">' + m + '</a>'; });
        return s;
    }

    // ---------- reaksi ----------
    function icon(type, size) { return '<img src="/assets/emojies/' + esc(type) + '.png" alt="' + esc(type) + '" width="' + (size || 20) + '" height="' + (size || 20) + '" draggable="false">'; }
    function reactionIcons(reactions) {
        if (!reactions || !reactions.length) return '<span class="mp-heart">♥</span>';
        var freq = {};
        reactions.forEach(function (r) { if (TYPES.indexOf(r.type) >= 0) freq[r.type] = (freq[r.type] || 0) + 1; });
        var top = Object.keys(freq).sort(function (a, b) { return freq[b] - freq[a]; }).slice(0, 3);
        if (!top.length) return '<span class="mp-heart">♥</span>';
        return top.map(function (t, i) { return '<span class="mp-ric" style="margin-left:' + (i ? -4 : 0) + 'px;z-index:' + (3 - i) + '">' + icon(t, 20) + '</span>'; }).join('');
    }
    function myReaction(reactions) { var r = (reactions || []).filter(function (x) { return x.username === me; })[0]; return r ? r.type : ''; }
    function commentTotal(post) { return (post.comments || []).reduce(function (t, c) { return t + 1 + (c.replies ? c.replies.length : 0); }, 0); }

    // ---------- HTML kartu ----------
    function menuHtml(post) {
        return window.MediPostMenu.inner({
            own: post.username === me, pinned: !!post.pinned, saved: saved.has(String(post._id)), muted: muted.has(post.username), username: post.username
        }, function (act) { return ' data-act="' + act + '"'; });
    }

    function html(post) {
        cache[post._id] = post;
        var id = esc(post._id), mine = myReaction(post.reactions);
        var media = window.postMediaHtml ? window.postMediaHtml(post) : '';
        var shareBtn = typeof window.openSharePost === 'function'
            ? '<button type="button" class="mp-btn mp-share" data-act="share" title="Bagikan ke chat"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M15.854.146a.5.5 0 0 1 .11.54l-5.819 14.547a.75.75 0 0 1-1.329.124l-3.178-4.995L.643 7.184a.75.75 0 0 1 .124-1.33L15.314.037a.5.5 0 0 1 .54.11ZM6.636 10.07l2.761 4.338L14.13 2.576zm6.787-8.201L1.591 6.602l4.339 2.76z"/></svg><span>SHARE</span></button>'
            : '<span></span>';
        return '<article class="mp-card" data-pid="' + id + '">' +
            '<div class="mp-head">' +
            '<a class="mp-who" href="' + profileHref(post.username) + '"><span class="mp-av" data-fr="' + esc(post.username) + '" style="' + bgStyle(post.profilePic) + '"></span><span><b class="mp-name">@' + esc(post.username) + '</b>' +
            '<span class="mp-time">' + esc(fmtTime(post.timestamp)) + (post.pinned ? ' · <span class="mp-pin">✦ PINNED</span>' : '') + '</span></span></a>' +
            '<div class="mp-menuwrap"><button type="button" class="mp-btn mp-dots" data-act="menu" aria-haspopup="true" aria-label="Menu post">•••</button><div class="mp-menu mpm" role="menu" hidden>' + menuHtml(post) + '</div></div>' +
            '</div>' +
            (post.content ? '<div class="mp-content">' + (window.MediLinks ? MediLinks.format(post.content, parseContent, { preview: true }) : parseContent(post.content)) + '</div>' : '') +
            media +
            (window.MediRepost ? window.MediRepost.strip(post) : '') +
            '<div class="mp-actions">' +
            '<div class="mp-react"><button type="button" class="mp-btn mp-rbtn' + (mine ? ' mine' : '') + '" data-act="react-quick" aria-label="Reaksi">' +
            '<span class="mp-ricons">' + reactionIcons(post.reactions) + '</span><span class="mp-rcount" data-act="who">' + (post.reactions || []).length + '</span></button>' +
            '<div class="mp-picker" role="menu">' + TYPES.map(function (t) { return '<button type="button" class="mp-popt' + (mine === t ? ' on' : '') + '" data-act="react" data-type="' + t + '" title="' + t + '">' + icon(t, 28) + '</button>'; }).join('') + '</div></div>' +
            '<button type="button" class="mp-btn" data-act="comments">COMMENT (' + commentTotal(post) + ')</button>' +
            '<span class="rp-wrap">' + shareBtn + (window.MediRepost ? window.MediRepost.chip(post) : '') + '</span></div>' +
            '<div class="mp-csec" hidden>' + (window.MediComments ? window.MediComments.html(post) : '') + '</div>' +
            '</article>';
    }

    // ---------- refresh satu kartu dari server ----------
    function refresh(pid, keepOpen) {
        return api('GET', '/api/posts/' + encodeURIComponent(pid)).then(function (r) {
            var nodes = document.querySelectorAll('.mp-card[data-pid="' + pid + '"]');
            if (!r.ok) { if (r.status === 404) nodes.forEach(function (n) { n.remove(); }); return null; }
            nodes.forEach(function (node) {
                var wasOpen = keepOpen !== false && !node.querySelector('.mp-csec').hidden;
                var draft = node.querySelector('.mc > .mc-compose .mc-input');
                var draftVal = draft ? draft.value : '';
                var tmp = document.createElement('div'); tmp.innerHTML = html(r.data);
                var fresh = tmp.firstElementChild;
                if (wasOpen) { fresh.querySelector('.mp-csec').hidden = false; var di = fresh.querySelector('.mc > .mc-compose .mc-input'); if (di) di.value = draftVal; }
                node.replaceWith(fresh);
            });
            if (hooks.onChange) hooks.onChange(r.data);
            return r.data;
        });
    }

    // ---------- modal kecil ----------
    function modal(title, body, actions) {
        var ov = el('div', 'mp-ov'); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
        var box = el('div', 'mp-mbox');
        var head = el('div', 'mp-mhead'); head.appendChild(el('b', '', title));
        var x = el('button', 'mp-mx', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Tutup'); head.appendChild(x);
        var close = function () { ov.remove(); document.removeEventListener('keydown', onKey); };
        function onKey(e) { if (e.key === 'Escape') close(); }
        x.onclick = close; ov.addEventListener('mousedown', function (e) { if (e.target === ov) close(); });
        document.addEventListener('keydown', onKey);
        box.appendChild(head); box.appendChild(body);
        if (actions && actions.length) {
            var foot = el('div', 'mp-mfoot');
            actions.forEach(function (a) { var b = el('button', 'mp-btn' + (a.primary ? ' acc' : ''), a.label); b.type = 'button'; b.onclick = function () { a.run(close, b); }; foot.appendChild(b); });
            box.appendChild(foot);
        }
        ov.appendChild(box); document.body.appendChild(ov);
        return { close: close, box: box };
    }
    function chips(list, empty) {
        var w = el('div', 'mp-chips');
        if (!list.length) { w.appendChild(el('span', 'mp-empty', empty)); return w; }
        list.forEach(function (u) { var a = el('a', 'mp-chip', '@' + u); a.href = profileHref(u); w.appendChild(a); });
        return w;
    }

    function openStats(pid) {
        var body = el('div', 'mp-mbody'); body.textContent = 'Memuat...';
        modal('[ STATISTICS ]', body);
        var post = cache[pid];
        api('POST', '/api/posts/' + pid + '/view', {}).then(function () { return api('GET', '/api/posts/' + pid + '/stats'); }).then(function (r) {
            body.textContent = '';
            if (!r.ok) { body.textContent = (r.data && r.data.error) || 'Gagal memuat statistik.'; return; }
            var d = r.data, grid = el('div', 'mp-stats');
            [['VIEWS', d.viewCount || 0], ['LIKES', d.likeCount || 0], ['REAKSI', post ? (post.reactions || []).length : 0], ['KOMENTAR', post ? commentTotal(post) : 0]].forEach(function (s) {
                var c = el('div', 'mp-stat'); c.appendChild(el('b', '', String(s[1]))); c.appendChild(el('span', '', s[0])); grid.appendChild(c);
            });
            body.appendChild(grid);
            body.appendChild(el('div', 'mp-sub', '// DILIKE OLEH')); body.appendChild(chips(d.likers || [], 'Belum ada yang like'));
            body.appendChild(el('div', 'mp-sub', '// DILIHAT OLEH')); body.appendChild(chips(d.viewers || [], 'Belum ada yang lihat'));
        });
    }

    function openWho(pid) {
        var post = cache[pid]; if (!post || !(post.reactions || []).length) return;
        var body = el('div', 'mp-mbody');
        post.reactions.forEach(function (r) {
            var row = el('a', 'mp-whorow'); row.href = profileHref(r.username);
            row.insertAdjacentHTML('beforeend', icon(r.type, 22)); row.appendChild(el('span', '', '@' + r.username));
            body.appendChild(row);
        });
        modal('[ REAKSI ]', body);
    }

    function openEdit(pid) {
        var post = cache[pid]; if (!post) return;
        var body = el('div', 'mp-mbody'), ta = el('textarea', 'mp-ta'); ta.maxLength = 2000; ta.value = post.content || ''; ta.setAttribute('aria-label', 'Caption');
        body.appendChild(ta);
        var m = modal('[ EDIT_CAPTION ]', body, [
            { label: 'BATAL', run: function (close) { close(); } },
            { label: 'SIMPAN', primary: true, run: function (close, btn) {
                var text = ta.value.trim();
                if (!text) return toast('Caption tidak boleh kosong!', true);
                btn.disabled = true;
                api('PATCH', '/api/posts/' + pid + '/edit', { content: text }).then(function (r) {
                    if (!r.ok) { btn.disabled = false; return toast((r.data && r.data.error) || 'Gagal menyimpan.', true); }
                    close(); toast('Caption diperbarui!'); refresh(pid);
                });
            } }
        ]);
        setTimeout(function () { ta.focus(); }, 30);
    }

    function openReport(pid) {
        var body = el('div', 'mp-mbody'), chosen = null;
        REPORT_REASONS.forEach(function (reason) {
            var b = el('button', 'mp-ropt', reason); b.type = 'button';
            b.onclick = function () { chosen = reason; Array.prototype.forEach.call(body.children, function (c) { c.classList.toggle('on', c === b); }); };
            body.appendChild(b);
        });
        modal('[ REPORT_POST ]', body, [
            { label: 'BATAL', run: function (close) { close(); } },
            { label: 'KIRIM', primary: true, run: function (close, btn) {
                if (!chosen) return toast('Pilih alasan dulu!', true);
                btn.disabled = true;
                api('POST', '/api/posts/' + pid + '/report', { reason: chosen }).then(function (r) {
                    close();
                    if (r.ok && r.data.success === false) toast(r.data.message || 'Sudah dilaporkan');
                    else toast(r.ok ? 'Laporan terkirim, terima kasih!' : ((r.data && r.data.error) || 'Gagal melapor.'), !r.ok);
                });
            } }
        ]);
    }

    // jumlah komentar di tombol COMMENT ikut berubah saat MediComments memperbarui daftar
    document.addEventListener('medi:comments', function (e) {
        var pid = e.detail && e.detail.postId; if (!pid) return;
        document.querySelectorAll('.mp-card[data-pid="' + pid + '"] [data-act="comments"]').forEach(function (b) { b.textContent = 'COMMENT (' + e.detail.total + ')'; });
        if (hooks.onChange && cache[pid]) hooks.onChange(cache[pid]);
    });

    // ---------- aksi ----------
    function closeMenus() { if (window.MediPostMenu) MediPostMenu.close(); }
    function needLogin() { if (me) return false; toast('Login dulu ya!', true); return true; }

    function react(pid, type) {
        if (needLogin()) return;
        api('POST', '/api/posts/' + pid + '/react', { type: type }).then(function (r) {
            if (!r.ok) return toast((r.data && r.data.error) || 'Gagal bereaksi.', true);
            var post = cache[pid]; if (post) post.reactions = r.data.reactions || [];
            document.querySelectorAll('.mp-card[data-pid="' + pid + '"]').forEach(function (card) {
                var rs = r.data.reactions || [], mine = myReaction(rs);
                card.querySelector('.mp-ricons').innerHTML = reactionIcons(rs);
                card.querySelector('.mp-rcount').textContent = rs.length;
                card.querySelector('.mp-rbtn').classList.toggle('mine', !!mine);
                card.querySelectorAll('.mp-popt').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-type') === mine); });
                card.querySelector('.mp-picker').classList.remove('visible');
            });
            if (hooks.onChange && post) hooks.onChange(post);
        });
    }

    var actions = {
        'react-quick': function (card, t, pid) { if (card._longPressed) { card._longPressed = false; return; } react(pid, 'like'); },
        'react': function (card, t, pid) { react(pid, t.getAttribute('data-type')); },
        'who': function (card, t, pid) { openWho(pid); },
        'comments': function (card) {
            var s = card.querySelector('.mp-csec'); s.hidden = !s.hidden;
            if (!s.hidden) { var i = s.querySelector('.mc > .mc-compose .mc-input'); if (i && window.matchMedia('(hover:hover)').matches) i.focus(); }
        },
        'share': function (card, t, pid) { if (typeof window.openSharePost === 'function') window.openSharePost(pid); },
        'menu': function (card, t) { MediPostMenu.toggle(card.querySelector('.mp-menu'), t, card); },
        'stats': function (card, t, pid) { openStats(pid); },
        'pin': function (card, t, pid) {
            api('POST', '/api/posts/' + pid + '/pin', {}).then(function (r) {
                if (!r.ok) return toast((r.data && r.data.error) || 'Gagal.', true);
                toast(r.data.pinned ? 'Post di-pin!' : 'Post di-unpin!');
                if (hooks.onPin) hooks.onPin(pid, r.data.pinned); else refresh(pid);
            });
        },
        'edit': function (card, t, pid) { openEdit(pid); },
        'delete': function (card, t, pid) {
            if (!confirm('Yakin mau hapus postingan ini?')) return;
            api('DELETE', '/api/posts/' + pid).then(function (r) {
                if (!r.ok) return toast((r.data && r.data.error) || 'Gagal menghapus post.', true);
                document.querySelectorAll('.mp-card[data-pid="' + pid + '"]').forEach(function (n) { n.remove(); });
                document.querySelectorAll('.mp-cardov').forEach(function (o) { if (!o.querySelector('.mp-card')) o.querySelector('.mp-mx.big').click(); });
                toast('Post dihapus.'); if (hooks.onDelete) hooks.onDelete(pid);
            });
        },
        'dm': function (card, t, pid) { var p = cache[pid]; if (p) window.location.href = '/chat.html?to=' + encodeURIComponent(p.username); },
        'mute': function (card, t, pid) {
            var p = cache[pid]; if (!p) return;
            var was = muted.has(p.username);
            api('POST', was ? '/api/users/unmute' : '/api/users/mute', { targetUsername: p.username }).then(function (r) {
                if (!r.ok) return toast((r.data && r.data.error) || 'Gagal.', true);
                if (was) muted.delete(p.username); else muted.add(p.username);
                toast(was ? '@' + p.username + ' di-unmute!' : '@' + p.username + ' di-mute dari feed!');
                closeMenus();
                document.querySelectorAll('.mp-card').forEach(function (c) { var cp = cache[c.getAttribute('data-pid')]; if (cp && cp.username === p.username) c.querySelector('.mp-menu').innerHTML = menuHtml(cp); });
            });
        },
        'copy': function (card, t, pid) {
            var url = window.location.origin + '/post/' + pid;
            (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { toast('Link post disalin!'); }, function () { toast('Gagal salin link', true); });
            closeMenus();
        },
        'save': function (card, t, pid) {
            var was = saved.has(pid);
            api(was ? 'DELETE' : 'POST', '/api/posts/' + pid + '/save').then(function (r) {
                if (!r.ok) return toast((r.data && r.data.error) || 'Gagal.', true);
                if (was) saved.delete(pid); else saved.add(pid);
                toast(was ? 'Dihapus dari simpanan.' : 'Post disimpan! Lihat di tab SAVED profilmu.');
                closeMenus();
                document.querySelectorAll('.mp-card[data-pid="' + pid + '"]').forEach(function (c) { c.querySelector('.mp-menu').innerHTML = menuHtml(cache[pid]); });
                if (hooks.onSaveChange) hooks.onSaveChange(pid, !was);
            });
        },
        'report': function (card, t, pid) { closeMenus(); if (!needLogin()) openReport(pid); }
    };

    // ---------- delegasi event (sekali untuk seluruh halaman) ----------
    document.addEventListener('click', function (e) {
        var t = e.target.closest && e.target.closest('[data-act]');
        if (!t) { if (!(e.target.closest && e.target.closest('.mp-menuwrap')) || (e.target.classList && e.target.classList.contains('mp-menu'))) closeMenus(); return; }
        var menu = t.closest('.mp-menu');
        var card = t.closest('.mp-card') || (menu && menu._card); if (!card) return;
        var fn = actions[t.getAttribute('data-act')]; if (!fn) return;
        if (t.getAttribute('data-act') !== 'menu') closeMenus();
        fn(card, t, card.getAttribute('data-pid'));
    });
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' || !e.target.classList || !e.target.classList.contains('mp-input')) return;
        var btn = e.target.parentElement.querySelector('[data-act="comment-send"], [data-act="reply-send"]');
        if (btn) { e.preventDefault(); btn.click(); }
    });
    // tekan lama (layar sentuh) -> tampilkan pilihan reaksi
    var lpTimer = null;
    document.addEventListener('touchstart', function (e) {
        var b = e.target.closest && e.target.closest('.mp-rbtn'); if (!b) return;
        var card = b.closest('.mp-card');
        lpTimer = setTimeout(function () { card._longPressed = true; card.querySelector('.mp-picker').classList.add('visible'); }, 450);
    }, { passive: true });
    ['touchend', 'touchmove', 'touchcancel'].forEach(function (ev) { document.addEventListener(ev, function () { clearTimeout(lpTimer); }, { passive: true }); });
    document.addEventListener('touchstart', function (e) {
        if (!(e.target.closest && e.target.closest('.mp-react'))) document.querySelectorAll('.mp-picker.visible').forEach(function (p) { p.classList.remove('visible'); });
    }, { passive: true });

    // ---------- modal kartu (dipakai tampilan grid) ----------
    function openModal(post, onClose) {
        var ov = el('div', 'mp-ov mp-cardov'); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
        var wrap = el('div', 'mp-cardwrap');
        var x = el('button', 'mp-mx big', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Tutup');
        wrap.innerHTML = html(post); wrap.insertBefore(x, wrap.firstChild);
        var close = function () { if (!ov.parentNode) return; ov.remove(); document.removeEventListener('keydown', onKey); if (onClose) onClose(); };
        function onKey(e) { if (e.key === 'Escape' && !document.querySelector('.mp-ov:not(.mp-cardov)')) close(); }
        x.onclick = close; ov.addEventListener('mousedown', function (e) { if (e.target === ov) close(); });
        document.addEventListener('keydown', onKey);
        ov.appendChild(wrap); document.body.appendChild(ov);
        return { close: close };
    }

    // ---------- CSS ----------
    function injectCss() {
        if (document.getElementById('mp-css')) return;
        var st = el('style'); st.id = 'mp-css';
        st.textContent = [
            '.mp-card{background:var(--ms-gbg-f4f4f4,#f4f4f4);border:2px solid var(--ms-line,#111111);padding:16px;margin-bottom:16px;position:relative;box-shadow:5px 5px 0 var(--ms-shadow,#111111);color:var(--ms-ink,#111111);font-family:var(--ms-font-mono,"VT323",monospace);box-sizing:border-box;background-image:linear-gradient(180deg,var(--ms-surface,#ffffff) 0,var(--ms-gbg-f4f4f4,#f4f4f4) 120px)}',
            '.mp-card *{box-sizing:border-box}',
            '.mp-card [hidden]{display:none !important}',
            '.mp-head{display:flex;justify-content:space-between;align-items:center;gap:10px;border-bottom:1px dashed var(--ms-gb-999999,#999999);padding-bottom:10px;margin-bottom:12px}',
            '.mp-who{display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit;min-width:0}',
            '.mp-av{width:44px;height:44px;flex:0 0 auto;border:2px solid var(--ms-line,#111111);background:var(--ms-gbg-bbbbbb,#bbbbbb) center/cover no-repeat;display:block}',
            '.mp-name{display:block;font:700 .85rem var(--ms-font-display,"Orbitron",sans-serif);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.mp-time{display:block;font:.65rem var(--ms-font-display,"Orbitron",sans-serif);color:var(--ms-gt-666666,#666666);margin-top:2px}',
            '.mp-pin{color:var(--ms-ink,#111111);font-weight:700}',
            '.mp-content{font-size:1.3rem;line-height:1.15;margin:4px 0;white-space:pre-wrap;word-break:break-word}',
            '.mp-mention{cursor:pointer}',
            '.mp-hash{cursor:pointer;text-decoration:none}',
            '.mp-btn{cursor:pointer;background:var(--ms-dark,#111111);color:var(--ms-gt-efefef,#efefef);border:0;font:.55rem var(--ms-font-display,"Orbitron",sans-serif);letter-spacing:1px;padding:10px 14px;min-height:36px;transition:.15s;clip-path:polygon(8px 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%,0 8px)}',
            '.mp-btn:hover{background:var(--ms-gbg-333333,#333333)}.mp-btn:disabled{opacity:.5;cursor:default}.mp-btn.acc{background:var(--ms-dark,#111111)}',
            '.mp-btn:focus-visible,.mp-mbtn:focus-visible,.mp-popt:focus-visible{outline:3px solid var(--ms-c-00b8d4,#111111);outline-offset:2px}',
            '.mp-dots{padding:4px 12px;font-size:1rem;letter-spacing:2px}',
            '.mp-menuwrap{position:relative;flex:0 0 auto}',
            '.mp-actions{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:10px;border-top:1px dashed var(--ms-gb-999999,#999999);padding-top:12px;margin-top:8px}',
            '.mp-actions>.mp-react{justify-self:start}.mp-actions>.rp-wrap{justify-self:end}.mp-actions .mp-share{display:inline-flex;align-items:center;gap:6px}',
            '.mp-react{position:relative;display:inline-block}',
            '.mp-rbtn{display:inline-flex;align-items:center;gap:8px;padding:6px 12px;min-height:40px}',
            '.mp-rbtn.mine{background:var(--ms-gbg-333333,#333333);box-shadow:inset 0 0 0 2px var(--ms-c-00e5ff,#ffffff)}',
            '.mp-ricons{display:inline-flex;align-items:center}.mp-ric{position:relative;display:inline-flex}.mp-ric img{image-rendering:pixelated;display:block}.mp-heart{font-size:1rem;line-height:1}',
            '.mp-rcount{font-size:.6rem;cursor:pointer;padding:2px 2px}',
            '.mp-picker{display:none;position:absolute;bottom:calc(100% + 6px);left:0;background:var(--ms-surface,#ffffff);border:2px solid var(--ms-line,#111111);box-shadow:4px 4px 0 var(--ms-shadow,#111111);padding:6px 8px;gap:4px;z-index:40;white-space:nowrap;flex-direction:row;align-items:center;clip-path:polygon(0 0,calc(100% - 10px) 0,100% 10px,100% 100%,10px 100%,0 calc(100% - 10px))}',
            '.mp-react:hover .mp-picker,.mp-picker.visible{display:flex}',
            '.mp-popt{background:none;border:0;cursor:pointer;padding:2px;transition:transform .15s}.mp-popt:hover{transform:scale(1.35) translateY(-4px)}.mp-popt.on{outline:2px solid var(--ms-line,#111111);outline-offset:1px}',
            '.mp-popt img{image-rendering:pixelated;display:block;width:26px;height:26px;object-fit:contain}',
            '.mp-csec{margin-top:14px}',
            '.mp-comment{background:rgba(0,0,0,.03);border:1px solid var(--ms-gb-aaaaaa,#aaaaaa);padding:12px;margin-bottom:12px;clip-path:polygon(10px 0,100% 0,100% calc(100% - 10px),calc(100% - 10px) 100%,0 100%,0 10px)}',
            '.mp-reply{background:rgba(0,0,0,.05);border-left:3px solid var(--ms-line,#111111);padding:8px 12px;margin-top:8px}',
            '.mp-row{display:flex;gap:10px}.mp-grow{flex:1;min-width:0}',
            '.mp-mini{width:32px;height:32px;min-width:32px;border:1px solid var(--ms-line,#111111);background:linear-gradient(135deg,var(--ms-surface,#ffffff),var(--ms-gbg-777777,#777777),var(--ms-dark,#111111)) center/cover no-repeat;display:block}',
            '.mp-chead{display:flex;justify-content:space-between;align-items:center;gap:8px}',
            '.mp-cname{font:700 .6rem var(--ms-font-display,"Orbitron",sans-serif);color:var(--ms-ink,#111111);text-decoration:none}.mp-cname:hover{text-decoration:underline}.mp-ctime{font-size:.9rem;color:var(--ms-gt-888888,#888888)}',
            '.mp-ctext{font-size:1.2rem;line-height:1.1;margin:4px 0 6px;word-break:break-word;white-space:pre-wrap}',
            '.mp-cact{display:flex;gap:6px}',
            '.mp-mbtn{background:var(--ms-dark,#111111);color:var(--ms-on-dark,#ffffff);border:0;font:.48rem var(--ms-font-display,"Orbitron",sans-serif);padding:5px 8px;cursor:pointer;letter-spacing:1px}.mp-mbtn.bad{background:var(--ms-surface,#ffffff);color:var(--ms-c-d62828,#d62828);border:1px solid var(--ms-c-d62828,#d62828)}',
            '.mp-replybox,.mp-newc{display:flex;gap:8px;margin-top:10px}',
            '.mp-input{flex:1;min-width:0;margin:0;width:auto;background:var(--ms-surface,#ffffff);border:2px solid var(--ms-line,#111111);color:var(--ms-ink,#111111);font:1.2rem var(--ms-font-mono,"VT323",monospace);padding:7px 10px;outline:none}.mp-input:focus{box-shadow:3px 3px 0 var(--ms-shadow,#111111)}',
            '.mp-toast{position:fixed;left:50%;bottom:28px;transform:translate(-50%,10px);background:var(--ms-dark,#111111);color:var(--ms-on-dark,#ffffff);border:2px solid var(--ms-white,#ffffff);padding:10px 16px;font:1.2rem var(--ms-font-mono,"VT323",monospace);opacity:0;pointer-events:none;transition:.2s;z-index:100200;max-width:90vw;text-align:center}',
            '.mp-toast.show{opacity:1;transform:translate(-50%,0)}.mp-toast.bad{border-color:var(--ms-c-ff3b5c,#ff3b5c)}',
            '.mp-ov{position:fixed;inset:0;z-index:100100;background:rgba(0,0,0,.78);display:flex;align-items:center;justify-content:center;padding:14px;backdrop-filter:blur(3px)}',
            '.mp-mbox{width:min(440px,100%);max-height:88dvh;display:flex;flex-direction:column;background:linear-gradient(170deg,var(--ms-gbg-fafafa,#fafafa),var(--ms-gbg-d9d9d9,#d9d9d9) 60%,var(--ms-gbg-f2f2f2,#f2f2f2));border:2px solid var(--ms-line,#111111);box-shadow:8px 8px 0 var(--ms-shadow,#111111);font-family:var(--ms-font-mono,"VT323",monospace);color:var(--ms-ink,#111111);clip-path:polygon(14px 0,100% 0,100% calc(100% - 14px),calc(100% - 14px) 100%,0 100%,0 14px)}',
            '.mp-mhead{display:flex;justify-content:space-between;align-items:center;background:var(--ms-dark,#111111);color:var(--ms-on-dark,#ffffff);padding:11px 14px}.mp-mhead b{font:700 .62rem var(--ms-font-display,"Orbitron",sans-serif);letter-spacing:2px}',
            '.mp-mx{background:none;border:0;color:var(--ms-on-dark,#ffffff);font-size:1.2rem;cursor:pointer;min-width:32px;min-height:32px}',
            '.mp-mbody{padding:14px;overflow-y:auto;font-size:1.2rem}.mp-mfoot{display:flex;justify-content:flex-end;gap:8px;padding:10px 14px;border-top:2px solid var(--ms-line,#111111)}',
            '.mp-ta{width:100%;min-height:130px;background:var(--ms-surface,#ffffff);border:2px solid var(--ms-line,#111111);padding:10px;font:1.3rem/1.1 var(--ms-font-mono,"VT323",monospace);resize:vertical;outline:none;color:var(--ms-ink,#111111)}',
            '.mp-ropt{display:block;width:100%;text-align:left;background:var(--ms-surface,#ffffff);border:2px solid var(--ms-line,#111111);padding:10px 12px;margin-bottom:8px;font:1.25rem var(--ms-font-mono,"VT323",monospace);cursor:pointer;color:var(--ms-ink,#111111)}.mp-ropt.on{background:var(--ms-dark,#111111);color:var(--ms-on-dark,#ffffff)}',
            '.mp-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:10px}.mp-stat{background:var(--ms-surface,#ffffff);border:2px solid var(--ms-line,#111111);padding:8px 4px;text-align:center}.mp-stat b{display:block;font:700 1.1rem var(--ms-font-display,"Orbitron",sans-serif)}.mp-stat span{font:.4rem var(--ms-font-display,"Orbitron",sans-serif);letter-spacing:1px;color:var(--ms-gt-666666,#666666)}',
            '.mp-sub{font:.5rem var(--ms-font-display,"Orbitron",sans-serif);letter-spacing:2px;color:var(--ms-gt-555555,#555555);margin:12px 0 6px}.mp-chips{display:flex;flex-wrap:wrap;gap:6px}.mp-chip{background:var(--ms-dark,#111111);color:var(--ms-on-dark,#ffffff);font:.5rem var(--ms-font-display,"Orbitron",sans-serif);padding:5px 8px;text-decoration:none}.mp-empty{color:var(--ms-gt-888888,#888888);font-size:1.1rem}',
            '.mp-whorow{display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px dashed var(--ms-gb-bbbbbb,#bbbbbb);color:var(--ms-ink,#111111);text-decoration:none;font:700 .6rem var(--ms-font-display,"Orbitron",sans-serif)}',
            '.mp-cardov{align-items:flex-start;overflow-y:auto;padding:24px 14px}.mp-cardwrap{position:relative;width:min(640px,100%);margin:auto}.mp-cardwrap .mp-card{margin-bottom:0}',
            '.mp-mx.big{position:absolute;right:6px;top:-32px;color:var(--ms-on-dark,#ffffff);font-size:1.5rem}',
            '@media (max-width:520px){.mp-card{padding:12px}.mp-actions .mp-share span{display:none}}',
            '@media (prefers-reduced-motion:reduce){.mp-popt,.mp-btn{transition:none}}'
        ].join('\n');
        document.head.appendChild(st);
    }
    injectCss();

    // ---------- data awal: simpanan & mute (supaya label menu benar sejak render pertama) ----------
    var ready = Promise.all([
        me ? api('GET', '/api/saved/ids').then(function (r) { if (r.ok && Array.isArray(r.data)) r.data.forEach(function (i) { saved.add(String(i)); }); }) : null,
        me ? api('GET', '/api/users/' + encodeURIComponent(me) + '/muted').then(function (r) { if (r.ok && Array.isArray(r.data)) r.data.forEach(function (u) { muted.add(String(u && u.username || u)); }); }) : null
    ]);

    window.MediPost = {
        ready: ready,
        html: html,
        refresh: refresh,
        openModal: openModal,
        configure: function (h) { Object.keys(h || {}).forEach(function (k) { hooks[k] = h[k]; }); },
        isSaved: function (id) { return saved.has(String(id)); },
        toast: toast,
        parseContent: parseContent,
        _cache: cache
    };
})();
