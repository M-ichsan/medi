/* =================================================
   MEDI STORIES — tray (baris lingkaran) + viewer fullscreen ala Instagram.
   Dipakai bersama oleh home.html dan profile.html.

   API:
     MediStories.mountTray(containerEl, { me, myPic })   // baris story di home
     MediStories.openUser(username, profilePic)           // buka story satu user (profil)
     MediStories.userRing(username)                       // Promise<{count, hasUnseen}> untuk cincin di profil
     MediStories.openById(id)                             // buka satu story (kartu di chat) -> Promise<{ok, error}>

   Prinsip anti-kepotong: viewer selalu memakai bingkai 9:16 tetap. Gambar story sudah berformat 9:16 (diekspor editor),
   dan tetap ditampilkan dengan object-fit: contain di atas latar blur, jadi TIDAK PERNAH terpotong di perangkat apa pun.
   Semua teks user dimasukkan lewat textContent (tidak ada innerHTML dengan data user).
   ================================================= */
(function () {
    'use strict';

    var STORY_MS = 5000;
    // Reaksi bawaan Medi (gambar yang sama dengan react post & chat), bukan emoji unicode
    var EMOJIS = ['like', 'love', 'laugh', 'sad', 'angry', 'fire', 'skull'];
    var CREATE_URL = '/create-story.html';

    // ---------- util ----------
    function el(tag, cls, text) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined && text !== null) n.textContent = text;
        return n;
    }
    function ico(n, size) { return window.MediIcon ? MediIcon.svg(n, size) : ''; }
    function safeUrl(u) { return typeof u === 'string' && /^(https?:\/\/|\/assets\/avatars\/)/i.test(u) ? u : ''; }
    function cssUrl(u) { var s = safeUrl(u); return s ? 'url("' + encodeURI(s).replace(/"/g, '%22') + '")' : ''; }
    function api(method, url, body) {
        var init = { method: method, headers: {} };
        if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
        return fetch(url, init).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, data: d }; });
        });
    }
    function ago(iso) {
        var m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
        if (!(m >= 0)) return '';
        if (m < 1) return 'baru saja';
        if (m < 60) return m + ' mnt';
        return Math.floor(m / 60) + ' j';
    }
    // foto profil untuk story yang dibuka tanpa data tray (kartu chat / profil): ambil sekali lalu simpan
    var picCache = {};
    function ensurePic(g, done) {
        var u = g.username;
        if (picCache[u] !== undefined) { g.profilePic = picCache[u]; return done(); }
        api('GET', '/api/profile/' + encodeURIComponent(u)).then(function (r) {
            picCache[u] = (r.ok && r.data && safeUrl(r.data.profilePic)) ? r.data.profilePic : '';
            g.profilePic = picCache[u]; done();
        }).catch(function () {});
    }
    function me() { try { return localStorage.getItem('loggedInUser') || ''; } catch (_) { return ''; } }

    // ---------- CSS (variabel tema supaya mode "Modern" bisa menggantinya nanti) ----------
    var css = [
        ':root{--ms-silver:linear-gradient(135deg,var(--ms-white,#ffffff),var(--ms-g-bdbdbd,#bdbdbd),var(--ms-white,#ffffff),var(--ms-g-7a7a7a,#7a7a7a),var(--ms-g-f5f5f5,#f5f5f5));--ms-graphite:linear-gradient(135deg,var(--ms-g-2a2a2a,#2a2a2a),var(--ms-g-8a8a8a,#8a8a8a),var(--ms-g-1a1a1a,#1a1a1a),var(--ms-g-6a6a6a,#6a6a6a),var(--ms-g-2a2a2a,#2a2a2a));--ms-ring-seen:var(--ms-g-9c9c9c,#9c9c9c);--ms-radius:0;--ms-avatar-border:var(--ms-line,#111111);--ms-edge:var(--ms-line,#111111);--ms-font:var(--ms-font-display,"Orbitron",sans-serif),system-ui,sans-serif}',
        /* tray */
        '.ms-tray{display:flex;gap:14px;overflow-x:auto;padding:10px 8px 16px;scrollbar-width:none;-webkit-overflow-scrolling:touch;scroll-snap-type:x proximity}',
        '.ms-tray::-webkit-scrollbar{display:none}',
        '.ms-item{flex:0 0 auto;width:72px;display:flex;flex-direction:column;align-items:center;gap:5px;background:none;border:0;padding:0;cursor:pointer;scroll-snap-align:start;font:inherit;color:inherit}',
        '.ms-ring{position:relative;width:68px;height:68px;padding:5px;box-sizing:border-box;transition:transform .12s}',
        '.ms-item:hover .ms-ring{transform:translate(-1px,-1px)}',
        '.ms-fx{position:absolute;inset:0;padding:5px;pointer-events:none;overflow:hidden;isolation:isolate;-webkit-mask:linear-gradient(var(--ms-white,#ffffff) 0 0) content-box,linear-gradient(var(--ms-white,#ffffff) 0 0);-webkit-mask-composite:xor;mask:linear-gradient(var(--ms-white,#ffffff) 0 0) content-box exclude,linear-gradient(var(--ms-white,#ffffff) 0 0);mask-composite:exclude;}',
        '.ms-fx::before{content:"";position:absolute;inset:-140%;background:radial-gradient(circle at 20% 25%,rgba(255,255,255,.95) 0%,rgba(255,255,255,.35) 10%,transparent 22%),radial-gradient(circle at 70% 30%,rgba(255,255,255,.55) 0%,transparent 18%),radial-gradient(circle at 75% 70%,rgba(255,255,255,.35) 0%,transparent 15%),conic-gradient(from 0deg,var(--ms-gbg-f5f5f5,#f5f5f5),var(--ms-gbg-d1d1d1,#d1d1d1),var(--ms-gbg-8f8f8f,#8f8f8f),var(--ms-surface,#ffffff),var(--ms-gbg-686868,#686868),var(--ms-gbg-d8d8d8,#d8d8d8),var(--ms-gbg-7d7d7d,#7d7d7d),var(--ms-gbg-fafafa,#fafafa),var(--ms-gbg-9a9a9a,#9a9a9a),var(--ms-gbg-ececec,#ececec),var(--ms-gbg-6b6b6b,#6b6b6b),var(--ms-surface,#ffffff),var(--ms-gbg-b8b8b8,#b8b8b8),var(--ms-gbg-f5f5f5,#f5f5f5));filter:blur(1px) contrast(1.2);animation:ms-liquid 6s linear infinite}',
        '.ms-fx::after{content:"";position:absolute;inset:0;background:linear-gradient(130deg,transparent 0%,rgba(255,255,255,.5) 22%,transparent 40%);mix-blend-mode:screen;animation:ms-shine 3s ease-in-out infinite}',
        '.ms-ring.friends .ms-fx::before{filter:blur(1px) contrast(1.25) brightness(.78)}',
        '.ms-ring:not(.none) .ms-av{border:0}',
        '.ms-ring::before{content:"";position:absolute;inset:0;border:1px solid rgba(20,20,20,.9);pointer-events:none;z-index:1}',
        '.ms-ring:not(.none)::after{content:"";position:absolute;inset:5px;border:1px solid rgba(20,20,20,.9);pointer-events:none;z-index:1}',
        '.ms-ring.none::before{display:none}',
        '.ms-ring.seen::before,.ms-ring.seen::after{opacity:.45}',
        '.ms-ring.seen .ms-fx{opacity:.4}',
        '.ms-ring.seen .ms-fx::before,.ms-ring.seen .ms-fx::after{animation:none}',
        '.ms-ring.none .ms-fx{display:none}',
        '.ms-ring.none::after{content:"";position:absolute;inset:2px;border:2px dashed var(--ms-gb-888888,#888888);pointer-events:none}',
        '@keyframes ms-liquid{0%{transform:rotate(0deg) scale(1.08)}25%{transform:rotate(90deg) scale(1.12) translate(-1%,1%)}50%{transform:rotate(180deg) scale(1.09) translate(1%,-1%)}75%{transform:rotate(270deg) scale(1.13) translate(-1%,-1%)}100%{transform:rotate(360deg) scale(1.08)}}',
        '@keyframes ms-shine{0%{transform:translateX(-40%);opacity:.2}50%{transform:translateX(10%);opacity:.9}100%{transform:translateX(45%);opacity:.2}}',
        '.ms-av{width:100%;height:100%;border-radius:var(--ms-radius);border:2px solid var(--ms-avatar-border);background:var(--ms-gbg-dddddd,#dddddd) center/cover no-repeat;box-sizing:border-box}',
        '.ms-plus{position:absolute;right:-7px;bottom:-7px;width:22px;height:22px;border-radius:0;background:var(--ms-dark,#111111);color:var(--ms-gt-f2f2f2,#f2f2f2);border:2px solid var(--ms-white,#ffffff);box-shadow:2px 2px 0 var(--ms-shadow,#111111);display:flex;align-items:center;justify-content:center;font:700 15px/1 system-ui,sans-serif;cursor:pointer;z-index:2}',
        '.ms-label{max-width:68px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--ms-font-mono,"VT323",monospace);font-size:1.05rem;line-height:1;color:var(--ms-ink,#111111);letter-spacing:.5px;text-transform:uppercase}',
        '.ms-skel{width:68px;height:68px;border-radius:0;border:2px solid var(--ms-gb-bbbbbb,#bbbbbb);background:var(--ms-gbg-dddddd,#dddddd);animation:ms-pulse 1.2s infinite}',
        '@keyframes ms-pulse{50%{opacity:.5}}',
        /* viewer */
        '.ms-viewer{position:fixed;inset:0;z-index:100000;background:var(--ms-black,#000000);display:flex;align-items:center;justify-content:center;touch-action:none;-webkit-user-select:none;user-select:none;overscroll-behavior:contain;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ms-on-dark,#ffffff)}',
        '.ms-stage{position:relative;height:var(--ms-vh,100vh);width:min(100vw,calc(var(--ms-vh,100vh)*9/16));overflow:hidden;background:var(--ms-black,#000000)}',
        '@media (min-width:700px){.ms-stage{height:min(var(--ms-vh,100vh),920px);width:calc(min(var(--ms-vh,100vh),920px)*9/16);border-radius:0;outline:2px solid var(--ms-gb-cfcfcf,#cfcfcf);outline-offset:6px;box-shadow:0 0 0 2px var(--ms-black,#000000),0 0 46px rgba(255,255,255,.14)}}',
        '.ms-stage::after{content:"";position:absolute;inset:0;pointer-events:none;z-index:4;background:repeating-linear-gradient(0deg,rgba(255,255,255,.03) 0,rgba(255,255,255,.03) 1px,transparent 1px,transparent 4px)}',
        '.ms-viewer::before{content:"";position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,var(--ms-gbg-1b1b1b,#1b1b1b),var(--ms-black,#000000) 70%);z-index:0}',
        '.ms-stage{z-index:1}',
        '.ms-bg,.ms-img{position:absolute;inset:0;width:100%;height:100%}',
        '.ms-bg{object-fit:cover;filter:blur(28px) brightness(.55);transform:scale(1.15)}',
        '.ms-img{object-fit:contain;opacity:0;transition:opacity .15s}',
        '.ms-img.on{opacity:1}',
        '.ms-text{position:absolute;inset:0;display:none;align-items:center;justify-content:center;padding:28px;text-align:center;font:600 1.6rem/1.35 system-ui,sans-serif;background:linear-gradient(145deg,var(--ms-dark,#111111),var(--ms-gbg-3a3a3a,#3a3a3a));word-break:break-word;white-space:pre-wrap}',
        '.ms-shade-t,.ms-shade-b{position:absolute;left:0;right:0;pointer-events:none;z-index:2}',
        '.ms-shade-t{top:0;height:120px;background:linear-gradient(rgba(0,0,0,.55),transparent)}',
        '.ms-shade-b{bottom:0;height:150px;background:linear-gradient(transparent,rgba(0,0,0,.6))}',
        '.ms-bars{position:absolute;top:max(10px,env(safe-area-inset-top));left:10px;right:10px;display:flex;gap:4px;z-index:5}',
        '.ms-bar{flex:1;height:4px;border-radius:0;background:rgba(255,255,255,.28);border:1px solid rgba(0,0,0,.5);overflow:hidden}',
        '.ms-bar i{display:block;height:100%;width:100%;background:linear-gradient(90deg,var(--ms-surface,#ffffff),var(--ms-gbg-bdbdbd,#bdbdbd),var(--ms-surface,#ffffff));transform-origin:left;transform:scaleX(0)}',
        '.ms-head{position:absolute;top:calc(max(10px,env(safe-area-inset-top)) + 12px);left:10px;right:6px;display:flex;align-items:center;gap:10px;z-index:6}',
        '.ms-head .ms-hav{width:36px;height:36px;border-radius:0;border:2px solid var(--ms-gb-e6e6e6,#e6e6e6);box-shadow:2px 2px 0 var(--ms-black,#000000);background:var(--ms-gbg-444444,#444444) center/cover;flex:0 0 auto}',
        '.ms-hname{font-family:var(--ms-font-display,"Orbitron",sans-serif),system-ui,sans-serif;font-size:.72rem;letter-spacing:1px;text-shadow:0 1px 3px rgba(0,0,0,.7);max-width:42vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '.ms-htime{font-family:var(--ms-font-mono,"VT323",monospace),"Courier New",monospace;font-size:1.1rem;line-height:1;letter-spacing:.8px;text-transform:uppercase;opacity:.85;text-shadow:0 1px 3px rgba(0,0,0,.7)}',
        '.ms-chip{font-family:var(--ms-font);font-size:.5rem;letter-spacing:1.5px;border:1px solid rgba(255,255,255,.8);background:rgba(0,0,0,.45);padding:3px 6px;border-radius:0}',
        '.ms-sp{flex:1}',
        '.ms-ibtn{background:none;border:0;color:var(--ms-on-dark,#ffffff);font-size:1.35rem;line-height:1;padding:10px;cursor:pointer;min-width:44px;min-height:44px;text-shadow:0 1px 3px rgba(0,0,0,.7)}',
        '.ms-zone{position:absolute;top:96px;bottom:96px;z-index:3}',
        '.ms-prev{left:0;width:32%}.ms-next{right:0;width:68%}',
        '.ms-viewer.hold .ms-bars,.ms-viewer.hold .ms-head,.ms-viewer.hold .ms-bottom{opacity:0;transition:opacity .15s}',
        '.ms-bottom{position:absolute;left:0;right:0;bottom:0;padding:10px 12px calc(12px + env(safe-area-inset-bottom));z-index:6;display:flex;flex-direction:column;gap:10px}',
        '.ms-row{display:flex;align-items:center;gap:10px}',
        '.ms-input{flex:1;min-width:0;background:rgba(0,0,0,.5);border:2px solid var(--ms-gb-d8d8d8,#d8d8d8);color:var(--ms-on-dark,#ffffff);border-radius:0;padding:9px 14px;font-family:var(--ms-font-mono,"VT323",monospace),"Courier New",monospace;font-size:21px;line-height:1.1;letter-spacing:.5px;outline:none;box-shadow:3px 3px 0 var(--ms-black,#000000)}',
        '.ms-viewer button,.ms-viewer input,.ms-viewer textarea{font-family:var(--ms-font-mono,"VT323",monospace),"Courier New",monospace}',
        '.ms-input::placeholder{color:rgba(255,255,255,.8)}',
        '.ms-input:focus{background:rgba(0,0,0,.6)}',
        '.ms-emojis{display:none;justify-content:space-around}',
        '.ms-viewer.typing .ms-emojis{display:flex}',
        '@media (hover:hover){.ms-bottom:hover .ms-emojis{display:flex}}',
        '.ms-emojis button{background:none;border:0;cursor:pointer;padding:4px;line-height:0;transition:transform .12s}',
        '.ms-emojis button:hover,.ms-emojis button:focus-visible{transform:scale(1.25) translateY(-3px)}',
        '.ms-emojis img{width:34px;height:34px;object-fit:contain;display:block;pointer-events:none;filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))}',
        '.ms-like{display:flex;align-items:center;justify-content:center;background:none;border:0;color:var(--ms-on-dark,#ffffff);font-size:1.7rem;cursor:pointer;padding:6px;min-width:44px;min-height:44px;line-height:1}',
        '.ms-like.on{color:var(--ms-white,#ffffff)}',
        '.ms-like.pop{animation:ms-pop .3s}',
        '@keyframes ms-pop{50%{transform:scale(1.35)}}',
        '.ms-seen{background:none;border:0;color:var(--ms-on-dark,#ffffff);font-size:.95rem;cursor:pointer;display:flex;align-items:center;gap:8px;padding:10px 4px;min-height:44px}',
        '.ms-toast{position:absolute;left:50%;bottom:110px;transform:translateX(-50%) translateY(10px);background:var(--ms-gbg-0b0b0b,#0b0b0b);border:2px solid var(--ms-gb-d8d8d8,#d8d8d8);box-shadow:3px 3px 0 var(--ms-black,#000000);padding:9px 14px;border-radius:0;font-size:.85rem;opacity:0;transition:.2s;z-index:9;pointer-events:none;max-width:86%;text-align:center}',
        '.ms-toast.show{opacity:1;transform:translateX(-50%)}',
        '.ms-spin{position:absolute;left:50%;top:50%;width:34px;height:34px;margin:-17px;border:3px solid rgba(255,255,255,.3);border-top-color:var(--ms-white,#ffffff);border-radius:50%;animation:ms-rot .8s linear infinite;z-index:1;display:none}',
        '@keyframes ms-rot{to{transform:rotate(360deg)}}',
        '.ms-err{position:absolute;inset:0;display:none;align-items:center;justify-content:center;text-align:center;padding:30px;z-index:1;font-size:1rem;opacity:.85}',
        '.ms-arrow{position:absolute;top:50%;transform:translateY(-50%);width:44px;height:44px;border-radius:0;border:2px solid var(--ms-gb-d8d8d8,#d8d8d8);background:rgba(0,0,0,.6);color:var(--ms-on-dark,#ffffff);font-size:1.3rem;cursor:pointer;display:none;box-shadow:3px 3px 0 var(--ms-black,#000000)}',
        '@media (min-width:700px){.ms-arrow{display:block}.ms-arrow.l{left:calc(50% - min(var(--ms-vh,100vh),920px)*9/32 - 70px)}.ms-arrow.r{right:calc(50% - min(var(--ms-vh,100vh),920px)*9/32 - 70px)}}',
        /* sheet aktivitas */
        '.ms-sheet{position:absolute;inset:0;z-index:20;display:none;background:rgba(0,0,0,.55)}',
        '.ms-sheet.open{display:block}',
        '.ms-panel{position:absolute;left:0;right:0;bottom:0;max-height:70%;background:linear-gradient(170deg,var(--ms-gbg-fafafa,#fafafa),var(--ms-gbg-dcdcdc,#dcdcdc) 60%,var(--ms-gbg-f2f2f2,#f2f2f2));color:var(--ms-ink,#111111);border-radius:0;border-top:2px solid var(--ms-line,#111111);display:flex;flex-direction:column}',
        '.ms-ph{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;background:linear-gradient(90deg,var(--ms-gbg-0b0b0b,#0b0b0b),var(--ms-gbg-2a2a2a,#2a2a2a) 60%,var(--ms-dark,#111111));color:var(--ms-gt-e6e6e6,#e6e6e6);font-family:var(--ms-font-display,"Orbitron",sans-serif),system-ui,sans-serif;font-size:.62rem;letter-spacing:2px}',
        '.ms-pb{overflow-y:auto;padding:6px 16px 18px}',
        '.ms-pr{display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--ms-gb-eeeeee,#eeeeee);font-size:.95rem}',
        '.ms-pr .ms-hav{width:32px;height:32px;border-radius:0;border:2px solid var(--ms-line,#111111);background:var(--ms-gbg-cccccc,#cccccc) center/cover;flex:0 0 auto}',
        '.ms-pr b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}',
        '.ms-empty{color:var(--ms-gt-777777,#777777);padding:18px 0;text-align:center}',
        '.ms-del{color:var(--ms-white,#ffffff)}'
    ].join('\n');
    if (!document.getElementById('ms-style')) {
        var st = document.createElement('style'); st.id = 'ms-style'; st.textContent = css; document.head.appendChild(st);
    }

    // ================= TRAY =================
    var trayState = { groups: [], box: null, opts: null };

    function ringClass(g) {
        if (!g || !g.stories.length) return 'none';
        if (g.hasUnseen) return g.hasFriendsOnly ? 'friends' : '';
        return 'seen';
    }
    function recomputeGroup(g) {
        g.hasUnseen = g.stories.some(function (s) { return !s.seen; });
        g.hasFriendsOnly = g.stories.some(function (s) { return s.privacy === 'friends' && !s.seen; });
    }

    function renderTray() {
        var box = trayState.box, opts = trayState.opts;
        if (!box) return;
        box.textContent = '';
        var mine = trayState.groups.find(function (g) { return g.username === opts.me; });

        // kartu "Story kamu"
        var meBtn = el('button', 'ms-item'); meBtn.type = 'button';
        var meRing = el('div', 'ms-ring ' + ringClass(mine));
        var meAv = el('div', 'ms-av'); meAv.style.backgroundImage = cssUrl(opts.myPic);
        var plus = el('span', 'ms-plus', '+'); plus.setAttribute('role', 'button'); plus.setAttribute('aria-label', 'Tambah story');
        plus.onclick = function (e) { e.stopPropagation(); location.href = CREATE_URL; };
        meRing.appendChild(el('span', 'ms-fx')); meRing.appendChild(meAv); meRing.appendChild(plus);
        meBtn.appendChild(meRing); meBtn.appendChild(el('span', 'ms-label', 'Story-mu'));
        meBtn.onclick = function () {
            if (mine && mine.stories.length) openViewer(trayState.groups, trayState.groups.indexOf(mine));
            else location.href = CREATE_URL;
        };
        box.appendChild(meBtn);

        trayState.groups.forEach(function (g, i) {
            if (g.username === opts.me) return;
            var b = el('button', 'ms-item'); b.type = 'button'; b.title = '@' + g.username;
            var ring = el('div', 'ms-ring ' + ringClass(g));
            var av = el('div', 'ms-av'); av.style.backgroundImage = cssUrl(g.profilePic);
            ring.appendChild(el('span', 'ms-fx')); ring.appendChild(av); b.appendChild(ring); b.appendChild(el('span', 'ms-label', g.username));
            b.onclick = function () { openViewer(trayState.groups, i); };
            box.appendChild(b);
        });
    }

    function mountTray(container, opts) {
        trayState.box = container; trayState.opts = opts || { me: me(), myPic: '' };
        container.classList.add('ms-tray');
        container.textContent = '';
        for (var i = 0; i < 5; i++) { var sk = el('div', 'ms-item'); sk.appendChild(el('div', 'ms-skel')); container.appendChild(sk); }
        return loadTray();
    }
    function loadTray() {
        return api('GET', '/api/stories').then(function (r) {
            trayState.groups = r.ok && Array.isArray(r.data) ? r.data : [];
            renderTray();
        }).catch(function () { trayState.groups = []; renderTray(); });
    }

    // ================= VIEWER =================
    var V = null;            // elemen viewer (dibuat sekali)
    var S = null;            // state sesi nonton
    var raf = 0;

    function build() {
        var root = el('div', 'ms-viewer'); root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Story');
        var stage = el('div', 'ms-stage');
        var bg = el('img', 'ms-bg'); bg.alt = ''; bg.draggable = false;
        var img = el('img', 'ms-img'); img.alt = 'Story'; img.draggable = false;
        var txt = el('div', 'ms-text');
        var spin = el('div', 'ms-spin');
        var err = el('div', 'ms-err', 'Gagal memuat story. Ketuk untuk lanjut.');
        var st = el('div', 'ms-shade-t'), sb = el('div', 'ms-shade-b');
        var bars = el('div', 'ms-bars');

        var head = el('div', 'ms-head');
        var hav = el('div', 'ms-hav'), hname = el('div', 'ms-hname'), htime = el('div', 'ms-htime'), chip = el('span', 'ms-chip');
        chip.style.display = 'none';
        var sp = el('div', 'ms-sp');
        var del = el('button', 'ms-ibtn ms-del'); del.innerHTML = ico('trash', 22); del.type = 'button'; del.setAttribute('aria-label', 'Hapus story'); del.style.display = 'none';
        var close = el('button', 'ms-ibtn'); close.innerHTML = ico('close', 22) || '✕'; close.type = 'button'; close.setAttribute('aria-label', 'Tutup');
        [hav, hname, htime, chip, sp, del, close].forEach(function (n) { head.appendChild(n); });

        var zp = el('div', 'ms-zone ms-prev'), zn = el('div', 'ms-zone ms-next');

        var bottom = el('div', 'ms-bottom');
        // mode pelihat
        var vbox = el('div'); vbox.style.cssText = 'display:flex;flex-direction:column;gap:10px';
        var emojis = el('div', 'ms-emojis');
        EMOJIS.forEach(function (e) {
            var b = el('button'); b.type = 'button'; b.setAttribute('aria-label', 'Reaksi ' + e); b.title = e;
            var im = el('img'); im.src = '/assets/emojies/' + e + '.png'; im.alt = e; im.draggable = false;
            b.appendChild(im);
            b.onclick = function () { sendReply(null, e); };
            emojis.appendChild(b);
        });
        var row = el('div', 'ms-row');
        var input = el('input', 'ms-input'); input.type = 'text'; input.maxLength = 300; input.enterKeyHint = 'send'; input.autocomplete = 'off';
        var like = el('button', 'ms-like'); like.innerHTML = ico('heart', 28); like.type = 'button'; like.setAttribute('aria-label', 'Suka');
        row.appendChild(input); row.appendChild(like);
        vbox.appendChild(emojis); vbox.appendChild(row);
        // mode pemilik
        var obox = el('div');
        var seen = el('button', 'ms-seen'); seen.type = 'button';
        obox.appendChild(seen);
        bottom.appendChild(vbox); bottom.appendChild(obox);

        var toast = el('div', 'ms-toast');
        var sheet = el('div', 'ms-sheet');
        var panel = el('div', 'ms-panel'), ph = el('div', 'ms-ph'), phT = el('span', null, '[ AKTIVITAS STORY ]'), phX = el('button', 'ms-ibtn'); phX.innerHTML = ico('close', 20) || '✕';
        phX.type = 'button'; phX.style.color = '#111'; phX.style.textShadow = 'none';
        var pb = el('div', 'ms-pb');
        ph.appendChild(phT); ph.appendChild(phX); panel.appendChild(ph); panel.appendChild(pb); sheet.appendChild(panel);

        [bg, img, txt, spin, err, st, sb, bars, head, zp, zn, bottom, toast, sheet].forEach(function (n) { stage.appendChild(n); });
        var al = el('button', 'ms-arrow l', '‹'), ar = el('button', 'ms-arrow r', '›');
        al.type = ar.type = 'button'; al.setAttribute('aria-label', 'Sebelumnya'); ar.setAttribute('aria-label', 'Berikutnya');
        root.appendChild(stage); root.appendChild(al); root.appendChild(ar);

        var r = { root: root, stage: stage, bg: bg, img: img, txt: txt, spin: spin, err: err, bars: bars, hav: hav, hname: hname, htime: htime, chip: chip,
            del: del, close: close, zp: zp, zn: zn, vbox: vbox, obox: obox, input: input, like: like, seen: seen, toast: toast,
            sheet: sheet, pb: pb, phX: phX, emojis: emojis, al: al, ar: ar };

        close.onclick = closeViewer;
        al.onclick = function () { prev(); }; ar.onclick = function () { next(); };
        del.onclick = deleteCurrent;
        like.onclick = toggleLike;
        seen.onclick = openSheet;
        phX.onclick = closeSheet;
        sheet.onclick = function (e) { if (e.target === sheet) closeSheet(); };
        input.onfocus = function () { root.classList.add('typing'); pause('typing'); };
        input.onblur = function () { setTimeout(function () { root.classList.remove('typing'); resume('typing'); }, 150); };
        input.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); sendReply(input.value); } e.stopPropagation(); };
        img.onload = function () { S && S.token === img._tok && imageReady(); };
        img.onerror = function () { if (S && S.token === img._tok) imageFailed(); };
        bindGestures(r);
        return r;
    }

    function fit() {
        if (!V) return;
        var h = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
        V.root.style.setProperty('--ms-vh', Math.round(h) + 'px');
    }

    // ---- gestur: tap kiri/kanan, tahan = jeda, geser bawah = tutup, geser samping = ganti orang ----
    function bindGestures(r) {
        var g = null;
        r.stage.addEventListener('pointerdown', function (e) {
            if (e.target.closest('button,input,.ms-sheet,.ms-bottom,.ms-head')) { g = null; return; }
            g = { x: e.clientX, y: e.clientY, t: Date.now(), held: false, id: e.pointerId };
            g.timer = setTimeout(function () { if (g) { g.held = true; V.root.classList.add('hold'); pause('hold'); } }, 220);
            try { r.stage.setPointerCapture(e.pointerId); } catch (_) {}
        });
        function end(e, cancelled) {
            if (!g || e.pointerId !== g.id) return;
            clearTimeout(g.timer);
            var d = g; g = null;
            if (d.held) { V.root.classList.remove('hold'); resume('hold'); }
            if (cancelled) return;
            var dx = e.clientX - d.x, dy = e.clientY - d.y;
            if (Math.abs(dy) > 90 && Math.abs(dy) > Math.abs(dx) * 1.3) { if (dy > 0) closeViewer(); return; }
            if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.3) { dx < 0 ? nextGroup() : prevGroup(); return; }
            if (d.held || Math.abs(dx) > 12 || Math.abs(dy) > 12) return;
            var rect = r.stage.getBoundingClientRect();
            (e.clientX - rect.left) < rect.width * 0.32 ? prev() : next();
        }
        r.stage.addEventListener('pointerup', function (e) { end(e, false); });
        r.stage.addEventListener('pointercancel', function (e) { end(e, true); });
        r.stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    }

    function onKey(e) {
        if (!S) return;
        if (e.target && e.target.tagName === 'INPUT') return;
        if (e.key === 'Escape') closeViewer();
        else if (e.key === 'ArrowRight') next();
        else if (e.key === 'ArrowLeft') prev();
        else if (e.key === ' ') { e.preventDefault(); S.paused.has('key') ? resume('key') : pause('key'); }
    }
    function onVis() { if (document.hidden) pause('vis'); else resume('vis'); }

    // ---- timer progress ----
    function pause(reason) { if (S) S.paused.add(reason); }
    function resume(reason) { if (S) { S.paused.delete(reason); S.last = performance.now(); } }
    function tick(ts) {
        if (!S) return;
        if (S.ready && S.paused.size === 0) {
            S.elapsed += Math.min(ts - S.last, 100);
            setBar(S.elapsed / STORY_MS);
            if (S.elapsed >= STORY_MS) { S.last = ts; next(); if (!S) return; }
        }
        S.last = ts;
        raf = requestAnimationFrame(tick);
    }
    function setBar(p) {
        var i = V.bars.children[S.si];
        if (i) i.firstChild.style.transform = 'scaleX(' + Math.max(0, Math.min(1, p)) + ')';
    }

    // ---- buka / tutup ----
    function openViewer(groups, gi) {
        if (!groups || !groups[gi] || !groups[gi].stories.length) return;
        if (!V) V = build();
        var firstUnseen = groups[gi].stories.findIndex(function (s) { return !s.seen; });
        S = { groups: groups, gi: gi, si: firstUnseen < 0 ? 0 : firstUnseen, paused: new Set(), ready: false, elapsed: 0, last: performance.now(), token: 0, me: me() };
        document.body.appendChild(V.root);
        document.documentElement.style.overflow = 'hidden';
        fit();
        window.addEventListener('keydown', onKey);
        document.addEventListener('visibilitychange', onVis);
        window.addEventListener('resize', fit);
        if (window.visualViewport) window.visualViewport.addEventListener('resize', fit);
        render();
        cancelAnimationFrame(raf); raf = requestAnimationFrame(tick);
    }

    function closeViewer() {
        if (!S) return;
        var changed = S.groups;
        S = null;
        cancelAnimationFrame(raf);
        window.removeEventListener('keydown', onKey);
        document.removeEventListener('visibilitychange', onVis);
        window.removeEventListener('resize', fit);
        if (window.visualViewport) window.visualViewport.removeEventListener('resize', fit);
        V.input.value = ''; V.root.classList.remove('typing', 'hold');
        closeSheet(true);
        if (V.root.parentNode) V.root.parentNode.removeChild(V.root);
        document.documentElement.style.overflow = '';
        if (changed === trayState.groups) { changed.forEach(recomputeGroup); renderTray(); }
        if (typeof window.onMediStoryClosed === 'function') window.onMediStoryClosed();
    }

    function cur() { return S.groups[S.gi].stories[S.si]; }

    // ---- tampilkan satu story ----
    function render() {
        var g = S.groups[S.gi], s = cur(), mine = s.username === S.me;
        S.token++; S.ready = false; S.elapsed = 0; S.last = performance.now();
        S.paused.delete('typing'); S.paused.delete('sheet'); S.paused.delete('hold');
        V.input.value = ''; V.root.classList.remove('typing', 'hold');

        // progress bars
        V.bars.textContent = '';
        g.stories.forEach(function (_, i) {
            var b = el('div', 'ms-bar'), f = el('i');
            f.style.transform = 'scaleX(' + (i < S.si ? 1 : 0) + ')';
            b.appendChild(f); V.bars.appendChild(b);
        });

        // header
        V.hav.style.backgroundImage = cssUrl(g.profilePic);
        V.hname.textContent = '@' + s.username;
        V.htime.textContent = ago(s.createdAt);
        if (!g.profilePic) ensurePic(g, function () { if (S && S.groups[S.gi] === g) V.hav.style.backgroundImage = cssUrl(g.profilePic); });
        V.chip.style.display = mine && s.privacy !== 'public' ? '' : 'none';
        V.chip.textContent = s.privacy === 'only_me' ? 'HANYA AKU' : 'TEMAN';
        V.del.style.display = mine ? '' : 'none';
        V.vbox.style.display = mine ? 'none' : 'flex';
        V.obox.style.display = mine ? '' : 'none';
        V.input.placeholder = 'Kirim pesan ke @' + s.username + '…';
        paintLike(s);
        if (mine) V.seen.innerHTML = ico('eye', 18) + ' <span class="n"></span>' + (s.likeCount ? ' &nbsp; ' + ico('heart', 16).replace('fill="none"', 'fill="currentColor"') + ' <span class="l"></span>' : '') + ' &nbsp;— lihat aktivitas';
        if (mine) { var nn = V.seen.querySelector('.n'), ll = V.seen.querySelector('.l'); if (nn) nn.textContent = String(s.viewCount || 0); if (ll) ll.textContent = String(s.likeCount || 0); }

        // gambar (9:16, tidak dipotong)
        V.err.style.display = 'none';
        V.img.classList.remove('on');
        if (s.imageUrl && safeUrl(s.imageUrl)) {
            V.txt.style.display = 'none';
            V.spin.style.display = 'block';
            V.img._tok = S.token;
            V.bg.src = s.imageUrl;
            V.img.src = s.imageUrl;
            if (V.img.complete && V.img.naturalWidth) { V.img.onload && V.img.onload(); }
        } else {
            // story lama bertipe teks (belum berupa gambar)
            V.bg.removeAttribute('src'); V.img.removeAttribute('src');
            V.txt.style.display = 'flex'; V.txt.textContent = s.caption || '';
            V.spin.style.display = 'none';
            S.ready = true;
        }

        V.al.style.visibility = (S.gi === 0 && S.si === 0) ? 'hidden' : 'visible';

        // tandai sudah dilihat (sekali) + siapkan gambar berikutnya
        if (!mine && !s.seen) {
            s.seen = true;
            api('POST', '/api/stories/' + encodeURIComponent(s._id) + '/view').catch(function () {});
        }
        preload();
    }

    function imageReady() { V.spin.style.display = 'none'; V.img.classList.add('on'); S.ready = true; S.last = performance.now(); }
    function imageFailed() { V.spin.style.display = 'none'; V.err.style.display = 'flex'; S.ready = false; }

    function preload() {
        var g = S.groups[S.gi], n = [g.stories[S.si + 1], (S.groups[S.gi + 1] || { stories: [] }).stories[0]];
        n.forEach(function (s) { if (s && safeUrl(s.imageUrl)) { var i = new Image(); i.src = s.imageUrl; } });
    }

    // ---- navigasi ----
    function next() {
        if (!S) return;
        var g = S.groups[S.gi];
        if (S.si < g.stories.length - 1) { S.si++; render(); }
        else nextGroup();
    }
    function prev() {
        if (!S) return;
        if (S.si > 0) { S.si--; render(); }
        else if (S.elapsed > 800 || S.gi === 0) { render(); }   // ulang dari awal
        else { S.gi--; S.si = S.groups[S.gi].stories.length - 1; render(); }
    }
    function nextGroup() {
        if (!S) return;
        if (S.gi < S.groups.length - 1) { S.gi++; S.si = Math.max(0, S.groups[S.gi].stories.findIndex(function (s) { return !s.seen; })); render(); }
        else closeViewer();
    }
    function prevGroup() {
        if (!S) return;
        if (S.gi > 0) { S.gi--; S.si = 0; render(); } else render();
    }

    // ---- interaksi ----
    var toastTimer;
    function toast(msg) {
        if (!V) return;
        V.toast.textContent = msg; V.toast.classList.add('show');
        clearTimeout(toastTimer); toastTimer = setTimeout(function () { V.toast.classList.remove('show'); }, 2200);
    }
    function paintLike(s) {
        V.like.innerHTML = ico('heart', 28).replace('fill="none"', s.liked ? 'fill="currentColor"' : 'fill="none"');
        V.like.classList.toggle('on', !!s.liked);
    }
    function toggleLike() {
        if (!S) return;
        var s = cur(), was = !!s.liked;
        s.liked = !was; paintLike(s); V.like.classList.remove('pop'); void V.like.offsetWidth; V.like.classList.add('pop');
        var id = s._id;
        api('POST', '/api/stories/' + encodeURIComponent(id) + '/like').then(function (r) {
            if (!r.ok) { s.liked = was; if (S && cur() === s) paintLike(s); toast(r.data.error || 'Gagal.'); return; }
            s.liked = !!r.data.liked; s.likeCount = r.data.likeCount;
            if (S && cur() === s) paintLike(s);
        }).catch(function () { s.liked = was; if (S && cur() === s) paintLike(s); });
    }
    var sending = false;
    function sendReply(text, sticker) {
        if (!S || sending) return;
        text = String(text || '').trim();
        if (!text && !sticker) return;
        var s = cur();
        sending = true;
        api('POST', '/api/stories/' + encodeURIComponent(s._id) + '/reply', sticker ? { sticker: sticker } : { text: text }).then(function (r) {
            sending = false;
            if (!r.ok) return toast(r.data.error || 'Gagal mengirim.');
            if (S) { V.input.value = ''; V.input.blur(); }
            toast('Terkirim ke @' + s.username + ' ✓');
        }).catch(function () { sending = false; toast('Koneksi bermasalah.'); });
    }

    function deleteCurrent() {
        if (!S) return;
        var s = cur();
        pause('del');
        if (!confirm('Hapus story ini?')) { resume('del'); return; }
        api('DELETE', '/api/stories/' + encodeURIComponent(s._id)).then(function (r) {
            if (!S) return;
            S.paused.delete('del');
            if (!r.ok) return toast(r.data.error || 'Gagal menghapus.');
            var g = S.groups[S.gi];
            g.stories.splice(S.si, 1);
            if (!g.stories.length) {
                S.groups.splice(S.gi, 1);
                if (!S.groups.length) { closeViewer(); return; }
                if (S.gi >= S.groups.length) S.gi = S.groups.length - 1;
                S.si = 0;
            } else if (S.si >= g.stories.length) S.si = g.stories.length - 1;
            render();
            toast('Story dihapus');
        });
    }

    function openSheet() {
        if (!S) return;
        var s = cur();
        pause('sheet');
        V.sheet.classList.add('open');
        V.pb.textContent = '';
        V.pb.appendChild(el('div', 'ms-empty', 'Memuat…'));
        api('GET', '/api/stories/' + encodeURIComponent(s._id) + '/stats').then(function (r) {
            V.pb.textContent = '';
            if (!r.ok) { V.pb.appendChild(el('div', 'ms-empty', r.data.error || 'Gagal memuat.')); return; }
            var likes = {}; (r.data.likes || []).forEach(function (l) { likes[l.username] = true; });
            var views = r.data.views || [];
            if (!views.length) V.pb.appendChild(el('div', 'ms-empty', 'Belum ada yang melihat.'));
            views.slice().reverse().forEach(function (v) {
                var row = el('div', 'ms-pr');
                row.appendChild(el('div', 'ms-hav'));
                row.appendChild(el('b', null, '@' + v.username));
                if (likes[v.username]) { var h = el('span'); h.innerHTML = ico('heart', 16).replace('fill="none"', 'fill="currentColor"'); row.appendChild(h); }
                V.pb.appendChild(row);
            });
            var reps = r.data.replies || [];
            if (reps.length) {
                var t = el('div', 'ms-empty', 'Balasan juga masuk ke DM-mu (' + reps.length + ')'); V.pb.appendChild(t);
            }
        });
    }
    function closeSheet(silent) {
        if (!V) return;
        V.sheet.classList.remove('open');
        if (S && !silent) resume('sheet');
    }

    // ================= PROFIL =================
    function openUser(username, profilePic) {
        return api('GET', '/api/stories/' + encodeURIComponent(username)).then(function (r) {
            var list = r.ok && Array.isArray(r.data) ? r.data : [];
            if (!list.length) return false;
            var g = { username: username, profilePic: profilePic || '', stories: list };
            recomputeGroup(g);
            openViewer([g], 0);
            return true;
        });
    }
    function userRing(username) {
        return api('GET', '/api/stories/' + encodeURIComponent(username)).then(function (r) {
            var list = r.ok && Array.isArray(r.data) ? r.data : [];
            return { count: list.length, hasUnseen: list.some(function (s) { return !s.seen; }) };
        }).catch(function () { return { count: 0, hasUnseen: false }; });
    }

    // Buka satu story lewat id (dipakai kartu "balasan story" di chat). Resolve {ok, error}.
    function openById(id) {
        return api('GET', '/api/story/' + encodeURIComponent(id)).then(function (r) {
            if (!r.ok || !r.data || !r.data._id) {
                return { ok: false, error: r.status === 404 ? 'Story sudah berakhir atau tidak bisa dilihat.' : (r.data && r.data.error) || 'Gagal membuka story.' };
            }
            var g = { username: r.data.username, profilePic: '', stories: [r.data] };
            recomputeGroup(g);
            openViewer([g], 0);
            return { ok: true };
        }).catch(function () { return { ok: false, error: 'Koneksi bermasalah.' }; });
    }

    window.MediStories = { mountTray: mountTray, reloadTray: loadTray, openUser: openUser, openById: openById, userRing: userRing, _internals: { ago: ago, safeUrl: safeUrl } };
})();
