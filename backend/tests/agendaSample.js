// 与开发前分析第 7 节一致。每次创建独立快照，避免测试之间共享实例状态。
export const monday = "2026-12-21";

export function viewer(userId = 1) {
  return {
    userId,
    canReadCalendar: true,
    canReadTodos: true,
    workspace: { id: 7, type: "shared", ownerUserId: 1 },
    membership: { userId, workspaceId: 7, active: true },
  };
}

export function agendaSample() {
  const meeting = {
    title: "产品评审",
    start: monday + "T09:30",
    end: monday + "T10:30",
    allDay: false,
    repeat: "weekly",
    reminder: 10,
    location: "会议室",
    notes: "内部资料",
  };
  const night = {
    title: "跨天事项",
    start: monday + "T23:00",
    end: "2026-12-22T01:00",
    allDay: false,
    repeat: "none",
    reminder: null,
  };
  const moved = { ...meeting, repeat: "none", start: "2026-12-29T09:30", end: "2026-12-29T10:30" };
  const todo = {
    id: 12,
    workspace_id: 7,
    todo_date: monday,
    content: "交周报",
    completed: false,
    sort_order: 2,
    quadrant: null,
    revision: 3,
    overflow_mode: "carryover",
    remind_at: "2026-12-21 14:50:27.123",
    reminder_state: "pending",
  };
  return {
    cutover: "2026-12-14T00:00",
    events: [
      {
        userId: 1,
        id: "317604a9-f41a-4748-b836-e5e82ad2afc1",
        version: 2,
        data: { event: meeting, exceptions: { "2026-12-28": moved } },
      },
      {
        userId: 1,
        id: "317604a9-f41a-4748-b836-e5e82ad2afc2",
        version: 1,
        data: { event: night, exceptions: {} },
      },
    ],
    todos: [
      todo,
      {
        ...todo,
        id: 13,
        content: "归还投影仪",
        completed: true,
        quadrant: 3,
        sort_order: 3,
        reminder_state: "sent",
      },
    ],
    states: new Map(),
  };
}

export function query(view = "calendar", from = monday, to = from) {
  return { view, from, to, calendarWorkspaceId: "7" };
}
