#!/usr/bin/env python3
"""Single source of truth for Field Oak colour palettes.

Writes app/theme/tokens.css and fails if any text/background pair the UI
uses drops below WCAG AA (4.5:1 for text, 3:1 for large text / UI parts).

    python3 scripts/gen-theme-tokens.py          # write + check
    python3 scripts/gen-theme-tokens.py --check  # check only
    (Oak Office keeps a byte-identical copy of this script and tokens.css.)
"""
import sys, pathlib

# Semantic roles. Every palette defines every role in light and dark.
P = {
 # 1. Forge Ember & Steel: forged-steel graphite chrome + ember orange.
 'ember': {
  'label': 'Forge Ember & Steel',
  'light': dict(bg='#f3f4f6', surface='#ffffff', surface_2='#eef1f4', surface_3='#e2e7ec', border='#dbe1e7', border_strong='#86919d',
    text='#0f1720', text_2='#1f2b37', text_muted='#4a5664', chrome='#14191f', chrome_2='#1c232b', chrome_active='#2d3743',
    on_chrome='#ffffff', on_chrome_muted='#b6c0cb', brand='#ff7a1a', on_brand='#14191f', ink='#1c232b', on_ink='#ffffff',
    primary='#c2410c', primary_hover='#9a3412', on_primary='#ffffff', primary_soft='#fff1e7', primary_text='#9a3412', accent='#ea580c', link='#9a3412',
    success='#15803d', success_soft='#e6f6ec', success_text='#14672f', warning='#b45309', warning_soft='#fdf3dc', warning_text='#7a3e06',
    danger='#b42318', danger_soft='#fdecea', danger_text='#9b1c12', info='#1d4ed8', info_soft='#e8efff', info_text='#1e40af', focus='#c2410c', shadow_color='#0f1720'),
  'dark': dict(bg='#0c0f13', surface='#151a20', surface_2='#1d242c', surface_3='#28313b', border='#2a333d', border_strong='#66737f',
    text='#f2f4f7', text_2='#dfe4ea', text_muted='#a5b0bc', chrome='#080a0d', chrome_2='#11151a', chrome_active='#252e38',
    on_chrome='#ffffff', on_chrome_muted='#a5b0bc', brand='#ff8a3d', on_brand='#14191f', ink='#e7ebef', on_ink='#11151a',
    primary='#f97316', primary_hover='#fb8a3c', on_primary='#140b04', primary_soft='#2b1a0f', primary_text='#fdab6c', accent='#fb8a3c', link='#fdab6c',
    success='#22c55e', success_soft='#10291a', success_text='#7ee2a1', warning='#f59e0b', warning_soft='#2c2210', warning_text='#fcd27a',
    danger='#f05a4f', danger_soft='#331614', danger_text='#ffaba4', info='#60a5fa', info_soft='#111f36', info_text='#a9cbff', focus='#fb8a3c', shadow_color='#000000'),
 },
 # 2. Deep Navy + Safety Orange (DEFAULT, the owner 2026-11-19): max glare punch; black text on safety orange.
 'navy': {
  'label': 'Deep Navy + Safety Orange',
  'light': dict(bg='#f1f4f9', surface='#ffffff', surface_2='#eaf0f7', surface_3='#dbe4ef', border='#d5deea', border_strong='#8090a8',
    text='#0a1628', text_2='#16263f', text_muted='#46566e', chrome='#0a1f44', chrome_2='#102a57', chrome_active='#1f3f78',
    on_chrome='#ffffff', on_chrome_muted='#b9c8e2', brand='#ff7a00', on_brand='#0a1628', ink='#0a1f44', on_ink='#ffffff',
    primary='#f25f00', primary_hover='#ff7a1a', on_primary='#111111', primary_soft='#fff0e3', primary_text='#a84400', accent='#f25f00', link='#0b4fb3',
    success='#167a3c', success_soft='#e5f5eb', success_text='#11632f', warning='#b45309', warning_soft='#fdf3dc', warning_text='#7a3e06',
    danger='#b42318', danger_soft='#fdecea', danger_text='#9b1c12', info='#0b4fb3', info_soft='#e6efff', info_text='#0b3f8f', focus='#0b4fb3', shadow_color='#0a1628'),
  'dark': dict(bg='#060e1c', surface='#0d1a2d', surface_2='#14243b', surface_3='#1d3150', border='#1f3352', border_strong='#5a7398',
    text='#f1f5fb', text_2='#dbe4f2', text_muted='#a3b3cc', chrome='#040a15', chrome_2='#0a1528', chrome_active='#1a2f52',
    on_chrome='#ffffff', on_chrome_muted='#a3b3cc', brand='#ff8a1f', on_brand='#0a1628', ink='#e3eaf5', on_ink='#0a1528',
    primary='#ff7a1a', primary_hover='#ff9447', on_primary='#111111', primary_soft='#2e1a08', primary_text='#ffad70', accent='#ff8a1f', link='#8ab8ff',
    success='#22c55e', success_soft='#0d2a1c', success_text='#7ee2a1', warning='#f59e0b', warning_soft='#2c2210', warning_text='#fcd27a',
    danger='#f05a4f', danger_soft='#331614', danger_text='#ffaba4', info='#60a5fa', info_soft='#0f2142', info_text='#a9cbff', focus='#8ab8ff', shadow_color='#000000'),
 },
 # 3. Slate + Field Green: calm, outdoorsy; closest to "lawn".
 'slate': {
  'label': 'Slate + Field Green',
  'light': dict(bg='#f2f4f3', surface='#ffffff', surface_2='#ecf0ee', surface_3='#dfe6e3', border='#d7dfdb', border_strong='#83928c',
    text='#0f1a17', text_2='#1e2c28', text_muted='#4a5a55', chrome='#1b262d', chrome_2='#23313a', chrome_active='#344753',
    on_chrome='#ffffff', on_chrome_muted='#b7c5cc', brand='#4ade80', on_brand='#0f1a17', ink='#23313a', on_ink='#ffffff',
    primary='#15803d', primary_hover='#116632', on_primary='#ffffff', primary_soft='#e7f5ec', primary_text='#11632f', accent='#16a34a', link='#11632f',
    success='#15803d', success_soft='#e6f6ec', success_text='#14672f', warning='#b45309', warning_soft='#fdf3dc', warning_text='#7a3e06',
    danger='#b42318', danger_soft='#fdecea', danger_text='#9b1c12', info='#1d4ed8', info_soft='#e8efff', info_text='#1e40af', focus='#15803d', shadow_color='#0f1a17'),
  'dark': dict(bg='#0b100e', surface='#131b18', surface_2='#1a2420', surface_3='#24312c', border='#26332e', border_strong='#62756e',
    text='#eff5f2', text_2='#dae5e0', text_muted='#a2b4ad', chrome='#070b0a', chrome_2='#0f1613', chrome_active='#203029',
    on_chrome='#ffffff', on_chrome_muted='#a2b4ad', brand='#4ade80', on_brand='#0f1a17', ink='#e4ece8', on_ink='#0f1613',
    primary='#22c55e', primary_hover='#4ade80', on_primary='#04150b', primary_soft='#0f2a1a', primary_text='#86efac', accent='#4ade80', link='#86efac',
    success='#22c55e', success_soft='#0f2a1a', success_text='#86efac', warning='#f59e0b', warning_soft='#2c2210', warning_text='#fcd27a',
    danger='#f05a4f', danger_soft='#331614', danger_text='#ffaba4', info='#60a5fa', info_soft='#111f36', info_text='#a9cbff', focus='#4ade80', shadow_color='#000000'),
 },
}
DEFAULT = 'navy'

# (foreground, background, minimum ratio)
PAIRS = [(f, b, 4.5) for f in ('text', 'text_2', 'text_muted', 'link', 'primary_text') for b in ('bg', 'surface', 'surface_2')]
PAIRS += [('text_muted', 'surface_3', 4.5), ('on_primary', 'primary', 4.5), ('on_primary', 'primary_hover', 4.5), ('on_ink', 'ink', 4.5),
  ('on_chrome', 'chrome', 4.5), ('on_chrome', 'chrome_2', 4.5), ('on_chrome', 'chrome_active', 4.5), ('on_chrome_muted', 'chrome', 4.5), ('on_chrome_muted', 'chrome_2', 4.5),
  ('brand', 'chrome', 4.5), ('on_brand', 'brand', 4.5), ('primary_text', 'primary_soft', 4.5),
  ('success_text', 'success_soft', 4.5), ('warning_text', 'warning_soft', 4.5), ('danger_text', 'danger_soft', 4.5), ('info_text', 'info_soft', 4.5),
  ('success_text', 'surface', 4.5), ('danger_text', 'surface', 4.5), ('info_text', 'surface', 4.5), ('warning_text', 'surface', 4.5),
  ('on_ink', 'success', 3.0), ('primary', 'surface', 3.0), ('focus', 'surface', 3.0), ('focus', 'bg', 3.0), ('border_strong', 'surface', 3.0)]

def lum(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    c = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

def ratio(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)

def check():
    bad, rows = [], []
    for name, pal in P.items():
        for mode in ('light', 'dark'):
            t = pal[mode]
            for f, b, need in PAIRS:
                r = ratio(t[f], t[b]); rows.append((name, mode, f, b, r, need))
                if r < need: bad.append(f'{name}/{mode}: {f} on {b} = {r:.2f} (< {need})')
    return bad, rows

def block(t):
    return '\n'.join(f'  --ff-{k.replace("_", "-")}:{v};' for k, v in t.items())

def css():
    out = ['/* GENERATED by scripts/gen-theme-tokens.py — edit the palettes there.',
           '   Palette = data-theme on <html> (FF_THEME); mode = data-mode (FF_THEME_MODE: light | dark | auto). */', '',
           ':root{', '  color-scheme:light;',
           '  --ff-font:"Inter",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;',
           '  --ff-font-mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;',
           '  --ff-fs-xs:12px;--ff-fs-sm:13px;--ff-fs-base:14px;--ff-fs-md:16px;--ff-fs-lg:18px;--ff-fs-xl:22px;--ff-fs-2xl:28px;',
           '  --ff-lh:1.45;--ff-weight-semibold:600;--ff-weight-bold:700;',
           '  --ff-space-1:4px;--ff-space-2:8px;--ff-space-3:12px;--ff-space-4:16px;--ff-space-5:20px;--ff-space-6:24px;--ff-space-8:32px;',
           '  --ff-radius-sm:8px;--ff-radius-md:10px;--ff-radius-lg:14px;--ff-radius-pill:999px;',
           '  --ff-tap:44px;--ff-tap-field:48px;',
           '  --ff-shadow-sm:0 1px 2px color-mix(in srgb,var(--ff-shadow-color) 8%,transparent);',
           '  --ff-shadow-md:0 1px 2px color-mix(in srgb,var(--ff-shadow-color) 6%,transparent),0 4px 14px color-mix(in srgb,var(--ff-shadow-color) 7%,transparent);',
           '  --ff-shadow-lg:0 12px 32px color-mix(in srgb,var(--ff-shadow-color) 18%,transparent);',
           '}']
    # Default palette also on bare :root so an unknown FF_THEME still renders.
    for name, pal in P.items():
        sel_l = f':root[data-theme="{name}"]' + (',:root:not([data-theme])' if name == DEFAULT else '')
        out += ['', f'/* {pal["label"]} */', sel_l + '{', block(pal['light']), '}']
        sel_d = f':root[data-theme="{name}"][data-mode="dark"]' + (',:root:not([data-theme])[data-mode="dark"]' if name == DEFAULT else '')
        out += [sel_d + '{', '  color-scheme:dark;', block(pal['dark']), '}']
        auto = f':root[data-theme="{name}"][data-mode="auto"]' + (',:root:not([data-theme])[data-mode="auto"]' if name == DEFAULT else '')
        out += ['@media(prefers-color-scheme:dark){', auto + '{', '  color-scheme:dark;', block(pal['dark']), '}', '}']
    return '\n'.join(out) + '\n'

if __name__ == '__main__':
    bad, rows = check()
    worst = sorted(rows, key=lambda r: r[4] / r[5])[:6]
    for n, m, f, b, r, need in worst: print(f'  tightest: {n}/{m} {f} on {b} {r:.2f}:1 (need {need})')
    if bad: print('WCAG FAIL:\n  ' + '\n  '.join(bad)); sys.exit(1)
    print(f'WCAG AA ok: {len(rows)} pairs across {len(P)} palettes x 2 modes')
    if '--check' not in sys.argv:
        out = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else 'app/theme/tokens.css'
        pathlib.Path(out).write_text(css()); print('wrote', out)
