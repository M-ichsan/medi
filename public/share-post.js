/* Modal bagikan post ke chat (DM / grup). Membuka lewat window.openSharePost(postId). Dipakai home & profil. */
(function () {
    'use strict';
    var me = '';
    try { me = localStorage.getItem('loggedInUser') || ''; } catch (_) {}
    var wrap = null, state = { postId: null, targets: [], sent: {}, reposted: false };

    function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
    function api(method, url, body) {
        var init = { method: method, headers: {} };
        if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
        return fetch(url, init).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, data: d }; }); });
    }
    function safeUrl(u) { return (typeof u === 'string' && /^(https?:\/\/|\/assets\/avatars\/)/i.test(u)) ? u : ''; }
    function setBg(node, u) { u = safeUrl(u); if (u) node.style.backgroundImage = 'url("' + encodeURI(u).replace(/"/g, '%22') + '")'; return !!u; }
    function close() { if (wrap) { wrap.remove(); wrap = null; } }

    function build() {
        wrap = el('div', 'shr-overlay');
        wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
        var box = el('div', 'shr-box');
        var head = el('div', 'shr-head'); head.appendChild(el('span', '', '[ BAGIKAN_POST ]'));
        var x = el('button', 'shr-x', '✕'); x.onclick = close; head.appendChild(x);
        var body = el('div', 'shr-body');
        var prev = el('div', 'shr-preview'); prev.id = 'shr-preview';
        var rp = el('button', 'shr-repost', '\u27F3 REPOST'); rp.type = 'button'; rp.id = 'shr-repost'; rp.hidden = true;
        rp.onclick = toggleRepost;
        var rpNote = el('div', 'shr-rpnote', 'Muncul di feed temanmu dan di tab REPOSTS profilmu.'); rpNote.id = 'shr-rpnote'; rpNote.hidden = true;
        var l1 = el('div', 'shr-label', 'PESAN (OPSIONAL)');
        var note = el('input', 'shr-input'); note.type = 'text'; note.maxLength = 300; note.placeholder = 'Tulis sesuatu...'; note.id = 'shr-note';
        var l2 = el('div', 'shr-label', 'KIRIM KE');
        var search = el('input', 'shr-input'); search.type = 'text'; search.placeholder = 'Cari teman / grup...'; search.id = 'shr-search';
        search.style.marginBottom = '8px'; search.style.padding = '6px 10px'; search.style.fontSize = '1.1rem';
        var list = el('div', 'shr-list'); list.id = 'shr-list';
        var status = el('div', 'shr-status'); status.id = 'shr-status';
        search.addEventListener('input', function () { render(); });
        [prev, rp, rpNote, l1, note, l2, search, list, status].forEach(function (n) { body.appendChild(n); });
        box.appendChild(head); box.appendChild(body); wrap.appendChild(box); document.body.appendChild(wrap);
    }

    function renderPreview(p) {
        var prev = document.getElementById('shr-preview'); if (!prev) return;
        prev.textContent = '';
        var th = el('div', 'th'); if (!setBg(th, p.imageUrl)) th.innerHTML = window.MediIcon ? MediIcon.svg('note', 22) : '';
        var tx = el('div', 'tx'); tx.appendChild(el('div', 'k', 'POST DARI @' + p.username)); tx.appendChild(el('div', 'c', (p.content || '').slice(0, 160) || '(tanpa teks)'));
        prev.appendChild(th); prev.appendChild(tx);
    }

    function paintRepost() {
        var b = document.getElementById('shr-repost'); if (!b) return;
        b.textContent = state.reposted ? '\u27F3 UNDO REPOST' : '\u27F3 REPOST';
        b.classList.toggle('on', state.reposted); b.disabled = false;
    }
    function toggleRepost() {
        var b = document.getElementById('shr-repost'), status = document.getElementById('shr-status');
        status.textContent = ''; b.disabled = true; b.textContent = '...';
        var was = state.reposted;
        api(was ? 'DELETE' : 'POST', '/api/posts/' + encodeURIComponent(state.postId) + '/repost').then(function (r) {
            if (!r.ok) { paintRepost(); status.textContent = r.data.error || 'Gagal.'; return; }
            state.reposted = !!r.data.reposted; paintRepost();
            window.dispatchEvent(new CustomEvent('medi:repost', { detail: { postId: state.postId, reposted: state.reposted, count: r.data.repostCount } }));
            if (state.reposted) setTimeout(close, 650);
        }).catch(function () { paintRepost(); status.textContent = 'Koneksi bermasalah.'; });
    }
    function showRepost(p) {
        // tidak untuk post sendiri, dan tidak untuk akun private
        var b = document.getElementById('shr-repost'), n = document.getElementById('shr-rpnote'); if (!b) return;
        var ok = p.username !== me && !p.ownerPrivate;
        b.hidden = !ok; n.hidden = !ok || state.reposted; state.reposted = !!p.repostedByMe; paintRepost(); n.hidden = !ok || state.reposted;
    }

    function render() {
        var list = document.getElementById('shr-list'); if (!list) return;
        var q = (document.getElementById('shr-search').value || '').trim().toLowerCase();
        list.textContent = '';
        var shown = state.targets.filter(function (t) { return !q || t.label.toLowerCase().indexOf(q) !== -1; });
        if (!shown.length) list.appendChild(el('div', 'shr-empty', 'Tidak ada tujuan.'));
        shown.forEach(function (t) {
            var row = el('div', 'shr-row');
            var av = el('div', 'shr-av');
            if (!setBg(av, t.pic)) { if (t.group && window.MediIcon) av.innerHTML = MediIcon.svg('users', 20); else av.textContent = t.group ? '#' : (t.label.replace('@', '').charAt(0) || '?').toUpperCase(); }
            var nm = el('div', 'shr-name'); nm.appendChild(el('b', '', t.label)); nm.appendChild(el('small', '', t.group ? 'GRUP' : 'TEMAN'));
            var done = !!state.sent[t.to];
            var b = el('button', 'shr-send' + (done ? ' done' : ''), done ? 'TERKIRIM ✓' : 'KIRIM'); b.disabled = done;
            b.onclick = function () { send(t, b); };
            row.appendChild(av); row.appendChild(nm); row.appendChild(b); list.appendChild(row);
        });
    }

    function send(t, btn) {
        var status = document.getElementById('shr-status'); status.textContent = '';
        var note = document.getElementById('shr-note').value.trim();
        btn.disabled = true; btn.textContent = '...';
        api('POST', '/api/posts/' + encodeURIComponent(state.postId) + '/share', { to: t.to, text: note }).then(function (r) {
            if (!r.ok) { btn.disabled = false; btn.textContent = 'KIRIM'; status.textContent = r.data.error || 'Gagal membagikan.'; return; }
            state.sent[t.to] = true; render();
        }).catch(function () { btn.disabled = false; btn.textContent = 'KIRIM'; status.textContent = 'Koneksi bermasalah.'; });
    }

    window.openSharePost = function (postId) {
        if (!me) return;
        close(); state = { postId: postId, targets: [], sent: {}, reposted: false };
        build();
        document.getElementById('shr-list').appendChild(el('div', 'shr-empty', 'Memuat...'));
        api('GET', '/api/posts/' + encodeURIComponent(postId)).then(function (r) { if (r.ok && r.data && r.data.username) { renderPreview(r.data); showRepost(r.data); } });
        Promise.all([api('GET', '/api/conversations/' + encodeURIComponent(me)), api('GET', '/api/users/' + encodeURIComponent(me) + '/friends')]).then(function (res) {
            var seen = {}, targets = [], convs = Array.isArray(res[0].data) ? res[0].data : [], friends = Array.isArray(res[1].data) ? res[1].data : [];
            convs.forEach(function (c) { if (c.isGroup && c.group) { targets.push({ to: c.with, label: c.group.name, group: true, pic: c.group.avatar || '' }); seen[c.with] = 1; } });
            friends.forEach(function (f) { var n = f.username || f; if (n && !seen[n]) { targets.push({ to: n, label: '@' + n, pic: f.profilePic || '' }); seen[n] = 1; } });
            var extra = [];
            convs.forEach(function (c) { if (!c.isGroup && !seen[c.with]) { var t = { to: c.with, label: '@' + c.with, pic: '' }; targets.push(t); extra.push(t); seen[c.with] = 1; } });
            state.targets = targets; render();
            // foto profil untuk kontak yang bukan teman (tidak ada di daftar teman)
            extra.slice(0, 20).forEach(function (t) {
                api('GET', '/api/profile/' + encodeURIComponent(t.to)).then(function (r) { if (r.ok && r.data && r.data.profilePic) { t.pic = r.data.profilePic; render(); } });
            });
        });
    };
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
})();
