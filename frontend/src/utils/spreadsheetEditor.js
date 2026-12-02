import { normalizeSpreadsheet } from "../../../shared/noteSpreadsheet.mjs";

export function cellAddress(row, column) {
  let letters = "";
  for (let n = column + 1; n; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + (n - 1) % 26) + letters;
  return `${letters}${row + 1}`;
}
export function parseCellAddress(value, rows, columns) {
  const match = /^([A-Z]{1,2})([1-9]\d*)$/.exec(value.trim().toUpperCase());
  if (!match) throw new Error("请输入单元格地址，例如 B12。");
  const column = [...match[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  const row = Number(match[2]) - 1;
  if (row >= rows || column >= columns) throw new Error("单元格地址超出当前表格范围，请先增加行列。");
  return { row, column };
}
export function calculationRequest(fn, source, destination, rows, columns) {
  if (!["SUM", "AVERAGE", "COUNT", "MIN", "MAX"].includes(fn)) throw new Error("不支持的计算方式。");
  const parts = source.trim().toUpperCase().split(":");
  if (parts.length > 2) throw new Error("范围格式不正确，例如 A1:A10。");
  const start = parseCellAddress(parts[0], rows, columns);
  const end = parseCellAddress(parts[1] || parts[0], rows, columns);
  if (end.row < start.row || end.column < start.column) throw new Error("范围结束位置应位于开始位置之后。");
  const target = parseCellAddress(destination, rows, columns);
  if (target.row >= start.row && target.row <= end.row && target.column >= start.column && target.column <= end.column) throw new Error("结果位置不能在计算范围内，避免循环计算。");
  return { ...target, formula: `=${fn}(${cellAddress(start.row, start.column)}:${cellAddress(end.row, end.column)})` };
}
export function rawCellText(cell) {
  if (cell?.f) return cell.f;
  if (cell?.p?.body?.dataStream != null) return cell.p.body.dataStream.replace(/\r\n$/, "");
  return String(cell?.v ?? "");
}
export function typedCell(text) {
  if (text.startsWith("=")) return { f: text };
  if (text === "") return {};
  // Keep identifiers with leading zeroes as text.
  if (/^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text) && Number.isFinite(Number(text))) return { v: Number(text), t: 2 };
  return { v: text, t: 1 };
}
export function captureSpreadsheet(snapshot, resolveFormula, pendingEdit = null) {
  const workbook = JSON.parse(JSON.stringify(snapshot));
  const sheet = workbook.sheets.sheet1;
  for (const [r, columns] of Object.entries(sheet.cellData || {})) {
    for (const [c, cell] of Object.entries(columns)) {
      if (!cell) continue;
      if (cell.si) {
        const formula = resolveFormula(Number(r), Number(c));
        if (!formula) throw new Error("无法读取完整公式，请先导出草稿并重试。");
        cell.f = formula;
        delete cell.si;
      }
      if (cell.p) {
        cell.v = rawCellText(cell);
        delete cell.p;
      }
    }
  }
  if (pendingEdit) {
    const { row, column, text } = pendingEdit;
    sheet.cellData ||= {};
    sheet.cellData[row] ||= {};
    sheet.cellData[row][column] = { s: sheet.cellData[row][column]?.s, ...typedCell(text) };
  }
  const content = { type: "spreadsheet", version: 1, workbook };
  try { return { content: normalizeSpreadsheet(content), error: "" }; }
  catch (error) { return { content, error: error.message }; }
}
