import { isSpreadsheet, normalizeSpreadsheet, spreadsheetPlainText } from "../../../shared/noteSpreadsheet.mjs";

export const emptyNoteDocument = () => ({ type: "doc", content: [{ type: "paragraph" }] });
export function notePlainText(node) {
  if (isSpreadsheet(node)) return spreadsheetPlainText(node);
  if (node?.type === "text") return node.text || "";
  if (node?.type === "hardBreak") return "\n";
  const value = (node?.content || []).map(notePlainText).join("");
  return ["paragraph", "heading"].includes(node?.type) ? `${value}\n` : value;
}
export function stableNoteValue(value) {
  if (Array.isArray(value)) return `[${value.map(stableNoteValue).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableNoteValue(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}
function cleanDocument(value) {
  if (Array.isArray(value)) return value.map(cleanDocument);
  if (!value || typeof value !== "object") return value;
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    if (item == null) continue;
    let cleaned = cleanDocument(item);
    if (key === "attrs") {
      const allowed = { heading: ["level"], orderedList: ["start"], textStyle: ["color"] }[value.type] || [];
      cleaned = Object.fromEntries(Object.entries(cleaned).filter(([name]) => allowed.includes(name)));
      if (typeof cleaned.color === "string") {
        if (/^#[\da-f]{3}$/i.test(cleaned.color)) cleaned.color = `#${[...cleaned.color.slice(1)].map(c => c + c).join("")}`;
        if (!/^(#[\da-f]{6}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))$/i.test(cleaned.color)) delete cleaned.color;
      }
    }
    if (key === "attrs" && !Object.keys(cleaned).length) continue;
    result[key] = cleaned;
  }
  return result;
}
export function notePayload(note) {
  let content;
  if (isSpreadsheet(note.content)) {
    // Even an oversized/invalid edit must remain recoverable in the local draft.
    try { content = normalizeSpreadsheet(note.content); }
    catch { content = JSON.parse(JSON.stringify(note.content)); }
  } else content = cleanDocument(note.content);
  return { title: note.title.trim(), content, isPinned: note.isPinned };
}
export function sameNote(a, b) { return stableNoteValue(notePayload(a)) === stableNoteValue(notePayload(b)); }

export function resolveNoteDraft(record, draft) {
  if (!draft || sameNote(record, draft)) return { ...record, dirty: false, conflict: false };
  return { ...record, ...notePayload(draft), revision: draft.revision, dirty: true,
    conflict: !!record.deletedAt || draft.revision !== record.revision };
}

export function resolveUnavailableNoteDraft(draft, status) {
  const missing = status === 404 && draft.revision > 0;
  return { ...draft, deletedAt: null, dirty: true, conflict: missing,
    error: missing ? "服务器上的笔记已不存在，当前草稿可另存副本。" : "暂时无法读取服务器，已打开本机草稿，联网后可重试保存。" };
}

export function noteSizeError(content) {
  if (isSpreadsheet(content)) {
    try { normalizeSpreadsheet(content); return ""; }
    catch (error) { return error.message; }
  }
  if (notePlainText(content).trimEnd().length > 100000) return "正文超过 10 万字符，请删减内容或拆分为多篇笔记。";
  if (new TextEncoder().encode(JSON.stringify(content)).length > 800000) return "笔记格式数据过大，请清除部分格式或拆分笔记。";
  return "";
}

export function createNoteDraftStorage(userId, storage = () => window.localStorage) {
  if (!Number.isSafeInteger(Number(userId)) || Number(userId) < 1) throw new Error("记事本需要有效用户。");
  const prefix = `ma-note-draft:v1:${userId}:`;
  // Each editor instance owns its draft slot; two tabs cannot overwrite each other's unsynced text.
  const writerId = globalThis.crypto.randomUUID();
  const readAll = () => {
    const result = [];
    const target = storage();
    for (let index = 0; index < target.length; index++) {
      const key = target.key(index);
      if (!key?.startsWith(prefix)) continue;
      try {
        const value = JSON.parse(target.getItem(key));
        if (typeof value?.id === "string" && typeof value.title === "string" && (value.content?.type === "doc" || isSpreadsheet(value.content)) && Number.isSafeInteger(value.revision) && value.revision >= 0) result.push({ ...value, draftKey: key });
      } catch { /* One damaged draft does not prevent recovery of other drafts. */ }
    }
    return result.sort((a, b) => (b.draftAt || "").localeCompare(a.draftAt || ""));
  };
  return {
    write(note) {
      try { storage().setItem(`${prefix}${note.id}:${writerId}`, JSON.stringify(note)); return true; } catch { return false; }
    },
    retire(snapshot) {
      if (!snapshot?.draftKey || snapshot.draftKey === `${prefix}${snapshot.id}:${writerId}`) return true;
      try {
        const current = readAll().find(draft => draft.draftKey === snapshot.draftKey);
        // Only retire the exact recovered snapshot; another tab may have written newer text meanwhile.
        if (current && current.revision === snapshot.revision && current.draftAt === snapshot.draftAt && sameNote(current, snapshot)) storage().removeItem(snapshot.draftKey);
        return true;
      } catch { return false; }
    },
    remove(id, expected) {
      try {
        for (const draft of readAll()) {
          if (draft.id === id && (!expected || sameNote(draft, expected))) storage().removeItem(draft.draftKey);
        }
        return true;
      } catch { return false; }
    },
    read(id, draftKey) {
      try { return readAll().find(draft => draft.id === id && (!draftKey || draft.draftKey === draftKey)) || null; } catch { return null; }
    },
    list() {
      try { return readAll(); } catch { return []; }
    }
  };
}

// Exactly one request in flight. Edits made during a request remain dirty after its acknowledgement.
export function createNoteSaveSession({ state, api, drafts, recoveredDraft = null, onSaved = () => {}, delay = 800 }) {
  let generation = 0;
  let timer;
  let inFlight;
  let disposed = false;
  let composing = false;
  function persist() {
    if (!state.dirty) return true;
    state.persisted = drafts.write({ id: state.id, ...notePayload(state), revision: state.revision, draftAt: new Date().toISOString() });
    if (state.persisted && recoveredDraft && drafts.retire(recoveredDraft)) recoveredDraft = null;
    return state.persisted;
  }
  function schedule() {
    clearTimeout(timer);
    if (!disposed && !composing && !state.conflict) timer = setTimeout(() => void flush(), delay);
  }
  function changed() {
    generation++;
    state.dirty = true;
    state.error = "";
    persist();
    schedule();
  }
  async function saveLoop() {
    while (state.dirty && !state.conflict && !disposed && !composing) {
      const sentGeneration = generation;
      const input = JSON.parse(JSON.stringify(notePayload(state)));
      const revision = state.revision;
      state.saving = true;
      state.error = "";
      try {
        const sizeError = noteSizeError(input.content);
        if (sizeError) { state.error = sizeError; persist(); break; }
        const result = revision === 0 ? await api.create({ id: state.id, ...input }) : await api.update(state.id, { ...input, revision });
        // A delayed create response may refer to an already edited record; never silently accept it.
        if (!sameNote(result, input)) {
          state.conflict = true;
          state.error = "服务器内容已变化，请选择如何处理草稿。";
          persist();
          break;
        }
        state.revision = result.revision;
        state.updatedAt = result.updatedAt;
        state.dirty = sentGeneration !== generation;
        if (state.dirty) persist();
        else { state.persisted = false; drafts.remove(state.id, input); }
        onSaved(result);
      } catch (error) {
        state.conflict = [409, 404].includes(error.status);
        state.error = error.message || "保存失败，请重试。";
        persist();
        break;
      } finally { state.saving = false; }
    }
    return !state.dirty;
  }
  function flush() {
    clearTimeout(timer);
    if (inFlight) return inFlight;
    if (disposed || composing || state.conflict || !state.dirty) return Promise.resolve(!state.dirty);
    inFlight = saveLoop().finally(() => { inFlight = undefined; });
    return inFlight;
  }
  return { changed, persist, flush,
    setComposing(value) { composing = value; if (!value && state.dirty) schedule(); },
    dispose() { persist(); disposed = true; clearTimeout(timer); },
    canLeave() { return !state.dirty || persist(); }
  };
}
