const HOLIDAY_RULE_EFFECTIVE_YEAR = 2025;
const QINGMING_FORMULA_LAST_YEAR = 2099;

const lunarDayLabels = [
  "",
  "初一",
  "初二",
  "初三",
  "初四",
  "初五",
  "初六",
  "初七",
  "初八",
  "初九",
  "初十",
  "十一",
  "十二",
  "十三",
  "十四",
  "十五",
  "十六",
  "十七",
  "十八",
  "十九",
  "二十",
  "廿一",
  "廿二",
  "廿三",
  "廿四",
  "廿五",
  "廿六",
  "廿七",
  "廿八",
  "廿九",
  "三十"
];

let lunarFormatter;
try {
  const formatter = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", { month: "long", day: "numeric" });
  if (formatter.resolvedOptions().calendar === "chinese") lunarFormatter = formatter;
} catch {
  // 不支持农历的运行环境保留公历。
}

export function getChineseLunarInfo(date) {
  if (!lunarFormatter || !Number.isFinite(+date)) return { month: "", dayNumber: 0, dayLabel: "", label: "" };
  const parts = lunarFormatter.formatToParts(date);
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const dayValue = parts.find((part) => part.type === "day")?.value ?? "";
  const dayNumber = Number.parseInt(dayValue, 10);
  const dayLabel = lunarDayLabels[dayNumber] || dayValue;

  return {
    month,
    dayNumber,
    dayLabel,
    label: dayNumber === 1 ? month : dayLabel
  };
}

export function getChinaStatutoryHoliday(date, lunarInfo = getChineseLunarInfo(date)) {
  const year = date.getFullYear();

  if (year < HOLIDAY_RULE_EFFECTIVE_YEAR) {
    return null;
  }

  const month = date.getMonth() + 1;
  const day = date.getDate();

  if (month === 1 && day === 1) {
    return createHoliday("元旦");
  }

  if (isLunarNewYearsEve(date)) {
    return createHoliday("除夕");
  }

  if (lunarInfo.month === "正月" && lunarInfo.dayNumber >= 1 && lunarInfo.dayNumber <= 3) {
    return createHoliday("春节");
  }

  if (month === 4 && day === getQingmingDay(year)) {
    return createHoliday("清明");
  }

  if (month === 5 && (day === 1 || day === 2)) {
    return createHoliday("劳动节");
  }

  if (lunarInfo.month === "五月" && lunarInfo.dayNumber === 5) {
    return createHoliday("端午");
  }

  if (lunarInfo.month === "八月" && lunarInfo.dayNumber === 15) {
    return createHoliday("中秋");
  }

  if (month === 10 && day >= 1 && day <= 3) {
    return createHoliday("国庆");
  }

  return null;
}

export function getStatutoryHolidayExtended(date, lunarInfo = getChineseLunarInfo(date)) {
  const directHoliday = getChinaStatutoryHoliday(date, lunarInfo);
  if (directHoliday) {
    return {
      ...directHoliday,
      isDirect: true,
      isConnectedWeekend: false
    };
  }

  // 判断是否为周五/周一法定节假日相连的周末（如中秋节周五连休周六周日）
  const dayOfWeek = date.getDay(); // 0 是周日，6 是周六
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();

  if (dayOfWeek === 6) {
    // 周六：检查前一天（周五）是否是法定假
    const friday = new Date(year, month, day - 1);
    const friHoliday = getChinaStatutoryHoliday(friday);
    if (friHoliday && ["中秋", "端午", "劳动节"].includes(friHoliday.name)) {
      return {
        name: `${friHoliday.name}假`,
        fullName: `${friHoliday.name}节假期`,
        isStatutoryHoliday: true,
        isConnectedWeekend: true,
        parentHoliday: friHoliday.name,
        targetDate: `${year}-${String(friday.getMonth() + 1).padStart(2, "0")}-${String(friday.getDate()).padStart(2, "0")}`
      };
    }
  } else if (dayOfWeek === 0) {
    // 周日：检查前两天（周五）或前一天（周六）是否是法定假
    const friday = new Date(year, month, day - 2);
    const friHoliday = getChinaStatutoryHoliday(friday);
    if (friHoliday && ["中秋", "端午", "劳动节"].includes(friHoliday.name)) {
      return {
        name: `${friHoliday.name}假`,
        fullName: `${friHoliday.name}节假期`,
        isStatutoryHoliday: true,
        isConnectedWeekend: true,
        parentHoliday: friHoliday.name,
        targetDate: `${year}-${String(friday.getMonth() + 1).padStart(2, "0")}-${String(friday.getDate()).padStart(2, "0")}`
      };
    }
  }

  return null;
}

export function getYearStatutoryHolidays(year) {
  if (year < HOLIDAY_RULE_EFFECTIVE_YEAR) {
    return [];
  }

  const holidaysMap = new Map();
  const pad = (num) => String(num).padStart(2, "0");

  for (let month = 0; month < 12; month += 1) {
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = new Date(year, month, day);
      const lunarInfo = getChineseLunarInfo(date);
      const holiday = getChinaStatutoryHoliday(date, lunarInfo);
      if (holiday) {
        const dateKey = `${year}-${pad(month + 1)}-${pad(day)}`;
        const groupName = holiday.name === "除夕" ? "春节" : holiday.name;
        if (!holidaysMap.has(groupName)) {
          holidaysMap.set(groupName, {
            name: groupName,
            fullName: groupName.endsWith("节") ? groupName : `${groupName}节`,
            lunarLabel: lunarInfo.label,
            month: month + 1,
            dates: [],
            connectedDates: []
          });
        }
        const group = holidaysMap.get(groupName);
        group.dates.push({
          date: dateKey,
          dayOfWeek: date.getDay(),
          lunar: lunarInfo.label,
          specificName: holiday.name
        });
      }
    }
  }

  // 整理并补充小长假连休信息
  const result = [];
  for (const [name, info] of holidaysMap.entries()) {
    const dates = info.dates.map((d) => d.date).sort();
    const firstDate = dates[0];
    const lastDate = dates[dates.length - 1];
    let rangeText = "";
    let daysCount = dates.length;
    let desc = "";

    if (name === "中秋") {
      // 检查中秋节星期
      const midAutumnDay = new Date(firstDate);
      if (midAutumnDay.getDay() === 5) { // 周五
        const sat = new Date(midAutumnDay.getFullYear(), midAutumnDay.getMonth(), midAutumnDay.getDate() + 1);
        const sun = new Date(midAutumnDay.getFullYear(), midAutumnDay.getMonth(), midAutumnDay.getDate() + 2);
        const satKey = `${sat.getFullYear()}-${pad(sat.getMonth() + 1)}-${pad(sat.getDate())}`;
        const sunKey = `${sun.getFullYear()}-${pad(sun.getMonth() + 1)}-${pad(sun.getDate())}`;
        info.connectedDates = [satKey, sunKey];
        rangeText = `${firstDate.slice(5)} ~ ${sunKey.slice(5)}`;
        daysCount = 3;
        desc = "农历八月十五，连休周末共 3 天";
      } else {
        rangeText = `${firstDate.slice(5)}`;
        daysCount = 1;
        desc = "农历八月十五放假 1 天";
      }
    } else if (name === "端午") {
      const duanwuDay = new Date(firstDate);
      if (duanwuDay.getDay() === 5) {
        const sat = new Date(duanwuDay.getFullYear(), duanwuDay.getMonth(), duanwuDay.getDate() + 1);
        const sun = new Date(duanwuDay.getFullYear(), duanwuDay.getMonth(), duanwuDay.getDate() + 2);
        const satKey = `${sat.getFullYear()}-${pad(sat.getMonth() + 1)}-${pad(sat.getDate())}`;
        const sunKey = `${sun.getFullYear()}-${pad(sun.getMonth() + 1)}-${pad(sun.getDate())}`;
        info.connectedDates = [satKey, sunKey];
        rangeText = `${firstDate.slice(5)} ~ ${sunKey.slice(5)}`;
        daysCount = 3;
        desc = "农历五月初五，连休周末共 3 天";
      } else {
        rangeText = `${firstDate.slice(5)}`;
        daysCount = 1;
        desc = "农历五月初五放假 1 天";
      }
    } else if (name === "国庆") {
      rangeText = `${firstDate.slice(5)} ~ 10-07`;
      daysCount = 7;
      desc = "国家法定长假，连休 7 天";
    } else if (name === "春节") {
      rangeText = `${firstDate.slice(5)} ~ ${lastDate.slice(5)} (调休连休8天)`;
      daysCount = 8;
      desc = "除夕及正月初一至初三法定放假，调休连休 8 天";
    } else if (name === "劳动节") {
      rangeText = `${firstDate.slice(5)} ~ 05-05`;
      daysCount = 5;
      desc = "5月1日、2日法定放假，调休连休 5 天";
    } else if (name === "清明") {
      rangeText = `${firstDate.slice(5)}`;
      daysCount = 3;
      desc = "清明节连休 3 天";
    } else if (name === "元旦") {
      rangeText = `${firstDate.slice(5)}`;
      daysCount = 1;
      desc = "新年元旦放假 1 天";
    }

    result.push({
      key: name,
      name,
      fullName: name.endsWith("节") ? name : `${name}节`,
      lunarLabel: info.lunarLabel,
      month: info.month,
      firstDate,
      lastDate,
      rangeText,
      daysCount,
      desc,
      dates,
      connectedDates: info.connectedDates
    });
  }

  return result.sort((a, b) => a.firstDate.localeCompare(b.firstDate));
}

function isLunarNewYearsEve(date) {
  const tomorrow = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  const tomorrowLunar = getChineseLunarInfo(tomorrow);
  return tomorrowLunar.month === "正月" && tomorrowLunar.dayNumber === 1;
}

export function getQingmingDay(year) {
  if (year > QINGMING_FORMULA_LAST_YEAR) {
    return -1;
  }

  const shortYear = year % 100;
  return Math.floor(shortYear * 0.2422 + 4.81) - Math.floor(shortYear / 4);
}

function createHoliday(name) {
  return {
    name,
    isStatutoryHoliday: true
  };
}
