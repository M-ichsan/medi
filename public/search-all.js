/* =================================================
   MEDI SEARCH GABUNGAN — overlay search di home: ORANG + HASHTAG + POST, riwayat pencarian, trending.
   Bergantung pada elemen #search-overlay, #system-search-input, #system-search-results di home.html
   dan fungsi toggleSearchOverlay() bawaan home.html (dibungkus di sini supaya tampilan awal ikut berubah).
   Semua teks hasil dimasukkan lewat textContent (aman dari XSS).
   ================================================= */
(function () {
    'use strict';
    var KEY = 'medi_recent_search', MAX_RECENT = 6;
    var timer = null, seq = 0, trendCache = null;

    function $(id) { return document.getElementById(id); }
    function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
    function isHttp(u) { return typeof u === 'string' && /^(https?:\/\/|\/assets\/avatars\/)/i.test(u); }
    function getJson(url) {
        return fetch(url).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    }

    // ---------- riwayat (hanya di browser ini) ----------
    function recents() { try { var a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string'; }).slice(0, MAX_RECENT) : []; } catch (_) { return []; } }
    function saveRecent(q) {
        q = String(q || '').trim(); if (q.length < 2) return;
        var list = recents().filter(function (x) { return x.toLowerCase() !== q.toLowerCase(); });
        list.unshift(q);
        try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_RECENT))); } catch (_) {}
    }
    function clearRecents() { try { localStorage.removeItem(KEY); } catch (_) {} }

    // ---------- bangun tampilan ----------
    function section(title, extra) {
        var s = el('div', 'sr-sec'); var h = el('div', 'sr-label'); h.appendChild(el('span', '', title));
        if (extra) h.appendChild(extra);
        s.appendChild(h); return s;
    }
    function row(cls, onclick) { var r = el('div', 'search-item ' + cls); r.tabIndex = 0; r.setAttribute('role', 'link'); r.onclick = onclick; r.onkeydown = function (e) { if (e.key === 'Enter') onclick(); }; return r; }
    function goto(url, q) { saveRecent(q); location.href = url; }
    function avatar(pic) {
        var a = el('span', 'sr-av'); if (isHttp(pic)) a.style.backgroundImage = "url('" + encodeURI(pic).replace(/'/g, '%27') + "')"; return a;
    }
    function tagRow(tag, note, q) {
        var r = row('sr-tag', function () { goto('/explore.html?tag=' + encodeURIComponent(tag), q); });
        r.appendChild(el('b', '', '#' + tag));
        if (note) r.appendChild(el('span', 'sr-note', note));
        return r;
    }
    function snippet(text, q) {
        var t = String(text || '').replace(/\s+/g, ' ').trim();
        if (t.length <= 110) return t;
        var i = q ? t.toLowerCase().indexOf(q.toLowerCase().replace(/^#/, '')) : -1;
        var start = i > 40 ? i - 30 : 0;
        return (start ? '…' : '') + t.slice(start, start + 110) + (start + 110 < t.length ? '…' : '');
    }
    function ago(d) {
        var s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
        if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' mnt'; if (s < 86400) return Math.round(s / 3600) + ' jam'; return Math.round(s / 86400) + ' hari';
    }

    function renderIdle() {
        var box = $('system-search-results'); if (!box) return; box.textContent = '';
        var rec = recents();
        if (rec.length) {
            var clear = el('button', 'sr-clear', 'HAPUS'); clear.type = 'button';
            clear.onclick = function () { clearRecents(); renderIdle(); };
            var s = section('TERAKHIR DICARI', clear);
            rec.forEach(function (q) { var r = row('sr-recent', function () { var i = $('system-search-input'); i.value = q; handleSystemSearch(true); }); r.appendChild(el('span', 'sr-ic', '↺')); r.appendChild(el('span', '', q)); s.appendChild(r); });
            box.appendChild(s);
        }
        var tr = section('TRENDING'); var holder = el('div', 'sr-chips'); tr.appendChild(holder); box.appendChild(tr);
        function paint(d) {
            holder.textContent = '';
            var tags = d && d.tags ? d.tags.slice(0, 6) : [];
            if (!tags.length) { tr.remove(); if (!box.children.length) box.appendChild(el('div', 'search-waiting', 'KETIK UNTUK MENCARI ORANG, POST, ATAU #HASHTAG')); return; }
            tags.forEach(function (t) { var c = el('button', 'sr-chip', '#' + t.tag); c.type = 'button'; c.onclick = function () { goto('/explore.html?tag=' + encodeURIComponent(t.tag), ''); }; holder.appendChild(c); });
        }
        if (trendCache) paint(trendCache);
        else getJson('/api/explore/trending').then(function (d) { trendCache = d || { tags: [] }; if (!$('system-search-input').value.trim()) paint(trendCache); });
    }

    function render(q, users, found) {
        var box = $('system-search-results'); box.textContent = '';
        var isTag = q.charAt(0) === '#';
        var tags = (found && found.tags) || [], posts = (found && found.posts) || [];
        var any = false;

        if (isTag && /^#[a-zA-Z0-9_]{1,30}$/.test(q)) {
            var s0 = section('HASHTAG'); s0.appendChild(tagRow(q.slice(1).toLowerCase(), 'BUKA HALAMAN', q)); box.appendChild(s0); any = true;
        } else if (tags.length) {
            var s1 = section('HASHTAG'); tags.slice(0, 4).forEach(function (t) { s1.appendChild(tagRow(t.tag, t.posts + ' post', q)); }); box.appendChild(s1); any = true;
        }
        if (users && users.length) {
            var s2 = section('ORANG');
            users.forEach(function (u) {
                var r = row('sr-user', function () { goto('/profile.html?user=' + encodeURIComponent(u.username), q); });
                r.appendChild(avatar(u.profilePic)); r.appendChild(el('span', 'sr-name', '@' + u.username)); s2.appendChild(r);
            });
            if (users.length >= 8) {
                var moreU = el('button', 'sr-all', 'LIHAT SEMUA AKUN ▸'); moreU.type = 'button';
                moreU.onclick = function () { goto('/explore.html?q=' + encodeURIComponent(q) + '&in=akun', q); };
                s2.appendChild(moreU);
            }
            box.appendChild(s2); any = true;
        }
        if (posts.length) {
            var s3 = section('POST');
            posts.slice(0, 4).forEach(function (p) {
                var r = row('sr-post', function () { goto('/profile.html?user=' + encodeURIComponent(p.username) + '&post=' + encodeURIComponent(p._id), q); });
                r.appendChild(avatar(p.profilePic));
                var t = el('span', 'sr-ptxt');
                t.appendChild(el('span', 'sr-pmeta', '@' + p.username + ' · ' + ago(p.timestamp)));
                t.appendChild(el('span', 'sr-pbody', snippet(p.content, q) || '[foto]'));
                r.appendChild(t); s3.appendChild(r);
            });
            var all = el('button', 'sr-all', 'LIHAT SEMUA POST ▸'); all.type = 'button';
            all.onclick = function () { goto(isTag && /^#[a-zA-Z0-9_]{1,30}$/.test(q) ? '/explore.html?tag=' + encodeURIComponent(q.slice(1)) : '/explore.html?q=' + encodeURIComponent(q), q); };
            s3.appendChild(all); box.appendChild(s3); any = true;
        }
        if (!any) box.appendChild(el('div', 'sr-none', 'Tidak ada hasil untuk "' + q + '".'));
    }

    // ---------- pencarian ----------
    function run(q) {
        var my = ++seq;
        var isTag = q.charAt(0) === '#';
        var wantUsers = !isTag && q.length <= 30;
        var wantPosts = q.length >= 2;
        Promise.all([
            wantUsers ? getJson('/api/search?q=' + encodeURIComponent(q)) : null,
            wantPosts ? getJson('/api/explore/search?q=' + encodeURIComponent(q)) : null
        ]).then(function (r) { if (my === seq) render(q, r[0] || [], r[1]); });
    }

    // dipanggil oninput (debounce) dan dengan immediate=true saat Enter / klik riwayat
    window.handleSystemSearch = function (immediate) {
        var q = $('system-search-input').value.trim();
        clearTimeout(timer);
        if (!q) { seq++; renderIdle(); return; }
        if (immediate === true) return run(q);
        timer = setTimeout(function () { run(q); }, 250);
    };

    var baseToggle = window.toggleSearchOverlay;
    window.toggleSearchOverlay = function () {
        baseToggle.apply(this, arguments);
        var ov = $('search-overlay');
        if (ov && ov.style.display !== 'none') renderIdle();
    };

    document.addEventListener('keydown', function (e) {
        var inp = $('system-search-input');
        if (!inp || e.target !== inp) return;
        if (e.key === 'Enter') {
            var q = inp.value.trim(); if (q.length < 2) return;
            e.preventDefault();
            goto(/^#[a-zA-Z0-9_]{1,30}$/.test(q) ? '/explore.html?tag=' + encodeURIComponent(q.slice(1)) : '/explore.html?q=' + encodeURIComponent(q), q);
        } else if (e.key === 'Escape') { window.toggleSearchOverlay(); }
    });
})();
