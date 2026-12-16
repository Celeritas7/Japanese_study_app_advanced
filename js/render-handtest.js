// JLPT Vocabulary Master - Handwritten kanji test sheet (漢字テスト)
//
// A printable test built from the words on the Kanji word list screen
// (current book, chapter and marking filter). Each test has 20 items:
// 1-15 read the underlined kanji (kanji → ひらがな), 16-20 write the kanji
// from its reading (ひらがな → 漢字). An answer key follows the tests.
// The user writes the answers by hand on paper (Print / Save PDF) and
// checks them against the key. Nothing is saved.
//
// The sheet lives in its own #handtest-root element outside #app, so the
// app's render pipeline never touches it, and print CSS (css/handtest.css)
// hides everything else.

import { getMarking, escapeHtml, shuffleArray } from './utils.js';

const READ_COUNT = 15;
const WRITE_COUNT = 5;
const ITEMS = READ_COUNT + WRITE_COUNT;
const CANT_WRITE = 3; // marking category "Can't Write"

const FONTS_HREF = 'https://fonts.googleapis.com/css2?family=Libre+Franklin:wght@600;700;800&family=Spectral:ital,wght@0,400;0,500;0,600;1,400;1,500&family=Spline+Sans+Mono:wght@400;500;600;700&family=Noto+Serif+JP:wght@400;500;600;700&display=swap';

const FIGURE_SVG = `<svg width="138" height="138" viewBox="0 0 138 138" fill="none" aria-hidden="true"><rect x="20" y="20" width="98" height="98" rx="3" stroke="#b5532a" stroke-width="2.4"/><line x1="69" y1="22" x2="69" y2="116" stroke="#2f6b5e" stroke-width="2" stroke-dasharray="3 7" stroke-linecap="round" opacity="0.6"/><line x1="22" y1="69" x2="116" y2="69" stroke="#2f6b5e" stroke-width="2" stroke-dasharray="3 7" stroke-linecap="round" opacity="0.6"/><path d="M44 52 H94" stroke="#221f18" stroke-width="3" stroke-linecap="round"/><path d="M69 40 V96" stroke="#221f18" stroke-width="3" stroke-linecap="round"/><path d="M52 72 Q60 92 44 100" stroke="#221f18" stroke-width="3" stroke-linecap="round"/><path d="M86 72 Q78 92 96 100" stroke="#b5532a" stroke-width="3" stroke-linecap="round"/></svg>`;

// ===== PURE HELPERS (exported for tests) =====

export function isKanjiChar(ch) {
  const code = ch.codePointAt(0);
  return (code >= 0x4E00 && code <= 0x9FFF) ||
         (code >= 0x3400 && code <= 0x4DBF) ||
         (code >= 0x20000 && code <= 0x2A6DF) ||
         ch === '々';
}

/**
 * Split a word around its kanji span (first to last kanji), e.g.
 * 立ち止まる → { pre: '', under: '立ち止', post: 'まる' }.
 */
export function splitKanjiSpan(word) {
  const chars = [...(word || '')];
  let first = -1, last = -1;
  chars.forEach((ch, i) => {
    if (isKanjiChar(ch)) { if (first < 0) first = i; last = i; }
  });
  if (first < 0) return { pre: '', under: chars.join(''), post: '' };
  return {
    pre: chars.slice(0, first).join(''),
    under: chars.slice(first, last + 1).join(''),
    post: chars.slice(last + 1).join(''),
  };
}

/**
 * Reading of the underlined kanji span: strip the kana before and after the
 * span from the full reading when they match (歩く/あるく → ある).
 * Falls back to the full reading when they don't.
 */
export function underlinedReading(word, hiragana) {
  const reading = (hiragana || '').trim();
  const { pre, post } = splitKanjiSpan(word);
  const cleanPost = post.replace(/[（(][^)）]*[)）]/g, '').trim();
  if (!reading) return '';
  if (pre && !reading.startsWith(pre)) return reading;
  if (cleanPost && !reading.endsWith(cleanPost)) return reading;
  const inner = reading.slice(pre.length, reading.length - cleanPost.length);
  return inner || reading;
}

/** Words that can go on a test: some kanji, plus a reading. */
export function isTestable(word) {
  const k = word?.kanji || '';
  const h = (word?.hiragana || '').trim();
  return !!h && [...k].some(isKanjiChar) && ![...h].some(isKanjiChar);
}

function shortGloss(meaning) {
  const m = (meaning || '').split(/[;；]/)[0].trim();
  return m.length > 40 ? m.slice(0, 38).trim() + '…' : m;
}

/**
 * Build `count` tests of 20 items from a word pool.
 * `ordered` keeps the pool's order and gives each test the next slice,
 * so tests built from a whole book go from early chapters to late ones.
 * Within each test, "Can't Write" words are picked first for the writing part.
 */
export function buildTests(pool, count, { ordered = false, markingOf = () => 0 } = {}) {
  const seen = new Set();
  const words = pool.filter(w => {
    if (!isTestable(w) || seen.has(w.kanji)) return false;
    seen.add(w.kanji);
    return true;
  });
  const n = Math.max(1, Math.min(count, Math.floor(words.length / ITEMS) || 1));
  const source = ordered ? words : shuffleArray(words);
  const per = Math.max(ITEMS, Math.floor(source.length / n));

  const tests = [];
  for (let t = 0; t < n; t++) {
    const slice = source.slice(t * per, t * per + per);
    const picked = shuffleArray(slice).slice(0, ITEMS);
    if (picked.length === 0) break;
    const writeCount = picked.length >= ITEMS ? WRITE_COUNT : Math.round(picked.length / 4);
    const byWrite = [...picked].sort((a, b) =>
      (markingOf(b) === CANT_WRITE ? 1 : 0) - (markingOf(a) === CANT_WRITE ? 1 : 0));
    const write = byWrite.slice(0, writeCount);
    const read = picked.filter(w => !write.includes(w));

    tests.push({
      n: t + 1,
      level: n === 1 ? 'mixed' : t === 0 ? 'earliest set' : t === n - 1 ? 'full set' : '+ new kanji',
      readItems: read.map((w, i) => ({
        num: i + 1,
        ...splitKanjiSpan(w.kanji),
        prompt: w.kanji,
        answer: underlinedReading(w.kanji, w.hiragana),
      })),
      writeItems: write.map((w, i) => ({
        num: read.length + i + 1,
        pre: '', under: w.hiragana.trim(), post: '',
        prompt: w.hiragana.trim(),
        answer: w.kanji,
        gloss: shortGloss(w.meaning),
      })),
    });
  }
  return tests;
}

// ===== WORD POOL FROM THE KANJI WORD LIST =====

function naturalChapterKey(ch) {
  return ((ch || '').match(/\d+/g) || []).map(Number);
}

function compareChapters(a, b) {
  const x = naturalChapterKey(a), y = naturalChapterKey(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return (a || '').localeCompare(b || '');
}

/** Same words the word list screen shows (book, chapter, marking filter). */
function currentWordPool(app) {
  const bookCode = app.selectedBook;
  const chapter = app.selectedChapter;
  let entries = app.kanjiWordBooks.filter(wb => wb.book_code === bookCode && (!chapter || wb.chapter === chapter));
  if (!chapter) entries = [...entries].sort((a, b) => compareChapters(a.chapter, b.chapter));

  const byId = new Map(app.kanjiWords.map(w => [w.id, w]));
  const ids = [...new Set(entries.map(wb => wb.word_id))];
  let words = ids.map(id => byId.get(id)).filter(Boolean);
  if (app.selectedCategory !== null && app.selectedCategory !== undefined) {
    words = words.filter(w => getMarking(app.markings, w) === app.selectedCategory);
  }
  return {
    words,
    bookName: entries[0]?.book_name || bookCode || '',
    chapter: chapter || 'All chapters',
  };
}

// ===== RENDER =====

function itemHtml(it, isWrite) {
  return `
    <div class="ht-item">
      <div class="ht-item-row">
        <span class="ht-num">${it.num}.</span>
        <span class="ht-word" data-fit="24">${escapeHtml(it.pre)}<span class="ht-under">${escapeHtml(it.under)}</span>${escapeHtml(it.post)}</span>
      </div>
      <div class="ht-guide${isWrite ? ' ht-guide--write' : ''}"></div>
    </div>`;
}

function testHtml(t) {
  const total = t.readItems.length + t.writeItems.length;
  const lastRead = t.readItems.length;
  return `
    <section class="ht-test">
      <div class="ht-test-bar">
        <span class="ht-mono ht-bar-label">Test</span>
        <span class="ht-test-n">${t.n}</span>
        <span class="ht-mono ht-level">${escapeHtml(t.level)}</span>
        <span class="ht-name">名前 <span class="ht-blank ht-blank--name">&nbsp;</span> 得点 <span class="ht-blank ht-blank--score">&nbsp;</span> / ${total}</span>
      </div>
      <div class="ht-test-body">
        <div class="ht-part">
          <span>1–${lastRead} · 漢字 → ひらがな</span><span class="ht-rule"></span><span class="ht-hint">read the underlined kanji</span>
        </div>
        <div class="ht-grid">${t.readItems.map(it => itemHtml(it, false)).join('')}</div>
        ${t.writeItems.length ? `
        <div class="ht-part ht-part--write">
          <span>${lastRead + 1}–${total} · ひらがな → 漢字</span><span class="ht-rule ht-rule--dashed"></span><span class="ht-hint">write the kanji</span>
        </div>
        <div class="ht-grid">${t.writeItems.map(it => itemHtml(it, true)).join('')}</div>` : ''}
      </div>
    </section>`;
}

function answerKeyHtml(tests, meta) {
  return `
    <div class="ht-key">
      <header class="ht-key-head">
        <div class="ht-mono ht-kicker ht-kicker--green">${escapeHtml(meta.bookName)} · Self-check</div>
        <h1 class="ht-key-title">解答 <span>Answer Key</span></h1>
      </header>
      <div class="ht-key-grid">
        ${tests.map(t => `
          <section class="ht-ans">
            <div class="ht-ans-head"><span class="ht-mono">Test</span><span class="ht-ans-n">${t.n}</span></div>
            <div class="ht-ans-body">
              <div class="ht-mono ht-ans-label">1–${t.readItems.length} reading</div>
              <div class="ht-ans-read">
                ${t.readItems.map(it => `<div><span class="ht-ans-num">${it.num}</span> ${escapeHtml(it.prompt)} <span class="ht-arrow">→</span> <b>${escapeHtml(it.answer)}</b></div>`).join('')}
              </div>
              ${t.writeItems.length ? `
              <div class="ht-mono ht-ans-label">${t.readItems.length + 1}–${t.readItems.length + t.writeItems.length} writing</div>
              <div class="ht-ans-write">
                ${t.writeItems.map(it => `<div><span class="ht-ans-num">${it.num}</span> ${escapeHtml(it.prompt)} <span class="ht-arrow">→</span> <b>${escapeHtml(it.answer)}</b>${it.gloss ? ` <i>(${escapeHtml(it.gloss)})</i>` : ''}</div>`).join('')}
              </div>` : ''}
            </div>
          </section>`).join('')}
      </div>
    </div>`;
}

function sheetHtml(state) {
  const { tests, meta, showKey, count } = state;
  const items = tests[0] ? tests[0].readItems.length + tests[0].writeItems.length : 0;
  const reads = tests[0]?.readItems.length || 0;
  const writes = tests[0]?.writeItems.length || 0;
  const tooFew = tests.length === 0;

  return `
    <div class="ht-toolbar ht-screen-only">
      <button type="button" class="ht-btn ht-btn--ghost" data-ht="close" aria-label="Close the test sheet">✕ Close</button>
      <div class="ht-seg" role="group" aria-label="Number of tests">
        ${[1, 5].map(c => `<button type="button" class="ht-btn ht-seg-btn${count === c ? ' is-on' : ''}" data-ht="count" data-count="${c}" ${c > 1 && meta.maxTests < 2 ? 'disabled' : ''}>${c} test${c > 1 ? 's' : ''}</button>`).join('')}
      </div>
      <button type="button" class="ht-btn ht-btn--ghost" data-ht="shuffle">⟳ New words</button>
      <button type="button" class="ht-btn ht-btn--ghost${showKey ? ' is-on' : ''}" data-ht="key" aria-pressed="${showKey}">解答 ${showKey ? 'on' : 'off'}</button>
      <button type="button" class="ht-btn ht-btn--print" data-ht="print" ${tooFew ? 'disabled' : ''}>Print / Save PDF ↓</button>
    </div>

    <main class="ht-doc">
      <div class="ht-running ht-running--hdr"><span>漢字テスト · ${escapeHtml(meta.bookName)}</span><span>${escapeHtml(meta.chapter)}</span></div>
      <div class="ht-running ht-running--ftr"><span>Write by hand</span><span>Self-check with the Answer Key</span></div>

      <header class="ht-head">
        <div class="ht-head-row">
          <div>
            <div class="ht-mono ht-kicker">Kanji · ${escapeHtml(meta.bookName)} · ${escapeHtml(meta.chapter)}</div>
            <h1 class="ht-title">漢字テスト</h1>
            <p class="ht-lede">${tests.length > 1 ? `Kanji practice — ${tests.length} progressive tests across these ${meta.wordCount} words.` : `Kanji practice — one test from these ${meta.wordCount} words.`} Read the underlined kanji, then write the kanji from its reading.</p>
          </div>
          <div class="ht-figure">${FIGURE_SVG}</div>
        </div>
        <div class="ht-strip ht-mono">
          <div>Tests <b>${tests.length}</b></div>
          <div>Items each <b>${items}</b></div>
          <div>Read <b>${reads}</b></div>
          <div>Write <b>${writes}</b></div>
          <div>Mode <b>by hand</b></div>
        </div>
      </header>

      ${tooFew ? `
        <p class="ht-empty">These words have no kanji with a reading to test. Pick another chapter or clear the marking filter.</p>
      ` : tests.map(testHtml).join('<div class="ht-pgbreak"></div>')}

      ${!tooFew && showKey ? answerKeyHtml(tests, meta) : ''}

      <footer class="ht-foot ht-mono">
        <span class="ht-foot-quote">“Read the underlined kanji; write each reading once, by hand.”</span>
        <span>漢字テスト · ${escapeHtml(meta.bookName)}</span>
      </footer>
    </main>`;
}

// ===== FIT LONG WORDS ON ONE LINE =====

function fitWords(root) {
  root.querySelectorAll('[data-fit]').forEach(el => {
    const max = parseFloat(el.getAttribute('data-fit')) || 24;
    let s = max;
    el.style.fontSize = s + 'px';
    while (el.scrollWidth > el.clientWidth + 0.5 && s > 9) {
      s -= 0.5;
      el.style.fontSize = s + 'px';
    }
  });
}

// ===== OPEN / CLOSE =====

let current = null;

function ensureFonts() {
  if (document.getElementById('handtest-fonts')) return;
  const link = document.createElement('link');
  link.id = 'handtest-fonts';
  link.rel = 'stylesheet';
  link.href = FONTS_HREF;
  document.head.appendChild(link);
}

function rebuild() {
  const { app, count } = current;
  const pool = currentWordPool(app);
  const ordered = !app.selectedChapter && count > 1;
  const testable = pool.words.filter(isTestable).length;
  current.meta = {
    bookName: pool.bookName,
    chapter: pool.chapter,
    wordCount: testable,
    maxTests: Math.max(1, Math.floor(testable / ITEMS)),
  };
  current.tests = buildTests(pool.words, count, { ordered, markingOf: w => getMarking(app.markings, w) });
}

function paint() {
  const root = current.root;
  root.innerHTML = sheetHtml(current);
  root.querySelectorAll('[data-ht]').forEach(btn => btn.addEventListener('click', onAction));
  const run = () => fitWords(root);
  requestAnimationFrame(() => requestAnimationFrame(run));
  setTimeout(run, 250);
  if (document.fonts?.ready) document.fonts.ready.then(run);
}

function onAction(e) {
  const btn = e.currentTarget;
  switch (btn.dataset.ht) {
    case 'close':   closeHandTest(); return;
    case 'print':   fitWords(current.root); window.print(); return;
    case 'key':     current.showKey = !current.showKey; break;
    case 'shuffle': rebuild(); break;
    case 'count':   current.count = parseInt(btn.dataset.count) || 1; rebuild(); break;
    default: return;
  }
  const scroll = current.root.scrollTop;
  paint();
  current.root.scrollTop = scroll;
}

function onKey(e) {
  if (e.key === 'Escape') closeHandTest();
}

function onResize() {
  if (current) fitWords(current.root);
}

export function openHandTest(app) {
  if (current) closeHandTest();
  ensureFonts();
  const root = document.createElement('div');
  root.id = 'handtest-root';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', '漢字テスト handwritten test sheet');
  document.body.appendChild(root);
  document.body.classList.add('handtest-open');

  current = { app, root, count: 1, showKey: true, tests: [], meta: {} };
  rebuild();
  paint();
  root.scrollTop = 0;

  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  window.addEventListener('beforeprint', onResize);
}

export function closeHandTest() {
  if (!current) return;
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('resize', onResize);
  window.removeEventListener('beforeprint', onResize);
  current.root.remove();
  document.body.classList.remove('handtest-open');
  current = null;
}
