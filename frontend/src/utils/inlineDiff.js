import { lineStarts, sourcePosition } from "./diffModel.js";

// Keep raw source lines separate from the aligned/formatted display rows.
export function createInlineDocument(text, result, side) {
  const starts = lineStarts(text);
  const rows = text.split(/\r\n|\r|\n/).map((value, index) => ({ line: index + 1, text: value, type: "equal", changeIds: [], segments: null }));
  const counterpartLines = new Map();
  if (!result) return { rows, starts, counterpartLines };
  if (result.mode === "text") {
    const other = side === "a" ? "b" : "a";
    let otherLine = 1;
    for (const diff of result.rows) {
      if (diff[other]) otherLine = diff[other].sourceLine;
      const cell = diff[side], row = cell && rows[cell.sourceLine - 1];
      if (!row) continue;
      counterpartLines.set(row.line, otherLine);
      if (diff.changeId == null) continue;
      row.type = diff.type;
      row.changeIds.push(diff.changeId);
      row.segments = cell.segments || null;
    }
    return { rows, starts, counterpartLines };
  }
  const marks = new Map();
  for (const change of result.changes) {
    const offset = change[`${side}Offset`], length = change[`${side}Length`];
    if (offset == null || !length) continue;
    const end = Math.min(text.length, offset + length);
    const first = sourcePosition(starts, offset).line - 1;
    const last = sourcePosition(starts, Math.max(offset, end - 1)).line - 1;
    for (let i = first; i <= last; i++) {
      const row = rows[i];
      if (!row) continue;
      const from = Math.max(0, offset - starts[i]);
      const to = Math.min(row.text.length, end - starts[i]);
      row.type = change.type === "add" || change.type === "remove" ? change.type : "modify";
      row.changeIds.push(change.id);
      if (to > from) {
        if (!marks.has(i)) marks.set(i, []);
        marks.get(i).push({ from, to });
      }
    }
  }
  for (const [index, ranges] of marks) {
    const row = rows[index], merged = [];
    for (const range of ranges.sort((a, b) => a.from - b.from)) {
      const last = merged.at(-1);
      if (last && range.from <= last.to) last.to = Math.max(last.to, range.to);
      else merged.push({ ...range });
    }
    row.segments = [];
    let cursor = 0;
    for (const range of merged) {
      if (range.from > cursor) row.segments.push({ text: row.text.slice(cursor, range.from), changed: false });
      row.segments.push({ text: row.text.slice(range.from, range.to), changed: true });
      cursor = range.to;
    }
    if (cursor < row.text.length) row.segments.push({ text: row.text.slice(cursor), changed: false });
  }
  return { rows, starts, counterpartLines };
}

export function inlineChangeLine(result, side, index, lineCount) {
  const change = result?.changes[index];
  if (!change) return null;
  if (change[`${side}SourceLine`] != null) return change[`${side}SourceLine`];
  if (result.mode === "json") return null;
  // An insertion/deletion has no content on one side: reveal its source boundary.
  for (let i = change.firstRow - 1; i >= 0; i--) {
    const cell = result.rows[i][side];
    if (cell) return Math.min(lineCount, cell.sourceLine + 1);
  }
  return 1;
}

export function inlineChangeColumn(result, side, index, document) {
  const change = result?.changes[index];
  if (!change) return 0;
  if (result.mode === "json") {
    const offset = change[`${side}Offset`];
    return offset == null ? 0 : sourcePosition(document.starts, offset).column - 1;
  }
  for (let i = change.firstRow; i < change.endRow; i++) {
    const cell = result.rows[i][side];
    if (!cell) continue;
    let column = 0;
    for (const segment of cell.segments || []) {
      if (segment.changed && segment.text.length) return column;
      column += segment.text.length;
    }
    return Math.max(0, cell.text.search(/\S/));
  }
  return 0;
}
