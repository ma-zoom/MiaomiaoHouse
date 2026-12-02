import { createHash, randomUUID } from "node:crypto";

export const MENSTRUAL_MENU_KEY = "menstrual-cycle";
export const FLOW_VALUES = ["none", "spotting", "light", "medium", "heavy"];
export const PAIN_VALUES = ["none", "mild", "moderate", "severe"];
export const SYMPTOM_VALUES = ["cramps", "headache", "backache", "bloating", "fatigue", "breast_tenderness", "acne", "nausea"];
export const MOOD_VALUES = ["calm", "happy", "sensitive", "irritable", "low", "anxious"];
const DAY_MS = 86400000;
const DEFAULT_PERIOD_DAYS = 7;
const DEFAULT_CYCLE_DAYS = 28;

export function cycleError(message, status = 400, code = "invalid_input", field = null) {
  return Object.assign(new Error(message), { status, code, field });
}
export function dateNumber(value, field = "date") {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw cycleError("请输入有效日期。", 400, "invalid_date", field);
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || y > 9999 || date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    throw cycleError("日期不存在或不在支持范围内。", 400, "invalid_date", field);
  }
  return date.getTime() / DAY_MS;
}
export const dateDifference = (end, start) => dateNumber(end) - dateNumber(start);
export const addDateDays = (date, days) => new Date((dateNumber(date) + days) * DAY_MS).toISOString().slice(0, 10);
export function todayInZone(now, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type) => parts.find((item) => item.type === type).value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
export function defaultCycleProfile() {
  return { enabled: false, timeZone: "Asia/Shanghai", predictionEnabled: true, predictionPaused: false,
    predictionHistoryFrom: null, manualCycleDays: null, version: 0, dataGeneration: 0 };
}
function fields(input, allowed) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw cycleError("请求内容不正确。");
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw cycleError("请求包含不支持的字段。");
}
function integer(value, min, max, field) {
  if (!Number.isInteger(value) || value < min || value > max) throw cycleError("请输入有效的整数。", 400, "invalid_input", field);
  return value;
}
function bool(value, field) {
  if (typeof value !== "boolean") throw cycleError("开关值不正确。", 400, "invalid_input", field);
  return value;
}
function actualDate(value, today, field) {
  dateNumber(value, field);
  if (value > today) throw cycleError("实际记录不能晚于今天。", 400, "future_date", field);
  return value;
}
function versionMatches(actual, requested) {
  if (!Number.isInteger(requested) || actual !== requested) throw cycleError("此记录已更新，请刷新后核对再保存。", 409, "version_conflict");
}
function generationMatches(profile, requested) {
  if (!Number.isInteger(requested) || requested !== profile.dataGeneration) throw cycleError("数据已被清除或重新启用，请刷新页面。", 409, "generation_conflict");
}
function assertEnabled(profile, input) {
  generationMatches(profile, input.dataGeneration);
  if (!profile.enabled) throw cycleError("请先启用经期记录。", 409, "not_enabled");
}
function findRecord(items, id) {
  const record = items.find((item) => item.id === id);
  if (!record) throw cycleError("记录不存在。", 404, "not_found");
  return record;
}
function validatePeriods(periods) {
  const sorted = [...periods].sort((a, b) => a.startDate.localeCompare(b.startDate));
  let open = false;
  for (let i = 0; i < sorted.length; i++) {
    const period = sorted[i];
    const next = sorted[i + 1];
    if (next && (next.startDate === period.startDate || (period.endDate && period.endDate >= next.startDate))) {
      throw cycleError("日期与另一条经期记录重叠，请核对起止日期。", 409, "period_overlap", "startDate");
    }
    if (period.endState === "ongoing") {
      if (open || next) throw cycleError("请先补全上次结束日期，或将其标记为结束日不详。", 409, "open_period_conflict", "endState");
      open = true;
    }
  }
}
function normalizePeriod(input, current, today) {
  const startDate = actualDate(input.startDate ?? current?.startDate, today, "startDate");
  const endState = input.endState ?? current?.endState ?? "unknown";
  if (!["ongoing", "confirmed", "unknown"].includes(endState)) throw cycleError("结束状态不正确。", 400, "invalid_input", "endState");
  const endDate = input.endDate === undefined ? current?.endDate ?? null : input.endDate;
  if (endState === "confirmed") {
    actualDate(endDate, today, "endDate");
    if (endDate < startDate) throw cycleError("结束日期不能早于开始日期。", 400, "invalid_range", "endDate");
  } else if (endDate !== null) throw cycleError("未结束或结束日不详时，请留空结束日期。", 400, "invalid_input", "endDate");
  return { startDate, endState, endDate, excludeNextInterval: input.excludeNextInterval === undefined
    ? current?.excludeNextInterval ?? false : bool(input.excludeNextInterval, "excludeNextInterval") };
}
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}
export function summarizeCycle(profile, periods, now = new Date()) {
  const today = todayInZone(now, profile.timeZone);
  const sorted = [...periods].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const intervals = [];
  let excludedCount = 0;
  for (let i = 0; i + 1 < sorted.length; i++) {
    const previous = sorted[i];
    if (previous.excludeNextInterval || (profile.predictionHistoryFrom && previous.startDate < profile.predictionHistoryFrom)) {
      excludedCount++; continue;
    }
    intervals.push(dateDifference(sorted[i + 1].startDate, previous.startDate));
  }
  const samples = intervals.slice(-6);
  const durations = sorted.filter((p) => p.endState === "confirmed" && (!profile.predictionHistoryFrom || p.startDate >= profile.predictionHistoryFrom))
    .slice(-6).map((p) => dateDifference(p.endDate, p.startDate) + 1);
  const latest = sorted.at(-1) ?? null;
  const ongoing = sorted.find((p) => p.endState === "ongoing") ?? null;
  const cycleDays = samples.length ? median(samples) : profile.manualCycleDays ?? DEFAULT_CYCLE_DAYS;
  const periodDays = durations.length ? median(durations) : DEFAULT_PERIOD_DAYS;
  let prediction = { status: "disabled", startDate: null, endDate: null, rangeStart: null, rangeEnd: null };
  if (profile.predictionEnabled) {
    if (profile.predictionPaused) prediction.status = "paused";
    else if (!latest || !cycleDays || (profile.predictionHistoryFrom && latest.startDate < profile.predictionHistoryFrom)) prediction.status = "insufficient";
    else {
      const startDate = addDateDays(latest.startDate, cycleDays);
      prediction = { status: startDate < today ? "past" : "ready", startDate,
        endDate: periodDays ? addDateDays(startDate, periodDays - 1) : null,
        rangeStart: samples.length >= 3 ? addDateDays(latest.startDate, Math.min(...samples)) : null,
        rangeEnd: samples.length >= 3 ? addDateDays(latest.startDate, Math.max(...samples)) : null };
    }
  }
  return { today, timeZone: profile.timeZone, latest, ongoing, totalPeriods: periods.length,
    ongoingDay: ongoing ? dateDifference(today, ongoing.startDate) + 1 : null,
    cycleDays, periodDays, sampleCount: samples.length, durationSampleCount: durations.length,
    minCycleDays: samples.length ? Math.min(...samples) : null, maxCycleDays: samples.length ? Math.max(...samples) : null,
    excludedCount, algorithmVersion: "median-6-v2", source: samples.length ? samples.length < 3 ? "preliminary" : "history" : profile.manualCycleDays ? "manual" : "default", prediction,
    startHistory: summarizeStartHistory(periods) };
}

export function summarizeStartHistory(periods) {
  const sorted = [...periods].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const intervals = sorted.slice(1).map((record, index) => ({
    fromDate: sorted[index].startDate, toDate: record.startDate,
    days: dateDifference(record.startDate, sorted[index].startDate),
    excludedFromPrediction: !!sorted[index].excludeNextInterval
  }));
  const lengths = intervals.map((item) => item.days).sort((a, b) => a - b);
  const count = lengths.length;
  const middle = Math.floor(count / 2);
  return {
    recordCount: sorted.length, intervalCount: count,
    firstStartDate: sorted[0]?.startDate ?? null, latestStartDate: sorted.at(-1)?.startDate ?? null,
    averageDays: count ? Math.round(lengths.reduce((sum, days) => sum + days, 0) / count * 10) / 10 : null,
    medianDays: count ? count % 2 ? lengths[middle] : (lengths[middle - 1] + lengths[middle]) / 2 : null,
    minDays: lengths[0] ?? null, maxDays: lengths.at(-1) ?? null,
    latestDays: intervals.at(-1)?.days ?? null,
    intervals: intervals.map((item, index) => ({ ...item, changeDays: index ? item.days - intervals[index - 1].days : null })).reverse()
  };
}

export function createMenstrualCycleService({ store, now = () => new Date() }) {
  async function read(userId, options = {}) {
    return store.read(userId, options);
  }
  function stamp() { return now().toISOString(); }
  return {
    async settings(userId) { return (await read(userId)).profile; },
    async updateSettings(userId, input) {
      fields(input, ["enabled", "timeZone", "predictionEnabled", "predictionPaused", "predictionHistoryFrom", "manualCycleDays", "version", "dataGeneration"]);
      return store.transaction(userId, (state) => {
        generationMatches(state.profile, input.dataGeneration);
        versionMatches(state.profile.version, input.version);
        const profile = { ...state.profile };
        if (input.enabled !== undefined) {
          if (input.enabled !== true) throw cycleError("关闭功能请使用清除本人数据入口。", 400);
          profile.enabled = true;
        }
        if (!profile.enabled) throw cycleError("请先启用经期记录。", 409, "not_enabled");
        if (input.timeZone !== undefined) {
          if (typeof input.timeZone !== "string" || input.timeZone.length > 80) throw cycleError("时区不正确。", 400, "invalid_input", "timeZone");
          try { todayInZone(now(), input.timeZone); } catch { throw cycleError("时区不正确。", 400, "invalid_input", "timeZone"); }
          profile.timeZone = input.timeZone;
        }
        for (const key of ["predictionEnabled", "predictionPaused"]) if (input[key] !== undefined) profile[key] = bool(input[key], key);
        if (input.manualCycleDays !== undefined) profile.manualCycleDays = input.manualCycleDays === null ? null : integer(input.manualCycleDays, 1, 365, "manualCycleDays");
        const today = todayInZone(now(), profile.timeZone);
        if (input.predictionHistoryFrom !== undefined) profile.predictionHistoryFrom = input.predictionHistoryFrom === null ? null : actualDate(input.predictionHistoryFrom, today, "predictionHistoryFrom");
        // Resuming defaults to a new sample window unless the user explicitly chooses history.
        if (state.profile.predictionPaused && input.predictionPaused === false && input.predictionHistoryFrom === undefined) profile.predictionHistoryFrom = today;
        profile.version++;
        state.profile = profile;
        return profile;
      });
    },
    async summary(userId) {
      const state = await read(userId);
      return summarizeCycle(state.profile, state.periods, now());
    },
    async calendar(userId, from, to) {
      if (dateDifference(to, from) < 0 || dateDifference(to, from) > 92) throw cycleError("一次最多查看 93 天。", 400, "invalid_range");
      const state = await read(userId, { from, to });
      const today = todayInZone(now(), state.profile.timeZone);
      const reference = summarizeCycle(state.profile, state.periods, now());
      const sorted = [...state.periods].sort((a, b) => a.startDate.localeCompare(b.startDate));
      const displayPeriods = sorted.map((period, index) => {
        let estimatedEndDate = null;
        if (period.endState === "unknown" && state.profile.predictionEnabled && !state.profile.predictionPaused) {
          estimatedEndDate = addDateDays(period.startDate, reference.periodDays - 1);
          const next = sorted[index + 1];
          if (next && next.startDate <= estimatedEndDate) estimatedEndDate = addDateDays(next.startDate, -1);
        }
        return { ...period, estimatedEndDate };
      });
      return { periods: displayPeriods.filter((p) => p.startDate <= to && (p.estimatedEndDate || (p.endState === "unknown" ? p.startDate : p.endDate || today)) >= from),
        dailyLogs: state.dailyLogs.map(({ note, ...rest }) => ({ ...rest, hasNote: !!note })), today };
    },
    async history(userId, query = {}) {
      const limit = query.limit === undefined ? 20 : Number(query.limit);
      integer(limit, 1, 100, "limit");
      if (query.cursor) dateNumber(query.cursor, "cursor");
      const { periods } = await read(userId);
      const sorted = periods.sort((a, b) => b.startDate.localeCompare(a.startDate));
      const available = sorted.filter((p) => !query.cursor || p.startDate < query.cursor);
      const items = available.slice(0, limit).map((p) => {
        const index = sorted.indexOf(p);
        return { ...p, periodDays: p.endDate ? dateDifference(p.endDate, p.startDate) + 1 : null,
          nextInterval: index > 0 ? dateDifference(sorted[index - 1].startDate, p.startDate) : null };
      });
      return { items, nextCursor: available.length > limit ? items.at(-1).startDate : null, total: sorted.length };
    },
    async createPeriod(userId, input) {
      fields(input, ["startDate", "endDate", "endState", "excludeNextInterval", "clientRequestId", "dataGeneration"]);
      if (typeof input.clientRequestId !== "string" || !/^[\w-]{16,80}$/.test(input.clientRequestId)) throw cycleError("请求标识不正确。");
      return store.transaction(userId, (state) => {
        assertEnabled(state.profile, input);
        const normalized = normalizePeriod(input, null, todayInZone(now(), state.profile.timeZone));
        const fingerprint = createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
        const receipt = state.receipts.find((r) => r.key === input.clientRequestId);
        if (receipt) {
          if (receipt.fingerprint !== fingerprint) throw cycleError("此请求已经提交，修改内容前请重新打开表单。", 409, "idempotency_conflict");
          const existing = state.periods.find((p) => p.id === receipt.id);
          if (!existing) throw cycleError("这次提交的记录已被删除，请刷新。", 409, "deleted_request");
          return existing;
        }
        const record = { id: randomUUID(), ...normalized, version: 1, createdAt: stamp(), updatedAt: stamp() };
        // A later start-only record replaces a legacy open status without inventing an end date.
        if (record.endState === "unknown") {
          for (const previous of state.periods) {
            if (previous.endState === "ongoing" && previous.startDate < record.startDate) {
              Object.assign(previous, { endState: "unknown", version: previous.version + 1, updatedAt: stamp() });
            }
          }
        }
        state.periods.push(record);
        validatePeriods(state.periods);
        state.receipts.push({ key: input.clientRequestId, fingerprint, id: record.id });
        return record;
      });
    },
    async period(userId, id) { return findRecord((await read(userId)).periods, id); },
    async updatePeriod(userId, id, input) {
      fields(input, ["startDate", "endDate", "endState", "excludeNextInterval", "version", "dataGeneration"]);
      return store.transaction(userId, (state) => {
        assertEnabled(state.profile, input);
        const record = findRecord(state.periods, id);
        versionMatches(record.version, input.version);
        Object.assign(record, normalizePeriod(input, record, todayInZone(now(), state.profile.timeZone)), { version: record.version + 1, updatedAt: stamp() });
        validatePeriods(state.periods);
        return record;
      });
    },
    async deletePeriod(userId, id, input) {
      fields(input, ["version", "dataGeneration"]);
      return store.transaction(userId, (state) => {
        assertEnabled(state.profile, input);
        versionMatches(findRecord(state.periods, id).version, input.version);
        state.periods = state.periods.filter((p) => p.id !== id);
        return { success: true };
      });
    },
    async daily(userId, date) {
      dateNumber(date);
      return (await read(userId, { date })).dailyLogs.find((log) => log.date === date) ?? null;
    },
    async saveDaily(userId, date, input) {
      fields(input, ["flow", "pain", "symptoms", "moods", "note", "version", "dataGeneration"]);
      return store.transaction(userId, (state) => {
        assertEnabled(state.profile, input);
        actualDate(date, todayInZone(now(), state.profile.timeZone), "date");
        const record = state.dailyLogs.find((log) => log.date === date);
        versionMatches(record?.version ?? 0, input.version);
        const enumeration = (value, values, field) => {
          if (value == null) return null;
          if (!values.includes(value)) throw cycleError("选项不正确。", 400, "invalid_input", field);
          return value;
        };
        const tags = (value, values, field) => {
          if (!Array.isArray(value) || value.length > values.length || value.some((v) => !values.includes(v))) throw cycleError("标签不正确。", 400, "invalid_input", field);
          return [...new Set(value)];
        };
        if (typeof input.note !== "string" || [...input.note].length > 1000) throw cycleError("备注最多 1000 字。", 400, "invalid_input", "note");
        const saved = { id: record?.id ?? randomUUID(), date, flow: enumeration(input.flow, FLOW_VALUES, "flow"), pain: enumeration(input.pain, PAIN_VALUES, "pain"),
          symptoms: tags(input.symptoms, SYMPTOM_VALUES, "symptoms"), moods: tags(input.moods, MOOD_VALUES, "moods"), note: input.note,
          version: (record?.version ?? 0) + 1, createdAt: record?.createdAt ?? stamp(), updatedAt: stamp() };
        state.dailyLogs = [...state.dailyLogs.filter((log) => log.date !== date), saved];
        return saved;
      }, { date });
    },
    async deleteDaily(userId, date, input) {
      fields(input, ["version", "dataGeneration"]);
      dateNumber(date);
      return store.transaction(userId, (state) => {
        assertEnabled(state.profile, input);
        const record = state.dailyLogs.find((log) => log.date === date);
        if (!record) throw cycleError("记录不存在。", 404, "not_found");
        versionMatches(record.version, input.version);
        state.dailyLogs = state.dailyLogs.filter((log) => log.date !== date);
        return { success: true };
      }, { date });
    },
    async clear(userId, input) {
      fields(input, ["dataGeneration"]);
      return store.transaction(userId, (state) => {
        generationMatches(state.profile, input.dataGeneration);
        state.profile = { ...defaultCycleProfile(), version: state.profile.version + 1, dataGeneration: state.profile.dataGeneration + 1 };
        state.periods = []; state.dailyLogs = []; state.receipts = []; state.clearAll = true;
        return { success: true, dataGeneration: state.profile.dataGeneration };
      });
    }
  };
}
