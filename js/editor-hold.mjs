export const EDITOR_HOLD_MESSAGE = 'Content editing is paused while account checks are completed. Reading and study progress remain available. Your drafts stay in place.';
export const EDITOR_HOLD_SELECTORS = Object.freeze({
  main: '#submitAddWordBtn,#saveHintBtn,#submitNewSentenceBtn,#submitStoryAlertBtn,#submitWordAlertBtn,[data-save-tap-word],[data-rate-link],[data-link-sentence],[data-verify-sentence],[data-reject-sentence],[data-unverify-sentence],[data-add-tag],[data-remove-tag],[data-request-story]',
  manager: '#aiReviewBtn,#bulkSaveBtn,#storyImportBtn,#importReviewBtn,#animeImportBtn,#auditImportBtn,#incImportBtn,#wordFlagImportBtn,#saveGroupMetaBtn,#submitCreateGroup,#deleteGroupBtn,#deleteAllRejectedBtn,#verifyAcceptBtn,#verifyRejectBtn,#verifyDoLinkBtn,#addMemberBtn,[data-add-tag],[data-anime-dismiss],[data-anime-promote],[data-apply-ai],[data-audit-reassign],[data-baw-save],[data-clean-orphan],[data-clear-original],[data-confirm-rename],[data-create-story],[data-delete-dupe-sentence],[data-delete-sentence],[data-delete-word],[data-do-assign-group],[data-do-link-word],[data-import-story-group],[data-reassign-pick],[data-reject],[data-remove-member],[data-resolve-story],[data-resolve-word],[data-rm-tag],[data-save-incomplete],[data-save-story],[data-save-unified],[data-submit-new-group],[data-unlink-word],[data-unverify],[data-verify]',
  anime: '#applyCorrBtn,#kanaExcBtn,#removeWordBtn,#saveEditBtn,#saveFlagBtn,#saveMergeBtn,#saveSceneBtn,#saveSpkBtn,#saveWordBtn,#unflagBtn,[data-save-base]',
  script: '#bulkSaveBtn,#deleteScriptBtn,#popupRemoveBtn,#popupSaveBtn,#saveEditBtn,#saveSingleBtn,#addWordBtn',
  stories: '#applyAuditBtn,#applyPaste,#approveBtn,#rejectBtn,#rollbackBtn,#saveEdit,#saveGroup,[data-accept],[data-decline]'
});
export function holdEditorAction(notify) { notify?.(EDITOR_HOLD_MESSAGE); return false; }
export function installEditorHold(document, page) {
  const selectors = EDITOR_HOLD_SELECTORS[page];
  if (!selectors) throw new Error('Unknown editor entrypoint');
  const notice = document.createElement('aside');
  notice.setAttribute('role', 'status'); notice.dataset.ol3cEditorHold = page;
  notice.style.cssText = 'padding:10px 16px;background:#292524;color:#fef3c7;font:14px/1.5 system-ui;';
  notice.textContent = EDITOR_HOLD_MESSAGE;
  document.body.prepend(notice);
  const stop = event => {
    if (event.type !== 'submit' && !event.target.closest?.(selectors)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    notice.textContent = EDITOR_HOLD_MESSAGE;
  };
  // Capture before legacy handlers can set success UI, clear forms or dispatch.
  document.addEventListener('click', stop, true);
  document.addEventListener('submit', stop, true);
  return () => { document.removeEventListener('click', stop, true); document.removeEventListener('submit', stop, true); notice.remove(); };
}
