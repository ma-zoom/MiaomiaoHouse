import { isDeepStrictEqual } from "node:util";

// 旧表没有独立的实例版本，版本及原始字段另由迁移清单逐行核对。
function difference(a, b) {
  for (const field of [
    "itemId",
    "originalDate",
    "ownerUserId",
    "visibility",
    "kind",
    "date",
    "start",
    "end",
    "title",
    "location",
    "notes",
    "repeat",
    "until",
    "quadrant",
    "sortOrder",
    "version",
    "reminder",
  ]) {
    if (!isDeepStrictEqual(a[field], b[field])) return field;
  }
  return null;
}

// 仅供开发对账。allowedKeys 应由独立的可见范围样例给出，报告不得包含标题、备注等正文。
export function compareAgendaDay({ userId, date, expected, actual, allowedKeys, compareFields = false }) {
  const key = (row) => (row.workspaceId ?? "private") + "/" + row.occurrenceKey;
  const remaining = new Map(expected.map((row) => [key(row), row]));
  const differences = [];
  function report(row, reason) {
    differences.push({
      userId,
      date,
      workspaceId: row.workspaceId,
      occurrenceKey: row.occurrenceKey,
      reason,
    });
  }

  for (const row of actual) {
    const previous = remaining.get(key(row));
    if (!allowedKeys.has(row.occurrenceKey)) report(row, "hidden");
    else if (!previous) report(row, "extra");
    else if (previous.status !== row.status) report(row, "status");
    else if (compareFields) {
      const field = difference(previous, row);
      if (field) report(row, field);
    }
    remaining.delete(key(row));
  }
  for (const row of remaining.values()) report(row, "missing");
  return differences;
}
