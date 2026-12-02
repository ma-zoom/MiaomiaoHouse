const TOKEN_PATTERN = /^\d{4}$/;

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

export function getAcceptedDynamicTokens(now = new Date(), toleranceMinutes = 1) {
  const accepted = new Set();

  for (let offset = -toleranceMinutes; offset <= toleranceMinutes; offset += 1) {
    const candidateDate = new Date(now.getTime() + offset * 60 * 1000);
    accepted.add(generateDynamicToken(candidateDate));
  }

  return accepted;
}

export function isDynamicTokenValid(input, now = new Date()) {
  const token = String(input ?? "").trim();

  if (!TOKEN_PATTERN.test(token)) {
    return false;
  }

  return getAcceptedDynamicTokens(now).has(token);
}
