import { getDocScheduleBlockPayload } from "./docScheduleTransfer.js";

export function scheduleSnapshot(block) {
  const value = getDocScheduleBlockPayload(block);
  return { ...value, content: String(value.content || ""), completed: !!value.completed, sequence: Number(value.sequence) || 0 };
}

const difference = (base, value) => Object.fromEntries(Object.keys(value).filter(key => value[key] !== base[key]).map(key => [key, value[key]]));

export function createScheduleRecovery({ scope, save, storage = () => localStorage, onChange = () => {}, onSaved = () => {}, delay = 500 }) {
  const prefix = `ma-schedule-draft:v1:${encodeURIComponent(String(scope).trim().toLowerCase())}:`;
  const writer = globalThis.crypto.randomUUID();
  const known = new Map();
  const active = new Map();
  const flights = new Map();
  const timers = new Map();
  let disposed = false;
  let storageError = false;
  const notify = () => { if (!disposed) onChange(); };

  function listStored() {
    const values = [];
    try {
      const target = storage();
      for (let i = 0; i < target.length; i++) {
        const key = target.key(i);
        if (!key?.startsWith(prefix)) continue;
        try {
          const raw = target.getItem(key);
          const draft = JSON.parse(raw);
          if (typeof draft.id === "string" && typeof draft.base?.content === "string" && typeof draft.value?.content === "string") values.push({ ...draft, key, raw });
        } catch { /* A malformed slot must not hide other drafts. */ }
      }
    } catch { storageError = true; }
    return values;
  }

  function persist(entry) {
    entry.updatedAt = Date.now();
    const raw = JSON.stringify({ id: entry.id, base: entry.base, value: entry.value, updatedAt: entry.updatedAt });
    try { storage().setItem(entry.key, raw); entry.raw = raw; entry.persisted = true; }
    catch { storageError = true; entry.persisted = false; }
  }

  function retire(snapshot) {
    if (!snapshot?.key || !snapshot.raw) return;
    try { if (storage().getItem(snapshot.key) === snapshot.raw) storage().removeItem(snapshot.key); }
    catch { storageError = true; }
  }

  function remember(items) {
    for (const item of items) {
      const id = String(item.id);
      const entry = active.get(id);
      if (entry) Object.assign(item, difference(entry.base, entry.value));
      else known.set(id, scheduleSnapshot(item));
    }
    return items;
  }

  function stage(id, input) {
    id = String(id);
    const base = known.get(id);
    if (!base && !active.has(id)) throw new Error("记录尚未加载，请重新打开日报后再编辑");
    const entry = active.get(id) || { id, base: { ...base }, value: { ...base }, version: 0, key: `${prefix}${encodeURIComponent(id)}:${writer}`, error: "", status: "pending" };
    entry.value = scheduleSnapshot({ ...entry.value, ...input });
    entry.version++;
    if (entry.status !== "conflict" && entry.status !== "missing") { entry.error = ""; entry.status = "pending"; }
    active.set(id, entry);
    persist(entry);
    notify();
    return entry;
  }

  function schedule(block) {
    const entry = stage(block.id, block);
    clearTimeout(timers.get(entry.id));
    if (["conflict", "missing"].includes(entry.status)) return;
    timers.set(entry.id, setTimeout(() => { timers.delete(entry.id); void flush(entry.id).catch(() => {}); }, delay));
  }

  function flush(id) {
    id = String(id);
    clearTimeout(timers.get(id)); timers.delete(id);
    if (flights.has(id)) return flights.get(id);
    const operation = (async () => {
      let result = { item: { id, ...known.get(id) } };
      while (active.has(id) && !disposed) {
        const entry = active.get(id);
        if (["conflict", "missing"].includes(entry.status)) throw new Error(entry.error);
        const sent = { ...entry.value };
        const sentVersion = entry.version;
        const changes = difference(entry.base, sent);
        const expected = Object.fromEntries(Object.keys(changes).map(key => [key, entry.base[key]]));
        const persistedSnapshot = { key: entry.key, raw: entry.raw };
        entry.status = "saving"; notify();
        try {
          result = Object.keys(changes).length ? await save(id, changes, expected) : { item: { id, ...entry.base } };
          const saved = scheduleSnapshot(result.item);
          // A response is only an acknowledgement of what this request actually sent.
          if (Object.keys(changes).some(key => saved[key] !== sent[key])) throw new Error("服务器返回内容与保存内容不一致，请重试");
          known.set(id, saved);
          if (entry.version === sentVersion) {
            retire(persistedSnapshot);
            retire(entry.source);
            active.delete(id);
          } else {
            const newerChanges = difference(sent, entry.value);
            entry.base = saved;
            entry.value = { ...saved, ...newerChanges };
            entry.status = "pending";
            persist(entry);
          }
          if (!disposed) onSaved({ ...result.item, ...(active.get(id)?.value || {}) });
          notify();
        } catch (error) {
          entry.status = error.status === 409 ? "conflict" : error.status === 404 ? "missing" : "error";
          entry.error = error.message || "保存失败，请重试";
          entry.current = error.data?.current;
          persist(entry); notify(); throw error;
        }
      }
      return result;
    })();
    flights.set(id, operation);
    operation.then(() => { flights.delete(id); notify(); }, () => { flights.delete(id); notify(); });
    return operation;
  }

  function list() {
    const entries = [...active.values()];
    const hidden = new Set(entries.flatMap(entry => [entry.key, entry.source?.key]));
    return [...entries, ...listStored().filter(entry => !hidden.has(entry.key)).map(entry => ({ ...entry, status: "recovered", persisted: true }))].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  function adopt(draft) {
    const existing = active.get(draft.id);
    if (existing) {
      if (existing.key !== draft.key) throw new Error("此行还有本页未保存编辑，请先处理，避免覆盖草稿");
      return existing;
    }
    known.set(draft.id, { ...draft.base });
    const entry = stage(draft.id, draft.value);
    entry.source = { key: draft.key, raw: draft.raw };
    // A recovered slot is retired only after its replacement is safely persisted.
    if (entry.persisted) retire(entry.source);
    return entry;
  }

  return {
    remember, schedule, list, timers,
    get storageError() { return storageError; },
    get saving() { return flights.size > 0; },
    async submit(id, value) { stage(id, value); return flush(id); },
    flush,
    async flushAll() {
      const results = await Promise.allSettled([...active.keys()].map(flush));
      const failed = results.find(result => result.status === "rejected");
      if (failed) throw failed.reason;
    },
    async retry(draft, replaceConflict = false) {
      const entry = adopt(draft);
      if (replaceConflict) {
        if (!entry.current) throw new Error("请先重试以读取最新的云端内容");
        const edits = difference(entry.base, entry.value);
        entry.base = scheduleSnapshot(entry.current);
        entry.value = { ...entry.base, ...edits };
        entry.version++;
      }
      entry.status = "pending"; entry.error = "";
      persist(entry);
      return flush(entry.id);
    },
    discard(draft) {
      if (flights.has(draft.id)) throw new Error("正在保存，请稍后处理");
      const entry = active.get(draft.id);
      if (entry?.key === draft.key) {
        clearTimeout(timers.get(draft.id)); timers.delete(draft.id);
        retire(entry); retire(entry.source); active.delete(draft.id);
        const restored = entry.current ? scheduleSnapshot(entry.current) : entry.base;
        known.set(draft.id, restored);
        if (!disposed) onSaved({ id: draft.id, ...restored });
      } else retire(draft);
      notify();
    },
    acknowledgeFields(id, fields) {
      id = String(id);
      if (known.has(id)) Object.assign(known.get(id), fields);
      const entry = active.get(id);
      if (entry) { Object.assign(entry.base, fields); Object.assign(entry.value, fields); persist(entry); }
    },
    async beforeDelete(id) {
      id = String(id); clearTimeout(timers.get(id)); timers.delete(id);
      try { await flights.get(id); } catch { /* Explicit deletion may discard a failed edit only after deletion succeeds. */ }
    },
    deleted(id) {
      id = String(id);
      const entry = active.get(id);
      if (entry) { retire(entry); retire(entry.source); active.delete(id); }
      known.delete(id); notify();
    },
    dispose() { disposed = true; timers.forEach(clearTimeout); timers.clear(); active.forEach(persist); }
  };
}
