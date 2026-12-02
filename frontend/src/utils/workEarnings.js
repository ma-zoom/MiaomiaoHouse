// 仅按排班估算收入；以当天时间直接计算，避免定时器节流或刷新造成累计误差。
const moneyFormatters = new Map([2, 4].map(digits => [digits, new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: digits,
  maximumFractionDigits: digits
})]));

export function formatWorkMoney(amount, digits = 2) {
  return moneyFormatters.get(digits).format(amount);
}

export function formatWorkedDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  return `${Math.floor(minutes / 60)}小时${minutes % 60}分`;
}

export function calculateWorkEarnings({ now, schedule, isWorkday, isOvertimeToday }) {
  const toSeconds = time => {
    const [hours, minutes] = time.split(":").map(Number);
    return hours * 3600 + minutes * 60;
  };
  const start = toSeconds(schedule.workStart);
  const end = toSeconds(schedule.workEnd);
  const lunchStart = toSeconds(schedule.lunchStart);
  const lunchEnd = toSeconds(schedule.lunchEnd);
  const regularSeconds = lunchStart - start + end - lunchEnd;
  const currentSecond = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const elapsed = (from, to) => Math.max(0, Math.min(currentSecond, to) - from);
  const regularWorkedSeconds = isWorkday ? elapsed(start, lunchStart) + elapsed(lunchEnd, end) : 0;
  // 关闭或跳过加班时，不解析可能为空的非活动加班时间字段。
  const overtimeStart = isWorkday && isOvertimeToday ? toSeconds(schedule.overtimeStart) : 0;
  const overtimeEnd = isWorkday && isOvertimeToday ? toSeconds(schedule.overtimeEnd) : 0;
  const overtimeSeconds = overtimeEnd - overtimeStart;
  const overtimeWorkedSeconds = isWorkday && isOvertimeToday ? elapsed(overtimeStart, overtimeEnd) : 0;
  const salary = Number(schedule.salaryAmount) || 0;
  const regularDailyPay = schedule.salaryMode === "monthly"
    ? salary / (Number(schedule.monthlyWorkDays) || 21.75)
    : schedule.salaryMode === "hourly" ? salary * regularSeconds / 3600 : salary;
  const regularHourlyRate = regularDailyPay / (regularSeconds / 3600);
  const overtimeHourlyRate = Number(schedule.overtimeHourlyRate) || 0;
  const regularEarned = regularHourlyRate * regularWorkedSeconds / 3600;
  const overtimeEarned = overtimeHourlyRate * overtimeWorkedSeconds / 3600;

  return {
    regularHourlyRate,
    regularEarned,
    overtimeEarned,
    totalEarned: regularEarned + overtimeEarned,
    totalExpected: isWorkday ? regularDailyPay + overtimeHourlyRate * overtimeSeconds / 3600 : 0,
    workedSeconds: regularWorkedSeconds + overtimeWorkedSeconds,
    targetSeconds: isWorkday ? regularSeconds + overtimeSeconds : 0
  };
}
