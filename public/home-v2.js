/* =================================================
   MEDI HOME V2 — toolbar feed (+ / SEMUA / TEMAN), panel teman (online di atas, DM & profil),
   dan carousel foto di post. Dimuat setelah script utama home.html.
   ================================================= */
(function () {
    'use strict';
    var me = null;
    try { me = localStorage.getItem('loggedInUser'); } catch (_) {}
    if (!me || me === 'null') return;

    var esc = window.mediEscape || function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
    function isHttp(u) { return typeof u === 'string' && /^(https?:\/\/|\/assets\/avatars\/)/i.test(u); }
    function setBg(node, u) { if (isHttp(u)) node.style.backgroundImage = 'url("' + encodeURI(u).replace(/"/g, '%22') + '")'; }
    function lsGet(k, d) { try { return localStorage.getItem(k) || d; } catch (_) { return d; } }
    function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }

    /* ---------- toolbar: composer + filter ---------- */
    var filter = lsGet('medi_feed_filter', 'all') === 'friends' ? 'friends' : 'all';
    var friendSet = new Set();
    var resolveFriends; window.mediFriendsReady = new Promise(function (r) { resolveFriends = r; });

    window.mediFilterPosts = function (posts) {
        if (filter !== 'friends') return posts;
        return posts.filter(function (p) {
            if (p.username === me || friendSet.has(p.username)) return true;
            // post orang lain tetap tampil kalau temanku / aku yang me-repost
            return !!(p.repost && p.repost.by.some(function (b) { return b.username === me || friendSet.has(b.username); }));
        });
    };
    // Feed kosong: akun baru (belum ada teman / post) mendapat petunjuk langkah pertama, bukan layar kosong.
    window.mediFeedEmpty = function () {
        if (filter === 'friends') {
            return '<div class="ft-empty">[ BELUM ADA POST DARI TEMAN ]<br><small>Tambah teman dulu, atau pindah ke SEMUA.</small>'
                + '<div class="ob-actions"><button type="button" class="ob-btn" onclick="mediObSearch()">CARI TEMAN</button></div></div>';
        }
        return '<div class="ob-panel" role="region" aria-label="Mulai di Medi">'
            + '<div class="ob-tag">[ SELAMAT DATANG DI MEDI ]</div>'
            + '<div class="ob-title">Feed-mu masih kosong. Mulai dari sini:</div>'
            + '<ol class="ob-steps">'
            + '<li><b>1</b><span><em>CARI TEMAN</em> Cari username orang yang kamu kenal. Kalau mereka mengikuti balik, kalian jadi teman.</span><button type="button" class="ob-btn" onclick="mediObSearch()">CARI AKUN</button></li>'
            + '<li><b>2</b><span><em>IKUTI HASHTAG</em> Pilih topik yang kamu suka di Explore, postingnya muncul di tab DIIKUTI.</span><button type="button" class="ob-btn" onclick="location.href=\'/explore.html\'">BUKA EXPLORE</button></li>'
            + '<li><b>3</b><span><em>POST PERTAMA</em> Sapa semua orang, atau bagikan foto.</span><button type="button" class="ob-btn" onclick="mediObPost()">BUAT POST</button></li>'
            + '<li><b>4</b><span><em>LENGKAPI PROFIL</em> Pilih foto profil, tulis bio.</span><button type="button" class="ob-btn" onclick="mediObProfile()">PROFILKU</button></li>'
            + '</ol>'
            + '<div class="ob-foot">Ada saran atau menemukan bug? <button type="button" class="ob-link" onclick="mediFeedback()">Kirim masukan</button></div>'
            + '</div>';
    };
    window.mediObSearch = function () { if (typeof window.toggleSearchOverlay === 'function') window.toggleSearchOverlay(); };
    window.mediObPost = function () { if (window.MediComposer) window.MediComposer.open(); };
    window.mediObProfile = function () { location.href = '/profile.html?user=' + encodeURIComponent(me); };

    function openComposer() { if (window.MediComposer) window.MediComposer.open(); }

    function initToolbar() {
        var nm = document.getElementById('ft-name'); if (nm) nm.textContent = '@' + me;
        var plus = document.getElementById('ft-plus'), prompt = document.getElementById('ft-prompt');
        if (prompt) prompt.onclick = openComposer;
        var tabs = Array.prototype.slice.call(document.querySelectorAll('#feed-toolbar .ft-tab'));
        function paint() {
            tabs.forEach(function (t) { var on = t.getAttribute('data-f') === filter; t.classList.toggle('on', on); t.setAttribute('aria-selected', on ? 'true' : 'false'); });
        }
        tabs.forEach(function (t) {
            t.onclick = function () {
                var f = t.getAttribute('data-f'); if (f === filter) return;
                filter = f; lsSet('medi_feed_filter', f); paint();
                if (typeof window.loadFeed === 'function') window.loadFeed();
            };
        });
        paint();
        fetch('/api/profile/' + encodeURIComponent(me)).then(function (r) { return r.json(); }).then(function (u) {
            var av = document.getElementById('ft-av'); if (av && u && u.profilePic) setBg(av, u.profilePic);
        }).catch(function () {});
    }

    /* ---------- panel teman ---------- */
    var friends = [];
    function renderFriends() {
        var box = document.getElementById('friend-list'), cnt = document.getElementById('fl-count'), qEl = document.getElementById('fl-q');
        if (!box) return;
        var q = (qEl && qEl.value || '').trim().toLowerCase().replace(/^@/, '');
        friends.sort(function (x, y) { return (Number(y.online) - Number(x.online)) || x.username.localeCompare(y.username, 'id', { sensitivity: 'base' }); });
        var list = friends.filter(function (f) { return !q || f.username.toLowerCase().indexOf(q) >= 0; });
        var online = friends.filter(function (f) { return f.online; }).length;
        if (cnt) cnt.textContent = friends.length ? online + ' ONLINE / ' + friends.length : '';
        box.textContent = '';
        if (!friends.length) { box.appendChild(el('div', 'fl-empty', 'Belum ada teman. Cari & ikuti orang, kalau diikuti balik jadi teman.')); return; }
        if (!list.length) { box.appendChild(el('div', 'fl-empty', 'Tidak ada yang cocok.')); return; }
        var lastGroup = null;
        list.forEach(function (f) {
            var g = f.online ? 'on' : 'off';
            if (g !== lastGroup) { box.appendChild(el('div', 'fl-sep', f.online ? '// ONLINE' : '// OFFLINE')); lastGroup = g; }
            var row = el('div', 'fl-row' + (f.online ? ' is-on' : ''));
            var avw = el('a', 'fl-avw'); avw.href = '/profile.html?user=' + encodeURIComponent(f.username); avw.title = 'Lihat profil @' + f.username;
            var av = el('span', 'fl-av'); setBg(av, f.profilePic); avw.appendChild(av);
            if (f.online) avw.appendChild(el('i', 'fl-dot'));
            var name = el('a', 'fl-name', '@' + f.username); name.href = avw.href; name.title = 'Lihat profil @' + f.username;
            var dm = el('a', 'fl-btn', 'DM'); dm.href = '/chat.html?to=' + encodeURIComponent(f.username); dm.title = 'Kirim pesan ke @' + f.username;
            var pf = el('a', 'fl-btn ghost', 'PROFIL'); pf.href = avw.href;
            var acts = el('div', 'fl-acts'); acts.append(dm, pf);
            row.append(avw, name, acts);
            box.appendChild(row);
        });
    }
    function loadFriends() {
        return fetch('/api/friends/overview').then(function (r) { return r.ok ? r.json() : []; }).then(function (rows) {
            friends = Array.isArray(rows) ? rows : [];
            friendSet = new Set(friends.map(function (f) { return f.username; }));
            renderFriends();
        }).catch(function () { var b = document.getElementById('friend-list'); if (b && !friends.length) b.textContent = ''; });
    }

    /* ---------- start ---------- */
    function start() {
        initToolbar();
        var q = document.getElementById('fl-q'); if (q) q.addEventListener('input', renderFriends);
        loadFriends().then(function () { resolveFriends(); if (filter === 'friends' && typeof window.loadFeed === 'function') window.loadFeed(); });
        setInterval(function () { if (!document.hidden) loadFriends(); }, 60000);
        document.addEventListener('visibilitychange', function () { if (!document.hidden) loadFriends(); });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
