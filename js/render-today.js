// JLPT Vocabulary Master - "Today" card at the top of Home  (NEW FILE)
//
// One card that answers "what should I do now?": a ring for today's goal,
// the streak, and three rows (reviews due, the session in progress, new
// kanji), with one Start button. Every row and the button reuse the
// existing Home routes, so no new navigation or data paths:
//   data-home-resume="1"   -> app.resumeFromHome()
//   data-home-mode="srs"   -> SRS tab (choose and start the review there)
//   data-home-mode="kanji" -> Kanji books
//   data-home-mode="goi"   -> Goi level picker
//   data-home-streak="1"   -> streak sheet
//   data-topic-study="id"  -> app.startTopic(id): study one of your topics
// The daily goal is per device (localStorage `daily_goal`, default 30) and is
// picked in the More sheet; taps there are handled by the capture listener
// at the bottom of this file, like the theme picker in js/theme.js.

import { escapeHtml } from './utils.js';

export const GOAL_OPTIONS = [20, 30, 50];
const GOAL_KEY = 'daily_goal';
const DEFAULT_GOAL = 30;

export function getDailyGoal() {
  try {
    const n = parseInt(localStorage.getItem(GOAL_KEY), 10);
    return GOAL_OPTIONS.includes(n) ? n : DEFAULT_GOAL;
  } catch { return DEFAULT_GOAL; }
}

const RING_R = 44;
const RING_C = 2 * Math.PI * RING_R; // 276.46

const PLAY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>';
const FLAME = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c3 4 5 6 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-9z"/></svg>';
const CHEV = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

function row({ attr, dot, label, value, due }) {
  return `
    <button type="button" class="today__row tap" ${attr}>
      <span class="today__dot today__dot--${dot}"></span>
      <span class="today__row-label">${label}</span>
      <span class="today__row-value${due ? ' today__row-value--due' : ''}">${value}</span>
      <span class="today__row-chev">${CHEV}</span>
    </button>`;
}

// meta: { srsDue, kanjiNew } from render-home's computeMeta
// resume: render-home's getResumeData() result or null
export function renderTodayCard(app, { meta, resume, practicedToday, streak }) {
  const goal = getDailyGoal();
  const done = Math.max(0, practicedToday || 0);
  const left = Math.max(goal - done, 0);
  const frac = Math.min(done / goal, 1);
  const offset = (RING_C * (1 - frac)).toFixed(1);
  const srsDue = meta?.srsDue || 0;
  const kanjiNew = meta?.kanjiNew || 0;

  const date = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  const rows = [
    row({ attr: 'data-home-mode="srs"', dot: 'due', label: 'Reviews due', value: srsDue, due: srsDue > 0 }),
  ];
  if (resume) {
    const where = `${escapeHtml(resume.level || 'Goi')}${resume.weekDay ? ' · ' + escapeHtml(resume.weekDay) : ''}`;
    rows.push(row({ attr: 'data-home-resume="1"', dot: 'main', label: `Continue ${where}`, value: `${Math.max(resume.total - resume.currentIndex, 0)} left` }));
  }
  rows.push(row({ attr: 'data-home-mode="kanji"', dot: 'dim', label: 'New kanji', value: kanjiNew }));

  // Your own topics (for example work words), so they are on Today and not
  // only behind the Study tab. At most two, the ones with words.
  const topicWords = app.selfStudyWords || [];
  (app.selfStudyTopics || [])
    .map(t => ({ t, n: topicWords.filter(w => w.topic_id === t.id).length }))
    .filter(x => x.n > 0)
    .slice(0, 2)
    .forEach(({ t, n }) => rows.push(row({
      attr: `data-topic-study="${escapeHtml(String(t.id))}"`, dot: 'main',
      label: escapeHtml(t.topic_name || 'My topic'), value: `${n} words`,
    })));

  // One main button: carry on with the open session, else reviews, else Goi.
  let startAttr, startLabel;
  if (resume) { startAttr = 'data-home-resume="1"'; startLabel = 'Continue'; }
  else if (srsDue > 0) { startAttr = 'data-home-mode="srs"'; startLabel = `Review ${srsDue} due`; }
  else { startAttr = 'data-home-mode="goi"'; startLabel = 'Start Goi'; }

  return `
    <section class="today" aria-label="Today">
      <div class="today__date">${escapeHtml(date)}</div>
      <div class="today__top">
        <div class="today__ring" role="img" aria-label="${done} of ${goal} words practised today">
          <svg width="104" height="104" viewBox="0 0 104 104" aria-hidden="true">
            <circle cx="52" cy="52" r="${RING_R}" class="today__ring-track"/>
            <circle cx="52" cy="52" r="${RING_R}" class="today__ring-fill"
              stroke-dasharray="${RING_C.toFixed(1)}" stroke-dashoffset="${offset}"/>
          </svg>
          <div class="today__ring-text">
            ${left ? `<span class="today__ring-num">${left}</span><span class="today__ring-sub">left</span>`
                   : `<span class="today__ring-num">✓</span><span class="today__ring-sub">done</span>`}
          </div>
        </div>
        <div class="today__head">
          <div class="today__title">${left ? 'words left today' : 'All done for today'}</div>
          <div class="today__sub">${done} practised · goal ${goal}</div>
          <button type="button" class="today__streak tap" data-home-streak="1">${FLAME}${streak}-day streak</button>
        </div>
      </div>
      <div class="today__rows">${rows.join('')}</div>
      <button type="button" class="today__start tap" ${startAttr}>${PLAY}${startLabel}</button>
    </section>
  `;
}

// Daily goal chips for the More sheet.
export function renderGoalPicker() {
  const goal = getDailyGoal();
  return `
    <div class="goalpick" role="group" aria-label="Daily goal">
      ${GOAL_OPTIONS.map(n => `
        <button type="button" class="goalpick__btn ${n === goal ? 'goalpick__btn--on' : ''}" data-goal-pick="${n}" aria-pressed="${n === goal}">${n} words</button>
      `).join('')}
    </div>
  `;
}

// Capture phase: the More sheet panel stops click propagation.
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('[data-goal-pick]');
    if (!btn) return;
    const n = parseInt(btn.dataset.goalPick, 10);
    if (!GOAL_OPTIONS.includes(n)) return;
    try { localStorage.setItem(GOAL_KEY, String(n)); } catch { /* private mode */ }
    document.querySelectorAll('[data-goal-pick]').forEach(b => {
      const on = parseInt(b.dataset.goalPick, 10) === n;
      b.classList.toggle('goalpick__btn--on', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }, true);
}
