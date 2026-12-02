import crypto from "node:crypto";

// Move the entire daily subcategory while keeping row identities and the source snapshot.
export function planDailyCategoryTransfer(userId, dailyItems, weeklyItems, input) {
  const expected = new Set(input.expected_ids);
  const matches = (item, parent) => (item.parent_category || "默认") === parent && (item.category || "常规") === input.category;
  if (input.expected_ids.every((id) => weeklyItems.some((item) => item.id === id && matches(item, input.target_parent)))) {
    return { dailyItems, weeklyItems, movedIds: [...expected], alreadyMoved: true, changedItems: [], placeholder: null };
  }
  const source = dailyItems.filter((item) => matches(item, input.parent_category))
    .sort((a, b) => Number(a.sequence) - Number(b.sequence) || String(a.id).localeCompare(String(b.id)));
  if (!source.length || source.length !== expected.size || source.some((item) => !expected.has(item.id))) return { conflict: "source_changed" };
  let sequence = Math.max(0, ...weeklyItems.map((item) => Number(item.sequence) || 0));
  const changedItems = source.map((item) => ({ ...item, schedule_date: input.target_date, record_type: "weekly",
    period_start: input.period_start, parent_category: input.target_parent, sequence: (sequence += 1000) }));
  const remaining = dailyItems.filter((item) => !expected.has(item.id));
  const placeholder = remaining.length ? null : {
    id: crypto.randomUUID(), user_id: userId, schedule_date: input.source_date, record_type: "daily", period_start: null,
    parent_category: "默认", category: "常规", block_type: "text", content: "", completed: false, todo_time: null, sequence: 1000, is_deleted: false
  };
  return { dailyItems: placeholder ? [placeholder] : remaining, weeklyItems: [...weeklyItems, ...changedItems],
    movedIds: source.map((item) => item.id), alreadyMoved: false, changedItems, placeholder };
}
