// Theme selection. FF_THEME picks the palette, FF_THEME_MODE the light/dark
// behaviour. Both are cosmetic only and safe to change per Vercel environment.
//   FF_THEME       navy (default; the owner 2026-11-19) | ember | slate
//   FF_THEME_MODE  light (default; best in direct sun) | dark | auto (follow the phone)
// Testers can preview others on any page with ?theme=ember&mode=dark (kept on
// that device until ?theme=default).
export const THEMES = ['navy', 'ember', 'slate'] as const;
export const DEFAULT_THEME: ThemeName = 'navy';
export type ThemeName = (typeof THEMES)[number];
export const THEME_MODES = ['light', 'dark', 'auto'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const THEME_LABELS: Record<ThemeName, string> = {
  ember: 'Forge Ember & Steel',
  navy: 'Deep Navy + Safety Orange',
  slate: 'Slate + Field Green',
};
// Browser/Android status-bar colour = the header chrome of each palette.
export const THEME_CHROME: Record<ThemeName, string> = { ember: '#14191f', navy: '#0a1f44', slate: '#1b262d' };

export function themeName(v = process.env.FF_THEME): ThemeName {
  const t = (v ?? '').trim().toLowerCase();
  return (THEMES as readonly string[]).includes(t) ? (t as ThemeName) : DEFAULT_THEME;
}
export function themeMode(v = process.env.FF_THEME_MODE): ThemeMode {
  const m = (v ?? '').trim().toLowerCase();
  return (THEME_MODES as readonly string[]).includes(m) ? (m as ThemeMode) : 'light';
}

// Runs before first paint: applies a ?theme= / ?mode= override (or a saved one).
export const THEME_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,q=new URLSearchParams(location.search),s=localStorage,T=${JSON.stringify(THEMES)},M=${JSON.stringify(THEME_MODES)};
var t=q.get('theme'),m=q.get('mode');
if(t==='default'){s.removeItem('ff-theme');s.removeItem('ff-mode');}
if(t&&T.indexOf(t)>-1)s.setItem('ff-theme',t);if(m&&M.indexOf(m)>-1)s.setItem('ff-mode',m);
var st=s.getItem('ff-theme'),sm=s.getItem('ff-mode');if(st&&T.indexOf(st)>-1)d.dataset.theme=st;if(sm&&M.indexOf(sm)>-1)d.dataset.mode=sm;}catch(e){}})();`;
