import { getDocScheduleWeekdays } from "../../../shared/docScheduleTiming.mjs";

// Keep the legacy weekly grouping date at the boundary; always send explicit record metadata.
export function getDocScheduleTransferTarget(block, { today, weeklyPeriodStart }) {
  if (!String(block.content || "").trim() && !block.completed && !block.todo_time) return null;
  if (block.record_type === "weekly") {
    return { record_type: "daily", period_start: null, schedule_date: today };
  }
  if ((block.record_type || "daily") !== "daily" || block.schedule_date !== today || !weeklyPeriodStart) return null;
  const [year, month, day] = weeklyPeriodStart.split("-");
  return {
    record_type: "weekly",
    period_start: weeklyPeriodStart,
    schedule_date: `${Number(year) + 5000}-${month}-${day}`
  };
}

export function getDocScheduleBlockPayload(block) {
  return {
    schedule_date: block.schedule_date,
    record_type: block.record_type || "daily",
    period_start: block.period_start || null,
    block_type: block.block_type,
    content: block.content,
    completed: block.completed,
    parent_category: block.parent_category || "默认",
    category: block.category || "常规",
    todo_time: block.todo_time || null,
    sequence: block.sequence
  };
}

export function createPendingWriteTracker() {
  const pending = new Set();
  return {
    track(operation) {
      const promise = Promise.resolve().then(operation);
      pending.add(promise);
      promise.then(() => pending.delete(promise), () => pending.delete(promise));
      return promise;
    },
    async drain() {
      let failure;
      while (pending.size > 0) {
        const results = await Promise.allSettled([...pending]);
        failure ||= results.find((result) => result.status === "rejected");
      }
      if (failure) throw failure.reason;
    }
  };
}

export async function transferDocScheduleBlock({
  token, block, target, localBlocks, listBlocks, updateBlock, beforeMove
}) {
  const response = target.record_type === "weekly"
    ? await listBlocks(token, null, null, { recordType: "weekly", periodStart: target.period_start })
    : await listBlocks(token, target.schedule_date, target.schedule_date, { recordType: "daily" });
  const targetItems = response.items || [];
  const movingToDaily = block.record_type === "weekly" && target.record_type === "daily";
  const destinationCategory = movingToDaily ? {
    parent_category: target.parent_category || "默认",
    category: target.category || "常规"
  } : {};
  if (movingToDaily && (Object.hasOwn(target, "parent_category") || Object.hasOwn(target, "category"))) {
    const categoryExists = targetItems.some((item) =>
      (item.parent_category || "默认") === destinationCategory.parent_category
      && (item.category || "常规") === destinationCategory.category);
    const emptyDefault = targetItems.length === 0
      && destinationCategory.parent_category === "默认" && destinationCategory.category === "常规";
    if (!categoryExists && !emptyDefault) throw new Error("今天的目标分类已变化，请刷新分类后重新选择。");
  }
  const targetById = new Map(targetItems.map((item) => [item.id, item]));
  for (const item of localBlocks) {
    if (item.schedule_date === target.schedule_date) targetById.set(item.id, item);
  }
  const sequence = Math.max(0, ...[...targetById.values()].filter((item) => item.id !== block.id).map((item) => Number(item.sequence) || 0)) + 1000;
  const alreadyAtDestination = (block.record_type || "daily") === target.record_type && block.schedule_date === target.schedule_date;
  if (beforeMove && !alreadyAtDestination) await beforeMove();
  // A single update moves the existing ID. Neither source content nor target rows are deleted.
  const result = await updateBlock(token, block.id, {
    ...getDocScheduleBlockPayload(block),
    ...target,
    ...destinationCategory,
    todo_time: target.record_type !== "weekly" && getDocScheduleWeekdays(block.todo_time).length
      ? null
      : block.todo_time || null,
    sequence
  });
  return { item: result.item, targetItems };
}
