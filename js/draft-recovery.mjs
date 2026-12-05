// Local recovery is distinct from a confirmed server write. Each variant keeps
// the original verified owner; reading/exporting it requires fresh verification.
export const DRAFT_RECOVERY_PREFIX = 'ol3c:japanese-study:draft:v1:';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isLocalPNG = value => typeof value === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(value);

export function createDraftRecovery({ storage, gate, prefix = DRAFT_RECOVERY_PREFIX }) {
  if (!gate?.begin || !gate?.assert || !gate?.release || typeof prefix !== 'string' || !prefix)
    throw new Error('Recovery configuration is required');
  const memory = new Map(), lastVariant = new Map();
  const keyOf = entry => prefix + entry.ownerId + ':' + entry.checkpointId;
  function persist(entry) {
    const key = keyOf(entry), raw = JSON.stringify(entry);
    try {
      if (!storage) throw new Error('Local storage unavailable');
      const old = storage.getItem(key);
      if (old !== null && old !== raw) throw new Error('An existing recovery variant must be retained');
      storage.setItem(key, raw);
      return true;
    } catch { return false; }
  }
  function capture(ownerId, kind, payload) {
    if (!UUID.test(ownerId || '') || typeof kind !== 'string' || !kind)
      throw new Error('An original verified owner is required for a new recovery variant');
    // JSON serialization also gives snapshots independent of live mutable forms.
    const serialized = JSON.stringify(payload);
    if (!serialized || !payload || typeof payload !== 'object' || Array.isArray(payload))
      throw new Error('Recovery payload must be an object');
    const fingerprint = ownerId + '\n' + kind + '\n' + serialized;
    const prior = lastVariant.get(ownerId + '\n' + kind);
    if (prior?.fingerprint === fingerprint) {
      if (!prior.item.durable) prior.item.durable = persist(prior.item.entry);
      return { checkpointId: prior.item.entry.checkpointId, durable: prior.item.durable };
    }
    const entry = { version: 1, checkpointId: crypto.randomUUID(), ownerId, kind,
      capturedAt: new Date().toISOString(), payload: JSON.parse(serialized) };
    const item = { entry, durable: false };
    memory.set(entry.checkpointId, item);
    lastVariant.set(ownerId + '\n' + kind, { fingerprint, item });
    item.durable = persist(entry);
    return { checkpointId: entry.checkpointId, durable: item.durable };
  }
  function collect(ownerId) {
    const selected = new Map(); let unreadable = 0, storageUnavailable = false;
    try {
      if (!storage) throw new Error('Local storage unavailable');
      const ownerPrefix = prefix + ownerId + ':';
      const keys = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i); if (key?.startsWith(ownerPrefix)) keys.push(key);
      }
      for (const key of keys) {
        try {
          const raw = storage.getItem(key); if (raw === null) continue;
          const entry = JSON.parse(raw);
          if (entry?.version !== 1 || entry.ownerId !== ownerId || !UUID.test(entry.checkpointId || '') ||
              key !== keyOf(entry) || typeof entry.kind !== 'string' || typeof entry.capturedAt !== 'string' ||
              !entry.payload || typeof entry.payload !== 'object' || Array.isArray(entry.payload)) throw new Error('Invalid variant');
          selected.set(entry.checkpointId, { ...entry, durable: true });
        } catch { unreadable++; }
      }
    } catch { storageUnavailable = true; }
    for (const { entry, durable } of memory.values()) {
      if (entry.ownerId === ownerId) selected.set(entry.checkpointId, { ...entry, durable });
    }
    return { ownerId, variants: [...selected.values()].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt)),
      unreadable, storageUnavailable };
  }
  async function withOwner(ownerId, consume) {
    if (!UUID.test(ownerId || '') || typeof consume !== 'function') throw new Error('Verify the original account to review local work');
    let lease;
    try {
      lease = await gate.begin();
      if (lease.uid !== ownerId) throw new Error('The original account is required');
      const result = collect(ownerId);
      await gate.assert(lease);
      // Keep publication/download in this continuation. Consumers must not defer
      // it past another await or return private results to a later identity.
      return consume(structuredClone(result));
    } finally { if (lease) gate.release(lease); }
  }
  return Object.freeze({ capture, withOwner });
}

// Only local PNG data is accepted in recovery previews and downloads.
export function canvasPNG(document, id, cachedImageData = null) {
  let canvas = document.getElementById(id);
  if (!canvas && cachedImageData?.width && cachedImageData?.height) {
    canvas = document.createElement('canvas');
    canvas.width = cachedImageData.width; canvas.height = cachedImageData.height;
    canvas.getContext('2d').putImageData(cachedImageData, 0, 0);
  }
  if (!canvas) return null;
  const png = canvas.toDataURL('image/png');
  if (!isLocalPNG(png)) throw new Error('The drawing could not be retained');
  return png;
}
