#!/usr/bin/env python3
"""Generate app/theme/skin.generated.css from legacy CSS.

The app's legacy stylesheets hard-code ~80 hex colours. Rather than rewriting
those files (which every open draft PR also appends to), this script reads
them, keeps only the colour declarations, maps each hex to a semantic design
token (app/theme/tokens.css) and writes an override layer that is loaded
after globals.css. Re-run it after a branch that adds CSS lands:

    python3 scripts/gen-theme-skin.py app/globals.css [other.css[::selector-regex] ...]

Rules for printable documents (.document-*, .doc-*) and @media print are
skipped on purpose: customer paperwork stays black-on-white paper.
"""
import colorsys, re, sys, pathlib

HEX = re.compile(r'#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b')
COLOR_PROPS = ('color', 'background', 'background-color', 'border', 'border-color', 'border-top', 'border-bottom',
               'border-left', 'border-right', 'border-top-color', 'border-bottom-color', 'border-left-color',
               'border-right-color', 'background-image', 'outline', 'outline-color', 'box-shadow', 'fill', 'stroke', 'caret-color',
               'text-decoration-color', 'accent-color')
SKIP_SEL = re.compile(r'\.document-|\.doc-|#print-document')

# Exact legacy hex -> token, by property family. (fg = text, bg = fills, bd = lines)
EXACT = {
  'light': {
    'fg': {'#fff': '--ff-on-primary', '#ffffff': '--ff-on-primary', '#efa66d': '--ff-brand', '#183440': '--ff-text', '#173440': '--ff-on-brand',
           '#c4d4da': '--ff-on-chrome-muted', '#e0e9ec': '--ff-on-chrome', '#9b4e21': '--ff-link', '#b5591c': '--ff-primary-text', '#56656f': '--ff-text-muted', '#4c606a': '--ff-text-muted',
           '#d87838': '--ff-primary-text', '#e8eef0': '--ff-on-chrome', '#9bb0b8': '--ff-on-chrome-muted'},
    'bg': {'#fff': '--ff-surface', '#ffffff': '--ff-surface', 'white': '--ff-surface', '#183440': '--ff-ink', '#214450': '--ff-chrome-2',
           '#3b5e6a': '--ff-chrome-active', '#33525e': '--ff-chrome-active', '#b5591c': '--ff-primary', '#d87838': '--ff-accent',
           '#efa66d': '--ff-brand', '#f2f5f6': '--ff-bg', '#f7fafb': '--ff-surface-2', '#f8fafb': '--ff-surface-2', '#fffaf4': '--ff-primary-soft'},
    'bd': {'#efa66d': '--ff-primary', '#b5591c': '--ff-primary', '#d87838': '--ff-accent', '#33525e': '--ff-chrome-active',
           '#183440': '--ff-ink'},
  },
  'dark': {
    'fg': {'#e8eef0': '--ff-text', '#d5e0e4': '--ff-text-2', '#9bb0b8': '--ff-text-muted', '#f3e3c2': '--ff-warning-text',
           '#cfe8d5': '--ff-success-text', '#8fd19e': '--ff-success-text'},
    'bg': {'#1b2c33': '--ff-surface', '#2d4550': '--ff-surface-2', '#163038': '--ff-surface-2', '#18302a': '--ff-success-soft',
           '#3a3020': '--ff-warning-soft', '#1f3a29': '--ff-success-soft', '#2a2218': '--ff-primary-soft'},
    'bd': {'#2d4550': '--ff-border', '#efa66d': '--ff-primary'},
  },
}

def norm(h):
    h = h.lower()
    if len(h) == 4: h = '#' + ''.join(c * 2 for c in h[1:])
    return h

def classify(h, fam):
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))
    hh, l, s = colorsys.rgb_to_hls(r, g, b)
    deg = hh * 360
    hue = None
    if s > 0.28:
        if deg < 15 or deg >= 345: hue = 'danger'
        elif deg < 40: hue = 'primary' if l < 0.6 or fam != 'bg' else 'primary'
        elif deg < 60: hue = 'warning'
        elif deg < 170: hue = 'success'
        elif deg < 205: hue = None  # brand teal-navy family = neutrals
        elif deg < 260 and s > 0.45: hue = 'info'
    if fam == 'fg':
        if hue == 'primary': return '--ff-primary-text'
        if hue in ('danger', 'success', 'warning', 'info'): return f'--ff-{hue}-text'
        if l > 0.75: return '--ff-on-chrome'
        if l < 0.2: return '--ff-text'
        if l < 0.34: return '--ff-text-2'
        return '--ff-text-muted'
    if fam == 'bg':
        if hue and l > 0.82: return '--ff-primary-soft' if hue == 'primary' else f'--ff-{hue}-soft'
        if hue: return '--ff-primary' if hue == 'primary' else f'--ff-{hue}'
        if l >= 0.975: return '--ff-surface'
        if l >= 0.9: return '--ff-surface-2'
        if l >= 0.8: return '--ff-surface-3'
        if l < 0.3: return '--ff-ink'
        return '--ff-text-muted'
    # borders / strokes
    if hue and l > 0.8: return '--ff-border'
    if hue: return '--ff-primary' if hue == 'primary' else f'--ff-{hue}'
    if l >= 0.88: return '--ff-border'
    if l >= 0.7: return '--ff-border-strong'
    return '--ff-text-muted'

def family(prop):
    if prop in ('color', 'caret-color', 'text-decoration-color'): return 'fg'
    if prop.startswith('background') or prop in ('accent-color',): return 'bg'
    return 'bd'

def token(hexval, prop, ctx, sel):
    h = norm(hexval)
    alpha = None
    if len(h) == 9: h, alpha = h[:7], int(h[7:], 16) / 255
    fam = family(prop)
    if prop == 'box-shadow' and alpha is not None and h in ('#173440', '#183440'):
        return f'color-mix(in srgb,var(--ff-shadow-color) {round(alpha * 100)}%,transparent)'
    if prop == 'fill': fam = 'fg' if re.search(r'axis|label|text', sel) else 'bg'
    if prop == 'color' and h in ('#fff', '#ffffff') and ctx == 'light' and re.search(r'header(?![-\w])|nav(?![-\w])', sel): t = '--ff-on-chrome'
    elif prop.startswith('background') and h == '#183440' and re.search(r'(^|[\s,>])header(?![-\w])', sel): t = '--ff-chrome'
    else: t = EXACT[ctx][fam].get(h) or EXACT['light'][fam].get(h) if ctx == 'light' else EXACT[ctx][fam].get(h)
    if not t:
        t = classify(h, fam)
        if ctx == 'dark':  # dark-only legacy rules: dark fills are just surfaces now
            r, g, b = (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))
            if colorsys.rgb_to_hls(r, g, b)[1] < 0.3 and fam == 'bg': t = '--ff-surface'
    if t == '--ff-accent' and fam == 'bg' and re.search(r'button|btn|bigLink', sel, re.I): t = '--ff-primary'  # solid buttons need AA text
    v = f'var({t})'
    if alpha is not None: v = f'color-mix(in srgb,{v} {round(alpha * 100)}%,transparent)'
    return v

def strip_comments(css): return re.sub(r'/\*.*?\*/', '', css, flags=re.S)

def parse(css, i=0):
    """Return list of (prelude, body) where body is str (decls) or list (nested)."""
    out = []
    n = len(css)
    while i < n:
        j = css.find('{', i); k = css.find('}', i)
        if k != -1 and (j == -1 or k < j): return out, k + 1
        if j == -1: break
        prelude = css[i:j].strip()
        if prelude.startswith('@'):
            inner, i = parse(css, j + 1)
            out.append((prelude, inner))
        else:
            e = css.find('}', j)
            out.append((prelude, css[j + 1:e]))
            i = e + 1
    return out, n

def convert(rules, ctx='light', media=None, only=None):
    lines = []
    for prelude, body in rules:
        if isinstance(body, list):
            if prelude.startswith('@media') and 'print' in prelude: continue
            if not prelude.startswith('@media'): continue
            sub_ctx = 'dark' if 'prefers-color-scheme:dark' in prelude.replace(' ', '') else ctx
            inner = convert(body, sub_ctx, prelude, only)
            if inner: lines.append(f'{prelude}{{\n' + '\n'.join('  ' + l for l in inner) + '\n}')
            continue
        sel = ' '.join(prelude.split())
        if not sel or SKIP_SEL.search(sel): continue
        if only and not re.search(only, sel): continue
        decls = []
        for d in body.split(';'):
            if ':' not in d: continue
            p, v = d.split(':', 1); p = p.strip().lower(); v = v.strip()
            if p not in COLOR_PROPS: continue
            has_white = p in ('background', 'background-color') and re.fullmatch(r'white(\s*!important)?', v)
            if not HEX.search(v) and not has_white: continue
            if has_white: nv = re.sub(r'white', 'var(--ff-surface)', v)
            else: nv = HEX.sub(lambda m: token('#' + m.group(1), p, ctx, sel), v)
            # var(--line, #hex) fallbacks: keep the var, swap only the fallback
            decls.append(f'{p}:{nv}')
        # White text on a dark solid that is not the primary: use --ff-on-ink so palettes
        # with dark-on-orange primaries (navy) keep AA contrast.
        joined = ';'.join(decls)
        if re.search(r'background(-color)?:var\(--ff-(ink|success|info|danger)\)', joined):
            decls = [d.replace('var(--ff-on-primary)', 'var(--ff-on-ink)') for d in decls]
        if decls: lines.append(f'{sel}{{{";".join(decls)}}}')
    return lines

def main(paths):
    seen, out = set(), []
    for arg in paths:
        arg, _, module = arg.partition('@@')  # 'X.module.css@@X' rewrites CSS-module classes
        p, _, only = arg.partition('::')  # 'file.css::^\.rp-' keeps only matching selectors
        css = strip_comments(pathlib.Path(p).read_text())
        if module:
            css = re.sub(r'[^{}]*:global\([^{}]*\{[^{}]*\}', '', css)
            # .board -> :root [class*="DispatchBoard_board__"] (Next/webpack local ident)
            def mod_sel(sel):
                sel = re.sub(r'\.([A-Za-z][\w-]*)', lambda m: f'[class*="{module}_{m.group(1)}__"]', sel)
                return ','.join(':root ' + x.strip() for x in sel.split(','))
            css = re.sub(r'([^{}@]+)\{', lambda m: (mod_sel(m.group(1)) if not m.group(1).strip().startswith('@') else m.group(1)) + '{', css)
        rules, _ = parse(css)
        for line in convert(rules, only=only or None):
            if line not in seen: seen.add(line); out.append(line)
    hdr = ('/* GENERATED by scripts/gen-theme-skin.py — do not edit by hand.\n'
           '   Maps legacy hard-coded colours to design tokens (app/theme/tokens.css). */\n')
    pathlib.Path('app/theme/skin.generated.css').write_text(hdr + '\n'.join(out) + '\n')
    print(f'{len(out)} rules')

if __name__ == '__main__': main(sys.argv[1:] or ['app/globals.css'])
