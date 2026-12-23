// JLPT Vocabulary Master - Bottom navigation + "More" sheet  (NEW FILE)
//
// Replaces the top tab strip (renderTabs) with a persistent bottom nav and a
// "More" bottom-sheet, so every section is reachable in 1–2 taps from any
// screen. Add the wiring described in PATCH.md to app.js and events.js.
//
// Colors are literal hex (this app does not load the design-system CSS tokens).
// The Theme row at the top of the More sheet is handled by js/theme.js, the
// Daily goal row by js/render-today.js.

import { THEMES, getTheme } from './theme.js';
import { renderGoalPicker } from './render-today.js';

// Line icons (stroke = currentColor) so the active tab takes the theme colour.
// Same five destinations as before; Home is called Today and SRS is called
// Review, as in the preview.
const ICONS = {
  home:  '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  study: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5M8 7h7"/>',
  srs:   '<path d="M20 11a8 8 0 0 0-14.9-4M4 4v4h4M4 13a8 8 0 0 0 14.9 4M20 20v-4h-4"/>',
  group: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  more:  '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
};

const NAV_ITEMS = [
  { key: 'home',  label: 'Today' },
  { key: 'study', label: 'Study' },
  { key: 'srs',   label: 'Review' },
  { key: 'group', label: 'Groups' },
  { key: 'more',  label: 'More' },
];

// Which nav slot lights up for the current app state.
function activeNavKey(app) {
  if (app.moreOpen) return 'more';
  if (app.currentTab === 'home') return app.homeView === 'groups' ? 'group' : 'home';
  if (app.currentTab === 'srs') return 'srs';
  if (app.currentTab === 'study') return 'study';
  return '';
}

export function renderBottomNav(app) {
  const active = activeNavKey(app);
  return `
    <nav class="appnav">
      ${NAV_ITEMS.map(it => {
        const on = it.key === active;
        return `
          <button type="button" class="appnav__item ${on ? 'appnav__item--active' : ''}" data-nav="${it.key}" ${on ? 'aria-current="page"' : ''}>
            <span class="appnav__icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[it.key]}</svg></span>
            <span class="appnav__label">${it.label}</span>
          </button>
        `;
      }).join('')}
    </nav>
  `;
}

// Long-tail modes that live in the sheet. data-more-mode is dispatched by
// app.navigateFromMore() (see PATCH.md). `tab:true` => selectTab, else
// navigateFromHome.
const MORE_MODES = [
  { key: 'self',    icon: '📝', glyph: false, name: 'My topics',     sub: 'Your own word lists',  color: '#a855f7' },
  { key: 'kanji',   icon: '漢', glyph: true,  name: 'Kanji',         sub: 'Textbook kanji',       color: '#ef4444' },
  { key: 'similar', icon: '🔗', glyph: false, name: 'Word Relations', sub: 'Synonyms & variants', color: '#6366f1', tab: true },
  { key: 'stories', icon: '📖', glyph: false, name: 'Kanji Stories', sub: 'Mnemonic breakdowns',  color: '#f59e0b', tab: true },
  { key: 'anime',   icon: '🎬', glyph: false, name: 'Anime Reader',  sub: 'Subtitle dictionary',  color: '#ef4444' },
  { key: 'script',  icon: '📜', glyph: false, name: 'Script Reader', sub: 'Your imports',         color: '#14b8a6' },
];

export function renderMoreSheet(app) {
  if (!app.moreOpen) return '';
  return `
    <div class="moresheet" data-more-close="1">
      <div class="moresheet__panel" onclick="event.stopPropagation()">
        <div class="moresheet__grip"></div>
        <div class="moresheet__label">Theme</div>
        ${renderThemePicker()}
        <div class="moresheet__label">Daily goal</div>
        ${renderGoalPicker()}
        <div class="moresheet__label">Roadmap</div>
        ${renderHubRow(app)}
        <div class="moresheet__label">More study modes</div>
        <div class="moresheet__list">
          ${MORE_MODES.map(m => {
            const iconFont = m.glyph ? 'font-family:\'Noto Sans JP\',sans-serif;font-weight:700;' : '';
            return `
              <button type="button" class="moresheet__row tap" data-more-mode="${m.key}">
                <div class="moresheet__icon" style="${iconFont} color:${m.color};
                  background:linear-gradient(135deg, ${m.color}30, ${m.color}15);
                  border-color:${m.color}50;">${m.icon}</div>
                <div class="moresheet__row-body">
                  <div class="moresheet__name">${m.name}</div>
                  <div class="moresheet__sub">${m.sub}</div>
                </div>
                <span class="moresheet__chev">›</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  `;
}

// "Connect to Roadmap" row: signs in to the Akatsuki hub (hub-login.html) so
// finished sessions tick the Roadmap task. Click wired in events.js
// ([data-hub-connect] → app.connectHub()).
function renderHubRow(app) {
  const on = app.hubSignedIn;
  const sub = on === null ? 'Checking connection…'
    : on ? 'Connected. Finished sessions tick the Roadmap task.'
    : 'Not connected. Sign in once so finished sessions reach Roadmap.';
  const dot = on ? '#10b981' : on === null ? 'rgb(var(--slate-500))' : '#f59e0b';
  return `
    <div class="moresheet__list" style="margin-bottom:14px;">
      <button type="button" class="moresheet__row tap" data-hub-connect="1">
        <div class="moresheet__icon" style="color:${dot}; background:linear-gradient(135deg, ${on ? '#10b98130' : 'rgba(148,163,184,0.18)'}, transparent); border-color:${dot};">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19c4 0 4-14 8-14s4 14 8 14"/><circle cx="4" cy="19" r="1.5"/><circle cx="20" cy="19" r="1.5"/></svg>
        </div>
        <div class="moresheet__row-body">
          <div class="moresheet__name">${on ? 'Connected to Roadmap' : 'Connect to Roadmap'}</div>
          <div class="moresheet__sub">${sub}</div>
        </div>
        <span class="moresheet__chev">›</span>
      </button>
    </div>
  `;
}

// Theme picker shown at the top of the More sheet. Taps are handled by
// js/theme.js (capture-phase listener), so no events.js wiring is needed.
function renderThemePicker() {
  const current = getTheme();
  return `
    <div class="themepick" role="group" aria-label="Theme">
      ${THEMES.map(t => {
        const on = t.key === current;
        return `
          <button type="button" class="themepick__btn ${on ? 'themepick__btn--on' : ''}" data-theme-pick="${t.key}" aria-pressed="${on}">
            <span class="themepick__swatch" style="background:linear-gradient(135deg, ${t.swatch[0]} 45%, ${t.swatch[1]});"></span>
            ${t.name}
          </button>
        `;
      }).join('')}
    </div>
  `;
}
