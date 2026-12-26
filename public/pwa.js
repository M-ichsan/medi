/* =================================================
   PWA + PUSH — client (window.MediPush)
   Mendaftarkan service worker di semua halaman dan menyediakan API untuk menyalakan/mematikan push di perangkat ini.
   state(): 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on'
   ================================================= */
(function () {
    'use strict';
    if (window.MediPush) return;
    var SW = 'serviceWorker' in navigator;
    var ready = SW && 'PushManager' in window && 'Notification' in window;
    var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    function standalone() { try { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (_) { return false; } }
    function me() { try { return localStorage.getItem('loggedInUser') || ''; } catch (_) { return ''; } }
    function flagKey() { return 'mediPushOn:' + me(); }
    function setFlag(on) { try { if (on) localStorage.setItem(flagKey(), String(Date.now())); else localStorage.removeItem(flagKey()); } catch (_) { } }
    function post(url, body) {
        return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
            .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, data: d }; }); });
    }
    function toKey(b64) {
        var p = (b64 + '===='.slice(b64.length % 4)).replace(/-/g, '+').replace(/_/g, '/');
        var raw = atob(p), out = new Uint8Array(raw.length);
        for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
        return out;
    }
    function reg() { return SW ? navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () { return null; }) : Promise.resolve(null); }
    function getSub() {
        if (!ready) return Promise.resolve(null);
        return navigator.serviceWorker.getRegistration('/').then(function (r) { return r ? r.pushManager.getSubscription() : null; }).catch(function () { return null; });
    }

    function state() {
        if (!ready) return Promise.resolve(isIOS && !standalone() ? 'ios-install' : 'unsupported');
        if (isIOS && !standalone()) return Promise.resolve('ios-install');
        if (Notification.permission === 'denied') return Promise.resolve('denied');
        return getSub().then(function (s) { return s && Notification.permission === 'granted' ? 'on' : 'off'; });
    }

    function enable() {
        if (!ready) return Promise.reject(new Error('Browser belum mendukung push.'));
        return Notification.requestPermission().then(function (perm) {
            if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Izin notifikasi ditolak di browser.' : 'Izin notifikasi belum diberikan.');
            return reg();
        }).then(function () { return navigator.serviceWorker.ready; }).then(function (r) {
            return fetch('/api/push/key').then(function (x) { return x.json(); }).then(function (k) {
                if (!k || !k.key) throw new Error('Server belum siap untuk push.');
                return r.pushManager.getSubscription().then(function (old) { return old || r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(k.key) }); });
            });
        }).then(function (sub) {
            return post('/api/push/subscribe', { subscription: sub.toJSON() }).then(function (x) {
                if (!x.ok) { sub.unsubscribe().catch(function () { }); throw new Error((x.data && x.data.error) || 'Gagal mendaftarkan perangkat.'); }
                setFlag(true);
                return true;
            });
        });
    }

    function disable() {
        return getSub().then(function (sub) {
            setFlag(false);
            if (!sub) return true;
            var ep = sub.endpoint;
            return post('/api/push/unsubscribe', { endpoint: ep }).catch(function () { }).then(function () { return sub.unsubscribe().catch(function () { }); }).then(function () { return true; });
        });
    }

    // dipakai saat logout: lepaskan perangkat ini dari akun (jangan menunggu lama)
    function detach() {
        var work = getSub().then(function (sub) {
            setFlag(false);
            if (!sub) return;
            return post('/api/push/unsubscribe', { endpoint: sub.endpoint }).catch(function () { }).then(function () { return sub.unsubscribe().catch(function () { }); });
        }).catch(function () { });
        return Promise.race([work, new Promise(function (res) { setTimeout(res, 1500); })]);
    }

    function test() { return post('/api/push/test', {}); }

    // pasang ke layar utama
    var deferred = null;
    window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; try { window.dispatchEvent(new CustomEvent('medi:installable')); } catch (_) { } });
    window.addEventListener('appinstalled', function () { deferred = null; try { window.dispatchEvent(new CustomEvent('medi:installed')); } catch (_) { } });
    function canInstall() { return !!deferred && !standalone(); }
    function install() { if (!deferred) return Promise.resolve(false); var d = deferred; deferred = null; d.prompt(); return d.userChoice.then(function (c) { return c && c.outcome === 'accepted'; }); }

    window.MediPush = { state: state, enable: enable, disable: disable, detach: detach, test: test, canInstall: canInstall, install: install, isIOS: isIOS, standalone: standalone };
    window.mediPushDetach = detach;

    // warna bilah status browser mengikuti tema terang/gelap
    (function () {
        var meta = document.querySelector('meta[name="theme-color"]'); if (!meta) return;
        function sync() { meta.setAttribute('content', document.documentElement.getAttribute('data-theme') === 'dark' ? '#0b0b0b' : '#ffffff'); }
        sync();
        try { new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); } catch (_) { }
    })();

    // daftar SW di semua halaman; sinkronkan langganan (hanya kalau user ini memang pernah menyalakannya di perangkat ini)
    reg().then(function () {
        if (!ready || !me() || Notification.permission !== 'granted') return;
        var raw; try { raw = localStorage.getItem(flagKey()); } catch (_) { raw = null; }
        if (!raw || Date.now() - Number(raw) < 6 * 3600 * 1000) return;
        getSub().then(function (sub) { if (sub) post('/api/push/subscribe', { subscription: sub.toJSON() }).then(function (x) { if (x.ok) setFlag(true); }); });
    });
})();
