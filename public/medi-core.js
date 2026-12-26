/* =================================================
   MEDI CORE — dipasang di semua halaman setelah login.
   - Kalau sesi login habis / tidak valid (server balas 401 AUTH_REQUIRED) -> otomatis ke halaman login.
   - Menyediakan mediLogout() dan mediEscape() (escape HTML) untuk dipakai halaman.
   ================================================= */
(function () {
    'use strict';

    var redirecting = false;
    function goLogin(restrictedMsg) {
        if (redirecting) return;
        redirecting = true;
        try { localStorage.removeItem('loggedInUser'); } catch (_) {}
        if (restrictedMsg) { try { sessionStorage.setItem('mediRestricted', String(restrictedMsg).slice(0, 300)); } catch (_) {} }
        location.href = restrictedMsg ? '/index.html?restricted=1' : '/index.html?expired=1';
    }

    // ---- fetch: deteksi sesi habis ----
    var realFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
        return realFetch(input, init).then(function (res) {
            if (res.status === 401) {
                // 401 juga dipakai untuk "password salah"; hanya AUTH_REQUIRED yang berarti sesi habis
                res.clone().json().then(function (d) {
                    if (d && d.code === 'AUTH_REQUIRED') goLogin();
                }).catch(function () {});
            }
            if (res.status === 403) {
                // akun ditangguhkan / diblokir admin saat sedang login
                res.clone().json().then(function (d) {
                    if (d && d.code === 'ACCOUNT_RESTRICTED') goLogin(d.error || 'Akunmu sedang dibatasi.');
                }).catch(function () {});
            }
            return res;
        });
    };

    // ---- socket.io: ditolak karena belum login ----
    if (typeof window.io === 'function') {
        var realIo = window.io;
        var wrapped = function () {
            var socket = realIo.apply(this, arguments);
            socket.on('connect_error', function (err) {
                if (err && err.message === 'AUTH_REQUIRED') goLogin();
            });
            return socket;
        };
        Object.keys(realIo).forEach(function (k) { wrapped[k] = realIo[k]; });
        window.io = wrapped;
    }

    // ---- logout ----
    window.mediLogout = function () {
        // lepas notifikasi push perangkat ini dari akun dulu (butuh sesi), baru keluar
        return Promise.resolve(window.mediPushDetach ? window.mediPushDetach() : null).catch(function () {}).then(function () { return realFetch('/api/logout', { method: 'POST' }); })
            .catch(function () {})
            .then(function () {
                try { localStorage.removeItem('loggedInUser'); } catch (_) {}
                location.href = '/index.html';
            });
    };

    // Log out dengan konfirmasi (dipakai tombol LOG OUT di Settings & Profil)
    window.mediLogoutConfirm = function () {
        return window.mediConfirm({ title: 'LOG OUT', text: 'Yakin mau log out dari perangkat ini?', ok: 'LOG OUT' }).then(function (yes) {
            if (yes) return window.mediLogout();
        });
    };

    // ---- escape HTML (wajib dipakai untuk teks buatan user yang dimasukkan lewat innerHTML) ----
    window.mediEscape = function (value) {
        return String(value === null || value === undefined ? '' : value)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    };


    // ---- escape untuk teks yang diselipkan ke DALAM string JavaScript di atribut HTML (onclick="f('...')") ----
    // Tiap karakter berbahaya diganti urutan \uXXXX, jadi tidak bisa keluar dari string maupun atribut.
    window.mediJs = function (value) {
        return String(value === null || value === undefined ? '' : value)
            .replace(/[\\'"`<>&$\n\r\u2028\u2029]/g, function (c) {
                return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
            });
    };

    // ---- dialog kecil bersama (tema Y2K) ----
    function overlay(innerNode) {
        var wrap = document.createElement('div');
        wrap.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.82);display:flex;align-items:center;justify-content:center;padding:16px;font-family:VT323,monospace';
        var box = document.createElement('div');
        box.style.cssText = 'width:420px;max-width:100%;max-height:92vh;overflow:auto;background:var(--ms-gbg-e8e8e8,#e8e8e8);border:3px solid var(--ms-line,#111);padding:20px;color:var(--ms-ink,#111);font-size:1.3rem;line-height:1.15';
        box.appendChild(innerNode);
        wrap.appendChild(box);
        document.body.appendChild(wrap);
        return wrap;
    }
    function button(label, primary) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.style.cssText = 'flex:1;min-width:110px;padding:10px;border:2px solid var(--ms-line,#111);cursor:pointer;font-family:VT323,monospace;font-size:1.2rem;background:' + (primary ? '#111' : '#f6f6f6') + ';color:' + (primary ? '#fff' : '#111');
        return b;
    }

    // Minta password lewat kolom tersembunyi. Resolve: string password, atau null kalau dibatalkan.
    window.mediAskPassword = function (message) {
        return new Promise(function (resolve) {
            var c = document.createElement('div');
            var p = document.createElement('p'); p.textContent = message; p.style.marginBottom = '10px';
            var input = document.createElement('input');
            input.type = 'password'; input.autocomplete = 'current-password';
            input.style.cssText = 'width:100%;padding:10px;font-family:VT323,monospace;font-size:1.3rem;border:2px solid var(--ms-line,#111);box-sizing:border-box';
            var row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;margin-top:12px';
            var cancel = button('BATAL', false), ok = button('LANJUT', true);
            row.appendChild(cancel); row.appendChild(ok);
            c.appendChild(p); c.appendChild(input); c.appendChild(row);
            var wrap = overlay(c);
            function done(v) { wrap.remove(); resolve(v); }
            cancel.onclick = function () { done(null); };
            ok.onclick = function () { done(input.value || null); };
            input.onkeydown = function (e) { if (e.key === 'Enter') ok.onclick(); };
            input.focus();
        });
    };

    // Dialog konfirmasi bertema (pengganti confirm() bawaan browser).
    // opts: { title, text, ok, cancel, danger }. Resolve: true kalau dikonfirmasi, false kalau dibatalkan (tombol BATAL, Esc, atau klik di luar).
    // Fokus awal ada di BATAL supaya Enter tidak sengaja mengonfirmasi tindakan berbahaya.
    window.mediConfirm = function (opts) {
        opts = opts || {};
        return new Promise(function (resolve) {
            var c = document.createElement('div');
            c.setAttribute('role', 'alertdialog');
            var h = document.createElement('div');
            h.textContent = '[ ' + (opts.title || 'KONFIRMASI') + ' ]';
            h.style.cssText = 'font-family:Orbitron,sans-serif;font-size:.85rem;letter-spacing:2px;margin-bottom:10px;padding-bottom:8px;border-bottom:1px dashed var(--ms-gb-777777,#777)';
            var p = document.createElement('p'); p.textContent = opts.text || 'Yakin?'; p.style.marginBottom = '14px';
            var row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
            var cancel = button(opts.cancel || 'BATAL', false), ok = button(opts.ok || 'YA, LANJUT', true);
            if (opts.danger) { ok.style.background = '#d62828'; ok.style.borderColor = '#d62828'; }
            row.appendChild(cancel); row.appendChild(ok);
            c.appendChild(h); c.appendChild(p); c.appendChild(row);
            var wrap = overlay(c);
            function done(v) { document.removeEventListener('keydown', onKey, true); wrap.remove(); resolve(v); }
            function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); done(false); } }
            document.addEventListener('keydown', onKey, true);
            wrap.addEventListener('mousedown', function (e) { if (e.target === wrap) done(false); });
            cancel.onclick = function () { done(false); };
            ok.onclick = function () { done(true); };
            cancel.focus();
        });
    };

    // Dialog LAPOR (akun / pesan). opts: { title, text, url }  -> POST url { reason, note }.
    // Resolve true kalau laporan terkirim. Pesan hasil ditampilkan lewat alert() (toast).
    var REPORT_REASONS = [
        ['spam', 'Spam'], ['pelecehan', 'Pelecehan / perundungan'], ['konten_dewasa', 'Konten dewasa'],
        ['penipuan', 'Penipuan / scam'], ['menyamar', 'Menyamar jadi orang lain'], ['lainnya', 'Lainnya']
    ];
    window.mediReport = function (opts) {
        opts = opts || {};
        return new Promise(function (resolve) {
            var c = document.createElement('div');
            var h = document.createElement('div');
            h.textContent = '[ ' + (opts.title || 'LAPOR') + ' ]';
            h.style.cssText = 'font-family:Orbitron,sans-serif;font-size:.85rem;letter-spacing:2px;margin-bottom:10px;padding-bottom:8px;border-bottom:1px dashed var(--ms-gb-777777,#777)';
            var p = document.createElement('p'); p.textContent = opts.text || 'Pilih alasan laporan:'; p.style.marginBottom = '10px';
            var list = document.createElement('div'); list.style.cssText = 'display:grid;gap:6px';
            var chosen = '';
            var btns = REPORT_REASONS.map(function (r) {
                var b = document.createElement('button'); b.type = 'button'; b.textContent = r[1]; b.setAttribute('aria-pressed', 'false');
                b.style.cssText = 'text-align:left;padding:8px 10px;border:2px solid var(--ms-line,#111);cursor:pointer;font-family:VT323,monospace;font-size:1.15rem;background:var(--ms-gbg-f6f6f6,#f6f6f6);color:var(--ms-ink,#111)';
                b.onclick = function () {
                    chosen = r[0];
                    btns.forEach(function (x) { var on = x === b; x.setAttribute('aria-pressed', on ? 'true' : 'false'); x.style.background = on ? '#111' : 'var(--ms-gbg-f6f6f6,#f6f6f6)'; x.style.color = on ? '#fff' : 'var(--ms-ink,#111)'; });
                    send.disabled = false; send.style.opacity = '1';
                };
                list.appendChild(b); return b;
            });
            var note = document.createElement('textarea'); note.maxLength = 200; note.rows = 2; note.placeholder = 'Catatan tambahan (opsional)';
            note.style.cssText = 'width:100%;margin-top:10px;padding:8px;font-family:VT323,monospace;font-size:1.15rem;border:2px solid var(--ms-line,#111);box-sizing:border-box;resize:none;background:var(--ms-surface,#fff);color:var(--ms-ink,#111)';
            var row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;margin-top:12px;flex-wrap:wrap';
            var cancel = button('BATAL', false), send = button('KIRIM LAPORAN', true);
            send.disabled = true; send.style.opacity = '.45';
            row.appendChild(cancel); row.appendChild(send);
            c.appendChild(h); c.appendChild(p); c.appendChild(list); c.appendChild(note); c.appendChild(row);
            var wrap = overlay(c);
            function done(v) { document.removeEventListener('keydown', onKey, true); wrap.remove(); resolve(v); }
            function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); done(false); } }
            document.addEventListener('keydown', onKey, true);
            wrap.addEventListener('mousedown', function (e) { if (e.target === wrap) done(false); });
            cancel.onclick = function () { done(false); };
            send.onclick = function () {
                if (!chosen || send.disabled) return;
                send.disabled = true; send.textContent = 'MENGIRIM…';
                realFetch(opts.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: chosen, note: note.value.trim() }) })
                    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, d: d }; }); })
                    .then(function (res) {
                        if (res.ok) { alert('Laporan terkirim. Terima kasih, admin akan meninjaunya.'); done(true); }
                        else { alert(res.d.error || 'Gagal mengirim laporan.'); send.disabled = false; send.textContent = 'KIRIM LAPORAN'; }
                    })
                    .catch(function () { alert('Gagal terhubung ke server.'); send.disabled = false; send.textContent = 'KIRIM LAPORAN'; });
            };
        });
    };

    // Dialog KIRIM MASUKAN (saran / bug / lainnya) -> POST /api/feedback. Resolve true kalau terkirim.
    window.mediFeedback = function () {
        return new Promise(function (resolve) {
            var c = document.createElement('div');
            var h = document.createElement('div');
            h.textContent = '[ KIRIM MASUKAN ]';
            h.style.cssText = 'font-family:Orbitron,sans-serif;font-size:.85rem;letter-spacing:2px;margin-bottom:10px;padding-bottom:8px;border-bottom:1px dashed var(--ms-gb-777777,#777)';
            var p = document.createElement('p'); p.textContent = 'Ada saran, bug, atau unek-unek? Tulis di sini, admin Medi akan membacanya.'; p.style.marginBottom = '10px';
            var kind = 'saran';
            var chips = document.createElement('div'); chips.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px';
            var kb = [['saran', 'SARAN'], ['bug', 'BUG'], ['lainnya', 'LAINNYA']].map(function (k) {
                var b = document.createElement('button'); b.type = 'button'; b.textContent = k[1];
                b.style.cssText = 'padding:5px 14px;border:2px solid var(--ms-line,#111);cursor:pointer;font-family:VT323,monospace;font-size:1.2rem';
                b.onclick = function () { kind = k[0]; paint(); };
                b.setAttribute('data-kind', k[0]); chips.appendChild(b); return b;
            });
            function paint() { kb.forEach(function (b) { var on = b.getAttribute('data-kind') === kind; b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.style.background = on ? '#111' : 'var(--ms-gbg-f6f6f6,#f6f6f6)'; b.style.color = on ? '#fff' : 'var(--ms-ink,#111)'; }); }
            paint();
            var ta = document.createElement('textarea'); ta.maxLength = 1000; ta.rows = 5; ta.placeholder = 'Tulis masukanmu…';
            ta.style.cssText = 'width:100%;padding:8px;font-family:VT323,monospace;font-size:1.2rem;border:2px solid var(--ms-line,#111);box-sizing:border-box;resize:vertical;background:var(--ms-surface,#fff);color:var(--ms-ink,#111)';
            var cnt = document.createElement('div'); cnt.style.cssText = 'text-align:right;font-size:1rem;opacity:.7;margin-top:2px'; cnt.textContent = '0/1000';
            ta.oninput = function () { cnt.textContent = ta.value.length + '/1000'; send.disabled = ta.value.trim().length < 5; send.style.opacity = send.disabled ? '.45' : '1'; };
            var row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;margin-top:10px;flex-wrap:wrap';
            var cancel = button('BATAL', false), send = button('KIRIM', true);
            send.disabled = true; send.style.opacity = '.45';
            row.appendChild(cancel); row.appendChild(send);
            c.appendChild(h); c.appendChild(p); c.appendChild(chips); c.appendChild(ta); c.appendChild(cnt); c.appendChild(row);
            var wrap = overlay(c);
            function done(v) { document.removeEventListener('keydown', onKey, true); wrap.remove(); resolve(v); }
            function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); done(false); } }
            document.addEventListener('keydown', onKey, true);
            wrap.addEventListener('mousedown', function (e) { if (e.target === wrap) done(false); });
            cancel.onclick = function () { done(false); };
            setTimeout(function () { ta.focus(); }, 50);
            send.onclick = function () {
                if (send.disabled) return;
                send.disabled = true; send.textContent = 'MENGIRIM…';
                var page = (location.pathname.split('/').pop() || '').slice(0, 60);
                realFetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: kind, text: ta.value.trim(), page: page }) })
                    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, d: d }; }); })
                    .then(function (res) {
                        if (res.ok) { alert('Terima kasih! Masukanmu sudah terkirim.'); done(true); }
                        else { alert(res.d.error || 'Gagal mengirim masukan.'); send.disabled = false; send.textContent = 'KIRIM'; }
                    })
                    .catch(function () { alert('Gagal terhubung ke server.'); send.disabled = false; send.textContent = 'KIRIM'; });
            };
        });
    };

    // Tampilkan kode pemulihan (sekali tampil) dengan tombol salin/unduh
    window.mediShowRecoveryCodes = function (codes) {
        return new Promise(function (resolve) {
            var c = document.createElement('div');
            var h = document.createElement('div'); h.textContent = '[ KODE PEMULIHAN ]'; h.style.cssText = 'font-family:Orbitron,sans-serif;font-size:.9rem;margin-bottom:8px';
            var warn = document.createElement('p'); warn.textContent = 'Simpan SEKARANG — kode ini hanya ditampilkan sekali. Tiap kode cuma bisa dipakai sekali buat reset password.';
            warn.style.cssText = 'background:#111;color:#ffdf5e;padding:8px;margin-bottom:10px';
            var grid = document.createElement('div'); grid.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:6px';
            codes.forEach(function (code) {
                var d = document.createElement('div'); d.textContent = code;
                d.style.cssText = 'background:var(--ms-gbg-f6f6f6,#f6f6f6);border:2px solid var(--ms-line,#111);padding:6px 4px;text-align:center;user-select:all';
                grid.appendChild(d);
            });
            var row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;margin-top:12px;flex-wrap:wrap';
            var copy = button('SALIN', false), dl = button('UNDUH .TXT', false), close = button('SUDAH KUSIMPAN', true);
            row.appendChild(copy); row.appendChild(dl);
            var row2 = document.createElement('div'); row2.style.cssText = 'display:flex;margin-top:8px'; row2.appendChild(close);
            c.appendChild(h); c.appendChild(warn); c.appendChild(grid); c.appendChild(row); c.appendChild(row2);
            var wrap = overlay(c);
            copy.onclick = function () {
                navigator.clipboard.writeText(codes.join('\n')).then(function () { alert('Kode disalin!'); }, function () { alert('Gagal menyalin, catat manual ya.'); });
            };
            dl.onclick = function () {
                var a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob(['KODE PEMULIHAN MEDI\nSimpan di tempat aman. Tiap kode cuma bisa dipakai sekali.\n\n' + codes.join('\n') + '\n'], { type: 'text/plain' }));
                a.download = 'medi-recovery-codes.txt'; a.click(); URL.revokeObjectURL(a.href);
            };
            close.onclick = function () { wrap.remove(); resolve(); };
        });
    };

    // Bikin set kode pemulihan baru (kode lama hangus) setelah konfirmasi password
    window.mediGenerateRecoveryCodes = function () {
        return realFetch('/api/account/recovery-codes').then(function (r) { return r.ok ? r.json() : null; }).then(function (st) {
            var info = st && st.total ? 'Kamu punya ' + st.remaining + ' dari ' + st.total + ' kode yang belum terpakai. Membuat kode baru akan MENGHANGUSKAN semua kode lama. Lanjut?'
                                      : 'Kamu belum punya kode pemulihan. Buat sekarang?';
            if (!confirm(info)) return;
            return window.mediAskPassword('Masukkan password untuk membuat kode pemulihan:').then(function (pw) {
                if (!pw) return;
                return realFetch('/api/account/recovery-codes', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw })
                }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); }).then(function (res) {
                    if (!res.ok) { alert(res.d.error || 'Gagal membuat kode.'); return; }
                    return window.mediShowRecoveryCodes(res.d.recoveryCodes);
                });
            });
        });
    };
})();
