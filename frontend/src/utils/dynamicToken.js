export function getChineseWeekNumber(date = new Date()) {
  const rawWeek = date.getDay();
  return rawWeek === 0 ? 7 : rawWeek;
}

export function generateDynamicToken(date = new Date()) {
  const yy = date.getFullYear() % 100;
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hour = date.getHours();
  const minute = date.getMinutes();
  const week = getChineseWeekNumber(date);
  const firstPart = yy + month + day;
  const secondPart = hour + minute + week;

  return [
    String(firstPart % 100).padStart(2, "0"),
    String(secondPart % 100).padStart(2, "0")
  ].join("");
}
