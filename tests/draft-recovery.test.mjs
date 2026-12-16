import test from 'node:test';
import assert from 'node:assert/strict';
import { createDraftRecovery, DRAFT_RECOVERY_PREFIX } from '../js/draft-recovery.mjs';
import { renderRecovery } from '../js/render-recovery.mjs';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const png = 'data:image/png;base64,aW5r';
function storageFixture() {
  const values = new Map();
  return { values, get length() { return values.size; }, key(i) { return [...values.keys()][i] ?? null; },
    getItem(key) { return values.get(key) ?? null; }, setItem(key, value) { values.set(key, value); }, removeItem(key) { values.delete(key); } };
}
function verifiedGate() {
  let owner = A, epoch = 0, verified = true, finish;
  return { setOwner(id) { owner = id; epoch++; }, deny() { verified = false; epoch++; },
    deferAssertion() { this.assert = lease => new Promise((resolve, reject) => { finish = () => owner === lease.uid && epoch === lease.epoch ? resolve() : reject(new Error('changed')); }); },
    finish() { finish(); },
    async begin() { if (!verified) throw new Error('verification failed'); return { uid: owner, epoch }; },
    async assert(lease) { if (!verified || owner !== lease.uid || epoch !== lease.epoch) throw new Error('changed'); }, release() {} };
}

test('durable recovery preserves independent variants across reload and isolates original owners', async () => {
  const storage = storageFixture(), gate = verifiedGate(); storage.setItem('study_session', 'unowned legacy bytes');
  const one = createDraftRecovery({ storage, gate }), two = createDraftRecovery({ storage, gate });
  const first = one.capture(A, 'Draft', { text: 'older proposal', canvases: { writingCanvas: png } });
  const next = two.capture(A, 'Draft', { text: 'newer proposal' });
  two.capture(B, 'Draft', { text: 'private B' });
  assert.notEqual(first.checkpointId, next.checkpointId); assert.equal(first.durable, true);
  assert.equal(one.capture(A, 'Draft', { text: 'older proposal', canvases: { writingCanvas: png } }).checkpointId, first.checkpointId);
  const reloaded = createDraftRecovery({ storage, gate });
  let result; await reloaded.withOwner(A, data => { result = data; });
  assert.equal(result.variants.length, 2); assert.ok(result.variants.every(item => item.ownerId === A));
  assert.deepEqual(new Set(result.variants.map(item => item.payload.text)), new Set(['older proposal', 'newer proposal']));
  assert.equal(storage.getItem('study_session'), 'unowned legacy bytes');
  gate.setOwner(B); await assert.rejects(reloaded.withOwner(A, () => assert.fail('A leaked')));
});

test('quota-held variants remain exportable in memory without overwriting durable or legacy records', async () => {
  const storage = storageFixture(), gate = verifiedGate();
  const recovery = createDraftRecovery({ storage, gate });
  recovery.capture(A, 'Draft', { text: 'durable' });
  const existing = [...storage.values.entries()];
  storage.setItem = () => { throw new Error('quota'); };
  const held = recovery.capture(A, 'Draft', { text: 'quota-held', canvases: { writingCanvas: png } });
  assert.equal(held.durable, false); assert.deepEqual([...storage.values.entries()], existing);
  let result; await recovery.withOwner(A, data => { result = data; });
  assert.equal(result.variants.length, 2);
  assert.equal(result.variants.find(item => item.checkpointId === held.checkpointId).payload.text, 'quota-held');
  gate.deny(); await assert.rejects(recovery.withOwner(A, () => assert.fail('unverified export')));
});

test('a verification boundary before recovery publication prevents stale review or export', async () => {
  const storage = storageFixture(), gate = verifiedGate(), recovery = createDraftRecovery({ storage, gate });
  recovery.capture(A, 'Draft', { text: 'private A' }); gate.deferAssertion();
  let displayed = false;
  const pending = recovery.withOwner(A, () => { displayed = true; });
  await Promise.resolve(); gate.setOwner(B); gate.finish();
  await assert.rejects(pending); assert.equal(displayed, false);
});

test('malformed and conflicting owner variants remain untouched and are not exposed', async () => {
  const storage = storageFixture(), gate = verifiedGate();
  const key = DRAFT_RECOVERY_PREFIX + A + ':' + crypto.randomUUID(); storage.setItem(key, '{unfinished');
  const otherKey = DRAFT_RECOVERY_PREFIX + A + ':' + crypto.randomUUID();
  storage.setItem(otherKey, JSON.stringify({ version: 1, ownerId: B, checkpointId: otherKey.split(':').at(-1), kind: 'Draft', capturedAt: 'now', payload: { text: 'B secret' } }));
  const before = [...storage.values.entries()];
  let result; await createDraftRecovery({ storage, gate }).withOwner(A, data => { result = data; });
  assert.equal(result.variants.length, 0); assert.equal(result.unreadable, 2);
  assert.deepEqual([...storage.values.entries()], before); assert.equal(JSON.stringify(result).includes('B secret'), false);
});

test('shipped recovery view escapes retained text, filters other owners and never embeds remote images', () => {
  const row = { checkpointId: crypto.randomUUID(), ownerId: A, kind: 'Draft', capturedAt: '2026-12-05', durable: true,
    payload: { formInputs: { note: '</textarea><script>unsafe</script>' }, canvases: { valid: png, remote: 'https://example.invalid/private.png' } } };
  const view = { ownerId: A, variants: [row, { ...row, ownerId: B, kind: 'B private title' }],
    receipts: [{ ownerId: A, target: 'A target', status: 'unconfirmed', payload: { value: 'A proposal' } },
      { ownerId: B, target: 'B private receipt', status: 'held', payload: {} }] };
  const html = renderRecovery({ user: { id: A }, recoveryView: view });
  assert.ok(html.includes('Export all retained work')); assert.ok(html.includes('A proposal'));
  assert.ok(html.includes(png)); assert.equal(html.includes('https://example.invalid'), false);
  assert.equal(html.includes('<script>unsafe'), false); assert.ok(html.includes('&lt;/textarea&gt;'));
  assert.equal(html.includes('B private'), false);
  assert.equal(renderRecovery({ user: { id: B }, recoveryView: view }), '');
});
