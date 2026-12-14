import { agendaSample } from "./agendaSample.js";
import { minute } from "../../shared/calendarEvents.mjs";

export const options = { batchId: "sample_01", cutover: "2026-12-14T00:00", pageSize: 2 };
export function legacyRows() {
  const { events, todos } = agendaSample();
  const now = "2026-12-13 09:30:12.345";
  const calendar = events.map(({ userId, id, version, data }, index) => ({
    user_id: String(userId),
    event_id: id,
    version,
    payload: data,
    mutation_hash: "a".repeat(64),
    first_day: data.event.start.slice(0, 10),
    last_day: index === 0 ? "9999-12-31" : "2026-12-22",
    next_due: index === 0 ? String(minute("2026-12-21T09:20")) : null,
    last_fired: index === 0 ? String(minute("2026-12-14T09:20")) : null,
    updated_at: now,
  }));
  calendar[0].payload.exceptions["2027-01-04"] = null;
  calendar.push({
    ...calendar[0],
    user_id: "2",
    payload: null,
    next_due: null,
    first_day: null,
    last_day: null,
  });
  const tasks = todos.map((todo, i) => ({
    ...todo,
    id: String(todo.id),
    workspace_id: "7",
    user_id: "1",
    created_by_user_id: "2",
    updated_by_user_id: "1",
    create_key: i === 0 ? "b".repeat(64) : null,
    created_at: now,
    updated_at: now,
    is_deleted: 0,
    completed: Number(todo.completed),
    carryover_since: i === 0 ? "2026-12-20" : null,
  }));
  tasks.push({
    ...tasks[1],
    id: "9007199254740993",
    workspace_id: "8",
    user_id: "2",
    content: "待".repeat(500),
    is_deleted: 1,
    reminder_state: "canceled",
    updated_by_user_id: null,
  });
  return {
    workspaces: [
      { id: "7", owner_user_id: "1", workspace_type: "shared", status: "active" },
      { id: "8", owner_user_id: "2", workspace_type: "personal", status: "active" },
    ],
    events: calendar,
    todos: tasks,
  };
}
