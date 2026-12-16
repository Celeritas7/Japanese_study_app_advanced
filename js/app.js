// JLPT Vocabulary Master - Main Application
// Version 12.0

import { installEditorHold, holdEditorAction } from './editor-hold.mjs';
import { runVerifiedWrite, readPendingWrites, confirmsRows, pendingScriptWordConflict } from './verified-write.mjs';
import { createDraftRecovery, canvasPNG, isLocalPNG } from './draft-recovery.mjs';
import { renderRecovery, downloadLocalFile } from './render-recovery.mjs';
import { ownedKey } from './owned-local-state.mjs';
import { createVerifiedTechnicalClient, observeVerifiedUser } from './technical-session.mjs';
import { SUPABASE_URL, SUPABASE_ANON_KEY, DEFAULT_SRS_INTERVALS } from './config.js';
import { getMarking, sampleArray, shuffleArray, generatePronunciationMutations, showToast, escapeHtml } from './utils.js';
import {
  loadMarkings, loadStoryGroups, loadStories,
  loadSimilarGroups, loadSelfStudyTopics, loadSelfStudyWords,
  updateMarkingInDB, addTopic, addSelfStudyWord,
  loadMarkingCategories, DEFAULT_MARKING_CATEGORIES, saveStoryAlert, saveWordAlert,
  loadUnifiedWords, loadUnifiedWordBooks, loadSentencesForWords,
  loadAllUnifiedSentences, updateSentenceRating, linkSentenceToWord,
  addNewSentenceAndLink, bulkAddSentences, bulkLinkSentences,
  updateSentenceVerified, addSentenceTag, removeSentenceTag,
  loadWordGroups, loadWordGroupMembers,
  loadGroupStudyLog, setGroupStudied,
  insertUnknownWord,
  upsertDailyActivity, fetchDailyActivity
} from './data.js';
import { saveCanvasData, restoreCanvasData } from './canvas.js';
import {
  renderLoading, renderLogin, renderHeader, renderTabs, renderStudySubTabs,
  renderLevelSelector, renderWeekDaySelector, renderWordList, renderFlashcard,
  renderSelfStudyTopics, renderSelfStudyWordList,
  renderWordAlertForm, renderStudyResults
} from './render.js';
import { renderSRSTab } from './render-srs.js';
import { renderStoriesTab, renderStoryOverlay, renderStoryAlertForm } from './render-stories.js';
import { renderRelationsTab, getWordGroupBadges, renderGroupBadges } from './render-relations.js';
import { renderKanjiTab, renderSentencePanel, renderAddSentenceSheet, renderReviewQueue, extractKanjiStem, findWordInSentence, getCurrentStudyWord } from './render-kanji.js';
import { renderHome, renderHomeHeader, renderStreakSheet } from './render-home.js';
import { renderBottomNav, renderMoreSheet } from './render-nav.js';
import { attachEventListeners } from './events.js';
import * as storyOverlay from './handlers/story-overlay.js';
import * as storyAlert from './handlers/story-alert.js';
import * as wordAlert from './handlers/word-alert.js';
import * as addSentence from './handlers/add-sentence.js';
import * as bulkLinker from './handlers/bulk-linker.js';
import * as reviewQueue from './handlers/review-queue.js';
import { rmInit, rmComplete } from './rmSession.js?v=37';

const DRAFT_INPUT_IDS = ['storyAlertCommentInput', 'wordAlertCommentInput',
  'newSentenceTextInput', 'newSentenceMeaningInput', 'newSentenceSourceInput', 'newSentenceLevelInput',
  'bulkSentenceInput', 'bulkSourceInput', 'bulkLevelInput', 'editHintInput', 'addWordKanjiInput',
  'topicNameInput', 'topicDescInput', 'wordKanjiInput', 'wordHiraganaInput', 'wordMeaningInput', 'wordHintInput'];

export class JLPTStudyApp {
  constructor() {
    const verified = createVerifiedTechnicalClient(window.supabase.createClient, SUPABASE_URL, SUPABASE_ANON_KEY, { requireMutationLease: true });
    this.supabase = verified.client;
    this.technicalSession = verified.gate;
    this.pendingOperations = new Map();
    this.receiptStorage = null;
    try {
      this.receiptStorage = localStorage;
      readPendingWrites(this.receiptStorage, this.pendingOperations);
    } catch { /* Reads stay available; a new write must retain its receipt first. */ }
    this.heldDrafts = new Map();
    this.draftRecovery = createDraftRecovery({ storage: this.receiptStorage, gate: this.technicalSession });
    this.recoveryView = null;
    this.recoveryNotice = '';
    this._recoveryDirty = false;
    window.sb = this.supabase;

    this.user = null;
    this.isGuestMode = false;
    this.loading = true;
    this.syncing = false;

    this.vocabulary = [];
    this.markings = {};
    this.dailyActivity = [];       // [{ activity_date, words_practiced }] — powers the Home 🔥 streak
    this._lastActivitySync = 0;    // debounce guard for _syncDailyActivity
    this.showStreakSheet = false;  // Home streak bottom sheet open state
    this.streakCalMonth = 0;       // calendar month offset from current month (0 = this month)
    this.markingTimestamps = {}; // kanji → Date when marking was last set
    this.srsIntervals = JSON.parse(localStorage.getItem('srs_intervals') || 'null') || { ...DEFAULT_SRS_INTERVALS };
    this.markingCategories = { ...DEFAULT_MARKING_CATEGORIES };
    this.storyGroups = [];
    this.stories = [];
    this.similarGroups = [];

    // Word relations (replaces Similar tab)
    this.wordGroups = [];
    this.wordGroupMembers = [];
    this.selectedWordGroup = null;
    this.relationsCategory = null;   // which folder is open (null = folder view)
    this.relationsFilter = 'all';
    this.relationsSearch = '';
    this.relationsPage = 0;
    this.relationsStudiedGroups = new Set();  // populated by loadAllData() (Phase 4)
    this.selfStudyTopics = [];
    this.selfStudyWords = [];

    // Unified kanji data
    this.kanjiWords = [];      // from japanese_unified_words
    this.kanjiWordBooks = [];  // from japanese_unified_word_books
    this.kanjiView = 'books';  // 'books', 'chapters', 'wordlist', 'flashcard'
    this.selectedBook = null;     // book_code
    this.selectedChapter = null;  // chapter name
    this.kanjiSentenceMap = {};   // word_id → [{ link_id, sentence_id, sentence, meaning_en, rating, source, jlpt_level }]
    this.allUnifiedSentences = [];  // all sentences for discovery
    this.sentencePanelExpanded = false;
    this.sentenceCarouselIdx = 0;  // which linked sentence the flashcard yellow box shows (resets on word change)

    // Add sentence bottom sheet
    this.showAddSentenceSheet = false;
    this.addSentenceSaving = false;
    this.newSentenceText = '';
    this.newSentenceMeaning = '';
    this.newSentenceSource = 'manual';

    // Bulk sentence linker
    this.bulkSentenceInput = '';
    this.bulkSource = 'manual';
    this.bulkParsedResults = null; // [{ sentence, meaning, detectedWords, linkedWordIds }]
    this.bulkSaving = false;
    this.bulkResultMessage = '';

    // Review queue
    this.reviewFilter = 'unverified';
    this.reviewSourceFilter = 'all';
    this.reviewPage = 0;

    this.currentTab = 'home';
    this.homeView = 'main';          // 'main' | 'groups'
    this.moreOpen = false;   // "More" sheet visibility
    this.homeGroupFilter = 'all';    // group-picker filter chip
    this.studySubTab = 'goi';
    this.studyView = 'level';
    this.selectedLevel = null;
    this.selectedWeekDay = null;
    this.selectedCategory = null;
    this.selectedTestType = 'kanji';
    this.selectedTopic = null;

    // Study level selector
    this.studyMode = 'all'; // 'all' or 'custom' (kept for old sessions; the setup screen no longer shows it)
    this.goiSource = 'mix'; // Goi setup: 'mix' (from levels) or 'chapter' (week/day picker)
    this.studyPreset = 10;
    this.studyLevelCounts = { N1: 10, N2: 10, N3: 10 };

    this.studyWords = [];
    this.currentIndex = 0;
    this.revealStep = 0;
    this.canvasImageData = null;

    this.selectedStoryGroup = null;
    this.storyFilter = '';
    this.storySearchMode = 'groups'; // 'groups', 'kanji', 'words'
    this.selectedSimilarGroup = null;
    this.similarFilter = { search: '' };

    // Story overlay state
    this.storyOverlay = null; // { word, step, expandedPart, groupKey, highlightKanji, kanjiParts }

    // Story alert state
    this.storyAlertTarget = null; // { kanji, groupKanji, source }
    this.storyAlertComment = '';
    this.storyAlertType = 'incorrect';
    this.storyAlertSaving = false;

    // Word alert state
    this.wordAlertTarget = null; // { kanji, hiragana, meaning, source }
    this.wordAlertComment = '';
    this.wordAlertType = 'wrong_reading';
    this.wordAlertSaving = false;

    this.srsView = 'setup';
    this.srsConfig = {
      n1Count: 0, n2Count: 0, n3Count: 0,
      testType: 'hiragana_to_kanji',
      selectionMode: 'level', // 'level' or 'marking'
      markingCounts: { 1: 1, 2: 1, 3: 2, 4: 3, 5: 3, 6: 3 },
      levelMode: 'all', // 'all' or 'custom' (within By Level)
      levelPreset: 5,
      useSRSIntervals: true, // filter by due date in marking mode
    };

    // Study word limit
    this.studyWordLimit = 0;
    this.srsWords = [];
    this.srsCurrentIndex = 0;
    this.srsAnswers = [];
    this.srsOptions = [];
    this.srsSelectedAnswer = null;
    this.srsShowResult = false;

    this.showAddTopicModal = false;
    this.showAddWordModal = false;

    this.init();
  }

  async init() {
    rmInit();   // capture ?rm_task= before any navigation strips it
    installEditorHold(document, 'main');
    this._installRecoveryCapture();
    this.render();
    this.identityObserver = observeVerifiedUser(this.technicalSession, user => {
      if (!user) this._retainAndClearPrivatePresentation();
      this.user = user;
      this.isGuestMode = false;
      this.loading = false;
      if (user) this.loadAllData().catch(() => {
        this.syncing = false;
        showToast('Online data unavailable. Sign in again or retry. Local work is retained.');
        this.render();
      });
      this.render();
    });
    await this.identityObserver.ready;
  }

  _retainAndClearPrivatePresentation() {
    this._captureRecoveryDraft('account-boundary', true);
    // Capture the actual form controls and live canvases before renderLogin
    // replaces #app. Many old inputs do not update the app's draft properties.
    if (this.user?.id) {
      const formInputs = {};
      for (const id of ['storyAlertCommentInput', 'wordAlertCommentInput',
        'newSentenceTextInput', 'newSentenceMeaningInput', 'newSentenceSourceInput', 'newSentenceLevelInput',
        'bulkSentenceInput', 'bulkSourceInput', 'bulkLevelInput', 'editHintInput', 'addWordKanjiInput',
        'topicNameInput', 'topicDescInput', 'wordKanjiInput', 'wordHiraganaInput', 'wordMeaningInput', 'wordHintInput']) {
        const input = document.getElementById(id);
        if (input && typeof input.value === 'string') formInputs[id] = input.value;
      }
      const canvases = {};
      for (const id of ['writingCanvas', 'srsWritingCanvas']) {
        try { const ink = saveCanvasData(id); if (ink) canvases[id] = ink; }
        catch { /* Preserve the last cached drawing if a canvas cannot be read. */ }
      }
      const snapshot = { ownerId: this.user.id, checkpointId: crypto.randomUUID(), formInputs, canvases,
        canvasImageData: canvases.writingCanvas || canvases.srsWritingCanvas || this.canvasImageData,
        storyAlertTarget: this.storyAlertTarget,
        storyAlertComment: formInputs.storyAlertCommentInput ?? this.storyAlertComment,
        wordAlertTarget: this.wordAlertTarget,
        wordAlertComment: formInputs.wordAlertCommentInput ?? this.wordAlertComment,
        newSentenceText: formInputs.newSentenceTextInput ?? this.newSentenceText,
        newSentenceMeaning: formInputs.newSentenceMeaningInput ?? this.newSentenceMeaning,
        newSentenceSource: formInputs.newSentenceSourceInput ?? this.newSentenceSource,
        bulkSentenceInput: formInputs.bulkSentenceInput ?? this.bulkSentenceInput,
        bulkSource: formInputs.bulkSourceInput ?? this.bulkSource,
        bulkParsedResults: this.bulkParsedResults, selectedTopic: this.selectedTopic,
        studyWord: this.studyWords?.[this.currentIndex], srsWord: this.srsWords?.[this.srsCurrentIndex] };
      const earlier = this.heldDrafts.get(this.user.id) || [];
      this.heldDrafts.set(this.user.id, [...earlier, snapshot]);
    }
    this._dismissWordSavePopup();
    this._dismissGroupPreview();
    for (const key of ['vocabulary', 'dailyActivity', 'storyGroups', 'stories', 'similarGroups',
      'selfStudyTopics', 'selfStudyWords', 'kanjiWords', 'kanjiWordBooks', 'allUnifiedSentences',
      'wordGroups', 'wordGroupMembers', 'studyWords', 'srsWords', 'srsAnswers', 'srsOptions']) this[key] = [];
    this.markings = {}; this.markingTimestamps = {}; this.kanjiSentenceMap = {};
    this.markingCategories = { ...DEFAULT_MARKING_CATEGORIES };
    this.relationsStudiedGroups = new Set(); this.knownKanjiSet = new Set();
    this._wordGroupLookup = {}; this._groupMemberCount = {};
    for (const key of ['canvasImageData', 'storyOverlay', 'storyAlertTarget', 'wordAlertTarget',
      'selectedTopic', 'selectedWordGroup', 'selectedStoryGroup', 'selectedSimilarGroup',
      'selectedBook', 'selectedChapter', 'selectedCategory', 'selectedLevel', 'selectedWeekDay',
      'relationsCategory', 'bulkParsedResults', 'srsSelectedAnswer']) this[key] = null;
    for (const key of ['storyAlertComment', 'wordAlertComment', 'newSentenceText', 'newSentenceMeaning',
      'bulkSentenceInput', 'bulkResultMessage', 'relationsSearch', 'storyFilter']) this[key] = '';
    this.newSentenceSource = 'manual'; this.bulkSource = 'manual'; this.similarFilter = { search: '' };
    this.showAddSentenceSheet = false; this.showAddTopicModal = false; this.showAddWordModal = false;
    this.storyAlertSaving = false; this.wordAlertSaving = false; this.addSentenceSaving = false;
    this.bulkSaving = false; this.srsShowResult = false; this._lastActivitySync = 0;
    this.studyView = 'level'; this.kanjiView = 'books'; this.srsView = 'setup';
    this.recoveryView = null; this._presentedDraft = null; this._recoveryDirty = false;
    // The durable variants and any quota-held memory stay with their original
    // owner. They are never shown to the next account or automatically replayed.
  }

  _recoveryStore() {
    return this.draftRecovery ||= createDraftRecovery({ storage: this.receiptStorage, gate: this.technicalSession });
  }

  _draftContext() {
    return { tab: this.currentTab, studySubTab: this.studySubTab,
      word: this.studyWords?.[this.currentIndex], srsWord: this.srsWords?.[this.srsCurrentIndex],
      topic: this.selectedTopic, group: this.selectedWordGroup,
      storyAlertTarget: this.storyAlertTarget, storyAlertType: this.storyAlertType,
      wordAlertTarget: this.wordAlertTarget, wordAlertType: this.wordAlertType };
  }

  _draftViewKey() {
    return JSON.stringify({ tab: this.currentTab, studySubTab: this.studySubTab,
      studyView: this.studyView, kanjiView: this.kanjiView, srsView: this.srsView,
      testType: this.currentTab === 'srs' ? this.srsConfig?.testType : this.selectedTestType,
      wordId: getCurrentStudyWord(this)?.id, topicId: this.selectedTopic?.id, groupId: this.selectedWordGroup?.id,
      sentenceSheet: !!this.showAddSentenceSheet, topicModal: !!this.showAddTopicModal, wordModal: !!this.showAddWordModal,
      storyTarget: this.storyAlertTarget, wordTarget: this.wordAlertTarget });
  }

  _readDraftInputs() {
    const values = {};
    for (const id of DRAFT_INPUT_IDS) {
      const field = document.getElementById(id);
      if (field && typeof field.value === 'string') values[id] = field.value;
    }
    for (const field of document.querySelectorAll?.('[data-tag-input]') || [])
      values['sentence-tag:' + field.dataset.tagInput] = field.value;
    return values;
  }

  _restoreVisibleDraftInputs(values) {
    for (const [id, value] of Object.entries(values || {})) {
      const tagId = id.startsWith('sentence-tag:') ? id.slice(13) : null;
      const field = tagId && /^\d+$/.test(tagId) ? document.querySelector(`[data-tag-input="${tagId}"]`) : document.getElementById(id);
      if (field) field.value = value;
    }
  }

  _preserveActiveDraftForRender() {
    if (!this.user?.id || this._presentedDraft?.ownerId !== this.user.id || this._presentedDraft.key !== this._draftViewKey()) return null;
    const values = this._readDraftInputs();
    try {
      const ink = saveCanvasData('writingCanvas') || saveCanvasData('srsWritingCanvas');
      if (ink) this.canvasImageData = ink;
    } catch { /* Durable recovery and the last readable drawing remain available. */ }
    return values;
  }

  _captureRecoveryDraft(reason = 'edit', force = false) {
    const ownerId = this._presentedDraft?.ownerId || this.user?.id;
    if (!ownerId || (!force && !this._recoveryDirty)) return;
    const formInputs = this._readDraftInputs(), canvases = {};
    let inkFailed = false;
    for (const id of ['writingCanvas', 'srsWritingCanvas']) {
      try {
        const png = canvasPNG(document, id, id === 'writingCanvas' ? this.canvasImageData : null);
        if (png) canvases[id] = png;
      } catch { inkFailed = true; }
    }
    if (!Object.keys(formInputs).length && !Object.keys(canvases).length && !inkFailed) { this._recoveryDirty = false; return; }
    try {
      const result = this._recoveryStore().capture(ownerId, 'Main study draft', {
        formInputs, canvases, context: this._presentedDraft?.context || this._draftContext(),
        ...(inkFailed ? { incompleteInk: true } : {})
      });
      this._recoveryDirty = !result.durable || inkFailed;
      if (!result.durable || inkFailed) this.recoveryNotice = 'Keep this tab open. Some local work could not be stored; review and export retained work before leaving.';
      return result;
    } catch {
      this.recoveryNotice = 'Keep this tab open. Local recovery is incomplete; review and export retained work before leaving.';
    } finally {
      const notice = document.getElementById('recoveryRetentionStatus');
      if (notice) notice.textContent = this.recoveryNotice || '';
    }
  }

  _installRecoveryCapture() {
    const isDraft = target => target?.matches?.('#storyAlertCommentInput,#wordAlertCommentInput,#newSentenceTextInput,#newSentenceMeaningInput,#newSentenceSourceInput,#newSentenceLevelInput,#bulkSentenceInput,#bulkSourceInput,#bulkLevelInput,#editHintInput,#addWordKanjiInput,#topicNameInput,#topicDescInput,#wordKanjiInput,#wordHiraganaInput,#wordMeaningInput,#wordHintInput,[data-tag-input]');
    const input = event => { if (isDraft(event.target)) { this._recoveryDirty = true; this._captureRecoveryDraft('input'); } };
    document.addEventListener('input', input, true); document.addEventListener('change', input, true);
    const isCanvas = target => ['writingCanvas', 'srsWritingCanvas'].includes(target?.id);
    const drawing = event => { if (isCanvas(event.target) && (event.buttons === 1 || event.touches?.length)) this._recoveryDirty = true; };
    document.addEventListener('mousemove', drawing, true); document.addEventListener('touchmove', drawing, true);
    const strokeEnd = event => { if (isCanvas(event.target)) this._captureRecoveryDraft('drawing'); };
    for (const event of ['mouseup', 'touchend', 'mouseout']) document.addEventListener(event, strokeEnd, true);
    document.addEventListener('click', () => this._captureRecoveryDraft('navigation'), true);
    window.addEventListener('pagehide', () => this._captureRecoveryDraft('leaving', true));
  }

  _ownRecoveryReceipts(ownerId) {
    let receiptReadFailed = false;
    try { readPendingWrites(this.receiptStorage, this.pendingOperations); } catch { receiptReadFailed = true; }
    return { receipts: [...this.pendingOperations.values()].filter(item => item.ownerId === ownerId).map(item => structuredClone(item)), receiptReadFailed };
  }

  async openRecovery() {
    const ownerId = this.user?.id; this._captureRecoveryDraft('review', true);
    try {
      return await this._recoveryStore().withOwner(ownerId, data => {
        if (this.user?.id !== ownerId) return;
        this.recoveryView = { ...data, ...this._ownRecoveryReceipts(ownerId) };
        this._renderRecoveryPanel();
      });
    } catch { showToast('Verify the original account to review its retained work.', 'error'); }
  }

  closeRecovery() {
    this.recoveryView = null; document.getElementById('recoveryOverlay')?.remove();
  }

  _renderRecoveryPanel() {
    document.getElementById('recoveryOverlay')?.remove();
    document.getElementById('app')?.insertAdjacentHTML('beforeend', renderRecovery(this));
    this._attachRecoveryListeners();
  }

  _attachRecoveryListeners() {
    const bind = (element, listener) => {
      if (!element || element.dataset.recoveryBound) return;
      element.dataset.recoveryBound = 'true'; element.addEventListener('click', listener);
    };
    bind(document.getElementById('openRecoveryBtn'), () => this.openRecovery());
    bind(document.getElementById('closeRecoveryBtn'), () => this.closeRecovery());
    bind(document.getElementById('exportRecoveryBtn'), () => this.exportRecovery());
    for (const button of document.querySelectorAll('[data-export-recovery-ink]'))
      bind(button, () => this.exportRecovery(button.dataset.exportRecoveryInk, button.dataset.canvasId));
  }

  async exportRecovery(checkpointId = null, canvasId = null) {
    const ownerId = this.user?.id; this._captureRecoveryDraft('export', true);
    try {
      return await this._recoveryStore().withOwner(ownerId, data => {
        if (this.user?.id !== ownerId) return;
        if (checkpointId) {
          const png = data.variants.find(item => item.checkpointId === checkpointId)?.payload.canvases?.[canvasId];
          if (!isLocalPNG(png)) throw new Error('The selected drawing is unavailable');
          const anchor = document.createElement('a'); anchor.href = png; anchor.download = 'japanese-study-handwriting.png'; anchor.click();
        } else {
          const bundle = { version: 1, exportedAt: new Date().toISOString(), ...data, ...this._ownRecoveryReceipts(ownerId) };
          downloadLocalFile(document, JSON.stringify(bundle, null, 2), 'japanese-study-retained-work.json');
        }
      });
    } catch { showToast('Export is held. Verify the original account and try again.', 'error'); }
  }

  // Anonymous visitors cannot assume an existing account's identity.
  async enterGuestMode() {
    showToast('Sign in with your approved account to use online study data.');
  }

  async signInWithGoogle() {
    this.technicalSession.resume();
    const { error } = await this.supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + window.location.pathname }
    });
    if (error) alert('Login failed: ' + error.message);
  }

  async signOut() {
    this.technicalSession.pause();
    // Hide private presentation immediately, including while logout is pending.
    this.user = null;
    this.isGuestMode = false;
    this.render();
    const { error } = await this.supabase.auth.signOut();
    if (error) {
      showToast('Sign-out is not confirmed. Retry sign out before another account uses this page.');
      return;
    }
    this.currentTab = 'study';
    this.studyView = 'level';
    this.render();
  }

  async loadAllData() {
    const lease = await this.technicalSession.begin();
    if (this.user?.id !== lease.uid) { this.technicalSession.release(lease); return; }
    const scoped = this.technicalSession.scope(lease);
    this.syncing = true;
    this.render();

    const userId = this.user?.id;

    const [markingsResult, markingCategories, storyGroups, stories, similarGroups, topics, words, kanjiWords, kanjiWordBooks, allSentences, wordGroups, wordGroupMembers, relationsStudiedRemote, dailyActivity] = await Promise.all([
      loadMarkings(scoped, userId),
      loadMarkingCategories(scoped, userId),
      loadStoryGroups(scoped),
      loadStories(scoped),
      loadSimilarGroups(scoped),
      loadSelfStudyTopics(scoped, userId),
      loadSelfStudyWords(scoped, userId),
      loadUnifiedWords(scoped),
      loadUnifiedWordBooks(scoped),
      loadAllUnifiedSentences(scoped),
      loadWordGroups(scoped),
      loadWordGroupMembers(scoped),
      loadGroupStudyLog(scoped, userId),
      fetchDailyActivity(scoped, userId)
    ]);

    await this.technicalSession.assert(lease);
    if (this.user?.id !== lease.uid) return;
    this.technicalSession.release(lease);
    this.dailyActivity = dailyActivity || [];

    this.markings = markingsResult.markings || markingsResult;
    this.markingTimestamps = markingsResult.timestamps || {};
    this.markingCategories = markingCategories;
    this.storyGroups = storyGroups;
    this.stories = stories;
    this.similarGroups = similarGroups;
    this.selfStudyTopics = topics;
    this.selfStudyWords = words;
    this.kanjiWords = kanjiWords;
    this.kanjiWordBooks = kanjiWordBooks;
    this.allUnifiedSentences = allSentences;
    this.wordGroups = wordGroups;
    this.wordGroupMembers = wordGroupMembers;

    // Unowned legacy local progress cannot be assigned to whichever account
    // signs in next. Preserve it for explicit owner review; never delete/replay it.
    this.relationsStudiedGroups = relationsStudiedRemote || new Set();

    // ===== PERF: Pre-build lookup caches =====
    // Known kanji set — used by tappable sentence renderer
    this.knownKanjiSet = new Set();
    kanjiWords.forEach(w => { if (w.kanji) this.knownKanjiSet.add(w.kanji); });

    // Word group lookup — wordId → [groupId, ...]
    this._wordGroupLookup = {};
    this._groupMemberCount = {};
    (wordGroupMembers || []).forEach(m => {
      if (!this._wordGroupLookup[m.word_id]) this._wordGroupLookup[m.word_id] = [];
      const gid = m.group_id;
      if (!this._wordGroupLookup[m.word_id].includes(gid)) {
        this._wordGroupLookup[m.word_id].push(gid);
      }
      this._groupMemberCount[gid] = (this._groupMemberCount[gid] || 0) + 1;
    });

    // Derive vocabulary (Goi study words) from unified tables
    // JLPT book entries → one vocabulary item per word-book pairing
    const JLPT_BOOKS = ['JLPT_N1', 'JLPT_N2', 'JLPT_N3'];
    const wordLookup = {};
    kanjiWords.forEach(w => { wordLookup[w.id] = w; });

    this.vocabulary = kanjiWordBooks
      .filter(wb => JLPT_BOOKS.includes(wb.book_code))
      .map(wb => {
        const word = wordLookup[wb.word_id];
        if (!word) return null;
        return {
          ...word,
          level: wb.book_code.replace('JLPT_', ''),  // JLPT_N1 → N1
          weekDayLabel: wb.chapter || '',
          ref_no: wb.ref,
        };
      })
      .filter(Boolean);

    console.log(`Loaded: ${this.vocabulary.length} vocab, ${kanjiWords.length} words, ${kanjiWordBooks.length} book-links, ${allSentences.length} sentences, ${wordGroups.length} word groups`);
    this.syncing = false;

    // Restore active session if one was in progress (SRS takes priority)
    if (this._restoreSRSSession()) {
      this.currentTab = 'srs';
      console.log('Resumed SRS session');
    } else if (this._restoreStudySession()) {
      this.currentTab = 'study';
      console.log('Resumed study session');
    }

    this.render();
  }

  selectTab(tab) {
    this.currentTab = tab;
    if (tab === 'home') {
      // Always land on the main grid, never inside a drilled-down picker.
      this.homeView = 'main';
    }
    if (tab === 'study') {
      // Don't reset if there's an active study session
      const hasSession = localStorage.getItem(ownedKey('study_session', this.user?.id));
      if (!hasSession || this.studyView !== 'flashcard') {
        this.studyView = 'level';
        this.selectedLevel = null;
      }
    }
    this.selectedStoryGroup = null;
    this.selectedSimilarGroup = null;
    this.selectedWordGroup = null;
    this.relationsCategory = null;
    this.render();
  }

  // ===== HOME TAB =====
  //
  // Routes a Home mode-card tap to the right destination. Pure navigation
  // helper — does not touch session state. Anime/Script paths use full page
  // navigation since those features live in standalone HTML files.
  navigateFromHome(modeKey) {
    switch (modeKey) {
      case 'goi':
        this.currentTab = 'study';
        this.studySubTab = 'goi';
        this.studyView = 'level';
        this.selectedLevel = null;
        this.render();
        break;
      case 'kanji':
        this.currentTab = 'study';
        this.studySubTab = 'kanji';
        this.kanjiView = 'books';
        this.selectedBook = null;
        this.selectedChapter = null;
        this.render();
        break;
      case 'srs':
        this.currentTab = 'srs';
        this.render();
        break;
      case 'self':
        this.currentTab = 'study';
        this.studySubTab = 'self_study';
        this.studyView = 'level';
        this.selectedTopic = null;
        this.render();
        break;
      case 'group':
        this.homeView = 'groups';
        this.homeGroupFilter = 'all';
        this.render();
        break;
      case 'anime':
        window.location.href = 'anime-reader.html';
        break;
      case 'script':
        window.location.href = 'script-reader.html';
        break;
    }
  }

  setHomeGroupFilter(filter) {
    this.homeGroupFilter = filter;
    this.render();
  }

  backToHome() {
    this.homeView = 'main';
    this.homeGroupFilter = 'all';
    this.render();
  }

    // ===== BOTTOM NAV =====
  navFromBottomNav(key) {
    if (key === 'more') { this.toggleMore(); return; }
    this.moreOpen = false;
    switch (key) {
      case 'home':  this.selectTab('home'); break;
      case 'study': this.navigateFromHome('goi'); break;
      case 'srs':   this.selectTab('srs'); break;
      case 'group': this.navigateFromHome('group'); break;
    }
  }
  navigateFromMore(key) {
    this.moreOpen = false;
    // Real tabs vs. home-routed modes:
    if (key === 'similar' || key === 'stories') this.selectTab(key);
    else this.navigateFromHome(key);   // self / kanji / anime / script
  }
  toggleMore() { this.moreOpen = !this.moreOpen; this.render(); }
  closeMore()  { if (this.moreOpen) { this.moreOpen = false; this.render(); } }

  // Resume hero tap — restore the saved study session (Goi or Self Study;
  // _restoreStudySession sets the right sub-tab) and jump straight to the
  // flashcard view. Triggered by the user rather than during app boot.
  resumeFromHome() {
    if (this._restoreStudySession()) {
      this.currentTab = 'study';
      this.render();
    } else {
      // Stale session — fall back to the Goi level picker.
      this.navigateFromHome('goi');
    }
  }

  selectHomeGroup(groupId) {
    // Hand off to the existing Relations selection path, which already knows
    // how to render a single group's detail view.
    this.currentTab = 'similar';
    const g = this.wordGroups.find(w => w.id === groupId);
    if (g) this.relationsCategory = g.group_type;
    this.selectedWordGroup = g || null;
    this.homeView = 'main';
    this.render();
  }

  // Word Relations navigation
  selectWordGroup(groupId) {
    const group = this.wordGroups.find(g => g.id === groupId);
    if (group) {
      this.selectedWordGroup = group;
      this.render();
    }
  }

  backToRelationsList() {
    this.selectedWordGroup = null;
    this.render();
  }

  backToFolders() {
    this.relationsCategory = null;
    this.selectedWordGroup = null;
    this.relationsSearch = '';
    this.relationsPage = 0;
    this.render();
  }

  openRelationsFolder(type) {
    this.relationsCategory = type;
    this.relationsSearch = '';
    this.relationsPage = 0;
    this.selectedWordGroup = null;
    this.render();
  }

  async addWordToGroup(groupId, kanji) {
    const wordText = typeof kanji === 'string' ? kanji.trim() : '';
    if (!wordText || !this.wordGroups.some(group => group.id === groupId)) return;
    const originalView = this._draftViewKey();
    const originalInput = document.getElementById('addWordKanjiInput')?.value ?? kanji;
    this._captureRecoveryDraft('group-word', true);
    const candidates = this.kanjiWords.filter(word => word.kanji === wordText);
    if (candidates.length > 1) {
      showToast('More than one word matches. Review the word identity before adding it to this group.', 'error');
      return false;
    }
    const word = candidates[0] && structuredClone(candidates[0]);
    if (word && this.wordGroupMembers.some(item => item.group_id === groupId && item.word_id === word.id)) {
      showToast('This word is already listed in the current group view.'); return false;
    }
    const members = this.wordGroupMembers.filter(item => item.group_id === groupId);
    const membership = { group_id: groupId,
      sort_order: members.length ? Math.max(...members.map(item => item.sort_order || 0)) + 1 : 1 };
    if (word) {
      const payload = { ...membership, word_id: word.id };
      return this._write('group-member:' + groupId + ':' + word.id, payload,
        async (scoped, uid) => {
          // A partially created word can become a known row after reload. That
          // must not turn its unresolved compound attempt into a fresh link.
          await this._assertNoPendingGroupWord(uid, word);
          return scoped.from('japanese_word_group_members').insert(payload).select().single();
        }, ({ data }) => this._commitGroupWord(word, data, originalView, originalInput),
        data => confirmsRows(data, payload, { single: true, requireId: true }),
        prior => pendingScriptWordConflict(prior, word));
    }

    // This is the original main relation form's word shape. Neither shared
    // table receives an inferred user_id, source column or schema fallback.
    const wordInput = { kanji: wordText, hiragana: '', meaning_en: '', hint: '', jlpt_level: '' };
    const target = 'group-word:create';
    const payload = { workflowId: crypto.randomUUID(), group_id: groupId, word: wordInput, membership };
    return this._write(target, payload, async (scoped, uid) => {
      const found = await scoped.from('japanese_unified_words').select('*').eq('kanji', wordText).limit(2);
      if (found.error) throw found.error;
      if (!Array.isArray(found.data) || found.data.length > 1) throw new Error('Word identity needs review');
      const wordCreated = found.data.length === 0;
      const result = wordCreated
        ? await scoped.from('japanese_unified_words').insert(wordInput).select().single()
        : { data: found.data[0], error: null };
      if (result.error) throw result.error;
      if (!confirmsRows(result.data, wordCreated ? wordInput : { kanji: wordText }, { single: true, requireId: true }))
        throw new Error('The intended word is unconfirmed');
      const confirmedWord = result.data;
      const retainedWord = this._recoveryStore().capture(uid, 'Relation word acknowledged', {
        workflowId: payload.workflowId, target, originalIntent: payload, word: confirmedWord, wordCreated });
      if (!retainedWord.durable) throw new Error('Retain the returned word ID before creating its membership');

      readPendingWrites(this.receiptStorage, this.pendingOperations);
      if ([...this.pendingOperations.values()].some(entry => entry.ownerId === uid &&
          entry.target === 'group-member:' + groupId + ':' + confirmedWord.id))
        throw new Error('An earlier membership needs review');
      await this._assertNoPendingGroupWord(uid, confirmedWord, payload.workflowId);
      const expectedMember = { ...membership, word_id: confirmedWord.id };
      const present = await scoped.from('japanese_word_group_members').select('*')
        .eq('group_id', groupId).eq('word_id', confirmedWord.id).limit(2);
      if (present.error) throw present.error;
      if (!Array.isArray(present.data) || present.data.length > 1) throw new Error('Membership identity needs review');
      const membershipCreated = present.data.length === 0;
      const linked = membershipCreated
        ? await scoped.from('japanese_word_group_members').insert(expectedMember).select().single()
        : { data: present.data[0], error: null };
      if (linked.error) throw linked.error;
      if (!confirmsRows(linked.data, membershipCreated ? expectedMember : { group_id: groupId, word_id: confirmedWord.id },
          { single: true, requireId: true })) throw new Error('The intended membership is unconfirmed');
      const retainedLink = this._recoveryStore().capture(uid, 'Relation membership acknowledged', {
        workflowId: payload.workflowId, target, originalIntent: payload, word: confirmedWord,
        wordCreated, membership: linked.data, membershipCreated });
      if (!retainedLink.durable) throw new Error('Retain the returned membership before completing the operation');
      return { data: { word: confirmedWord, membership: linked.data, wordCreated, membershipCreated }, error: null };
    }, ({ data }) => this._commitGroupWord(data.word, data.membership, originalView, originalInput),
    data => confirmsRows(data?.word, data?.wordCreated ? wordInput : { kanji: wordText }, { single: true, requireId: true }) &&
      confirmsRows(data?.membership, { group_id: groupId, word_id: data.word.id,
        ...(data.membershipCreated ? { sort_order: membership.sort_order } : {}) }, { single: true, requireId: true }),
    prior => prior.target === 'ensure-word:' + wordText || pendingScriptWordConflict(prior));
  }

  async _assertNoPendingGroupWord(ownerId, word, exceptWorkflowId) {
    readPendingWrites(this.receiptStorage, this.pendingOperations);
    const unresolved = [...this.pendingOperations.values()].filter(entry => entry.ownerId === ownerId &&
      entry.target === 'group-word:create' && (!exceptWorkflowId || entry.payload.workflowId !== exceptWorkflowId));
    if (!unresolved.length) return;
    if (unresolved.some(entry => typeof entry.payload.workflowId !== 'string' || !entry.payload.workflowId ||
        typeof entry.payload.word?.kanji !== 'string' || !entry.payload.word.kanji))
      throw new Error('A retained word and membership attempt needs review');
    if (unresolved.some(entry => entry.payload.word?.kanji === word.kanji))
      throw new Error('The earlier word and membership attempt needs review');
    // Check returned IDs as well as text: another edit may have renamed the
    // acknowledged word since the interrupted attempt. Recovery stays owner-only.
    await this._recoveryStore().withOwner(ownerId, snapshot => {
      if (snapshot.unreadable || snapshot.storageUnavailable) throw new Error('Retained word identities need review');
      const workflows = new Set(unresolved.map(entry => entry.payload.workflowId));
      if (snapshot.variants.some(entry => ['Relation word acknowledged', 'Relation membership acknowledged'].includes(entry.kind) &&
          workflows.has(entry.payload.workflowId) && entry.payload.target === 'group-word:create' && entry.payload.word?.id === word.id))
        throw new Error('The acknowledged word belongs to an unresolved membership attempt');
    });
  }

  _commitGroupWord(word, membership, originalView, originalInput) {
    if (!this.kanjiWords.some(item => item.id === word.id)) this.kanjiWords.push({ ...word,
      meaning: word.meaning_en || '', level: word.jlpt_level || '', raw: word.kanji,
      supporting_word_1: '', supporting_word_2: '', sentence_before: '', sentence_after: '' });
    this.knownKanjiSet ||= new Set(); this.knownKanjiSet.add(word.kanji);
    if (!this.wordGroupMembers.some(item => item.id === membership.id)) {
      this.wordGroupMembers.push(membership);
      this._groupMemberCount ||= {};
      this._groupMemberCount[membership.group_id] = (this._groupMemberCount[membership.group_id] || 0) + 1;
    }
    this._wordGroupLookup ||= {}; this._wordGroupLookup[word.id] ||= [];
    if (!this._wordGroupLookup[word.id].includes(membership.group_id)) this._wordGroupLookup[word.id].push(membership.group_id);
    const input = document.getElementById('addWordKanjiInput');
    if (this._draftViewKey() === originalView && (!input || input.value === originalInput)) this.render();
    showToast('Word membership confirmed. Newer drafts stay in place.');
  }

  setRelationsFilter(filter) {
    this.relationsFilter = filter;
    this.relationsPage = 0;
    this.render();
  }

  setRelationsSearch(search) {
    this.relationsSearch = search;
    this.relationsPage = 0;
    // Surgical DOM update — don't destroy search input
    const listContainer = document.querySelector('.flex-1.overflow-auto.hide-scrollbar.p-4');
    if (listContainer) {
      // Re-render will happen naturally via events.js debounce
    }
  }

  selectStudySubTab(subTab) {
    this.studySubTab = subTab;
    this.studyView = 'level';
    this.selectedLevel = null;
    this.selectedTopic = null;
    // Reset kanji state when switching sub-tabs
    this.kanjiView = 'books';
    this.selectedBook = null;
    this.selectedChapter = null;
    this.selectedCategory = null;
    this.render();
  }

  selectLevel(level) {
    this.selectedLevel = level;
    this.selectedCategory = null;
    this.studyView = 'weekday';
    this.render();
  }

  // One-tap study of a topic from the Study tab or the Today card.
  startTopic(topicId) {
    const topic = (this.selfStudyTopics || []).find(t => String(t.id) === String(topicId));
    if (!topic) return;
    this.currentTab = 'study';
    this.studySubTab = 'self_study';
    this.selectedTopic = topic;
    this.startSelfStudy();
  }

  selectTopic(topicId) {
    this.selectedTopic = this.selfStudyTopics.find(t => t.id === topicId);
    this.studyView = 'wordlist';
    this.render();
  }

  backToLevel() {
    if (this.studySubTab === 'kanji') {
      // From kanji chapters → back to book list
      this.kanjiView = 'books';
      this.selectedBook = null;
      this.selectedChapter = null;
      this.selectedCategory = null;
    } else {
      this.selectedLevel = null;
      this.selectedTopic = null;
      this.studyView = 'level';
      this._clearStudySession();
    }
    this.render();
  }

  backToWeekDay() {
    if (this.studySubTab === 'kanji') {
      // From kanji flashcard → back to word list (or chapters if no chapter selected)
      this.kanjiView = this.selectedChapter ? 'wordlist' : 'chapters';
      this.selectedCategory = null;
    } else if (this.studySubTab === 'self_study' && this.selectedTopic) {
      // From self-study flashcard → back to the topic's word list
      this.studyView = 'wordlist';
      this._clearStudySession();
    } else {
      this.studyView = 'weekday';
      this.selectedCategory = null;
      this._clearStudySession();
    }
    this.render();
  }

  // ===== KANJI SUB-TAB NAVIGATION =====

  selectBook(bookCode) {
    this.selectedBook = bookCode;
    this.selectedChapter = null;
    this.selectedCategory = null;
    this.kanjiView = 'chapters';
    this.render();
  }

  selectChapter(chapterName) {
    this.selectedChapter = chapterName;
    this.selectedCategory = null;
    this.kanjiView = 'wordlist';
    this.render();
  }

  backToBooks() {
    this.selectedBook = null;
    this.selectedChapter = null;
    this.selectedCategory = null;
    this.kanjiView = 'books';
    this.render();
  }

  backToChapters() {
    this.selectedChapter = null;
    this.selectedCategory = null;
    this.kanjiView = 'chapters';
    this.render();
  }

  async startKanjiStudy(allInBook = false) {
    const ownerId = this.user?.id;
    let lease;
    try {
      lease = await this.technicalSession.begin();
      if (lease.uid !== ownerId || this.user?.id !== ownerId) return;
      const scoped = this.technicalSession.scope(lease);
    // Determine which word IDs to study
    let bookEntries;
    if (allInBook) {
      bookEntries = this.kanjiWordBooks.filter(wb => wb.book_code === this.selectedBook);
    } else {
      bookEntries = this.kanjiWordBooks.filter(wb =>
        wb.book_code === this.selectedBook && wb.chapter === this.selectedChapter
      );
    }

    const wordIds = [...new Set(bookEntries.map(wb => wb.word_id))];
    let words = wordIds.map(id => this.kanjiWords.find(w => w.id === id)).filter(Boolean);

    // Apply marking category filter if set
    if (this.selectedCategory !== null && this.selectedCategory !== undefined) {
      words = words.filter(w => getMarking(this.markings, w) === this.selectedCategory);
    }

    // Read word limit from input
    this.studyWordLimit = parseInt(document.getElementById('kanjiWordLimitInput')?.value) || 0;

    // Load sentences for context AND for the sentence panel
      const sentenceMap = await loadSentencesForWords(scoped, wordIds);
      await this.technicalSession.assert(lease);

      // Store raw sentence map for the sentence panel (with link_id for rating)
      this.kanjiSentenceMap = sentenceMap;

      // Enrich words with best sentence context for flashcard display
      words = words.map(w => {
        const sentences = sentenceMap[w.id];
        if (sentences && sentences.length > 0) {
          const best = sentences[0]; // highest rated
          const sentText = best.sentence || '';
          const match = findWordInSentence(sentText, w.kanji);
          if (match) {
            return {
              ...w,
              sentence_before: sentText.substring(0, match.idx),
              sentence_after: sentText.substring(match.idx + match.matchLen),
              supporting_word_1: sentText.substring(0, match.idx),
              supporting_word_2: sentText.substring(match.idx + match.matchLen),
            };
          }
          return { ...w, sentence: sentText };
        }
        return w;
      });


    // Apply word limit then shuffle
    let shuffled = shuffleArray([...words]);
    if (this.studyWordLimit > 0) shuffled = shuffled.slice(0, this.studyWordLimit);

    this.studyWords = shuffled;
    this.currentIndex = 0;
    this.revealStep = 0;
    this.canvasImageData = null;
    this.sentenceCarouselIdx = 0;
    this.sentencePanelExpanded = false;
    this.kanjiView = 'flashcard';
    this.render();
    } catch (error) { showToast("Study data is unavailable; recheck access before continuing.", "error"); }
    finally { if (lease) this.technicalSession.release(lease); }
  }

  toggleSentencePanel() {
    this.sentencePanelExpanded = !this.sentencePanelExpanded;
    // Surgical update — only re-render the sentence panel div
    const container = document.getElementById('flashcardExtraContent');
    if (container) {
      container.innerHTML = renderSentencePanel(this);
      this.attachSentencePanelListeners();
    }
  }

  prevSentenceCarousel() {
    if (this.sentenceCarouselIdx > 0) {
      this.sentenceCarouselIdx--;
      this.render();
    }
  }

  nextSentenceCarousel(maxIdx) {
    if (this.sentenceCarouselIdx < maxIdx) {
      this.sentenceCarouselIdx++;
      this.render();
    }
  }

  async rateSentence(linkId, newRating) {
    if (![1, 2, 3].includes(newRating)) return;
    let link, wordId;
    for (const [key, rows] of Object.entries(this.kanjiSentenceMap)) {
      const found = rows.find(item => item.link_id === linkId);
      if (found) { link = found; wordId = Number(key); break; }
    }
    if (!link || !Number.isSafeInteger(wordId)) { showToast('Reload the sentence before rating it.', 'error'); return; }
    const payload = { id: linkId, word_id: wordId, sentence_id: link.sentence_id || link.id,
      previous_rating: link.rating ?? null, rating: link.rating === newRating ? null : newRating };
    return this._write('sentence-rating:' + linkId, payload,
      scoped => {
        let query = scoped.from('japanese_unified_word_sentences').update({ rating: payload.rating })
          .eq('id', linkId).eq('word_id', wordId).eq('sentence_id', payload.sentence_id);
        query = payload.previous_rating === null ? query.is('rating', null) : query.eq('rating', payload.previous_rating);
        return query.select().single();
      }, () => {
        for (const rows of Object.values(this.kanjiSentenceMap)) for (const item of rows)
          if (item.link_id === linkId) item.rating = payload.rating;
        this.render();
      }, data => confirmsRows(data, { id: linkId, word_id: wordId, sentence_id: payload.sentence_id,
        rating: payload.rating }, { single: true }));
  }

  async linkSentence(wordId, sentenceId) {
    const word = this.kanjiWords.find(item => item.id === wordId);
    const sentence = this.allUnifiedSentences.find(item => item.id === sentenceId);
    if (!word || !sentence) { showToast('Reload the word and sentence before linking them.', 'error'); return; }
    if ((this.kanjiSentenceMap[wordId] || []).some(item => item.sentence_id === sentenceId)) {
      showToast('This sentence is already linked in the current view.'); return false;
    }
    const originalSentence = structuredClone(sentence);
    const payload = { word_id: wordId, sentence_id: sentenceId, rating: null };
    return this._write('sentence-link:' + wordId + ':' + sentenceId, payload,
      (scoped, uid) => scoped.from('japanese_unified_word_sentences')
        .insert({ ...payload, user_id: uid, created_at: new Date().toISOString() }).select().single(),
      ({ data }) => {
        this.kanjiSentenceMap[wordId] ||= [];
        this.kanjiSentenceMap[wordId].push({ ...originalSentence, link_id: data.id, sentence_id: sentenceId, rating: null });
        this.render(); showToast('Sentence linked.');
      }, (data, uid) => confirmsRows(data, { ...payload, user_id: uid }, { single: true, requireId: true }));
  }

  attachSentencePanelListeners() {
    document.getElementById('toggleSentencePanelBtn')?.addEventListener('click', () => this.toggleSentencePanel());
    document.querySelectorAll('[data-rate-link]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.rateSentence(parseInt(btn.dataset.rateLink), parseInt(btn.dataset.rateValue));
      });
    });
    document.querySelectorAll('[data-link-sentence]').forEach(btn => {
      btn.addEventListener('click', () => {
        const wordId = parseInt(btn.dataset.linkWord);
        const sentenceId = parseInt(btn.dataset.linkSentence);
        if (!wordId || !sentenceId) { showToast('Cannot link: word not found in database', 'error'); return; }
        this.linkSentence(wordId, sentenceId);
      });
    });
    // Verify from sentence panel
    document.querySelectorAll('#flashcardExtraContent [data-verify-sentence]').forEach(btn => {
      btn.addEventListener('click', () => this.verifySentence(parseInt(btn.dataset.verifySentence), 'verified'));
    });
    // Tags from sentence panel
    document.querySelectorAll('#flashcardExtraContent [data-add-tag]').forEach(btn => {
      btn.addEventListener('click', () => this.addTagToSentence(parseInt(btn.dataset.addTag)));
    });
    document.querySelectorAll('#flashcardExtraContent [data-remove-tag]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.removeTagFromSentence(parseInt(btn.dataset.removeTag), btn.dataset.tagValue);
      });
    });

    // ===== TAP-TO-SAVE: word taps in sentence panel =====
    document.querySelectorAll('#flashcardExtraContent [data-tap-word]').forEach(span => {
      span.addEventListener('click', (e) => {
        e.stopPropagation();
        const kanji = span.dataset.tapWord;
        if (!kanji) return;
        this._showWordSavePopup(kanji, span);
      });
    });
  }

  // ===== TAP-TO-SAVE: popup + DB insert =====

  _dismissWordSavePopup() {
    document.querySelector('.word-save-popup')?.remove();
  }

  _showWordSavePopup(kanji, anchorEl) {
    // Remove any existing popup
    this._dismissWordSavePopup();

    // Look up word details
    const found = this.kanjiWords.find(w => w.kanji === kanji);
    const alreadySaved = !!found;

    // Create popup element
    const popup = document.createElement('div');
    popup.className = 'word-save-popup';
    const kanjiEsc = escapeHtml(kanji);

    if (alreadySaved) {
      popup.innerHTML = `
        <div style="display:flex; align-items:flex-start; gap:10px;">
          <div style="flex:1; min-width:0;">
            <div style="display:flex; align-items:center; gap:6px; margin-bottom:2px;">
              <span class="word-save-popup__word">${kanjiEsc}</span>
              ${found.hiragana ? `<span style="color:#67e8f9; font-size:0.75rem;">${escapeHtml(found.hiragana)}</span>` : ''}
              ${found.jlpt_level ? `<span style="font-size:0.6rem; padding:1px 5px; border-radius:3px; background:rgba(251,191,36,0.15); color:#fbbf24;">${escapeHtml(found.jlpt_level)}</span>` : ''}
            </div>
            ${found.meaning_en || found.meaning ? `<div style="font-size:0.7rem; color:#94a3b8; line-height:1.3; max-width:200px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(found.meaning_en || found.meaning || '')}</div>` : ''}
          </div>
          <button class="word-save-popup__btn word-save-popup__btn--cancel" data-dismiss-tap-popup>✕</button>
        </div>
      `;
    } else {
      popup.innerHTML = `
        <span class="word-save-popup__word">${kanjiEsc}</span>
        <div class="word-save-popup__actions">
          <button class="word-save-popup__btn word-save-popup__btn--save" data-save-tap-word="${kanjiEsc}">Save ❌</button>
          <button class="word-save-popup__btn word-save-popup__btn--cancel" data-dismiss-tap-popup>✕</button>
        </div>
      `;
    }

    // Position below the tapped word
    const rect = anchorEl.getBoundingClientRect();

    popup.style.position = 'fixed';
    popup.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 200))}px`;
    popup.style.top = `${rect.bottom + 6}px`;

    document.body.appendChild(popup);

    // Wire save button
    popup.querySelector('[data-save-tap-word]')?.addEventListener('click', async () => {
      const btn = popup.querySelector('[data-save-tap-word]');
      const ownerId = this.user?.id;
      if (btn) { btn.textContent = '...'; btn.disabled = true; }
      const result = await this.saveUnknownWord(kanji);
      if (this.user?.id !== ownerId) return;
      if (result) popup.remove();
      else if (btn && popup.isConnected) { btn.textContent = 'Unconfirmed — review retained work'; btn.disabled = false; }
    });

    // Wire cancel
    popup.querySelector('[data-dismiss-tap-popup]')?.addEventListener('click', () => {
      this._dismissWordSavePopup();
    });

    // Auto-dismiss on outside click (delay to avoid immediate trigger)
    setTimeout(() => {
      const handler = (e) => {
        if (!popup.contains(e.target)) {
          this._dismissWordSavePopup();
          document.removeEventListener('click', handler, true);
        }
      };
      document.addEventListener('click', handler, true);
    }, 50);

    // Auto-dismiss if already saved after 1.5s
    if (alreadySaved) {
      setTimeout(() => this._dismissWordSavePopup(), 1500);
    }
  }

  async saveUnknownWord(kanji) {
    const wordText = typeof kanji === 'string' ? kanji.trim() : '';
    if (!wordText) return;
    const payload = { kanji: wordText, hiragana: '', meaning_en: '', hint: '', jlpt_level: '', source: 'sentence_tap' };
    let existingConfirmed = false;
    return this._write('ensure-word:' + wordText, payload,
      async scoped => {
        const existing = await scoped.from('japanese_unified_words').select('*').eq('kanji', wordText).limit(2);
        if (existing.error) throw existing.error;
        if (!Array.isArray(existing.data) || existing.data.length > 1) throw new Error('Word identity needs review');
        if (existing.data.length === 1) { existingConfirmed = true; return { ...existing, data: existing.data[0], existing: true }; }
        const inserted = await scoped.from('japanese_unified_words').insert(payload).select().single();
        return { ...inserted, existing: false };
      }, ({ data, existing }) => {
        if (!this.kanjiWords.some(item => item.id === data.id)) this.kanjiWords.push({ ...data,
          meaning: data.meaning_en || '', level: data.jlpt_level || '', raw: data.kanji,
          supporting_word_1: '', supporting_word_2: '', sentence_before: '', sentence_after: '' });
        this.knownKanjiSet ||= new Set(); this.knownKanjiSet.add(wordText);
        showToast(existing ? 'Existing word confirmed.' : 'Word saved. Reading and meaning can be added in the editor.');
      }, data => confirmsRows(data, existingConfirmed ? { kanji: wordText } : payload, { single: true, requireId: true }),
      prior => pendingScriptWordConflict(prior));
  }

  // ===== ADD SENTENCE BOTTOM SHEET =====

  openAddSentenceSheet() { return addSentence.open(this); }
  closeAddSentenceSheet() { return addSentence.close(this); }
  async submitNewSentence() {
    const word = getCurrentStudyWord(this);
    const known = word && this.kanjiWords.find(item => item.id === word.id);
    const submittedInputs = this._readDraftInputs();
    const text = submittedInputs.newSentenceTextInput?.trim();
    if (!known || !text) { showToast('Enter a sentence for a known word.', 'error'); return; }
    const sentence = { sentence: text,
      meaning_en: submittedInputs.newSentenceMeaningInput?.trim() || null,
      source: submittedInputs.newSentenceSourceInput?.trim() || 'manual',
      jlpt_level: submittedInputs.newSentenceLevelInput || word.jlpt_level || word.level || null,
      difficulty: 1 };
    const payload = { workflowId: crypto.randomUUID(), word_id: known.id, sentence };
    // A changed draft is still a proposal within the unresolved create flow.
    // Keep one stable owner-local target until the earlier creation is reviewed.
    const target = 'new-sentence:create';
    return this._write(target, payload, async (scoped, uid) => {
      const created = await scoped.from('japanese_unified_sentences').insert(sentence).select().single();
      if (created.error) throw created.error;
      if (!confirmsRows(created.data, sentence, { single: true, requireId: true })) throw new Error('Sentence creation is unconfirmed');
      const checkpoint = this._recoveryStore().capture(uid, 'Sentence creation acknowledged', {
        workflowId: payload.workflowId, target, originalIntent: payload, sentence: created.data });
      if (!checkpoint.durable) throw new Error('Retain the returned sentence ID before linking it');
      const expectedLink = { word_id: known.id, sentence_id: created.data.id, rating: null, user_id: uid };
      const linked = await scoped.from('japanese_unified_word_sentences')
        .insert({ ...expectedLink, created_at: new Date().toISOString() }).select().single();
      if (linked.error) throw linked.error;
      if (!confirmsRows(linked.data, expectedLink, { single: true, requireId: true })) throw new Error('Sentence link is unconfirmed');
      const finalCheckpoint = this._recoveryStore().capture(uid, 'Sentence link acknowledged', {
        workflowId: payload.workflowId, target, originalIntent: payload, sentence: created.data, link: linked.data });
      if (!finalCheckpoint.durable) throw new Error('Retain the returned link before confirming the operation');
      return { data: { sentence: created.data, link: linked.data }, error: null };
    }, ({ data }) => {
      this.allUnifiedSentences.push(data.sentence);
      this.kanjiSentenceMap[known.id] ||= [];
      this.kanjiSentenceMap[known.id].push({ ...data.sentence, link_id: data.link.id, sentence_id: data.sentence.id, rating: null });
      const unchanged = getCurrentStudyWord(this)?.id === known.id &&
        ['newSentenceTextInput', 'newSentenceMeaningInput', 'newSentenceSourceInput', 'newSentenceLevelInput']
          .every(id => document.getElementById(id)?.value === submittedInputs[id]);
      if (unchanged) { this.showAddSentenceSheet = false; this.render(); }
      showToast(unchanged ? 'Sentence saved and linked.' : 'Original sentence saved and linked. The newer draft remains.');
    }, (data, uid) => confirmsRows(data?.sentence, sentence, { single: true, requireId: true }) &&
      confirmsRows(data?.link, { word_id: known.id, sentence_id: data.sentence.id, user_id: uid, rating: null }, { single: true, requireId: true }));
  }

  // ===== BULK SENTENCE LINKER =====

  openBulkLinker() { return bulkLinker.open(this); }
  parseBulkSentences() { return bulkLinker.parse(this); }
  async bulkLinkSingle(wordId, sentenceIdx) { return holdEditorAction(showToast); }
  async bulkSaveAndLinkAll() { return holdEditorAction(showToast); }

  // ===== REVIEW QUEUE =====

  openReviewQueue() { return reviewQueue.open(this); }
  setReviewFilter(status) { return reviewQueue.setFilter(this, status); }
  setReviewSourceFilter(source) { return reviewQueue.setSourceFilter(this, source); }
  reviewPrevPage() { return reviewQueue.prevPage(this); }
  reviewNextPage() { return reviewQueue.nextPage(this); }
  async verifySentence(sentenceId, status = 'verified') {
    if (!['verified', 'rejected', 'unverified'].includes(status)) return;
    const sentence = this.allUnifiedSentences.find(item => item.id === sentenceId) ||
      Object.values(this.kanjiSentenceMap).flat().find(item => (item.sentence_id || item.id) === sentenceId);
    if (!sentence) { showToast('Reload this sentence before changing its status.', 'error'); return; }
    const payload = { id: sentenceId, previous: sentence.verified ?? null, verified: status };
    return this._write('sentence-verification:' + sentenceId, payload, scoped => {
      let query = scoped.from('japanese_unified_sentences').update({ verified: status }).eq('id', sentenceId);
      query = payload.previous === null ? query.is('verified', null) : query.eq('verified', payload.previous);
      return query.select().single();
    }, () => {
      for (const item of [...this.allUnifiedSentences, ...Object.values(this.kanjiSentenceMap).flat()])
        if ((item.sentence_id || item.id) === sentenceId) item.verified = status;
      this.render(); showToast('Sentence status saved.');
    }, data => confirmsRows(data, { id: sentenceId, verified: status }, { single: true }));
  }
  async addTagToSentence(sentenceId) { return holdEditorAction(showToast); }
  async removeTagFromSentence(sentenceId, tag) { return holdEditorAction(showToast); }

  setTestType(type) {
    this.selectedTestType = type;
    this.revealStep = 0;
    this.canvasImageData = null;
    this.render();
  }

  async updateHint(kanji, newHint) {
    if (typeof newHint !== 'string') return;
    const candidates = this.kanjiWords.filter(item => item.kanji === kanji || item.raw === kanji);
    const active = getCurrentStudyWord(this);
    const word = candidates.find(item => item.id === active?.id) || (candidates.length === 1 ? candidates[0] : null);
    if (!word) { showToast('Choose an unambiguous known word before saving its hint.', 'error'); return; }
    const payload = { id: word.id, kanji: word.kanji, previous_hint: word.hint ?? null, hint: newHint };
    return this._write('word-hint:' + word.id, payload, scoped => {
      let query = scoped.from('japanese_unified_words').update({ hint: newHint }).eq('id', word.id).eq('kanji', word.kanji);
      query = payload.previous_hint === null ? query.is('hint', null) : query.eq('hint', payload.previous_hint);
      return query.select().single();
    }, () => {
      for (const item of [...this.kanjiWords, ...(this.studyWords || []), ...(this.srsWords || [])])
        if (item.id === word.id && (item.kanji || item.raw) === word.kanji) item.hint = newHint;
      const input = document.getElementById('editHintInput');
      if (!input || input.value.trim() === newHint) this.render();
      showToast('Hint saved.');
    }, data => confirmsRows(data, { id: word.id, kanji: word.kanji, hint: newHint }, { single: true }));
  }

  async _write(target, payload, send, commit, confirm, conflictsWith) {
    const ownerId = this.user?.id;
    this._captureRecoveryDraft('save', true);
    try {
      return await runVerifiedWrite({ gate: this.technicalSession, ownerId,
        pending: this.pendingOperations, storage: this.receiptStorage, target, payload, send, confirm, conflictsWith,
        commit: result => {
          if (this.user?.id !== ownerId) throw new Error('The original view is no longer active');
          commit?.(result);
        } });
    } catch {
      showToast('Save is not confirmed. Keep this tab open and check the retained edit before trying again.', 'error');
      return null;
    }
  }

  async updateMarking(kanji, newMarking) {
    const when = new Date().toISOString();
    return this._write('marking:' + kanji, { kanji, marking: newMarking, marked_at: when },
      (scoped, uid) => newMarking === 0
        ? scoped.from('japanese_user_markings').delete().eq('user_id', uid).eq('kanji', kanji).select()
        : scoped.from('japanese_user_markings').upsert({ user_id: uid, kanji,
            marking: newMarking, marked_at: when, updated_at: when }, { onConflict: 'user_id,kanji' }).select(),
      () => { this.markings[kanji] = newMarking; this.markingTimestamps[kanji] = when; this.render(); },
      (data, uid) => newMarking === 0
        ? confirmsRows(data, { user_id: uid, kanji })
        : confirmsRows(data, { user_id: uid, kanji, marking: newMarking }) &&
          Date.parse(data[0].marked_at) === Date.parse(when));
  }

  async toggleGroupStudied(groupId, studied) {
    const id = Number.parseInt(groupId, 10);
    if (!Number.isSafeInteger(id)) return;
    const when = new Date().toISOString();
    return this._write('group-study:' + id, { groupId: id, studied, studied_at: studied ? when : null },
      (scoped, uid) => studied
        ? scoped.from('japanese_group_study_log').upsert({ user_id: uid, group_id: id,
            studied_at: when }, { onConflict: 'user_id,group_id' }).select()
        : scoped.from('japanese_group_study_log').delete().eq('user_id', uid).eq('group_id', id).select(),
      () => { if (studied) this.relationsStudiedGroups.add(id); else this.relationsStudiedGroups.delete(id); this.render(); },
      (data, uid) => confirmsRows(data, { user_id: uid, group_id: id }) &&
        (!studied || Date.parse(data[0].studied_at) === Date.parse(when)));
  }

  // Check if a word is due for review based on its marking interval
  isWordDue(kanji, marking) {
    if (!marking || marking === 0) return false;
    const ts = this.markingTimestamps[kanji];
    if (!ts) return true; // No timestamp = never reviewed = due
    const intervalDays = this.srsIntervals[marking] || 7;
    const markedDate = new Date(ts);
    const dueDate = new Date(markedDate.getTime() + intervalDays * 24 * 60 * 60 * 1000);
    return new Date() >= dueDate;
  }

  // Get stats per category: total words and how many are due
  getDueStats() {
    const stats = {};
    for (let k = 1; k <= 6; k++) {
      const wordsInCat = this.kanjiWords.filter(w => getMarking(this.markings, w) === k);
      const dueWords = wordsInCat.filter(w => this.isWordDue(w.kanji || w.raw, k));
      stats[k] = { total: wordsInCat.length, due: dueWords.length };
    }
    return stats;
  }

  // Save custom SRS intervals to localStorage
  saveSRSIntervals(intervals) {
    this.srsIntervals = { ...intervals };
    localStorage.setItem('srs_intervals', JSON.stringify(this.srsIntervals));
  }

  // Shared: load sentences for any set of study words (Goi, Kanji, SRS)
  // Maps words to unified IDs via kanji text, then loads sentences
  async loadSentencesForStudyWords(words) {
    if (!words || words.length === 0) return;

    // Build a kanji → unified word ID lookup
    const kanjiToUnified = {};
    this.kanjiWords.forEach(w => { kanjiToUnified[w.kanji] = w.id; });

    // Collect unified word IDs for the study set
    const unifiedIds = [];
    words.forEach(w => {
      const kanji = w.kanji || w.raw || '';
      const uid = w.id && this.kanjiWords.some(kw => kw.id === w.id) ? w.id : kanjiToUnified[kanji];
      if (uid && !unifiedIds.includes(uid)) unifiedIds.push(uid);
    });

    if (unifiedIds.length === 0) return;

    const ownerId = this.user?.id;
    let lease;
    try {
      lease = await this.technicalSession.begin();
      if (lease.uid !== ownerId || this.user?.id !== ownerId) return;
      const sentenceMap = await loadSentencesForWords(this.technicalSession.scope(lease), unifiedIds);
      await this.technicalSession.assert(lease);
      // Merge into kanjiSentenceMap (don't overwrite existing entries)
      for (const [wid, sentences] of Object.entries(sentenceMap)) {
        this.kanjiSentenceMap[wid] = sentences;
      }
      console.log(`Sentences loaded: ${Object.keys(sentenceMap).length}/${unifiedIds.length} words have sentences`);

      // Enrich study words with best sentence context (sentence_before/sentence_after)
      const activeWords = this.currentTab === 'srs' ? this.srsWords : this.studyWords;
      if (activeWords) {
        activeWords.forEach(w => {
          const kanji = w.kanji || w.raw || '';
          const uid = (w.id && this.kanjiWords.some(kw => kw.id === w.id)) ? w.id : kanjiToUnified[kanji];
          const sentences = uid ? sentenceMap[uid] : null;
          if (sentences && sentences.length > 0) {
            const best = sentences[0]; // highest rated
            const sentText = best.sentence || '';
            const match = findWordInSentence(sentText, kanji);
            if (match) {
              w.sentence_before = sentText.substring(0, match.idx);
              w.sentence_after = sentText.substring(match.idx + match.matchLen);
              w.supporting_word_1 = w.sentence_before;
              w.supporting_word_2 = w.sentence_after;
            }
          }
        });
      }

      // Re-render to show updated context + sentence panel
      this.render();
    } catch (err) {
      console.warn('Sentence loading skipped:', err);
    } finally { if (lease) this.technicalSession.release(lease); }
  }

  startStudy(weekDay = null) {
    this.studyWordLimit = parseInt(document.getElementById('studyWordLimit')?.value) || 0;
    let words = this.selectedLevel === 'ALL' ? this.vocabulary : this.vocabulary.filter(v => v.level === this.selectedLevel);
    if (weekDay) words = words.filter(w => w.weekDayLabel === weekDay);
    if (this.selectedCategory !== null) words = words.filter(w => getMarking(this.markings, w) === this.selectedCategory);

    let shuffled = shuffleArray([...words]);
    if (this.studyWordLimit > 0) shuffled = shuffled.slice(0, this.studyWordLimit);
    this.studyWords = shuffled;
    this.currentIndex = 0;
    this.revealStep = 0;
    this.canvasImageData = null;
    this.sentenceCarouselIdx = 0;
    this.sentencePanelExpanded = false;
    this.studyView = 'flashcard';
    this.render();

    this._saveStudySession();

    // Load sentences in background (non-blocking)
    this.loadSentencesForStudyWords(shuffled);
  }

  // Quick start from level selector (All/Custom mode)
  startStudyQuick() {
    // Read counts from inputs or use stored values
    for (const level of ['N1', 'N2', 'N3']) {
      const input = document.getElementById(`studyLevel${level}`);
      if (input) this.studyLevelCounts[level] = parseInt(input.value) || 0;
    }

    let allWords = [];
    for (const level of ['N1', 'N2', 'N3']) {
      const count = this.studyLevelCounts[level];
      if (count <= 0) continue;
      const pool = this.vocabulary.filter(v => v.level === level);
      allWords.push(...sampleArray(pool, count));
    }

    this.studyWords = shuffleArray(allWords);
    this.currentIndex = 0;
    this.revealStep = 0;
    this.canvasImageData = null;
    this.sentenceCarouselIdx = 0;
    this.sentencePanelExpanded = false;
    this.studyView = 'flashcard';
    this.render();

    this._saveStudySession();

    // Load sentences in background (non-blocking)
    this.loadSentencesForStudyWords(this.studyWords);
  }

  // Self Study: run the selected topic's words through the same flashcard
  // pipeline as Goi. Words are mapped to the vocabulary shape (meaning,
  // level) so renderFlashcard and session persistence work unchanged.
  // Order is kept as-entered (no shuffle) — these are small user-curated lists.
  startSelfStudy() {
    if (!this.selectedTopic) return;
    const words = this.selfStudyWords.filter(w => w.topic_id === this.selectedTopic.id);
    if (words.length === 0) return;
    this.studyWords = words.map(w => ({ ...w, meaning: w.meaning_en, level: 'Self' }));
    this.currentIndex = 0;
    this.revealStep = 0;
    this.canvasImageData = null;
    this.sentenceCarouselIdx = 0;
    this.sentencePanelExpanded = false;
    this.studyView = 'flashcard';
    this.render();

    this._saveStudySession();

    // Load sentences in background (non-blocking)
    this.loadSentencesForStudyWords(this.studyWords);
  }

  nextWord() {
    if (this.currentIndex < this.studyWords.length - 1) {
      this.currentIndex++;
      this.revealStep = 0;
      this.canvasImageData = null;
      this.sentenceCarouselIdx = 0;
      this._saveStudySession();
      this.render();
    }
  }

  prevWord() {
    if (this.currentIndex > 0) {
      this.currentIndex--;
      this.revealStep = 0;
      this.canvasImageData = null;
      this.sentenceCarouselIdx = 0;
      this._saveStudySession();
      this.render();
    }
  }

  randomWord() {
    if (this.studyWords.length > 1) {
      let n; do { n = Math.floor(Math.random() * this.studyWords.length); } while (n === this.currentIndex);
      this.currentIndex = n;
      this.revealStep = 0;
      this.canvasImageData = null;
      this.sentenceCarouselIdx = 0;
      this._saveStudySession();
      this.render();
    }
  }

  finishStudy() {
    this.studyView = 'results';
    this._saveTodayPractice(this.studyWords);
    this._saveStudySessionToHistory(this.studyWords);
    this._saveStudySession();
    rmComplete({ feedback: {
      words: this.studyWords.length,
      mode: this.studySubTab,          // 'goi' | 'kanji' | 'self_study'
      level: this.selectedLevel || null,
    }});
    this.render();
  }

  reviewAgain() {
    this.currentIndex = 0;
    this.revealStep = 0;
    this.canvasImageData = null;
    this.sentenceCarouselIdx = 0;
    this.studyView = 'flashcard';
    this._saveStudySession();
    this.render();
  }

  shuffleRestart() {
    this.studyWords = shuffleArray([...this.studyWords]);
    this.currentIndex = 0;
    this.revealStep = 0;
    this.canvasImageData = null;
    this.sentenceCarouselIdx = 0;
    this.studyView = 'flashcard';
    this._saveStudySession();
    this.render();
  }

  reviewByMarking(mark) {
    const filtered = this.studyWords.filter(w => getMarking(this.markings, w) === mark);
    if (filtered.length === 0) { showToast('No words with this marking'); return; }
    this.studyWords = shuffleArray([...filtered]);
    this.currentIndex = 0;
    this.revealStep = 0;
    this.canvasImageData = null;
    this.sentenceCarouselIdx = 0;
    this.studyView = 'flashcard';
    this._saveStudySession();
    this.loadSentencesForStudyWords(this.studyWords);
    this.render();
  }

  revealNext() {
    const maxSteps = this.selectedTestType === 'reading' ? 3 : 4;
    if (this.revealStep >= maxSteps) return;
    if (this.selectedTestType === 'writing') this.canvasImageData = saveCanvasData('writingCanvas');

    // Get current word to check what content exists
    const word = this.currentTab === 'srs' ? this.srsWords?.[this.srsCurrentIndex] : this.studyWords?.[this.currentIndex];
    const hasHint = word?.hint;
    const hasContext = word?.sentence_before || word?.sentence_after || word?.supporting_word_1 || word?.supporting_word_2 ||
      (word && this.kanjiSentenceMap && this.kanjiSentenceMap[word.id]?.length > 0);

    // Advance, skipping empty steps
    this.revealStep++;
    // Step 1 = hint: skip if no hint
    if (this.revealStep === 1 && !hasHint) this.revealStep++;
    // Step 2 = context: skip if no context
    if (this.revealStep === 2 && !hasContext) this.revealStep++;
    // Cap at max
    if (this.revealStep > maxSteps) this.revealStep = maxSteps;

    this.render();
  }

  restoreCanvasData() {
    if (this.canvasImageData) {
      restoreCanvasData(this.canvasImageData, 'writingCanvas');
      restoreCanvasData(this.canvasImageData, 'srsWritingCanvas');
    }
  }

  startSRSTest() {
    let allWords = [];
    // Use ALL unified words for SRS (not just JLPT vocabulary)
    const wordPool = this.kanjiWords;

    if (this.srsConfig.selectionMode === 'marking') {
      for (let k = 1; k <= 6; k++) {
        this.srsConfig.markingCounts[k] = parseInt(document.getElementById(`srsMarkCount${k}`)?.value) || 0;
      }
      // Check if SRS interval filtering is enabled
      const useSRSIntervals = this.srsConfig.useSRSIntervals !== false; // default true
      for (let k = 1; k <= 6; k++) {
        const count = this.srsConfig.markingCounts[k];
        if (count <= 0) continue;
        let pool = wordPool.filter(w => getMarking(this.markings, w) === k);
        // Filter to only due words if SRS intervals enabled
        if (useSRSIntervals) {
          pool = pool.filter(w => this.isWordDue(w.kanji || w.raw, k));
        }
        allWords.push(...sampleArray(pool, count));
      }
    } else {
      // Level mode: read from inputs (works for both all/custom)
      for (const level of ['N1', 'N2', 'N3']) {
        const input = document.getElementById(`srs${level}Count`);
        if (input) this.srsConfig[`${level.toLowerCase()}Count`] = parseInt(input.value) || 0;
      }
      const n1 = wordPool.filter(v => v.level === 'N1');
      const n2 = wordPool.filter(v => v.level === 'N2');
      const n3 = wordPool.filter(v => v.level === 'N3');
      allWords = [
        ...sampleArray(n1, this.srsConfig.n1Count),
        ...sampleArray(n2, this.srsConfig.n2Count),
        ...sampleArray(n3, this.srsConfig.n3Count)
      ];
    }

    this.srsWords = shuffleArray(allWords);
    this.srsCurrentIndex = 0;
    this.srsAnswers = [];
    this.srsSelectedAnswer = null;
    this.srsShowResult = false;
    this.canvasImageData = null;
    this.sentencePanelExpanded = false;
    this.generateMCQOptions();
    this.srsView = 'test';
    this.render();

    // Persist session for resuming after page navigation
    this._saveSRSSession();

    // Save today's practice words
    this._saveTodayPractice(this.srsWords);

    // Load sentences in background (non-blocking)
    this.loadSentencesForStudyWords(this.srsWords);
  }

  generateMCQOptions() {
    if (this.srsConfig.testType === 'writing') return;
    const word = this.srsWords[this.srsCurrentIndex];
    if (!word) return;

    const testType = this.srsConfig.testType;

    if (testType === 'kanji_recognition') {
      // Kanji Recognition: show kanji, choose meaning
      const correct = word.meaning;
      const pool = this.kanjiWords.filter(v => v.meaning !== correct && v.meaning);
      const wrong = sampleArray(pool, 3).map(v => v.meaning);
      this.srsOptions = shuffleArray([correct, ...wrong]);
    } else {
      const isH2K = testType === 'hiragana_to_kanji';
      const correct = isH2K ? (word.kanji || word.raw) : word.hiragana;

      let options;
      if (isH2K) {
        options = this.generateH2KOptions(word, correct);
      } else {
        options = this.generateK2HOptions(word, correct);
      }

      this.srsOptions = shuffleArray([correct, ...options.slice(0, 3)]);
    }
  }

  generateH2KOptions(word, correct) {
    const all = this.kanjiWords;  // Use all unified words for better distractors
    const kanjiLen = [...(correct || '')].length;
    const distractors = [];

    // P1: Homophones
    const homophones = all.filter(v => v.hiragana === word.hiragana && (v.kanji || v.raw) !== correct);
    distractors.push(...homophones.map(v => v.kanji || v.raw));
    if (distractors.length >= 3) return shuffleArray([...new Set(distractors)]);

    // P2: Same length + shared kanji
    const correctChars = [...(correct || '')];
    const sameLenKanji = all.filter(v => {
      const k = v.kanji || v.raw;
      return k !== correct && [...k].length === kanjiLen;
    });

    // Sub-priority: last kanji match, first match, any match
    for (const pos of ['last', 'first', 'any']) {
      const matches = sameLenKanji.filter(v => {
        const chars = [...(v.kanji || v.raw)];
        if (pos === 'last') return chars[chars.length - 1] === correctChars[correctChars.length - 1];
        if (pos === 'first') return chars[0] === correctChars[0];
        return chars.some(c => correctChars.includes(c) && /[一-龯]/.test(c));
      });
      distractors.push(...matches.map(v => v.kanji || v.raw));
      if ([...new Set(distractors)].filter(d => d !== correct).length >= 3) break;
    }
    if ([...new Set(distractors)].filter(d => d !== correct).length >= 3) {
      return shuffleArray([...new Set(distractors)].filter(d => d !== correct));
    }

    // P3: Semantic proximity (shared meaning keywords)
    const meaningWords = (word.meaning || '').toLowerCase().split(/[\s,;/]+/).filter(w => w.length > 2);
    if (meaningWords.length > 0) {
      const semantic = all.filter(v => {
        if ((v.kanji || v.raw) === correct) return false;
        const m = (v.meaning || '').toLowerCase();
        return meaningWords.some(w => m.includes(w));
      });
      distractors.push(...semantic.map(v => v.kanji || v.raw));
    }

    // Fallback: same level then random
    const unique = [...new Set(distractors)].filter(d => d !== correct);
    if (unique.length < 3) {
      const levelPool = all.filter(v => v.level === word.level && (v.kanji || v.raw) !== correct);
      unique.push(...sampleArray(levelPool, 6).map(v => v.kanji || v.raw));
    }
    if ([...new Set(unique)].length < 3) {
      unique.push(...sampleArray(all, 6).map(v => v.kanji || v.raw));
    }
    return [...new Set(unique)].filter(d => d !== correct);
  }

  generateK2HOptions(word, correct) {
    const all = this.kanjiWords;  // Use all unified words for better distractors
    const distractors = [];
    const correctKanji = word.kanji || word.raw;
    const kanjiChars = [...(correctKanji || '')].filter(c => /[一-龯]/.test(c));

    // P2: Shared kanji (onyomi match proxy)
    if (kanjiChars.length > 0) {
      const sharedKanji = all.filter(v => {
        if (v.hiragana === correct) return false;
        const k = v.kanji || v.raw || '';
        return kanjiChars.some(c => k.includes(c));
      });
      distractors.push(...sharedKanji.map(v => v.hiragana));
    }

    // P3: Pronunciation mutations
    const mutations = generatePronunciationMutations(correct);
    const mutationMatches = all.filter(v => mutations.includes(v.hiragana) && v.hiragana !== correct);
    distractors.push(...mutationMatches.map(v => v.hiragana));

    // Fallback
    const unique = [...new Set(distractors)].filter(d => d && d !== correct);
    if (unique.length < 3) {
      const pool = all.filter(v => v.hiragana !== correct);
      unique.push(...sampleArray(pool, 6).map(v => v.hiragana));
    }
    return [...new Set(unique)].filter(d => d && d !== correct);
  }

  selectSRSOption(idx) { this.srsSelectedAnswer = idx; this.render(); }

  submitSRSAnswer() {
    const word = this.srsWords[this.srsCurrentIndex];
    const testType = this.srsConfig.testType;
    let correct;
    if (testType === 'kanji_recognition') {
      correct = word.meaning;
    } else if (testType === 'hiragana_to_kanji') {
      correct = word.kanji || word.raw;
    } else {
      correct = word.hiragana;
    }
    const user = this.srsOptions[this.srsSelectedAnswer];
    this.srsAnswers.push({ word, correct: user === correct, userAnswer: user, correctAnswer: correct });
    this.srsShowResult = true;
    this._saveSRSSession();
    this.render();
  }

  srsNextQuestion() {
    if (this.srsCurrentIndex < this.srsWords.length - 1) {
      this.srsCurrentIndex++;
      this.srsSelectedAnswer = null;
      this.srsShowResult = false;
      this.canvasImageData = null;
      this.generateMCQOptions();
      this._saveSRSSession();
      this.render();
    } else {
      this.srsView = 'results';
      this._saveTodayResults(this.srsAnswers);
      this._saveSRSSession(); // Keep session with results for the day
      rmComplete({ feedback: {
      words: this.srsWords.length,
      correct: this.srsAnswers.filter(a => a.correct).length,
      mode: 'srs',
      testType: this.srsConfig.testType,
    }});
      this.render();
    }
  }

  revealSRSWriting() { this.srsShowResult = true; this.render(); }

  markSRSWritingResult(isCorrect) {
    const word = this.srsWords[this.srsCurrentIndex];
    this.srsAnswers.push({ word, correct: isCorrect, userAnswer: isCorrect ? 'Correct' : 'Wrong', correctAnswer: word.kanji || word.raw });
    this._saveSRSSession();
    this.srsNextQuestion();
  }

  retestWrongAnswers() {
    const wrong = this.srsAnswers.filter(a => !a.correct).map(a => a.word);
    if (wrong.length === 0) return;
    this.srsWords = shuffleArray(wrong);
    this.srsCurrentIndex = 0;
    this.srsAnswers = [];
    this.srsSelectedAnswer = null;
    this.srsShowResult = false;
    this.canvasImageData = null;
    this.generateMCQOptions();
    this.srsView = 'test';
    this._saveSRSSession();
    this.render();
  }

  resetSRS() {
    this.srsView = 'setup';
    this.srsWords = [];
    this.srsCurrentIndex = 0;
    this.srsAnswers = [];
    this.srsSelectedAnswer = null;
    this.srsShowResult = false;
    this.canvasImageData = null;
    this._clearSRSSession();
    this.render();
  }

  // ===== SRS SESSION PERSISTENCE =====
  _saveSRSSession() {
    try {
      const session = {
        words: this.srsWords.map(w => ({ id: w.id, kanji: w.kanji, raw: w.raw, hiragana: w.hiragana, meaning: w.meaning, meaning_en: w.meaning_en, hint: w.hint, level: w.level })),
        currentIndex: this.srsCurrentIndex,
        answers: this.srsAnswers,
        view: this.srsView,
        testType: this.srsConfig.testType,
        selectionMode: this.srsConfig.selectionMode,
        savedAt: new Date().toISOString(),
      };
      localStorage.setItem(ownedKey('srs_session', this.user?.id), JSON.stringify(session));
    } catch(e) { console.warn('_saveSRSSession:', e); }
  }

  _restoreSRSSession() {
    try {
      const raw = localStorage.getItem(ownedKey('srs_session', this.user?.id));
      if (!raw) return false;
      const session = JSON.parse(raw);
      // Only restore if saved today and has words
      const savedDate = session.savedAt?.slice(0, 10);
      const today = new Date().toISOString().slice(0, 10);
      if (savedDate !== today || !session.words?.length) { this._clearSRSSession(); return false; }
      // Restore active test or completed results
      if (session.view !== 'test' && session.view !== 'results') { this._clearSRSSession(); return false; }

      this.canvasImageData = null;
      this.srsWords = session.words;
      this.srsCurrentIndex = session.currentIndex || 0;
      this.srsAnswers = session.answers || [];
      this.srsConfig.testType = session.testType || this.srsConfig.testType;
      this.srsConfig.selectionMode = session.selectionMode || this.srsConfig.selectionMode;
      this.srsSelectedAnswer = null;
      this.srsShowResult = false;
      this.srsView = session.view;
      if (session.view === 'test') this.generateMCQOptions();
      // Re-load sentences for study words
      this.loadSentencesForStudyWords(this.srsWords);
      console.log(`Restored SRS session: ${this.srsCurrentIndex + 1}/${this.srsWords.length}`);
      return true;
    } catch(e) { console.warn('_restoreSRSSession:', e); this._clearSRSSession(); return false; }
  }

  _clearSRSSession() {
    try { localStorage.removeItem(ownedKey('srs_session', this.user?.id)); } catch(e) {}
  }

  // ===== STUDY SESSION PERSISTENCE =====
  _saveStudySession() {
    try {
      if (!this.studyWords?.length) return;
      if (this.studyView !== 'flashcard' && this.studyView !== 'results') return;
      const session = {
        words: this.studyWords.map(w => ({ id: w.id, kanji: w.kanji, raw: w.raw, hiragana: w.hiragana, meaning: w.meaning, meaning_en: w.meaning_en, hint: w.hint, level: w.level, weekDayLabel: w.weekDayLabel, sentence_before: w.sentence_before, sentence_after: w.sentence_after })),
        currentIndex: this.currentIndex,
        revealStep: this.revealStep,
        view: this.studyView,
        subTab: this.studySubTab,
        topicId: this.selectedTopic?.id ?? null,
        testType: this.selectedTestType,
        selectedLevel: this.selectedLevel,
        savedAt: new Date().toISOString(),
      };
      localStorage.setItem(ownedKey('study_session', this.user?.id), JSON.stringify(session));
    } catch(e) { console.warn('_saveStudySession:', e); }
  }

  _restoreStudySession() {
    try {
      const raw = localStorage.getItem(ownedKey('study_session', this.user?.id));
      if (!raw) return false;
      const session = JSON.parse(raw);
      const savedDate = session.savedAt?.slice(0, 10);
      const today = new Date().toISOString().slice(0, 10);
      if (savedDate !== today || !session.words?.length) { this._clearStudySession(); return false; }

      this.studyWords = session.words;
      this.currentIndex = session.currentIndex || 0;
      this.revealStep = session.revealStep || 0;
      this.selectedTestType = session.testType || 'kanji';
      this.selectedLevel = session.selectedLevel || null;
      this.canvasImageData = null;
      this.sentenceCarouselIdx = 0;
      this.sentencePanelExpanded = false;
      this.studyView = session.view || 'flashcard';
      // Resume under the sub-tab the session came from. Only Goi and Self
      // Study sessions are ever saved (kanji study never sets
      // studyView='flashcard', so its saves are skipped by the guard above).
      if (session.subTab === 'self_study') {
        this.studySubTab = 'self_study';
        this.selectedTopic = this.selfStudyTopics.find(t => t.id === session.topicId) || null;
      } else {
        this.studySubTab = 'goi';
      }
      if (this.studyView === 'flashcard') this.loadSentencesForStudyWords(this.studyWords);
      console.log(`Restored study session: ${this.studyView} ${this.currentIndex + 1}/${this.studyWords.length}`);
      return true;
    } catch(e) { console.warn('_restoreStudySession:', e); this._clearStudySession(); return false; }
  }

  _clearStudySession() {
    try { localStorage.removeItem(ownedKey('study_session', this.user?.id)); } catch(e) {}
  }

  // ===== DAILY PRACTICE HISTORY =====
  // Local calendar date (YYYY-MM-DD). toISOString() is UTC and flips the day in
  // the evening for UTC+ timezones, so build the key from local getters instead.
  _localDateKey() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
         + '-' + String(d.getDate()).padStart(2, '0');
  }
  _todayKey() {
    return ownedKey('practice_' + this._localDateKey(), this.user?.id);
  }

  // Best-effort mirror of today's localStorage practice row to Supabase, which
  // is the source of truth for the streak history. Debounced to one write / 60s.
  _syncDailyActivity(todayData) {
    if (this._lastActivitySync && Date.now() - this._lastActivitySync < 60000) return;
    this._lastActivitySync = Date.now();
    if (!this.user?.id) return;
    const words = Object.keys(todayData.words || {}).length;
    const sessions = (todayData.sessions || []).length + (todayData.studySessions || []).length;
    const payload = { activity_date: this._localDateKey(), words_practiced: words,
      sessions, updated_at: new Date().toISOString() };
    return this._write('activity:' + payload.activity_date, payload,
      (scoped, uid) => scoped.from('japanese_daily_activity').upsert({ user_id: uid, ...payload },
        { onConflict: 'user_id,activity_date' }).select(), undefined,
      (data, uid) => confirmsRows(data, { user_id: uid, activity_date: payload.activity_date,
        words_practiced: payload.words_practiced, sessions: payload.sessions }));
  }

  _saveTodayPractice(words) {
    try {
      const key = this._todayKey();
      const existing = JSON.parse(localStorage.getItem(key) || '{"sessions":[],"studySessions":[],"words":{}}');
      if (!existing.studySessions) existing.studySessions = [];
      // Add words to today's set (dedup by kanji)
      words.forEach(w => {
        const k = w.kanji || w.raw || '';
        if (k && !existing.words[k]) {
          existing.words[k] = { kanji: k, hiragana: w.hiragana || '', meaning: w.meaning || w.meaning_en || '', level: w.level || '' };
        }
      });
      localStorage.setItem(key, JSON.stringify(existing));
      this._cleanOldPracticeData();
      this._syncDailyActivity(existing);
    } catch(e) { console.warn('_saveTodayPractice:', e); }
  }

  _saveStudySessionToHistory(words) {
    try {
      const key = this._todayKey();
      const existing = JSON.parse(localStorage.getItem(key) || '{"sessions":[],"studySessions":[],"words":{}}');
      if (!existing.studySessions) existing.studySessions = [];

      const sessionEntry = {
        time: new Date().toISOString(),
        wordCount: words.length,
        words: words.map(w => {
          const k = w.kanji || w.raw || '';
          return { kanji: k, hiragana: w.hiragana || '', meaning: w.meaning || w.meaning_en || '', level: w.level || '' };
        }),
      };
      existing.studySessions.push(sessionEntry);
      localStorage.setItem(key, JSON.stringify(existing));
      // Force a sync — a finished session should always land in the streak history.
      this._lastActivitySync = 0;
      this._syncDailyActivity(existing);
    } catch(e) { console.warn('_saveStudySessionToHistory:', e); }
  }

  getTodayStudySessions() {
    try {
      const key = this._todayKey();
      const data = JSON.parse(localStorage.getItem(key) || '{"sessions":[],"studySessions":[],"words":{}}');
      return data.studySessions || [];
    } catch { return []; }
  }

  reviewAllTodayWords() {
    try {
      const key = this._todayKey();
      const data = JSON.parse(localStorage.getItem(key) || '{"sessions":[],"studySessions":[],"words":{}}');
      const allWords = Object.values(data.words || {});
      if (allWords.length === 0) { showToast('No words practiced today'); return; }

      // Map to full word objects from kanjiWords
      const fullWords = allWords.map(w => {
        const match = this.kanjiWords.find(kw => kw.kanji === w.kanji);
        return match || { kanji: w.kanji, hiragana: w.hiragana, meaning: w.meaning, meaning_en: w.meaning, level: w.level };
      });

      this.studyWords = shuffleArray([...fullWords]);
      this.currentIndex = 0;
      this.revealStep = 0;
      this.canvasImageData = null;
      this.sentenceCarouselIdx = 0;
      this.sentencePanelExpanded = false;
      this.studyView = 'flashcard';
      this._saveStudySession();
      this.loadSentencesForStudyWords(this.studyWords);
      this.render();
    } catch(e) { console.warn('reviewAllTodayWords:', e); }
  }

  _saveTodayResults(answers) {
    try {
      const key = this._todayKey();
      const existing = JSON.parse(localStorage.getItem(key) || '{"sessions":[],"words":{}}');
      const session = {
        time: new Date().toISOString(),
        total: answers.length,
        correct: answers.filter(a => a.correct).length,
        wrong: answers.filter(a => !a.correct).map(a => a.word?.kanji || a.word?.raw || ''),
      };
      existing.sessions.push(session);
      // Update word results
      answers.forEach(a => {
        const k = a.word?.kanji || a.word?.raw || '';
        if (k && existing.words[k]) {
          if (!existing.words[k].attempts) existing.words[k].attempts = 0;
          if (!existing.words[k].correctCount) existing.words[k].correctCount = 0;
          existing.words[k].attempts++;
          if (a.correct) existing.words[k].correctCount++;
        }
      });
      localStorage.setItem(key, JSON.stringify(existing));
      this._syncDailyActivity(existing);
    } catch(e) { console.warn('_saveTodayResults:', e); }
  }

  getTodayPractice() {
    try {
      const key = this._todayKey();
      return JSON.parse(localStorage.getItem(key) || '{"sessions":[],"words":{}}');
    } catch { return { sessions: [], words: {} }; }
  }

  _cleanOldPracticeData() {
    // Retain earlier and unowned practice records. Cleanup is not an ownership
    // decision, and must not erase another account's pending local history.
  }

  async submitNewTopic() {
    const inputs = this._readDraftInputs();
    const name = inputs.topicNameInput?.trim();
    if (!name) { alert('Please enter a topic name'); return; }
    const payload = { topic_name: name, topic_icon: '📚', topic_color: 'blue',
      description: inputs.topicDescInput || '' };
    return this._write('topic:create', payload,
      (scoped, uid) => scoped.from('japanese_self_study_topics').insert({ user_id: uid, ...payload }).select().single(),
      ({ data }) => {
        this.selfStudyTopics.push(data);
        if (['topicNameInput', 'topicDescInput'].every(id => document.getElementById(id)?.value === inputs[id])) {
          this.showAddTopicModal = false; this.render();
        } else showToast('Original topic saved. The newer draft remains.');
      },
      (data, uid) => confirmsRows(data, { user_id: uid, ...payload }, { single: true, requireId: true }),
      prior => prior.target.startsWith('topic:'));
  }

  async submitNewWord() {
    const inputs = this._readDraftInputs();
    const kanji = inputs.wordKanjiInput?.trim();
    if (!kanji || !this.selectedTopic) { alert('Please enter the word'); return; }
    const payload = { topic_id: this.selectedTopic.id, kanji,
      hiragana: inputs.wordHiraganaInput || null,
      meaning_en: inputs.wordMeaningInput || null,
      hint: inputs.wordHintInput || null, source: null, notes: null };
    return this._write('self-word:create', payload,
      (scoped, uid) => scoped.from('japanese_self_study_words').insert({ user_id: uid, ...payload }).select().single(),
      ({ data }) => {
        this.selfStudyWords.push(data);
        if (this.selectedTopic?.id === payload.topic_id && ['wordKanjiInput', 'wordHiraganaInput', 'wordMeaningInput', 'wordHintInput']
          .every(id => document.getElementById(id)?.value === inputs[id])) { this.showAddWordModal = false; this.render(); }
        else showToast('Original word saved. The newer draft remains.');
      },
      (data, uid) => confirmsRows(data, { user_id: uid, ...payload }, { single: true, requireId: true }),
      prior => prior.target.startsWith('self-word:'));
  }

  // ===== STORY OVERLAY =====
  openStoryOverlay(word) { return storyOverlay.open(this, word); }
  closeStoryOverlay() { return storyOverlay.close(this); }
  storyGoGroup(groupKanji, highlightKanji) { return storyOverlay.goGroup(this, groupKanji, highlightKanji); }
  storyBackToBreakdown() { return storyOverlay.backToBreakdown(this); }
  storySelectPart(kanjiChar) { return storyOverlay.selectPart(this, kanjiChar); }
  findStoryForKanji(kanjiChar) { return storyOverlay.findStoryForKanji(this, kanjiChar); }
  findGroupForKanji(kanjiChar) { return storyOverlay.findGroupForKanji(this, kanjiChar); }
  getGroupMembersForKanji(groupKanji) { return storyOverlay.getGroupMembersForKanji(this, groupKanji); }

  // ===== STORY ALERT =====
  openStoryAlert(kanji, groupKanji, source) { return storyAlert.open(this, kanji, groupKanji, source); }
  closeStoryAlert() { return storyAlert.close(this); }
  async submitStoryAlert() {
    const target = this.storyAlertTarget && structuredClone(this.storyAlertTarget);
    if (!target?.kanji) return;
    const originalComment = document.getElementById('storyAlertCommentInput')?.value ?? this.storyAlertComment ?? '';
    const payload = { kanji: target.kanji, group_kanji: target.groupKanji || null,
      alert_type: this.storyAlertType, comment: originalComment.trim(),
      source: target.source || 'overlay' };
    return this._write('story-alert:create', payload,
      (scoped, uid) => scoped.from('japanese_story_alerts')
        .insert({ ...payload, user_id: uid, created_at: new Date().toISOString() }).select().single(),
      () => {
        const unchanged = this.storyAlertTarget?.kanji === target.kanji && this.storyAlertTarget?.groupKanji === target.groupKanji && this.storyAlertTarget?.source === target.source &&
          this.storyAlertType === payload.alert_type &&
          (document.getElementById('storyAlertCommentInput')?.value ?? this.storyAlertComment ?? '') === originalComment;
        if (unchanged) { this.storyAlertTarget = null; this.storyAlertComment = ''; this.render(); }
        showToast(unchanged ? 'Story alert saved.' : 'Original story alert saved. The newer draft remains.');
      }, (data, uid) => confirmsRows(data, { ...payload, user_id: uid }, { single: true, requireId: true }),
      prior => prior.target.startsWith('story-alert:'));
  }

  // ===== REQUEST MISSING STORY =====
  async requestMissingStory(kanji) {
    if (typeof kanji !== 'string' || !kanji.trim()) return;
    const payload = { kanji: kanji.trim(), group_kanji: null, alert_type: 'missing_story',
      comment: 'Story requested — no story exists for this kanji', source: 'flashcard' };
    return this._write('story-request:' + payload.kanji, payload,
      (scoped, uid) => scoped.from('japanese_story_alerts')
        .insert({ ...payload, user_id: uid, created_at: new Date().toISOString() }).select().single(),
      () => showToast('Story request saved.'),
      (data, uid) => confirmsRows(data, { ...payload, user_id: uid }, { single: true, requireId: true }));
  }

  // ===== INLINE GROUP PREVIEW (from flashcard badges) =====
  _dismissGroupPreview() {
    document.querySelector('.group-preview-popup')?.remove();
    document.querySelector('.group-preview-backdrop')?.remove();
  }

  _showGroupPreview(groupId, anchorEl) {
    this._dismissGroupPreview();

    const group = this.wordGroups.find(g => g.id === groupId);
    if (!group) return;

    const members = (this.wordGroupMembers || []).filter(m => m.group_id === groupId);
    const memberWords = members.map(m => {
      const w = this.kanjiWords.find(kw => kw.id === m.word_id);
      return w || null;
    }).filter(Boolean);

    const popup = document.createElement('div');
    popup.className = 'group-preview-popup';
    popup.innerHTML = `
      <div class="group-preview-popup__header">
        <span class="group-preview-popup__title">${escapeHtml(group.group_name || group.group_key)} (${memberWords.length} words)</span>
        <button class="group-preview-popup__close" data-dismiss-group-preview>✕</button>
      </div>
      <div class="group-preview-popup__words">
        ${memberWords.map(w => `
          <div class="group-preview-popup__word">
            <span class="group-preview-popup__kanji">${escapeHtml(w.kanji)}</span>
            <span class="group-preview-popup__reading">${escapeHtml(w.hiragana || '')}</span>
            <span class="group-preview-popup__meaning">${escapeHtml(w.meaning_en || w.meaning || '')}</span>
          </div>
        `).join('')}
      </div>
      <button class="group-preview-popup__nav" data-goto-group="${groupId}">View in Relations →</button>
    `;

    // Position as fixed overlay centered on screen (mobile-friendly)
    popup.style.position = 'fixed';
    popup.style.left = '50%';
    popup.style.top = '50%';
    popup.style.transform = 'translate(-50%, -50%)';
    popup.style.zIndex = '9999';

    // Add backdrop
    const backdrop = document.createElement('div');
    backdrop.className = 'group-preview-backdrop';
    backdrop.addEventListener('click', () => this._dismissGroupPreview());
    document.body.appendChild(backdrop);
    document.body.appendChild(popup);

    // Wire close button
    popup.querySelector('[data-dismiss-group-preview]')?.addEventListener('click', () => this._dismissGroupPreview());

    // Wire "View in Relations" (optional full navigation)
    popup.querySelector('[data-goto-group]')?.addEventListener('click', () => {
      this._dismissGroupPreview();
      const gid = parseInt(popup.querySelector('[data-goto-group]').dataset.gotoGroup);
      const g = this.wordGroups.find(g => g.id === gid);
      this.currentTab = 'similar';
      if (g) this.relationsCategory = g.group_type;
      this.selectWordGroup(gid);
    });
  }

  // ===== WORD ALERT =====
  openWordAlert(word, source = 'flashcard') { return wordAlert.open(this, word, source); }
  closeWordAlert() { return wordAlert.close(this); }
  async submitWordAlert() {
    const target = this.wordAlertTarget && structuredClone(this.wordAlertTarget);
    if (!target?.kanji) return;
    const originalComment = document.getElementById('wordAlertCommentInput')?.value ?? this.wordAlertComment ?? '';
    const payload = { kanji: target.kanji, hiragana: target.hiragana || null, meaning: target.meaning || null,
      alert_type: this.wordAlertType, comment: originalComment.trim(),
      source: target.source || 'flashcard' };
    return this._write('word-alert:create', payload,
      (scoped, uid) => scoped.from('japanese_word_alerts')
        .insert({ ...payload, user_id: uid, created_at: new Date().toISOString() }).select().single(),
      () => {
        const unchanged = ['kanji', 'hiragana', 'meaning', 'source'].every(key => this.wordAlertTarget?.[key] === target[key]) &&
          this.wordAlertType === payload.alert_type &&
          (document.getElementById('wordAlertCommentInput')?.value ?? this.wordAlertComment ?? '') === originalComment;
        if (unchanged) { this.wordAlertTarget = null; this.wordAlertComment = ''; this.render(); }
        showToast(unchanged ? 'Word alert saved.' : 'Original word alert saved. The newer draft remains.');
      }, (data, uid) => confirmsRows(data, { ...payload, user_id: uid }, { single: true, requireId: true }),
      prior => prior.target.startsWith('word-alert:'));
  }

  // ===== HELPERS =====
  getMarkingStats() {
    const stats = {};
    for (let k = 0; k <= 6; k++) {
      stats[k] = this.kanjiWords.filter(w => getMarking(this.markings, w) === k).length;
    }
    return stats;
  }

  // True when the user is inside an active flashcard/test session, across all
  // four study paths. Used to hide the upper nav chrome (app header, main tab
  // bar, sub-tab pills) so the study UI reclaims vertical space. Self Study
  // overloads studyView and additionally requires a selectedTopic.
  isInActiveStudy() {
    return !!(
      (this.currentTab === 'study' && this.studySubTab === 'goi' && this.studyView === 'flashcard') ||
      (this.currentTab === 'study' && this.studySubTab === 'kanji' && this.kanjiView === 'flashcard') ||
      (this.currentTab === 'study' && this.studySubTab === 'self_study' && this.studyView === 'flashcard' && this.selectedTopic) ||
      (this.currentTab === 'srs' && this.srsView === 'test')
    );
  }

  render() {
    this._captureRecoveryDraft('view-change');
    const retainedInputs = this._preserveActiveDraftForRender();
    const app = document.getElementById('app');

    if (this.loading) { app.innerHTML = renderLoading(); return; }
    if (!this.user) { app.innerHTML = renderLogin(); attachEventListeners(this); return; }

    // Build a view key that captures the exact "page" we're on
    const getViewKey = () => {
      if (this.currentTab === 'home') return this.homeView === 'groups' ? 'home-groups' : 'home-main';
      if (this.currentTab === 'stories') return this.selectedStoryGroup ? 'stories-detail' : 'stories-list';
      if (this.currentTab === 'similar') return this.selectedWordGroup ? 'relations-detail' : this.relationsCategory ? `relations-${this.relationsCategory}` : 'relations-folders';
      if (this.currentTab === 'study') return `study-${this.studySubTab}-${this.studyView}-${this.kanjiView}`;
      return this.currentTab;
    };

    // Save scroll position before re-render
    if (!this._scrollCache) this._scrollCache = {};
    const prevKey = this._lastViewKey;
    const scrollable = app.querySelector('main .overflow-auto');
    if (scrollable && prevKey) {
      this._scrollCache[prevKey] = scrollable.scrollTop;
    }

    let content;
    switch (this.currentTab) {
      case 'home': content = renderHome(this); break;
      case 'study': content = this.renderStudyTab(); break;
      case 'srs': content = renderSRSTab(this); break;
      case 'stories': content = renderStoriesTab(this); break;
      case 'similar': content = renderRelationsTab(this); break;
      default: content = renderHome(this);
    }

    const newKey = getViewKey();
    this._lastViewKey = newKey;

    const hideChrome = this.isInActiveStudy();
    const isHome = this.currentTab === 'home';
    app.innerHTML = `
      ${hideChrome ? '' : (isHome ? renderHomeHeader(this) : renderHeader(this))}
      <div class="px-4 py-2 text-sm"><button id="openRecoveryBtn" type="button" class="underline text-emerald-300">Review retained work</button><p id="recoveryRetentionStatus" role="status" class="text-amber-200">${escapeHtml(this.recoveryNotice || '')}</p></div>
      ${[...this.pendingOperations.values()].some(item => item.ownerId === this.user.id) ? '<p role="status" class="px-4 py-2 text-amber-200">Pending edits need review. Keep this tab open and check saved data before trying again.</p>' : ''}
      <main class="flex-1 flex flex-col overflow-hidden">${content}</main>
      ${hideChrome ? '' : renderBottomNav(this)}
      ${renderMoreSheet(this)}
      ${renderStreakSheet(this)}
      ${renderStoryOverlay(this)}
      ${this.renderModals()}
      ${renderStoryAlertForm(this)}
      ${renderWordAlertForm(this)}
      ${renderAddSentenceSheet(this)}
      ${renderRecovery(this)}
    `;

    // Restore scroll position for this view
    const savedScroll = this._scrollCache[newKey];
    if (savedScroll > 0) {
      const newScrollable = app.querySelector('main .overflow-auto');
      if (newScrollable) newScrollable.scrollTop = savedScroll;
    }

    this._presentedDraft = { ownerId: this.user.id, key: this._draftViewKey(), context: structuredClone(this._draftContext()) };
    attachEventListeners(this);
    this._attachRecoveryListeners();

    // Inject sentence panel into ANY flashcard view (Goi, Kanji, SRS)
    const isFlashcard =
      (this.currentTab === 'study' && this.studySubTab === 'goi' && this.studyView === 'flashcard') ||
      (this.currentTab === 'study' && this.studySubTab === 'kanji' && this.kanjiView === 'flashcard') ||
      (this.currentTab === 'srs' && this.srsView === 'test');

    if (isFlashcard) {
      const container = document.getElementById('flashcardExtraContent');
      if (container) {
        container.innerHTML = renderSentencePanel(this);
        this.attachSentencePanelListeners();
      } else {
        console.warn('Sentence panel: flashcardExtraContent div not found. Deploy latest render.js with ?v= cache-bust.');
      }
    }

    // Add sentence sheet listeners
    document.getElementById('openAddSentenceSheetBtn')?.addEventListener('click', () => this.openAddSentenceSheet());
    document.getElementById('closeAddSentenceSheetBtn')?.addEventListener('click', () => this.closeAddSentenceSheet());
    document.getElementById('addSentenceSheetBg')?.addEventListener('click', (e) => {
      if (e.target.id === 'addSentenceSheetBg') this.closeAddSentenceSheet();
    });
    document.getElementById('submitNewSentenceBtn')?.addEventListener('click', () => this.submitNewSentence());
    document.getElementById('saveHintBtn')?.addEventListener('click', () => {
      const hint = document.getElementById('editHintInput')?.value?.trim() || '';
      const word = this.currentTab === 'srs' ? this.srsWords?.[this.srsCurrentIndex] : this.studyWords?.[this.currentIndex];
      if (word) this.updateHint(word.kanji || word.raw, hint);
    });

    // (Bulk linker and review queue moved to data-manager.html)

    // Verify / reject / unverify
    document.querySelectorAll('[data-verify-sentence]').forEach(btn => {
      btn.addEventListener('click', () => this.verifySentence(parseInt(btn.dataset.verifySentence), 'verified'));
    });
    document.querySelectorAll('[data-reject-sentence]').forEach(btn => {
      btn.addEventListener('click', () => this.verifySentence(parseInt(btn.dataset.rejectSentence), 'rejected'));
    });
    document.querySelectorAll('[data-unverify-sentence]').forEach(btn => {
      btn.addEventListener('click', () => this.verifySentence(parseInt(btn.dataset.unverifySentence), 'unverified'));
    });

    // Tag add / remove
    document.querySelectorAll('[data-add-tag]').forEach(btn => {
      btn.addEventListener('click', () => this.addTagToSentence(parseInt(btn.dataset.addTag)));
    });
    document.querySelectorAll('[data-remove-tag]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.removeTagFromSentence(parseInt(btn.dataset.removeTag), btn.dataset.tagValue);
      });
    });
    this._restoreVisibleDraftInputs(retainedInputs);
  }

  renderStudyTab() {
    const subTabs = renderStudySubTabs(this.studySubTab);
    let content;

    if (this.studySubTab === 'goi') {
      switch (this.studyView) {
        case 'level': content = renderLevelSelector(this); break;
        case 'weekday': content = renderWeekDaySelector(this); break;
        case 'wordlist': content = renderWordList(this); break;
        case 'flashcard': content = renderFlashcard(this); break;
        case 'results': content = renderStudyResults(this); break;
        default: content = renderLevelSelector(this);
      }
    } else if (this.studySubTab === 'kanji') {
      if (this.kanjiView === 'flashcard') {
        content = renderFlashcard(this);
      } else {
        content = renderKanjiTab(this);
      }
    } else {
      if (this.studyView === 'wordlist' && this.selectedTopic) content = renderSelfStudyWordList(this);
      else if (this.studyView === 'flashcard' && this.selectedTopic) content = renderFlashcard(this);
      else if (this.studyView === 'results') content = renderStudyResults(this);
      else content = renderSelfStudyTopics(this);
    }

    return (this.isInActiveStudy() ? '' : subTabs) + content;
  }

  renderModals() {
    if (this.showAddTopicModal) {
      return `
        <div id="modalOverlay" class="modal-overlay">
          <div class="modal-content p-6">
            <div class="flex justify-between items-center mb-4">
              <h2 class="text-xl font-bold text-white">Add New Topic</h2>
              <button id="closeModalBtn" class="text-slate-400 hover:text-white text-2xl">&times;</button>
            </div>
            <div class="space-y-4">
              <div>
                <label class="text-slate-400 text-sm block mb-1">Topic Name *</label>
                <input type="text" id="topicNameInput" class="w-full p-3 rounded-lg bg-slate-700 text-white border border-slate-600" placeholder="e.g., Anime Vocabulary">
              </div>
              <div>
                <label class="text-slate-400 text-sm block mb-1">Description</label>
                <textarea id="topicDescInput" class="w-full p-3 rounded-lg bg-slate-700 text-white border border-slate-600" rows="2" placeholder="Optional"></textarea>
              </div>
              <button id="submitTopicBtn" class="w-full py-3 bg-emerald-500 text-white font-bold rounded-xl hover:bg-emerald-600">Create Topic</button>
            </div>
          </div>
        </div>
      `;
    }

    if (this.showAddWordModal) {
      return `
        <div id="modalOverlay" class="modal-overlay">
          <div class="modal-content p-6">
            <div class="flex justify-between items-center mb-4">
              <h2 class="text-xl font-bold text-white">Add New Word</h2>
              <button id="closeModalBtn" class="text-slate-400 hover:text-white text-2xl">&times;</button>
            </div>
            <div class="space-y-4">
              <div>
                <label class="text-slate-400 text-sm block mb-1">Word *</label>
                <input type="text" id="wordKanjiInput" class="w-full p-3 rounded-lg bg-slate-700 text-white border border-slate-600" placeholder="e.g., 勉強">
              </div>
              <div>
                <label class="text-slate-400 text-sm block mb-1">Reading</label>
                <input type="text" id="wordHiraganaInput" class="w-full p-3 rounded-lg bg-slate-700 text-white border border-slate-600" placeholder="e.g., べんきょう">
              </div>
              <div>
                <label class="text-slate-400 text-sm block mb-1">Meaning</label>
                <input type="text" id="wordMeaningInput" class="w-full p-3 rounded-lg bg-slate-700 text-white border border-slate-600" placeholder="e.g., study">
              </div>
              <div>
                <label class="text-slate-400 text-sm block mb-1">Hint</label>
                <input type="text" id="wordHintInput" class="w-full p-3 rounded-lg bg-slate-700 text-white border border-slate-600" placeholder="Memory hint">
              </div>
              <button id="submitWordBtn" class="w-full py-3 bg-emerald-500 text-white font-bold rounded-xl hover:bg-emerald-600">Add Word</button>
            </div>
          </div>
        </div>
      `;
    }

    return '';
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') window.app = new JLPTStudyApp();
