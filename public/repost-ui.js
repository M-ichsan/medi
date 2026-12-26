/* =================================================
   MEDI REPOST UI — baris "REPOSTED" di bawah foto post + chip jumlah repost. Dipakai home & profil.
   MediRepost.strip(post) -> HTML ('' kalau post bukan hasil repost); MediRepost.chip(post) -> HTML jumlah repost.
   Perubahan repost (dari popup share) disiarkan lewat event window 'medi:repost' {postId, reposted, count}.
   ================================================= */
(function () {
    'use strict';
    var me = ''; try { me = localStorage.getItem('loggedInUser') || ''; } catch (_) {}
    var esc = window.mediEscape || function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    function isHttp(u) { return typeof u === 'string' && /^(https?:\/\/|\/assets\/avatars\/)/i.test(u); }
    function ago(t) {
        var m = Math.floor((Date.now() - new Date(t).getTime()) / 60000);
        if (!(m >= 0)) return ''; if (m < 1) return 'BARU'; if (m < 60) return m + 'M'; if (m < 1440) return Math.floor(m / 60) + 'J'; return Math.floor(m / 1440) + 'H';
    }

    var st = document.createElement('style');
    st.textContent = [
        '.rp-line{display:flex;align-items:center;gap:8px;margin:0 0 12px;min-width:0;color:var(--ms-gt-444444,#444444)}',
        '.rp-line .rp-ic{font:700 .8rem/1 var(--ms-font-display,"Orbitron",sans-serif);color:var(--ms-ink,#111111)}',
        '.rp-line .rp-av{width:20px;height:20px;flex:0 0 20px;border:1px solid var(--ms-line,#111111);background:var(--ms-gbg-bbbbbb,#bbbbbb) center/cover no-repeat;display:block}',
        '.rp-line .rp-tx{min-width:0;font:700 .42rem/1.5 var(--ms-font-display,"Orbitron",sans-serif);letter-spacing:1.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '.rp-line .rp-tx a{color:var(--ms-ink,#111111);text-decoration:none}.rp-line .rp-tx a:hover{text-decoration:underline}',
        '.rp-line .rp-t{font:400 .95rem/1 var(--ms-font-mono,"VT323",monospace);color:var(--ms-gt-777777,#777777);white-space:nowrap}',
        '.rp-line::after{content:"";flex:1;height:1px;background:repeating-linear-gradient(90deg,var(--ms-gbg-999999,#999999) 0 4px,transparent 4px 7px);min-width:12px}',
        '.rp-wrap{display:inline-flex;align-items:center;gap:8px}',
        '.rp-count{display:inline-flex;align-items:center;gap:4px;font:700 .45rem var(--ms-font-display,"Orbitron",sans-serif);letter-spacing:1px;color:var(--ms-gt-666666,#666666);padding:0 4px}',
        '.rp-count.mine{color:var(--ms-ink,#111111)}'
    ].join('\n');
    document.head.appendChild(st);

    function link(n) { return '<a href="/profile.html?user=' + encodeURIComponent(n) + '">' + (n === me ? 'KAMU' : '@' + esc(n)) + '</a>'; }

    function strip(post) {
        var rp = post && post.repost, by = rp && Array.isArray(rp.by) ? rp.by.filter(function (b) { return b && typeof b.username === 'string'; }) : [];
        if (!by.length) return '';
        // kamu duluan di daftar, sisanya urutan waktu
        by = by.slice().sort(function (a, b) { return (b.username === me) - (a.username === me); });
        var first = by[0], names = by.slice(0, 2).map(function (b) { return link(b.username); }).join(', ');
        var more = by.length > 2 ? ' +' + (by.length - 2) : '';
        var av = isHttp(first.profilePic) ? ' style="background-image:url(\'' + encodeURI(first.profilePic).replace(/'/g, '%27') + '\')"' : '';
        return '<div class="rp-line"><span class="rp-ic" aria-hidden="true">&#10227;</span>' +
            '<a class="rp-av" href="/profile.html?user=' + encodeURIComponent(first.username) + '"' + av + ' aria-label="Profil ' + esc(first.username) + '"></a>' +
            '<span class="rp-tx">' + names + more + ' REPOSTED</span><span class="rp-t">' + esc(ago(rp.at)) + '</span></div>';
    }
    function chip(post) {
        var n = post && Number(post.repostCount) || 0;
        if (!n) return '';
        return '<span class="rp-count' + (post.repostedByMe ? ' mine' : '') + '" title="' + n + ' repost' + (post.repostedByMe ? ' (termasuk kamu)' : '') + '">&#10227; ' + n + '</span>';
    }

    window.MediRepost = { strip: strip, chip: chip };
})();
