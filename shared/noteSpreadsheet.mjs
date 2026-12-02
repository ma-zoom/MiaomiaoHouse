// Shared by the browser and API: persist a bounded workbook, never executable code or HTML.
export const SHEET_LIMITS = Object.freeze({ rows: 300, columns: 30, bytes: 800000, text: 100000 });
export const isSpreadsheet = content => content?.type === "spreadsheet";
export const noteKind = content => isSpreadsheet(content) ? "spreadsheet" : "document";
const fail = message => { throw new Error(message); };
const object = value => value && typeof value === "object" && !Array.isArray(value);
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const index = (key, max) => /^(0|[1-9]\d*)$/.test(key) && Number(key) < max;

export function emptySpreadsheet() {
  return { type: "spreadsheet", version: 1, workbook: {
    id: "note-workbook", name: "表格笔记", appVersion: "0.25.1", locale: "zhCN", styles: {}, sheetOrder: ["sheet1"],
    sheets: { sheet1: { id: "sheet1", name: "工作表", rowCount: 100, columnCount: 20,
      defaultRowHeight: 28, defaultColumnWidth: 100, cellData: {}, rowData: {}, columnData: {}, mergeData: [] } }
  } };
}

function color(value) {
  if (!object(value) || typeof value.rgb !== "string" || !/^(#[\da-f]{3,8}|rgba?\([\d.,\s%]+\))$/i.test(value.rgb)) return undefined;
  return { rgb: value.rgb };
}
function style(value) {
  if (typeof value === "string" && /^[\w-]{1,100}$/.test(value) && !["__proto__", "constructor", "prototype"].includes(value)) return value;
  if (!object(value)) return undefined;
  const out = {};
  if (typeof value.ff === "string" && value.ff.length <= 100) out.ff = value.ff;
  if (typeof value.fs === "number" && value.fs >= 6 && value.fs <= 96) out.fs = value.fs;
  for (const key of ["bl", "it", "ht", "vt", "tb"]) if (integer(value[key], 0, 4)) out[key] = value[key];
  for (const key of ["cl", "bg"]) { const c = color(value[key]); if (c) out[key] = c; }
  if (object(value.n) && typeof value.n.pattern === "string" && value.n.pattern.length <= 100) out.n = { pattern: value.n.pattern };
  for (const key of ["ul", "st"]) if (object(value[key]) && integer(value[key].s, 0, 1)) out[key] = { s: value[key].s };
  if (object(value.bd)) {
    const borders = {};
    for (const edge of ["t", "b", "l", "r", "tl_br", "bl_tr"]) {
      const line = value.bd[edge];
      const c = color(line?.cl);
      if (c && integer(line.s, 0, 20)) borders[edge] = { s: line.s, cl: c };
    }
    if (Object.keys(borders).length) out.bd = borders;
  }
  return Object.keys(out).length ? out : undefined;
}

// Check static A1 dependencies without evaluating formulas or executing user input.
// Bound graph work as well as storage so a dense range graph cannot freeze an editor/API.
function checkFormulaCycles(sheet) {
  const formulas = [];
  for (const [row, cells] of Object.entries(sheet.cellData)) for (const [column, cell] of Object.entries(cells)) {
    if (cell.f) formulas.push({ row: +row, column: +column, formula: cell.f, dependencies: new Set(), users: [] });
  }
  let work = 0, edges = 0;
  const col = name => [...name.replaceAll('$', '').toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  const point = (ref, end) => {
    const parts = ref.replaceAll('$', '').match(/^([A-Z]+)?(\d+)?$/i);
    return { row: parts[2] ? +parts[2] - 1 : end ? sheet.rowCount - 1 : 0,
      column: parts[1] ? col(parts[1]) : end ? sheet.columnCount - 1 : 0 };
  };
  for (const item of formulas) {
    const text = item.formula.replace(/"(?:[^"]|"")*"/g, '""');
    // Dynamic references cannot be checked statically; this first version supports ordinary cell references.
    if (/\b(?:INDIRECT|OFFSET)\s*\(/i.test(text)) fail('暂不支持 INDIRECT / OFFSET 动态引用，请使用 A1 或 A1:A10 形式的引用。');
    const refs = /(?<![\p{L}\p{N}_!.])(?:(?:'((?:[^']|'')+)'|([\p{L}_][\p{L}\p{N}_.]*))!)?(\$?[A-Z]{1,3}\$?\d+|\$?[A-Z]{1,3}(?=\s*:)|\$?\d+(?=\s*:))(?:\s*:\s*(\$?[A-Z]{1,3}\$?\d+|\$?[A-Z]{1,3}|\$?\d+))?(?![\p{L}\p{N}_]|\s*\()/giu;
    for (const match of text.matchAll(refs)) {
      const sheetName = (match[1] || match[2])?.replaceAll("''", "'");
      if (sheetName && sheetName !== sheet.name) continue;
      const start = point(match[3], false), end = point(match[4] || match[3], true);
      for (let i = 0; i < formulas.length; i++) {
        if (++work > 2000000) fail('公式引用过于复杂，请拆分表格或缩小计算范围。');
        const dependency = formulas[i];
        if (dependency.row < Math.min(start.row, end.row) || dependency.row > Math.max(start.row, end.row)
          || dependency.column < Math.min(start.column, end.column) || dependency.column > Math.max(start.column, end.column)) continue;
        if (!item.dependencies.has(i)) {
          if (++edges > 100000) fail('公式引用过于复杂，请拆分表格或缩小计算范围。');
          item.dependencies.add(i);
          dependency.users.push(item);
        }
      }
    }
  }
  const queue = formulas.filter(item => !item.dependencies.size);
  for (const item of formulas) item.remaining = item.dependencies.size;
  for (let i = 0; i < queue.length; i++) for (const user of queue[i].users) if (--user.remaining === 0) queue.push(user);
  if (queue.length !== formulas.length) fail('公式存在循环引用，计算结果不可用。请检查公式是否直接或间接引用了自身。');
}

export function normalizeSpreadsheet(value) {
  if (!isSpreadsheet(value) || value.version !== 1 || !object(value.workbook)) fail("表格数据版本不受支持。");
  if (new TextEncoder().encode(JSON.stringify(value)).length > SHEET_LIMITS.bytes) fail("表格数据超过 800KB，请拆分为多篇笔记。");
  const input = value.workbook;
  if (!Array.isArray(input.sheetOrder) || input.sheetOrder.length !== 1 || !object(input.sheets)) fail("每篇表格笔记仅支持一个工作表。");
  const sheetId = input.sheetOrder[0];
  if (typeof sheetId !== "string" || !/^[\w-]{1,100}$/.test(sheetId) || !Object.hasOwn(input.sheets, sheetId)) fail("工作表编号不正确。");
  const sheet = input.sheets[sheetId];
  if (!object(sheet) || !integer(sheet.rowCount, 1, SHEET_LIMITS.rows) || !integer(sheet.columnCount, 1, SHEET_LIMITS.columns)) fail("表格最多支持 300 行、30 列。");
  const out = emptySpreadsheet();
  const target = out.workbook.sheets.sheet1;
  target.rowCount = sheet.rowCount;
  target.columnCount = sheet.columnCount;
  // A stable sheet ID also keeps independently saved copies independent of editor runtime IDs.
  if (sheetId !== "sheet1") fail("工作表编号不正确。");
  if (typeof sheet.name === "string" && sheet.name.trim() && sheet.name.length <= 31) target.name = sheet.name;
  for (const [key, min, max] of [["defaultRowHeight", 16, 500], ["defaultColumnWidth", 24, 1000]]) {
    if (typeof sheet[key] === "number" && sheet[key] >= min && sheet[key] <= max) target[key] = sheet[key];
  }
  if (input.styles != null && !object(input.styles)) fail("表格样式数据不正确。");
  const styles = Object.entries(input.styles || {});
  if (styles.length > 3000) fail("表格格式过多，请清除部分格式。");
  for (const [id, item] of styles) {
    if (typeof style(id) !== "string") fail("表格样式编号不正确。");
    const s = style(item);
    if (object(s)) out.workbook.styles[id] = s;
  }
  if (sheet.cellData != null && !object(sheet.cellData)) fail("单元格数据不正确。");
  let characters = 0;
  for (const [row, columns] of Object.entries(sheet.cellData || {})) {
    if (!index(row, sheet.rowCount) || !object(columns)) fail("单元格行超出表格范围。");
    const rowOut = {};
    for (const [column, cell] of Object.entries(columns)) {
      if (!index(column, sheet.columnCount)) fail("单元格列超出表格范围。");
      if (cell == null) continue;
      if (!object(cell)) fail("单元格内容不正确。");
      if (cell.si || cell.p) fail("单元格内容需先转换为标准值或完整公式。");
      const normalized = {};
      if (cell.f != null && cell.f !== "") {
        if (typeof cell.f !== "string" || !cell.f.startsWith("=") || cell.f.length > 2000) fail("单元格公式不正确或过长。");
        normalized.f = cell.f;
        characters += cell.f.length;
      } else if (cell.v != null) {
        if (!["string", "number", "boolean"].includes(typeof cell.v) || (typeof cell.v === "number" && !Number.isFinite(cell.v))) fail("单元格值不正确。");
        if (String(cell.v).length > 10000) fail("单个单元格最多 10000 字符。");
        normalized.v = cell.v;
        characters += String(cell.v).length;
        if (integer(cell.t, 1, 4)) normalized.t = cell.t;
      }
      const s = style(cell.s);
      if (s && (typeof s !== "string" || Object.hasOwn(out.workbook.styles, s))) normalized.s = s;
      if (Object.keys(normalized).length) rowOut[column] = normalized;
    }
    if (Object.keys(rowOut).length) target.cellData[row] = rowOut;
  }
  if (characters > SHEET_LIMITS.text) fail("表格文字和公式合计最多 10 万字符。");
  checkFormulaCycles(target);
  for (const [key, count, size, min, max] of [["rowData", sheet.rowCount, "h", 16, 500], ["columnData", sheet.columnCount, "w", 24, 1000]]) {
    if (sheet[key] != null && !object(sheet[key])) fail("表格行列格式不正确。");
    for (const [i, item] of Object.entries(sheet[key] || {})) {
      if (!index(i, count) || !object(item)) fail("表格行列格式超出范围。");
      const data = {};
      if (typeof item[size] === "number" && item[size] >= min && item[size] <= max) data[size] = item[size];
      if (item.hd === 1) data.hd = 1;
      const s = style(item.s);
      if (s && (typeof s !== "string" || Object.hasOwn(out.workbook.styles, s))) data.s = s;
      if (Object.keys(data).length) target[key][i] = data;
    }
  }
  if (sheet.mergeData != null && (!Array.isArray(sheet.mergeData) || sheet.mergeData.length > 300)) fail("合并区域数据不正确。");
  target.mergeData = (sheet.mergeData || []).map(range => {
    if (!object(range) || !integer(range.startRow, 0, sheet.rowCount - 1) || !integer(range.endRow, range.startRow, sheet.rowCount - 1)
      || !integer(range.startColumn, 0, sheet.columnCount - 1) || !integer(range.endColumn, range.startColumn, sheet.columnCount - 1)) fail("合并区域超出表格范围。");
    return { startRow: range.startRow, endRow: range.endRow, startColumn: range.startColumn, endColumn: range.endColumn };
  });
  return out;
}

export function spreadsheetPlainText(content) {
  const sheet = content?.workbook?.sheets?.sheet1;
  if (!sheet) return "";
  return Object.keys(sheet.cellData || {}).sort((a, b) => a - b).map(row =>
    Object.keys(sheet.cellData[row]).sort((a, b) => a - b).map(column => {
      const cell = sheet.cellData[row][column];
      return String(cell?.f ?? cell?.v ?? "");
    }).join("\t")
  ).join("\n");
}

export function spreadsheetCellCount(content) {
  return Object.values(content?.workbook?.sheets?.sheet1?.cellData || {}).reduce((sum, row) => sum + Object.values(row).filter(cell => cell?.f || (cell?.v != null && cell.v !== "")).length, 0);
}

export function spreadsheetTsv(content) {
  const sheet = content.workbook.sheets.sheet1;
  const rows = Object.keys(sheet.cellData).map(Number);
  const cols = Object.values(sheet.cellData).flatMap(row => Object.keys(row).map(Number));
  if (!rows.length || !cols.length) return "";
  const quote = value => /[\t\r\n"]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  return Array.from({ length: Math.max(...rows) + 1 }, (_, r) => Array.from({ length: Math.max(...cols) + 1 }, (_, c) => {
    const cell = sheet.cellData[r]?.[c];
    return quote(String(cell?.f ?? cell?.v ?? ""));
  }).join("\t")).join("\r\n");
}
