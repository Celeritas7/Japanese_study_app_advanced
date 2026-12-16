import { runVerifiedWrite, readPendingWrites, pendingScriptWordConflict } from './verified-write.mjs';

const clone = value => structuredClone(value);
const validId = value => (Number.isSafeInteger(value) && value > 0) || (typeof value === 'string' && value.length > 0);
const fail = message => { throw new Error(message); };
const fields = (row, names) => Object.fromEntries(names.filter(key => row[key] !== undefined).map(key => [key, row[key]]));
const SCRIPT_FIELDS = ['title', 'category', 'content', 'question'];

export function matchesWrittenRow(row, expected) {
  return !!row && typeof row === 'object' && Object.entries(expected).every(([key, value]) => {
    if (key.endsWith('_at') && typeof value === 'string') {
      const time = Date.parse(value);
      return Number.isFinite(time) && Date.parse(row[key]) === time;
    }
    return row[key] === value;
  });
}

function exactRows(data, expected, requireId = false) {
  if (!Array.isArray(data) || data.length !== expected.length) return false;
  if (requireId && (data.some(row => !validId(row?.id)) || new Set(data.map(row => row.id)).size !== data.length)) return false;
  const remaining = [...data];
  for (const wanted of expected) {
    const at = remaining.findIndex(row => matchesWrittenRow(row, wanted));
    if (at < 0) return false;
    remaining.splice(at, 1);
  }
  return remaining.length === 0;
}

// Each editor uses its existing Auth client and one original-owner operation.
// The shared durable journal never replays an unresolved target after reload.
export function createLinkedStudyWrites({ gate, storage, owner, notify = () => {} }) {
  const pending = new Map();
  let epoch = 0;
  const unsubscribe = gate.subscribe(() => { epoch++; });
  try { readPendingWrites(storage, pending); } catch { /* A later write fails closed and preserves corrupt bytes. */ }
  const stamp = () => ({ ownerId: owner(), epoch });
  const current = mark => !!mark?.ownerId && owner() === mark.ownerId && epoch === mark.epoch;
  async function write(target, payload, send, confirm, commit, conflictsWith) {
    const mark = stamp();
    try {
      return await runVerifiedWrite({ gate, storage, pending, ownerId: mark.ownerId, target,
        payload: clone(payload), send, confirm, conflictsWith,
        commit(result) {
          if (!current(mark)) fail('Account changed before confirmation');
          commit?.(result.data);
        }
      });
    } catch (error) {
      if (current(mark)) notify('Save is unconfirmed. Your original work is retained for review; it will not be sent again automatically.');
      throw error;
    }
  }
  async function script(db, ownerId, id, before) {
    if (!validId(id)) fail('An original script is required');
    const result = await db.from('japanese_scripts').select('*').eq('id', id).eq('user_id', ownerId);
    if (result.error) throw result.error;
    if (!exactRows(result.data, [{ id, user_id: ownerId }])) fail('The original script is unavailable');
    if (before && !matchesWrittenRow(result.data[0], fields(before, [...SCRIPT_FIELDS, 'updated_at'])))
      fail('The script changed. Review the original draft before saving.');
    return result.data[0];
  }
  const scriptRow = input => ({ title: input.title, category: input.category || 'general',
    content: input.content, question: input.question || null });
  return Object.freeze({ pending, stamp, current,
    async read(operation, commit) {
      const mark = stamp(); let lease;
      try {
        lease = await gate.begin();
        if (!mark.ownerId || lease.uid !== mark.ownerId) fail('Original account changed');
        const result = await operation(gate.scope(lease), lease.uid);
        if (result?.error) throw result.error;
        await gate.assert(lease);
        if (!current(mark)) fail('Original account changed');
        commit?.(result);
        return result;
      } finally { if (lease) gate.release(lease); }
    },
    createScript(input, commit) {
      const row = scriptRow(input);
      // Until an uncertain creation is reconciled, edits or switching between
      // single/bulk forms must not turn that same work into another POST.
      return write('script:create', { row },
        (db, uid) => db.from('japanese_scripts').insert({ user_id: uid, ...row }).select().single(),
        (data, uid) => validId(data?.id) && !Array.isArray(data) && matchesWrittenRow(data, { user_id: uid, ...row }), commit);
    },
    createScripts(inputs, originalText, commit) {
      const rows = inputs.map(scriptRow);
      if (!rows.length) fail('No scripts were selected');
      return write('script:create', { rows, originalText },
        (db, uid) => db.from('japanese_scripts').insert(rows.map(row => ({ user_id: uid, ...row }))).select(),
        (data, uid) => exactRows(data, rows.map(row => ({ user_id: uid, ...row })), true), commit);
    },
    updateScript(before, input, commit) {
      before = clone(before);
      const id = before?.id, patch = scriptRow(input), updated_at = new Date().toISOString();
      return write('script:' + id, { before, patch, updated_at }, async (db, uid) => {
        await script(db, uid, id, before);
        return db.from('japanese_scripts').update({ ...patch, updated_at }).eq('id', id).eq('user_id', uid).select().single();
      }, (data, uid) => !Array.isArray(data) && matchesWrittenRow(data, { id, user_id: uid, ...patch, updated_at }), commit);
    },
    deleteScript(before, commit) {
      before = clone(before);
      const id = before?.id;
      return write('script:' + id, { before, action: 'delete' }, async (db, uid) => {
        await script(db, uid, id, before);
        return db.from('japanese_scripts').delete().eq('id', id).eq('user_id', uid).select();
      }, (data, uid) => exactRows(data, [{ id, user_id: uid, ...fields(before || {}, SCRIPT_FIELDS) }]), commit);
    },
    createScriptWord(before, input, commit) {
      before = clone(before);
      const scriptId = before?.id;
      const word = { kanji: input.surface, hiragana: input.reading, meaning_en: input.meaning,
        jlpt_level: input.level || '', source: 'script_tap' };
      if (!validId(scriptId) || typeof word.kanji !== 'string' || !word.kanji ||
          typeof word.hiragana !== 'string' || typeof word.meaning_en !== 'string' ||
          (!word.hiragana && !word.meaning_en)) fail('An original script and vocabulary draft are required');
      const expectedExisting = { kanji: word.kanji };
      for (const key of ['hiragana', 'meaning_en', 'jlpt_level']) if (word[key]) expectedExisting[key] = word[key];
      const target = 'script-word:create';
      return write(target, { before, word }, async (db, uid, checkpoint) => {
        await script(db, uid, scriptId, before);
        const found = await db.from('japanese_unified_words').select('*').eq('kanji', word.kanji).limit(2);
        if (found.error) throw found.error;
        if (!Array.isArray(found.data) || found.data.length > 1) fail('Vocabulary identity needs review');
        const created = found.data.length === 0;
        const response = created
          ? await db.from('japanese_unified_words').insert(word).select().single()
          : { data: found.data[0], error: null };
        if (response.error) throw response.error;
        const confirmed = response.data;
        if (!validId(confirmed?.id) || Array.isArray(confirmed) ||
            !matchesWrittenRow(confirmed, created ? word : expectedExisting)) fail('Vocabulary acknowledgement needs review');
        await checkpoint('word', confirmed);
        readPendingWrites(storage, pending);
        if ([...pending.values()].some(entry => entry.ownerId === uid &&
            entry.target === 'script-word:' + scriptId + ':' + confirmed.id))
          fail('An earlier link needs review');
        // Recheck the original parent after the word acknowledgement.
        await script(db, uid, scriptId, before);
        const row = { script_id: scriptId, word_id: confirmed.id, surface_form: word.kanji };
        const link = await db.from('japanese_script_words').upsert(row, { onConflict: 'script_id,word_id' }).select();
        if (link.error) throw link.error;
        if (!exactRows(link.data, [row])) fail('Script-word link is unconfirmed');
        await checkpoint('link', link.data[0]);
        return { data: { word: confirmed, link: link.data[0], created }, error: null };
      }, data => validId(data?.word?.id) &&
        matchesWrittenRow(data.word, data.created ? word : expectedExisting) &&
        matchesWrittenRow(data.link, { script_id: scriptId, word_id: data.word.id, surface_form: word.kanji }), commit,
      prior => prior.target === 'ensure-word:' + word.kanji || prior.target === 'group-word:create' ||
        prior.target === 'script:' + scriptId || prior.target.startsWith('script-word:' + scriptId + ':'));
    },
    saveScriptWord(before, surface, wordId, commit) {
      before = clone(before);
      const scriptId = before?.id, row = { script_id: scriptId, word_id: wordId, surface_form: surface };
      if (!validId(wordId)) fail('An existing word is required');
      return write('script-word:' + scriptId + ':' + wordId, { before, row }, async (db, uid) => {
        await script(db, uid, scriptId);
        return db.from('japanese_script_words').upsert(row, { onConflict: 'script_id,word_id' }).select();
      }, data => exactRows(data, [row]), commit,
      prior => pendingScriptWordConflict(prior, { id: wordId, kanji: surface }) ||
        (prior.target === 'script-word:create' && prior.payload.before?.id === scriptId));
    },
    removeScriptWord(before, wordId, commit) {
      before = clone(before);
      const scriptId = before?.id, row = { script_id: scriptId, word_id: wordId };
      if (!validId(wordId)) fail('An existing word is required');
      return write('script-word:' + scriptId + ':' + wordId, { before, row, action: 'delete' }, async (db, uid) => {
        await script(db, uid, scriptId);
        return db.from('japanese_script_words').delete().eq('script_id', scriptId).eq('word_id', wordId).select();
      }, data => exactRows(data, [row]), commit,
      prior => pendingScriptWordConflict(prior, { id: wordId }) ||
        (prior.target === 'script-word:create' && prior.payload.before?.id === scriptId));
    },
    saveAnimeWord(input, commit) {
      const row = fields(input, ['surface_form', 'base_form', 'reading', 'pos', 'pos_detail', 'anime_source', 'episode']);
      row.created_at = new Date().toISOString();
      if (!row.base_form) fail('An original word is required');
      return write('anime-word:' + row.base_form, { row },
        (db, uid) => db.from('japanese_anime_words').upsert({ user_id: uid, ...row }, { onConflict: 'user_id,base_form' }).select(),
        (data, uid) => exactRows(data, [{ user_id: uid, ...row }]), commit);
    },
    removeAnimeWord(before, commit) {
      before = clone(before);
      if (before?.user_id !== owner()) fail('The original saved-word owner is required');
      const base = before?.base_form;
      if (!base) fail('An original saved word is required');
      return write('anime-word:' + base, { before, action: 'delete' },
        (db, uid) => db.from('japanese_anime_words').delete().eq('user_id', uid).eq('base_form', base).select(),
        (data, uid) => exactRows(data, [{ user_id: uid, base_form: base }]), commit);
    },
    close() { unsubscribe(); }
  });
}
