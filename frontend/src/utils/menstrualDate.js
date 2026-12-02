const DAY_MS = 86400000;
export function dateParts(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || year > 9999 || date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return null;
  return { year, month, day, number: date.getTime() / DAY_MS };
}
export function shiftDay(value, amount) {
  const parts = dateParts(value);
  return parts ? new Date((parts.number + amount) * DAY_MS).toISOString().slice(0, 10) : value;
}
export function monthRange(month) {
  const parts = dateParts(`${month}-01`);
  if (!parts) return null;
  return { from: `${month}-01`, to: new Date(Date.UTC(parts.year, parts.month, 0)).toISOString().slice(0, 10) };
}
export function shiftMonth(month, amount) {
  const parts = dateParts(`${month}-01`);
  if (!parts) return month;
  return new Date(Date.UTC(parts.year, parts.month - 1 + amount, 1)).toISOString().slice(0, 7);
}
export function calendarCells(month) {
  const range = monthRange(month);
  if (!range) return [];
  const weekday = new Date(`${range.from}T00:00:00Z`).getUTCDay();
  const count = dateParts(range.to).day;
  return Array.from({ length: 42 }, (_, index) => {
    const day = index - weekday + 1;
    return day > 0 && day <= count ? { key: `${month}-${String(day).padStart(2, "0")}`, day } : { key: `blank-${index}`, day: null };
  });
}
export function visibleCalendarCells(month) {
  const cells = calendarCells(month);
  const lastDate = cells.reduce((last, cell, index) => cell.day ? index : last, -1);
  return cells.slice(0, Math.ceil((lastDate + 1) / 7) * 7);
}
export const FLOW_OPTIONS = [["", "未填写"], ["none", "无"], ["spotting", "点滴"], ["light", "少"], ["medium", "中"], ["heavy", "多"]];
export const PAIN_OPTIONS = [["", "未填写"], ["none", "无"], ["mild", "轻"], ["moderate", "中"], ["severe", "重"]];
export const SYMPTOM_OPTIONS = [["cramps", "腹部不适"], ["headache", "头痛"], ["backache", "腰背酸痛"], ["bloating", "腹胀"], ["fatigue", "疲倦"], ["breast_tenderness", "乳房胀痛"], ["acne", "长痘"], ["nausea", "恶心"]];
export const MOOD_OPTIONS = [["calm", "平静"], ["happy", "愉快"], ["sensitive", "敏感"], ["irritable", "烦躁"], ["low", "低落"], ["anxious", "焦虑"]];
export function optionLabel(options, value) { return options.find(([key]) => key === (value ?? ""))?.[1] ?? "未填写"; }
export function periodAt(periods, date, today) {
  return periods.find((p) => p.startDate <= date && date <= (p.endState === "unknown" ? p.startDate : p.endDate || today)) ?? null;
}
export function estimatedPeriodAt(periods, date, summary) {
  if (summary?.prediction?.status === "disabled" || summary?.prediction?.status === "paused") return null;
  return periods.find((p) => p.endState === "unknown" && p.estimatedEndDate && date > p.startDate && date <= p.estimatedEndDate) ?? null;
}
export function calendarDateMark(periods, date, summary) {
  const actual = periodAt(periods, date, summary?.today);
  if (actual) {
    const start = date === actual.startDate;
    const end = actual.endState === "confirmed" && date === actual.endDate;
    if (start && end) return { kind: "actual-both", label: "始/终", description: "已记录开始及结束日期" };
    if (start) return { kind: "actual-start", label: "开始", description: "已记录开始日期" };
    if (end) return { kind: "actual-end", label: "结束", description: "已确认结束日期" };
    return { kind: "actual-range", label: "", description: actual.endState === "confirmed" ? "已记录经期区间" : "尚未记录结束" };
  }
  const current = estimatedPeriodAt(periods, date, summary);
  if (current) {
    const day = dateParts(date).number - dateParts(current.startDate).number + 1;
    if (date === current.estimatedEndDate) return { kind: "current-end", label: "", description: `本次经期预计结束，开始于 ${current.startDate}，实际结束未确认` };
    return { kind: "current-range", label: date === summary.today ? `第${day}天` : "", description: `本次经期第 ${day} 天，开始于 ${current.startDate}，按参考时长估算，实际结束未确认` };
  }
  const prediction = summary?.prediction;
  if (!["ready", "past"].includes(prediction?.status) || !prediction.startDate) return null;
  const endDate = prediction.endDate || prediction.startDate;
  if (date < prediction.startDate || date > endDate) return null;
  const suffix = prediction.status === "past" ? "，预计日期已过，非实际记录" : "，非实际记录";
  if (date === prediction.startDate && date === endDate) return { kind: "forecast-both", label: "预始", description: `预计开始及结束日期${suffix}` };
  if (date === prediction.startDate) return { kind: "forecast-start", label: "预始", description: `预计开始日期${suffix}` };
  if (date === endDate) return { kind: "forecast-end", label: "", description: `预计结束日期${suffix}` };
  return { kind: "forecast-range", label: "", description: `估算经期区间${suffix}` };
}
export function predictionText(summary) {
  const prediction = summary?.prediction;
  if (!prediction) return "正在读取记录";
  if (prediction.status === "disabled") return "周期估算未开启";
  if (prediction.status === "paused") return "周期估算已暂停";
  if (prediction.status === "insufficient") return summary.latest ? "请补充样本范围内的开始日期" : "记录一次开始日期，即可预测";
  if (prediction.status === "ongoing") return "当前记录尚未结束";
  if (prediction.status === "past") return `上次预计开始 ${prediction.startDate}`;
  return `下次预计开始 ${prediction.startDate}`;
}
export function predictionCountdown(summary) {
  if (!["ready", "past"].includes(summary?.prediction?.status)) return "";
  const start = dateParts(summary.prediction.startDate);
  const today = dateParts(summary.today);
  if (!start || !today) return "";
  const days = start.number - today.number;
  return days > 0 ? `还有 ${days} 天 · 仅供参考` : days === 0 ? "预计今天开始 · 以实际情况为准" : `距预计日期已过 ${-days} 天，可补记实际开始日期`;
}
