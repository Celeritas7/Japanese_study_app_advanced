// JLPT Vocabulary Master - Event Listeners

import { initCanvas, clearCanvas } from './canvas.js';
import { renderStorySearchResults } from './render-stories.js';
import { DEFAULT_SRS_INTERVALS } from './config.js';
import { setGroupStudied } from './data.js';
import { goiStartLabel, goiTotal } from './render.js';
import { openHandTest } from './render-handtest.js';

// Helper: attach listeners to story search results (after surgical update)
function attachStoryResultListeners(app) {
  const container = document.getElementById('storySearchResults');
  if (!container) return;

  // Story group buttons
  container.querySelectorAll('[data-story-group-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      const groupId = parseInt(btn.dataset.storyGroupId);
      app.selectedStoryGroup = app.storyGroups.find(g => g.id === groupId);
      app.render();
    });
  });

  // Search mode toggle
  container.querySelectorAll('[data-story-search-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      app.storySearchMode = btn.dataset.storySearchMode;
      // Surgical update again
      const resultsDiv = document.getElementById('storySearchResults');
      if (resultsDiv) {
        resultsDiv.innerHTML = renderStorySearchResults(app);
        attachStoryResultListeners(app);
      }
    });
  });

  // Open story overlay from word results
  container.querySelectorAll('[data-open-story]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const kanji = btn.dataset.openStory;
      const word = app.kanjiWords.find(w => w.kanji === kanji) || { kanji, hiragana: btn.dataset.storyHiragana || '', meaning: btn.dataset.storyMeaning || '' };
      app.openStoryOverlay(word);
    });
  });
}

export function attachEventListeners(app) {
  // ===== AUTH =====
  document.getElementById('loginBtn')?.addEventListener('click', () => app.signInWithGoogle());
  document.getElementById('guestModeBtn')?.addEventListener('click', () => app.enterGuestMode());
  document.getElementById('signOutBtn')?.addEventListener('click', () => app.signOut());

  // ===== MAIN TABS =====
  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => app.selectTab(btn.dataset.tab));
  });

  // ===== HOME TAB =====
  document.querySelectorAll('[data-home-mode]').forEach(btn => {
    btn.addEventListener('click', () => app.navigateFromHome(btn.dataset.homeMode));
  });
  document.querySelectorAll('[data-home-resume]').forEach(btn => {
    btn.addEventListener('click', () => app.resumeFromHome());
  });
  document.querySelectorAll('[data-home-group-filter]').forEach(btn => {
    btn.addEventListener('click', () => app.setHomeGroupFilter(btn.dataset.homeGroupFilter));
  });
  document.querySelectorAll('[data-home-group-id]').forEach(btn => {
    btn.addEventListener('click', () => app.selectHomeGroup(parseInt(btn.dataset.homeGroupId, 10)));
  });
  document.querySelectorAll('[data-home-back]').forEach(btn => {
    btn.addEventListener('click', () => app.backToHome());
  });
  // Stats pill — deferred per project decision; render only, no handler.

  // Streak pill → open the streak bottom sheet.
  // (querySelectorAll: the Today card on Home has a second streak button.)
  document.querySelectorAll('[data-home-streak]').forEach(btn => btn.addEventListener('click', () => {
    app.showStreakSheet = true;
    app.streakCalMonth = 0; // always open on the current month
    app.render();
  }));
  // Close on overlay tap (panel stops propagation inline).
  document.querySelector('[data-streak-close]')?.addEventListener('click', () => {
    app.showStreakSheet = false;
    app.render();
  });
  // Month navigation inside the streak calendar.
  document.querySelectorAll('[data-streak-month]').forEach(btn => {
    btn.addEventListener('click', () => {
      app.streakCalMonth = (app.streakCalMonth || 0) + parseInt(btn.dataset.streakMonth, 10);
      if (app.streakCalMonth > 0) app.streakCalMonth = 0; // never navigate into the future
      app.render();
    });
  });

  // ===== BOTTOM NAV + MORE SHEET =====
  document.querySelectorAll('[data-nav]').forEach(btn => {
    btn.addEventListener('click', () => app.navFromBottomNav(btn.dataset.nav));
  });
  document.querySelectorAll('[data-more-mode]').forEach(btn => {
    btn.addEventListener('click', () => app.navigateFromMore(btn.dataset.moreMode));
  });
  // Connect to Roadmap: call straight from the click, so window.open in
  // jlptHub.login() runs before any await (popup blockers allow it).
  document.querySelectorAll('[data-hub-connect]').forEach(btn => {
    btn.addEventListener('click', () => app.connectHub());
  });
  document.querySelectorAll('[data-more-close]').forEach(el => {
    el.addEventListener('click', () => app.closeMore());
  });

  // ===== STUDY SUB-TABS =====
  document.querySelectorAll('[data-study-subtab]').forEach(btn => {
    btn.addEventListener('click', () => app.selectStudySubTab(btn.dataset.studySubtab));
  });

  // ===== LEVEL SELECTION =====
  document.querySelectorAll('[data-level]').forEach(btn => {
    btn.addEventListener('click', () => app.selectLevel(btn.dataset.level));
  });

  // ===== TEST TYPE =====
  document.querySelectorAll('[data-test-type]').forEach(btn => {
    btn.addEventListener('click', () => app.setTestType(btn.dataset.testType));
  });

  // ===== CATEGORY FILTER =====
  document.querySelectorAll('[data-category]').forEach(btn => {
    btn.addEventListener('click', () => {
      const cat = parseInt(btn.dataset.category);
      app.selectedCategory = app.selectedCategory === cat ? null : cat;
      app.render();
    });
  });

  // ===== BACK BUTTONS =====
  document.getElementById('backToLevelBtn')?.addEventListener('click', () => app.backToLevel());
  document.getElementById('backToWeekDayBtn')?.addEventListener('click', () => app.backToWeekDay());
  document.getElementById('backToTopicsBtn')?.addEventListener('click', () => app.backToLevel());

  // ===== STUDY START =====
  // Study mode toggle (All / Custom)
  document.querySelectorAll('[data-study-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      app.studyMode = btn.dataset.studyMode;
      if (app.studyMode === 'all') {
        // Apply current preset to all levels
        app.studyLevelCounts = { N1: app.studyPreset, N2: app.studyPreset, N3: app.studyPreset };
      }
      app.render();
    });
  });

  // Study preset chips (All Equal mode)
  document.querySelectorAll('[data-study-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      const n = parseInt(btn.dataset.studyPreset);
      app.studyPreset = n;
      app.studyLevelCounts = { N1: n, N2: n, N3: n };
      app.render();
    });
  });

  // Goi setup: which words (mix from levels, or one chapter)
  document.querySelectorAll('[data-goi-source]').forEach(btn => {
    btn.addEventListener('click', () => {
      app.goiSource = btn.dataset.goiSource === 'chapter' ? 'chapter' : 'mix';
      app.render();
    });
  });

  // Goi setup: − / + per level, in steps of 5 (snaps to the next multiple of 5)
  document.querySelectorAll('[data-study-step]').forEach(btn => {
    btn.addEventListener('click', () => {
      const level = btn.dataset.studyStep;
      const step = parseInt(btn.dataset.step) || 0;
      const max = app.vocabulary.filter(v => v.level === level).length;
      const cur = parseInt(app.studyLevelCounts[level]) || 0;
      const next = step > 0 ? Math.floor(cur / 5) * 5 + 5 : Math.ceil(cur / 5) * 5 - 5;
      app.studyLevelCounts[level] = Math.max(0, Math.min(max, next));
      app.render();
    });
  });

  // Topics: one-tap Study (Study tab, My topics, Today card)
  document.querySelectorAll('[data-topic-study]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      app.startTopic(btn.dataset.topicStudy);
    });
  });

  // Study per-level chips (Custom mode)
  document.querySelectorAll('[data-study-level-chip]').forEach(btn => {
    btn.addEventListener('click', () => {
      const level = btn.dataset.studyLevelChip;
      const val = parseInt(btn.dataset.studyLevelVal);
      app.studyLevelCounts[level] = val;
      const input = document.getElementById(`studyLevel${level}`);
      if (input) input.value = val;
      app.render();
    });
  });

  // Study per-level inputs (Custom mode)
  ['N1', 'N2', 'N3'].forEach(level => {
    document.getElementById(`studyLevel${level}`)?.addEventListener('input', (e) => {
      app.studyLevelCounts[level] = parseInt(e.target.value) || 0;
      // Update only the Start label so typing in the box is never interrupted.
      const label = document.querySelector('[data-goi-start-label]');
      const btn = document.getElementById('startStudyQuickBtn');
      if (label) label.textContent = goiStartLabel(app);
      if (btn) btn.disabled = goiTotal(app) === 0;
    });
  });

  // Quick start button
  document.getElementById('startStudyQuickBtn')?.addEventListener('click', () => app.startStudyQuick());

  document.getElementById('startStudyBtn')?.addEventListener('click', () => {
    const weekDay = document.getElementById('weekDaySelect')?.value || null;
    app.selectedWeekDay = weekDay;
    app.startStudy(weekDay);
  });

  // Study word limit chips
  document.querySelectorAll('[data-study-limit-chip]').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = parseInt(btn.dataset.studyLimitChip);
      app.studyWordLimit = val;
      const input = document.getElementById('studyWordLimit');
      if (input) input.value = val;
      // Update chip highlight
      document.querySelectorAll('[data-study-limit-chip]').forEach(b => {
        b.className = b.className.replace(/bg-emerald-500 text-white|bg-white text-gray-600/g, '');
        b.classList.add(parseInt(b.dataset.studyLimitChip) === val ? 'bg-emerald-500' : 'bg-white', parseInt(b.dataset.studyLimitChip) === val ? 'text-white' : 'text-gray-600');
      });
    });
  });

  document.getElementById('studyFilteredBtn')?.addEventListener('click', () => {
    app.startStudy(app.selectedWeekDay);
  });

  // ===== FLASHCARD NAVIGATION =====
  document.getElementById('prevWordBtn')?.addEventListener('click', () => app.prevWord());
  document.getElementById('nextWordBtn')?.addEventListener('click', () => app.nextWord());
  document.getElementById('randomWordBtn')?.addEventListener('click', () => app.randomWord());
  document.getElementById('finishStudyBtn')?.addEventListener('click', () => app.finishStudy());
  document.getElementById('reviewAgainBtn')?.addEventListener('click', () => app.reviewAgain());
  document.getElementById('shuffleRestartBtn')?.addEventListener('click', () => app.shuffleRestart());

  // Sentence carousel pill in the flashcard yellow box (Phase 2)
  document.querySelectorAll('[data-carousel-prev]').forEach(btn => {
    btn.addEventListener('click', () => app.prevSentenceCarousel());
  });
  document.querySelectorAll('[data-carousel-next]').forEach(btn => {
    btn.addEventListener('click', () => {
      const total = parseInt(btn.dataset.carouselTotal) || 1;
      app.nextSentenceCarousel(total - 1);
    });
  });

  document.querySelectorAll('[data-review-marking]').forEach(btn => {
    btn.addEventListener('click', () => app.reviewByMarking(parseInt(btn.dataset.reviewMarking)));
  });
  document.getElementById('backToWordListBtn')?.addEventListener('click', () => {
    app._clearStudySession();
    app.studyView = 'wordlist';
    app.render();
  });
  document.getElementById('reviewAllTodayBtn')?.addEventListener('click', () => app.reviewAllTodayWords());
  document.getElementById('resumeStudyBtn')?.addEventListener('click', () => {
    if (app._restoreStudySession()) app.render();
  });
  document.getElementById('discardStudyBtn')?.addEventListener('click', () => {
    app._clearStudySession();
    app.render();
  });
  document.getElementById('revealNextBtn')?.addEventListener('click', () => app.revealNext());

  // Tap-to-reveal box (new two-box flashcard layout)
  document.getElementById('revealBox')?.addEventListener('click', () => app.revealNext());

  // ===== TAP-TO-SAVE: flashcard context words =====
  // (Sentence panel tap-words are handled separately in attachSentencePanelListeners)
  document.querySelectorAll('[data-tap-word]').forEach(span => {
    span.addEventListener('click', (e) => {
      e.stopPropagation(); // prevent revealBox click
      const kanji = span.dataset.tapWord;
      if (!kanji || !app._showWordSavePopup) return;
      app._showWordSavePopup(kanji, span);
    });
  });

  // ===== CANVAS =====
  document.getElementById('clearCanvasBtn')?.addEventListener('click', () => {
    clearCanvas('writingCanvas');
    clearCanvas('srsWritingCanvas');
    app.canvasImageData = null;
  });

  // Initialize canvas if present
  if (document.getElementById('writingCanvas')) {
    initCanvas('writingCanvas');
    app.restoreCanvasData();
  }
  if (document.getElementById('srsWritingCanvas')) {
    initCanvas('srsWritingCanvas');
    app.restoreCanvasData();
  }

  // ===== MARKING BUTTONS =====
  document.querySelectorAll('[data-mark-kanji]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const kanji = btn.dataset.markKanji;
      const value = parseInt(btn.dataset.markValue);
      app.updateMarking(kanji, value);
    });
  });

  // ===== SELF STUDY =====
  document.querySelectorAll('[data-topic-id]').forEach(btn => {
    btn.addEventListener('click', () => app.selectTopic(parseInt(btn.dataset.topicId)));
  });

  document.getElementById('addTopicBtn')?.addEventListener('click', () => {
    app.showAddTopicModal = true;
    app.render();
  });

  document.getElementById('addWordBtn')?.addEventListener('click', () => {
    app.showAddWordModal = true;
    app.render();
  });

  document.getElementById('startSelfStudyBtn')?.addEventListener('click', () => app.startSelfStudy());

  // ===== KANJI SUB-TAB =====
  // Book selection
  document.querySelectorAll('[data-book-code]').forEach(btn => {
    btn.addEventListener('click', () => app.selectBook(btn.dataset.bookCode));
  });

  // Chapter selection
  document.querySelectorAll('[data-chapter-name]').forEach(btn => {
    btn.addEventListener('click', () => app.selectChapter(btn.dataset.chapterName));
  });

  // Kanji back buttons
  document.getElementById('backToBooksBtn')?.addEventListener('click', () => app.backToBooks());
  document.getElementById('backToChaptersBtn')?.addEventListener('click', () => app.backToChapters());

  // Kanji study start
  document.getElementById('startKanjiStudyAllBtn')?.addEventListener('click', () => app.startKanjiStudy(true));
  document.getElementById('startKanjiStudyBtn')?.addEventListener('click', () => app.startKanjiStudy(false));
  document.getElementById('openHandTestBtn')?.addEventListener('click', () => openHandTest(app));

  // Kanji word limit input
  document.getElementById('kanjiWordLimitInput')?.addEventListener('input', (e) => {
    app.studyWordLimit = parseInt(e.target.value) || 0;
  });

  // Kanji marking category filter
  document.querySelectorAll('[data-kanji-category]').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.kanjiCategory;
      if (val === 'clear') {
        app.selectedCategory = null;
      } else {
        const cat = parseInt(val);
        app.selectedCategory = app.selectedCategory === cat ? null : cat;
      }
      app.render();
    });
  });

  // ===== SRS =====
  document.querySelectorAll('[data-srs-test-type]').forEach(btn => {
    btn.addEventListener('click', () => {
      app.srsConfig.testType = btn.dataset.srsTestType;
      app.render();
    });
  });

  // SRS Selection Mode Toggle (By Level / By Marking)
  document.querySelectorAll('[data-srs-sel-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      app.srsConfig.selectionMode = btn.dataset.srsSelMode;
      app.render();
    });
  });

  // SRS Level Mode Toggle (All Equal / Custom)
  document.querySelectorAll('[data-srs-level-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      app.srsConfig.levelMode = btn.dataset.srsLevelMode;
      if (app.srsConfig.levelMode === 'all') {
        const n = app.srsConfig.levelPreset;
        app.srsConfig.n1Count = n;
        app.srsConfig.n2Count = n;
        app.srsConfig.n3Count = n;
      }
      app.render();
    });
  });

  // SRS Preset chips (All Equal mode)
  document.querySelectorAll('[data-srs-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      const n = parseInt(btn.dataset.srsPreset);
      app.srsConfig.levelPreset = n;
      app.srsConfig.n1Count = n;
      app.srsConfig.n2Count = n;
      app.srsConfig.n3Count = n;
      app.render();
    });
  });

  // SRS Level inputs (Custom mode)
  ['N1','N2','N3'].forEach(level => {
    document.getElementById(`srs${level}Count`)?.addEventListener('input', (e) => {
      app.srsConfig[level.toLowerCase() + 'Count'] = parseInt(e.target.value) || 0;
    });
  });

  // SRS Level chips (Custom mode per-row)
  document.querySelectorAll('[data-srs-chip]').forEach(btn => {
    btn.addEventListener('click', () => {
      const level = btn.dataset.srsChip;
      const val = parseInt(btn.dataset.srsChipVal);
      app.srsConfig[level.toLowerCase() + 'Count'] = val;
      const input = document.getElementById(`srs${level}Count`);
      if (input) input.value = val;
      app.render();
    });
  });

  // SRS Word Count Inputs — Marking mode
  for (let k = 1; k <= 5; k++) {
    document.getElementById(`srsMarkCount${k}`)?.addEventListener('input', (e) => {
      app.srsConfig.markingCounts[k] = parseInt(e.target.value) || 0;
      const total = Object.values(app.srsConfig.markingCounts).reduce((a, b) => a + b, 0);
      const btn = document.getElementById('startSRSTestBtn');
      if (btn) { btn.disabled = total === 0; btn.textContent = `Start Test (${total} words)`; }
    });
  }

  // SRS Marking chips (per row)
  document.querySelectorAll('[data-srs-mark-chip]').forEach(btn => {
    btn.addEventListener('click', () => {
      const k = parseInt(btn.dataset.srsMarkChip);
      const val = parseInt(btn.dataset.srsMarkChipVal);
      app.srsConfig.markingCounts[k] = val;
      const input = document.getElementById(`srsMarkCount${k}`);
      if (input) input.value = val;
      app.render();
    });
  });

  // SRS Marking "All X"
  document.querySelectorAll('[data-srs-mark-all]').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = parseInt(btn.dataset.srsMarkAll);
      for (let k = 1; k <= 6; k++) {
        app.srsConfig.markingCounts[k] = val;
        const input = document.getElementById(`srsMarkCount${k}`);
        if (input) input.value = val;
      }
      app.render();
    });
  });

  // SRS Interval Toggle (on/off)
  document.getElementById('srsIntervalToggle')?.addEventListener('click', () => {
    app.srsConfig.useSRSIntervals = !(app.srsConfig.useSRSIntervals !== false);
    app.render();
  });

  // SRS Settings panel toggle
  document.getElementById('srsSettingsBtn')?.addEventListener('click', () => {
    const panel = document.getElementById('srsIntervalSettings');
    if (panel) panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
  });

  // SRS Interval Save
  document.getElementById('srsIntervalSave')?.addEventListener('click', () => {
    const intervals = {};
    for (let k = 1; k <= 6; k++) {
      intervals[k] = Math.max(1, parseInt(document.getElementById(`srsInterval${k}`)?.value) || 7);
    }
    app.saveSRSIntervals(intervals);
    app.render();
  });

  // SRS Interval Reset to defaults
  document.getElementById('srsIntervalReset')?.addEventListener('click', () => {
    app.saveSRSIntervals({ ...DEFAULT_SRS_INTERVALS });
    app.render();
  });

  document.getElementById('startSRSTestBtn')?.addEventListener('click', () => app.startSRSTest());
  document.getElementById('resumeSessionBtn')?.addEventListener('click', () => {
    if (app._restoreSRSSession()) { app.currentTab = 'srs'; app.render(); }
  });
  document.getElementById('discardSessionBtn')?.addEventListener('click', () => {
    app._clearSRSSession(); app.render();
  });
  document.getElementById('backToSRSSetupBtn')?.addEventListener('click', () => app.resetSRS());

  // SRS MCQ Options
  document.querySelectorAll('[data-srs-option]').forEach(btn => {
    btn.addEventListener('click', () => app.selectSRSOption(parseInt(btn.dataset.srsOption)));
  });

  document.getElementById('srsSubmitBtn')?.addEventListener('click', () => app.submitSRSAnswer());
  document.getElementById('srsNextBtn')?.addEventListener('click', () => app.srsNextQuestion());

  // SRS Writing
  document.getElementById('srsRevealWritingBtn')?.addEventListener('click', () => app.revealSRSWriting());
  document.getElementById('srsMarkCorrectBtn')?.addEventListener('click', () => app.markSRSWritingResult(true));
  document.getElementById('srsMarkWrongBtn')?.addEventListener('click', () => app.markSRSWritingResult(false));

  // SRS Results
  document.getElementById('srsRetestWrongBtn')?.addEventListener('click', () => app.retestWrongAnswers());
  document.getElementById('srsNewTestBtn')?.addEventListener('click', () => app.resetSRS());

  // ===== STORIES =====
  document.querySelectorAll('[data-story-group-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      const groupId = parseInt(btn.dataset.storyGroupId);
      app.selectedStoryGroup = app.storyGroups.find(g => g.id === groupId);
      app.render();
    });
  });

  document.getElementById('backToStoryListBtn')?.addEventListener('click', () => {
    app.selectedStoryGroup = null;
    app.render();
  });

  // Story search — surgical DOM update, never destroys the input
  const storyInput = document.getElementById('storySearchInput');
  if (storyInput) {
    let debounceTimer = null;

    const updateResults = () => {
      const resultsDiv = document.getElementById('storySearchResults');
      if (resultsDiv) {
        resultsDiv.innerHTML = renderStorySearchResults(app);
        attachStoryResultListeners(app);
      }
    };

    storyInput.addEventListener('input', (e) => {
      app.storyFilter = e.target.value;
      if (!e.target.value) app.storySearchMode = 'groups';
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(updateResults, 300);
    });
  }

  // ===== STORY SEARCH MODE (handled in attachStoryResultListeners for surgical updates) =====
  // Initial page load mode toggle (before any search is done)
  document.querySelectorAll('[data-story-search-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      app.storySearchMode = btn.dataset.storySearchMode;
      const resultsDiv = document.getElementById('storySearchResults');
      if (resultsDiv) {
        resultsDiv.innerHTML = renderStorySearchResults(app);
        attachStoryResultListeners(app);
      }
    });
  });

  // ===== STORY OVERLAY =====
  // Open story from any 📖 button
  document.querySelectorAll('[data-open-story]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const kanji = btn.dataset.openStory;
      const hiragana = btn.dataset.storyHiragana || '';
      const meaning = btn.dataset.storyMeaning || '';
      const word = app.kanjiWords.find(w => w.kanji === kanji)
        || { kanji, hiragana, meaning };
      app.openStoryOverlay(word);
    });
  });

  // Close story overlay
  document.getElementById('closeStoryOverlayBtn')?.addEventListener('click', () => app.closeStoryOverlay());
  document.getElementById('storyOverlayBg')?.addEventListener('click', (e) => {
    if (e.target.id === 'storyOverlayBg') app.closeStoryOverlay();
  });

  // Story part tabs
  document.querySelectorAll('[data-story-part]').forEach(btn => {
    btn.addEventListener('click', () => app.storySelectPart(btn.dataset.storyPart));
  });

  // Story go to group
  document.querySelectorAll('[data-story-go-group]').forEach(btn => {
    btn.addEventListener('click', () => app.storyGoGroup(btn.dataset.storyGoGroup, btn.dataset.storyHighlight));
  });

  // Story back to breakdown
  document.getElementById('storyBackToBreakdownBtn')?.addEventListener('click', () => app.storyBackToBreakdown());

  // ===== STORY ALERT =====
  document.querySelectorAll('[data-flag-story]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      app.openStoryAlert(btn.dataset.flagStory, btn.dataset.flagGroup || '', 'overlay');
    });
  });

  document.getElementById('closeStoryAlertBtn')?.addEventListener('click', () => app.closeStoryAlert());
  document.getElementById('storyAlertOverlayBg')?.addEventListener('click', (e) => {
    if (e.target.id === 'storyAlertOverlayBg') app.closeStoryAlert();
  });
  document.querySelectorAll('[data-alert-type]').forEach(btn => {
    btn.addEventListener('click', () => { app.storyAlertType = btn.dataset.alertType; app.render(); });
  });
  document.getElementById('storyAlertCommentInput')?.addEventListener('input', (e) => {
    app.storyAlertComment = e.target.value;
  });
  document.getElementById('submitStoryAlertBtn')?.addEventListener('click', () => app.submitStoryAlert());

  // ===== WORD ALERT =====
  document.querySelectorAll('[data-flag-word]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const word = {
        kanji: btn.dataset.flagWord,
        hiragana: btn.dataset.flagWordHiragana || '',
        meaning: btn.dataset.flagWordMeaning || ''
      };
      app.openWordAlert(word, 'wordlist');
    });
  });

  document.getElementById('closeWordAlertBtn')?.addEventListener('click', () => app.closeWordAlert());
  document.getElementById('wordAlertOverlayBg')?.addEventListener('click', (e) => {
    if (e.target.id === 'wordAlertOverlayBg') app.closeWordAlert();
  });
  document.querySelectorAll('[data-word-alert-type]').forEach(btn => {
    btn.addEventListener('click', () => { app.wordAlertType = btn.dataset.wordAlertType; app.render(); });
  });
  document.getElementById('wordAlertCommentInput')?.addEventListener('input', (e) => {
    app.wordAlertComment = e.target.value;
  });
  document.getElementById('submitWordAlertBtn')?.addEventListener('click', () => app.submitWordAlert());

  // ===== WORD RELATIONS (Folder-based navigation) =====

  // Level 1: Folder selection
  document.querySelectorAll('[data-rel-folder]').forEach(btn => {
    btn.addEventListener('click', () => {
      app.openRelationsFolder(btn.dataset.relFolder);
    });
  });

  // Level 2: Group selection (inside a folder)
  document.querySelectorAll('[data-word-group-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      app.selectWordGroup(parseInt(btn.dataset.wordGroupId));
    });
  });

  // Back: folders <- group list
  document.getElementById('backToFoldersBtn')?.addEventListener('click', () => {
    app.backToFolders();
  });

  // Back: group list <- group detail
  document.getElementById('backToRelationsListBtn')?.addEventListener('click', () => {
    app.backToRelationsList();
  });

  // Relations pagination
  document.getElementById('relPrevPageBtn')?.addEventListener('click', () => {
    if (app.relationsPage > 0) { app.relationsPage--; app.render(); }
  });
  document.getElementById('relNextPageBtn')?.addEventListener('click', () => {
    app.relationsPage++;
    app.render();
  });

  // Toggle hide-studied filter
  document.getElementById('relToggleHideStudied')?.addEventListener('click', () => {
    app.relationsHideStudied = !app.relationsHideStudied;
    app.relationsPage = 0;
    app.render();
  });

  // Mark / unmark group as studied (in group detail header)
  // Phase 4: persist to japanese_group_study_log via Supabase; localStorage no longer used.
  document.getElementById('markGroupStudiedBtn')?.addEventListener('click', async () => {
    const groupId = app.selectedWordGroup?.id;
    if (groupId == null) return;
    const userId = app.user?.id;
    if (!userId) return;

    if (!app.relationsStudiedGroups) app.relationsStudiedGroups = new Set();

    const willBeStudied = !app.relationsStudiedGroups.has(groupId);
    if (willBeStudied) {
      app.relationsStudiedGroups.add(groupId);
    } else {
      app.relationsStudiedGroups.delete(groupId);
    }

    try {
      await setGroupStudied(app.supabase, userId, groupId, willBeStudied);
    } catch (err) {
      console.error('[Phase 4] Failed to persist group study state:', err);
    }

    app.render();
  });

  // Relations search — IME-safe with debounce
  const relSearchInput = document.getElementById('relationsSearchInput');
  if (relSearchInput) {
    let composing = false;
    let debounceTimer = null;

    relSearchInput.addEventListener('compositionstart', () => { composing = true; });
    relSearchInput.addEventListener('compositionend', (e) => {
      composing = false;
      app.relationsSearch = e.target.value;
      app.relationsPage = 0;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        app.render();
        const el = document.getElementById('relationsSearchInput');
        if (el) el.focus();
      }, 100);
    });

    relSearchInput.addEventListener('input', (e) => {
      if (composing) return;
      app.relationsSearch = e.target.value;
      app.relationsPage = 0;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        app.render();
        const el = document.getElementById('relationsSearchInput');
        if (el) el.focus();
      }, 300);
    });
  }

  // Add word to group
  document.getElementById('showAddWordBtn')?.addEventListener('click', () => {
    document.getElementById('showAddWordBtn').classList.add('hidden');
    document.getElementById('addWordForm').classList.remove('hidden');
    document.getElementById('addWordKanjiInput')?.focus();
  });

  document.getElementById('submitAddWordBtn')?.addEventListener('click', () => {
    const input = document.getElementById('addWordKanjiInput');
    if (input && app.selectedWordGroup) {
      app.addWordToGroup(app.selectedWordGroup.id, input.value);
    }
  });

  // Submit on Enter key in add word input
  document.getElementById('addWordKanjiInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && app.selectedWordGroup) {
      const input = document.getElementById('addWordKanjiInput');
      if (input) app.addWordToGroup(app.selectedWordGroup.id, input.value);
    }
  });

  // View group from flashcard badge — show inline preview instead of navigating away
  document.querySelectorAll('[data-view-group]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const groupId = parseInt(btn.dataset.viewGroup);
      if (app._showGroupPreview) {
        app._showGroupPreview(groupId, btn);
      }
    });
  });

  // Request missing story from story overlay
  document.querySelectorAll('[data-request-story]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const kanji = btn.dataset.requestStory;
      if (kanji && app.requestMissingStory) {
        app.requestMissingStory(kanji);
      }
    });
  });

  // ===== MODALS =====
  document.getElementById('closeModalBtn')?.addEventListener('click', () => {
    app.showAddTopicModal = false;
    app.showAddWordModal = false;
    app.render();
  });

  document.getElementById('modalOverlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'modalOverlay') {
      app.showAddTopicModal = false;
      app.showAddWordModal = false;
      app.render();
    }
  });

  document.getElementById('submitTopicBtn')?.addEventListener('click', () => app.submitNewTopic());
  document.getElementById('submitWordBtn')?.addEventListener('click', () => app.submitNewWord());
}

function updateSRSButton(app) {
  const total = app.srsConfig.n1Count + app.srsConfig.n2Count + app.srsConfig.n3Count;
  const btn = document.getElementById('startSRSTestBtn');
  if (btn) {
    btn.disabled = total === 0;
    btn.textContent = `Start Test (${total} words)`;
  }
}
