import { dayOffset, daysBetween, isDateKey, weekday, weekdays } from "./calendarDates.js";
import { annualNotices, annualRule } from "./calendarHolidays.js";

export function workday(date, overrides) {
  const rule = overrides?.get(date) ?? annualRule(date);
  return rule ? rule.type === "workday" : weekday(date) < 5;
}

export function yearStats(year, overrides) {
  const months = [];
  let longestWork = 0,
    longestRest = 0,
    streak = 0,
    last;
  let work = 0,
    rest = 0;
  const shifts = [];
  for (let m = 1; m <= 12; m++) {
    const month = year + "-" + String(m).padStart(2, "0");
    const row = monthStats(month, overrides);
    months.push(row);
    work += row.work;
    rest += row.rest;
    shifts.push(...row.shifts);
    for (const active of row.days) {
      streak = last === active ? streak + 1 : 1;
      last = active;
      if (active) longestWork = Math.max(longestWork, streak);
      else longestRest = Math.max(longestRest, streak);
    }
  }
  return { months, work, rest, shifts, longestWork, longestRest, estimated: !annualNotices[year] };
}

export function monthStats(month, overrides) {
  const days = [],
    shifts = [];
  for (let date = month + "-01"; date && date.startsWith(month); date = dayOffset(date, 1)) {
    const active = workday(date, overrides);
    days.push(active);
    if (active && (weekday(date) >= 5 || annualRule(date)?.type === "holiday")) shifts.push(date);
  }
  const work = days.filter(Boolean).length;
  return {
    month,
    days,
    work,
    rest: days.length - work,
    shifts,
    estimated: !annualNotices[month.slice(0, 4)],
  };
}

// 工作日推算不算起点。间隔统计则包含首尾，倒序选择也给出相同结果。
export function workInterval(a, b, overrides) {
  if (!isDateKey(a) || !isDateKey(b)) return null;
  const [from, to] = a < b ? [a, b] : [b, a];
  const length = daysBetween(from, to) + 1;
  let work = Math.floor(length / 7) * 5;
  const first = weekday(from);
  for (let i = 0; i < length % 7; i++) if ((first + i) % 7 < 5) work++;
  // 只遍历已维护的年度和覆盖日期，避免跨千年查询阻塞页面。
  const dates = new Set(overrides?.keys());
  let known = 0;
  for (const [year, notice] of Object.entries(annualNotices)) {
    if (year < from.slice(0, 4) || year > to.slice(0, 4)) continue;
    known++;
    for (const [, start, end, shifts = []] of notice.periods) {
      for (let d = year + "-" + start; d <= year + "-" + end; d = dayOffset(d, 1)) dates.add(d);
      for (const d of shifts) dates.add(year + "-" + d);
    }
  }
  for (const date of dates) {
    if (date >= from && date <= to) work += Number(workday(date, overrides)) - Number(weekday(date) < 5);
  }
  return {
    work,
    rest: length - work,
    estimated: known !== Number(to.slice(0, 4)) - Number(from.slice(0, 4)) + 1,
  };
}

export function shiftWorkday(date, amount, overrides) {
  if (!isDateKey(date) || !Number.isSafeInteger(amount)) return "";
  if (!amount) return date;
  const step = Math.sign(amount);
  let left = Math.abs(amount);
  if (left > 1000) {
    let lo = left,
      hi = Math.abs(daysBetween(date, step > 0 ? "9999-12-31" : "1000-01-01"));
    const next = dayOffset(date, step);
    if (!next || left > hi || workInterval(next, dayOffset(date, hi * step), overrides).work < left)
      return "";
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (workInterval(next, dayOffset(date, mid * step), overrides).work >= left) hi = mid;
      else lo = mid + 1;
    }
    return dayOffset(date, lo * step);
  }
  while (left) {
    date = dayOffset(date, step);
    if (!date) return "";
    if (workday(date, overrides)) left--;
  }
  return date;
}

// 休息段必须包含明确的放假安排。前后相连的周末计入连休，补班会截断连休。
export function nextBreak(today, overrides) {
  if (!isDateKey(today)) return null;
  const ruleOn = (date) => overrides?.get(date) ?? annualRule(date);
  let start = today;
  let holiday = "";
  // 选中节后相连的周末时，仍显示本次假期及返工日。
  if (!workday(today, overrides)) {
    for (let d = today; d && !workday(d, overrides); d = dayOffset(d, -1)) {
      start = d;
      if (!holiday && ruleOn(d)?.type === "holiday") holiday = d;
    }
  }
  let work = 0;
  for (let i = 0; !holiday && i <= 366; i++) {
    const date = dayOffset(today, i);
    if (!date) break;
    if (workday(date, overrides)) {
      work++;
      start = dayOffset(date, 1);
    } else if (ruleOn(date)?.type === "holiday") {
      holiday = date;
    }
  }
  if (!holiday) return null;
  let end = holiday;
  let returnDate = dayOffset(end, 1);
  while (returnDate && !workday(returnDate, overrides)) {
    end = returnDate;
    returnDate = dayOffset(end, 1);
  }
  const name = ruleOn(holiday).name || "公司放假";
  const daysLeft = Math.max(0, daysBetween(today, start));
  const rest = daysBetween(start, end) + 1;
  const short = (d) => d.slice(5).replace("-", "/");
  return {
    name,
    date: holiday,
    start,
    end,
    returnDate,
    rangeText: start === end ? short(start) : short(start) + " – " + short(end),
    returnText: returnDate ? short(returnDate) + " 周" + weekdays[weekday(returnDate)] : "",
    rest,
    work,
    daysLeft,
    remaining: daysLeft ? rest : daysBetween(today, end) + 1,
    estimated: workInterval(start < today ? start : today, returnDate || end, overrides).estimated,
    label: daysLeft ? "距" + name + (holiday === start ? "" : "连休") + " " + daysLeft + " 天" : name + " · 放假中",
  };
}

export function nextShift(today, overrides) {
  for (let i = 0; i <= 7; i++) {
    const date = dayOffset(today, i);
    if (date && workday(date, overrides) && (weekday(date) >= 5 || annualRule(date)?.type === "holiday"))
      return date;
  }
  return "";
}
