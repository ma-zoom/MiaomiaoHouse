import { workReportTextBlocks } from "../../../shared/workReportStreaming.mjs";
import { escapeReportHtml } from "./monthlyDailyReport.js";
import {
  shiftReportDate,
  validReportDate,
} from "../../../shared/workReport.mjs";

export function sameWorkReportRange(left, right) {
  return (
    !!left &&
    !!right &&
    ["reportDate", "startDate", "endDate"].every(
      (key) => left[key] === right[key],
    )
  );
}

export function createWorkReportDateOptions(range, sources = []) {
  if (
    !validReportDate(range?.startDate) ||
    !validReportDate(range?.endDate) ||
    range.startDate > range.endDate ||
    range.startDate < shiftReportDate(range.endDate, -30)
  )
    return [];
  const counts = new Map();
  for (const source of sources)
    if (
      source.date &&
      source.date >= range.startDate &&
      source.date <= range.endDate
    )
      counts.set(source.date, (counts.get(source.date) || 0) + 1);
  const showYear = range.startDate.slice(0, 4) !== range.endDate.slice(0, 4);
  const days = [];
  for (
    let date = range.endDate;
    date >= range.startDate;
    date = shiftReportDate(date, -1)
  ) {
    days.push({
      date,
      count: counts.get(date) || 0,
      label: showYear
        ? date.replaceAll("-", "/")
        : `${Number(date.slice(5, 7))}月${Number(date.slice(8))}日`,
      weekday: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][
        new Date(`${date}T00:00:00Z`).getUTCDay()
      ],
    });
  }
  return days;
}

export function workReportClipboard(text, format = "document", titles = []) {
  const html = workReportTextBlocks(text, titles)
    .map((block) => {
      const value = escapeReportHtml(block.text);
      if (block.kind === "title")
        return `<h2 style="font-size:20px;line-height:1.5;margin:0 0 8px;font-weight:700">${value}</h2>`;
      if (block.kind === "subtitle")
        return `<p style="font-size:12px;color:#64748b;margin:0 0 20px">${value}</p>`;
      if (block.kind === "heading")
        return `<h3 style="font-size:16px;font-weight:700;margin:20px 0 10px">${value}</h3>`;
      if (block.kind === "meta")
        return `<p style="font-size:12px;color:#475569;margin:6px 0">${value}</p>`;
      if (block.kind === "status")
        return `<p style="margin:8px 0"><strong>${escapeReportHtml(block.label)}：</strong>${value}</p>`;
      return `<p style="margin:6px 0;white-space:pre-wrap">${block.kind === "item" ? "• " : ""}${value}</p>`;
    })
    .join("");
  return {
    plain: text,
    html: `<div style="font-family:Arial,'Microsoft YaHei',sans-serif;font-size:14px;color:#1e293b;background:#fff;line-height:${format === "ding" ? "1.7" : "1.85"}">${html}</div>`,
  };
}

export function duplicateSourceIds(sources) {
  const byText = new Map();
  for (const source of sources) {
    const key = JSON.stringify([
      source.parent,
      source.category,
      source.content,
    ]);
    if (!byText.has(key)) byText.set(key, []);
    byText.get(key).push(source.id);
  }
  return new Set([...byText.values()].filter((ids) => ids.length > 1).flat());
}
