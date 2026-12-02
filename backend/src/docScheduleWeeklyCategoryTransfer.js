import crypto from "node:crypto";
import { getDocScheduleWeekdays } from "../../shared/docScheduleTiming.mjs";

export function weeklyCategorySourceDate(periodStart) {
  return `${Number(periodStart.slice(0, 4)) + 5000}${periodStart.slice(4)}`;
}

// Plan the complete move before writing anything. The existing row IDs are retained.
export function planWeeklyCategoryTransfer(userId, weeklyItems, dailyItems, input) {
  const expected = new Set(input.expected_ids);
  const destinationMatches = (item) => (item.parent_category || "默认") === input.target_parent
    && (item.category || "常规") === input.category;
  const alreadyMoved = input.expected_ids.every((id) => dailyItems.some((item) => item.id === id && destinationMatches(item)));
  if (alreadyMoved) return { weeklyItems, dailyItems, movedIds: [...expected], alreadyMoved: true, changedItems: [], placeholder: null };

  const source = weeklyItems.filter((item) => (item.parent_category || "默认") === input.parent_category
    && (item.category || "常规") === input.category).sort((a, b) => Number(a.sequence) - Number(b.sequence) || String(a.id).localeCompare(String(b.id)));
  if (!source.length || source.length !== expected.size || source.some((item) => !expected.has(item.id))) return { conflict: "source_changed" };
  if (!dailyItems.some((item) => (item.parent_category || "默认") === input.target_parent)
    && !(dailyItems.length === 0 && input.target_parent === "默认")) return { conflict: "target_missing" };

  let sequence = Math.max(0, ...dailyItems.map((item) => Number(item.sequence) || 0));
  const changedItems = source.map((item) => ({ ...item, schedule_date: input.target_date, record_type: "daily", period_start: null,
    parent_category: input.target_parent, category: input.category,
    todo_time: getDocScheduleWeekdays(item.todo_time).length ? null : item.todo_time || null, sequence: (sequence += 1000) }));
  const remaining = weeklyItems.filter((item) => !expected.has(item.id));
  const placeholder = remaining.length ? null : {
    id: crypto.randomUUID(), user_id: userId, schedule_date: input.source_date, record_type: "weekly", period_start: input.period_start,
    parent_category: "本周", category: "本周计划", block_type: "text", content: "", completed: false, todo_time: null, sequence: 1000, is_deleted: false
  };
  return { weeklyItems: placeholder ? [placeholder] : remaining, dailyItems: [...dailyItems, ...changedItems],
    movedIds: source.map((item) => item.id), alreadyMoved: false, changedItems, placeholder };
}
