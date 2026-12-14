import { categoryTitle } from "../../../shared/docScheduleCategory.mjs";
import { getDocScheduleBlockPayload } from "./docScheduleTransfer.js";

export function getMonthRange(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("月份格式不正确");
  const [year, number] = month.split("-").map(Number);
  const days = new Date(year, number, 0).getDate();
  return { start: `${month}-01`, end: `${month}-${days}` };
}

// Monday-first calendar; only dates with a report can be selected for export.
export function createReportCalendar(month, reportDates) {
  const { start, end } = getMonthRange(month);
  const leading = (new Date(`${start}T00:00:00`).getDay() + 6) % 7;
  const dayCount = Number(end.slice(-2));
  const available = new Set(reportDates);
  return Array.from({ length: Math.ceil((leading + dayCount) / 7) * 7 }, (_, index) => {
    const day = index - leading + 1;
    if (day < 1 || day > dayCount) return null;
    const date = `${month}-${String(day).padStart(2, "0")}`;
    return { date, day, hasReport: available.has(date), weekend: index % 7 >= 5 };
  });
}

// Map preserves arbitrary user category names, including __proto__ and constructor.
export function groupMonthlyDailyReports(items, month) {
  const dates = new Map();
  const { start, end } = getMonthRange(month);
  for (const block of [...items].sort((a, b) => Number(a.sequence) - Number(b.sequence))) {
    const date = block.schedule_date;
    if ((block.record_type || "daily") !== "daily" || date < start || date > end) continue;
    if (!dates.has(date)) dates.set(date, new Map());
    const parents = dates.get(date);
    const parent = block.parent_category || "默认";
    if (!parents.has(parent)) parents.set(parent, []);
    parents.get(parent).push(block);
  }
  return [...dates].sort(([a], [b]) => a.localeCompare(b)).map(([date, parents]) => ({
    date,
    parentCategories: [...parents].map(([name, blocks]) => {
      const categories = [];
      const named = new Map();
      for (const block of blocks) {
        const category = block.category || "常规";
        if (category === "常规") {
          categories.push({ key: `direct:${block.id}`, name: category, blocks: [block] });
        } else {
          if (!named.has(category)) {
            const unit = { key: `category:${category}`, name: category, blocks: [] };
            named.set(category, unit);
            categories.push(unit);
          }
          named.get(category).blocks.push(block);
        }
      }
      return { name, categories };
    })
  }));
}

export function planMonthlyCategoryImport(source, target, today, uuid) {
  if (!source.length) return [];
  const { parent_category: parent, category } = getDocScheduleBlockPayload(source[0]);
  // Match occurrences in the destination so repeated source rows keep their multiplicity.
  const rowKey = (row) => JSON.stringify([row.block_type, row.content || "", row.todo_time || null]);
  const existing = new Map();
  for (const row of target) {
    if ((row.parent_category || "默认") !== parent || (row.category || "常规") !== category) continue;
    const key = rowKey(row);
    existing.set(key, (existing.get(key) || 0) + 1);
  }
  let sequence = target.reduce((max, row) => Math.max(max, Number(row.sequence) || 0), 0);
  const rows = [];
  for (const row of [...source].sort((a, b) => a.sequence - b.sequence)) {
    const key = rowKey(row);
    const count = existing.get(key) || 0;
    if (count) {
      existing.set(key, count - 1);
      continue;
    }
    sequence += 1000;
    rows.push({
      ...getDocScheduleBlockPayload(row),
      id: uuid(),
      schedule_date: today,
      record_type: "daily",
      period_start: null,
      sequence
    });
  }
  return rows;
}

export function formatReportDate(date) {
  const weekday = new Date(`${date}T00:00:00`).getDay();
  return `${date.replace(/-/g, "/")} ${["周日", "周一", "周二", "周三", "周四", "周五", "周六"][weekday]}`;
}

export function escapeReportHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

// Plain status symbols survive editors that strip interactive checkbox inputs.
export function createMonthlyArchive(groups, selectedDates, month) {
  const selected = new Set(selectedDates);
  const days = groups.filter((group) => selected.has(group.date)).sort((a, b) => b.date.localeCompare(a.date));
  if (!days.length) throw new Error("请先选择需要复制的日期");
  const title = `${month.replace("-", "年")}月工作日报`;
  const plain = [title, `归档日期：${days.at(-1).date} 至 ${days[0].date} · 共 ${days.length} 天`];
  const html = [`<h1>${escapeReportHtml(title)}</h1><p>${escapeReportHtml(plain[1])}</p>`];
  const cell = "border:1px solid #cbd5e1;padding:10px 12px;vertical-align:top;word-break:break-all;";
  let previousWeek = null;
  for (const day of days) {
    const monday = new Date(`${day.date}T00:00:00Z`);
    monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
    const week = monday.toISOString().slice(0, 10);
    if (previousWeek !== null && week !== previousWeek) {
      const separator = "-------------------------------";
      plain.push("", separator);
      html.push(`<h2 style="font-size:20px;margin:24px 0 12px;">${separator}</h2>`);
    }
    previousWeek = week;
    const label = formatReportDate(day.date);
    plain.push("", label);
    html.push(`<h2 style="font-size:20px;margin:24px 0 12px;">${label}</h2><table width="750" style="border-collapse:collapse;table-layout:fixed;width:750px;font-size:14px;"><colgroup><col width="120"/><col width="630"/></colgroup><thead><tr><th width="120" style="${cell}width:120px;background:#f1f5f9;">需求名/系统</th><th width="630" style="${cell}width:630px;background:#f1f5f9;">内容</th></tr></thead><tbody>`);
    for (const parent of day.parentCategories) {
      const parentLabel = parent.name === "默认" ? "工作内容" : parent.name;
      plain.push(parentLabel);
      const content = [];
      for (const category of parent.categories) {
        if (category.name !== "常规" || category.meta?.stage) {
          const heading = categoryTitle(category.name, category.meta);
          plain.push(heading);
          content.push(`<p style="font-weight:bold;margin:8px 0;">${escapeReportHtml(heading)}</p>`);
        }
        for (const block of category.blocks) {
          const text = String(block.content || "").trim();
          if (!text && !block.todo_time) continue;
          const prefix = block.block_type === "todo" ? (block.completed ? "☑ 已完成 · " : "☐ 未完成 · ") : "";
          const value = `${prefix}${block.todo_time ? `${block.todo_time} ` : ""}${text}`;
          plain.push(value);
          content.push(`<p style="margin:5px 0;line-height:1.65;white-space:pre-wrap;">${escapeReportHtml(value).replace(/\r?\n/g, "<br />")}</p>`);
        }
      }
      if (!content.length) { content.push("<p>暂无填写内容</p>"); plain.push("暂无填写内容"); }
      html.push(`<tr><td width="120" style="${cell}width:120px;font-weight:bold;background:#f8fafc;">${escapeReportHtml(parentLabel)}</td><td width="630" style="${cell}width:630px;">${content.join("")}</td></tr>`);
    }
    html.push("</tbody></table>");
  }
  return { plain: plain.join("\n"), html: `<div style="font-family:Arial,'Microsoft YaHei',sans-serif;color:#1e293b;background:#fff;">${html.join("")}</div>`, count: days.length };
}

export async function copyMonthlyArchive({ plain, html }) {
  if (window.isSecureContext && navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        "text/plain": new Blob([plain], { type: "text/plain" }),
        "text/html": new Blob([html], { type: "text/html" })
      })]);
      return;
    } catch { /* Older document editors/browsers need a selection-based copy. */ }
  }
  const previousFocus = document.activeElement;
  const selection = window.getSelection();
  const ranges = selection ? Array.from({ length: selection.rangeCount }, (_, i) => selection.getRangeAt(i).cloneRange()) : [];
  const container = document.createElement("div");
  container.innerHTML = html;
  container.style.cssText = "position:fixed;left:-99999px;top:0;user-select:text;";
  // A native modal makes the rest of the document inert; keep the fallback selection inside it.
  const copyHost = document.querySelector("dialog[open]") || document.body;
  copyHost.append(container);
  const onCopy = (event) => {
    if (!event.clipboardData) return;
    event.clipboardData.setData("text/plain", plain);
    event.clipboardData.setData("text/html", html);
    event.preventDefault();
  };
  try {
    const range = document.createRange();
    range.selectNodeContents(container);
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.addEventListener("copy", onCopy);
    if (!document.execCommand("copy")) throw new Error("浏览器未允许复制，请重试或更换浏览器");
  } finally {
    document.removeEventListener("copy", onCopy);
    container.remove();
    selection?.removeAllRanges();
    ranges.forEach((range) => selection?.addRange(range));
    previousFocus?.focus?.({ preventScroll: true });
  }
}

// Match the guide's case/whitespace folding while preserving raw Unicode offsets.
function normalizeReportSearch(value) {
  let text = "";
  const starts = [];
  const ends = [];
  let offset = 0;
  let whitespace = false;
  for (const character of value) {
    const start = offset;
    offset += character.length;
    if (/\s/u.test(character)) {
      if (whitespace) ends[ends.length - 1] = offset;
      else { text += " "; starts.push(start); ends.push(offset); }
      whitespace = true;
    } else {
      whitespace = false;
      const folded = character.toLocaleLowerCase();
      text += folded;
      for (let i = 0; i < folded.length; i += 1) { starts.push(start); ends.push(offset); }
    }
  }
  return { text, starts, ends };
}

// Build safe Vue text fragments; never insert user content with v-html or mutate Vue-owned text nodes.
export function splitReportSearch(text, query, nextMatch) {
  const value = String(text ?? "");
  const needle = normalizeReportSearch(query.trim()).text;
  if (!needle) return [{ text: value }];
  const source = normalizeReportSearch(value);
  const parts = [];
  let cursor = 0;
  let index = source.text.indexOf(needle);
  while (index !== -1) {
    const start = source.starts[index];
    const end = source.ends[index + needle.length - 1];
    if (start >= cursor) {
      if (start > cursor) parts.push({ text: value.slice(cursor, start) });
      parts.push({ text: value.slice(start, end), match: nextMatch() });
      cursor = end;
    }
    index = source.text.indexOf(needle, index + needle.length);
  }
  if (cursor < value.length) parts.push({ text: value.slice(cursor) });
  return parts;
}
