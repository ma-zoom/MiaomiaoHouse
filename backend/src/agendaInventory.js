import { digest, planAgendaMigration } from "./agendaImportPlan.js";
import { minute, upcoming } from "../../shared/calendarEvents.mjs";

function duplicate(values) {
  return new Set(values).size !== values.length;
}

// 旧清单优先采用已加入的 MAMA 共同空间。这里不调用会补写工作区的业务接口。
// 全部编号均以字符串比较。无权限或已停用的账号同样保留，用于验证拒绝访问。
export function agendaViewers(source) {
  const roles = new Set(source.roles.filter((r) => r.status === "active").map((r) => r.role_key));
  const allowed = new Set(
    source.permissions.filter((p) => p.can_access === 1).map((p) => p.role_key + "/" + p.menu_key),
  );
  const owners = new Set(source.accounts.filter((a) => Number(a.shared_owner) === 1).map((a) => a.id));
  const boards = new Map(source.workspaces.filter((w) => w.status === "active").map((w) => [w.id, w]));
  const members = new Map();
  for (const member of source.members) {
    if (!member.is_active) continue;
    const board = boards.get(member.workspace_id);
    if (!board) continue;
    const personal = board.workspace_type === "personal" && board.owner_user_id === member.user_id;
    if (!personal && !(board.workspace_type === "shared" && owners.has(board.owner_user_id))) continue;
    if (!members.has(member.user_id)) members.set(member.user_id, []);
    members.get(member.user_id).push({ board, member });
  }
  return source.accounts.map(({ id: userId, role, status }) => {
    const can = (key) =>
      status === "active" && (role === "super_admin" || (roles.has(role) && allowed.has(role + "/" + key)));
    const candidates = members.get(userId) ?? [];
    const selected =
      candidates.find((c) => c.board.workspace_type === "shared") ??
      candidates.find((c) => c.board.workspace_type === "personal");
    const viewer = { userId, canReadCalendar: can("calendar"), canReadTodos: can("personal-todo") };
    if (selected) {
      const { board, member } = selected;
      viewer.workspace = { id: board.id, type: board.workspace_type, ownerUserId: board.owner_user_id };
      viewer.membership = { userId, workspaceId: board.id, active: true, role: member.member_role };
    }
    return viewer;
  });
}

export function agendaSnapshotHash(source) {
  // 独立于批次。权限变化、已读状态、成员停用及调度进度都必须使旧的放行依据失效。
  return digest(source);
}

function bucket() {
  return {
    total: 0,
    active: 0,
    deleted: 0,
    repeating: 0,
    exceptions: 0,
    completed: 0,
    pending: 0,
    todoReminders: { none: 0, pending: 0, sent: 0, canceled: 0 },
  };
}
export function inventoryAgenda(source, options) {
  for (const key of [
    "workspaces",
    "events",
    "todos",
    "accounts",
    "roles",
    "permissions",
    "members",
    "jobs",
    "notifications",
  ]) {
    if (!Array.isArray(source[key])) throw new Error("缺少切换盘点快照 " + key);
  }
  const plan = planAgendaMigration(source, options);
  const problems = {};
  function block(code, n = 1) {
    if (n) problems[code] = (problems[code] ?? 0) + n;
  }
  for (const issue of plan.issues) block(issue.reason);
  // 原有日程按分钟保存进度。即使迁移前后字段相同，也要检查游标是否指向实际提醒。
  if (!plan.issues.length) {
    const cutoverMinute = minute(options.cutover);
    for (const row of source.events) {
      if (row.payload == null) continue;
      const data = typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload;
      const due = row.next_due == null ? null : Number(row.next_due);
      const fired = row.last_fired == null ? -Infinity : Number(row.last_fired);
      if (due !== null && (due <= fired || upcoming(data, due).at !== due)) {
        block("calendarCursor");
        continue;
      }
      // 保留应交接的逾期提醒。其余记录的游标不能跳过切换时刻或未来的第一次提醒。
      if (due === null || due >= cutoverMinute) {
        const next = upcoming(data, Math.max(cutoverMinute, fired + 1)).at;
        if (next !== due) block("calendarCursor");
      }
    }
  }
  const users = new Map(source.accounts.map((a) => [a.id, a]));
  const boards = new Map(source.workspaces.map((w) => [w.id, w]));
  const roles = new Set(source.roles.map((r) => r.role_key));
  if (
    users.size !== source.accounts.length ||
    boards.size !== source.workspaces.length ||
    duplicate(source.members.map((m) => m.workspace_id + "/" + m.user_id))
  )
    block("duplicateIdentity");
  for (const user of users.values()) {
    if (user.role !== "super_admin" && !roles.has(user.role)) block("missingRole");
  }
  const owners = new Set(),
    sharedMembers = new Set();
  for (const m of source.members) {
    const w = boards.get(m.workspace_id);
    if (!w || !users.has(m.user_id)) {
      block("orphanMember");
      continue;
    }
    if (![0, 1].includes(m.is_active) || !["owner", "editor"].includes(m.member_role)) block("invalidMember");
    if (!m.is_active) continue;
    if (w.status !== "active") block("inactiveWorkspace");
    const owner = w.owner_user_id === m.user_id;
    if (owner !== (m.member_role === "owner") || (!owner && w.workspace_type === "personal"))
      block("invalidOwner");
    if (owner) owners.add(w.id);
    if (w.workspace_type === "shared") {
      if (sharedMembers.has(m.user_id)) block("ambiguousMembership");
      sharedMembers.add(m.user_id);
    }
  }
  for (const w of boards.values()) {
    const owner = users.get(w.owner_user_id);
    if (!owner || !["personal", "shared"].includes(w.workspace_type)) block("unknownWorkspace");
    if (w.status === "active" && !owners.has(w.id)) block("missingOwnerMembership");
    if (w.workspace_type === "shared" && Number(owner?.shared_owner) !== 1) block("unknownSharedOwner");
  }
  for (const viewer of agendaViewers(source))
    if (viewer.canReadTodos && !viewer.workspace) block("noActiveWorkspace");
  const accounts = new Map(),
    workspaces = new Map();
  const totals = (map, key) => {
    if (!map.has(key)) map.set(key, bucket());
    return map.get(key);
  };
  let dueNow = 0,
    maxTitleLength = 0;
  for (const { item, occurrences, reminder } of plan.records) {
    if (!users.has(item.owner_user_id)) block("orphanItem");
    const scheduled = reminder.next_due !== null || reminder.reminder_state === "pending";
    if (
      !item.is_deleted &&
      reminder.reminder_state === "pending" &&
      (!reminder.remind_at || occurrences.some((o) => o.completion === "done"))
    )
      block("invalidPendingReminder");
    if (
      !item.is_deleted &&
      scheduled &&
      (reminder.next_due != null
        ? Number(reminder.next_due) === minute(options.cutover)
        : reminder.remind_at?.slice(0, 16) === options.cutover.replace("T", " "))
    )
      dueNow++;
    maxTitleLength = Math.max(maxTitleLength, [...(item.title ?? "")].length);
    const groups = [totals(accounts, item.owner_user_id)];
    if (item.workspace_id) groups.push(totals(workspaces, item.workspace_id));
    for (const count of groups) {
      count.total++;
      if (!item.is_deleted) count.active++;
      count.deleted += item.is_deleted;
      if (item.repeat_type !== "none") count.repeating++;
      count.exceptions += occurrences.filter((o) => o.original_key !== "once").length;
      count.completed += occurrences.filter((o) => o.completion === "done").length;
      if (!item.is_deleted && scheduled) count.pending++;
      if (reminder.reminder_state) count.todoReminders[reminder.reminder_state]++;
    }
  }
  const push = { pending: 0, sending: 0, sent: 0, canceled: 0, failed: 0, unknown: 0 };
  for (const job of source.jobs) {
    if (!Object.hasOwn(push, job.status)) block("unknownQueueState");
    else push[job.status]++;
  }
  block("pendingPush", push.pending);
  block("inFlightPush", push.sending);
  block("unconfirmedPush", push.unknown);
  block("unifiedNotices", source.notifications.filter((n) => n.type === "agenda_reminder").length);
  const groups = (map) => [...map].map(([id, counts]) => ({ id, ...counts }));
  return {
    batchId: plan.batchId,
    cutover: plan.cutover,
    manifest: plan.manifest,
    snapshotHash: agendaSnapshotHash(source),
    counts: plan.counts,
    accounts: groups(accounts),
    workspaces: groups(workspaces),
    users: users.size,
    memberships: source.members.length,
    notifications: source.notifications.length,
    push,
    dueNow,
    maxTitleLength,
    problems,
  };
}
