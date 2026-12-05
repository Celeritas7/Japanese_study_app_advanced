import test from 'node:test';
import assert from 'node:assert/strict';
import { installEditorHold, EDITOR_HOLD_MESSAGE } from '../js/editor-hold.mjs';

// Exercise the shipped capture listener and subsequent target handlers. No app
// controller, Auth or network is mocked into a successful save by this fixture.
function fixture(page) {
  const listeners = [], notices = [];
  const document = {
    createElement() {
      return { dataset: {}, style: {}, setAttribute() {}, remove() {
        const index = notices.indexOf(this); if (index !== -1) notices.splice(index, 1);
      } };
    },
    body: { prepend(notice) { notices.unshift(notice); } },
    addEventListener(type, callback, capture) {
      assert.equal(capture, true);
      listeners.push({ type, callback, capture });
    },
    removeEventListener(type, callback, capture) {
      const index = listeners.findIndex(item => item.type === type && item.callback === callback && item.capture === capture);
      if (index !== -1) listeners.splice(index, 1);
    }
  };
  const dispose = installEditorHold(document, page);
  function element(selector, parent = null) {
    const handlers = new Map();
    return { selector, parent, handlers,
      closest(selectors) {
        const matches = selectors.split(',');
        for (let node = this; node; node = node.parent) if (matches.includes(node.selector)) return node;
        return null;
      },
      addEventListener(type, listener) {
        const existing = handlers.get(type) || []; existing.push(listener); handlers.set(type, existing);
      }
    };
  }
  function dispatch(type, target) {
    const event = { type, target, defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopImmediatePropagation() { this.stopped = true; }
    };
    for (const listener of listeners.filter(item => item.type === type)) {
      listener.callback(event); if (event.stopped) break;
    }
    if (!event.stopped) for (let node = target; node; node = node.parent) {
      for (const listener of node.handlers.get(type) || []) {
        listener(event); if (event.stopped) break;
      }
      if (event.stopped) break;
    }
    return event;
  }
  function exercise(selector, held) {
    const control = element(selector), icon = element('.button-icon', control);
    let handlerCalls = 0, proposedDraft = 'Retained proposal';
    control.addEventListener('click', () => { handlerCalls++; proposedDraft = ''; });
    const event = dispatch('click', icon);
    assert.equal(handlerCalls, held ? 0 : 1, selector + ' handler');
    assert.equal(event.defaultPrevented, held, selector + ' default');
    assert.equal(event.stopped, held, selector + ' propagation');
    assert.equal(proposedDraft, held ? 'Retained proposal' : '', selector + ' draft');
  }
  return { notices, listeners, dispose, element, dispatch, exercise };
}

test('main prepared controls reach their handlers while tag edits are stopped in capture', () => {
  const f = fixture('main');
  for (const selector of ['#submitAddWordBtn', '#saveHintBtn', '#submitNewSentenceBtn', '#submitStoryAlertBtn',
    '#submitWordAlertBtn', '[data-save-tap-word]', '[data-rate-link]', '[data-link-sentence]',
    '[data-verify-sentence]', '[data-reject-sentence]', '[data-unverify-sentence]', '[data-request-story]']) {
    f.exercise(selector, false);
  }
  for (const selector of ['[data-add-tag]', '[data-remove-tag]']) f.exercise(selector, true);
  f.dispose();
});

test('script prepared actions reach handlers but unknown-word create-and-link stays held', () => {
  const f = fixture('script');
  for (const selector of ['#bulkSaveBtn', '#deleteScriptBtn', '#popupRemoveBtn', '#popupSaveBtn', '#saveEditBtn', '#saveSingleBtn'])
    f.exercise(selector, false);
  f.exercise('#addWordBtn', true);
  f.dispose();
});

test('anime saved-word actions reach handlers while corrections and administration stay held', () => {
  const f = fixture('anime');
  for (const selector of ['#saveWordBtn', '#removeWordBtn', '[data-save-base]']) f.exercise(selector, false);
  for (const selector of ['#applyCorrBtn', '#kanaExcBtn', '#saveEditBtn', '#saveFlagBtn', '#saveMergeBtn',
    '#saveSceneBtn', '#saveSpkBtn', '#unflagBtn']) f.exercise(selector, true);
  f.dispose();
});

test('manager and story holds still stop provider/import/review actions without blocking navigation', () => {
  for (const [page, held] of [
    ['manager', ['#aiReviewBtn', '#bulkSaveBtn', '#storyImportBtn', '#animeImportBtn', '#auditImportBtn',
      '[data-delete-sentence]', '[data-anime-promote]', '[data-save-unified]']],
    ['stories', ['#applyAuditBtn', '#applyPaste', '#approveBtn', '#rejectBtn', '#rollbackBtn',
      '#saveEdit', '#saveGroup', '[data-accept]', '[data-decline]']]
  ]) {
    const f = fixture(page);
    for (const selector of held) f.exercise(selector, true);
    f.exercise('#readNextBtn', false);
    f.dispose();
  }
});

test('form submit remains held on every page and disposal removes both capture listeners and notice', () => {
  for (const page of ['main', 'script', 'anime', 'manager', 'stories']) {
    const f = fixture(page);
    assert.equal(f.notices.length, 1);
    assert.equal(f.notices[0].textContent, EDITOR_HOLD_MESSAGE);
    assert.match(f.notices[0].textContent, /^Some content actions are paused/);
    const form = f.element('#editorForm'); let submitted = 0;
    form.addEventListener('submit', () => { submitted++; });
    const held = f.dispatch('submit', form);
    assert.equal(submitted, 0); assert.equal(held.stopped, true); assert.equal(held.defaultPrevented, true);
    f.dispose();
    assert.equal(f.notices.length, 0); assert.equal(f.listeners.length, 0);
    const free = f.dispatch('submit', form);
    assert.equal(submitted, 1); assert.equal(free.stopped, false); assert.equal(free.defaultPrevented, false);
  }
});
