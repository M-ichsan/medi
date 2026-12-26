/* =================================================
   MEDI ICONS — ikon garis hitam-putih (pengganti emoji berwarna)
   MediIcon.svg('trash')      -> string <svg> (ukuran 1em, ikut warna teks)
   MediIcon.svg('trash', 18)  -> ukuran piksel
   <i data-mi="trash"></i>    -> otomatis diisi ikon saat halaman dimuat (MediIcon.hydrate(root) untuk konten baru)
   MediIcon.dot(true|false)   -> titik status: ● solid berdenyut = online, ○ kosong = offline
   ================================================= */
(function () {
    'use strict';
    if (window.MediIcon) return;
    var P = {
        globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3.2 3 3.2 15 0 18M12 3c-3.2 3-3.2 15 0 18"/>',
        users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-4 2.8-6 6-6s6 2 6 6"/><circle cx="17.2" cy="9" r="2.4"/><path d="M16.5 14.2c2.9 0 4.5 1.8 4.5 5.3"/>',
        lock: '<rect x="5" y="11" width="14" height="9"/><path d="M8 11V8a4 4 0 0 1 8 0v3M12 14.5v2.5"/>',
        trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
        leave: '<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>',
        plus: '<path d="M12 5v14M5 12h14"/>',
        ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
        book: '<path d="M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z"/>',
        note: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7"/>',
        radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12l6-6"/>',
        image: '<rect x="3" y="5" width="18" height="14"/><circle cx="8.5" cy="10" r="1.6"/><path d="M3 17l5-4 4 3 3-2 6 4"/>',
        smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14c1 2.6 7 2.6 8 0M9 9.6v.4M15 9.6v.4"/>',
        camera: '<path d="M4 8h4l2-3h4l2 3h4v12H4z"/><circle cx="12" cy="13.5" r="3.5"/>',
        bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
        pin: '<path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8"/>',
        volume: '<path d="M4 9h4l5-4v14l-5-4H4zM16.5 9c1.5 1.5 1.5 4.5 0 6M19 6.5c3 3 3 8 0 11"/>',
        mute: '<path d="M4 9h4l5-4v14l-5-4H4zM17 9.5l5 5M22 9.5l-5 5"/>',
        link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
        flag: '<path d="M5 21V4M5 4h13l-2 4 2 4H5"/>',
        edit: '<path d="M4 20l1-5L16 4l4 4L9 19zM14 6l4 4"/>',
        warn: '<path d="M12 4l9 16H3zM12 10v4.5M12 17.2v.3"/>',
        eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
        gear: '<circle cx="12" cy="12" r="3.6"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
        mail: '<rect x="3" y="5" width="18" height="14"/><path d="M3 6l9 7 9-7"/>',
        heart: '<path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z"/>',
        chat: '<path d="M4 5h16v11H9l-5 4z"/>',
        check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
        close: '<path d="M6 6l12 12M18 6L6 18"/>',
        hourglass: '<path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/>',
        home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
        power: '<path d="M12 3v9M6.5 6.8a8 8 0 1 0 11 0"/>',
        upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
        star: '<path d="M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 17l-5.6 3 1.3-6.2L3 9.5l6.3-.7z"/>',
        user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.5 3.6-7 8-7s8 2.5 8 7"/>'
    };
    function svg(name, size) {
        var p = P[name]; if (!p) return '';
        var s = size ? (size + 'px') : '1em';
        return '<svg class="mi" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" focusable="false">' + p + '</svg>';
    }
    function dot(on) { return '<i class="mi-dot' + (on ? ' on' : '') + '" aria-hidden="true"></i>'; }
    function hydrate(root) {
        var nodes = (root || document).querySelectorAll('[data-mi]');
        for (var i = 0; i < nodes.length; i++) {
            var n = nodes[i], name = n.getAttribute('data-mi');
            if (n.getAttribute('data-mi-done') === name) continue;
            n.innerHTML = svg(name, n.getAttribute('data-size') || 0);
            n.setAttribute('data-mi-done', name);
        }
    }
    var st = document.createElement('style');
    st.textContent = '.mi{display:inline-block;vertical-align:-.17em;flex:0 0 auto}i[data-mi]{display:inline-block;font-style:normal;line-height:1}' +
        '.mi-dot{display:inline-block;width:.62em;height:.62em;border:2px solid currentColor;border-radius:50%;vertical-align:.02em;margin-right:.3em;box-sizing:border-box}' +
        '.mi-dot.on{background:currentColor;animation:mi-pulse 1.8s ease-in-out infinite}' +
        '@keyframes mi-pulse{0%,100%{box-shadow:0 0 0 0 rgba(128,128,128,.7)}60%{box-shadow:0 0 0 .4em rgba(128,128,128,0)}}' +
        '@media (prefers-reduced-motion:reduce){.mi-dot.on{animation:none}}';
    (document.head || document.documentElement).appendChild(st);
    window.MediIcon = { svg: svg, dot: dot, hydrate: hydrate, has: function (n) { return !!P[n]; } };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { hydrate(); });
    else hydrate();
})();
