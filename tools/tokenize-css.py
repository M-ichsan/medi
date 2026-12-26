#!/usr/bin/env python3
"""Ubah warna & font literal di CSS menjadi variabel tema: var(--ms-xxx, <nilai asli>).
Nilai bawaan di theme.css SAMA dengan nilai asli, jadi tampilan tidak berubah; tema lain (mis. "Modern") cukup menimpa variabelnya.
Aman dijalankan ulang (nilai yang sudah var(...) dilewati). Pakai:  python3 tools/tokenize-css.py public
Cakupan: <style> di *.html, semua *.css, dan blok CSS yang disuntik lewat JS (post-card.js, story.js). Atribut style="" & string JS lain tidak disentuh."""
import re, sys, os, glob, collections

HEX = re.compile(r'(?<![&%\w])#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b')
DECL = re.compile(r'(?<=[{;])(\s*)([a-zA-Z-]+)(\s*:\s*)([^;{}]*)')
FONT = re.compile(r"""(['"])(Orbitron|VT323)\1(\s*,\s*(?:sans-serif|monospace))?""")
FONT_VAR = {'Orbitron': ('--ms-font-display', 'sans-serif'), 'VT323': ('--ms-font-mono', 'monospace')}

def norm(h):
    h = h[1:].lower()
    return '#' + (''.join(c * 2 for c in h) if len(h) == 3 else h)

def is_grey(h): return h[1:3] == h[3:5] == h[5:7]

def tokenize(css, counts):
    def decl(m):
        ws, prop, colon, val = m.groups()
        if 'var(--ms-' in val and not HEX.search(re.sub(r'var\([^)]*\)', '', val)) and not FONT.search(re.sub(r'var\([^)]*\)', '', val)):
            return m.group(0)
        if 'url(' in val: return m.group(0)
        p = prop.lower()
        def hexrep(hm):
            h = norm(hm.group(0))
            if h == '#111111':
                tok = '--ms-ink' if p in ('color', 'caret-color', '-webkit-text-fill-color') else '--ms-dark' if p.startswith('background') else '--ms-line'
            elif h == '#ffffff':
                tok = '--ms-on-dark' if p == 'color' else '--ms-surface' if p.startswith('background') else '--ms-white'
            elif h == '#000000': tok = '--ms-black'
            elif is_grey(h): tok = '--ms-g-' + h[1:]
            elif counts[h] >= 3: tok = '--ms-c-' + h[1:]
            else: return hm.group(0)
            return 'var(%s,%s)' % (tok, h)
        # jangan sentuh isi var(...) yang sudah ada
        parts = re.split(r'(var\([^)]*\))', val)
        parts = [x if x.startswith('var(') else HEX.sub(hexrep, x) for x in parts]
        val = ''.join(parts)
        def fontrep(fm):
            q, name, fb = fm.group(1), fm.group(2), fm.group(3)
            tok, gen = FONT_VAR[name]
            return 'var(%s,%s%s%s,%s)' % (tok, q, name, q, gen)
        parts = re.split(r'(var\([^)]*\))', val)
        parts = [x if x.startswith('var(') else FONT.sub(fontrep, x) for x in parts]
        return ws + prop + colon + ''.join(parts)
    return DECL.sub(decl, css)

def count_hex(css):
    c = collections.Counter()
    for m in DECL.finditer(css):
        if 'url(' in m.group(4): continue
        for h in HEX.findall(m.group(4)): c[norm(h)] += 1
    return c

def process_file(path, counts):
    src = open(path, encoding='utf8').read()
    if path.endswith('.css'):
        return tokenize(src, counts), None
    if path.endswith('.html'):
        return re.sub(r'(<style[^>]*>)(.*?)(</style>)', lambda m: m.group(1) + tokenize(m.group(2), counts) + m.group(3), src, flags=re.S), None
    if path.endswith('post-card.js'):
        a = src.index("st.textContent = ["); b = src.index("].join('\\n')", a)
        return src[:a] + tokenize(src[a:b], counts) + src[b:], None
    if path.endswith('story.js'):
        a = src.index("var css = ["); b = src.index("].join('\\n');", a)
        return src[:a] + tokenize(src[a:b], counts) + src[b:], None
    return src, None

def main(root):
    files = [f for f in glob.glob(os.path.join(root, '*.html')) + glob.glob(os.path.join(root, '*.css')) + [os.path.join(root, 'post-card.js'), os.path.join(root, 'story.js')] if os.path.basename(f) != 'theme.css']
    counts = collections.Counter()
    for f in files:
        s = open(f, encoding='utf8').read()
        if f.endswith('.html'): css = ''.join(re.findall(r'<style[^>]*>(.*?)</style>', s, re.S))
        elif f.endswith('.css'): css = s
        elif f.endswith('post-card.js'): css = s[s.index("st.textContent = ["):]
        else: css = s[s.index("var css = ["):s.index("].join('\\n');", s.index("var css = ["))]
        counts.update(count_hex(css))
    used = collections.Counter()
    for f in files:
        new, _ = process_file(f, counts)
        old = open(f, encoding='utf8').read()
        if new != old:
            open(f, 'w', encoding='utf8').write(new)
            used.update(re.findall(r'var\((--ms-[a-z0-9-]+),(#[0-9a-f]{6})\)', new))
    return used

if __name__ == '__main__':
    used = main(sys.argv[1] if len(sys.argv) > 1 else 'public')
    print(len(used), 'token dipakai')
    for (tok, val), n in sorted(used.items(), key=lambda x: -x[1]):
        print('  %s: %s;  /* %d */' % (tok, val, n))
