import { createDraftRecovery, isLocalPNG } from './draft-recovery.mjs';
import { readPendingWrites } from './verified-write.mjs';

export function mountLinkedRecovery({ document, gate, storage, getOwner, pending }) {
  const recovery = createDraftRecovery({ storage, gate });
  const host = document.createElement('aside');
  host.dataset.ol3cRecovery = 'linked';
  host.style.cssText = 'padding:10px 16px;background:#171d29;color:#f4f4f5;font:14px/1.5 system-ui';
  const open = document.createElement('button'); open.type = 'button'; open.textContent = 'Retained work';
  const message = document.createElement('span'); message.style.marginLeft = '12px';
  const panel = document.createElement('div'); panel.hidden = true;
  host.append(open, message, panel); document.body.prepend(host);
  let panelOwner = null, reviewSerial = 0;
  const clear = () => { reviewSerial++; panelOwner = null; panel.hidden = true; panel.replaceChildren(); message.textContent = ''; };
  const unsubscribe = gate.subscribe(clear);
  function receiptSnapshot(ownerId) {
    let unavailable = false;
    try { readPendingWrites(storage, pending); } catch { unavailable = true; }
    return { pending: [...pending.values()].filter(row => row.ownerId === ownerId).map(row => structuredClone(row)),
      receiptStorageUnavailable: unavailable };
  }
  async function review(consume) {
    const ownerId = getOwner(), serial = ++reviewSerial;
    if (!ownerId) { message.textContent = 'Verify the original account to review its retained work.'; return; }
    try {
      await recovery.withOwner(ownerId, snapshot => {
        if (getOwner() !== ownerId || serial !== reviewSerial) return;
        consume({ ...snapshot, ...receiptSnapshot(ownerId) });
      });
    } catch { if (serial === reviewSerial && getOwner() === ownerId) { clear(); message.textContent = 'Verify the original account before reviewing retained work.'; } }
  }
  function show(snapshot) {
    panelOwner = snapshot.ownerId; panel.replaceChildren(); panel.hidden = false;
    const title = document.createElement('p');
    title.textContent = snapshot.variants.length + ' retained draft copies; ' + snapshot.pending.length +
      ' unresolved save receipts. Review or export these copies before manually reconciling a save.';
    panel.append(title);
    if (snapshot.storageUnavailable || snapshot.receiptStorageUnavailable || snapshot.unreadable) {
      const warning = document.createElement('p');
      warning.textContent = 'Some saved recovery data could not be read. Existing bytes are preserved. Keep this tab open and export the available copies.';
      panel.append(warning);
    }
    const choose = document.createElement('select'); choose.setAttribute('aria-label', 'Retained draft copy');
    const detail = document.createElement('pre'); detail.style.cssText = 'white-space:pre-wrap;max-height:45vh;overflow:auto';
    for (const [index, entry] of snapshot.variants.entries()) {
      const option = document.createElement('option'); option.value = String(index);
      option.textContent = entry.kind + ' — ' + entry.capturedAt + (entry.durable ? '' : ' (open tab only)');
      choose.append(option);
    }
    const display = () => {
      if (getOwner() !== panelOwner || panelOwner !== snapshot.ownerId) return;
      const row = snapshot.variants[Number(choose.value || 0)];
      detail.textContent = row ? JSON.stringify(row.payload, (_key, value) => isLocalPNG(value) ? '[Handwriting PNG is included in the export]' : value, 2) : 'No retained draft copies for this account.';
    };
    choose.addEventListener('change', display); panel.append(choose, detail); display();
    const exportButton = document.createElement('button'); exportButton.type = 'button'; exportButton.textContent = 'Export my retained work';
    exportButton.addEventListener('click', () => review(fresh => {
      const blob = new Blob([JSON.stringify({ version: 1, ...fresh }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob), link = document.createElement('a');
      link.href = url; link.download = 'japanese-retained-work.json'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    }));
    const close = document.createElement('button'); close.type = 'button'; close.textContent = 'Close';
    close.addEventListener('click', clear); panel.append(exportButton, close);
  }
  open.addEventListener('click', () => review(show));
  return Object.freeze({
    capture(ownerId, kind, payload) {
      if (!ownerId) return null;
      const result = recovery.capture(ownerId, kind, payload);
      if (!result.durable && getOwner() === ownerId)
        message.textContent = 'Recovery storage is unavailable. Keep this tab open and export your retained work.';
      return result;
    },
    clear,
    close() { unsubscribe(); clear(); host.remove(); }
  });
}
