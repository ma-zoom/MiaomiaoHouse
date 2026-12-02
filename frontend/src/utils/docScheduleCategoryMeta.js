import { categoryMetaKey, customCategoryLabel, validCategoryState } from "../../../shared/docScheduleCategory.mjs";

export function createCategoryMetaController({ scope, save, storage = () => localStorage, onChange = () => {} }) {
  const prefix = `ma-category-stage:v1:${encodeURIComponent(String(scope).toLowerCase())}:`;
  const known = new Map();
  const drafts = new Map();
  const flights = new Map();
  const writer = globalThis.crypto.randomUUID();
  const writes = new Map();
  let writeVersion = 0;
  let storageError = false;
  try {
    const target = storage();
    for (let i = 0; i < target.length; i++) {
      const key = target.key(i);
      if (!key?.startsWith(prefix)) continue;
      try {
        const entry = JSON.parse(target.getItem(key));
        if (validCategoryState(entry.value) && typeof entry.value.schedule_date === "string"
          && typeof entry.value.parent_category === "string" && typeof entry.value.category === "string"
          && Number.isInteger(entry.value.expected_revision)) {
          const logicalKey = categoryMetaKey(entry.value);
          if (!drafts.has(logicalKey) || (entry.updatedAt || 0) >= (drafts.get(logicalKey).updatedAt || 0)) drafts.set(logicalKey,
            { ...entry, source: { key, raw: target.getItem(key) }, slot: null, raw: null, error: "发现未保存的分类标签，请重试或查看处理", status: "recovered" });
        }
      } catch { /* Ignore malformed slots without affecting other categories. */ }
    }
  } catch { storageError = true; }
  function persist(key, entry) {
    entry.updatedAt = Date.now();
    entry.slot ||= `${prefix}${encodeURIComponent(key)}:${writer}`;
    const raw = JSON.stringify({ value: entry.value, updatedAt: entry.updatedAt });
    try { storage().setItem(entry.slot, raw); entry.raw = raw; }
    catch { storageError = true; }
  }
  function discard(key) {
    const entry = drafts.get(key);
    if (entry?.current !== undefined) {
      if (entry.current) known.set(key, entry.current);
      else known.delete(key);
    }
    try {
      const target = storage();
      if (entry?.slot && target.getItem(entry.slot) === entry.raw) target.removeItem(entry.slot);
      if (entry?.source && target.getItem(entry.source.key) === entry.source.raw) target.removeItem(entry.source.key);
    }
    catch { storageError = true; throw new Error("无法清除本机标签草稿，请检查浏览器存储后重试"); }
    drafts.delete(key); onChange();
  }
  async function submit(value, { replace = false } = {}) {
    const key = categoryMetaKey(value);
    if (flights.has(key)) return flights.get(key);
    const previous = drafts.get(key);
    if (previous?.status === "conflict" && !replace) throw new Error(previous.error);
    const expected = replace ? previous?.current?.revision || 0 : previous?.value.expected_revision ?? known.get(key)?.revision ?? 0;
    const entry = { value: { ...value, expected_revision: expected }, source: previous?.source,
      slot: previous?.slot, status: "saving", error: "" };
    drafts.set(key, entry); persist(key, entry); onChange();
    const flight = (async () => {
      try {
        const response = await save(entry.value);
        if (!response.item || response.item.stage !== entry.value.stage || response.item.development_progress !== entry.value.development_progress
          || customCategoryLabel(response.item) !== customCategoryLabel(entry.value)) throw new Error("服务器返回的标签与本次保存不一致，请重试");
        known.set(key, response.item);
        writes.set(key, ++writeVersion);
        discard(key);
        return response.item;
      } catch (error) {
        entry.error = error.message || "分类标签保存失败，请重试";
        entry.status = error.status === 409 ? "conflict" : "error";
        if (error.status === 409) entry.current = error.data?.current || null;
        persist(key, entry); onChange(); throw error;
      } finally { flights.delete(key); onChange(); }
    })();
    flights.set(key, flight);
    return flight;
  }
  return {
    remember(items, start, end, watermark = Infinity) {
      for (const [key, value] of known) if ((!start || value.schedule_date >= start) && (!end || value.schedule_date <= end)
        && (writes.get(key) || 0) <= watermark) known.delete(key);
      for (const item of items) {
        const key = categoryMetaKey(item);
        if ((writes.get(key) || 0) <= watermark) known.set(key, item);
      }
      onChange();
    },
    watermark: () => writeVersion,
    get: (value) => drafts.get(categoryMetaKey(value))?.value || known.get(categoryMetaKey(value)) || null,
    draft: (value) => drafts.get(categoryMetaKey(value)),
    busy: (value) => flights.has(categoryMetaKey(value)),
    list: () => [...drafts.values()],
    items: () => [...known.values()],
    get storageError() { return storageError; },
    submit, discard,
    async flush() {
      for (const entry of [...drafts.values()]) await submit(entry.value);
      await Promise.all([...flights.values()]);
    }
  };
}
