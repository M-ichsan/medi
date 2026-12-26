/* =================================================
   MEDI PROFILE v2 — tab (POSTS / FRIENDS / STORIES / REPOSTS / SAVED), tampilan list & grid, urutan post,
   teman (mutual di atas), banner, dan modal edit profil (crop avatar 1:1, crop banner 3:1).
   Bergantung pada: medi-core.js, post-card.js (MediPost), story.js (MediStories), Cropper.js, post-composer.js (opsional).
   Dipanggil dari profile.html:  ProfileV2.start({user, me, isOwn});  ProfileV2.applyData(profile);  ProfileV2.afterProfile();
   ================================================= */
(function () {
    'use strict';

    var S = {
        user: '', me: '', isOwn: false, tab: 'posts', view: 'list', sort: 'latest', locked: false,
        data: null, posts: null, saved: null, reposts: null, friends: null, stories: null,
        shown: { posts: 10, saved: 10, reposts: 10 }, token: 0, started: false,
        pendAvatar: null, pendBanner: null, delBanner: false, cropMode: '', cropUrl: '', bannerNow: false
    };
    var PAGE = 10;
    var TABS = ['posts', 'friends', 'stories', 'reposts', 'saved'];
    function isPostTab(t) { return t === 'posts' || t === 'saved' || t === 'reposts'; }
    var LABELS = {
        posts: ['[005] USER_POSTS_', 'DATA_LOGS'], friends: ['[005] FRIEND_LIST_', 'NETWORK'],
        stories: ['[005] STORY_LOGS_', '24H_WINDOW'], reposts: ['[005] REPOST_LOGS_', 'SHARED'], saved: ['[005] SAVED_POSTS_', 'PRIVATE']
    };

    function $(id) { return document.getElementById(id); }
    function esc(v) { return typeof mediEscape === 'function' ? mediEscape(v) : String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function isHttp(u) { return typeof u === 'string' && /^(https?:\/\/|\/assets\/avatars\/)/i.test(u); }
    function cssUrl(u) { return 'url("' + encodeURI(u).replace(/"/g, '%22') + '")'; }
    function setBg(node, u) { if (!node) return; if (isHttp(u)) node.style.backgroundImage = cssUrl(u); else node.style.backgroundImage = ''; }
    function thumb(u) { return /^https:\/\/res\.cloudinary\.com\/.+\/(image|video)\/upload\//.test(u) ? u.replace('/upload/', '/upload/c_fill,w_420,h_420,q_auto,f_auto/') : u; }
    function profileHref(u) { return '/profile.html?user=' + encodeURIComponent(u); }
    function lsGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
    function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }
    function api(url) {
        return fetch(url).then(function (r) { return r.json().catch(function () { return null; }).then(function (d) { return { ok: r.ok, status: r.status, data: d }; }); })
            .catch(function () { return { ok: false, status: 0, data: null }; });
    }
    function commentTotal(p) { return (p.comments || []).reduce(function (t, c) { return t + 1 + (c.replies ? c.replies.length : 0); }, 0); }
    function reactCount(p) { return (p.reactions || []).length; }
    function score(p) { return reactCount(p) + commentTotal(p); }
    function images(p) { return Array.isArray(p.images) && p.images.length ? p.images : (p.imageUrl ? [p.imageUrl] : []); }
    function fmtAgo(t) {
        var m = Math.floor((Date.now() - new Date(t).getTime()) / 60000);
        if (m < 1) return 'BARU'; if (m < 60) return m + 'M'; if (m < 1440) return Math.floor(m / 60) + 'J'; return Math.floor(m / 1440) + 'H';
    }

    // ---------- HP: gabung jadi satu kartu ----------
    function initMobileCard() {
        var card = $('pv-idcard'), about = document.querySelector('.pv-about'), stats = $('pv-stats'), banner = $('pv-banner'), bio = document.querySelector('.pv-bio-row'), top = document.querySelector('.mobile-profile-top');
        if (!card || !about || !stats || !banner || !bio || !top || !window.matchMedia) return;
        function spot(el) { return { p: el.parentNode, n: el.nextSibling }; }
        var home = { about: spot(about), stats: spot(stats), banner: spot(banner), bio: spot(bio) };
        function back(el, h) { h.p.insertBefore(el, h.n); }
        var btn = document.createElement('button');
        btn.type = 'button'; btn.id = 'pv-details-btn'; btn.className = 'pv-details'; btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'pv-about-box');
        about.id = 'pv-about-box';
        function paint(open) { about.classList.toggle('open', open); btn.setAttribute('aria-expanded', open ? 'true' : 'false'); btn.innerHTML = (open ? 'HIDE DETAILS' : 'SHOW DETAILS') + ' <span class="ar">&#9662;</span>'; }
        btn.addEventListener('click', function () { paint(!about.classList.contains('open')); });
        var mq = window.matchMedia('(max-width:900px)'), on = false;
        function apply() {
            if (mq.matches === on) return; on = mq.matches;
            document.body.classList.toggle('pvm', on);
            if (on) {
                card.insertBefore(banner, card.firstChild);
                top.parentNode.insertBefore(stats, top.nextSibling);            // FRIENDS / POSTS: di dalam kartu, tepat di bawah nama (gaya profil sosial)
                top.parentNode.insertBefore(bio, stats.nextSibling);
                card.appendChild(btn); card.appendChild(about);
                paint(false);
            } else {
                back(banner, home.banner); back(bio, home.bio); back(about, home.about); back(stats, home.stats);
                if (btn.parentNode) btn.parentNode.removeChild(btn);
                about.classList.remove('open');
            }
        }
        apply();
        if (mq.addEventListener) mq.addEventListener('change', apply); else if (mq.addListener) mq.addListener(apply);
    }


    // ---------- HP: satu tombol pensil di topbar = semua aksi edit ----------
    function initEditMenu() {
        var btn = $('mob-edit-btn'); if (!btn) return;
        btn.hidden = false;
        var ic = function (d) { return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square" aria-hidden="true">' + d + '</svg>'; };
        var items = [
            { id: 'profile', t: 'EDIT PROFIL', s: 'Foto, bio, lokasi, karakter', i: ic('<path d="M4 20l1-5L16.5 3.5l3.5 3.5L8.5 19zM14 6l4 4"/>'), go: function () { var b = $('btn-edit'); if (b) b.click(); } },
            { id: 'banner', t: 'GANTI BANNER', s: 'Gambar di atas kartu profil', i: ic('<rect x="3" y="5" width="18" height="14"/><circle cx="9" cy="10.5" r="1.6"/><path d="M4 18l5-5 4 3 3-3 4 4"/>'), go: function () { var b = $('pv-banner-btn'); if (b) b.click(); } },
            { id: 'frame', t: 'BORDER AVATAR', s: 'Bingkai di sekeliling fotomu', i: ic('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/>'), go: function () { if (window.MediFrames) window.MediFrames.openPicker(); } },
            { id: 'username', t: 'GANTI USERNAME', s: 'Lewat Pengaturan, butuh password', i: ic('<circle cx="12" cy="12" r="4"/><path d="M16 12v1.5a2.5 2.5 0 005 0V12a9 9 0 10-3.5 7"/>'), href: '/settings.html#sec-akun' },
            { id: 'settings', t: 'PENGATURAN', s: 'Privasi, notifikasi, akun', i: ic('<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/>'), href: '/settings.html', sep: true }
        ];
        var menu = document.createElement('div');
        menu.id = 'mob-edit-menu'; menu.className = 'pv-menu'; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Edit profil dan pengaturan'); menu.hidden = true;
        menu.innerHTML = items.map(function (it) {
            var inner = it.i + '<span>' + it.t + '<small>' + it.s + '</small></span>', cls = 'pv-mi' + (it.sep ? ' sep' : '');
            return it.href ? '<a role="menuitem" class="' + cls + '" href="' + it.href + '" data-m="' + it.id + '">' + inner + '</a>' : '<button type="button" role="menuitem" class="' + cls + '" data-m="' + it.id + '">' + inner + '</button>';
        }).join('');
        document.body.appendChild(menu);
        function place() { var r = btn.getBoundingClientRect(); menu.style.top = Math.round(r.bottom + 8) + 'px'; menu.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + 'px'; }
        function open() { place(); menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); var f = menu.querySelector('.pv-mi'); if (f) f.focus(); }
        function close(refocus) { if (menu.hidden) return; menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (refocus) btn.focus(); }
        btn.addEventListener('click', function (e) { e.stopPropagation(); menu.hidden ? open() : close(false); });
        menu.addEventListener('click', function (e) {
            var el = e.target.closest ? e.target.closest('.pv-mi') : null; if (!el) return;
            var it = items.filter(function (x) { return x.id === el.getAttribute('data-m'); })[0];
            if (it && it.go) { close(false); it.go(); }
        });
        document.addEventListener('click', function (e) { if (!menu.hidden && !menu.contains(e.target) && e.target !== btn && !btn.contains(e.target)) close(false); });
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

    // ---------- setup ----------
    function start(o) {
        S.user = o.user; S.me = o.me && o.me !== 'null' ? o.me : ''; S.isOwn = !!o.isOwn;
        var v = lsGet('mediProfileView'); if (v === 'grid' || v === 'list') S.view = v;
        if (S.isOwn) { $('pv-tab-saved').hidden = false; $('pv-banner-btn').style.display = 'flex'; addNewButton(); }
        syncViewButtons();
        document.body.classList.toggle('pv-own', S.isOwn);
        initMobileCard();
        if (S.isOwn) initEditMenu();

        Array.prototype.forEach.call(document.querySelectorAll('.pv-tab'), function (b) {
            b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
            b.addEventListener('keydown', function (e) {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                var tabs = Array.prototype.filter.call(document.querySelectorAll('.pv-tab'), function (t) { return !t.hidden && !t.disabled; });
                var i = tabs.indexOf(b), n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
                if (n) { n.focus(); showTab(n.getAttribute('data-tab')); e.preventDefault(); }
            });
        });
        $('pv-sort').addEventListener('change', function () { S.sort = this.value; S.shown.posts = PAGE; renderBody(); });
        $('pv-v-list').addEventListener('click', function () { setView('list'); });
        $('pv-v-grid').addEventListener('click', function () { setView('grid'); });
        $('pv-panel').addEventListener('click', onPanelClick);

        if (window.MediPost) {
            MediPost.configure({
                onDelete: function (pid) { onPostGone(pid); },
                onChange: function (post) { replacePost(post); },
                onPin: function (pid, pinned) {
                    (S.posts || []).forEach(function (p) { p.pinned = String(p._id) === String(pid) ? pinned : false; });
                    renderBody();
                },
                onSaveChange: function (pid, saved) {
                    if (S.tab === 'saved' && !saved && S.saved) { S.saved = S.saved.filter(function (p) { return String(p._id) !== String(pid); }); renderBody(); }
                    else S.saved = null;
                }
            });
        }
        // repost / undo repost dari popup share: segarkan kartu yang tampil, dan daftar REPOSTS kalau terbuka
        window.addEventListener('medi:repost', function (e) {
            var d = e.detail || {};
            if (S.user === S.me) S.reposts = null;
            if (window.MediPost) Array.prototype.forEach.call(document.querySelectorAll('.mp-card[data-pid="' + String(d.postId).replace(/[^a-f0-9]/gi, '') + '"]'), function () { MediPost.refresh(String(d.postId)); });
            if (S.tab === 'reposts' && S.user === S.me) load('reposts');
        });
        wireEditModal();
        S.started = true;
    }

    function addNewButton() {
        var tools = document.querySelector('.pv-tools'); if (!tools || $('pv-new')) return;
        var b = document.createElement('button'); b.type = 'button'; b.id = 'pv-new'; b.className = 'em-sm'; b.setAttribute('aria-label', 'Buat post'); b.title = 'Buat post'; b.innerHTML = '<span class="pv-np-i">+</span><span class="pv-np-t"> POST</span>';
        b.addEventListener('click', openComposer); tools.insertBefore(b, tools.firstChild);
    }
    function openComposer() { if (window.MediComposer) window.MediComposer.open(); else window.location.href = '/home.html'; }

    // ---------- data profil ----------
    function applyData(d) {
        S.data = d || {};
        var banner = $('pv-banner'), has = isHttp(d.banner);
        if (has) { banner.classList.remove('default'); banner.style.backgroundImage = cssUrl(d.banner); }
        else { banner.classList.add('default'); banner.style.backgroundImage = ''; }
        if ($('pv-idcard')) $('pv-idcard').classList.toggle('has-banner', has);          // HP: layout gaya TikTok hanya bila ada banner
        var bio = $('bio-display'); bio.textContent = d.bio || 'Belum ada bio.'; bio.classList.toggle('muted', !d.bio);
        var j = $('about-joined');
        if (d.joinedAt) { j.textContent = new Date(d.joinedAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }); j.classList.remove('muted'); }
        else { j.textContent = '-'; j.classList.add('muted'); }
        initWelcome();
        var l = $('about-location'); l.textContent = d.location || (S.isOwn ? 'Belum diisi (atur di Edit Profile)' : '-'); l.classList.toggle('muted', !d.location);
    }

    function setLocked(l) {
        S.locked = !!l;
        ['friends', 'stories', 'reposts'].forEach(function (t) { var b = $('pv-tab-' + t); if (b) b.disabled = S.locked; });
        if (S.locked && S.tab !== 'posts') showTab('posts', true);
        if (S.locked) renderBody();
    }

    function afterProfile() { if (!S.locked) load(S.tab); else renderBody(); }

    function reload() {
        S.posts = null; S.saved = null; S.reposts = null; S.friends = null; S.stories = null;
        S.shown.posts = PAGE; S.shown.saved = PAGE; S.shown.reposts = PAGE;
        if (S.locked) { renderBody(); return Promise.resolve(); }
        return load(S.tab);
    }

    // ---------- tab ----------
    function showTab(t, silent) {
        if (TABS.indexOf(t) < 0) return;
        if (t === 'saved' && !S.isOwn) return;
        if (S.locked && t !== 'posts') return;
        S.tab = t;
        Array.prototype.forEach.call(document.querySelectorAll('.pv-tab'), function (b) { b.setAttribute('aria-selected', b.getAttribute('data-tab') === t ? 'true' : 'false'); });
        $('pv-label').textContent = LABELS[t][0]; $('pv-sublabel').textContent = LABELS[t][1];
        if (!silent) { load(t); var panel = $('pv-panel'); if (panel.getBoundingClientRect().top < 0) panel.scrollIntoView({ block: 'start' }); }
    }

    function load(t) {
        var tok = ++S.token, box = $('user-posts-container');
        var have = { posts: S.posts, saved: S.saved, reposts: S.reposts, friends: S.friends, stories: S.stories }[t];
        if (have) { renderBody(); return Promise.resolve(); }
        $('pv-bar').hidden = true;
        box.innerHTML = '<div class="pv-empty"><div class="t">SCANNING...</div></div>';
        var pending;
        if (isPostTab(t)) {
            var url = t === 'posts' ? '/api/users/' + encodeURIComponent(S.user) + '/posts' : t === 'reposts' ? '/api/users/' + encodeURIComponent(S.user) + '/reposts' : '/api/saved';
            pending = Promise.all([api(url), window.MediPost ? MediPost.ready : null]).then(function (r) {
                if (tok !== S.token) return;
                if (!r[0].ok || !Array.isArray(r[0].data)) return fail('Gagal memuat. Coba lagi nanti.');
                if (t === 'posts') {
                    S.posts = r[0].data;
                    if (S.posts.length < 200) $('posts-count').textContent = S.posts.length;
                } else if (t === 'reposts') S.reposts = r[0].data;
                else S.saved = r[0].data;
                renderBody();
            });
        } else if (t === 'friends') {
            pending = api('/api/users/' + encodeURIComponent(S.user) + '/friends').then(function (r) {
                if (tok !== S.token) return;
                if (!r.ok || !Array.isArray(r.data)) return fail('Gagal memuat teman.');
                S.friends = r.data; renderBody();
            });
        } else {
            pending = api('/api/stories/' + encodeURIComponent(S.user)).then(function (r) {
                if (tok !== S.token) return;
                if (!r.ok || !Array.isArray(r.data)) return fail('Gagal memuat story.');
                S.stories = r.data; renderBody();
            });
        }
        return pending;
    }
    function fail(msg) { $('pv-bar').hidden = true; $('user-posts-container').innerHTML = '<div class="pv-empty"><div class="t">ERROR</div><div class="d">' + esc(msg) + '</div></div>'; }

    // ---------- render ----------
    function renderBody() {
        var box = $('user-posts-container'), bar = $('pv-bar');
        if (S.locked) {
            bar.hidden = true;
            var rel = window.currentRelationship;
            var hint = rel === 'requested' ? 'Permintaanmu terkirim. Tunggu dia mengikuti balik.'
                : rel === 'incoming' ? 'Dia mengikutimu — ikuti balik untuk berteman dan melihat isinya.'
                    : 'Ikuti akun ini. Kalau dia mengikuti balik, kalian jadi teman dan bisa saling lihat isi profil.';
            box.innerHTML = '<div class="pv-empty"><div class="big">' + (window.MediIcon ? MediIcon.svg('lock', 44) : '') + '</div><div class="t">AKUN_PRIVATE</div><div class="d">' + esc(hint) + '</div></div>';
            return;
        }
        if (isPostTab(S.tab)) return renderPosts(S.tab);
        bar.hidden = true;
        if (S.tab === 'friends') return renderFriends();
        return renderStories();
    }

    function sortedPosts(key) {
        var arr = (S[key] || []).slice();
        if (key !== 'posts') return arr;
        var t = function (p) { return new Date(p.timestamp).getTime(); };
        arr.sort(function (x, y) {
            if (!!x.pinned !== !!y.pinned) return x.pinned ? -1 : 1;
            if (S.sort === 'oldest') return t(x) - t(y);
            if (S.sort === 'popular') return (score(y) - score(x)) || (t(y) - t(x));
            return t(y) - t(x);
        });
        return arr;
    }

    function tileHtml(p) {
        var imgs = images(p), first = imgs[0], n = commentTotal(p), isVid = !!(p.video && isHttp(p.video.poster));
        if (isVid) first = p.video.poster;
        var inner = '<div class="ov"><span>♥ ' + reactCount(p) + '</span><span>✎ ' + n + '</span></div>' +
            (p.pinned ? '<span class="pin">✦ PIN</span>' : '') + (imgs.length > 1 ? '<span class="multi">⧉ ' + imgs.length + '</span>' : '') + (isVid ? '<span class="multi">▶ ' + Math.round(p.video.duration || 0) + 's</span>' : '');
        if (first && isHttp(first)) return '<button type="button" class="pv-tile" data-pid="' + esc(p._id) + '" style="background-image:' + cssUrl(isVid ? first : thumb(first)).replace(/"/g, '&quot;') + '" aria-label="Buka post">' + inner + '</button>';
        return '<button type="button" class="pv-tile text" data-pid="' + esc(p._id) + '" aria-label="Buka post"><span>' + esc(p.content || '') + '</span>' + inner + '</button>';
    }
    function itemHtml(p) { return S.view === 'grid' ? tileHtml(p) : MediPost.html(p); }

    function renderPosts(key) {
        var box = $('user-posts-container'), bar = $('pv-bar'), arr = sortedPosts(key);
        bar.hidden = false;
        $('pv-sort').style.display = key !== 'posts' ? 'none' : '';
        $('pv-count').textContent = arr.length + (key === 'saved' ? ' SAVED' : key === 'reposts' ? ' REPOSTS' : ' POSTS');
        if (!arr.length) {
            var own = S.isOwn && key === 'posts';
            box.innerHTML = '<div class="pv-empty"><div class="big">' + (key === 'saved' ? '☆' : key === 'reposts' ? '⟲' : '◌') + '</div><div class="t">' + (key === 'saved' ? 'BELUM_ADA_SIMPANAN' : key === 'reposts' ? 'BELUM_ADA_REPOST' : 'NO_SIGNAL_DETECTED') + '</div>' +
                '<div class="d">' + esc(key === 'saved' ? 'Buka menu ••• di sebuah post lalu pilih Simpan Post. Hanya kamu yang bisa melihat daftar ini.' : key === 'reposts' ? (S.isOwn ? 'Tekan SHARE di post teman lalu pilih REPOST. Hasilnya muncul di sini dan di feed temanmu.' : 'Belum ada repost.') : own ? 'Belum ada post. Bagikan sesuatu pertamamu!' : 'Belum ada post di sini.') + '</div>' +
                (own ? '<button type="button" class="btn" id="pv-empty-new">[ + CREATE POST ]</button>' : '') + '</div>';
            var nb = $('pv-empty-new'); if (nb) nb.addEventListener('click', openComposer);
            return;
        }
        var limit = S.shown[key], slice = arr.slice(0, limit);
        box.innerHTML = '<div class="' + (S.view === 'grid' ? 'pv-grid' : 'pv-list') + '" id="pv-items">' + slice.map(itemHtml).join('') + '</div>' +
            (arr.length > limit ? '<button type="button" class="pv-more" id="pv-more">[ LOAD MORE · ' + (arr.length - limit) + ' ]</button>' : '');
    }

    function loadMore() {
        var key = S.tab; if (!isPostTab(key)) return;
        var arr = sortedPosts(key), from = S.shown[key]; S.shown[key] = from + PAGE * (S.view === 'grid' ? 3 : 1);
        var items = $('pv-items'); if (!items) return renderBody();
        items.insertAdjacentHTML('beforeend', arr.slice(from, S.shown[key]).map(itemHtml).join(''));
        var more = $('pv-more');
        if (arr.length > S.shown[key]) more.textContent = '[ LOAD MORE · ' + (arr.length - S.shown[key]) + ' ]'; else more.remove();
    }

    function setView(v) {
        if (S.view === v) return; S.view = v; lsSet('mediProfileView', v); syncViewButtons();
        if (isPostTab(S.tab)) { S.shown[S.tab] = PAGE; renderBody(); }
    }
    function syncViewButtons() {
        $('pv-v-list').setAttribute('aria-pressed', S.view === 'list' ? 'true' : 'false');
        $('pv-v-grid').setAttribute('aria-pressed', S.view === 'grid' ? 'true' : 'false');
    }

    function renderFriends() {
        var box = $('user-posts-container'), list = S.friends || [];
        if (!list.length) { box.innerHTML = '<div class="pv-empty"><div class="big">◌</div><div class="t">BELUM_ADA_TEMAN</div><div class="d">Daftar teman masih kosong.</div></div>'; return; }
        var q = (($('pv-fq') || {}).value || '').toLowerCase();
        var show = list.filter(function (f) { return !q || f.username.toLowerCase().indexOf(q) >= 0; });
        var top = S.isOwn ? [] : show.filter(function (f) { return f.isMe || f.mutual; });
        var rest = S.isOwn ? show : show.filter(function (f) { return !(f.isMe || f.mutual); });
        var card = function (f, mut) {
            var tag = f.isMe ? '<span class="tag me">KAMU</span>' : mut ? '<span class="tag">✦ MUTUAL</span>' : '';
            return '<a class="pv-fc' + (mut ? ' mutual' : '') + '" href="' + profileHref(f.username) + '"><span class="av"' + (isHttp(f.profilePic) ? ' style="background-image:' + cssUrl(f.profilePic).replace(/"/g, '&quot;') + '"' : '') + '></span>' +
                '<span class="tx"><span class="nm">@' + esc(f.username) + '</span>' + (f.bio ? '<span class="bi">' + esc(f.bio) + '</span>' : '') + tag + '</span></a>';
        };
        var html = '';
        if (list.length > 6) html += '<input type="text" class="pv-fsearch" id="pv-fq" placeholder="Cari teman..." aria-label="Cari teman" value="' + esc(q) + '">';
        if (top.length) html += '<div class="pv-fhead mut"><b>✦ TEMAN BERSAMA</b>' + top.filter(function (f) { return f.mutual; }).length + '</div><div class="pv-fgrid">' + top.map(function (f) { return card(f, true); }).join('') + '</div>';
        if (rest.length) html += '<div class="pv-fhead">' + (top.length ? 'SEMUA TEMAN' : (S.isOwn ? 'TEMANKU' : 'TEMAN')) + ' · ' + rest.length + '</div><div class="pv-fgrid">' + rest.map(function (f) { return card(f, false); }).join('') + '</div>';
        if (!show.length) html += '<div class="pv-empty"><div class="d">Tidak ada yang cocok.</div></div>';
        var hadFocus = document.activeElement && document.activeElement.id === 'pv-fq';
        box.innerHTML = html;
        var qi = $('pv-fq');
        if (qi) {
            qi.addEventListener('input', function () { renderFriends(); });
            if (hadFocus) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
        }
    }

    function renderStories() {
        var box = $('user-posts-container'), list = S.stories || [];
        if (!list.length) { box.innerHTML = '<div class="pv-empty"><div class="big">◌</div><div class="t">TIDAK_ADA_STORY</div><div class="d">Story aktif akan tampil di sini selama 24 jam.</div></div>'; return; }
        box.innerHTML = '<div class="pv-note">// story hilang otomatis setelah 24 jam</div><div class="pv-sgrid">' + list.map(function (s) {
            var bg = isHttp(s.imageUrl) ? ' style="background-image:' + cssUrl(thumb(s.imageUrl)).replace(/"/g, '&quot;') + '"' : ' style="background:linear-gradient(135deg,var(--ms-gbg-222222,#222),var(--ms-gbg-666666,#666))"';
            return '<button type="button" class="pv-stile' + (!s.seen ? ' new' : '') + '" data-sid="' + esc(s._id) + '"' + bg + ' aria-label="Buka story"><span class="ago">' + esc(fmtAgo(s.createdAt)) + '</span>' + (s.caption ? '<span class="cap">' + esc(String(s.caption).slice(0, 60)) + '</span>' : '') + '</button>';
        }).join('') + '</div>';
    }

    // ---------- event di panel isi ----------
    function onPanelClick(e) {
        var more = e.target.closest('#pv-more'); if (more) return loadMore();
        var tile = e.target.closest('.pv-tile');
        if (tile) {
            var pid = tile.getAttribute('data-pid'), src = S[S.tab] || [];
            var post = src.filter(function (p) { return String(p._id) === pid; })[0];
            if (post && window.MediPost) MediPost.openModal(post, function () { if (S.view === 'grid') renderBody(); });
            return;
        }
        var st = e.target.closest('.pv-stile');
        if (st && window.MediStories) {
            MediStories.openById(st.getAttribute('data-sid')).then(function (r) { if (r && r.ok === false) alert(r.error || 'Story tidak bisa dibuka.'); });
        }
    }

    // ---------- sinkron state dari kartu ----------
    function replacePost(post) {
        ['posts', 'saved', 'reposts'].forEach(function (k) {
            if (!S[k]) return;
            for (var i = 0; i < S[k].length; i++) if (String(S[k][i]._id) === String(post._id)) { S[k][i] = post; }
        });
    }
    function onPostGone(pid) {
        var wasMine = false;
        if (S.posts) { var n = S.posts.length; S.posts = S.posts.filter(function (p) { return String(p._id) !== String(pid); }); wasMine = S.posts.length !== n; }
        if (S.saved) S.saved = S.saved.filter(function (p) { return String(p._id) !== String(pid); });
        if (S.reposts) S.reposts = S.reposts.filter(function (p) { return String(p._id) !== String(pid); });
        if (wasMine) { var c = $('posts-count'); c.textContent = Math.max(0, (parseInt(c.textContent, 10) || 0) - 1); }
        renderBody();
    }

    // ================= KARAKTER BAWAAN =================
    var PRESETS = [['neutral', 'NETRAL'], ['sad', 'SEDIH'], ['happy', 'SENANG'], ['silent', 'DIAM'], ['joy', 'GEMBIRA']];
    function presetPath(id) { return '/assets/avatars/' + id + '.png'; }
    // Bangun deretan 5 tombol karakter di `box`; `onPick(path)` dipanggil saat satu dipilih
    function buildPresetRow(box, onPick) {
        if (!box) return;
        box.textContent = '';
        PRESETS.forEach(function (p) {
            var b = document.createElement('button');
            b.type = 'button'; b.className = 'pv-pa'; b.setAttribute('data-path', presetPath(p[0]));
            b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', 'Karakter ' + p[1]); b.title = p[1];
            b.style.backgroundImage = cssUrl(presetPath(p[0]));
            b.addEventListener('click', function () { onPick(presetPath(p[0])); });
            box.appendChild(b);
        });
    }
    function markPreset(box, path) {
        if (!box) return;
        Array.prototype.forEach.call(box.querySelectorAll('.pv-pa'), function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-path') === path ? 'true' : 'false'); });
    }
    function paintMyAvatar(path) {
        window.viewedProfilePic = path;
        var a = $('profile-pic'); if (a) { a.style.backgroundImage = cssUrl(path); a.style.backgroundSize = 'cover'; a.style.backgroundPosition = 'center'; }
    }

    // Petunjuk setelah daftar (?welcome=1): pilih karakter langsung tersimpan, atau upload foto sendiri lewat modal edit
    function initWelcome() {
        var box = $('pv-welcome'); if (!box || S.welcomeDone) return;
        var want = false; try { want = new URLSearchParams(location.search).get('welcome') === '1'; } catch (e) {}
        if (!want || !S.isOwn) return;
        S.welcomeDone = true;
        var row = $('pw-row'), st = $('pw-st');
        function close() {
            box.hidden = true;
            try { history.replaceState(null, '', location.pathname + '?user=' + encodeURIComponent(S.user || '')); } catch (e) {}
        }
        buildPresetRow(row, function (path) {
            st.textContent = 'MENYIMPAN...';
            fetch('/api/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ profilePic: path }) })
                .then(function (r) { if (!r.ok) throw new Error(); markPreset(row, path); paintMyAvatar(path); st.textContent = 'TERSIMPAN ✓'; $('pw-later').textContent = 'SELESAI'; })
                .catch(function () { st.textContent = 'GAGAL MENYIMPAN, COBA LAGI'; });
        });
        markPreset(row, (S.data && S.data.profilePic) || presetPath('neutral'));
        $('pw-close').addEventListener('click', close);
        $('pw-later').addEventListener('click', close);
        $('pw-upload').addEventListener('click', function () { showModal(); $('edit-img-file').click(); });
        box.hidden = false;
    }

    // ================= EDIT PROFIL =================
    var cropper = null;

    function wireEditModal() {
        buildPresetRow($('em-presets'), function (path) {
            S.pendPreset = path; S.pendAvatar = null; setBg($('crop-preview-edit'), path); markPreset($('em-presets'), path);
        });
        $('em-av-pick').addEventListener('click', function () { $('edit-img-file').click(); });
        $('em-banner-pick').addEventListener('click', function () { S.bannerNow = false; $('edit-banner-file').click(); });
        $('pv-banner-btn').addEventListener('click', function () { S.bannerNow = true; $('edit-banner-file').click(); });
        $('em-banner-del').addEventListener('click', function () {
            S.pendBanner = null; S.delBanner = true; paintEditBanner('');
        });
        $('edit-img-file').addEventListener('change', function (e) { var f = e.target.files[0]; if (f) openCrop(f, 'avatar'); });
        $('edit-banner-file').addEventListener('change', function (e) { var f = e.target.files[0]; if (f) openCrop(f, 'banner'); });
        $('edit-bio').addEventListener('input', function () { $('em-bio-n').textContent = this.value.length; });
        $('edit-modal').addEventListener('mousedown', function (e) { if (e.target === this) hideModal(); });
        document.addEventListener('keydown', function (e) {
            if (e.key !== 'Escape') return;
            if ($('crop-modal').style.display === 'flex') return cancelCrop();
            if ($('edit-modal').style.display === 'flex') hideModal();
        });
    }

    function paintEditBanner(src) {
        var b = $('em-banner'), has = isHttp(src) || (typeof src === 'string' && src.indexOf('data:image/') === 0);
        b.classList.toggle('default', !has);
        b.style.backgroundImage = has ? (isHttp(src) ? cssUrl(src) : 'url(' + src + ')') : '';
        $('em-banner-lbl').textContent = has ? '' : 'NO_BANNER';
        $('em-banner-del').style.display = has ? '' : 'none';
    }

    function showModal() {
        var d = S.data || {};
        S.pendAvatar = null; S.pendPreset = null; S.pendBanner = null; S.delBanner = false;
        markPreset($('em-presets'), window.viewedProfilePic || '');
        $('edit-bio').value = d.bio || ''; $('em-bio-n').textContent = ($('edit-bio').value || '').length;
        $('edit-location').value = d.location || '';
        $('em-username-ro').value = '@' + S.user;
        ['edit-old-password', 'edit-new-password', 'edit-confirm-password'].forEach(function (id) { $(id).value = ''; });
        var pw = document.querySelector('.em-pw'); if (pw) pw.open = false;
        setBg($('crop-preview-edit'), window.viewedProfilePic || '');
        paintEditBanner(d.banner || '');
        $('edit-modal').style.display = 'flex';
        setTimeout(function () { $('edit-bio').focus(); }, 30);
    }

    function hideModal() {
        $('edit-modal').style.display = 'none';
        killCropper();
        $('edit-img-file').value = ''; $('edit-banner-file').value = '';
        S.pendAvatar = null; S.pendPreset = null; S.pendBanner = null; S.delBanner = false;
    }

    function killCropper() {
        if (cropper) { cropper.destroy(); cropper = null; }
        if (S.cropUrl) { URL.revokeObjectURL(S.cropUrl); S.cropUrl = ''; }
    }

    function openCrop(file, mode) {
        if (!/^image\//.test(file.type)) { alert('File harus berupa gambar.'); return; }
        if (file.size > 12 * 1024 * 1024) { alert('Gambar terlalu besar (maks 12 MB).'); $('edit-img-file').value = ''; $('edit-banner-file').value = ''; return; }
        killCropper();
        S.cropMode = mode; S.cropUrl = URL.createObjectURL(file);
        var img = $('image-to-crop'), prev = $('crop-preview');
        prev.style.width = mode === 'banner' ? '168px' : '56px'; prev.style.height = '56px';
        prev.style.backgroundImage = '';
        img.onload = function () {
            if (cropper) cropper.destroy();
            cropper = new Cropper(img, {
                aspectRatio: mode === 'banner' ? 3 : 1, viewMode: 1, autoCropArea: 1, background: false,
                crop: function () {
                    if (!cropper) return;
                    var c = cropper.getCroppedCanvas({ width: mode === 'banner' ? 168 : 56, height: 56 });
                    if (c) prev.style.backgroundImage = 'url(' + c.toDataURL() + ')';
                }
            });
        };
        img.src = S.cropUrl;
        $('crop-modal').style.display = 'flex';
    }

    function resetFileInputs() { $('edit-img-file').value = ''; $('edit-banner-file').value = ''; }

    window.applyCrop = function () {
        if (!cropper) return;
        var banner = S.cropMode === 'banner';
        var canvas = cropper.getCroppedCanvas(banner ? { width: 1500, height: 500, fillColor: '#fff', imageSmoothingQuality: 'high' } : { width: 400, height: 400, fillColor: '#fff', imageSmoothingQuality: 'high' });
        if (!canvas) return;
        var url = canvas.toDataURL('image/jpeg', 0.85);
        $('crop-modal').style.display = 'none'; killCropper(); resetFileInputs();
        if (banner) {
            if (S.bannerNow) { S.bannerNow = false; uploadBanner(url, true).catch(function (err) { alert('GAGAL: ' + err.message); }); }
            else { S.pendBanner = url; S.delBanner = false; paintEditBanner(url); }
        } else {
            S.pendAvatar = url; S.pendPreset = null; markPreset($('em-presets'), ''); setBg($('crop-preview-edit'), url);
        }
    };
    window.cancelCrop = function () { $('crop-modal').style.display = 'none'; killCropper(); resetFileInputs(); S.bannerNow = false; };

    function dataUrlToBlob(u) { return fetch(u).then(function (r) { return r.blob(); }); }

    function uploadBanner(dataUrl, applyNow) {
        return dataUrlToBlob(dataUrl).then(function (blob) {
            var fd = new FormData(); fd.append('image', blob, 'banner.jpg');
            return fetch('/api/profile/banner', { method: 'POST', body: fd });
        }).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (d) {
                if (!r.ok) throw new Error(d.error || 'Upload banner gagal');
                if (applyNow) { S.data = S.data || {}; S.data.banner = d.banner; applyData(S.data); }
                return d.banner;
            });
        });
    }

    window.showModal = showModal;
    window.hideModal = hideModal;

    window.saveProfile = function () {
        var bio = $('edit-bio').value, loc = $('edit-location').value.trim();
        var oldPw = $('edit-old-password').value, newPw = $('edit-new-password').value, confirmPw = $('edit-confirm-password').value;
        if (oldPw || newPw || confirmPw) {
            if (!oldPw || !newPw || !confirmPw) { alert('Isi semua field password!'); return; }
            if (newPw !== confirmPw) { alert('Password baru tidak cocok!'); return; }
            if (newPw.length < 8) { alert('Password baru minimal 8 karakter!'); return; }
        }
        var btn = $('em-commit'), box = document.querySelector('.em-box');
        btn.textContent = '[ SAVING... ]'; box.classList.add('em-busy');
        var picUrl = '';
        var chain = Promise.resolve();
        if (S.pendAvatar) {
            chain = chain.then(function () { return dataUrlToBlob(S.pendAvatar); }).then(function (blob) {
                var fd = new FormData(); fd.append('image', blob, 'profile.jpg');
                return fetch('/api/upload', { method: 'POST', body: fd });
            }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.error || 'Upload foto gagal'); picUrl = d.imageUrl; }); });
        }
        if (S.pendBanner) chain = chain.then(function () { return uploadBanner(S.pendBanner, false); });
        else if (S.delBanner && S.data && S.data.banner) {
            chain = chain.then(function () { return fetch('/api/profile/banner', { method: 'DELETE' }).then(function (r) { if (!r.ok) throw new Error('Gagal menghapus banner'); }); });
        }
        if (oldPw && newPw) {
            chain = chain.then(function () {
                return fetch('/api/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: S.user, oldPassword: oldPw, newPassword: newPw }) })
                    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.error || 'Ganti password gagal'); }); });
            });
        }
        chain = chain.then(function () {
            var body = { bio: bio, location: loc }; if (picUrl) body.profilePic = picUrl; else if (S.pendPreset) body.profilePic = S.pendPreset;
            return fetch('/api/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
                .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.error || 'Gagal menyimpan'); }); });
        });
        chain.then(function () { window.location.reload(); }, function (err) {
            btn.textContent = '[ COMMIT ]'; box.classList.remove('em-busy'); alert('GAGAL: ' + err.message);
        });
    };

    // deep-link dari notifikasi: /profile.html?user=x&post=<id> -> buka post langsung
    (function deepLinkPost() {
        var id; try { id = new URLSearchParams(location.search).get('post'); } catch (e) { return; }
        if (!id || !/^[a-f0-9]{24}$/i.test(id)) return;
        function go() {
            if (!window.MediPost) return;
            fetch('/api/posts/' + encodeURIComponent(id)).then(function (r) { return r.json().catch(function () { return null; }).then(function (d) { return { ok: r.ok, d: d }; }); })
                .then(function (r) {
                    if (!r.ok || !r.d) { if (window.MediToast) MediToast.warn('Post ini sudah dihapus atau tidak bisa dilihat.', { title: 'TIDAK ADA' }); return; }
                    MediPost.openModal(r.d, function () { try { history.replaceState(null, '', location.pathname + '?user=' + encodeURIComponent(S.user || '')); } catch (e) {} });
                }).catch(function () {});
        }
        if (document.readyState === 'complete') setTimeout(go, 250); else window.addEventListener('load', function () { setTimeout(go, 250); });
    })();

    window.ProfileV2 = { start: start, applyData: applyData, setLocked: setLocked, afterProfile: afterProfile, reload: reload, showTab: showTab, _state: S };
})();
