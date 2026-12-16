import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { createVerifiedTechnicalClient } from '../js/technical-session.mjs';
import { JLPTStudyApp } from '../js/app.js';
import { installEditorHold, EDITOR_HOLD_MESSAGE } from '../js/editor-hold.mjs';
import { PENDING_WRITE_PREFIX, readPendingWrites } from '../js/verified-write.mjs';
import { ownedKey } from '../js/owned-local-state.mjs';
import { createDraftRecovery, DRAFT_RECOVERY_PREFIX } from '../js/draft-recovery.mjs';
import { renderRecovery } from '../js/render-recovery.mjs';
import { attachEventListeners } from '../js/events.js';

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
    wordGroups: [{ id: 4, group_name: 'Known group' }], wordGroupMembers: [],
    kanjiWords: [{ id: 7, kanji: '語', hint: 'old hint', jlpt_level: 'N3' }],
    studyWords: [{ id: 7, kanji: '語', hint: 'old hint', jlpt_level: 'N3' }], currentIndex: 0, srsWords: [],
    currentTab: 'study', studySubTab: 'kanji', allUnifiedSentences: [
      { id: 11, sentence: 'First sentence', verified: 'unverified' },
      { id: 12, sentence: 'Second sentence', verified: 'unverified' }],
    kanjiSentenceMap: { 7: [{ id: 11, sentence_id: 11, link_id: 21, rating: 1, verified: 'unverified' }] },
    storyAlertTarget: { kanji: '語', groupKanji: '言', source: 'overlay' }, storyAlertComment: 'Original comment', storyAlertType: 'incorrect',
    wordAlertTarget: { kanji: '語', hiragana: 'ご', meaning: 'word', source: 'flashcard' }, wordAlertComment: 'Original word comment', wordAlertType: 'wrong_reading',
    render() { renders++; } });
  try { readPendingWrites(storage, app.pendingOperations); } catch { /* fixture can test unavailable storage */ }
  return { ...verified, app, storage, calls, get renders() { return renders; }, change(id, { event = true } = {}) {
    session = { access_token: id === A ? 'token-a' : 'token-b', user: user(id) };
    if (event) listener('SIGNED_IN', session); app.user = user(id); app.markings = {};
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

const createFormCases = [
  { name: 'topic', method: 'submitNewTopic', target: 'topic:create', legacyTarget: 'topic:Original topic',
    inputs: { topicNameInput: 'Original topic', topicDescInput: 'Original detail' },
    field: 'topic_name', initial: 'Original topic', changed: 'Corrected topic',
    edit(app, controls) { controls.topicNameInput.value = 'Corrected topic'; },
    isOpen: app => app.showAddTopicModal },
  { name: 'personal word', method: 'submitNewWord', target: 'self-word:create', legacyTarget: 'self-word:7:語',
    inputs: { wordKanjiInput: '語', wordHiraganaInput: 'ご', wordMeaningInput: 'word', wordHintInput: 'Original hint' },
    field: 'kanji', initial: '語', changed: '語彙',
    edit(app, controls) { controls.wordKanjiInput.value = '語彙'; app.selectedTopic = { id: 8 }; },
    isOpen: app => app.showAddWordModal },
  { name: 'story alert', method: 'submitStoryAlert', target: 'story-alert:create', legacyTarget: 'story-alert:語:言:incorrect',
    inputs: { storyAlertCommentInput: 'Original story report' },
    field: 'alert_type', initial: 'incorrect', changed: 'missing_story',
    edit(app, controls) { app.storyAlertType = 'missing_story'; app.storyAlertTarget = { kanji: '別', groupKanji: '刀', source: 'overlay' }; controls.storyAlertCommentInput.value = 'Corrected story report'; },
    isOpen: app => !!app.storyAlertTarget },
  { name: 'word alert', method: 'submitWordAlert', target: 'word-alert:create', legacyTarget: 'word-alert:語:wrong_reading',
    inputs: { wordAlertCommentInput: 'Original word report' },
    field: 'alert_type', initial: 'wrong_reading', changed: 'wrong_meaning',
    edit(app, controls) { app.wordAlertType = 'wrong_meaning'; app.wordAlertTarget = { kanji: '別', hiragana: 'べつ', meaning: 'other', source: 'flashcard' }; controls.wordAlertCommentInput.value = 'Corrected word report'; },
    isOpen: app => !!app.wordAlertTarget }
];

function createForm(spec) {
  const oldDocument = globalThis.document;
  const controls = Object.fromEntries(Object.entries(spec.inputs).map(([id, value]) => [id, { value }]));
  globalThis.document = { getElementById(id) { return controls[id] || null; }, querySelector() { return null; } };
  return { controls, close() { globalThis.document = oldDocument; } };
}

function seedPending(storage, target, ownerId = A, payload = { original: 'preserve these exact bytes' }) {
  const receipt = { operationId: crypto.randomUUID(), ownerId, target, payload, status: 'unconfirmed' };
  const key = PENDING_WRITE_PREFIX + receipt.operationId;
  const raw = JSON.stringify(receipt, null, 2);
  storage.setItem(key, raw);
  return { receipt, key, raw };
}

for (const spec of createFormCases) test('edited ' + spec.name + ' after an uncertain create and reload is retained without another dispatch', async () => {
  const form = createForm(spec), storage = memoryStorage();
  const first = fixture(async () => { throw new Error('server may have applied; acknowledgement was lost'); }, storage);
  let reloaded;
  try {
    first.app.showAddTopicModal = true; first.app.showAddWordModal = true;
    await first.app[spec.method]();
    assert.equal(first.calls.length, 1); assert.equal(spec.isOpen(first.app), true); assert.equal(first.renders, 0);
    const original = [...first.app.pendingOperations.values()][0];
    const originalKey = PENDING_WRITE_PREFIX + original.operationId, originalBytes = storage.getItem(originalKey);
    assert.equal(original.payload[spec.field], spec.initial);
    first.gate.close();
    reloaded = fixture(returnedIntent, storage);
    reloaded.app.showAddTopicModal = true; reloaded.app.showAddWordModal = true;
    spec.edit(reloaded.app, form.controls);
    await reloaded.app[spec.method]();
    assert.equal(reloaded.calls.length, 0); assert.equal(reloaded.renders, 0); assert.equal(spec.isOpen(reloaded.app), true);
    const retained = [...readPendingWrites(storage).values()];
    assert.equal(retained.length, 2);
    assert.deepEqual(retained.map(entry => entry.payload[spec.field]), [spec.initial, spec.changed]);
    assert.ok(retained.every(entry => entry.ownerId === A && entry.target === spec.target));
    assert.equal(retained[1].status, 'held'); assert.equal(storage.getItem(originalKey), originalBytes);
    assert.deepEqual(reloaded.app.selfStudyTopics, []); assert.deepEqual(reloaded.app.selfStudyWords, []);
  } finally { reloaded?.gate.close(); first.gate.close(); form.close(); }
});

for (const spec of createFormCases) test('historical ' + spec.name + ' create receipt holds the edited stable family without rewriting it', async () => {
  const form = createForm(spec), storage = memoryStorage();
  const legacy = seedPending(storage, spec.legacyTarget, A, { [spec.field]: spec.initial, retainedDetail: 'earlier variant' });
  const f = fixture(returnedIntent, storage);
  try {
    f.app.showAddTopicModal = true; f.app.showAddWordModal = true;
    spec.edit(f.app, form.controls);
    await f.app[spec.method]();
    assert.equal(f.calls.length, 0); assert.equal(f.renders, 0); assert.equal(spec.isOpen(f.app), true);
    assert.equal(storage.getItem(legacy.key), legacy.raw);
    const receipts = [...readPendingWrites(storage).values()];
    assert.equal(receipts.length, 2); assert.deepEqual(receipts[0], legacy.receipt);
    assert.equal(receipts[1].target, spec.target); assert.equal(receipts[1].ownerId, A);
    assert.equal(receipts[1].payload[spec.field], spec.changed); assert.equal(receipts[1].status, 'held');
  } finally { f.gate.close(); form.close(); }
});

test('create families leave other owners and unrelated update/delete targets independent', async () => {
  for (const spec of createFormCases) {
    const form = createForm(spec), storage = memoryStorage();
    const otherOwner = seedPending(storage, spec.legacyTarget, B);
    const unrelated = ['marking:語', 'group-study:7', 'word-hint:7', 'script:7', 'story-request:語']
      .map(target => seedPending(storage, target));
    const f = fixture(returnedIntent, storage);
    try {
      await f.app[spec.method]();
      assert.equal(f.calls.length, 1); assert.equal(JSON.parse(f.calls[0][1].body).user_id, A);
      assert.equal(f.app.pendingOperations.size, 1 + unrelated.length);
      for (const retained of [otherOwner, ...unrelated]) assert.equal(storage.getItem(retained.key), retained.raw);
    } finally { f.gate.close(); form.close(); }
  }
});

test('a semantically confirmed create permits a later edited create in the same family after reload', async () => {
  for (const spec of createFormCases) {
    const form = createForm(spec), storage = memoryStorage(), first = fixture(returnedIntent, storage);
    let reloaded;
    try {
      await first.app[spec.method]();
      assert.equal(first.calls.length, 1); assert.equal(readPendingWrites(storage).size, 0);
      reloaded = fixture(returnedIntent, storage); spec.edit(reloaded.app, form.controls);
      await reloaded.app[spec.method]();
      assert.equal(reloaded.calls.length, 1); assert.equal(readPendingWrites(storage).size, 0);
      assert.equal(JSON.parse(reloaded.calls[0][1].body)[spec.field], spec.changed);
    } finally { reloaded?.gate.close(); first.gate.close(); form.close(); }
  }
});

for (const failure of ['malformed earlier receipt', 'quota']) test('edited create is retained with zero dispatch when retention encounters ' + failure, async () => {
  const spec = createFormCases[0], form = createForm(spec), storage = memoryStorage();
  const legacy = seedPending(storage, spec.legacyTarget);
  if (failure === 'quota') storage.setItem = () => { throw new Error('quota'); };
  else storage.setItem(PENDING_WRITE_PREFIX + 'broken', '{unfinished');
  const f = fixture(returnedIntent, storage);
  try {
    spec.edit(f.app, form.controls); await f.app[spec.method]();
    assert.equal(f.calls.length, 0); assert.equal(f.renders, 0); assert.equal(storage.getItem(legacy.key), legacy.raw);
    const proposal = [...f.app.pendingOperations.values()].find(entry => entry.operationId !== legacy.receipt.operationId);
    assert.equal(proposal.ownerId, A); assert.equal(proposal.target, spec.target);
    assert.equal(proposal.payload.topic_name, spec.changed); assert.equal(proposal.status, 'unconfirmed');
    if (failure === 'quota') assert.equal(storage.getItem(PENDING_WRITE_PREFIX + proposal.operationId), null);
    else {
      assert.equal(storage.getItem(PENDING_WRITE_PREFIX + 'broken'), '{unfinished');
      assert.deepEqual(JSON.parse(storage.getItem(PENDING_WRITE_PREFIX + proposal.operationId)), proposal);
    }
  } finally { f.gate.close(); form.close(); }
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
  const retained = [...f.app.pendingOperations.values()][0];
  assert.equal(retained.ownerId, A); assert.equal(retained.payload.marking, 3);
  assert.deepEqual(JSON.parse(storage.getItem(PENDING_WRITE_PREFIX + retained.operationId)), retained);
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
  assert.equal(await f.app.bulkSaveAndLinkAll(), false);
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

function representedChange(url, init) {
  const params = new URL(url).searchParams, row = { id: 101, ...JSON.parse(init.body || '{}') };
  for (const field of ['id', 'word_id', 'sentence_id', 'kanji']) {
    const value = params.get(field);
    if (value?.startsWith('eq.')) row[field] = /^\d+$/.test(value.slice(3)) ? Number(value.slice(3)) : value.slice(3);
  }
  return row;
}
const editorCases = [
  { name: 'hint', run: app => app.updateHint('語', 'new hint'), corrupt: row => { row.kanji = '別'; },
    check: app => assert.equal(app.kanjiWords[0].hint, 'new hint') },
  { name: 'sentence rating', run: app => app.rateSentence(21, 3), corrupt: row => { row.rating = 2; },
    check: app => assert.equal(app.kanjiSentenceMap[7][0].rating, 3) },
  { name: 'sentence verification', run: app => app.verifySentence(11, 'verified'), corrupt: row => { row.id = 12; },
    check: app => assert.equal(app.allUnifiedSentences[0].verified, 'verified') },
  { name: 'existing sentence link', run: app => app.linkSentence(7, 12), corrupt: row => { row.user_id = B; },
    check: app => assert.equal(app.kanjiSentenceMap[7].at(-1).sentence_id, 12) },
  { name: 'existing group member', run: app => app.addWordToGroup(4, '語'), corrupt: row => { row.word_id = 8; },
    check: app => assert.equal(app.wordGroupMembers[0].word_id, 7) },
  { name: 'story alert', run: app => app.submitStoryAlert(), corrupt: row => { row.user_id = B; },
    check: app => assert.equal(app.storyAlertTarget, null) },
  { name: 'word alert', run: app => app.submitWordAlert(), corrupt: row => { row.comment = 'other'; },
    check: app => assert.equal(app.wordAlertTarget, null) },
  { name: 'missing-story request', run: app => app.requestMissingStory('語'), corrupt: row => { row.alert_type = 'other'; },
    check: () => {} }
];

for (const scenario of editorCases) test('shipped ' + scenario.name + ' requires its exact representation and retains mismatches', async () => {
  const good = fixture((url, init) => new Response(JSON.stringify(representedChange(url, init))));
  const bad = fixture((url, init) => { const row = representedChange(url, init); scenario.corrupt(row); return new Response(JSON.stringify(row)); });
  try {
    assert.ok(await scenario.run(good.app)); scenario.check(good.app);
    assert.equal(good.calls.length, 1); assert.equal(good.app.pendingOperations.size, 0);
    assert.equal(await scenario.run(bad.app), null);
    assert.equal(bad.calls.length, 1); assert.equal(bad.renders, 0);
    const pending = [...bad.app.pendingOperations.values()];
    assert.equal(pending.length, 1); assert.equal(pending[0].ownerId, A); assert.equal(pending[0].status, 'unconfirmed');
    assert.equal(readPendingWrites(bad.storage).size, 1);
  } finally { good.gate.close(); bad.gate.close(); }
});

test('scalar editor updates compare the original value and do not overwrite a zero-row conflict', async () => {
  for (const [run, field, expected] of [
    [app => app.updateHint('語', 'new hint'), 'hint', 'eq.old hint'],
    [app => app.rateSentence(21, 3), 'rating', 'eq.1'],
    [app => app.verifySentence(11, 'verified'), 'verified', 'eq.unverified']
  ]) {
    const f = fixture(async () => new Response('[]'));
    try {
      await run(f.app); assert.equal(f.renders, 0);
      assert.equal(new URL(f.calls[0][0]).searchParams.get(field), expected);
      assert.equal(f.app.kanjiWords[0].hint, 'old hint'); assert.equal(f.app.kanjiSentenceMap[7][0].rating, 1);
      assert.equal(f.app.allUnifiedSentences[0].verified, 'unverified'); assert.equal(f.app.pendingOperations.size, 1);
    } finally { f.gate.close(); }
  }
});

test('a silent account change during a shared hint write cannot publish under B', async () => {
  let finish; const f = fixture((url, init) => new Promise(resolve => { finish = () => resolve(new Response(JSON.stringify(representedChange(url, init)))); }));
  try {
    const pending = f.app.updateHint('語', 'A proposed hint');
    while (!finish) await new Promise(resolve => setTimeout(resolve, 0));
    f.change(B, { event: false }); finish(); await pending;
    assert.equal(f.calls.length, 1); assert.equal(f.renders, 0); assert.equal(f.app.kanjiWords[0].hint, 'old hint');
    assert.equal([...f.app.pendingOperations.values()][0].ownerId, A);
  } finally { f.gate.close(); }
});

test('a confirmed alert does not close or replace a newer typed draft', async () => {
  const oldDocument = globalThis.document, field = { value: 'First proposal' };
  globalThis.document = { getElementById(id) { return id === 'storyAlertCommentInput' ? field : null; } };
  let finish; const f = fixture((url, init) => new Promise(resolve => { finish = () => resolve(new Response(JSON.stringify(representedChange(url, init)))); }));
  try {
    const pending = f.app.submitStoryAlert();
    while (!finish) await new Promise(resolve => setTimeout(resolve, 0));
    field.value = 'Newer draft'; f.app._recoveryDirty = true; f.app._captureRecoveryDraft('input');
    finish(); await pending;
    assert.equal(field.value, 'Newer draft'); assert.equal(f.app.storyAlertTarget.kanji, '語'); assert.equal(f.renders, 0);
    let recovered; await f.app._recoveryStore().withOwner(A, result => { recovered = result; });
    assert.deepEqual(new Set(recovered.variants.map(item => item.payload.formInputs.storyAlertCommentInput)), new Set(['First proposal', 'Newer draft']));
  } finally { f.gate.close(); globalThis.document = oldDocument; }
});

test('unknown word ensure uses one read and at most one insert without schema fallback replay', async () => {
  const f = fixture((url, init) => init.method === 'GET' ? new Response('[]') : new Response(JSON.stringify({ id: 105, ...JSON.parse(init.body) })));
  const denied = fixture((_url, init) => init.method === 'GET' ? new Response('[]') : new Response('{"code":"PGRST204","message":"source unavailable"}', { status: 400 }));
  try {
    assert.ok(await f.app.saveUnknownWord('新語')); assert.equal(f.calls.length, 2);
    assert.equal(f.app.kanjiWords.at(-1).kanji, '新語'); assert.equal(f.app.pendingOperations.size, 0);
    assert.equal(await denied.app.saveUnknownWord('新語'), null); assert.equal(denied.calls.length, 2);
    assert.equal(denied.app.kanjiWords.length, 1); assert.equal(denied.app.pendingOperations.size, 1);
  } finally { f.gate.close(); denied.gate.close(); }
});

test('unknown word ensure confirms an exact existing word without inserting or adopting an owner', async () => {
  const f = fixture(() => new Response('[{"id":108,"kanji":"既存","hiragana":"きそん","meaning_en":"existing"}]'));
  try {
    assert.ok(await f.app.saveUnknownWord('既存'));
    assert.equal(f.calls.length, 1); assert.equal(f.calls[0][1].method, 'GET');
    assert.equal(f.app.kanjiWords.at(-1).id, 108); assert.equal(f.app.kanjiWords.at(-1).user_id, undefined);
  } finally { f.gate.close(); }
});

function sentenceForm() {
  const old = globalThis.document;
  const controls = { newSentenceTextInput: { value: 'New sentence' }, newSentenceMeaningInput: { value: 'New meaning' },
    newSentenceSourceInput: { value: 'manual' }, newSentenceLevelInput: { value: 'N3' } };
  globalThis.document = { getElementById(id) { return controls[id] || null; } };
  return { controls, close() { globalThis.document = old; } };
}
function sentenceTransport(url, init) {
  const row = JSON.parse(init.body);
  return new Response(JSON.stringify({ id: url.includes('japanese_unified_word_sentences') ? 102 : 101, ...row }));
}

test('two-step sentence creation confirms both representations and durably retains both returned IDs', async () => {
  const form = sentenceForm(), f = fixture(sentenceTransport);
  try {
    f.app.showAddSentenceSheet = true;
    assert.ok(await f.app.submitNewSentence()); assert.equal(f.calls.length, 2); assert.equal(f.renders, 1);
    assert.equal(f.app.showAddSentenceSheet, false); assert.equal(f.app.pendingOperations.size, 0);
    assert.equal(f.app.kanjiSentenceMap[7].at(-1).sentence_id, 101);
    let recovered; await f.app._recoveryStore().withOwner(A, result => { recovered = result; });
    const final = recovered.variants.find(item => item.kind === 'Sentence link acknowledged');
    assert.equal(final.payload.sentence.id, 101); assert.equal(final.payload.link.id, 102); assert.equal(final.durable, true);
  } finally { f.gate.close(); form.close(); }
});

test('partial sentence creation retains its returned ID through reload and holds an edited retry without replay', async () => {
  const form = sentenceForm(), storage = memoryStorage();
  const f = fixture((url, init) => {
    if (url.includes('japanese_unified_word_sentences')) throw new Error('lost link acknowledgement');
    return sentenceTransport(url, init);
  }, storage);
  try {
    f.app.showAddSentenceSheet = true;
    assert.equal(await f.app.submitNewSentence(), null); assert.equal(f.calls.length, 2);
    assert.equal(f.renders, 0); assert.equal(f.app.showAddSentenceSheet, true);
    const original = [...f.app.pendingOperations.values()][0];
    const reload = fixture(sentenceTransport, storage);
    try {
      form.controls.newSentenceTextInput.value = 'Changed proposal after uncertain save';
      assert.equal(await reload.app.submitNewSentence(), null); assert.equal(reload.calls.length, 0);
      let recovered; await reload.app._recoveryStore().withOwner(A, result => { recovered = result; });
      const first = recovered.variants.find(item => item.kind === 'Sentence creation acknowledged');
      assert.equal(first.payload.sentence.id, 101); assert.equal(first.payload.workflowId, original.payload.workflowId);
      assert.equal(reload.app.pendingOperations.size, 2);
      assert.deepEqual([...reload.app.pendingOperations.values()].map(item => item.payload.sentence.sentence),
        ['New sentence', 'Changed proposal after uncertain save']);
    } finally { reload.gate.close(); }
  } finally { f.gate.close(); form.close(); }
});

test('quota failure retaining a created sentence prevents the link dispatch', async () => {
  const form = sentenceForm(), storage = memoryStorage(), save = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    if (key.startsWith(DRAFT_RECOVERY_PREFIX) && JSON.parse(value).kind === 'Sentence creation acknowledged') throw new Error('quota');
    save(key, value);
  };
  const f = fixture(sentenceTransport, storage);
  try {
    await f.app.submitNewSentence(); assert.equal(f.calls.length, 1); assert.equal(f.renders, 0);
    assert.equal(f.app.pendingOperations.size, 1);
    let recovery; await f.app._recoveryStore().withOwner(A, result => { recovery = result; });
    const stage = recovery.variants.find(item => item.kind === 'Sentence creation acknowledged');
    assert.equal(stage.payload.sentence.id, 101); assert.equal(stage.durable, false);
  } finally { f.gate.close(); form.close(); }
});

test('account change after durable sentence acknowledgement prevents a replacement-owner link', async () => {
  const form = sentenceForm(), storage = memoryStorage(), save = storage.setItem.bind(storage);
  const f = fixture(sentenceTransport, storage);
  storage.setItem = (key, value) => {
    save(key, value);
    if (key.startsWith(DRAFT_RECOVERY_PREFIX) && JSON.parse(value).kind === 'Sentence creation acknowledged') f.change(B);
  };
  try {
    await f.app.submitNewSentence(); assert.equal(f.calls.length, 1); assert.equal(f.renders, 0);
    const original = [...f.app.pendingOperations.values()][0];
    assert.equal(original.ownerId, A); assert.equal(original.status, 'unconfirmed');
    assert.equal(f.app.allUnifiedSentences.length, 2);
  } finally { f.gate.close(); form.close(); }
});

for (const change of ['level', 'word']) test('a delayed sentence acknowledgement keeps a newer ' + change + ' draft open', async () => {
  const form = sentenceForm(); let finish;
  const f = fixture((url, init) => url.includes('japanese_unified_word_sentences')
    ? new Promise(resolve => { finish = () => resolve(sentenceTransport(url, init)); }) : sentenceTransport(url, init));
  try {
    f.app.showAddSentenceSheet = true;
    const pending = f.app.submitNewSentence();
    while (!finish) await new Promise(resolve => setTimeout(resolve, 0));
    if (change === 'level') form.controls.newSentenceLevelInput.value = 'N2';
    else f.app.studyWords = [{ id: 8, kanji: '別' }];
    f.app._recoveryDirty = true; f.app._captureRecoveryDraft('input');
    finish(); assert.ok(await pending);
    assert.equal(f.app.showAddSentenceSheet, true); assert.equal(f.renders, 0);
    assert.equal(form.controls.newSentenceLevelInput.value, change === 'level' ? 'N2' : 'N3');
    assert.equal(f.app.allUnifiedSentences.at(-1).jlpt_level, 'N3');
    assert.equal(f.app.pendingOperations.size, 0);
  } finally { f.gate.close(); form.close(); }
});

test('same-owner render preparation preserves active text and live ink without carrying it to another word or owner', () => {
  const oldDocument = globalThis.document;
  const ink = { width: 1, height: 1, data: new Uint8ClampedArray([1, 2, 3, 255]) };
  const fields = { newSentenceTextInput: { value: 'Unsubmitted text' },
    writingCanvas: { width: 1, height: 1, getContext() { return { getImageData() { return ink; } }; } } };
  globalThis.document = { getElementById(id) { return fields[id] || null; }, querySelectorAll() { return []; } };
  const f = fixture();
  try {
    f.app._presentedDraft = { ownerId: A, key: f.app._draftViewKey() };
    const saved = f.app._preserveActiveDraftForRender();
    assert.equal(f.app.canvasImageData, ink); assert.equal(saved.newSentenceTextInput, 'Unsubmitted text');
    fields.newSentenceTextInput.value = ''; f.app._restoreVisibleDraftInputs(saved);
    assert.equal(fields.newSentenceTextInput.value, 'Unsubmitted text');
    f.app.studyWords = [{ id: 8, kanji: '別' }]; f.app.canvasImageData = null;
    assert.equal(f.app._preserveActiveDraftForRender(), null); assert.equal(f.app.canvasImageData, null);
    f.app.user = user(B); assert.equal(f.app._preserveActiveDraftForRender(), null);
  } finally { f.gate.close(); globalThis.document = oldDocument; }
});

test('shipped main input, drawing and Clear handlers retain distinct durable variants after reload', async () => {
  const oldDocument = globalThis.document, oldWindow = globalThis.window, events = {}, buttons = {};
  const f = fixture();
  let png = 'data:image/png;base64,Ymxhbms=';
  const ctx = { fillRect() { png = 'data:image/png;base64,Ymxhbms='; }, getImageData() { return { width: 1, height: 1, data: new Uint8ClampedArray(4) }; }, putImageData() {} };
  const canvas = { id: 'writingCanvas', width: 1, height: 1, getContext() { return ctx; },
    toDataURL() { return png; }, addEventListener() {} };
  const field = { id: 'newSentenceTextInput', value: 'Unsubmitted sentence', matches() { return true; }, addEventListener() {} };
  const clear = { addEventListener(event, callback) { buttons[event] = callback; } };
  globalThis.document = { getElementById(id) { return ({ writingCanvas: canvas, newSentenceTextInput: field, clearCanvasBtn: clear })[id] || null; },
    querySelector() { return null; }, querySelectorAll() { return []; }, addEventListener(name, handler) { events[name] = handler; } };
  globalThis.window = { addEventListener() {} };
  try {
    f.app._installRecoveryCapture(); attachEventListeners(f.app);
    events.input({ target: field });
    png = 'data:image/png;base64,aW5r';
    events.mousemove({ target: canvas, buttons: 1 }); events.mouseup({ target: canvas });
    buttons.click();
    const recovered = createDraftRecovery({ storage: f.storage, gate: f.gate });
    let result; await recovered.withOwner(A, data => { result = data; });
    assert.ok(result.variants.every(item => item.ownerId === A && item.durable));
    const drawings = result.variants.map(item => item.payload.canvases.writingCanvas);
    assert.ok(drawings.includes('data:image/png;base64,aW5r')); assert.ok(drawings.includes('data:image/png;base64,Ymxhbms='));
    assert.ok(result.variants.every(item => item.payload.formInputs.newSentenceTextInput === 'Unsubmitted sentence'));
    assert.equal(new Set(result.variants.map(item => item.checkpointId)).size, result.variants.length);
  } finally { f.gate.close(); globalThis.document = oldDocument; globalThis.window = oldWindow; }
});

test('shipped main recovery review and export freshly verify and include only the original owner work', async () => {
  const oldDocument = globalThis.document, originalCreate = URL.createObjectURL, blobs = [], downloads = [];
  globalThis.document = { getElementById() { return null; }, querySelectorAll() { return []; },
    createElement() { return { click() { downloads.push({ href: this.href, download: this.download }); } }; } };
  URL.createObjectURL = blob => { blobs.push(blob); return 'blob:fixture'; };
  const f = fixture();
  try {
    const recovery = f.app._recoveryStore();
    recovery.capture(A, 'Draft', { text: 'A retained text', canvases: { writingCanvas: 'data:image/png;base64,aW5r' } });
    recovery.capture(B, 'Draft', { text: 'B private text' });
    f.app.pendingOperations.set('a', { ownerId: A, target: 'A save', payload: { text: 'A intent' }, status: 'unconfirmed' });
    f.app.pendingOperations.set('b', { ownerId: B, target: 'B private save', payload: {}, status: 'unconfirmed' });
    let html; f.app._renderRecoveryPanel = () => { html = renderRecovery(f.app); };
    await f.app.openRecovery();
    assert.ok(html.includes('A retained text')); assert.ok(html.includes('A save')); assert.equal(html.includes('B private'), false);
    await f.app.exportRecovery(); assert.equal(downloads.length, 1);
    const exported = JSON.parse(await blobs[0].text());
    assert.equal(exported.ownerId, A); assert.ok(exported.variants.every(item => item.ownerId === A));
    assert.deepEqual(exported.receipts.map(item => item.target), ['A save']);
    f.client.auth.getUser = async () => ({ data: { user: null }, error: new Error('verification failed') });
    await f.app.exportRecovery(); assert.equal(downloads.length, 1);
    assert.equal(f.calls.length, 0);
  } finally { f.gate.close(); URL.createObjectURL = originalCreate; globalThis.document = oldDocument; }
});

test('ambiguous group word identity and array/bulk edits remain held before any mutation', async () => {
  const f = fixture();
  try {
    f.app.kanjiWords.push({ id: 8, kanji: '語' });
    assert.equal(await f.app.addWordToGroup(4, '語'), false);
    assert.equal(await f.app.addTagToSentence(11), false);
    assert.equal(await f.app.removeTagFromSentence(11, 'tag'), false);
    assert.equal(await f.app.bulkLinkSingle(7, 0), false);
    assert.equal(await f.app.bulkSaveAndLinkAll(), false);
    assert.equal(f.calls.length, 0); assert.equal(f.renders, 0); assert.equal(f.app.wordGroupMembers.length, 0);
  } finally { f.gate.close(); }
});

function relationForm() {
  const oldDocument = globalThis.document, input = { value: '新語' };
  globalThis.document = { getElementById(id) { return id === 'addWordKanjiInput' ? input : null; }, querySelector() { return null; } };
  return { input, close() { globalThis.document = oldDocument; } };
}

const relationWord = { id: 101, kanji: '新語', hiragana: '', meaning_en: '', hint: '', jlpt_level: '' };
function relationTransport(url, init) {
  if (init.method === 'GET') return new Response('[]');
  const wordTable = new URL(url).pathname.endsWith('/japanese_unified_words');
  return new Response(JSON.stringify({ id: wordTable ? 101 : 201, ...JSON.parse(init.body) }));
}
function relationFixture(transport = relationTransport, storage = memoryStorage()) {
  const f = fixture(transport, storage);
  f.app.wordGroups.push({ id: 9, group_name: 'Other group' });
  f.app.currentTab = 'similar'; f.app.selectedWordGroup = f.app.wordGroups[0];
  return f;
}
function relationCheckpoints(storage) {
  return [...storage.values].filter(([key]) => key.startsWith(DRAFT_RECOVERY_PREFIX))
    .map(([, raw]) => JSON.parse(raw)).filter(entry => entry.kind.startsWith('Relation '));
}

test('shipped unknown-word relation form checkpoints both IDs and confirms one original group without invented fields', async () => {
  const form = relationForm(), f = relationFixture();
  f.storage.setItem('legacy_relation_draft', 'unowned original bytes');
  try {
    await f.app.addWordToGroup(4, form.input.value);
    assert.equal(f.calls.length, 4); assert.equal(f.renders, 1); assert.equal(f.app.pendingOperations.size, 0);
    const writes = f.calls.filter(([, init]) => init.method === 'POST');
    assert.deepEqual(JSON.parse(writes[0][1].body), { kanji: '新語', hiragana: '', meaning_en: '', hint: '', jlpt_level: '' });
    assert.deepEqual(JSON.parse(writes[1][1].body), { group_id: 4, word_id: 101, sort_order: 1 });
    assert.ok(writes.every(([, init]) => new Headers(init.headers).get('authorization') === 'Bearer token-a'));
    const checkpoints = relationCheckpoints(f.storage);
    assert.equal(checkpoints.length, 2); assert.ok(checkpoints.every(entry => entry.ownerId === A));
    assert.equal(checkpoints[0].payload.word.id, 101); assert.equal(checkpoints[1].payload.membership.id, 201);
    assert.equal(checkpoints[0].payload.workflowId, checkpoints[1].payload.workflowId);
    assert.equal(checkpoints[0].payload.originalIntent.group_id, 4);
    assert.equal(f.app.kanjiWords.find(word => word.id === 101).kanji, '新語');
    assert.deepEqual(f.app.wordGroupMembers, [{ id: 201, group_id: 4, word_id: 101, sort_order: 1 }]);
    assert.deepEqual(f.app._wordGroupLookup[101], [4]); assert.equal(f.app._groupMemberCount[4], 1);
    assert.equal(f.storage.getItem('legacy_relation_draft'), 'unowned original bytes');
  } finally { f.gate.close(); form.close(); }
});

test('freshly found word and membership keep their existing fields without duplicate inserts', async () => {
  const form = relationForm();
  for (const membershipExists of [false, true]) {
    const existingWord = { ...relationWord, hiragana: 'しんご', meaning_en: 'existing meaning' };
    const f = relationFixture((url, init) => {
      if (init.method === 'GET' && new URL(url).pathname.endsWith('/japanese_unified_words'))
        return new Response(JSON.stringify([existingWord]));
      if (init.method === 'GET' && membershipExists)
        return new Response(JSON.stringify([{ id: 202, group_id: 4, word_id: 101, sort_order: 17 }]));
      return relationTransport(url, init);
    });
    try {
      await f.app.addWordToGroup(4, form.input.value);
      assert.equal(f.calls.filter(([, init]) => init.method === 'POST').length, membershipExists ? 0 : 1);
      assert.equal(f.app.kanjiWords.find(word => word.id === 101).meaning_en, 'existing meaning');
      assert.equal(f.app.wordGroupMembers[0].sort_order, membershipExists ? 17 : 1);
      assert.equal(f.app.pendingOperations.size, 0);
    } finally { f.gate.close(); }
  }
  form.close();
});

test('ambiguous fresh word lookup holds the original relation intent without creating a guessed word', async () => {
  const form = relationForm(), f = relationFixture(() => new Response(JSON.stringify([relationWord, { ...relationWord, id: 102 }])));
  try {
    await f.app.addWordToGroup(4, form.input.value);
    assert.equal(f.calls.length, 1); assert.equal(f.calls[0][1].method, 'GET');
    assert.equal(f.renders, 0); assert.equal(f.app.pendingOperations.size, 1); assert.equal(f.app.wordGroupMembers.length, 0);
  } finally { f.gate.close(); form.close(); }
});

test('wrong word representation retains the compound intent and prevents every membership request', async () => {
  const form = relationForm(), f = relationFixture((url, init) => init.method === 'POST'
    ? new Response(JSON.stringify({ ...relationWord, kanji: '別語' })) : relationTransport(url, init));
  try {
    await f.app.addWordToGroup(4, form.input.value);
    assert.equal(f.calls.length, 2); assert.equal(f.renders, 0); assert.equal(f.app.pendingOperations.size, 1);
    assert.equal(relationCheckpoints(f.storage).length, 0); assert.equal(f.app.kanjiWords.length, 1);
  } finally { f.gate.close(); form.close(); }
});

for (const failure of ['empty', 'lost', 'wrong target', 'wrong order']) test('word acknowledgement survives an unconfirmed membership: ' + failure, async () => {
  const form = relationForm(), f = relationFixture((url, init) => {
    if (init.method === 'POST' && new URL(url).pathname.endsWith('/japanese_word_group_members')) {
      if (failure === 'lost') throw new Error('membership may have applied before connection loss');
      if (failure === 'empty') return new Response('[]');
      const row = { id: 201, ...JSON.parse(init.body) };
      if (failure === 'wrong target') row.word_id = 999; else row.sort_order = 50;
      return new Response(JSON.stringify(row));
    }
    return relationTransport(url, init);
  });
  try {
    await f.app.addWordToGroup(4, form.input.value);
    assert.equal(f.calls.length, 4); assert.equal(f.calls.filter(([, init]) => init.method === 'POST').length, 2);
    assert.equal(f.renders, 0); assert.equal(f.app.wordGroupMembers.length, 0); assert.equal(f.app.kanjiWords.length, 1);
    const [receipt] = [...readPendingWrites(f.storage).values()];
    assert.equal(receipt.ownerId, A); assert.equal(receipt.target, 'group-word:create');
    assert.equal(receipt.payload.word.kanji, '新語'); assert.equal(receipt.status, 'unconfirmed');
    const checkpoints = relationCheckpoints(f.storage);
    assert.equal(checkpoints.length, 1); assert.equal(checkpoints[0].payload.word.id, 101);
    assert.equal(form.input.value, '新語');
  } finally { f.gate.close(); form.close(); }
});

test('a partially acknowledged word loaded after reload cannot bypass its unresolved parent through the known-word path', async () => {
  const form = relationForm(), storage = memoryStorage();
  const first = relationFixture((url, init) => init.method === 'POST' && new URL(url).pathname.endsWith('/japanese_word_group_members')
    ? new Response('[]') : relationTransport(url, init), storage);
  let reloaded;
  try {
    await first.app.addWordToGroup(4, form.input.value);
    const original = [...readPendingWrites(storage).values()][0], originalKey = PENDING_WRITE_PREFIX + original.operationId;
    const originalBytes = storage.getItem(originalKey);
    reloaded = relationFixture(relationTransport, storage); reloaded.app.kanjiWords.push({ ...relationWord });
    await reloaded.app.addWordToGroup(4, form.input.value);
    assert.equal(reloaded.calls.length, 0); assert.equal(reloaded.renders, 0); assert.equal(reloaded.app.wordGroupMembers.length, 0);
    assert.equal(storage.getItem(originalKey), originalBytes);
    const retained = [...readPendingWrites(storage).values()];
    assert.equal(retained.length, 2); assert.equal(retained[1].target, 'group-member:4:101');
    assert.deepEqual(retained[1].payload, { group_id: 4, word_id: 101, sort_order: 1 });
  } finally { reloaded?.gate.close(); first.gate.close(); form.close(); }
});

test('checkpointed word identity still blocks an uncertain retry after its text and selected group change', async () => {
  const form = relationForm(), storage = memoryStorage();
  const first = relationFixture((url, init) => init.method === 'POST' && new URL(url).pathname.endsWith('/japanese_word_group_members')
    ? new Response('[]') : relationTransport(url, init), storage);
  let reloaded;
  try {
    await first.app.addWordToGroup(4, form.input.value);
    reloaded = relationFixture(relationTransport, storage);
    reloaded.app.kanjiWords.push({ ...relationWord, kanji: '改名済み' });
    reloaded.app.selectedWordGroup = reloaded.app.wordGroups[1]; form.input.value = '改名済み';
    await reloaded.app.addWordToGroup(9, form.input.value);
    assert.equal(reloaded.calls.length, 0); assert.equal(reloaded.renders, 0);
    assert.equal(reloaded.app.pendingOperations.size, 2); assert.equal(reloaded.app.wordGroupMembers.length, 0);
  } finally { reloaded?.gate.close(); first.gate.close(); form.close(); }
});

test('edited unknown word and group after reload stay in the unresolved original-owner creation family', async () => {
  const form = relationForm(), storage = memoryStorage();
  const first = relationFixture((url, init) => {
    if (init.method === 'POST') throw new Error('word insert may have applied');
    return relationTransport(url, init);
  }, storage);
  let reloaded;
  try {
    await first.app.addWordToGroup(4, form.input.value); assert.equal(first.calls.length, 2);
    reloaded = relationFixture(relationTransport, storage); form.input.value = '別の新語';
    reloaded.app.selectedWordGroup = reloaded.app.wordGroups[1];
    await reloaded.app.addWordToGroup(9, form.input.value);
    assert.equal(reloaded.calls.length, 0); assert.equal(reloaded.renders, 0);
    const retained = [...readPendingWrites(storage).values()];
    assert.deepEqual(retained.map(entry => [entry.payload.group_id, entry.payload.word.kanji]), [[4, '新語'], [9, '別の新語']]);
    assert.ok(retained.every(entry => entry.ownerId === A && entry.target === 'group-word:create'));
    assert.equal(retained[1].status, 'held');
  } finally { reloaded?.gate.close(); first.gate.close(); form.close(); }
});

test('unrelated known words and another verified owner remain independent of an unresolved relation creation', async () => {
  const form = relationForm(), storage = memoryStorage();
  const first = relationFixture((url, init) => init.method === 'POST' && new URL(url).pathname.endsWith('/japanese_word_group_members')
    ? new Response('[]') : relationTransport(url, init), storage);
  let otherWord, otherOwner;
  try {
    await first.app.addWordToGroup(4, form.input.value);
    const original = [...readPendingWrites(storage).values()][0], key = PENDING_WRITE_PREFIX + original.operationId, raw = storage.getItem(key);
    otherWord = relationFixture(relationTransport, storage); form.input.value = '語';
    await otherWord.app.addWordToGroup(4, form.input.value);
    assert.equal(otherWord.calls.length, 1); assert.equal(otherWord.app.wordGroupMembers[0].word_id, 7);
    otherOwner = relationFixture(relationTransport, storage); otherOwner.change(B); form.input.value = '新語';
    await otherOwner.app.addWordToGroup(9, form.input.value);
    assert.equal(otherOwner.calls.length, 4);
    assert.ok(otherOwner.calls.every(([, init]) => new Headers(init.headers).get('authorization') === 'Bearer token-b'));
    assert.equal(storage.getItem(key), raw); assert.equal(readPendingWrites(storage).size, 1);
  } finally { otherOwner?.gate.close(); otherWord?.gate.close(); first.gate.close(); form.close(); }
});

test('existing exact word or membership receipts prevent compound replay and keep their original bytes', async () => {
  const form = relationForm();
  for (const target of ['ensure-word:新語', 'group-member:4:101']) {
    const storage = memoryStorage(), prior = seedPending(storage, target);
    const f = relationFixture((url, init) => init.method === 'GET' && new URL(url).pathname.endsWith('/japanese_unified_words')
      ? new Response(JSON.stringify([relationWord])) : relationTransport(url, init), storage);
    try {
      await f.app.addWordToGroup(4, form.input.value);
      assert.equal(f.calls.length, target.startsWith('ensure-word:') ? 0 : 1);
      assert.ok(f.calls.every(([, init]) => init.method === 'GET'));
      assert.equal(f.renders, 0); assert.equal(storage.getItem(prior.key), prior.raw);
      assert.equal(readPendingWrites(storage).size, 2);
    } finally { f.gate.close(); }
  }
  form.close();
});

test('unavailable durable relation intent sends no data request and keeps the new proposal in memory', async () => {
  const form = relationForm(), storage = memoryStorage(), setItem = storage.setItem;
  storage.setItem = (key, value) => { if (key.startsWith(PENDING_WRITE_PREFIX)) throw new Error('quota'); setItem(key, value); };
  const f = relationFixture(relationTransport, storage);
  try {
    await f.app.addWordToGroup(4, form.input.value);
    assert.equal(f.calls.length, 0); assert.equal(f.renders, 0);
    const [receipt] = [...f.app.pendingOperations.values()];
    assert.equal(receipt.ownerId, A); assert.equal(receipt.payload.word.kanji, '新語');
    assert.equal(receipt.payload.group_id, 4); assert.equal(receipt.status, 'unconfirmed');
  } finally { f.gate.close(); form.close(); }
});

for (const stage of ['Relation word acknowledged', 'Relation membership acknowledged']) test('relation checkpoint quota failure retains the staged result without follow-up or false success: ' + stage, async () => {
  const form = relationForm(), storage = memoryStorage(), setItem = storage.setItem;
  storage.setItem = (key, value) => {
    if (key.startsWith(DRAFT_RECOVERY_PREFIX) && JSON.parse(value).kind === stage) throw new Error('quota');
    setItem(key, value);
  };
  const f = relationFixture(relationTransport, storage);
  try {
    await f.app.addWordToGroup(4, form.input.value);
    assert.equal(f.calls.length, stage.includes('membership') ? 4 : 2);
    assert.equal(f.renders, 0); assert.equal(f.app.wordGroupMembers.length, 0); assert.equal(f.app.kanjiWords.length, 1);
    assert.equal(readPendingWrites(storage).size, 1);
    await f.app._recoveryStore().withOwner(A, snapshot => {
      const checkpoint = snapshot.variants.find(entry => entry.kind === stage);
      assert.equal(checkpoint.durable, false); assert.equal(checkpoint.payload.word.id, 101);
      if (stage.includes('membership')) assert.equal(checkpoint.payload.membership.id, 201);
    });
  } finally { f.gate.close(); form.close(); }
});

test('silent account change after the word checkpoint prevents every membership request under the replacement account', async () => {
  const form = relationForm(), storage = memoryStorage(), setItem = storage.setItem;
  const f = relationFixture(relationTransport, storage);
  storage.setItem = (key, value) => {
    setItem(key, value);
    if (key.startsWith(DRAFT_RECOVERY_PREFIX) && JSON.parse(value).kind === 'Relation word acknowledged') f.change(B, { event: false });
  };
  try {
    await f.app.addWordToGroup(4, form.input.value);
    assert.equal(f.calls.length, 2); assert.equal(f.renders, 0); assert.equal(f.app.wordGroupMembers.length, 0);
    assert.equal([...readPendingWrites(storage).values()][0].ownerId, A);
    assert.ok(relationCheckpoints(storage).every(entry => entry.ownerId === A));
  } finally { f.gate.close(); form.close(); }
});

test('navigation during relation creation cannot rebind the original group or rerender a newer group view', async () => {
  const form = relationForm(); let finishWord;
  const f = relationFixture((url, init) => {
    if (init.method === 'POST' && new URL(url).pathname.endsWith('/japanese_unified_words'))
      return new Promise(resolve => { finishWord = () => resolve(new Response(JSON.stringify({ ...relationWord }))); });
    return relationTransport(url, init);
  });
  try {
    const saving = f.app.addWordToGroup(4, form.input.value);
    while (!finishWord) await new Promise(resolve => setTimeout(resolve, 0));
    f.app.selectedWordGroup = f.app.wordGroups[1];
    finishWord(); await saving;
    const memberRequest = f.calls.find(([url, init]) => init.method === 'POST' && new URL(url).pathname.endsWith('/japanese_word_group_members'));
    assert.equal(JSON.parse(memberRequest[1].body).group_id, 4);
    assert.equal(f.app.wordGroupMembers[0].group_id, 4); assert.equal(f.app.selectedWordGroup.id, 9);
    assert.equal(f.renders, 0); assert.equal(form.input.value, '新語'); assert.equal(f.app.pendingOperations.size, 0);
  } finally { f.gate.close(); form.close(); }
});


test('unresolved Script Reader compound receipt fences shared main creation and known-word membership by acknowledged ID',async()=>{
  const storage=memoryStorage(),operationId=crypto.randomUUID(),key=PENDING_WRITE_PREFIX+operationId;
  const raw=JSON.stringify({operationId,ownerId:A,target:'script-word:create',
    payload:{word:{kanji:'Old spelling'},before:{id:3}},
    checkpoints:{word:{id:7,kanji:'Old spelling'}},status:'unconfirmed'});
  storage.setItem(key,raw);
  const f=fixture(undefined,storage);
  try{
    await f.app.saveUnknownWord('Edited spelling');
    await f.app.addWordToGroup(4,'Unknown spelling');
    await f.app.addWordToGroup(4,'語');
    assert.equal(f.calls.length,0);assert.equal(storage.getItem(key),raw);
    assert.equal(f.app.pendingOperations.size,4);assert.equal(f.app.wordGroupMembers.length,0);
  }finally{f.gate.close()}
});
