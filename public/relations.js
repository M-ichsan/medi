/* =================================================
   LABEL HUBUNGAN — client (window.MediRelations)
   - mountProfile({user, me, isOwn}) : isi baris "// HUBUNGAN" di profil + tombol [ HUBUNGAN ] untuk teman
   - renderManage(box)               : kelola di Settings (permintaan masuk, aktif, keluar, siapa yang boleh melihat)
   - openDialog(user)                : ajukan / jawab / putuskan hubungan dengan satu teman
   Semua teks dari server di-escape. Server yang memutuskan aturan (hanya teman, dua arah, 1 pasangan, dst).
   ================================================= */
(function () {
    'use strict';
    if (window.MediRelations) return;

    var VERB = { dekat: 'orang dekat', bro: 'bro', pasangan: 'pasangan' };
    var DESC = {
        dekat: 'Teman yang paling kamu percaya.',
        bro: 'Sahabat seperjuangan.',
        pasangan: 'Satu pasangan aktif per orang.',
        custom: 'Namai sendiri, pilih ikonmu.'
    };
    // Ikon digambar kode (garis, ikut warna teks => tetap hitam-putih). Id harus sama dengan ICON_IDS di lib/relations.js (ada tesnya).
    var ICONS = {
        heart: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
        star: '<path d="M12 3l2.8 6 6.2.6-4.7 4.3 1.4 6.1-5.7-3.1-5.7 3.1 1.4-6.1L3 9.6 9.2 9z"/>',
        bolt: '<path d="M13 2L5 14h6l-1 8 8-12h-6z"/>',
        skull: '<path d="M12 3a8 8 0 0 0-5 14v3h10v-3a8 8 0 0 0-5-14z"/><circle cx="9" cy="11" r="1.6"/><circle cx="15" cy="11" r="1.6"/><path d="M10 20v-2M14 20v-2"/>',
        crown: '<path d="M3 18L5 7l4.5 5L12 5l2.5 7L19 7l2 11z"/>',
        flame: '<path d="M12 3c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-10z"/>',
        moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z"/>',
        sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
        eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
        key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/>',
        lock: '<rect x="5" y="11" width="14" height="10"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
        link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
        music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
        game: '<rect x="2" y="8" width="20" height="10" rx="4"/><path d="M7 13h4M9 11v4M16 12h.01M18 14h.01"/>',
        ghost: '<path d="M5 21V11a7 7 0 0 1 14 0v10l-3.5-2.5L12 21l-3.5-2.5z"/><path d="M9.5 11h.01M14.5 11h.01"/>',
        diamond: '<path d="M12 3l9 7-9 11L3 10z"/><path d="M3 10h18"/>',
        anchor: '<circle cx="12" cy="5" r="2"/><path d="M12 7v14M5 14a7 7 0 0 0 14 0M8 12H4M20 12h-4"/>',
        rocket: '<path d="M12 2c3 2 5 6 5 10l-2 3H9l-2-3c0-4 2-8 5-10z"/><circle cx="12" cy="9" r="1.5"/><path d="M9 15l-3 4M15 15l3 4M12 15v5"/>',
        coffee: '<path d="M4 8h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M16 10h2a2 2 0 0 1 0 4h-2M7 3v2M11 3v2"/>',
        book: '<path d="M5 4h14v15H7a2 2 0 0 0-2 2zM5 19V4"/>',
        paw: '<circle cx="7" cy="10" r="1.8"/><circle cx="11" cy="6" r="1.8"/><circle cx="15" cy="6" r="1.8"/><circle cx="19" cy="10" r="1.8"/><path d="M12 12c-3 0-5 3-5 5a2.5 2.5 0 0 0 3 2c1-.5 3-.5 4 0a2.5 2.5 0 0 0 3-2c0-2-2-5-5-5z"/>',
        target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
        rings: '<circle cx="9" cy="12" r="6"/><circle cx="15" cy="12" r="6"/>',
        smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14a4 4 0 0 0 8 0M9 9.5h.01M15 9.5h.01"/>'
    };
    var ICON_ORDER = ['heart', 'star', 'bolt', 'skull', 'crown', 'flame', 'moon', 'sun', 'eye', 'key', 'lock', 'link', 'music', 'game', 'ghost', 'diamond', 'anchor', 'rocket', 'coffee', 'book', 'paw', 'target', 'rings', 'smile'];
    var TYPE_ICON = { dekat: 'star', bro: 'link', pasangan: 'heart', custom: 'smile' };
    function ico(id, size) {
        var g = Object.prototype.hasOwnProperty.call(ICONS, id) ? ICONS[id] : ICONS.smile, n = size || 16;
        return '<svg class="rl-ico" viewBox="0 0 24 24" width="' + n + '" height="' + n + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + g + '</svg>';
    }
    function iconOf(m) { return m && m.icon ? m.icon : TYPE_ICON[m && m.type] || 'smile'; }
    function lead(m, size) { return '<span class="rl-ci">' + ico(iconOf(m), size) + '</span><b>' + esc(m.label) + '</b>'; }

    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function $(id) { return document.getElementById(id); }
    function href(u) { return '/profile.html?user=' + encodeURIComponent(u); }
    function when(d) { var t = new Date(d); return isNaN(t) ? '' : t.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }); }
    function api(method, url, body) {
        var o = { method: method, credentials: 'same-origin', headers: {} };
        if (body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
        return fetch(url, o).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || 'Terjadi kesalahan.'); e.status = r.status; throw e; } return j; });
        });
    }
    function toast(msg) { try { window.alert(msg); } catch (e) {} }   // toast.js mengubah alert jadi toast

    // tombol dua langkah: klik pertama "YAKIN?", klik kedua menjalankan (reset otomatis 4 dtk)
    function twoStep(btn, label, fn) {
        var t = 0, armed = false, orig = btn.textContent;
        btn.addEventListener('click', function () {
            if (!armed) { armed = true; btn.textContent = label; t = setTimeout(function () { armed = false; btn.textContent = orig; }, 4000); return; }
            clearTimeout(t); armed = false; btn.textContent = orig; fn();
        });
    }

    // ---------------- profil ----------------
    var P = null;   // { user, me, isOwn }
    function chip(i) {
        return '<a class="rl-chip t-' + esc(i.type) + '" href="' + href(i.with) + '" title="@' + esc(i.with) + ' · sejak ' + esc(when(i.since)) + '">' + lead(i, 14) + '<span>@' + esc(i.with) + '</span></a>';
    }
    function mountProfile(o) {
        P = o; var row = $('pv-rel-row'), dd = $('pv-rel'), btn = $('btn-relation');
        if (!row || !dd) return;
        api('GET', '/api/relations/of/' + encodeURIComponent(o.user)).then(function (d) {
            var items = Array.isArray(d.items) ? d.items : [];
            if (o.isOwn) {
                row.hidden = false;
                dd.innerHTML = (items.length ? '<div class="rl-chips">' + items.map(chip).join('') + '</div>' : '<span class="muted">Belum ada.</span>') +
                    ' <a class="rl-manage" href="/settings.html#sec-hubungan">KELOLA ▸</a>';
            } else if (!d.hidden && items.length) {
                row.hidden = false; dd.innerHTML = '<div class="rl-chips">' + items.map(chip).join('') + '</div>';
            } else row.hidden = true;
            var pend0 = (d.mine || []).filter(function (m) { return m.status === 'pending' && m.direction === 'in'; }).length;
            MediRelations.state = { can: !!d.canRequest, pending: pend0 };
            try { window.dispatchEvent(new CustomEvent('medi:relation-state', { detail: MediRelations.state })); } catch (_) {}
            if (btn && !o.isOwn && d.canRequest) {
                btn.style.display = '';
                var pend = (d.mine || []).filter(function (m) { return m.status === 'pending' && m.direction === 'in'; }).length;
                btn.textContent = pend ? '[ HUBUNGAN · 1 PERMINTAAN ]' : '[ HUBUNGAN ]';
                btn.onclick = function () { openDialog(o.user); };
            }
        }).catch(function () { row.hidden = true; });
    }

    // ---------------- dialog ----------------
    function openDialog(user) {
        if (document.querySelector('.rl-ov')) return;
        var prev = document.activeElement;
        var ov = document.createElement('div'); ov.className = 'rl-ov';
        ov.innerHTML = '<div class="rl-dlg" role="dialog" aria-modal="true" aria-label="Hubungan dengan @' + esc(user) + '"><div class="rl-dh"><b>[ HUBUNGAN · @' + esc(user) + ' ]</b><button type="button" class="rl-x" aria-label="Tutup">✕</button></div><div class="rl-body"><div class="rl-msg">Memuat…</div></div></div>';
        document.body.appendChild(ov); document.documentElement.classList.add('rl-lock');
        var dlg = ov.firstChild, body = dlg.querySelector('.rl-body');
        function close() { document.removeEventListener('keydown', onKey, true); ov.remove(); document.documentElement.classList.remove('rl-lock'); try { prev && prev.focus && prev.focus(); } catch (e) {} if (P) mountProfile(P); }
        function onKey(e) {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
            if (e.key !== 'Tab') return;
            var f = Array.prototype.filter.call(dlg.querySelectorAll('button:not(:disabled),input:not(:disabled)'), function (x) { return x.offsetParent !== null || x.type === 'radio'; }); if (!f.length) return;
            var a = f[0], z = f[f.length - 1];
            if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
        }
        document.addEventListener('keydown', onKey, true);
        ov.addEventListener('mousedown', function (e) { if (e.target === ov) close(); });
        dlg.querySelector('.rl-x').addEventListener('click', close);

        function load() {
            api('GET', '/api/relations/of/' + encodeURIComponent(user)).then(render).catch(function (e) { body.innerHTML = '<div class="rl-msg">' + esc(e.message) + '</div>'; });
        }
        function act(p, msg) {
            body.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
            return p.then(function (r) { if (msg) toast(typeof msg === 'function' ? msg(r) : msg); load(); }).catch(function (e) { toast(e.message); load(); });
        }
        function render(d) {
            var mine = d.mine || [], used = {};
            mine.forEach(function (m) { used[m.type] = true; });
            var html = '';
            if (mine.length) {
                html += '<div class="rl-sec">SAAT INI</div>' + mine.map(function (m) {
                    var ld = lead(m, 15);
                    if (m.status === 'accepted') return '<div class="rl-it">' + ld + '<span class="rl-sub">sejak ' + esc(when(m.since)) + '</span><button type="button" class="rl-b alt" data-a="del" data-id="' + esc(m.id) + '">PUTUSKAN</button></div>';
                    if (m.direction === 'out') return '<div class="rl-it">' + ld + '<span class="rl-sub">menunggu jawabannya</span><button type="button" class="rl-b alt" data-a="del" data-id="' + esc(m.id) + '">BATALKAN</button></div>';
                    var ann = m.announce ? '<label class="rl-chk sm"><input type="checkbox" class="rl-ann-chk"><span>Setuju diumumkan lewat postingan</span></label>' : '';
                    return '<div class="rl-it in">' + ld + '<span class="rl-sub">dia mengajakmu</span>' + ann + '<button type="button" class="rl-b" data-a="acc" data-id="' + esc(m.id) + '">TERIMA</button><button type="button" class="rl-b alt" data-a="dec" data-id="' + esc(m.id) + '">TOLAK</button></div>';
                }).join('');
            }
            var free = (d.types || []).filter(function (t) { return !used[t.id]; });
            if (free.length) {
                html += '<div class="rl-sec">AJAK JADI…</div><div class="rl-types" role="radiogroup" aria-label="Jenis hubungan">' + free.map(function (t, i) {
                    return '<label class="rl-type"><input type="radio" name="rl-t" value="' + esc(t.id) + '"' + (i === 0 ? ' checked' : '') + '><span class="rl-ci">' + ico(t.icon || TYPE_ICON[t.id], 18) + '</span><span class="rl-tx"><b>' + esc(t.label) + '</b><small>' + esc(DESC[t.id] || '') + '</small></span></label>';
                }).join('') + '</div>' +
                    (free.some(function (t) { return t.id === 'custom'; }) ?
                        '<div class="rl-cust" hidden><label class="rl-lbl" for="rl-cl">NAMA HUBUNGAN</label><input type="text" id="rl-cl" class="rl-in" maxlength="24" autocomplete="off" spellcheck="false" placeholder="mis. partner in crime">' +
                        '<div class="rl-lbl">PILIH IKON</div><div class="rl-icons" role="radiogroup" aria-label="Ikon">' + ICON_ORDER.map(function (id, k) {
                            return '<label class="rl-ic" title="' + esc(id) + '"><input type="radio" name="rl-ic" value="' + id + '"' + (k === 1 ? ' checked' : '') + ' aria-label="' + esc(id) + '">' + ico(id, 22) + '</label>';
                        }).join('') + '</div><div class="rl-prev" aria-live="polite"></div></div>' : '') +
                    '<label class="rl-chk"><input type="checkbox" id="rl-ann"><span>Umumkan lewat postingan kalau diterima <small>(hanya jika dia juga setuju)</small></span></label>' +
                    '<div class="rl-note">Dia harus menerima dulu. Permintaan hilang sendiri setelah 30 hari kalau tidak dijawab.</div>' +
                    '<button type="button" class="rl-b pri" data-a="send">KIRIM PERMINTAAN</button>';
            } else if (!mine.length) html = '<div class="rl-msg">Tidak ada pilihan.</div>';
            body.innerHTML = html;
            var cust = body.querySelector('.rl-cust');
            function curIcon() { var c = body.querySelector('input[name="rl-ic"]:checked'); return c ? c.value : 'star'; }
            function preview() {
                var p = body.querySelector('.rl-prev'), v = $('rl-cl'); if (!p || !v) return;
                var t = v.value.replace(/\s+/g, ' ').trim();
                p.innerHTML = t ? '<span class="rl-chip t-custom">' + lead({ type: 'custom', icon: curIcon(), label: t.toLocaleUpperCase('id-ID') }, 14) + '<span>@' + esc(user) + '</span></span>' : '<span class="rl-note">Pratinjau muncul di sini.</span>';
            }
            if (cust) {
                var sync = function () { var s2 = body.querySelector('input[name="rl-t"]:checked'); cust.hidden = !(s2 && s2.value === 'custom'); if (!cust.hidden) preview(); };
                body.querySelectorAll('input[name="rl-t"]').forEach(function (r) { r.addEventListener('change', sync); });
                body.querySelectorAll('input[name="rl-ic"]').forEach(function (r) { r.addEventListener('change', preview); });
                $('rl-cl').addEventListener('input', preview);
                sync();
            }
            body.querySelectorAll('button[data-a]').forEach(function (b) {
                var a = b.getAttribute('data-a'), id = b.getAttribute('data-id');
                if (a === 'send') b.addEventListener('click', function () {
                    var sel = body.querySelector('input[name="rl-t"]:checked'); if (!sel) return;
                    var req = { to: user, type: sel.value, announce: Boolean($('rl-ann') && $('rl-ann').checked) };
                    if (sel.value === 'custom') {
                        var nm = $('rl-cl').value.replace(/\s+/g, ' ').trim();
                        if (nm.length < 2) { toast('Isi nama hubungan dulu (2–24 huruf).'); $('rl-cl').focus(); return; }
                        req.label = nm; req.icon = curIcon();
                    }
                    act(api('POST', '/api/relations/request', req), 'Permintaan terkirim.');
                });
                else if (a === 'del') twoStep(b, 'YAKIN?', function () { act(api('DELETE', '/api/relations/' + encodeURIComponent(id)), 'Dihapus.'); });
                else if (a === 'dec') b.addEventListener('click', function () { act(api('POST', '/api/relations/' + encodeURIComponent(id) + '/decline'), 'Ditolak.'); });
                else if (a === 'acc') b.addEventListener('click', function () {
                    var chk = b.closest('.rl-it').querySelector('.rl-ann-chk');
                    act(api('POST', '/api/relations/' + encodeURIComponent(id) + '/accept', { announce: Boolean(chk && chk.checked) }), function (r) { return r && r.announced ? 'Diterima & diumumkan.' : 'Diterima.'; });
                });
            });
        }
        load();
        var f0 = dlg.querySelector('.rl-x'); if (f0) f0.focus();
    }

    // ---------------- kelola (Settings) ----------------
    function renderManage(box, countEl) {
        if (!box) return;
        function load() {
            api('GET', '/api/relations/mine').then(render).catch(function (e) { box.innerHTML = '<div class="rl-msg">' + esc(e.message) + '</div>'; });
        }
        function act(p, msg) { return p.then(function (r) { if (msg) toast(typeof msg === 'function' ? msg(r) : msg); load(); }).catch(function (e) { toast(e.message); load(); }); }
        function render(d) {
            var vis = d.visibility;
            if (countEl) countEl.textContent = d.incoming.length ? d.incoming.length + ' PERMINTAAN' : (d.accepted.length ? String(d.accepted.length) : '');
            var h = '<div class="row"><div class="txt"><div class="name">SIAPA BISA LIHAT HUBUNGANMU</div><div class="desc">Label hubungan tampil di profilmu. Kamu sendiri selalu bisa melihatnya.</div></div>' +
                '<select id="rl-vis" aria-label="Siapa bisa lihat hubunganmu"><option value="everyone"' + (vis === 'everyone' ? ' selected' : '') + '>Semua orang</option><option value="friends"' + (vis === 'friends' ? ' selected' : '') + '>Teman saja</option><option value="me"' + (vis === 'me' ? ' selected' : '') + '>Hanya aku</option></select></div>';
            if (d.incoming.length) {
                h += '<div class="rl-sec">PERMINTAAN MASUK</div>' + d.incoming.map(function (r) {
                    var ann = r.announce ? '<label class="rl-chk sm"><input type="checkbox" class="rl-ann-chk"><span>Setuju diumumkan lewat postingan</span></label>' : '';
                    return '<div class="rl-it in"><div class="rl-who"><a href="' + href(r.with) + '">@' + esc(r.with) + '</a> ingin jadi ' + lead(r, 14) + ' denganmu</div>' + ann +
                        '<div class="rl-acts"><button type="button" class="rl-b" data-a="acc" data-id="' + esc(r.id) + '">TERIMA</button><button type="button" class="rl-b alt" data-a="dec" data-id="' + esc(r.id) + '">TOLAK</button></div></div>';
                }).join('');
            }
            h += '<div class="rl-sec">HUBUNGAN AKTIF</div>' + (d.accepted.length ? d.accepted.map(function (r) {
                return '<div class="rl-it"><div class="rl-who">' + lead(r, 14) + ' · <a href="' + href(r.with) + '">@' + esc(r.with) + '</a><span class="rl-sub">sejak ' + esc(when(r.since)) + '</span></div><div class="rl-acts"><button type="button" class="rl-b alt" data-a="del" data-id="' + esc(r.id) + '">PUTUSKAN</button></div></div>';
            }).join('') : '<div class="rl-msg">Belum ada. Buka profil temanmu lalu tekan [ HUBUNGAN ].</div>');
            if (d.outgoing.length) {
                h += '<div class="rl-sec">MENUNGGU JAWABAN</div>' + d.outgoing.map(function (r) {
                    return '<div class="rl-it"><div class="rl-who">' + lead(r, 14) + ' · <a href="' + href(r.with) + '">@' + esc(r.with) + '</a><span class="rl-sub">belum dijawab</span></div><div class="rl-acts"><button type="button" class="rl-b alt" data-a="del" data-id="' + esc(r.id) + '">BATALKAN</button></div></div>';
                }).join('');
            }
            box.innerHTML = h;
            var sel = $('rl-vis');
            if (sel) sel.addEventListener('change', function () { act(api('PUT', '/api/relations/visibility', { value: sel.value }), 'Tersimpan.'); });
            box.querySelectorAll('button[data-a]').forEach(function (b) {
                var a = b.getAttribute('data-a'), id = b.getAttribute('data-id');
                if (a === 'del') twoStep(b, 'YAKIN?', function () { act(api('DELETE', '/api/relations/' + encodeURIComponent(id)), 'Dihapus.'); });
                else if (a === 'dec') b.addEventListener('click', function () { act(api('POST', '/api/relations/' + encodeURIComponent(id) + '/decline'), 'Ditolak.'); });
                else if (a === 'acc') b.addEventListener('click', function () {
                    var chk = b.closest('.rl-it').querySelector('.rl-ann-chk');
                    act(api('POST', '/api/relations/' + encodeURIComponent(id) + '/accept', { announce: Boolean(chk && chk.checked) }), function (r) { return r && r.announced ? 'Diterima & diumumkan.' : 'Diterima.'; });
                });
            });
        }
        load();
    }

    window.MediRelations = { mountProfile: mountProfile, renderManage: renderManage, openDialog: openDialog };
})();
