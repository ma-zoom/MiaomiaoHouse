export const DEFAULT_WORK_SCHEDULE = {
  workStart: "08:30",
  workEnd: "18:00",
  lunchStart: "12:00",
  lunchEnd: "13:30",
  overtimeEnabled: true,
  overtimeDays: [1, 2, 4], // 默认周一(1)、周二(2)、周四(4)加班
  dinnerStart: "18:00",
  dinnerEnd: "19:00",
  overtimeStart: "19:00",
  overtimeEnd: "20:30",
  showEarnings: false,
  salaryMode: "monthly",
  salaryAmount: 0,
  monthlyWorkDays: 21.75,
  overtimeHourlyRate: 0
};

export const WORK_SALARY_MODES = [
  { value: "monthly", label: "月薪", unit: "月" },
  { value: "daily", label: "日薪", unit: "天" },
  { value: "hourly", label: "时薪", unit: "小时" }
];
export function cloneWorkSchedule(schedule) {
  return { ...schedule, overtimeDays: [...schedule.overtimeDays] };
}

export function validateWorkSchedule(schedule) {
  if (!schedule || typeof schedule !== "object" || Array.isArray(schedule)) return { field: "", message: "工时配置格式无效" };
  const fields = {
    workStart: "上班时间", workEnd: "下班时间",
    lunchStart: "午休开始时间", lunchEnd: "午休结束时间",
    dinnerStart: "晚休开始时间", dinnerEnd: "晚休结束时间",
    overtimeStart: "加班开始时间", overtimeEnd: "加班结束时间"
  };
  const required = schedule.overtimeEnabled ? Object.keys(fields) : ["workStart", "workEnd", "lunchStart", "lunchEnd"];
  for (const field of required) {
    if (typeof schedule[field] !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule[field])) {
      return { field, message: `请填写有效的${fields[field]}` };
    }
  }
  if (typeof schedule.overtimeEnabled !== "boolean" || !Array.isArray(schedule.overtimeDays) || schedule.overtimeDays.length > 7 || schedule.overtimeDays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) {
    return { field: "overtimeEnabled", message: "加班排班数据无效，请重新设置" };
  }
  const n = Object.fromEntries(required.map(field => [field, timeStrToMinutes(schedule[field])]));
  if (n.workEnd <= n.workStart) return { field: "workEnd", message: "下班时间必须晚于上班时间，暂不支持跨日排班" };
  if (n.lunchStart < n.workStart || n.lunchStart >= n.workEnd) return { field: "lunchStart", message: "午休开始时间需在上下班时间之间" };
  if (n.lunchEnd < n.lunchStart || n.lunchEnd > n.workEnd) return { field: "lunchEnd", message: "午休结束不能早于午休开始，也不能晚于下班" };
  if (n.lunchStart - n.workStart + n.workEnd - n.lunchEnd <= 0) return { field: "lunchEnd", message: "午休不能占满全部工作时间" };
  if (schedule.overtimeEnabled) {
    if (n.dinnerStart < n.workEnd) return { field: "dinnerStart", message: "晚休开始不能早于常规下班时间" };
    if (n.dinnerEnd < n.dinnerStart) return { field: "dinnerEnd", message: "晚休结束不能早于晚休开始" };
    if (n.overtimeStart < n.dinnerEnd) return { field: "overtimeStart", message: "加班开始不能早于晚休结束" };
    if (n.overtimeEnd <= n.overtimeStart) return { field: "overtimeEnd", message: "加班结束必须晚于开始，暂不支持跨日排班" };
  }
  if (typeof schedule.showEarnings !== "boolean") return { field: "showEarnings", message: "收入展示设置无效，请重新设置" };
  if (schedule.showEarnings) {
    if (!WORK_SALARY_MODES.some(mode => mode.value === schedule.salaryMode)) return { field: "salaryMode", message: "请选择有效的薪资计费方式" };
    for (const [field, label] of [["salaryAmount", "薪资金额"], ["overtimeHourlyRate", "加班时薪"]]) {
      const value = schedule[field];
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100000000 || Math.abs(value * 100 - Math.round(value * 100)) > 0.00001) {
        return { field, message: `${label}需为 0 至 100000000 元，最多保留两位小数` };
      }
    }
    if (schedule.salaryMode === "monthly" && (typeof schedule.monthlyWorkDays !== "number" || !Number.isFinite(schedule.monthlyWorkDays) || schedule.monthlyWorkDays <= 0 || schedule.monthlyWorkDays > 31 || Math.abs(schedule.monthlyWorkDays * 100 - Math.round(schedule.monthlyWorkDays * 100)) > 0.00001)) {
      return { field: "monthlyWorkDays", message: "月计薪天数需大于 0 且不超过 31，最多保留两位小数" };
    }
  }
  return null;
}

function timeStrToMinutes(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function normalizeWorkSchedule(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("工时配置格式无效");
  const schedule = Object.fromEntries(Object.keys(DEFAULT_WORK_SCHEDULE).map(key => [key, input[key] ?? DEFAULT_WORK_SCHEDULE[key]]));
  const invalid = validateWorkSchedule(schedule);
  if (invalid) throw Object.assign(new Error(invalid.message), { field: invalid.field });
  // 非活动字段也保存为可用值，避免将无效隐藏表单写入数据库。
  if (!schedule.overtimeEnabled) {
    for (const key of ["dinnerStart", "dinnerEnd", "overtimeStart", "overtimeEnd"]) {
      if (typeof schedule[key] !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule[key])) schedule[key] = DEFAULT_WORK_SCHEDULE[key];
    }
  }
  if (!schedule.showEarnings) {
    if (!WORK_SALARY_MODES.some(mode => mode.value === schedule.salaryMode)) schedule.salaryMode = DEFAULT_WORK_SCHEDULE.salaryMode;
    for (const key of ["salaryAmount", "overtimeHourlyRate"]) {
      if (!validDecimal(schedule[key], 0, 100000000)) schedule[key] = DEFAULT_WORK_SCHEDULE[key];
    }
  }
  if (schedule.salaryMode !== "monthly" && !validDecimal(schedule.monthlyWorkDays, 0.01, 31)) schedule.monthlyWorkDays = DEFAULT_WORK_SCHEDULE.monthlyWorkDays;
  if (!schedule.showEarnings && !validDecimal(schedule.monthlyWorkDays, 0.01, 31)) schedule.monthlyWorkDays = DEFAULT_WORK_SCHEDULE.monthlyWorkDays;
  schedule.overtimeDays = [...new Set(schedule.overtimeDays)].sort((a, b) => a - b);
  return cloneWorkSchedule(schedule);
}

function validDecimal(value, min, max) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max && Math.abs(value * 100 - Math.round(value * 100)) <= 0.00001;
}

export function normalizeWorkPreferences(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("设置格式无效");
  if (!Number.isInteger(input.revision) || input.revision < 0 || input.revision > 2147483646) throw new Error("设置版本号无效，请重新加载后重试");
  const schedule = normalizeWorkSchedule(input.schedule);
  const dates = input.skippedOvertimeDates;
  if (!Array.isArray(dates) || dates.length > 366 || dates.some(date => {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return true;
    const parsed = new Date(`${date}T00:00:00Z`);
    return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date;
  })) throw new Error("跳过加班日期无效，最多支持 366 个日期");
  return { schedule, skippedOvertimeDates: [...new Set(dates)].sort(), revision: input.revision };
}
