// 前端待办行、普通待办和统一事项使用同一规则。完成状态、更新时间和象限均不参与排序。
export function orderedTodos(rows, ids = []) {
  const ranks = new Map(ids.map((id, index) => [id, index]));
  const kind = { allDay: 0, timed: 1, date: 2 };
  const key = row => String(row.occurrenceKey ?? row.id);
  const rank = row => ranks.get(key(row)) ?? ranks.size;
  return [...rows].sort((a, b) => {
    const saved = rank(a) - rank(b);
    if (saved) return saved;
    const x = a.entry ?? a, y = b.entry ?? b;
    if (x.occurrenceKey && y.occurrenceKey) {
      return kind[x.kind] - kind[y.kind] || (x.start ?? "").localeCompare(y.start ?? "")
        || x.sortOrder - y.sortOrder || x.occurrenceKey.localeCompare(y.occurrenceKey, "en");
    }
    return a.sort_order - b.sort_order || Number(a.id) - Number(b.id);
  });
}
