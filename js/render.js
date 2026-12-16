// JLPT Vocabulary Master - Render Functions (Study Tab)

import { LEVEL_COLORS, TEST_TYPES, TAB_ICONS } from './config.js';
import { getMarking, getStatsByLevel, getAvailableWeekDays, escapeHtml, renderTappableSentence } from './utils.js';
import { getWordGroupBadges } from './render-relations.js';
import { findWordInSentence } from './render-kanji.js';

// Dynamic font size for kanji display based on character count
function kanjiFontSize(text) {
  const len = [...(text || '')].length;
  if (len <= 2) return 'font-size:4rem;';
  if (len === 3) return 'font-size:3.2rem;';
  if (len === 4) return 'font-size:2.8rem;';
  if (len === 5) return 'font-size:2.4rem;';
  return 'font-size:2rem;'; // 6+ chars
}

// Kept local to this file (not utils.js): imports are unversioned, so a
// warm-cache visitor could pair a fresh render.js with a stale utils.js,
// and a missing named export would stop the whole app from loading.

/**
 * Split a meaning with circled sense markers into its senses.
 * "①to be solved ②to loosen" → ['to be solved', 'to loosen']
 * Returns [] when there are fewer than two senses.
 */
export function splitSenses(meaning) {
  if (!meaning || !/[①-⑳]/.test(meaning)) return [];
  const senses = meaning
    .split(/[①-⑳]/)
    .map(s => s.replace(/\u200B/g, '').trim())
    .filter(Boolean);
  return senses.length >= 2 ? senses : [];
}

/**
 * Render a meaning as HTML — a numbered list for polysemous meanings,
 * escaped plain text otherwise.
 */
export function renderMeaning(meaning) {
  const senses = splitSenses(meaning);
  if (!senses.length) return escapeHtml(meaning || '');
  return `<ol class="meaning-senses">${senses.map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ol>`;
}


// Hint display (edit via ✏ sheet)
function renderHintLine(word, revealStep) {
  if (revealStep < 1 || !word.hint) return '';
  return `<p class="hint-text mb-3 animate-fadeIn">\uD83D\uDCA1 ${escapeHtml(word.hint)}</p>`;
}

// What will the next reveal step show?
function nextRevealLabel(word, currentStep, testType, hasContext) {
  const hasHint = !!word?.hint;
  let next = currentStep + 1;
  if (next === 1 && !hasHint) next++;
  if (next === 2 && !hasContext) next++;
  
  if (testType === 'kanji') {
    if (next <= 1) return 'hint';
    if (next <= 2) return 'context';
    if (next <= 3) return 'reading';
    return 'meaning';
  } else if (testType === 'reading') {
    if (next <= 1) return 'hint';
    if (next <= 2) return 'context';
    return 'kanji';
  } else {
    if (next <= 1) return 'hint';
    if (next <= 2) return 'context';
    if (next <= 3) return 'reading';
    return 'kanji';
  }
}

// ===== WORD ALERT FORM =====

export function renderWordAlertForm(app) {
  if (!app.wordAlertTarget) return '';
  const { kanji, hiragana, meaning } = app.wordAlertTarget;
  
  const types = [
    { key: 'wrong_reading', icon: 'あ', label: 'Wrong Reading', desc: 'Hiragana is wrong' },
    { key: 'wrong_meaning', icon: '英', label: 'Wrong Meaning', desc: 'Meaning is wrong' },
    { key: 'bad_sentence', icon: '文', label: 'Bad Sentence', desc: 'Context/sentence issue' },
    { key: 'not_a_word', icon: '✕', label: 'Not a Word', desc: 'This is a sentence, not a word' },
  ];
  
  return `
    <div class="fixed inset-0 z-[200] bg-black/70 flex items-center justify-center p-4" id="wordAlertOverlayBg">
      <div class="bg-slate-800 rounded-2xl p-5 w-full max-w-sm animate-slideIn border border-slate-600">
        <div class="flex items-center justify-between mb-4">
          <h3 class="text-white font-bold text-lg">\uD83D\uDEA9 Flag Word Issue</h3>
          <button id="closeWordAlertBtn" class="text-slate-400 hover:text-white text-xl">\u2715</button>
        </div>
        
        <div class="bg-slate-900 rounded-xl p-3 mb-4">
          <div class="flex items-center gap-3">
            <span class="text-2xl font-bold text-white">${kanji}</span>
            <span class="text-blue-400">${hiragana}</span>
          </div>
          <div class="text-amber-300 text-sm mt-1">${meaning}</div>
        </div>
        
        <div class="mb-4">
          <label class="text-slate-400 text-xs block mb-2">Issue Type</label>
          <div class="grid grid-cols-2 gap-2">
            ${types.map(t => `
              <button data-word-alert-type="${t.key}" class="p-2 rounded-lg text-center transition-all text-xs ${
                app.wordAlertType === t.key ? 'bg-red-500 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
              }">
                <div class="text-base mb-0.5">${t.icon}</div>
                <div class="font-bold">${t.label}</div>
                <div class="opacity-70 text-[10px]">${t.desc}</div>
              </button>
            `).join('')}
          </div>
        </div>
        
        <div class="mb-4">
          <label class="text-slate-400 text-xs block mb-2">Comment (what's wrong?)</label>
          <textarea id="wordAlertCommentInput" rows="3" placeholder="e.g. Reading should be すじがうかぶ not すじがうかぶ..."
            class="w-full bg-slate-900 text-white px-3 py-2 rounded-xl border border-slate-600 focus:border-red-500 focus:outline-none text-sm resize-none">${app.wordAlertComment || ''}</textarea>
        </div>
        
        <button id="submitWordAlertBtn" class="w-full py-3 bg-red-500 text-white font-bold rounded-xl hover:bg-red-600 disabled:opacity-50" ${app.wordAlertSaving ? 'disabled' : ''}>
          ${app.wordAlertSaving ? 'Saving...' : '\uD83D\uDEA9 Submit Flag'}
        </button>
      </div>
    </div>
  `;
}

// ===== COMMON RENDERS =====

export function renderLoading() {
  return `
    <div class="min-h-screen flex items-center justify-center">
      <div class="text-center">
        <div class="w-20 h-20 bg-gradient-to-br from-emerald-500 to-teal-500 rounded-2xl flex items-center justify-center text-white mx-auto mb-4">
          <span class="text-3xl font-bold">学</span>
        </div>
        <p class="text-white animate-pulse">Loading...</p>
      </div>
    </div>
  `;
}

export function renderLogin() {
  return `
    <div class="min-h-screen flex items-center justify-center p-4">
      <div class="w-full max-w-sm">
        <div class="text-center mb-8">
          <div class="w-24 h-24 bg-gradient-to-br from-emerald-500 to-teal-500 rounded-2xl flex items-center justify-center text-white mx-auto mb-4 shadow-lg">
            <span class="text-4xl font-bold">学</span>
          </div>
          <h1 class="text-2xl font-bold text-white mb-2">JLPT Vocabulary Master</h1>
          <p class="text-slate-400">Study - Review - Master</p>
        </div>
        
        <div class="bg-white rounded-2xl p-6 shadow-xl">
          <h2 class="text-lg font-semibold text-gray-800 mb-4 text-center">Sign in to start</h2>
          <button id="loginBtn" class="w-full flex items-center justify-center gap-3 px-4 py-3 bg-white border-2 border-slate-200 rounded-xl hover:bg-slate-50 transition-all">
            <svg class="w-5 h-5" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
            </svg>
            <span class="font-medium text-gray-700">Continue with Google</span>
          </button>
          
          <div class="relative my-4">
            <div class="absolute inset-0 flex items-center">
              <div class="w-full border-t border-slate-300"></div>
            </div>
            <div class="relative flex justify-center text-sm">
              <span class="px-2 bg-white text-slate-500">or</span>
            </div>
          </div>
          
          <button id="guestModeBtn" class="w-full flex items-center justify-center gap-3 px-4 py-3 bg-slate-100 border-2 border-slate-200 rounded-xl hover:bg-slate-200 transition-all">
            <svg class="w-5 h-5 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/>
            </svg>
            <span class="font-medium text-slate-700">Continue as Guest</span>
          </button>
        </div>
      </div>
    </div>
  `;
}

export function renderHeader(app) {
  const modeLabel = app.isGuestMode ? ' • Guest Mode' : '';
  const authDot = app.user 
    ? `<span class="text-emerald-400 text-[10px]">● ${app.user.email?.split('@')[0] || 'logged in'}</span>` 
    : '<span class="text-red-400 text-[10px]">● not logged in</span>';
  
  // Admin: show for known admin user ID OR guest mode (same person)
  const ADMIN_ID = 'd469efb7-f9e1-4b49-8b14-75a42b4d22e0';
  const isAdmin = app.user?.id === ADMIN_ID || app.isGuestMode;
  
  return `
    <header class="bg-slate-800 px-4 py-3 flex items-center justify-between">
      <div class="flex items-center gap-3">
        <div class="w-10 h-10 bg-gradient-to-br from-emerald-500 to-teal-500 rounded-xl flex items-center justify-center text-white">
          <span class="text-lg font-bold">学</span>
        </div>
        <div>
          <h1 class="text-white font-bold">JLPT Vocabulary</h1>
          <p class="text-slate-400 text-xs">${app.vocabulary.length} words${app.syncing ? ' • Syncing...' : ''}${modeLabel} ${authDot}</p>
        </div>
      </div>
      <div class="flex items-center gap-2">
        ${isAdmin ? `
          <a href="data-manager.html" id="adminBtn" class="text-amber-400 hover:text-amber-300 p-2 transition-colors" title="Data Manager (Admin)">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/>
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/>
            </svg>
          </a>
        ` : ''}
        <button id="signOutBtn" class="text-slate-400 hover:text-white p-2" title="${app.isGuestMode ? 'Exit Guest Mode' : 'Sign Out'}">
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"/>
          </svg>
        </button>
      </div>
    </header>
  `;
}

export function renderTabs(currentTab) {
  // Tabs are top-frequency shortcuts only \u2014 the full mode list (Relations,
  // Anime, Scripts, Stories, etc.) lives in the Home grid. When the user is
  // inside one of those removed destinations, no strip tab is active and
  // they navigate back via the Home tab.
  const tabs = [
    { id: 'home', label: 'Home', icon: TAB_ICONS.home },
    { id: 'study', label: 'Study', icon: TAB_ICONS.study },
    { id: 'srs', label: 'SRS', icon: TAB_ICONS.srs }
  ];
  
  return `
    <nav class="bg-slate-800 border-b border-slate-700 flex">
      ${tabs.map(t => t.href
        ? `<a href="${t.href}" class="flex-1 py-3 px-2 text-center transition-all text-slate-400 hover:text-white" style="text-decoration:none">
            <span class="text-lg">${t.icon}</span>
            <span class="text-xs block mt-1">${t.label}</span>
          </a>`
        : `<button data-tab="${t.id}" class="flex-1 py-3 px-2 text-center transition-all ${currentTab === t.id ? 'tab-active' : 'text-slate-400 hover:text-white'}">
            <span class="text-lg">${t.icon}</span>
            <span class="text-xs block mt-1">${t.label}</span>
          </button>`
      ).join('')}
    </nav>
  `;
}

export function renderStudySubTabs(currentSubTab) {
  const subTabs = [
    { id: 'goi', label: 'Goi' },
    { id: 'kanji', label: 'Kanji' },
    { id: 'self_study', label: 'My topics' }
  ];
  
  return `
    <div class="bg-slate-700 px-4 py-2">
      <div class="flex gap-2 justify-center">
        ${subTabs.map(t => `
          <button data-study-subtab="${t.id}" class="px-5 py-2 rounded-full font-medium text-sm transition-all ${currentSubTab === t.id ? 'subtab-active' : 'bg-slate-600 text-slate-300 hover:bg-slate-500'}">
            ${t.label}
          </button>
        `).join('')}
      </div>
    </div>
  `;
}

// ===== LEVEL SELECTOR =====

// Goi setup: two plain questions (which words, how to test) and one Start
// bar that stays on screen. "Mix from levels" replaces the old All Equal /
// Custom toggle: the preset chips set every level at once and each level row
// has − / + plus its own number box, so both old modes still work. "One
// chapter" sends you to the same week/day picker as before (data-level).
// Every hook the events code uses is kept: data-study-preset,
// #studyLevelN1..N3, #startStudyQuickBtn, data-test-type, data-level,
// #resumeStudyBtn, #discardStudyBtn.
const GOI_LEVELS = [
  { id: 'N1', bg: 'bg-rose-500' },
  { id: 'N2', bg: 'bg-amber-500' },
  { id: 'N3', bg: 'bg-emerald-500' },
];
const GOI_PRESETS = [5, 10, 15, 20, 30];

export function goiTotal(app) {
  return Object.values(app.studyLevelCounts).reduce((a, b) => a + (parseInt(b) || 0), 0);
}

export function goiStartLabel(app) {
  const total = goiTotal(app);
  const test = (TEST_TYPES[app.selectedTestType]?.label || '').split(' ')[0];
  return total > 0 ? `Start · ${total} words · ${test}` : 'Add some words first';
}

function renderResumeCard(app) {
  try {
    const raw = localStorage.getItem('study_session');
    if (!raw) return '';
    const s = JSON.parse(raw);
    const savedDate = s.savedAt?.slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);
    if (savedDate !== today || !s.words?.length) return '';
    const isResults = s.view === 'results';
    const progress = (s.currentIndex || 0) + 1;
    const total = s.words.length;
    return `
      <div class="goi-card goi-card--accent p-4 mb-5 flex items-center gap-3">
        <div class="flex-1 min-w-0">
          <div class="text-white font-bold">${isResults ? 'Session finished' : 'Carry on where you stopped'}</div>
          <div class="text-slate-400 text-sm">${isResults ? total + ' words reviewed' : progress + ' of ' + total + ' words'}</div>
        </div>
        <button id="resumeStudyBtn" class="goi-btn goi-btn--primary px-4">${isResults ? 'See results' : 'Resume'}</button>
        <button id="discardStudyBtn" class="goi-btn goi-btn--ghost w-11" aria-label="Discard the saved session">✕</button>
      </div>`;
  } catch { return ''; }
}

// Your own topics, shown on the Study tab's first screen so they are never
// more than one tap away. Hidden when you have none.
function renderTopicStrip(app) {
  const topics = app.selfStudyTopics || [];
  if (!topics.length) return '';
  return `
    <div class="mb-5">
      <div class="flex items-center justify-between mb-2">
        <h3 class="goi-step">My topics</h3>
        <button data-study-subtab="self_study" class="text-sm text-slate-400 px-2 py-1">See all</button>
      </div>
      <div class="goi-card overflow-hidden">
        ${topics.map((t, i) => {
          const n = (app.selfStudyWords || []).filter(w => w.topic_id === t.id).length;
          return `
            <div class="flex items-center gap-3 px-4 py-3 ${i ? 'border-t border-slate-700' : ''}">
              <span class="goi-tile">${escapeHtml(t.topic_icon || '📚')}</span>
              <span class="flex-1 min-w-0">
                <span class="block text-white font-bold truncate">${escapeHtml(t.topic_name)}</span>
                <span class="block text-slate-400 text-sm">${n} words</span>
              </span>
              ${n ? `<button data-topic-study="${escapeHtml(String(t.id))}" class="goi-btn goi-btn--primary px-4">Study</button>` : ''}
            </div>`;
        }).join('')}
      </div>
    </div>`;
}

export function renderLevelSelector(app) {
  const levels = GOI_LEVELS.map(l => ({ ...l, words: app.vocabulary.filter(v => v.level === l.id).length }));
  const isMix = app.goiSource !== 'chapter';
  const counts = app.studyLevelCounts;
  const allSame = counts.N1 === counts.N2 && counts.N2 === counts.N3 ? counts.N1 : null;
  const total = goiTotal(app);
  const test = TEST_TYPES[app.selectedTestType] || TEST_TYPES.kanji;

  const sourceCard = (id, title, sub) => `
    <button data-goi-source="${id}" aria-pressed="${(id === 'mix') === isMix}" class="goi-choice ${(id === 'mix') === isMix ? 'goi-choice--on' : ''}">
      <span class="block font-bold text-white">${title}</span>
      <span class="block text-sm text-slate-400 mt-1">${sub}</span>
    </button>`;

  return `
    <div class="goi-setup p-4 animate-fadeIn flex-1 overflow-auto">
      <div class="max-w-md mx-auto">
        ${renderResumeCard(app)}
        ${renderTopicStrip(app)}

        <h3 class="goi-step mb-2">1 · Which words?</h3>
        <div class="grid grid-cols-2 gap-2 mb-3">
          ${sourceCard('mix', 'Mix from levels', 'Random words from N1, N2 and N3')}
          ${sourceCard('chapter', 'One chapter', 'A week and day from the book')}
        </div>

        ${isMix ? `
          <div class="goi-card p-3 mb-2">
            <div class="text-slate-400 text-sm mb-2">Same for every level</div>
            <div class="flex gap-2">
              ${GOI_PRESETS.map(n => `
                <button data-study-preset="${n}" aria-pressed="${allSame === n}" class="goi-chip ${allSame === n ? 'goi-chip--on' : ''}">${n}</button>
              `).join('')}
            </div>
          </div>
          <div class="goi-card overflow-hidden mb-5">
            ${levels.map((l, i) => {
              const c = parseInt(counts[l.id]) || 0;
              return `
                <div class="flex items-center gap-3 px-3 py-3 ${i ? 'border-t border-slate-700' : ''}">
                  <span class="w-11 h-11 ${l.bg} rounded-xl flex items-center justify-center text-white font-extrabold flex-shrink-0">${l.id}</span>
                  <span class="flex-1 min-w-0">
                    <span class="block text-white font-bold">JLPT ${l.id}</span>
                    <span class="block text-slate-400 text-sm">${c ? l.words + ' words' : 'Off · tap + to include'}</span>
                  </span>
                  <button data-study-step="${l.id}" data-step="-5" class="goi-step-btn" aria-label="Fewer ${l.id} words" ${c <= 0 ? 'disabled' : ''}>−</button>
                  <input type="number" inputmode="numeric" id="studyLevel${l.id}" min="0" max="${l.words}" value="${c}"
                    class="goi-count" aria-label="${l.id} words">
                  <button data-study-step="${l.id}" data-step="5" class="goi-step-btn" aria-label="More ${l.id} words" ${c >= l.words ? 'disabled' : ''}>+</button>
                </div>`;
            }).join('')}
          </div>
        ` : `
          <div class="goi-card p-4 mb-5">
            <div class="text-slate-400 text-sm mb-3">Pick a level. Next you choose the week and day.</div>
            <div class="grid grid-cols-3 gap-2">
              ${levels.map(l => `
                <button data-level="${l.id}" class="py-3 rounded-xl ${l.bg} text-white font-bold">${l.id}</button>
              `).join('')}
            </div>
          </div>
        `}

        <h3 class="goi-step mb-2">2 · How to test them?</h3>
        <div class="goi-card p-1.5 grid grid-cols-3 gap-1.5 mb-2" role="group" aria-label="Test type">
          ${Object.entries(TEST_TYPES).map(([key, t]) => `
            <button data-test-type="${key}" aria-pressed="${app.selectedTestType === key}" class="goi-seg ${app.selectedTestType === key ? 'goi-seg--on' : ''}">
              <span class="text-lg leading-none">${t.icon}</span>
              <span class="text-sm">${t.label.split(' ')[0]}</span>
            </button>
          `).join('')}
        </div>
        <p class="text-slate-400 text-sm mb-1">${escapeHtml(test.desc)}. You can switch this during the session too.</p>

        ${isMix ? `
          <div class="goi-startbar">
            <button id="startStudyQuickBtn" class="goi-start" ${total === 0 ? 'disabled' : ''}>
              <span data-goi-start-label>${goiStartLabel(app)}</span>
            </button>
          </div>
        ` : ''}
      </div>
    </div>
  `;
}

// ===== WEEK/DAY SELECTOR =====

export function renderWeekDaySelector(app) {
  const stats = getStatsByLevel(app.vocabulary, app.markings, app.selectedLevel, app.markingCategories);
  const weekDays = getAvailableWeekDays(app.vocabulary, app.selectedLevel);
  const levelColor = LEVEL_COLORS[app.selectedLevel] || LEVEL_COLORS['ALL'];
  
  return `
    <div class="p-4 animate-fadeIn flex-1 overflow-auto">
      <div class="max-w-lg mx-auto">
        <div class="flex items-center gap-3 mb-6">
          <button id="backToLevelBtn" class="text-white hover:bg-slate-700 p-2 rounded-lg">← Back</button>
          <div class="w-12 h-12 ${levelColor.bg} rounded-xl flex items-center justify-center text-white font-bold">
            ${app.selectedLevel === 'ALL' ? 'ALL' : app.selectedLevel}
          </div>
          <div>
            <h1 class="text-lg font-bold text-white">${app.selectedLevel === 'ALL' ? 'All Levels' : app.selectedLevel} Study</h1>
            <p class="text-slate-400 text-sm">${stats.total} words</p>
          </div>
        </div>
        
        <!-- Test Type -->
        <div class="bg-slate-800 rounded-xl p-4 mb-4">
          <h3 class="text-sm text-slate-400 mb-3">Test Type</h3>
          <div class="grid grid-cols-3 gap-2">
            ${Object.entries(TEST_TYPES).map(([key, t]) => `
              <button data-test-type="${key}" class="p-3 rounded-xl text-center transition-all ${app.selectedTestType === key ? 'bg-blue-500 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'}">
                <span class="text-xl block mb-1">${t.icon}</span>
                <span class="text-xs">${t.label.split(' ')[0]}</span>
              </button>
            `).join('')}
          </div>
        </div>
        
        <!-- Category Filter -->
        <div class="bg-slate-800 rounded-xl p-4 mb-4">
          <h3 class="text-sm text-slate-400 mb-3">Filter by Category</h3>
          <div class="flex flex-wrap gap-2 justify-center">
            ${Object.entries(app.markingCategories).map(([k, v]) => `
              <button data-category="${k}" class="category-btn flex flex-col items-center p-2 rounded-xl min-w-[50px] ${app.selectedCategory === parseInt(k) ? v.color + ' text-white' : 'bg-slate-700 text-slate-300'}">
                <span class="text-lg">${v.icon}</span>
                <span class="text-xs mt-1">${stats[k] || 0}</span>
              </button>
            `).join('')}
          </div>
        </div>
        
        <!-- Week/Day Select -->
        <div class="bg-white rounded-xl p-4 shadow-lg">
          <h3 class="text-sm text-slate-600 mb-3">Select Chapter</h3>
          <select id="weekDaySelect" class="w-full p-3 border rounded-xl bg-white text-gray-800">
            <option value="">All ${app.selectedLevel === 'ALL' ? '' : app.selectedLevel + ' '}Words (${stats.total})</option>
            ${weekDays.map(wd => `<option value="${wd.label}">${wd.label} (${wd.count} words)</option>`).join('')}
          </select>
          
          <!-- Word Limit -->
          <div class="mt-4 p-3 bg-slate-50 rounded-xl">
            <div class="flex items-center justify-between mb-2">
              <div>
                <div class="text-sm font-medium text-gray-700">Word Limit</div>
                <div class="text-xs text-gray-400">0 = all words</div>
              </div>
              <input type="number" id="studyWordLimit" min="0" max="${stats.total}" value="${app.studyWordLimit || 0}" 
                class="w-20 p-2 text-center border-2 border-slate-300 rounded-lg font-bold text-lg focus:outline-none focus:ring-2 focus:ring-emerald-500" placeholder="0">
            </div>
            <div class="flex gap-1.5 flex-wrap">
              ${[0,5,10,15,20,30,50].map(n => `<button data-study-limit-chip="${n}" class="px-3 py-1.5 text-xs font-bold rounded-lg ${(app.studyWordLimit || 0) === n ? 'bg-emerald-500 text-white' : 'bg-white text-gray-600 hover:bg-emerald-100'} border transition-all">${n === 0 ? 'All' : n}</button>`).join('')}
            </div>
          </div>
          
          <button id="startStudyBtn" class="w-full mt-4 py-4 bg-emerald-500 text-white font-bold rounded-xl hover:bg-emerald-600 transition-all">
            Start Study
          </button>
        </div>
      </div>
    </div>
  `;
}

// ===== WORD LIST =====

export function renderWordList(app) {
  let words = app.selectedLevel === 'ALL' ? app.vocabulary : app.vocabulary.filter(v => v.level === app.selectedLevel);
  if (app.selectedWeekDay) words = words.filter(w => w.weekDayLabel === app.selectedWeekDay);
  if (app.selectedCategory !== null) words = words.filter(w => getMarking(app.markings, w) === app.selectedCategory);
  
  const catInfo = app.selectedCategory !== null ? app.markingCategories[app.selectedCategory] : { label: 'All', icon: '📋', color: 'bg-slate-500' };
  
  return `
    <div class="flex-1 flex flex-col overflow-hidden">
      <div class="bg-slate-800 p-4 border-b border-slate-700">
        <div class="flex items-center gap-3">
          <button id="backToWeekDayBtn" class="text-white hover:bg-slate-700 p-2 rounded-lg">← Back</button>
          <div>
            <h2 class="text-white font-bold">${catInfo.label}</h2>
            <p class="text-slate-400 text-sm">${words.length} words</p>
          </div>
        </div>
      </div>
      
      ${words.length > 0 ? `
        <div class="bg-slate-800 px-4 py-3 border-b border-slate-700">
          <button id="studyFilteredBtn" class="w-full py-3 bg-emerald-500 text-white font-bold rounded-xl hover:bg-emerald-600">
            Study These ${words.length} Words
          </button>
        </div>
      ` : ''}
      
      <div class="flex-1 overflow-auto hide-scrollbar p-4">
        ${words.length === 0 ? `
          <div class="text-center py-12">
            <p class="text-2xl text-slate-500 mb-2">${catInfo.icon}</p>
            <p class="text-slate-400">No words in this category</p>
          </div>
        ` : `
          <div class="space-y-2">
            ${words.map(w => {
              const m = getMarking(app.markings, w);
              const mInfo = app.markingCategories[m];
              const kanjiEsc = escapeHtml(w.kanji || w.raw);
              return `
                <div class="bg-white rounded-xl p-4 shadow ${mInfo.border} border-l-4">
                  <div class="flex items-center justify-between">
                    <div class="flex-1">
                      <div class="flex items-center gap-2 mb-1">
                        <span class="text-xl font-bold text-gray-800">${w.kanji || w.raw}</span>
                        <span class="text-gray-500">${w.hiragana || ''}</span>
                        <button data-open-story="${kanjiEsc}" data-story-hiragana="${w.hiragana || ''}" data-story-meaning="${escapeHtml(w.meaning)}" class="text-purple-500 hover:text-purple-700 text-xs px-1.5 py-0.5 rounded bg-purple-50 border border-purple-200">📖</button>
                        <button data-flag-word="${kanjiEsc}" data-flag-word-hiragana="${w.hiragana || ''}" data-flag-word-meaning="${escapeHtml(w.meaning)}" class="text-red-400 hover:text-red-600 text-xs px-1.5 py-0.5 rounded bg-red-50 border border-red-200">🚩</button>
                      </div>
                      <p class="text-sm text-gray-600 truncate">${w.meaning}</p>
                    </div>
                    <div class="flex gap-1 ml-2">
                      ${Object.entries(app.markingCategories).map(([k, v]) => `
                        <button data-mark-kanji="${kanjiEsc}" data-mark-value="${m === parseInt(k) ? 0 : parseInt(k)}" 
                          class="w-8 h-8 rounded-lg flex items-center justify-center text-sm transition-all ${m === parseInt(k) ? v.color + ' text-white ring-2 ring-gray-400' : 'bg-gray-100 hover:bg-gray-200'}">
                          ${v.icon}
                        </button>
                      `).join('')}
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    </div>
  `;
}

// ===== FLASHCARD =====

export function renderFlashcard(app) {
  if (app.studyWords.length === 0) {
    return `
      <div class="flex-1 flex items-center justify-center p-4">
        <div class="text-center">
          <p class="text-2xl text-white mb-4">No words found</p>
          <button id="backToWeekDayBtn" class="px-6 py-3 bg-slate-700 text-white rounded-xl">← Back</button>
        </div>
      </div>
    `;
  }
  
  const word = app.studyWords[app.currentIndex];
  const marking = getMarking(app.markings, word);
  const markInfo = app.markingCategories[marking] || app.markingCategories[0];
  const levelColor = LEVEL_COLORS[word.level] || LEVEL_COLORS['ALL'];
  const kanjiEsc = escapeHtml(word.kanji || word.raw);

  // Active study hides the app header (and its gear), so surface a compact
  // gear in the position row instead. Same admin gate as renderHeader; the
  // ADMIN_ID constant is duplicated locally per the existing renderHeader
  // pattern (consolidation into config.js is tracked tech debt, not in scope).
  const ADMIN_ID = 'd469efb7-f9e1-4b49-8b14-75a42b4d22e0';
  const isAdmin = app.user?.id === ADMIN_ID || app.isGuestMode;

  // Phase 2 — Sentence carousel. When the word has ≥1 linked sentence, the
  // yellow box pages through them via app.sentenceCarouselIdx. This re-derives
  // context from kanjiSentenceMap and intentionally OVERRIDES any pre-baked
  // word.sentence_before/after (startKanjiStudy bakes only sentence[0]), so the
  // carousel works on both the Goi and Kanji study paths.
  let ctxBefore = '';
  let ctxAfter = '';
  let sentenceTotal = 0;
  let sentenceIdx = 0;

  if (app.kanjiSentenceMap && app.kanjiWords) {
    const kanji = word.kanji || word.raw || '';
    // Resolve unified word ID (same resolution as the previous live fallback)
    let uid = (word.id && app.kanjiWords.some(kw => kw.id === word.id)) ? word.id : null;
    if (!uid) { const match = app.kanjiWords.find(w => w.kanji === kanji); uid = match?.id; }
    const raw = uid ? app.kanjiSentenceMap[uid] : null;
    if (raw && raw.length > 0) {
      // Stable pill order: rating desc, then verified > unverified. Mirrors
      // renderSentencePanel's comparator so the pill's N/M matches the panel.
      const statusOrder = { verified: 0, corrected: 1, unverified: 2, rejected: 3 };
      const sorted = [...raw].sort((a, b) => {
        const r = (b.rating || 0) - (a.rating || 0);
        if (r !== 0) return r;
        return (statusOrder[a.verified] ?? 2) - (statusOrder[b.verified] ?? 2);
      });
      sentenceTotal = sorted.length;
      sentenceIdx = Math.min(app.sentenceCarouselIdx || 0, sentenceTotal - 1);
      const sentText = sorted[sentenceIdx]?.sentence || '';
      const match = findWordInSentence(sentText, kanji);
      if (match) {
        ctxBefore = sentText.substring(0, match.idx);
        ctxAfter = sentText.substring(match.idx + match.matchLen);
      } else {
        // Word not locatable in this sentence — show it whole so the box stays
        // consistent with the pill counter (never falls back to a stale [0]).
        ctxAfter = sentText;
      }
    }
  }

  // No linked sentences: fall back to pre-baked / supporting-word context.
  if (!ctxBefore && !ctxAfter) {
    ctxBefore = word.sentence_before || word.supporting_word_1 || '';
    ctxAfter = word.sentence_after || word.supporting_word_2 || '';
  }

  const hasContext = ctxBefore || ctxAfter;

  // Card slide-in plays when the word changes, not on every reveal tap
  // (every tap re-renders the whole screen). _fcLastKey is render-only state.
  const fcKey = `${app.currentIndex}:${word.kanji || word.raw || ''}`;
  const fcEnter = app._fcLastKey !== fcKey;
  app._fcLastKey = fcKey;

  // Carousel pill — only rendered when >1 linked sentence exists.
  const carouselPillHtml = sentenceTotal > 1 ? `
    <div class="sentence-carousel-pill absolute top-2 right-2 flex items-center gap-1 bg-amber-900/80 text-amber-50 text-xs font-semibold px-2 py-1 rounded-full" style="z-index: 10;">
      <button data-carousel-prev aria-label="Previous sentence" class="w-6 h-6 flex items-center justify-center rounded-full hover:bg-amber-800 transition-colors ${sentenceIdx === 0 ? 'opacity-40 pointer-events-none' : ''}">◀</button>
      <span class="px-0.5 tabular-nums">${sentenceIdx + 1}/${sentenceTotal}</span>
      <button data-carousel-next data-carousel-total="${sentenceTotal}" aria-label="Next sentence" class="w-6 h-6 flex items-center justify-center rounded-full hover:bg-amber-800 transition-colors ${sentenceIdx >= sentenceTotal - 1 ? 'opacity-40 pointer-events-none' : ''}">▶</button>
    </div>` : '';
  
  return `
    <div class="flex-1 flex flex-col overflow-hidden fc-root">
      <!-- Header -->
      <div class="bg-slate-800 px-4 py-3 flex items-center justify-between">
        <button id="backToWeekDayBtn" class="text-white hover:bg-slate-700 px-3 py-2 rounded-lg">← Back</button>
        <div class="text-center">
          <div class="flex items-center justify-center gap-2">
            <span class="px-2 py-1 ${levelColor.bg} text-white text-xs rounded font-bold">${word.level || 'Self'}</span>
            <span class="text-accent-soft font-bold">${word.weekDayLabel || ''}</span>
          </div>
          <span class="text-slate-400 text-sm">${app.currentIndex + 1} / ${app.studyWords.length}</span>
        </div>
        <!-- Mark indicator removed in active study (the Change Rating panel
             below the card shows the same state via its highlighted button).
             A w-10 slot is kept so the position counter stays centered. -->
        <div class="w-10 flex justify-end">
          ${isAdmin ? `
            <a href="data-manager.html" class="text-amber-400 hover:text-amber-300 w-8 h-8 flex items-center justify-center rounded-lg transition-colors" title="Data Manager (Admin)" aria-label="Admin">
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/>
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/>
              </svg>
            </a>
          ` : ''}
        </div>
      </div>
      
      <!-- Test Type Selector -->
      <div class="bg-slate-800 px-4 py-2 border-b border-slate-700">
        <div class="flex justify-center gap-2">
          ${Object.entries(TEST_TYPES).map(([key, t]) => `
            <button data-test-type="${key}" class="px-3 py-1.5 rounded-lg text-sm transition-all ${app.selectedTestType === key ? 'bg-accent text-white font-semibold' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'}">
              ${t.icon} ${t.label.split(' ')[0]}
            </button>
          `).join('')}
        </div>
      </div>
      
      <!-- Card Content -->
      <div class="flex-1 flex flex-col items-center justify-start p-4 overflow-auto">
        <div class="w-full max-w-2xl">
          <div class="${fcEnter ? 'fc-enter' : ''}">
          ${renderFlashcardContent(app, word, hasContext, ctxBefore, ctxAfter, carouselPillHtml)}
          </div>
          
          <!-- Story + Add Sentence + Flag Buttons -->
          <div class="flex gap-2 mb-3">
            <button data-open-story="${kanjiEsc}" data-story-hiragana="${word.hiragana || ''}" data-story-meaning="${escapeHtml(word.meaning)}" 
              class="flex-1 py-3 rounded-xl font-semibold flex items-center justify-center gap-2 transition-all story-btn hover:opacity-80">
              📖 Kanji Story
            </button>
            <button id="openAddSentenceSheetBtn" 
              class="px-4 py-3 rounded-xl font-semibold flex items-center justify-center transition-all bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20">
              ✏️
            </button>
            <button data-flag-word="${kanjiEsc}" data-flag-word-hiragana="${word.hiragana || ''}" data-flag-word-meaning="${escapeHtml(word.meaning)}"
              class="px-4 py-3 rounded-xl font-semibold flex items-center justify-center transition-all bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500/20">
              🚩
            </button>
          </div>
          
          <!-- Rating (same categories and same tap-again-to-clear behaviour as before;
               labels and colours come from app.markingCategories) -->
          ${(() => {
            const current = app.markingCategories[marking];
            const status = marking > 0 && current
              ? `${current.icon} ${escapeHtml(current.label)} · tap it again to clear`
              : 'Not rated yet';
            return `
          <div class="fc-rating rounded-2xl p-3 mb-4">
            <div class="flex items-center justify-between mb-2 px-1">
              <p class="text-slate-300 text-sm font-semibold">Rating</p>
              <p class="text-slate-400 text-xs">${status}</p>
            </div>
            <div class="grid grid-cols-3 gap-2">
              ${Object.entries(app.markingCategories).filter(([k]) => parseInt(k) > 0).map(([k, v]) => {
                const on = marking === parseInt(k);
                return `
                <button data-mark-kanji="${kanjiEsc}" data-mark-value="${on ? 0 : parseInt(k)}" aria-pressed="${on}"
                  class="fc-rate rounded-xl px-1 py-2 flex flex-col items-center justify-center gap-0.5 ${on ? v.color + ' fc-rate--on' : ''}">
                  <span class="text-lg leading-none">${v.icon}</span>
                  <span class="text-sm font-medium leading-tight text-center">${escapeHtml(v.label)}</span>
                </button>`;
              }).join('')}
            </div>
          </div>`;
          })()}
          
          <!-- Navigation -->
          <div class="flex gap-3">
            <button id="prevWordBtn" class="flex-1 py-4 bg-slate-700 text-white rounded-xl hover:bg-slate-600 disabled:opacity-50" ${app.currentIndex === 0 ? 'disabled' : ''}>← Prev</button>
            <button id="randomWordBtn" class="px-6 py-4 bg-purple-600 text-white rounded-xl hover:bg-purple-500">\uD83C\uDFB2</button>
            ${app.currentIndex >= app.studyWords.length - 1
              ? `<button id="finishStudyBtn" class="flex-1 py-4 bg-gradient-to-r from-emerald-500 to-teal-500 text-white rounded-xl font-bold hover:opacity-90">\u2714 Finish</button>`
              : `<button id="nextWordBtn" class="flex-1 py-4 bg-accent text-white rounded-xl font-semibold hover:opacity-90">Next \u2192</button>`
            }
          </div>
          
          <!-- Progress -->
          <div class="fc-progress mt-4 rounded-full h-2 overflow-hidden">
            <div class="fc-progress__fill h-full rounded-full transition-all" style="width: ${((app.currentIndex + 1) / app.studyWords.length) * 100}%"></div>
          </div>
          
          <!-- Extra content slot (sentence panel, etc.) -->
          <div id="flashcardExtraContent"></div>
        </div>
      </div>
    </div>
  `;
}

export function renderStudyResults(app) {
  const words = app.studyWords || [];
  if (words.length === 0) return '<div class="p-4 text-center text-white">No words in session</div>';
  
  // Count markings
  const markCounts = {};
  for (let k = 0; k <= 6; k++) markCounts[k] = 0;
  words.forEach(w => {
    const m = getMarking(app.markings, w);
    markCounts[m] = (markCounts[m] || 0) + 1;
  });
  
  return `
    <div class="p-4 animate-fadeIn flex-1 overflow-auto">
      <div class="max-w-md mx-auto">
        <div class="text-center mb-5">
          <div class="text-4xl mb-2">\u2705</div>
          <h1 class="text-xl font-bold text-white mb-1">Session Complete</h1>
          <p class="text-slate-400 text-sm">${words.length} words reviewed</p>
        </div>
        
        <!-- Marking Distribution -->
        <div class="bg-slate-800 rounded-xl p-4 mb-4">
          <p class="text-slate-400 text-xs text-center mb-3 font-semibold uppercase tracking-wider">Marking Distribution</p>
          ${Object.entries(app.markingCategories).map(([k, cat]) => {
            const count = markCounts[parseInt(k)] || 0;
            if (count === 0) return '';
            const pct = Math.round(count / words.length * 100);
            return `
              <div class="flex items-center gap-3 mb-2">
                <div class="w-7 h-7 ${cat.color} rounded-lg flex items-center justify-center text-white text-xs flex-shrink-0">${cat.icon}</div>
                <div class="flex-1 min-w-0">
                  <div class="flex items-center justify-between mb-1">
                    <span class="text-xs text-slate-300">${cat.label}</span>
                    <span class="text-xs text-slate-400">${count}</span>
                  </div>
                  <div class="bg-slate-700 rounded-full h-1.5">
                    <div class="${cat.color} rounded-full h-1.5 transition-all" style="width:${pct}%"></div>
                  </div>
                </div>
              </div>`;
          }).join('')}
        </div>
        
        <!-- Actions -->
        <div class="space-y-2 mb-4">
          <button id="reviewAgainBtn" class="w-full py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 bg-slate-700 text-white hover:bg-slate-600 transition-all">
            \uD83D\uDD04 Review Again (same order)
          </button>
          <button id="shuffleRestartBtn" class="w-full py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 bg-purple-600 text-white hover:bg-purple-500 transition-all">
            \uD83D\uDD00 Shuffle & Restart
          </button>
          ${Object.entries(markCounts).filter(([k, c]) => c > 0 && parseInt(k) >= 3).map(([k, c]) => {
            const cat = app.markingCategories[parseInt(k)];
            return `<button data-review-marking="${k}" class="w-full py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 ${cat.color} text-white hover:opacity-90 transition-all">
              ${cat.icon} Review ${cat.label} only (${c} words)
            </button>`;
          }).join('')}
          <button id="backToWordListBtn" class="w-full py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 bg-slate-800 text-slate-400 border border-slate-600 hover:bg-slate-700 transition-all">
            \u2190 Back to Word List
          </button>
        </div>
        
        <!-- Session History -->
        ${(() => {
          const studySessions = app.getTodayStudySessions();
          const today = app.getTodayPractice();
          const totalWords = Object.keys(today.words || {}).length;
          
          if (studySessions.length <= 1) return '';
          return `
            <div class="bg-slate-800 rounded-xl p-4 mb-4">
              <div class="flex items-center justify-between mb-3">
                <p class="text-slate-400 text-xs font-semibold uppercase tracking-wider">Today\u2019s Sessions (${studySessions.length})</p>
                <span class="text-xs text-emerald-400">${totalWords} total words</span>
              </div>
              ${studySessions.map((s, i) => {
                const time = new Date(s.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                const isCurrent = i === studySessions.length - 1;
                return `
                  <div class="flex items-center gap-3 p-2 rounded-lg mb-1 ${isCurrent ? 'bg-emerald-500/10 border border-emerald-500/20' : 'bg-slate-700/30'}">
                    <span class="text-xs text-slate-500 w-12">${time}</span>
                    <span class="text-xs ${isCurrent ? 'text-emerald-400 font-bold' : 'text-slate-300'}">Session ${i + 1}</span>
                    <span class="text-xs text-slate-400">${s.wordCount} words</span>
                    ${isCurrent ? '<span class="text-[10px] text-emerald-400 ml-auto">\u25C0 current</span>' : ''}
                  </div>`;
              }).join('')}
              <button id="reviewAllTodayBtn" class="w-full mt-3 py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 bg-gradient-to-r from-amber-500 to-orange-500 text-white hover:opacity-90 transition-all">
                \uD83D\uDCDA Review ALL today\u2019s words (${totalWords})
              </button>
            </div>`;
        })()}
        
        <!-- Word List -->
        <div class="bg-slate-800 rounded-xl p-4">
          <p class="text-slate-400 text-xs font-semibold uppercase tracking-wider mb-3">Today\u2019s Words (${words.length})</p>
          <div class="space-y-1 max-h-80 overflow-y-auto">
            ${words.map(w => {
              const m = getMarking(app.markings, w);
              const cat = app.markingCategories[m] || app.markingCategories[0];
              return `
                <div class="flex items-center gap-2 p-2 rounded-lg bg-slate-700/50">
                  <span class="text-sm flex-shrink-0">${cat.icon}</span>
                  <span class="text-base font-bold text-white min-w-[60px]">${escapeHtml(w.kanji || w.raw || '')}</span>
                  <span class="text-xs text-blue-400">${escapeHtml(w.hiragana || '')}</span>
                  <span class="text-xs text-slate-400 flex-1 truncate">${escapeHtml(w.meaning || w.meaning_en || '')}</span>
                </div>`;
            }).join('')}
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderFlashcardContent(app, word, hasContext, ctxBefore, ctxAfter, carouselPillHtml = '') {
  const type = app.selectedTestType;
  
  // Build tappable versions of context for tap-to-save
  const wordKanji = word.kanji || word.raw || '';
  // PERF: Use pre-built set from app instead of rebuilding per render
  const knownKanjiSet = app.knownKanjiSet || new Set();
  const tappableBefore = ctxBefore ? renderTappableSentence(ctxBefore, wordKanji, knownKanjiSet) : '';
  const tappableAfter = ctxAfter ? renderTappableSentence(ctxAfter, wordKanji, knownKanjiSet) : '';
  
  // Badge HTML for word group relations (rendered inside sentence box on yellow bg)
  const badges = getWordGroupBadges(app, word);
  const badgeHtml = badges.length > 0
    ? `<div class="badge-row">${badges.map(b => `
        <button data-view-group="${b.group.id}" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all hover:opacity-80"
          style="background:${b.info.hex}; color:white; border:none; opacity:0.85;">
          ${b.info.icon} ${b.memberCount} ${b.info.label.toLowerCase()}
        </button>
      `).join('')}</div>`
    : '';
  
  if (type === 'kanji') {
    // Kanji Recognition: Kanji → Hint → Context → Hiragana → Meaning
    return `
      <!-- Sentence Box: Kanji always visible, context grows in -->
      <div class="sentence-box rounded-2xl p-6 mb-4">
        ${badgeHtml}
        ${carouselPillHtml}
        <div class="sentence-box-scroll">
          <p class="text-center leading-relaxed">
            ${app.revealStep >= 2 && tappableBefore ? `<span class="context-text sentence-tappable">${tappableBefore}</span>` : ''}
            <span class="kanji-highlight mx-1" style="${kanjiFontSize(word.kanji || word.raw)}">${word.kanji || word.raw}</span>
            ${app.revealStep >= 2 && tappableAfter ? `<span class="context-text sentence-tappable">${tappableAfter}</span>` : ''}
          </p>
        </div>
      </div>
      
      <!-- Reveal Box (tappable) -->
      <div class="reveal-box rounded-2xl shadow-xl overflow-hidden mb-4 cursor-pointer" id="revealBox">
        <div class="p-6 text-center min-h-[180px] flex flex-col items-center justify-center">
          ${renderHintLine(word, app.revealStep)}
          ${app.revealStep >= 2 && hasContext ? `<p class="text-slate-400 text-sm mb-3 animate-fadeIn">\uD83D\uDCDD Supporting words shown above</p>` : ''}
          ${app.revealStep >= 3 ? `<p class="text-2xl text-blue-600 mb-3 animate-fadeIn">${word.hiragana || ''}</p>` : ''}
          ${app.revealStep >= 4 ? `<div class="text-xl text-emerald-700 font-medium animate-fadeIn">${renderMeaning(word.meaning)}</div>` : ''}
          ${app.revealStep < 4 ? `
            <p class="text-slate-400 text-sm mt-4">
              \uD83D\uDC46 Tap to reveal ${nextRevealLabel(word, app.revealStep, 'kanji', hasContext)}
            </p>
          ` : ''}
        </div>
      </div>
    `;
  } else if (type === 'reading') {
    // Reading Recognition: Hiragana+Meaning → Hint → Context → Kanji
    return `
      <!-- Sentence Box: Hiragana + Meaning always visible -->
      <div class="sentence-box rounded-2xl p-6 mb-4">
        ${badgeHtml}
        ${carouselPillHtml}
        <div class="sentence-box-scroll">
          <p class="reading-display text-blue-700 font-bold mb-2">${word.hiragana || ''}</p>
          <div class="meaning-display text-amber-800">${renderMeaning(word.meaning)}</div>
          ${app.revealStep >= 2 && hasContext ? `
            <div class="mt-3 text-center animate-fadeIn">
              <span class="context-text sentence-tappable">${tappableBefore}</span>
              <span class="text-red-500 font-bold mx-1">\uFF1F</span>
              <span class="context-text sentence-tappable">${tappableAfter}</span>
            </div>
          ` : ''}
        </div>
      </div>
      
      <!-- Reveal Box (tappable) -->
      <div class="reveal-box rounded-2xl shadow-xl overflow-hidden mb-4 cursor-pointer" id="revealBox">
        <div class="p-6 text-center min-h-[180px] flex flex-col items-center justify-center">
          ${renderHintLine(word, app.revealStep)}
          ${app.revealStep >= 2 && hasContext ? `<p class="text-slate-400 text-sm mb-3 animate-fadeIn">\uD83D\uDCDD Supporting words shown above</p>` : ''}
          ${app.revealStep >= 3 ? `<p class="kanji-highlight animate-fadeIn" style="${kanjiFontSize(word.kanji || word.raw)}">${word.kanji || word.raw}</p>` : ''}
          ${app.revealStep < 3 ? `
            <p class="text-slate-400 text-sm mt-4">
              \uD83D\uDC46 Tap to reveal ${nextRevealLabel(word, app.revealStep, 'reading', hasContext)}
            </p>
          ` : ''}
        </div>
      </div>
    `;
  } else {
    // Writing Test: Meaning → Canvas → Hint → Context → Hiragana → Kanji
    return `
      <!-- Sentence Box: Meaning always visible -->
      <div class="sentence-box rounded-2xl p-6 mb-4">
        ${badgeHtml}
        ${carouselPillHtml}
        <div class="sentence-box-scroll">
          <div class="meaning-display text-amber-800 font-bold text-center">${renderMeaning(word.meaning)}</div>
        </div>
      </div>
      
      <!-- Writing Canvas -->
      <div class="canvas-container mb-4">
        <canvas id="writingCanvas" width="400" height="200" class="w-full bg-white rounded-xl"></canvas>
        <div class="canvas-controls">
          <button id="clearCanvasBtn" class="px-3 py-1 bg-slate-600 text-white text-sm rounded-lg hover:bg-slate-500">Clear</button>
        </div>
        <div class="absolute bottom-2 left-3 text-slate-400 text-xs">\u270D\uFE0F Draw kanji here</div>
      </div>
      
      <!-- Reveal Box (tappable) -->
      <div class="reveal-box rounded-2xl shadow-xl overflow-hidden mb-4 cursor-pointer" id="revealBox">
        <div class="p-6 text-center min-h-[180px] flex flex-col items-center justify-center">
          ${renderHintLine(word, app.revealStep)}
          ${app.revealStep >= 2 && hasContext ? `
            <div class="mb-3 animate-fadeIn">
              <span class="context-text sentence-tappable">${tappableBefore}</span>
              <span class="text-red-500 font-bold mx-1">\uFF1F</span>
              <span class="context-text sentence-tappable">${tappableAfter}</span>
            </div>
          ` : ''}
          ${app.revealStep >= 3 ? `<p class="text-2xl text-blue-600 mb-3 animate-fadeIn">${word.hiragana || ''}</p>` : ''}
          ${app.revealStep >= 4 ? `<p class="kanji-highlight animate-fadeIn" style="${kanjiFontSize(word.kanji || word.raw)}">${word.kanji || word.raw}</p>` : ''}
          ${app.revealStep < 4 ? `
            <p class="text-slate-400 text-sm mt-4">
              \uD83D\uDC46 Tap to reveal ${nextRevealLabel(word, app.revealStep, 'writing', hasContext)}
            </p>
          ` : ''}
        </div>
      </div>
    `;
  }
}

// ===== KANJI PLACEHOLDER =====

export function renderKanjiPlaceholder() {
  return `
    <div class="flex-1 flex items-center justify-center p-4">
      <div class="text-center max-w-md">
        <div class="text-6xl mb-4">🚧</div>
        <h2 class="text-xl font-bold text-white mb-2">Kanji Section Coming Soon</h2>
        <p class="text-slate-400 mb-4">The Kanji database with 9,397 words from your textbooks is ready to be connected.</p>
        <div class="bg-slate-800 rounded-xl p-4 text-left">
          <p class="text-slate-300 text-sm mb-2">Available Books:</p>
          <ul class="text-slate-400 text-sm space-y-1">
            <li>• Kanji Master N3 (210 words)</li>
            <li>• Kanji Diploma N3 (2,060 words)</li>
            <li>• Manabou N2 (600 words)</li>
            <li>• Kanji Diploma N2 (6,527 words)</li>
          </ul>
        </div>
      </div>
    </div>
  `;
}

// ===== SELF STUDY =====

export function renderSelfStudyTopics(app) {
  return `
    <div class="flex-1 overflow-auto hide-scrollbar p-4 goi-setup">
      <div class="max-w-md mx-auto pt-2 animate-fadeIn">
        <div class="flex items-center justify-between mb-5">
          <div>
            <h1 class="text-xl font-bold text-white">My topics</h1>
            <p class="text-slate-400 text-sm">Your own word lists</p>
          </div>
          <button id="addTopicBtn" class="goi-btn goi-btn--primary px-4">+ Add topic</button>
        </div>

        ${app.selfStudyTopics.length === 0 ? `
          <div class="text-center py-12">
            <div class="text-6xl mb-4">📝</div>
            <p class="text-slate-300 mb-2">No topics yet</p>
            <p class="text-slate-400 text-sm">Make a topic for words from work or anything else you want to learn.</p>
          </div>
        ` : `
          <div class="goi-card overflow-hidden">
            ${app.selfStudyTopics.map((topic, i) => {
              const wordCount = app.selfStudyWords.filter(w => w.topic_id === topic.id).length;
              return `
                <div class="flex items-center gap-3 px-3 py-3 ${i ? 'border-t border-slate-700' : ''}">
                  <button data-topic-id="${topic.id}" class="flex-1 min-w-0 flex items-center gap-3 text-left" aria-label="Open ${escapeHtml(topic.topic_name)}">
                    <span class="goi-tile">${escapeHtml(topic.topic_icon || '📚')}</span>
                    <span class="min-w-0">
                      <span class="block text-white font-bold truncate">${escapeHtml(topic.topic_name)}</span>
                      <span class="block text-slate-400 text-sm">${wordCount} words · tap to see them</span>
                    </span>
                  </button>
                  ${wordCount ? `<button data-topic-study="${escapeHtml(String(topic.id))}" class="goi-btn goi-btn--primary px-4">Study</button>` : ''}
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    </div>
  `;
}

export function renderSelfStudyWordList(app) {
  const words = app.selfStudyWords.filter(w => w.topic_id === app.selectedTopic.id);
  
  return `
    <div class="flex-1 flex flex-col overflow-hidden">
      <div class="bg-slate-800 p-4">
        <div class="flex items-center gap-3 mb-4">
          <button id="backToTopicsBtn" class="text-white hover:bg-slate-700 p-2 rounded-lg">← Back</button>
          <div class="goi-tile">${escapeHtml(app.selectedTopic.topic_icon || '📚')}</div>
          <div>
            <h2 class="text-white font-bold">${escapeHtml(app.selectedTopic.topic_name)}</h2>
            <p class="text-slate-400 text-sm">${words.length} words</p>
          </div>
        </div>
        
        <div class="flex gap-2">
          ${words.length > 0 ? `<button id="startSelfStudyBtn" class="goi-btn goi-btn--primary flex-1">▶ Study these words</button>` : ''}
          <button id="addWordBtn" class="goi-btn goi-btn--ghost flex-1">+ Add a word</button>
        </div>
      </div>
      
      <div class="flex-1 overflow-auto hide-scrollbar p-4">
        ${words.length === 0 ? `
          <div class="text-center py-12">
            <div class="text-4xl mb-2">📝</div>
            <p class="text-slate-400">No words yet</p>
            <p class="text-slate-500 text-sm">Add your first word!</p>
          </div>
        ` : `
          <div class="space-y-2">
            ${words.map(w => `
              <div class="goi-card p-4">
                <div class="flex items-center justify-between">
                  <div class="flex-1">
                    <div class="flex items-center gap-2 mb-1">
                      <span class="text-xl font-bold text-white">${escapeHtml(w.kanji || '')}</span>
                      <span class="text-slate-400">${escapeHtml(w.hiragana || '')}</span>
                    </div>
                    <p class="text-sm text-slate-300">${escapeHtml(w.meaning_en || '')}</p>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </div>
    </div>
  `;
}
