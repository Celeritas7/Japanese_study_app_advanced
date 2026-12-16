import test from 'node:test';
import assert from 'node:assert/strict';
import { ownedKey } from '../js/owned-local-state.mjs';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
test('new account sessions cannot replace or adopt legacy pending work', () => {
  const legacy = '{"words":[{"id":7}],"answers":[1]}';
  const storage = new Map([['study_session', legacy], ['practice_2026-12-05', legacy]]);
  storage.set(ownedKey('study_session', A), 'A pending work');
  storage.set(ownedKey('study_session', B), 'B pending work');
  storage.delete(ownedKey('study_session', B));
  assert.equal(storage.get('study_session'), legacy);
  assert.equal(storage.get('practice_2026-12-05'), legacy);
  assert.equal(storage.get(ownedKey('study_session', A)), 'A pending work');
  assert.notEqual(ownedKey('practice_2026-12-05', A), ownedKey('practice_2026-12-05', B));
});
test('a missing or guessed owner cannot select an account-local namespace', () => {
  for (const uid of [null, '', 'guest', 'legacy-owner']) assert.throws(() => ownedKey('study_session', uid));
});
