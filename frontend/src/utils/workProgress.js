// 进度段来自实际排班；休息不占进度宽度，未安排的加班也不展示。
export function calculateWorkProgressSegments({ now, schedule, isWorkday, isOvertimeToday }) {
  if (!isWorkday) return [];
  const seconds = value => {
    const [hours, minutes] = value.split(":").map(Number);
    return hours * 3600 + minutes * 60;
  };
  const periods = [
    { id: "morning", label: "上午", start: schedule.workStart, end: schedule.lunchStart },
    { id: "afternoon", label: "下午", start: schedule.lunchEnd, end: schedule.workEnd }
  ];
  if (isOvertimeToday) periods.push({ id: "evening", label: "晚上", start: schedule.overtimeStart, end: schedule.overtimeEnd });
  const current = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const segments = periods.map(period => {
    const start = seconds(period.start);
    const end = seconds(period.end);
    const durationSeconds = end - start;
    const workedSeconds = Math.max(0, Math.min(current, end) - start);
    return { ...period, durationSeconds, workedSeconds, isCurrent: current >= start && current < end };
  }).filter(segment => segment.durationSeconds > 0);
  const totalSeconds = segments.reduce((sum, segment) => sum + segment.durationSeconds, 0);
  return segments.map(segment => ({
    ...segment,
    widthPercent: segment.durationSeconds / totalSeconds * 100,
    percent: segment.workedSeconds / segment.durationSeconds * 100,
    displayPercent: segment.workedSeconds >= segment.durationSeconds ? 100 : Math.min(99, Math.round(segment.workedSeconds / segment.durationSeconds * 100))
  }));
}
