/* Pilihan tema (terang / gelap). Dimuat di <head> SEBELUM halaman digambar supaya tidak berkedip.
   Disimpan di perangkat ini (localStorage 'mediTheme'); tidak ada pilihan = terang.
   window.MediTheme.get() / set('dark'|'light') / toggle() ; event 'medi:theme' dikirim ke window saat berubah. */
(function () {
    var KEY = 'mediTheme';
    function read() { try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch (e) { return 'light'; } }
    function paint(t) {
        var r = document.documentElement;
        if (t === 'dark') r.setAttribute('data-theme', 'dark'); else r.removeAttribute('data-theme');
        try {
            var m = document.querySelector('meta[name="theme-color"]');
            if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; (document.head || r).appendChild(m); }
            m.content = t === 'dark' ? '#000000' : '#050505';
        } catch (e) {}
    }
    paint(read());
    window.MediTheme = {
        get: read,
        set: function (t) {
            t = t === 'dark' ? 'dark' : 'light';
            try { localStorage.setItem(KEY, t); } catch (e) {}
            paint(t);
            try { window.dispatchEvent(new CustomEvent('medi:theme', { detail: t })); } catch (e) {}
            return t;
        },
        toggle: function () { return this.set(read() === 'dark' ? 'light' : 'dark'); }
    };
    // tab/halaman lain mengganti tema -> ikut berubah
    window.addEventListener('storage', function (e) { if (e.key === KEY) paint(read()); });

    /* Gaya tampilan: 'modern' (DEFAULT untuk semua yang belum memilih; lembut, membulat, flat) atau 'y2k' (tajam & berpotongan sudut).
       Disimpan di perangkat ini (localStorage 'mediUI'). Aturannya ada di modern.css, semuanya di bawah html[data-ui="modern"].
       window.MediUI.get() / set('y2k'|'modern') ; event 'medi:ui' dikirim saat berubah. Terpisah dari tema terang/gelap. */
    var UKEY = 'mediUI';
    function readUI() { try { return localStorage.getItem(UKEY) === 'y2k' ? 'y2k' : 'modern'; } catch (e) { return 'modern'; } }   // belum pernah memilih = Modern
    function paintUI(u) {
        var r = document.documentElement;
        if (u === 'modern') {
            r.setAttribute('data-ui', 'modern');
            try { // huruf Modern dimuat hanya kalau dipakai
                if (!document.getElementById('medi-ui-font')) {
                    var l = document.createElement('link');
                    l.id = 'medi-ui-font'; l.rel = 'stylesheet';
                    l.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap';
                    (document.head || r).appendChild(l);
                }
            } catch (e) {}
        } else r.removeAttribute('data-ui');
    }
    paintUI(readUI());
    window.MediUI = {
        get: readUI,
        set: function (u) {
            u = u === 'modern' ? 'modern' : 'y2k';
            try { localStorage.setItem(UKEY, u); } catch (e) {}
            paintUI(u);
            try { window.dispatchEvent(new CustomEvent('medi:ui', { detail: u })); } catch (e) {}
            return u;
        }
    };
    window.addEventListener('storage', function (e) { if (e.key === UKEY) paintUI(readUI()); });
})();
