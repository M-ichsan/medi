/* NAVBAR BAWAH (HP) — dipakai halaman profil & explore. Home punya versinya sendiri (home.html).
   Pasang: <link rel="stylesheet" href="/mobile-nav.css"> dan <script src="/mobile-nav.js"></script> di akhir <body>. */
(function () {
    'use strict';
    if (window.MediMobileNav || document.getElementById('mobile-nav')) return;
    var me = '';
    try { me = localStorage.getItem('loggedInUser') || ''; } catch (_) {}
    if (!me || me === 'null') return;                                  // belum login: tidak ada navbar
    var path = location.pathname, viewed = new URLSearchParams(location.search).get('user') || '';
    var cur = path === '/explore.html' ? 'explore' : path === '/profile.html' && viewed.toLowerCase() === me.toLowerCase() ? 'profile' : '';
    var ic = function (d) { return '<span class="mob-nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square" aria-hidden="true">' + d + '</svg></span>'; };
    var items = [
        ['home', '<a href="/home.html" aria-label="Home" title="Home">' + ic('<path d="M3 11l9-8 9 8M5 10v11h5v-6h4v6h5V10"/>') + '</a>'],
        ['notif', '<a href="#" id="mnav-notif" aria-label="Notifikasi" title="Notifikasi">' + ic('<path d="M6 17V11a6 6 0 0112 0v6l2 2H4z"/><path d="M10 21h4"/>') + '<span data-notif-badge class="nf-badge mob"></span></a>'],
        ['explore', '<a href="/explore.html" aria-label="Explore" title="Explore">' + ic('<path d="M9 3L7 21M17 3l-2 18M4 8h17M3 16h17"/>') + '</a>'],
        ['vids', '<a href="/vids.html" aria-label="Vids" title="Vids">' + ic('<rect x="3" y="5" width="18" height="14"/><path d="M10 9.5v5l4.5-2.5z"/>') + '</a>'],
        ['chat', '<a href="/chat.html" aria-label="Pesan" title="Pesan">' + ic('<rect x="3" y="5" width="18" height="14"/><path d="M3 6l9 7 9-7"/>') + '<span id="mob-dm-badge" class="mob-nav-badge">0</span></a>'],
        ['profile', '<a href="/profile.html?user=' + encodeURIComponent(me) + '" aria-label="Profil" title="Profil">' + ic('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>') + '</a>']
    ];
    var nav = document.createElement('nav');
    nav.className = 'mobile-bottom-nav'; nav.id = 'mobile-nav'; nav.setAttribute('aria-label', 'Menu utama');
    nav.innerHTML = items.map(function (i) { return i[1]; }).join('');
    document.body.appendChild(nav);
    document.body.classList.add('has-mnav');
    if (cur) { var idx = items.map(function (i) { return i[0]; }).indexOf(cur); if (idx >= 0) nav.children[idx].setAttribute('aria-current', 'page'); }
    document.getElementById('mnav-notif').addEventListener('click', function (e) { e.preventDefault(); if (window.MediNotif) window.MediNotif.toggle(); });

    // badge pesan belum dibaca (sama dengan hitungan di Home)
    var badge = document.getElementById('mob-dm-badge');
    function poll() {
        if (document.hidden) return;
        fetch('/api/conversations/' + encodeURIComponent(me)).then(function (r) { return r.ok ? r.json() : null; }).then(function (convs) {
            if (!Array.isArray(convs)) return;
            var n = 0;
            convs.forEach(function (c) {
                if (c.isGroup) n += c.unread || 0;
                else if (c.lastMessage && c.lastMessage.from !== me && c.lastMessage.read === false) n++;
            });
            badge.textContent = n > 99 ? '99+' : String(n); badge.classList.toggle('show', n > 0);
        }).catch(function () {});
    }
    poll(); setInterval(poll, 45000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); });
    window.MediMobileNav = { refresh: poll };
})();
