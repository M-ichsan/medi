/* Medi — pembersih teks untuk gaya Modern.
   Gaya Y2K memakai label bergaya terminal: "[005] USER_POSTS_", "// BIO", "SEARCH_ALL", "NETWORK_STATUS: ONLINE".
   Di gaya Modern label itu diganti jadi teks yang bersih ("Postingan", "Bio", "Cari", "Online").
   - Hanya aktif saat <html data-ui="modern">. Saat pindah ke Y2K, teks asli dikembalikan persis.
   - Tidak menyentuh isi buatan pengguna (postingan, komentar, pesan, bio, input, dll).
   - Tidak mengubah HTML/JS aplikasi lain: ia hanya menulis ulang node teks (dan placeholder/title) di layar. */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else { root.MediText = api; api.start(); }
})(typeof window !== 'undefined' ? window : this, function () {
    'use strict';

    /* kunci: teks yang sudah dinormalisasi (HURUF BESAR, "_" -> spasi, tanpa [ ] / nomor / "//" / titik dua). Nilai: teks bersih. '' = sembunyikan. */
    var DICT = {
        /* umum */
        'MEDI': 'Medi', 'MEDI SYSTEM': 'Medi', 'CANCEL': 'Batal', 'DELETE': 'Hapus', 'SEND': 'Kirim', 'POST': 'Posting',
        'SEARCH': 'Cari', 'SEARCH ALL': 'Cari di Medi', 'SEARCH INTERFACE': 'Pencarian', 'SEARCH MODULE': 'Pencarian',
        'WAITING FOR INPUT': 'Ketik untuk mencari', 'LOADING': 'Memuat', 'LOADING CONFIG': 'Memuat', 'LOADING SIGNAL': 'Memuat',
        'GO TO': 'Buka', 'MENU': 'Menu', 'OPTIONS': 'Opsi', 'INFO': 'Info', 'NETWORK': '', 'SHARED': 'Dibagikan', 'PRIVATE': 'Privat',
        'LOCKED': 'Terkunci', 'CHANGE': 'Ganti', 'COMMIT': 'Simpan', 'SAVE': 'Simpan', 'SAVE CHANGES': 'Simpan perubahan',
        'KONFIRMASI': 'Konfirmasi', 'SYSTEM WARNING': 'Peringatan',
        /* nav */
        'USER MODULE': 'Akun', 'EXPLORE MODULE': 'Menu', 'SETTINGS MODULE': 'Menu', 'GLOBAL NETWORK': 'Beranda',
        'MY PROFILE': 'Profil saya', 'EXPLORE': 'Jelajah', 'SETTINGS': 'Pengaturan', 'NOTIFICATIONS': 'Notifikasi', 'MESSAGES': 'Pesan',
        'EXPLORE // TRENDING': 'Jelajah', 'NETWORK STATUS ONLINE': 'Online', 'SYSTEM USER': 'Masuk sebagai', 'ONLINE': 'Online',
        'TRENDING': 'Trending', 'POPULER': 'Populer', 'TERBARU': 'Terbaru', 'DIIKUTI': 'Diikuti',
        'KE BERANDA': 'Ke beranda', 'HOME': 'Beranda', '← HOME': '← Beranda', 'PUBLIK': 'Publik', 'TEMAN': 'Teman',
        /* home */
        'ATTACH IMAGE': 'Tambah gambar', 'MY POST': 'Postinganku', 'FRIENDS': 'Teman', 'OFFLINE': 'Offline', 'PROFIL': 'Profil',
        'SUGGESTIONS': 'Saran untukmu', 'POST STATISTICS': 'Statistik postingan', 'WHO LIKED': 'Yang menyukai', 'WHO VIEWED': 'Yang melihat',
        'PIN POST': 'Sematkan postingan', 'REPORT POST': 'Laporkan postingan', 'KIRIM REPORT': 'Kirim laporan', 'EDIT CAPTION': 'Edit keterangan',
        'REACTIONS': 'Reaksi', 'REAKSI': 'Reaksi', 'POST BROADCAST': 'Broadcast', 'BROADCAST': 'Broadcast',
        'BROADCAST STATUS TEMAN': 'Status teman', 'STATUS TEMAN': 'Status teman', 'REPLY VIA DM': 'Balas lewat DM',
        /* profil */
        'PROFILE': 'Profil', 'IDENTITY': 'Identitas', 'STATUS DISEMBUNYIKAN': 'Status disembunyikan', 'PXL-02': '', 'LOCAL SIGNAL': '',
        'EDIT PROFILE': 'Edit profil', 'EDIT PROFIL': 'Edit profil', 'ABOUT USER': 'Tentang', 'BIO': 'Bio', 'JOINED': 'Bergabung',
        'LOCATION': 'Lokasi', 'HUBUNGAN': 'Hubungan', 'NETWORK STATS': 'Statistik', 'STORIES': 'Story', 'REPOSTS': 'Repost',
        'USER POSTS': 'Postingan', 'DATA LOGS': '', 'FRIEND LIST': 'Teman', 'STORY LOGS': 'Story', '24H WINDOW': '24 jam',
        'REPOST LOGS': 'Repost', 'SAVED POSTS': 'Tersimpan', 'LATEST': 'Terbaru', 'OLDEST': 'Terlama', 'POPULAR': 'Terpopuler',
        'NO SIGNAL DETECTED': 'Belum ada apa-apa di sini', 'NANTI AJA': 'Nanti saja', 'SELAMAT DATANG DI MEDI': 'Selamat datang di Medi',
        'CONFIG SYSTEM // EDIT': 'Edit profil', 'CONFIG SYSTEM': 'Pengaturan profil', 'BANNER': 'Banner', 'NO BANNER': 'Tanpa banner',
        'KARAKTER MEDI': 'Karakter Medi', 'ATAU UPLOAD SENDIRI': 'Atau unggah sendiri', 'USERNAME': 'Username',
        'GANTI BANNER': 'Ganti banner', 'GANTI USERNAME': 'Ganti username', 'BORDER AVATAR': 'Border avatar', 'PENGATURAN': 'Pengaturan',
        'LOG OUT': 'Keluar', '⏻ LOG OUT': 'Keluar', 'RECOVERY CODES': 'Kode pemulihan', 'SET MOOD': 'Atur mood', 'SAVE MOOD': 'Simpan mood',
        'IMAGE CROP INTERFACE': 'Potong gambar', 'CROP & APPLY': 'Potong & terapkan', 'DRAG TO REPOSITION': 'Geser untuk mengatur posisi',
        'DIRECT MESSAGE': 'Kirim pesan', 'LAPOR AKUN': 'Laporkan akun',
        /* chat */
        'SECURE CHANNEL': 'Pesan', 'SECURE CHANNEL TERENKRIPSI': 'Terenkripsi di server', 'SECURE CHANNEL END TO END': 'Pesan', 'GROUP CHANNEL': 'Grup', 'GROUP CHANNEL SEMUA ANGGOTA': 'Grup · semua anggota', 'GRUP BARU': 'Grup baru', 'INFO GRUP': 'Info grup', 'ATUR FOTO GRUP': 'Foto grup',
        'UNSEND MESSAGE': 'Tarik pesan', 'START NEW DM': 'Pesan baru', 'SELECT A CONVERSATION': 'Pilih percakapan',
        'TO START MESSAGING': 'untuk mulai mengobrol', 'NO MESSAGES YET': 'Belum ada pesan', 'SAY SOMETHING': 'Ayo mulai ngobrol',
        'IMAGE READY TO SEND': 'Gambar siap dikirim', 'SEARCH ON MESSAGES': 'Cari di pesan', 'STATUS': 'Status',
        'BELUM ADA VIDEO': 'Belum ada video'
    };

    var KEEP = { 'DM': 1, 'ID': 1, 'OK': 1, 'URL': 1, 'QR': 1, 'PIN': 1, 'GIF': 1, 'HD': 1, 'AI': 1, 'FAQ': 1, 'PWA': 1, 'RGB': 1 };

    /* isi buatan pengguna: jangan disentuh */
    var SKIP = [
        'script', 'style', 'noscript', 'textarea', 'input', '[contenteditable]', 'code', 'pre',
        '.post-content', '.post-caption', '.caption', '.mc-text', '.mc-body', '.comment-text', '.cm-text',
        '.msg-bubble', '.msg-text', '.bubble', '.message-text', '.reply-preview', '.pv-bio', '.bio', '.pv-about dd',
        '.story-text', '.mood-text', '.username', '.uname', '[data-user-content]', '#msg-input', '.link-preview'
    ].join(',');

    /* elemen "chrome" (label UI): di sini teks HURUF BESAR lain juga dijadikan huruf biasa */
    var CHROME = [
        '.mu-tx', '.mu-btn', '.mu-status', '.mu-tag', '.snav-tx', '.sidebar-title', '.lbl', '.mx-label', '.mx-btn', '.pv-tx', '.pv-sys',
        '.y2k-modal-btn', '.y2k-modal-header', '.search-title', '.search-chip', '.upload-text', '.em-head', '.em-sm', '.bbc-head-title',
        '.dm-list-header-label', '.dm-new-label', '.no-chat-text', '.empty-state', '.dm-empty', '.send-btn', '.search-toggle-btn',
        '.back-btn-desktop', '.bbc-post-btn', '.stats-section-title', '.unsend-title', '.img-preview-label', '.mood-picker-header',
        '.row .name', '.label', '.pv-label', '.vd-tab', '.messages-channel-label', '.chat-status', '.mini-data', '.mu-count'
    ].join(',');

    function isUpper(s) { return /[A-Z]/.test(s) && !/[a-z]/.test(s); }

    function sentence(s) {
        var low = s.toLowerCase().replace(/[a-z0-9]+/g, function (w) { return KEEP[w.toUpperCase()] ? w.toUpperCase() : w; });
        return low.charAt(0).toUpperCase() + low.slice(1);
    }

    /* "Ganti PASSWORD (opsional)" -> huruf kapital berlebih diturunkan, kata biasa dibiarkan */
    function softenMixed(s) {
        var out = s.replace(/\b[A-Z][A-Z0-9]{2,}\b/g, function (w) { return KEEP[w] ? w : w.toLowerCase(); });
        return out.charAt(0).toUpperCase() + out.slice(1);
    }

    /* normalisasi: buang [ ], nomor [005], awalan "//" / ">", akhiran "_" , spasi ganda */
    function normalize(raw) {
        var s = String(raw).replace(/\u00a0/g, ' ').trim();
        var changed = false;
        function sub(re, to) { var n = s.replace(re, to); if (n !== s) { changed = true; s = n; } }
        sub(/^\[\s*\d{1,3}\s*\]\s*/, '');
        sub(/^\[\s*/, '');
        sub(/\s*\]$/, '');
        sub(/^(\/\/|&gt;|>)\s*/, '');
        sub(/\s*\]\s*[\u2014-]\s*/, ' ');     // "[ SECURE_CHANNEL ] — XYZ" -> "SECURE_CHANNEL XYZ"
        sub(/_+/g, ' ');
        s = s.replace(/\s{2,}/g, ' ').trim();
        return { s: s, marked: changed };
    }

    var AGO = { M: 'mnt', H: 'jam', D: 'hari' };

    /* kembalikan teks bersih, atau null kalau tidak perlu diubah. chrome=true bila elemen termasuk label UI. */
    function clean(raw, chrome) {
        if (raw == null) return null;
        var text = String(raw);
        var trimmed = text.trim();
        if (!trimmed || trimmed.length > 80) return null;
        var lead = text.slice(0, text.indexOf(trimmed)), tail = text.slice(text.indexOf(trimmed) + trimmed.length);
        var n = normalize(trimmed), s = n.s, marked = n.marked;
        var colon = /:\s*(\.{3}|…)?$/.test(s), dots = /\.{3}$|…$/.test(s);
        var key = s.replace(/\s*(\.{3}|…)$/, '').replace(/:/g, '').replace(/\s{2,}/g, ' ').trim().toUpperCase();
        var out = null, m;

        if (Object.prototype.hasOwnProperty.call(DICT, key) && (marked || isUpper(s.replace(/:|\.{3}|…/g, '')))) {
            out = DICT[key];
            if (out && colon) out += ':';
            if (out && dots) out += (colon ? ' …' : '…');
        } else if ((m = /^LOAD MORE(.*)$/.exec(key))) {
            out = 'Muat lainnya' + (m[1] ? m[1].toLowerCase() : '');
        } else if ((m = /^OFFLINE (\d+)([MHD]) AGO$/.exec(key))) {
            out = 'Offline ' + m[1] + ' ' + AGO[m[2]] + ' lalu';
        } else if ((m = /^STATUS:\s*(.*)$/i.exec(s))) {
            out = 'Status: ' + (m[1] ? sentence(m[1].replace(/^(\.{3})$/, '…')) : '…');
        } else if ((m = /^MAKS (\d+)$/.exec(key))) {
            out = 'Maks ' + m[1];
        } else if (!marked && /^(@|\/)/.test(s)) {
            out = null;
        } else if (marked && /^@/.test(s)) {
            out = s;
        } else if (marked || chrome) {
            if (isUpper(s) && (marked || (s.replace(/[^A-Za-z]/g, '').length >= 4))) out = sentence(s);
            else if (marked && /[a-z]/.test(s)) out = softenMixed(s);
            else if (marked) out = s;
        }
        if (out == null || out === trimmed) return null;
        return lead + out + tail;
    }

    /* ===== bagian browser ===== */
    var ATTRS = ['placeholder', 'title', 'aria-label'];
    var orig = new WeakMap();        // node teks -> {from, to}
    var origAttr = new WeakMap();    // elemen -> {attr: {from,to}}
    var tracked = new Set();
    var observer = null, active = false;

    function isModern() { return document.documentElement.getAttribute('data-ui') === 'modern'; }
    function skipped(el) { try { return !el || !!el.closest(SKIP); } catch (e) { return true; } }
    function inChrome(el) { try { return !!el.closest(CHROME); } catch (e) { return false; } }

    function doText(node) {
        var el = node.parentElement;
        if (!el || skipped(el)) return;
        var cur = node.nodeValue, rec = orig.get(node);
        if (rec && rec.to === cur) return;           // sudah bersih
        var res = clean(cur, inChrome(el));
        if (res == null) { if (rec) orig.delete(node); return; }
        orig.set(node, { from: cur, to: res });
        tracked.add(node);
        node.nodeValue = res;
    }

    function doAttrs(el) {
        if (skipped(el)) return;
        var rec = origAttr.get(el) || {}, touched = false;
        ATTRS.forEach(function (a) {
            if (!el.hasAttribute(a)) return;
            var cur = el.getAttribute(a);
            if (rec[a] && rec[a].to === cur) return;
            var res = clean(cur, false);
            if (res == null || res === '') { delete rec[a]; return; }
            rec[a] = { from: cur, to: res }; touched = true;
            el.setAttribute(a, res);
        });
        if (touched) { origAttr.set(el, rec); tracked.add(el); }
    }

    function scan(rootEl) {
        if (!rootEl) return;
        if (rootEl.nodeType === 3) { doText(rootEl); return; }
        if (rootEl.nodeType !== 1) return;
        var w = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, null), n;
        while ((n = w.nextNode())) doText(n);
        if (rootEl.querySelectorAll) {
            doAttrs(rootEl);
            var els = rootEl.querySelectorAll('[placeholder],[title],[aria-label]');
            for (var i = 0; i < els.length; i++) doAttrs(els[i]);
        }
    }

    function restore() {
        tracked.forEach(function (x) {
            if (x.nodeType === 3) {
                var r = orig.get(x);
                if (r && x.nodeValue === r.to) x.nodeValue = r.from;
                orig.delete(x);
            } else {
                var rec = origAttr.get(x) || {};
                Object.keys(rec).forEach(function (a) { if (x.getAttribute(a) === rec[a].to) x.setAttribute(a, rec[a].from); });
                origAttr.delete(x);
            }
        });
        tracked.clear();
    }

    function onMutations(list) {
        if (!active) return;
        for (var i = 0; i < list.length; i++) {
            var m = list[i];
            if (m.type === 'characterData') doText(m.target);
            else if (m.type === 'attributes') doAttrs(m.target);
            else for (var j = 0; j < m.addedNodes.length; j++) scan(m.addedNodes[j]);
        }
        if (tracked.size > 4000) tracked.forEach(function (x) { if (!x.isConnected) tracked.delete(x); });
    }

    function sync() {
        var want = isModern();
        if (want && !active) {
            active = true;
            scan(document.body);
            if (!observer) observer = new MutationObserver(onMutations);
            observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
        } else if (!want && active) {
            active = false;
            if (observer) observer.disconnect();
            restore();
        }
    }

    function start() {
        if (typeof document === 'undefined') return;
        function go() {
            sync();
            // pindah gaya (Pengaturan, tab lain) -> html[data-ui] berubah
            new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['data-ui'] });
        }
        if (document.body) go(); else document.addEventListener('DOMContentLoaded', go);
    }

    return { clean: clean, normalize: normalize, DICT: DICT, start: start, _sync: sync };
});
