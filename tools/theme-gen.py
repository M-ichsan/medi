#!/usr/bin/env python3
"""Bangkitkan blok PERAN WARNA + TEMA GELAP di public/theme.css (bagian setelah penanda @@ROLES).
Mengumpulkan semua abu-abu yang dipakai --ms-gbg-/gt-/gb- di frontend, jadi token baru otomatis ikut.
Pakai:  python3 tools/theme-gen.py public"""
import re, sys, glob, os
root = sys.argv[1] if len(sys.argv) > 1 else 'public'
css = open(os.path.join(root, 'theme.css'), encoding='utf8').read()
MARK = '/* @@ROLES'
if MARK in css: css = css[:css.index(MARK)]
else:
    i = css.index('/* =================================================\n   PERAN WARNA'); css = css[:i]
css = css.rstrip() + '\n\n'

grays = set(re.findall(r'--ms-g-([0-9a-f]{6}):#', css))
for f in glob.glob(os.path.join(root, '*')):
    if not f.endswith(('.html', '.css', '.js')) or f.endswith('theme.css'): continue
    for m in re.finditer(r'--ms-(?:gbg|gt|gb)-([0-9a-f]{6})', open(f, encoding='utf8').read()): grays.add(m.group(1))
grays = sorted(grays)
v = lambda x: int(x[:2], 16)
hx = lambda n: '#%02x%02x%02x' % ((max(0, min(255, int(round(n)))),) * 3)
bg = lambda x: hx(0x16 + (255 - v(x)) * 0.42) if v(x) >= 0x90 else None
tx = lambda x: hx(255 - v(x)) if v(x) < 0x80 else None
def bd(x):
    n = v(x)
    if n < 0x80: return hx(min(0xa0, (255 - n) * 0.62))
    if n >= 0x90: return hx(0x20 + (255 - n) * 0.5)
o = [MARK + 'BEGIN (dibuat tools/theme-gen.py — jangan edit tangan) */',
"""/* PERAN WARNA: --ms-gbg-X = abu sebagai PERMUKAAN, --ms-gt-X = TEKS/IKON, --ms-gb-X = GARIS.
   Di tema terang nilainya sama persis dengan --ms-g-X. --ms-shadow = bayangan keras, --ms-tblack = teks hitam. */
:root{
    --ms-shadow:#111111;
    --ms-tblack:#000000;"""]
for k in ('gbg', 'gt', 'gb'):
    o += ['    --ms-%s-%s:#%s;' % (k, g, g) for g in grays]
o.append('}\n')
o.append("""/* TEMA GELAP — :root[data-theme="dark"] (tombol di Settings → TAMPILAN; lihat theme-init.js)
   Yang sudah hitam TETAP hitam; permukaan terang jadi abu sangat gelap; teks gelap jadi terang;
   garis hitam jadi abu terang supaya bentuk Y2K tetap terbaca. */
:root[data-theme="dark"]{
    color-scheme:dark;
    --ms-ink:#ececec;
    --ms-line:#8a8a8a;
    --ms-shadow:#000000;
    --ms-dark:#0b0b0b;
    --ms-surface:#202020;
    --ms-tblack:#f0f0f0;
    /* variabel lokal per halaman */
    --panel:#1d1d1d;
    --panel2:#262626;
    --soft:#a0a0a0;
    --mine-bubble:linear-gradient(180deg,#3a3a3a,#2e2e2e);
    --their-bubble:linear-gradient(180deg,#2a2a2a,#222222);""")
for fn, k in ((bg, 'gbg'), (tx, 'gt'), (bd, 'gb')):
    o += ['    --ms-%s-%s:%s;' % (k, g, fn(g)) for g in grays if fn(g)]
o.append('}\n')
o.append(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'theme-dark-extra.css'), encoding='utf8').read() if os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'theme-dark-extra.css')) else '')
o.append(MARK + 'END */\n')
open(os.path.join(root, 'theme.css'), 'w', encoding='utf8').write(css + '\n'.join(o))
print(len(grays), 'abu-abu')
