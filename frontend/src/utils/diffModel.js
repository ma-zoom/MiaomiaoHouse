import { diffChars } from "diff";

export function createDiffContext(options = {}) {
  const deadline = Date.now() + (options.timeoutMs ?? 4000);
  return {
    deadline,
    charCount: 0,
    check() {
      if (Date.now() > deadline) throw new Error("比较超出计算预算，请缩小内容或分段比较。");
    },
    remaining() { return Math.max(1, deadline - Date.now()); }
  };
}

export function createResult(mode) {
  return { mode, rows: [], changes: [], warnings: [], stats: { added: 0, removed: 0, modified: 0, charFallback: 0 } };
}

export function appendRow(result, a, b, type = "equal", changeId = null) {
  if (result.rows.length >= 100000) throw new Error("展示行数超过 10 万行，请分段比较。");
  result.rows.push({ a, b, type, changeId });
  if (type === "add") result.stats.added++;
  if (type === "remove") result.stats.removed++;
  if (type === "modify") result.stats.modified++;
}

export function highlightPair(a, b, context, result) {
  if (!a || !b || a.text === b.text) return;
  context.check();
  if (a.text.length + b.text.length > 8000 || context.charCount++ >= 1000) {
    result.stats.charFallback++;
    return;
  }
  const parts = diffChars(a.text, b.text, { timeout: Math.min(30, context.remaining()), maxEditLength: 2000 });
  if (!parts) { result.stats.charFallback++; return; }
  a.segments = [];
  b.segments = [];
  for (const part of parts) {
    if (!part.added) a.segments.push({ text: part.value, changed: !!part.removed });
    if (!part.removed) b.segments.push({ text: part.value, changed: !!part.added });
  }
}

export function beginChange(result, info = {}) {
  const change = { id: result.changes.length, firstRow: result.rows.length, endRow: result.rows.length, ...info };
  result.changes.push(change);
  return change;
}

export function finishChange(result, change) {
  change.endRow = result.rows.length;
}

export function finishResult(result) {
  if (result.stats.charFallback) result.warnings.push(`${result.stats.charFallback} 行变化采用整行高亮，未进行字符细分。`);
  return result;
}

export function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\r") { if (text[i + 1] === "\n") i++; starts.push(i + 1); }
    else if (text[i] === "\n") starts.push(i + 1);
  }
  return starts;
}

export function sourcePosition(starts, offset) {
  let low = 0, high = starts.length;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if (starts[mid] <= offset) low = mid; else high = mid;
  }
  return { line: low + 1, column: offset - starts[low] + 1 };
}

// Filter by original row index, so folding never changes navigation identities.
export function visibleDiffRows(result, onlyChanges, contextLines = 3) {
  if (!onlyChanges || !result.changes.length) return result.rows.map((_, index) => ({ index }));
  const ranges = [];
  for (const change of result.changes) {
    const from = Math.max(0, change.firstRow - contextLines);
    const to = Math.min(result.rows.length, change.endRow + contextLines);
    const last = ranges.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to); else ranges.push([from, to]);
  }
  const items = [];
  let cursor = 0;
  for (const [from, to] of ranges) {
    if (from > cursor) items.push({ gap: from - cursor, from: cursor });
    for (let i = from; i < to; i++) items.push({ index: i });
    cursor = to;
  }
  if (cursor < result.rows.length) items.push({ gap: result.rows.length - cursor, from: cursor });
  return items;
}

export function unifiedDiffRows(result, onlyChanges) {
  const items = visibleDiffRows(result, onlyChanges);
  const unified = [];
  for (const item of items) {
    if (item.gap) { unified.push(item); continue; }
    const row = result.rows[item.index];
    if (row.type === "modify") {
      unified.push({ ...item, side: "a" }, { ...item, side: "b" });
    } else unified.push({ ...item, side: row.type === "remove" ? "a" : "b" });
  }
  return unified;
}
