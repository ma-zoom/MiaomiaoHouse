import { dayOffset, daysBetween, weekday } from "./calendarDates.js";
import { lunarFor } from "./calendarHolidays.js";

const terms =
  "小寒 大寒 立春 雨水 惊蛰 春分 清明 谷雨 立夏 小满 芒种 夏至 小暑 大暑 立秋 处暑 白露 秋分 寒露 霜降 立冬 小雪 大雪 冬至".split(
    " ",
  );
// 香港天文台公农历对照表 https://www.hko.gov.hk/tc/gts/time/conversion.htm
const checked = {
  2025: [5, 20, 3, 18, 5, 20, 4, 20, 5, 21, 5, 21, 7, 22, 7, 23, 7, 23, 8, 23, 7, 22, 7, 21],
  2026: [5, 20, 4, 18, 5, 20, 5, 20, 5, 21, 5, 21, 7, 23, 7, 23, 7, 23, 8, 23, 7, 22, 7, 22],
  2027: [5, 20, 4, 19, 6, 21, 5, 20, 6, 21, 6, 21, 7, 23, 8, 23, 8, 23, 8, 23, 7, 22, 7, 22],
};
const pad = (n) => String(n).padStart(2, "0");
// 其他年份按太阳视黄经近似计算，取东八区日期，不用于班休判定。
// https://aa.usno.navy.mil/faq/sun_approx
function estimate(year, i) {
  const target = 285 + i * 15;
  let d = (Date.UTC(year, 0, 5) - Date.UTC(2000, 0, 1, 12)) / 86400000 + i * 15.22;
  for (let j = 0; j < 4; j++) {
    const g = ((357.529 + 0.98560028 * d) * Math.PI) / 180;
    const angle = 280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g);
    const diff = target - angle;
    d += (diff - Math.round(diff / 360) * 360) / 0.98564736;
  }
  return new Date(Date.UTC(2000, 0, 1, 20) + d * 86400000).toISOString().slice(0, 10);
}
const termCache = new Map();
export function solarTerms(year) {
  year = Number(year);
  if (!Number.isInteger(year) || year < 1901 || year > 2100) return [];
  if (!termCache.has(year))
    termCache.set(
      year,
      terms.map((name, i) => ({
        name,
        estimated: !checked[year],
        date: checked[year]
          ? year + "-" + pad(1 + Math.floor(i / 2)) + "-" + pad(checked[year][i])
          : estimate(year, i),
      })),
    );
  return termCache.get(year);
}
export function dateFacts(date, today) {
  const year = date.slice(0, 4);
  const number = daysBetween(year + "-01-01", date) + 1;
  // ISO 周所属年由同周星期四确定，跨年时可能与所选日期不同。
  const thursday = dayOffset(date, 3 - weekday(date));
  const isoYear = thursday.slice(0, 4);
  const week = thursday ? Math.floor(daysBetween(isoYear + "-01-01", thursday) / 7) + 1 : null;
  const distance = daysBetween(today, date);
  const month = solarTerms(year).filter((item) => item.date.slice(0, 7) === date.slice(0, 7));
  return {
    number,
    remaining: daysBetween(date, year + "-12-31"),
    week,
    isoYear,
    month,
    distance: !distance ? "今天" : Math.abs(distance) + (distance > 0 ? " 天后" : " 天前"),
  };
}

let yearFormat;
try {
  const format = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  if (format.resolvedOptions().calendar === "chinese") yearFormat = format;
} catch {
  /* 保留公历工具 */
}
export function lunarYear(date) {
  if (!yearFormat || !date) return null;
  const parts = yearFormat.formatToParts(new Date(date + "T12:00:00"));
  const value = (key) => parts.find((p) => p.type === key)?.value;
  const year = Number(value("relatedYear"));
  return year
    ? { year, name: value("yearName") || "", animal: "鼠牛虎兔龙蛇马羊猴鸡狗猪"[(year - 4) % 12] }
    : null;
}

// 从公历正月、二月寻找春节，按实际农历月长跳转，闰月作为独立选项。
export function lunarMonths(year) {
  year = Number(year);
  if (!yearFormat || !Number.isInteger(year) || year < 1000 || year > 9998) return [];
  let date = year + "-01-15";
  for (let i = 0; i < 45; i++, date = dayOffset(date, 1)) {
    const item = lunarFor(date);
    if (item.month === "正月" && item.dayNumber === 1) break;
  }
  const months = [];
  for (let i = 0; i < 13; i++) {
    const item = lunarFor(date);
    if (!item.month || item.dayNumber !== 1 || (i && item.month === "正月")) break;
    const length = lunarFor(dayOffset(date, 29)).dayNumber === 1 ? 29 : 30;
    months.push({ start: date, name: item.month, length });
    date = dayOffset(date, length);
  }
  return months;
}
