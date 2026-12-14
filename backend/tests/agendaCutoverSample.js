import { legacyRows } from "./agendaLegacySample.js";
import { addDays, minute } from "../../shared/calendarEvents.mjs";

export const rehearsalOptions = {
  batchId: "cutover_verification",
  cutover: "2026-12-21T09:20",
  pageSize: 100,
};
export function cutoverSample(extra = 0) {
  const source = legacyRows();
  source.events[0].last_fired = null;
  source.accounts = ["super_admin", "user", "todo", "user", "calendar"].map((role, i) => ({
    id: String(i + 1),
    role,
    status: i === 3 ? "disabled" : "active",
    shared_owner: Number(i === 0),
  }));
  source.roles = ["super_admin", "user", "todo", "calendar"].map((role_key) => ({
    role_key,
    status: "active",
  }));
  source.permissions = [
    ["user", "calendar"],
    ["user", "personal-todo"],
    ["calendar", "calendar"],
    ["todo", "personal-todo"],
  ].map(([role_key, menu_key]) => ({ role_key, menu_key, can_access: 1 }));
  source.workspaces.push({ id: "9", owner_user_id: "3", workspace_type: "personal", status: "active" });
  source.members = [
    ["7", "1", "owner"],
    ["7", "2", "editor"],
    ["8", "2", "owner"],
    ["9", "3", "owner"],
  ].map(([workspace_id, user_id, member_role]) => ({ workspace_id, user_id, member_role, is_active: 1 }));
  source.notifications = [];
  source.jobs = [];
  // 恰好到期的共同待办与私人日程；另含同名、历史、撤销共享后才能看到的个人待办。
  const task = (id, workspace_id, user_id, patch = {}) => ({
    ...source.todos[0],
    id: String(id),
    workspace_id,
    user_id,
    created_by_user_id: user_id,
    updated_by_user_id: user_id,
    create_key: null,
    carryover_since: null,
    reminder_state: "none",
    remind_at: null,
    ...patch,
  });
  source.todos.push(
    task(14, "7", "1", { remind_at: "2026-12-21 09:20:00.000", reminder_state: "pending" }),
    task(15, "8", "2", { content: "切换成员后可见" }),
    task(16, "9", "3", { content: "个人清单" }),
  );
  const history = structuredClone(source.events[1]);
  history.user_id = "5";
  history.first_day = "2026-12-10";
  history.last_day = "2026-12-11";
  history.payload.event.start = "2026-12-10T23:00";
  history.payload.event.end = "2026-12-11T01:00";
  source.events.push(history);
  const future = structuredClone(source.events[0]);
  future.user_id = "2";
  future.event_id = "317604a9-f41a-4748-b836-e5e82ad2afc3";
  future.payload.exceptions["2027-01-11"] = {
    ...future.payload.exceptions["2026-12-28"],
    start: "2026-12-25T16:00",
    end: "2026-12-25T17:00",
    reminder: null,
  };
  future.last_fired = String(minute("2026-12-21T09:20"));
  // 28 日已改到 29 日。
  future.next_due = String(minute("2026-12-29T09:20"));
  source.events.push(future);
  for (let index = 0; index < extra; index++) {
    const [ws, owner] = [
      ["7", "1"],
      ["8", "2"],
      ["9", "3"],
    ][index % 3];
    source.todos.push(
      task(100 + index, ws, owner, {
        content: "合成待办 " + index,
        todo_date: addDays("2026-12-21", (index % 135) - 45),
        completed: Number(index % 4 === 0),
        is_deleted: Number(index % 17 === 0),
        quadrant: (index % 4) + 1,
        sort_order: index,
      }),
    );
  }
  return source;
}
