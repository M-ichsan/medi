/* =================================================
   MEDI POST MENU — isi menu ••• yang dipakai kartu post di home & profil (satu sumber, tampilan sama).
   MediPostMenu.inner(ctx, attr) -> HTML isi menu
     ctx  : { own, pinned, saved, muted, username }
     attr : (aksi) => string atribut tombol, mis. ' data-act="save"' atau ' onclick="savePost(\'1\')"'
   Gaya ada di /post-menu.css (kelas .mpm).
   ================================================= */
(function () {
    'use strict';
    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function svg(d, fill) {
        return '<svg viewBox="0 0 16 16" width="16" height="16" fill="' + (fill ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
    }
    var IC = {
        stats: svg('M3 13V8M8 13V3M13 13V6'),
        pin: svg('M8 1.8l1.9 4 4.3.5-3.2 3 .9 4.3L8 11.4 4.1 13.6 5 9.3 1.8 6.3l4.3-.5z'),
        edit: svg('M2 14l.8-3.4L11 2.4l2.6 2.6-8.2 8.2zM9.6 3.8l2.6 2.6'),
        save: svg('M4 2h8v12l-4-3-4 3z'),
        saved: svg('M4 2h8v12l-4-3-4 3z', true),
        copy: svg('M6.5 9.5a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.8.8M9.5 6.5a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.8-.8'),
        del: svg('M2.5 4h11M6 4V2.2h4V4M4 4l.7 9.8h6.6L12 4M6.8 6.8v4.4M9.2 6.8v4.4'),
        dm: svg('M1.8 3.5h12.4v9H1.8zM1.8 3.8L8 8.8l6.2-5'),
        mute: svg('M2.5 6h2.6L9 3v10L5.1 10H2.5zM11.2 5.6l3 4.8M14.2 5.6l-3 4.8'),
        unmute: svg('M2.5 6h2.6L9 3v10L5.1 10H2.5zM11.5 5.5a3.5 3.5 0 0 1 0 5'),
        report: svg('M3.5 14V2M3.5 2.8h9l-2 3 2 3h-9')
    };
    function item(attrs, icon, label, hint, danger) {
        return '<button type="button" role="menuitem"' + attrs + (danger ? ' class="bad"' : '') + '><span class="mpm-i">' + icon + '</span><span class="mpm-t"><b>' + label + '</b><i>' + hint + '</i></span></button>';
    }
    function inner(c, attr) {
        var u = esc(c.username), out = '<div class="mpm-sheet"><div class="mpm-grab" aria-hidden="true"></div>';
        if (c.own) {
            out += '<div class="mpm-label"><span>[ MY_POST ]</span><span>@' + u + '</span></div>';
            out += item(attr('stats'), IC.stats, 'Statistics', 'Views, reaksi &amp; siapa yang lihat');
            out += item(attr('pin'), IC.pin, c.pinned ? 'Unpin Post' : 'Pin Post', c.pinned ? 'Lepas dari paling atas profil' : 'Tampil paling atas di profilmu');
            out += item(attr('edit'), IC.edit, 'Edit Caption', 'Ubah tulisan postingan');
        } else {
            out += '<div class="mpm-label"><span>[ OPTIONS ]</span><span>@' + u + '</span></div>';
            out += item(attr('dm'), IC.dm, 'Kirim DM', 'Chat langsung dengan @' + u);
            out += item(attr('mute'), c.muted ? IC.unmute : IC.mute, c.muted ? 'Unmute' : 'Mute', c.muted ? 'Tampilkan lagi post @' + u + ' di feed' : 'Sembunyikan post @' + u + ' dari feed');
        }
        out += item(attr('save'), c.saved ? IC.saved : IC.save, c.saved ? 'Hapus Simpanan' : 'Simpan Post', 'Cuma kamu yang lihat · tab SAVED di profil');
        out += item(attr('copy'), IC.copy, 'Copy Link', 'Salin tautan postingan');
        out += '<div class="mpm-div"></div>';
        out += c.own ? item(attr('delete'), IC.del, 'Delete Post', 'Dihapus permanen', true) : item(attr('report'), IC.report, 'Report Post', 'Laporkan konten bermasalah', true);
        return out + '</div>';
    }
    var cur = null;
    function narrow() { return window.matchMedia && window.matchMedia('(max-width:640px)').matches; }
    function place(menu, anchor) {
        if (narrow()) { menu.style.left = ''; menu.style.top = ''; return; }          // HP: lapisan penuh layar dari CSS
        var r = anchor.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
        var left = Math.max(8, Math.min(r.right - w, vw - w - 8));
        var top = r.bottom + 8;
        if (top + h > vh - 8 && r.top - h - 8 > 8) top = r.top - h - 8;               // tidak cukup ruang di bawah -> buka ke atas
        menu.style.left = left + 'px'; menu.style.top = Math.max(8, top) + 'px';
    }
    // Menu dipindah ke <body> selama terbuka: kartu post punya overflow/clip-path, jadi menu di dalamnya terpotong / tertimpa post lain.
    function open(menu, anchor, card) {
        close();
        menu._home = menu.parentNode; menu._card = card || null;
        document.body.appendChild(menu);
        menu.hidden = false; menu.style.display = 'block';
        menu._anchor = anchor; place(menu, anchor); cur = menu;
    }
    function close(menu) {
        var m = menu || cur; if (!m) return;
        m.style.display = 'none'; m.hidden = true; m.style.left = ''; m.style.top = '';
        if (m.parentNode === document.body) { if (m._home && m._home.isConnected) m._home.appendChild(m); else m.remove(); }
        if (m === cur) cur = null;
    }
    function toggle(menu, anchor, card) { if (menu && menu === cur) close(); else if (menu) open(menu, anchor, card); else close(); }
    // saat halaman bergulir / ukuran berubah, menu ikut menempel ke tombolnya (ditutup kalau tombolnya sudah keluar layar)
    function follow() {
        if (!cur || narrow()) return;
        var r = cur._anchor.getBoundingClientRect();
        if (r.bottom < 0 || r.top > window.innerHeight) close(); else place(cur, cur._anchor);
    }
    window.addEventListener('resize', follow);
    window.addEventListener('scroll', function (e) { if (!(e.target.nodeType === 1 && cur && cur.contains(e.target))) follow(); }, true);
    window.MediPostMenu = { inner: inner, icons: IC, open: open, close: close, toggle: toggle, current: function () { return cur; } };
})();
