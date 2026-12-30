// 四象限中的「不重要不紧急」，沿用已有的象限编号。
export const DEFAULT_TODO_QUADRANT = 3;

export const DEFAULT_TODO_PREFERENCES = Object.freeze({ mode: "quadrant", quadrantLayout: "grid" });

export function normalizeTodoPreferences(value) {
  if (!value || !["simple", "quadrant"].includes(value.mode)
    || !["grid", "list"].includes(value.quadrantLayout)) {
    throw new Error("请选择有效的待办模式和四象限布局。");
  }
  return { mode: value.mode, quadrantLayout: value.quadrantLayout };
}
