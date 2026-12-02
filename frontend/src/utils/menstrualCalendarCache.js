import { monthRange, shiftMonth } from "./menstrualDate.js";

// Instance-local only: callers clear this when the account or its records change.
export function createMenstrualCalendarCache(fetchRange, { now = Date.now, ttl = 60000, limit = 6 } = {}) {
  let generation = 0;
  const ready = [];
  const pending = new Set();
  const contains = (entry, range) => entry.from <= range.from && entry.to >= range.to;
  function peek(month) {
    const range = monthRange(month);
    if (!range) return null;
    const index = ready.findIndex(entry => entry.expires > now() && contains(entry, range));
    if (index < 0) return null;
    const [entry] = ready.splice(index, 1);
    ready.unshift(entry);
    return entry.data;
  }
  async function get(month) {
    const range = monthRange(month);
    if (!range) throw new Error("无效月份");
    const cached = peek(month);
    if (cached) return cached;
    const active = [...pending].find(entry => contains(entry, range));
    if (active) return active.promise;
    const from = monthRange(month === "1900-01" ? month : shiftMonth(month, -1)).from;
    const to = monthRange(month === "9999-12" ? month : shiftMonth(month, 1)).to;
    const version = generation;
    const entry = { from, to };
    entry.promise = Promise.resolve().then(() => fetchRange({ from, to })).then(data => {
      if (version === generation) {
        ready.unshift({ from, to, data, expires: now() + ttl });
        ready.splice(limit);
      }
      return data;
    }).finally(() => pending.delete(entry));
    pending.add(entry);
    return entry.promise;
  }
  return { peek, get, clear() { generation++; ready.length = 0; pending.clear(); } };
}
