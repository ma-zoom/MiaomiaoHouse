import { getChineseLunarInfo, getQingmingDay } from "./chinaHolidays.js";
import { dayOffset, dateName } from "./calendarDates.js";

export const HOLIDAY_CHANGE_KEY = "calendar-holidays:changed";

// 按年度通知逐组维护 [节名, 放假首日, 放假末日, 调休上班日期]。不按相邻周末推算。
export const annualNotices = {
  2025: {
    url: "https://www.forestry.gov.cn/c/www/szxx/594663.jhtml",
    verifiedAt: "2026-12-14",
    periods: [
      ["元旦", "01-01", "01-01"],
      ["春节", "01-28", "02-04", ["01-26", "02-08"]],
      ["清明节", "04-04", "04-06"],
      ["劳动节", "05-01", "05-05", ["04-27"]],
      ["端午节", "05-31", "06-02"],
      ["国庆节、中秋节", "10-01", "10-08", ["09-28", "10-11"]],
    ],
  },
  2026: {
    url: "https://www.beijing.gov.cn/cs/gncs/zcwj/202603/t20260327_4568275.html",
    verifiedAt: "2026-12-14",
    periods: [
      ["元旦", "01-01", "01-03", ["01-04"]],
      ["春节", "02-15", "02-23", ["02-14", "02-28"]],
      ["清明节", "04-04", "04-06"],
      ["劳动节", "05-01", "05-05", ["05-09"]],
      ["端午节", "06-19", "06-21"],
      ["中秋节", "09-25", "09-27", ["09-20"]],
      ["国庆节", "10-01", "10-07", ["10-10"]],
    ],
  },
  2027: {
    url: "https://chinajob.mohrss.gov.cn/h5/c/2026-11-09/635850.shtml",
    verifiedAt: "2026-12-14",
    periods: [
      ["元旦", "01-01", "01-03"],
      ["春节", "02-05", "02-13", ["01-31", "02-14"]],
      ["清明节", "04-03", "04-05"],
      ["劳动节", "05-01", "05-05", ["05-08"]],
      ["端午节", "06-09", "06-09"],
      ["中秋节", "09-15", "09-15"],
      ["国庆节", "10-01", "10-07", ["09-26", "10-09"]],
    ],
  },
};
const schedule = new Map();
for (const [year, { periods }] of Object.entries(annualNotices)) {
  for (const [name, start, end, work = []] of periods) {
    for (let date = year + "-" + start; date <= year + "-" + end; date = dayOffset(date, 1)) {
      schedule.set(date, { type: "holiday", name });
    }
    for (const date of work)
      schedule.set(year + "-" + date, { type: "workday", name: name.replace(/节$/, "") + "调休上班" });
  }
}
export function annualRule(date) {
  return schedule.get(date);
}

export function annualGroups(year) {
  return (annualNotices[year]?.periods || []).map(([name, start, end, work = []]) => {
    const firstDate = year + "-" + start,
      lastDate = year + "-" + end;
    const lunar = lunarFor(firstDate);
    return {
      name,
      fullName: name,
      firstDate,
      lastDate,
      month: +start.slice(0, 2),
      daysCount: (Date.parse(lastDate) - Date.parse(firstDate)) / 86400000 + 1,
      rangeText: dateName(firstDate, false) + (start === end ? "" : " 至 " + dateName(lastDate, false)),
      lunarLabel: lunar.month + lunar.dayLabel,
      desc: work.length
        ? work.map((day) => dateName(year + "-" + day, false)).join("、") + "调休上班"
        : "无调休上班安排",
    };
  });
}
// 按实际生效的日期合并连续假期。公司补班会截断法定假期，避免同一天同时提示放假和上班。
export function monthHolidays(month, overrides = new Map()) {
  const list = [];
  let period;
  for (let date = month + "-01"; date && date.startsWith(month); date = dayOffset(date, 1)) {
    const custom = overrides?.get(date);
    const rule = custom ?? annualRule(date);
    if (!custom && rule?.type === "holiday") {
      if (!period || period.name !== rule.name) {
        period = { type: "statutory", name: rule.name, targetDate: date, days: 0 };
        list.push(period);
      }
      period.days++;
      const range =
        dateName(period.targetDate, false) + (period.days === 1 ? "" : " 至 " + dateName(date, false));
      period.label = range + " (休" + period.days + "天)";
    } else {
      period = undefined;
      if (custom)
        list.push({
          type: custom.type,
          name: custom.name,
          targetDate: date,
          label: date.slice(5) + (custom.type === "holiday" ? " (放假)" : " (调休)"),
        });
    }
  }
  return list;
}

export function lunarFor(date) {
  return getChineseLunarInfo(new Date(date + "T12:00:00"));
}
const solarNames = { "01-01": "元旦", "05-01": "劳动节", "10-01": "国庆节" };
const lunarNames = {
  正月1: "春节",
  正月15: "元宵节",
  五月5: "端午节",
  七月7: "七夕",
  八月15: "中秋节",
  九月9: "重阳节",
  腊月8: "腊八节",
};
export function festival(date, lunar) {
  const year = +date.slice(0, 4),
    md = date.slice(5);
  if (year >= 2001 && date.slice(5, 7) === "04" && +date.slice(-2) === getQingmingDay(year)) return "清明节";
  if (lunar.dayNumber >= 29) {
    const next = lunarFor(dayOffset(date, 1));
    if (next.month === "正月" && next.dayNumber === 1) return "除夕";
  }
  return solarNames[md] || lunarNames[lunar.month + lunar.dayNumber] || "";
}
export function calendarDayLabels(date, custom, showLunar) {
  const info = lunarFor(date);
  const name = festival(date, info);
  return {
    festival: name,
    lunar: showLunar && info.month ? "农历" + info.month + info.dayLabel : "",
    label: custom?.name || name || (showLunar ? info.label : ""),
  };
}

export function policyName(item) {
  if (!item) return "";
  const suffix = item.type === "holiday" ? "放假" : "上班";
  if (!item.name) return item.type === "holiday" ? "放假" : "调休上班";
  return item.name.includes(suffix) ? item.name : item.name + " · " + suffix;
}
