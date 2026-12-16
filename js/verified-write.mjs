// One durable record per attempt. Never infer ownership of old storage or replay
// an uncertain write; a receipt is removed only after semantic acknowledgement.
export const PENDING_WRITE_PREFIX = 'ol3c:japanese-study:pending-write:v1:';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const statuses = new Set(['pending', 'held', 'unconfirmed']);

export function readPendingWrites(storage, pending = new Map()) {
  if (!storage) throw new Error('Local retention is unavailable');
  const keys = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(PENDING_WRITE_PREFIX)) keys.push(key);
  }
  for (const key of keys) {
    const raw = storage.getItem(key);
    if (raw === null) continue;
    const entry = JSON.parse(raw);
    if (!entry || !UUID.test(entry.operationId) || !UUID.test(entry.ownerId) ||
        key !== PENDING_WRITE_PREFIX + entry.operationId || typeof entry.target !== 'string' ||
        !entry.target || !entry.payload || typeof entry.payload !== 'object' ||
        Array.isArray(entry.payload) || !statuses.has(entry.status)) {
      throw new Error('An existing pending receipt needs review');
    }
    // In-memory work can contain a newer value after a failed storage write.
    if (!pending.has(entry.operationId)) pending.set(entry.operationId, entry);
  }
  return pending;
}

function retain(storage, entry) {
  storage.setItem(PENDING_WRITE_PREFIX + entry.operationId, JSON.stringify(entry));
}

// A partially acknowledged shared-word creation must not escape its parent
// by changing the word's text, reopening a known-word form or navigating.
export function pendingScriptWordConflict(entry, word) {
  if (entry.target !== 'script-word:create') return false;
  const prior = entry.payload?.word;
  const confirmed = entry.checkpoints?.word;
  if (!word || !prior?.kanji || !confirmed?.id) return true;
  return prior.kanji === word.kanji || confirmed.id === word.id;
}

export function confirmsRows(data, expected, { single = false, requireId = false } = {}) {
  if (single && (Array.isArray(data) || !data || typeof data !== 'object')) return false;
  const rows = single ? [data] : data;
  if (!Array.isArray(rows) || rows.length !== 1) return false;
  return rows.every(row => row && typeof row === 'object' &&
    (!requireId || (typeof row.id === 'string' && row.id.length > 0) ||
      (Number.isSafeInteger(row.id) && row.id > 0)) &&
    Object.entries(expected).every(([key, value]) => row[key] === value));
}

export async function runVerifiedWrite({ gate, ownerId, pending, storage, target, payload, send, commit, confirm, conflictsWith }) {
  const entry = { operationId: crypto.randomUUID(), ownerId, target,
    payload: structuredClone(payload), status: 'pending' };
  pending.set(entry.operationId, entry);
  let lease, durable = false;
  try {
    if (!UUID.test(entry.operationId) || !UUID.test(ownerId || '')) throw new Error('A fresh operation and approved original owner are required');
    // Retain this independent proposal even when an older receipt is corrupt.
    // A quota failure leaves it in memory and still prevents every dispatch.
    retain(storage, entry);
    durable = true;
    // Refresh before every attempt, including after reload or another tab's work.
    // Corrupt or unavailable new-format storage holds dispatch without deleting it.
    readPendingWrites(storage, pending);
    if (conflictsWith !== undefined && typeof conflictsWith !== 'function') throw new Error('Invalid pending-operation family');
    // Families only add same-owner conflicts; callers can recognize historical
    // create targets without replacing exact-target holds or rewriting receipts.
    const earlier = [...pending.values()].some(value => value.operationId !== entry.operationId &&
      value.ownerId === ownerId && (value.target === target || conflictsWith?.(value) === true));
    if (earlier) { entry.status = 'held'; retain(storage, entry); }
    if (earlier) throw new Error('An earlier change needs confirmation before this target can be saved again.');
    lease = await gate.begin();
    if (lease.uid !== ownerId) throw new Error('Account changed before saving');
    const checkpoint = async (stage, value) => {
      if (typeof stage !== 'string' || !/^[a-z][a-z0-9-]*$/.test(stage) ||
          Object.hasOwn(entry.checkpoints || {}, stage))
        throw new Error('Invalid or repeated acknowledgement stage');
      // Preserve the original payload. A stage must be durably retained before
      // its caller can dispatch any later step under this same verified lease.
      await gate.assert(lease);
      entry.checkpoints = { ...entry.checkpoints, [stage]: structuredClone(value) };
      retain(storage, entry);
    };
    const result = await send(gate.scope(lease), lease.uid, checkpoint);
    if (result?.error) throw result.error;
    if (typeof confirm !== 'function' || confirm(result?.data, lease.uid, entry.payload) !== true)
      throw new Error('The server did not confirm the intended owner, target and value');
    await gate.assert(lease);
    storage.removeItem(PENDING_WRITE_PREFIX + entry.operationId);
    pending.delete(entry.operationId);
    commit?.(result);
    return result;
  } catch (error) {
    if (entry.status !== 'held') entry.status = 'unconfirmed';
    pending.set(entry.operationId, entry);
    if (durable) {
      // The pre-dispatch record remains even if a later quota/security error
      // prevents updating its status. Reload still holds the unresolved target.
      try { retain(storage, entry); } catch { /* retained in memory and original durable record */ }
    }
    throw error;
  } finally { if (lease) gate.release(lease); }
}
