export function readTodoNotificationTarget(search) {
  const params = new URLSearchParams(search);
  const todoId = Number(params.get("todoId"));
  const todoDate = params.get("date") || "";
  const workspaceId = Number(params.get("workspaceId")) || null;
  if (!Number.isSafeInteger(todoId) || todoId <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(todoDate)) return null;
  const date = new Date(`${todoDate}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== todoDate) return null;
  return { todoId, todoDate, workspaceId };
}
