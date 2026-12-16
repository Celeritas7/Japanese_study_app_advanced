// JLPT Vocabulary Master - Theme picker
//
// Themes are pure CSS (css/themes.css). This module only stores the choice
// (localStorage `app_theme`, per device), sets <html data-theme>, and handles
// taps on [data-theme-pick] buttons (rendered in the More sheet by
// render-nav.js). index.html applies the saved theme before first paint.
//
// The click listener runs in the capture phase because the More sheet panel
// stops click propagation (onclick="event.stopPropagation()").

export const THEMES = [
  { key: 'yoru',    name: 'Yoru',    swatch: ['#0e1126', '#5c70f0'], meta: '#0e1126' },
  { key: 'matcha',  name: 'Matcha',  swatch: ['#0c1a13', '#1c9668'], meta: '#0c1a13' },
  { key: 'classic', name: 'Classic', swatch: ['#0f172a', '#059669'], meta: '#0f172a' },
];

export const DEFAULT_THEME = 'yoru';
const STORAGE_KEY = 'app_theme';

export function getTheme() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (THEMES.some(t => t.key === saved)) return saved;
  } catch (_) { /* storage blocked: fall through to default */ }
  return DEFAULT_THEME;
}

export function applyTheme(key) {
  const theme = THEMES.find(t => t.key === key) || THEMES.find(t => t.key === DEFAULT_THEME);
  document.documentElement.dataset.theme = theme.key;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme.meta);
  document.querySelectorAll('[data-theme-pick]').forEach(btn => {
    const on = btn.dataset.themePick === theme.key;
    btn.classList.toggle('themepick__btn--on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  return theme.key;
}

export function setTheme(key) {
  const applied = applyTheme(key);
  try { localStorage.setItem(STORAGE_KEY, applied); } catch (_) { /* not saved, still applied */ }
  return applied;
}

if (typeof document !== 'undefined') {
  applyTheme(getTheme());
  document.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('[data-theme-pick]');
    if (!btn) return;
    setTheme(btn.dataset.themePick);
  }, true);
}
