import { normalizeDocSchedulePeriodStart } from "../../../shared/docScheduleDate.mjs";

export function weeklyScheduleDate(periodStart) {
  const period = normalizeDocSchedulePeriodStart(periodStart);
  if (!period) throw new Error("周报开始日期无效，请刷新后重试");
  const [year, month, day] = period.split("-");
  return `${Number(year) + 5000}-${month}-${day}`;
}

// An empty historical week must be initialized in that week, never in today's week.
export async function loadWeeklyWorkspace({ periodStart, list, create, id }) {
  const response = await list(periodStart);
  if (response.items?.length) return response.items;
  const initial = {
    id: id(), schedule_date: weeklyScheduleDate(periodStart), record_type: "weekly",
    period_start: periodStart, block_type: "text", content: "", completed: false,
    parent_category: "本周", category: "本周计划", sequence: 1000
  };
  const result = await create(initial);
  return [result.item || initial];
}

const todoKey = (block) => JSON.stringify([
  block.parent_category || "默认", block.category || "常规", String(block.content || "").trim()
]);

export function planWeeklyTodoImport(source, target, periodStart, id) {
  // A completed destination row also means that this task has already been imported.
  const seen = new Set(target.filter((block) => block.block_type === "todo").map(todoKey));
  let sequence = target.reduce((max, block) => Math.max(max, Number(block.sequence) || 0), 0);
  const rows = [];
  const matching = [];
  for (const block of source) {
    if (block.block_type !== "todo" || block.completed || !String(block.content || "").trim()) continue;
    matching.push(block);
    const key = todoKey(block);
    if (seen.has(key)) continue;
    seen.add(key);
    sequence += 1000;
    rows.push({
      id: id(), schedule_date: weeklyScheduleDate(periodStart), record_type: "weekly",
      period_start: periodStart, block_type: "todo", content: block.content, completed: false,
      parent_category: block.parent_category || "默认", category: block.category || "常规",
      todo_time: block.todo_time || null, sequence
    });
  }
  return { rows, matching };
}

export function isEmptyWeeklyPlaceholder(block) {
  return ((block.parent_category === "本周" && block.category === "本周计划")
    || (block.parent_category === "默认" && block.category === "常规"))
    && block.block_type === "text" && !String(block.content || "").trim()
    && !block.completed && !block.todo_time;
}
