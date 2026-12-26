#!/usr/bin/env python3
"""Pecah token abu-abu & garis menurut PERAN supaya tema gelap bisa memetakan tiap peran sendiri-sendiri:
   background*  -> --ms-gbg-XXXXXX   (permukaan)
   color/fill/stroke/caret... -> --ms-gt-XXXXXX   (teks & ikon)
   border*/outline*  -> --ms-gb-XXXXXX   (garis)
   box-shadow/text-shadow/filter: --ms-line -> --ms-shadow ; fill/stroke: --ms-line -> --ms-ink
   color: --ms-black -> --ms-tblack (teks hitam; terang di tema gelap) ; background: --ms-white -> --ms-surface
Nilai bawaan di theme.css SAMA dengan sebelumnya, jadi tema terang tidak berubah. Aman dijalankan ulang.
Pakai:  python3 tools/split-roles.py public"""
import re, sys, glob, os

PROPS = re.compile(r'(?<![\w-])(background(?:-color|-image)?|color|fill|stroke|caret-color|text-decoration-color|-webkit-text-fill-color|border(?:-top|-right|-bottom|-left)?(?:-color)?|outline(?:-color)?|column-rule|box-shadow|text-shadow|filter)(\s*:\s*)([^;{}"\'`]*)')

def role(prop):
    if prop.startswith('background'): return 'bg'
    if prop in ('color', 'fill', 'stroke', 'caret-color', 'text-decoration-color', '-webkit-text-fill-color'): return 't'
    if prop.startswith('border') or prop.startswith('outline') or prop == 'column-rule': return 'b'
    return 'shadow'

HEX = re.compile(r'#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b')

def gray(h):
    h = h.lower()
    if len(h) == 3: h = ''.join(c * 2 for c in h)
    return h if h[0:2] == h[2:4] == h[4:6] else None

def raw(val, r, prop):
    def one(m):
        g = gray(m.group(1))
        if not g: return m.group(0)
        orig = m.group(0)
        if g == 'ffffff':
            return 'var(--ms-surface,%s)' % orig if r == 'bg' else orig
        if g == '000000':
            return 'var(--ms-tblack,%s)' % orig if (r == 't' and prop == 'color') else (orig if r != 'shadow' else orig)
        if g == '111111':
            return {'t': 'var(--ms-ink,%s)', 'b': 'var(--ms-line,%s)', 'shadow': 'var(--ms-shadow,%s)'}.get(r, '%s') % orig
        k = {'bg': 'gbg', 't': 'gt', 'b': 'gb'}.get(r)
        return 'var(--ms-%s-%s,%s)' % (k, g, orig) if k else orig
    # jangan sentuh hex yang sudah di dalam var(...)
    out, i = [], 0
    for part in re.split(r'(var\([^()]*\))', val):
        out.append(part if part.startswith('var(') else HEX.sub(one, part))
    return ''.join(out)

def fix(m):
    prop, colon, val = m.group(1), m.group(2), m.group(3)
    r = role(prop)
    if r == 'bg':
        val = val.replace('var(--ms-g-', 'var(--ms-gbg-').replace('var(--ms-white,', 'var(--ms-surface,')
    elif r == 't':
        val = val.replace('var(--ms-g-', 'var(--ms-gt-')
        if prop == 'color': val = val.replace('var(--ms-black,', 'var(--ms-tblack,')
        if prop in ('fill', 'stroke'): val = val.replace('var(--ms-line,', 'var(--ms-ink,')
    elif r == 'b': val = val.replace('var(--ms-g-', 'var(--ms-gb-')
    else: val = val.replace('var(--ms-line,', 'var(--ms-shadow,')
    val = raw(val, r, prop)
    return prop + colon + val

def main(root):
    n = 0
    for f in sorted(glob.glob(os.path.join(root, '*.html')) + glob.glob(os.path.join(root, '*.css')) + glob.glob(os.path.join(root, '*.js'))):
        if f.endswith('theme.css'): continue
        s = open(f, encoding='utf8').read()
        t = PROPS.sub(fix, s)
        if t != s:
            open(f, 'w', encoding='utf8').write(t); n += 1; print('ubah', f)
    print(n, 'file')

if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'public')
