import { addDays, minute, validDay } from "./calendarEvents.mjs";

/**
 * 日历和清单交换的是一次实际发生的事项。日期采用上海时间，区间含开始、不含结束。
 * @typedef {object} AgendaItem
 * @property {string} itemId 事项或重复系列的稳定编号
 * @property {string} occurrenceKey 实例编号，单次改期不变
 * @property {string|null} originalDate 重复规则原定日期，非重复为 null
 * @property {"private"|"personal"|"shared"} visibility
 * @property {string|null} workspaceId
 * @property {string} ownerUserId
 * @property {"date"|"allDay"|"timed"} kind
 * @property {string} date 实际开始日，纯日期事项只使用此字段
 * @property {string|null} start
 * @property {string|null} end
 * @property {string} title
 * @property {string} location
 * @property {string} notes
 * @property {string} repeat
 * @property {string|null} until
 * @property {number|null} quadrant
 * @property {number} sortOrder
 * @property {"open"|"done"|"unmarked"} status
 * @property {number} version
 * @property {number} instanceVersion
 * @property {{type:"relative", minutesBefore:number, at:string}|{type:"absolute", at:string, state:string}|null} reminder
 */

export function agendaOccurrenceKey(itemId, originalDate) {
  return itemId + "/" + (originalDate ?? "once");
}

// 对外查询按自然日含两端。单次展开沿用已有日历明细的 42 天上限。
export function agendaWindows(from, to) {
  if (
    !validDay(from) ||
    !validDay(to) ||
    from > to ||
    minute(to + "T00:00") - minute(from + "T00:00") > 365 * 1440
  ) {
    throw Object.assign(new Error("事项查询日期范围无效"), { status: 400 });
  }
  const windows = [];
  for (let start = from; start && start <= to; start = addDays(start, 42)) {
    const end = addDays(start, 41);
    windows.push({ from: start, to: end && end < to ? end : to });
  }
  return windows;
}

function lastDay(item) {
  if (item.kind === "date") return item.date;
  const end = item.end.slice(0, 10);
  return item.end.endsWith("T00:00") ? addDays(end, -1) : end;
}

const order = { allDay: 0, timed: 1, date: 2 };

function compareItems(a, b) {
  return (
    a.date.localeCompare(b.date) ||
    order[a.kind] - order[b.kind] ||
    (a.start ?? "").localeCompare(b.start ?? "") ||
    a.sortOrder - b.sortOrder ||
    a.occurrenceKey.localeCompare(b.occurrenceKey)
  );
}

/** @param {Iterable<AgendaItem>} items 单日、跨日和多个分段统一从这里读取，保留完整起止时间。 */
export function selectAgenda(items, from, to) {
  const unique = new Map();
  for (const item of items) {
    if (item.date > to || lastDay(item) < from) continue;
    const previous = unique.get(item.occurrenceKey);
    // 两段取数之间发生编辑时，不能把两个版本合成同一个窗口。
    if (
      previous &&
      (previous.version !== item.version || previous.instanceVersion !== item.instanceVersion)
    ) {
      throw Object.assign(new Error("事项已变化，请重新读取日期范围"), { status: 409 });
    }
    unique.set(item.occurrenceKey, item);
  }
  return [...unique.values()].sort(compareItems);
}

function emptyCounts() {
  return { total: 0, open: 0, done: 0, unmarked: 0 };
}

function count(counts, item) {
  counts.total++;
  counts[item.status]++;
}

export function agendaCounts(items) {
  const counts = emptyCounts();
  for (const item of items) count(counts, item);
  return counts;
}

// 入参已按权限及实例去重。只向年视图返回有事项的日期和数量。
export function agendaSummary(items, from, to) {
  const days = new Map();
  for (const item of items) {
    const first = item.date < from ? from : item.date;
    const last = lastDay(item);
    for (let d = first; d && d <= last && d <= to; d = addDays(d, 1)) {
      if (!days.has(d)) days.set(d, { date: d, ...emptyCounts() });
      count(days.get(d), item);
    }
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}
