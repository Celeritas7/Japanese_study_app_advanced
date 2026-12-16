import { isLocalPNG } from './draft-recovery.mjs';
import { escapeHtml } from './utils.js';

export function renderRecovery(app) {
  const view = app.recoveryView;
  if (!view || !app.user?.id || view.ownerId !== app.user.id) return '';
  const variants = (view.variants || []).filter(item => item.ownerId === view.ownerId);
  const receipts = (view.receipts || []).filter(item => item.ownerId === view.ownerId);
  return `<div id="recoveryOverlay" class="fixed inset-0 z-[250] bg-black/70 flex items-center justify-center p-3">
    <section role="dialog" aria-modal="true" aria-labelledby="recoveryTitle" class="bg-slate-900 text-slate-200 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-auto p-5">
      <header class="flex justify-between items-center gap-4"><h2 id="recoveryTitle" class="text-lg font-bold">Retained work</h2><button id="closeRecoveryBtn" type="button" class="px-3 py-2">Close</button></header>
      <p class="text-sm text-slate-400 my-3">Review your retained text and handwriting. Exports stay on this device. Nothing here is uploaded, adopted by another account, or sent again automatically.</p>
      <button id="exportRecoveryBtn" type="button" class="px-4 py-2 bg-emerald-700 rounded-lg">Export all retained work</button>
      ${view.storageUnavailable || view.unreadable || view.receiptReadFailed ? '<p role="status" class="my-3 text-amber-200">Some browser records could not be read. Their bytes remain unchanged. Export the readable work and keep this tab open.</p>' : ''}
      ${variants.length ? variants.map(item => `<details class="my-3 border border-slate-700 rounded-xl p-3">
        <summary class="cursor-pointer">${escapeHtml(item.kind)} · ${escapeHtml(item.capturedAt)}${item.durable ? '' : ' · Keep this tab open'}</summary>
        <p class="text-xs text-slate-400 my-2">Original snapshot ${escapeHtml(item.checkpointId)}</p>
        ${Object.entries(item.payload.canvases || {}).filter(([, png]) => isLocalPNG(png)).map(([id, png]) => `<figure class="my-3"><img alt="Retained handwriting" class="max-w-full bg-white rounded" src="${escapeHtml(png)}"><figcaption><button type="button" data-export-recovery-ink="${escapeHtml(item.checkpointId)}" data-canvas-id="${escapeHtml(id)}" class="px-3 py-2 underline">Download this drawing</button></figcaption></figure>`).join('')}
        <label class="block text-sm my-2">Retained text and context (select to copy)<textarea readonly rows="8" class="block w-full bg-slate-800 text-slate-200 rounded p-2 mt-1">${escapeHtml(JSON.stringify({ ...item.payload, canvases: undefined }, null, 2))}</textarea></label>
      </details>`).join('') : '<p class="my-4 text-sm">No retained draft variants for this verified account.</p>'}
      <h3 class="font-bold mt-5">Unconfirmed saves (${receipts.length})</h3>
      <p class="text-sm text-slate-400 my-2">These attempts need comparison with saved data. A receipt is not proof that the server changed. Export preserves every proposal; this panel never retries or removes it.</p>
      ${receipts.map(item => `<details class="my-2 border border-amber-900 rounded p-3"><summary>${escapeHtml(item.target)} · ${escapeHtml(item.status)}</summary><textarea readonly rows="6" class="block w-full bg-slate-800 p-2 mt-2">${escapeHtml(JSON.stringify(item, null, 2))}</textarea></details>`).join('')}
    </section>
  </div>`;
}

export function downloadLocalFile(document, contents, filename, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename;
  try { anchor.click(); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
