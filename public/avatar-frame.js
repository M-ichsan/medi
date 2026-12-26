/* =================================================
   BORDER AVATAR — client (window.MediFrames)
   - Elemen avatar yang diberi atribut data-fr="username" otomatis dipasangi border milik orang itu.
   - Id border diambil per-batch dari GET /api/frames/of (di-cache di memori + sessionStorage 5 menit).
   - Gambar border seluruhnya CSS (avatar-frame.css). Di sini hanya: menempel/melepas, ukuran, dan dialog pilih border.
   API: scan(root), set(username, id), openPicker(), decorate(el, id)
   ================================================= */
(function () {
    'use strict';
    if (window.MediFrames) return;

    var KNOWN = ['line', 'dash', 'double', 'signal', 'scan', 'orbit', 'chrome', 'pulse', 'glitch', 'halo', 'rec', 'sparkle', 'eclipse', 'legend', 'staff'];
    var NAME_RE = /^[A-Za-z0-9_.]{3,20}$/;
    var TTL = 5 * 60 * 1000;
    var mem = Object.create(null);           // username -> { f: id|'' , t: ms }
    var pending = Object.create(null);       // username -> true (antre fetch)
    var timer = 0, inflight = 0;

    try { // cache lintas halaman
        var saved = JSON.parse(sessionStorage.getItem('mediFrames') || '{}');
        var now0 = Date.now();
        Object.keys(saved).forEach(function (u) { if (NAME_RE.test(u) && saved[u] && now0 - saved[u].t < TTL) mem[u] = { f: KNOWN.indexOf(saved[u].f) >= 0 ? saved[u].f : '', t: saved[u].t }; });
    } catch (e) {}
    function persist() { try { sessionStorage.setItem('mediFrames', JSON.stringify(mem)); } catch (e) {} }

    var ro = (typeof ResizeObserver === 'function') ? new ResizeObserver(function (list) {
        list.forEach(function (en) { size(en.target); });
    }) : null;
    function size(el) {
        var w = el.offsetWidth;
        if (w) el.style.setProperty('--fr-w', w + 'px');
    }

    function strip(el) {
        if (!el.hasAttribute('data-frame')) return;
        el.removeAttribute('data-frame');
        for (var i = el.children.length - 1; i >= 0; i--) { var c = el.children[i]; if (c.classList && (c.classList.contains('fr-a') || c.classList.contains('fr-b') || c.classList.contains('fr-c'))) el.removeChild(c); }
        if (ro) ro.unobserve(el);
    }

    function decorate(el, id) {
        if (!el || el.nodeType !== 1) return;
        if (KNOWN.indexOf(id) < 0) return strip(el);
        var has = el.querySelector(':scope > .fr-a');
        if (el.getAttribute('data-frame') === id && has) return;
        strip(el);
        el.setAttribute('data-frame', id);
        if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
        ['fr-a', 'fr-b', 'fr-c'].forEach(function (c) { var i = document.createElement('i'); i.className = c; i.setAttribute('aria-hidden', 'true'); el.appendChild(i); });
        size(el);
        if (ro) ro.observe(el);
    }

    function applyTo(el) {
        var u = el.getAttribute('data-fr');
        var m = u && mem[u];
        if (m && Date.now() - m.t < TTL) { if (m.f) decorate(el, m.f); else strip(el); return true; }
        return false;
    }

    function flush() {
        timer = 0;
        var names = Object.keys(pending).slice(0, 50);
        if (!names.length) return;
        names.forEach(function (n) { delete pending[n]; });
        if (inflight >= 3) { names.forEach(function (n) { pending[n] = true; }); timer = setTimeout(flush, 400); return; }
        inflight++;
        fetch('/api/frames/of?users=' + encodeURIComponent(names.join(',')), { credentials: 'same-origin' })
            .then(function (r) { return r.ok ? r.json() : {}; })
            .catch(function () { return null; })
            .then(function (map) {
                inflight--;
                if (map) {
                    var t = Date.now();
                    names.forEach(function (n) { var f = map && typeof map[n] === 'string' && KNOWN.indexOf(map[n]) >= 0 ? map[n] : ''; mem[n] = { f: f, t: t }; });
                    persist();
                    rescanAll();
                }
                if (Object.keys(pending).length && !timer) timer = setTimeout(flush, 60);
            });
    }

    function scan(root) {
        root = root || document;
        var list = [];
        if (root.nodeType === 1 && root.hasAttribute && root.hasAttribute('data-fr')) list.push(root);
        if (root.querySelectorAll) list.push.apply(list, root.querySelectorAll('[data-fr]'));
        var need = false;
        list.forEach(function (el) {
            var u = el.getAttribute('data-fr');
            if (!NAME_RE.test(u || '')) { strip(el); return; }
            if (!applyTo(el)) { pending[u] = true; need = true; }
        });
        if (need && !timer) timer = setTimeout(flush, 60);
    }
    function rescanAll() { scan(document); }

    var queued = false;
    function queue() { if (queued) return; queued = true; (window.requestAnimationFrame || setTimeout)(function () { queued = false; scan(document); }); }
    function start() {
        scan(document);
        if (typeof MutationObserver === 'function') {
            new MutationObserver(function (muts) {
                for (var i = 0; i < muts.length; i++) {
                    var m = muts[i];
                    if (m.type === 'attributes') { queue(); return; }
                    for (var j = 0; j < m.addedNodes.length; j++) { var n = m.addedNodes[j]; if (n.nodeType === 1 && (n.hasAttribute('data-fr') || (n.querySelector && n.querySelector('[data-fr]')))) { queue(); return; } }
                }
            }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-fr'] });
        }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

    function setFor(username, id) {
        if (!NAME_RE.test(username || '')) return;
        mem[username] = { f: KNOWN.indexOf(id) >= 0 ? id : '', t: Date.now() };
        persist(); rescanAll();
    }

    // ---------------- dialog pilih border ----------------
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function picUrl(u) { return /^(https?:\/\/|\/assets\/avatars\/)/i.test(u || '') ? "background-image:url('" + encodeURI(u).replace(/'/g, '%27') + "')" : ''; }
    function sub(f) {
        if (f.unlocked) return f.desc;
        var t = f.progress.filter(function (p) { return !p.done; }).map(function (p) { return p.kind === 'admin' ? 'khusus admin' : p.cur + '/' + p.need + ' ' + p.label; });
        return t.join(' · ');
    }
    function pct(f) {
        if (!f.progress.length) return 100;
        return Math.round(f.progress.reduce(function (a, p) { return a + Math.min(1, p.cur / p.need); }, 0) / f.progress.length * 100);
    }

    function openPicker() {
        if (document.querySelector('.fr-ov')) return;
        var prevFocus = document.activeElement;
        var ov = document.createElement('div');
        ov.className = 'fr-ov';
        ov.innerHTML = '<div class="fr-dlg" role="dialog" aria-modal="true" aria-label="Border avatar">' +
            '<div class="fr-dh"><b>[ BORDER AVATAR ]</b><button type="button" class="fr-x" aria-label="Tutup">✕</button></div>' +
            '<div class="fr-body"><div class="fr-msg">Memuat…</div></div></div>';
        document.body.appendChild(ov);
        document.documentElement.classList.add('fr-lock');
        var dlg = ov.firstChild, body = dlg.querySelector('.fr-body');

        function close() {
            document.removeEventListener('keydown', onKey, true);
            ov.remove(); document.documentElement.classList.remove('fr-lock');
            try { if (prevFocus && prevFocus.focus) prevFocus.focus(); } catch (e) {}
        }
        function onKey(e) {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
            if (e.key !== 'Tab') return;
            var f = dlg.querySelectorAll('button:not(:disabled)'); if (!f.length) return;
            var first = f[0], last = f[f.length - 1];
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
        document.addEventListener('keydown', onKey, true);
        ov.addEventListener('mousedown', function (e) { if (e.target === ov) close(); });
        dlg.querySelector('.fr-x').addEventListener('click', close);

        fetch('/api/frames/me', { credentials: 'same-origin' })
            .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'Gagal memuat.'); return d; }); })
            .then(render)
            .catch(function (e) { body.innerHTML = '<div class="fr-msg">' + esc(e.message || 'Gagal memuat.') + '</div>'; });

        function render(d) {
            var sel = d.current, cur = d.current, pic = picUrl(d.profilePic);
            var byId = {}; d.frames.forEach(function (f) { byId[f.id] = f; });
            body.innerHTML =
                '<div class="fr-hero"><div class="fr-big" style="' + pic + '"></div><div class="fr-hero-t"><div class="n"></div><div class="d"></div></div></div>' +
                '<div class="fr-grid" role="listbox" aria-label="Pilihan border">' + d.frames.map(function (f) {
                    return '<button type="button" class="fr-card' + (f.unlocked ? '' : ' lock') + '" role="option" data-id="' + esc(f.id) + '" aria-selected="false"' + (f.unlocked ? '' : ' aria-disabled="true"') + '>' +
                        (f.animated ? '<span class="fr-tag">ANIMASI</span>' : '') +
                        '<span class="fr-s" style="' + pic + '"' + (f.id === 'none' ? '' : ' data-pv="' + esc(f.id) + '"') + '></span>' +
                        '<span class="fr-nm">' + (f.unlocked ? '' : '🔒 ') + esc(f.name) + '</span>' +
                        '<span class="fr-sub">' + esc(sub(f)) + '</span>' +
                        (f.unlocked ? '' : '<span class="fr-bar"><i style="width:' + pct(f) + '%"></i></span>') +
                        '</button>';
                }).join('') + '</div><div class="fr-msg" role="status"></div>';
            var hero = body.querySelector('.fr-big'), msg = body.querySelector('.fr-msg');
            body.querySelectorAll('[data-pv]').forEach(function (el) { decorate(el, el.getAttribute('data-pv')); });
            var df = dlg.querySelector('.fr-df'); if (df) df.remove();
            df = document.createElement('div'); df.className = 'fr-df';
            df.innerHTML = '<button type="button" class="fr-btn fr-cancel">TUTUP</button><button type="button" class="fr-btn pri fr-save" disabled>PAKAI BORDER</button>';
            dlg.appendChild(df);
            var save = df.querySelector('.fr-save');

            function show(id) {
                sel = id; var f = byId[id];
                if (id === 'none') strip(hero); else decorate(hero, id);
                body.querySelector('.fr-hero-t .n').textContent = f.name;
                body.querySelector('.fr-hero-t .d').textContent = f.unlocked ? f.desc : 'Terkunci — ' + sub(f);
                body.querySelectorAll('.fr-card').forEach(function (c) { var on = c.getAttribute('data-id') === id; c.classList.toggle('on', on); c.setAttribute('aria-selected', on ? 'true' : 'false'); });
                save.disabled = !f.unlocked || id === cur;
                save.textContent = id === cur ? 'SEDANG DIPAKAI' : 'PAKAI BORDER';
            }
            body.querySelector('.fr-grid').addEventListener('click', function (e) {
                var c = e.target.closest('.fr-card'); if (c) show(c.getAttribute('data-id'));
            });
            df.querySelector('.fr-cancel').addEventListener('click', close);
            save.addEventListener('click', function () {
                save.disabled = true; msg.textContent = 'Menyimpan…';
                fetch('/api/frames/me', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ frame: sel }) })
                    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
                    .then(function (r) {
                        if (!r.ok) { msg.textContent = (r.j && r.j.error) || 'Gagal menyimpan.'; save.disabled = false; return; }
                        cur = r.j.current; setFor(d.username, cur);
                        try { window.dispatchEvent(new CustomEvent('medi:frame', { detail: { username: d.username, frame: cur } })); } catch (e) {}
                        msg.textContent = 'Tersimpan.'; show(cur);
                    })
                    .catch(function () { msg.textContent = 'Koneksi bermasalah.'; save.disabled = false; });
            });
            show(sel);
            var on = body.querySelector('.fr-card.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
            dlg.querySelector('.fr-cancel').focus();
        }
    }

    window.MediFrames = { clear: strip, scan: scan, set: setFor, openPicker: openPicker, decorate: decorate, known: KNOWN.slice() };
})();
