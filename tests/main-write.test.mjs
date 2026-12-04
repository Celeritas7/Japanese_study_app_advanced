import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { createVerifiedTechnicalClient } from '../js/technical-session.mjs';
import { JLPTStudyApp } from '../js/app.js';
import { installEditorHold, EDITOR_HOLD_MESSAGE } from '../js/editor-hold.mjs';
import { PENDING_WRITE_PREFIX, readPendingWrites } from '../js/verified-write.mjs';
import { ownedKey } from '../js/owned-local-state.mjs';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const user = id => ({ id, email_confirmed_at: '2026-01-01', is_anonymous: false });
globalThis.document = { getElementById() { return null; }, querySelector() { return null; } };
function memoryStorage() {
  const values = new Map();
  return { values, get length() { return values.size; }, key(i) { return [...values.keys()][i] ?? null; },
    getItem(key) { return values.get(key) ?? null; }, setItem(key, value) { values.set(key, value); },
    removeItem(key) { values.delete(key); } };
}
function returnedIntent(_url, init) {
  const data = { id: 101, ...JSON.parse(init.body) };
  return new Response(JSON.stringify(new Headers(init.headers).get('accept')?.includes('object') ? data : [data]));
}
function fixture(transport = returnedIntent, storage = memoryStorage()) {
  let session = { access_token: 'token-a', user: user(A) }, listener, renders = 0;
  const calls = [];
  const verified = createVerifiedTechnicalClient((url, key, options) => {
    const sdk = createClient(url, key, { ...options,
      auth: { ...options.auth, autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
    sdk.auth.getSession = async () => ({ data: { session }, error: null });
    sdk.auth.getUser = async token => ({ data: { user: user(token === 'token-b' ? B : A) }, error: null });
    sdk.auth.onAuthStateChange = fn => { listener = fn; return { data: { subscription: { unsubscribe() {} } } }; };
    return sdk;
  }, 'https://ulgrfumbwjovbjzjiems.supabase.co', 'sb_publishable_fixture', {
    requireMutationLease: true,
    fetchImpl: async (...args) => { calls.push(args); return transport(...args); }
  });
  // Exercise the shipped method, without mounting the browser or the unrelated
  // General_apps reporter. Transport and Auth are fixtures, builders are real.
  const app = Object.create(JLPTStudyApp.prototype);
  Object.assign(app, { technicalSession: verified.gate, supabase: verified.client,
    user: user(A), pendingOperations: new Map(), receiptStorage: storage, heldDrafts: new Map(),
    markings: { 語: 1 }, markingTimestamps: {}, relationsStudiedGroups: new Set(),
    selfStudyTopics: [], selfStudyWords: [], selectedTopic: { id: 7 },
    render() { renders++; } });
  try { readPendingWrites(storage, app.pendingOperations); } catch { /* fixture can test unavailable storage */ }
  return { ...verified, app, storage, calls, get renders() { return renders; }, change(id) {
    session = { access_token: id === A ? 'token-a' : 'token-b', user: user(id) };
    listener('SIGNED_IN', session); app.user = user(id); app.markings = {};
  } };
}

test('live marking handler uses original UID, returned rows and confirmed UI commit', async () => {
  const f = fixture(); await f.app.updateMarking('語', 3);
  assert.equal(f.calls.length, 1); assert.equal(f.app.markings.語, 3); assert.equal(f.renders, 1);
  assert.equal(f.app.pendingOperations.size, 0);
  const body = JSON.parse(f.calls[0][1].body);
  assert.equal(body.user_id, A); assert.equal(body.marking, 3);
  const headers = new Headers(f.calls[0][1].headers);
  assert.equal(headers.has('x-ol3c-generation'), false);
  assert.equal(headers.has('x-ol3c-write-lease'), false);
  assert.match(headers.get('prefer'), /return=representation/);
  f.gate.close();
});

test('live marking handler does not publish delayed A state after account switch', async () => {
  let finish; const f = fixture(async () => new Promise(resolve => { finish = resolve; }));
  const write = f.app.updateMarking('語', 3);
  while (!finish) await new Promise(resolve => setTimeout(resolve, 0));
  f.change(B);
  finish(new Response('[{"kanji":"語","marking":3}]'));
  await write;
  assert.deepEqual(f.app.markings, {}); assert.equal(f.renders, 0);
  assert.equal(f.calls.length, 1);
  const pending = [...f.app.pendingOperations.values()][0];
  assert.equal(pending.ownerId, A); assert.equal(pending.payload.marking, 3);
  assert.equal(pending.status, 'unconfirmed');
  f.gate.close();
});

test('live marking handler retains ambiguous intent and refuses unresolved duplicate replay', async () => {
  const f = fixture(async () => { throw new Error('lost acknowledgement'); });
  await f.app.updateMarking('語', 3);
  assert.equal(f.calls.length, 1); assert.equal(f.app.markings.語, 1); assert.equal(f.renders, 0);
  await f.app.updateMarking('語', 5);
  assert.equal(f.calls.length, 1);
  const pending = [...f.app.pendingOperations.values()];
  assert.equal(pending.length, 2); assert.deepEqual(pending.map(value => value.payload.marking), [3, 5]);
  assert.ok(pending.every(value => value.ownerId === A));
  assert.equal(pending[1].status, 'held');
  f.gate.close();
});

test('zero-row mutation response does not confirm a marking', async () => {
  const f = fixture(async () => new Response('[]'));
  await f.app.updateMarking('語', 3);
  assert.equal(f.app.markings.語, 1); assert.equal(f.renders, 0);
  assert.equal(f.app.pendingOperations.size, 1);
  f.gate.close();
});

for (const [name, change] of [
  ['wrong owner', row => { row.user_id = B; }],
  ['wrong target', row => { row.kanji = '別'; }],
  ['wrong value', row => { row.marking = 6; }],
  ['wrong timestamp', row => { row.marked_at = '2020-01-01T00:00:00Z'; }]
]) test('live marking does not confirm a nonempty row with ' + name, async () => {
  const f = fixture((_url, init) => {
    const row = JSON.parse(init.body); change(row); return new Response(JSON.stringify([row]));
  });
  await f.app.updateMarking('語', 3);
  assert.equal(f.app.markings.語, 1); assert.equal(f.renders, 0);
  assert.equal(f.app.pendingOperations.size, 1); assert.equal(f.storage.length, 1);
  f.gate.close();
});

test('supported deletions confirm a matching returned row with exact owner and target filters', async () => {
  for (const group of [false, true]) {
    const row = group ? { user_id: A, group_id: 7 } : { user_id: A, kanji: '語', marking: 1 };
    const f = fixture(async () => new Response(JSON.stringify([row])));
    try {
      f.app.relationsStudiedGroups.add(7);
      if (group) await f.app.toggleGroupStudied(7, false); else await f.app.updateMarking('語', 0);
      assert.equal(group ? f.app.relationsStudiedGroups.has(7) : f.app.markings.語, group ? false : 0);
      assert.equal(f.renders, 1); assert.equal(f.storage.length, 0);
      const url = new URL(f.calls[0][0]);
      assert.equal(url.searchParams.get('user_id'), 'eq.' + A);
      assert.equal(url.searchParams.get(group ? 'group_id' : 'kanji'), group ? 'eq.7' : 'eq.語');
      assert.equal(f.calls[0][1].method, 'DELETE');
    } finally { f.gate.close(); }
  }
});

for (const group of [false, true]) test('empty ' + (group ? 'group' : 'marking') + ' DELETE preserves known state and durable unresolved intent', async () => {
  const f = fixture(async () => new Response('[]'));
  try {
    f.app.relationsStudiedGroups.add(7);
    const remove = () => group ? f.app.toggleGroupStudied(7, false) : f.app.updateMarking('語', 0);
    await remove();
    assert.equal(f.calls.length, 1); assert.equal(f.renders, 0);
    assert.equal(group ? f.app.relationsStudiedGroups.has(7) : f.app.markings.語, group ? true : 1);
    let receipts = [...f.app.pendingOperations.values()];
    assert.equal(receipts.length, 1); assert.equal(receipts[0].ownerId, A);
    assert.equal(receipts[0].target, group ? 'group-study:7' : 'marking:語');
    assert.equal(receipts[0].status, 'unconfirmed');
    assert.equal(group ? receipts[0].payload.studied : receipts[0].payload.marking, group ? false : 0);
    assert.equal(readPendingWrites(f.storage).size, 1);
    await remove();
    assert.equal(f.calls.length, 1); assert.equal(f.renders, 0);
    receipts = [...f.app.pendingOperations.values()];
    assert.equal(receipts.length, 2); assert.equal(receipts[1].status, 'held');
  } finally { f.gate.close(); }
});

test('topic insert lost acknowledgement survives reload and holds exact duplicate target', async () => {
  const oldDocument = globalThis.document;
  const controls = { topicNameInput: { value: 'Original topic' }, topicDescInput: { value: 'Unsent detail' } };
  globalThis.document = { getElementById(id) { return controls[id] || null; } };
  const storage = memoryStorage(); storage.setItem('study_session', 'unowned legacy bytes');
  const first = fixture(async () => { throw new Error('lost acknowledgement'); }, storage);
  try {
    first.app.showAddTopicModal = true;
    await first.app.submitNewTopic();
    assert.equal(first.calls.length, 1); assert.equal(first.app.showAddTopicModal, true);
    const reloaded = fixture(returnedIntent, storage);
    try {
      assert.equal(reloaded.app.pendingOperations.size, 1);
      controls.topicDescInput.value = 'Second proposal';
      await reloaded.app.submitNewTopic();
      assert.equal(reloaded.calls.length, 0); assert.deepEqual(reloaded.app.selfStudyTopics, []);
      const receipts = [...reloaded.app.pendingOperations.values()];
      assert.deepEqual(receipts.map(item => item.payload.description), ['Unsent detail', 'Second proposal']);
      assert.ok(receipts.every(item => item.ownerId === A)); assert.equal(receipts[1].status, 'held');
      assert.equal(storage.getItem('study_session'), 'unowned legacy bytes');
    } finally { reloaded.gate.close(); }
  } finally { first.gate.close(); globalThis.document = oldDocument; }
});

test('storage quota failure holds mutation before dispatch and retains in-memory intent', async () => {
  const storage = memoryStorage(); storage.setItem = () => { throw new Error('quota'); };
  const f = fixture(returnedIntent, storage);
  await f.app.updateMarking('語', 3);
  assert.equal(f.calls.length, 0); assert.equal(f.app.markings.語, 1); assert.equal(f.renders, 0);
  assert.equal([...f.app.pendingOperations.values()][0].payload.marking, 3);
  f.gate.close();
});

test('malformed new receipt is retained and prevents a new untracked mutation', async () => {
  const storage = memoryStorage(); storage.setItem(PENDING_WRITE_PREFIX + 'broken', '{unfinished');
  const f = fixture(returnedIntent, storage);
  await f.app.updateMarking('語', 3);
  assert.equal(f.calls.length, 0); assert.equal(f.renders, 0);
  assert.equal(storage.getItem(PENDING_WRITE_PREFIX + 'broken'), '{unfinished');
  f.gate.close();
});

test('all supported write callers require their own semantic row before success', async () => {
  const oldDocument = globalThis.document;
  const inputs = { topicNameInput: 'Topic', topicDescInput: 'Description', wordKanjiInput: '語',
    wordHiraganaInput: 'ご', wordMeaningInput: 'word', wordHintInput: 'hint' };
  globalThis.document = { getElementById(id) { return id in inputs ? { value: inputs[id] } : null; } };
  const actions = [
    async app => app.toggleGroupStudied(7, true),
    async app => app.submitNewTopic(),
    async app => app.submitNewWord(),
    async app => app._syncDailyActivity({ words: { 語: {} }, sessions: [], studySessions: [] })
  ];
  try {
    for (const action of actions) {
      const good = fixture(); const bad = fixture((_url, init) => {
        const row = { id: 101, ...JSON.parse(init.body), user_id: B };
        return new Response(JSON.stringify(new Headers(init.headers).get('accept')?.includes('object') ? row : [row]));
      });
      try {
        await action(good.app); assert.equal(good.calls.length, 1); assert.equal(good.app.pendingOperations.size, 0);
        await action(bad.app); assert.equal(bad.calls.length, 1); assert.equal(bad.app.pendingOperations.size, 1);
        assert.equal(bad.renders, 0); assert.deepEqual(bad.app.selfStudyTopics, []);
        assert.deepEqual(bad.app.selfStudyWords, []); assert.equal(bad.app.relationsStudiedGroups.size, 0);
      } finally { good.gate.close(); bad.gate.close(); }
    }
  } finally { globalThis.document = oldDocument; }
});

test('auth-boundary cleanup retains current owner ink and unsynced inputs, then clears active fields and body previews', () => {
  const oldDocument = globalThis.document;
  const liveInk = { data: new Uint8ClampedArray([12, 13, 14, 255]), width: 1, height: 1 };
  const overlays = new Map(['.word-save-popup', '.group-preview-popup', '.group-preview-backdrop']
    .map(selector => [selector, { remove() { overlays.delete(selector); } }]));
  const controls = { newSentenceTextInput: { value: 'Live sentence' }, newSentenceMeaningInput: { value: 'Live meaning' },
    wordHintInput: { value: 'Unsubmitted hint' }, storyAlertCommentInput: { value: 'Live comment' },
    writingCanvas: { width: 1, height: 1, getContext() { return { getImageData() { return liveInk; } }; } } };
  globalThis.document = { getElementById(id) { return controls[id] || null; }, querySelector(selector) { return overlays.get(selector); } };
  const f = fixture();
  try {
    Object.assign(f.app, { canvasImageData: { stale: true }, newSentenceText: 'stale sentence',
      newSentenceMeaning: 'stale meaning', storyAlertComment: 'stale comment', wordAlertComment: 'private',
      bulkSentenceInput: 'private bulk', bulkParsedResults: [{ sentence: 'private parsed' }],
      selectedWordGroup: { group_name: 'private group' }, srsAnswers: ['private answer'], srsOptions: ['private option'] });
    f.app._retainAndClearPrivatePresentation();
    const held = f.app.heldDrafts.get(A)[0];
    assert.equal(held.ownerId, A); assert.equal(held.canvasImageData, liveInk);
    assert.equal(held.newSentenceText, 'Live sentence'); assert.equal(held.newSentenceMeaning, 'Live meaning');
    assert.equal(held.storyAlertComment, 'Live comment'); assert.equal(held.formInputs.wordHintInput, 'Unsubmitted hint');
    assert.equal(held.selectedTopic.id, 7); assert.equal(overlays.size, 0);
    assert.equal(f.app.canvasImageData, null); assert.equal(f.app.newSentenceText, ''); assert.equal(f.app.newSentenceMeaning, '');
    assert.equal(f.app.storyAlertComment, ''); assert.equal(f.app.wordAlertComment, ''); assert.equal(f.app.bulkSentenceInput, '');
    assert.equal(f.app.bulkParsedResults, null); assert.equal(f.app.selectedTopic, null); assert.equal(f.app.selectedWordGroup, null);
    assert.deepEqual(f.app.srsAnswers, []); assert.deepEqual(f.app.srsOptions, []);
    f.app.user = user(B);
    assert.equal(f.app.heldDrafts.has(B), false); assert.equal(f.app.canvasImageData, null);
  } finally { f.gate.close(); globalThis.document = oldDocument; }
});

test('restoring the verified B SRS session cannot reuse cached A handwriting', () => {
  const oldStorage = globalThis.localStorage;
  const storage = memoryStorage();
  storage.setItem(ownedKey('srs_session', B), JSON.stringify({ words: [{ kanji: 'B' }],
    savedAt: new Date().toISOString(), view: 'test', testType: 'writing' }));
  globalThis.localStorage = storage;
  const f = fixture();
  try {
    Object.assign(f.app, { user: user(B), canvasImageData: { accountAInk: true },
      srsConfig: { testType: 'writing' }, loadSentencesForStudyWords() {} });
    assert.equal(f.app._restoreSRSSession(), true);
    assert.equal(f.app.canvasImageData, null); assert.deepEqual(f.app.srsWords, [{ kanji: 'B' }]);
  } finally { f.gate.close(); globalThis.localStorage = oldStorage; }
});

test('Japanese transport refuses unscoped editor writes before dispatch', async () => {
  const f = fixture();
  const result = await f.client.from('japanese_unified_sentences').delete().eq('id', 7);
  assert.ok(result.error); assert.equal(f.calls.length, 0);
  const lease = await f.gate.begin();
  const builder = f.gate.scope(lease).from('japanese_user_markings').update({ marking: 1 });
  f.gate.release(lease);
  assert.ok((await builder).error); assert.equal(f.calls.length, 0);
  f.gate.close();
});

test('held data-manager delete is stopped before legacy save UI or draft loss', () => {
  const events = {}, notices = [];
  const doc = {
    createElement() { return { dataset: {}, style: {}, setAttribute() {}, remove() {} }; },
    body: { prepend(notice) { notices.push(notice); } },
    addEventListener(name, callback, capture) { assert.equal(capture, true); events[name] = callback; },
    removeEventListener() {}
  };
  installEditorHold(doc, 'manager');
  let dispatches = 0, saved = false, draft = 'unfinished correction';
  const event = { type: 'click', target: { closest(selector) {
    return selector.split(',').includes('[data-delete-sentence]') ? this : null;
  } }, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
  events.click(event);
  if (!event.stopped) { dispatches++; saved = true; draft = ''; }
  assert.equal(dispatches, 0); assert.equal(saved, false); assert.equal(draft, 'unfinished correction');
  assert.equal(event.prevented, true); assert.equal(notices[0].textContent, EDITOR_HOLD_MESSAGE);
  const read = { type: 'click', target: { closest() { return null; } }, preventDefault() { throw new Error('read blocked'); }, stopImmediatePropagation() { throw new Error('read blocked'); } };
  events.click(read);
});

test('direct main content-edit call is visibly held before touching any data', async () => {
  const f = fixture(); f.app.kanjiWords = [{ id: 7, kanji: '語' }];
  assert.equal(await f.app.addWordToGroup(4, '語'), false);
  assert.deepEqual(f.app.kanjiWords, [{ id: 7, kanji: '語' }]); assert.equal(f.calls.length, 0);
  f.gate.close();
});

test('live Kanji loader cannot republish captured A words after an account change', async () => {
  let finish; const f = fixture(async () => new Promise(resolve => { finish = resolve; }));
  Object.assign(f.app, { kanjiWordBooks: [{ word_id: 7, book_code: 'fixture', chapter: 1 }],
    selectedBook: 'fixture', selectedChapter: 1, selectedCategory: null,
    kanjiWords: [{ id: 7, kanji: '語', meaning_en: 'private fixture' }],
    kanjiSentenceMap: {}, studyWords: [] });
  const read = f.app.startKanjiStudy();
  while (!finish) await new Promise(resolve => setTimeout(resolve, 0));
  f.change(B); f.app.kanjiWords = []; f.app.studyWords = [];
  finish(new Response('[{"word_id":7,"sentence_id":1}]'));
  await read;
  assert.deepEqual(f.app.studyWords, []); assert.deepEqual(f.app.kanjiSentenceMap, {});
  assert.equal(f.renders, 0); assert.equal(f.calls.length, 1);
  f.gate.close();
});
