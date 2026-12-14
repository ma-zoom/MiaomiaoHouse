import { minute, upcoming } from "../../shared/calendarEvents.mjs";
import { calendarData, keyFor, master, occurrenceRow, resolveInstance } from "./agendaDomain.js";
import { dueMinute } from "./agendaDeliveryStore.js";
import { agendaAccess } from "./agendaProjection.js";
import { MemoryNotificationStore } from "./notificationStore.js";

export function shanghaiTime(ms = Date.now()) {
  return new Date(ms + 480 * 60000).toISOString().slice(0, 23).replace("T", " ");
}
export function deliveryTime(entry) {
  const raw = entry.reminder.at.replace("T", " ");
  return raw.slice(0, 19).padEnd(19, ":00") + "." + raw.slice(20).padEnd(3, "0");
}

export async function allowed(tx, viewer, workspaceId) {
  if (!viewer) return false;
  if (workspaceId == null) return viewer.canReadCalendar === true;
  if (!viewer.canReadTodos) return false;
  const { workspace, userId } = agendaAccess(viewer, { view: "list" });
  return (
    !!workspace &&
    workspace.workspaceId === String(workspaceId) &&
    (await tx.checkWorkspace(userId, workspace, false))
  );
}

async function recipients(tx, record, services) {
  const { item } = record;
  const ids =
    item.visibility === "shared"
      ? (await services.todoStore.getWorkspaceMembers(Number(item.workspace_id))).map((m) => String(m.userId))
      : [item.owner_user_id];
  const active = [];
  for (const id of new Set(ids)) {
    const viewer = await services.viewerFor(id);
    if (String(viewer?.userId) !== id || !(await allowed(tx, viewer, item.workspace_id))) continue;
    if (
      item.workspace_id &&
      (String(viewer.workspace.ownerUserId) !== item.owner_user_id ||
        viewer.workspace.type !== item.visibility)
    )
      continue;
    active.push(id);
  }
  return active;
}

async function dispatchRecord(tx, services, id, time, now, sent) {
  const record = await tx.getRecord(id, true);
  if (!record || record.item.is_deleted) return;
  const { item, reminder } = record;
  const first = dueMinute(record);
  if (first == null || first > now) return;
  let cursor = Math.max(first, reminder.last_fired == null ? first : Number(reminder.last_fired) + 1);
  const data = calendarData(record, true);
  const base = master(record);
  let recipientsForItem;
  // 避免长时间停机后无限系列占用一个事务。每轮提交新的处理进度。
  for (let group = 0; group < 128; group++) {
    const next = upcoming(data, cursor);
    reminder.next_due = next.at == null ? null : String(next.at);
    if (next.at == null || next.at > now) break;
    const entries = next.items.map((candidate) => {
      const day = base.repeat === "none" ? "once" : (candidate.originalDate ?? candidate.start.slice(0, 10));
      const row = record.occurrences.find((r) => r.original_key === day);
      return resolveInstance(record, row?.occurrence_key ?? keyFor(record, day));
    });
    let wait = false;
    for (const { entry, day, row } of entries) {
      if (entry.status !== "open" || (entry.end && entry.end <= time.slice(0, 16).replace(" ", "T")))
        continue;
      const due = deliveryTime(entry);
      if (due > time) {
        wait = true;
        continue;
      }
      const version = reminder.version;
      const previous = await tx.peers(entry.occurrenceKey, version);
      // 通知清空后投递凭据保留。整个收件人集合一次提交，不给事后加入的成员补发。
      if (!previous.length) {
        recipientsForItem ??= await recipients(tx, record, services);
        for (const userId of recipientsForItem) {
          const notice = await services.notificationStore.create(
            {
              userId,
              type: "agenda_reminder",
              title: item.workspace_id ? "待办提醒" : "日程提醒",
              body: entry.title,
              todoDate: entry.date,
            },
            tx.connection,
          );
          sent.push(notice);
          await tx.saveDelivery({
            occurrence_key: entry.occurrenceKey,
            reminder_version: version,
            user_id: userId,
            item_id: item.item_id,
            workspace_id: item.workspace_id,
            due_at: due,
            notification_id: String(notice.id),
          });
          // 私人日程维持原渠道。共同和个人清单复用设备绑定及 15 分钟有效期。
          if (item.workspace_id && services.pushStore) {
            await services.pushStore.enqueue(
              notice,
              { workspace_id: item.workspace_id, remind_at: due },
              Number(userId),
              tx.connection,
            );
          }
        }
      }
      const persisted = row ?? occurrenceRow(record, day);
      if (!row) record.occurrences.push(persisted);
      const delivered = previous.length || recipientsForItem?.length;
      persisted.override_payload = {
        ...persisted.override_payload,
        ...(delivered ? { firedVersion: version } : { suppressed: true }),
      };
      persisted.version++;
      if (base.repeat === "none" && reminder.remind_at)
        reminder.reminder_state = delivered ? "sent" : "canceled";
    }
    if (wait) break;
    reminder.last_fired = String(next.at);
    cursor = next.at + 1;
    reminder.next_due = String(cursor);
  }
  if (base.repeat === "none" && reminder.next_due === null && reminder.reminder_state === "pending")
    reminder.reminder_state = "canceled";
  await tx.put(record);
}

export async function dispatchAgendaReminders(services, time = shanghaiTime(), limit = 50) {
  const { store, notificationStore, pushStore } = services;
  const now = minute(time.slice(0, 16).replace(" ", "T"));
  await notificationStore.ensureSchema();
  if (pushStore) await pushStore.ensureSchema();
  const ids = await store.transaction((tx) => tx.dueAgenda(now, limit, time));
  const result = [];
  let firstFailure;
  for (const id of ids) {
    const sent = [];
    try {
      await store.transaction((tx) => dispatchRecord(tx, services, id, time, now, sent));
      result.push(...sent);
    } catch (error) {
      // MySQL 将通知、推送排队、凭据和进度放在同一事务。内存通知存储独立，失败时撤回本批新增通知。
      if (notificationStore instanceof MemoryNotificationStore) {
        const rollback = new Set(sent.map((n) => n.id));
        notificationStore.notifications = notificationStore.notifications.filter((n) => !rollback.has(n.id));
      }
      firstFailure ??= error;
    }
  }
  // 某条待办损坏或排队失败时，仍处理同批其他事项，已提交的投递由凭据保护。
  if (firstFailure) throw firstFailure;
  return result;
}

export function startAgendaScheduler(services, { enabled, intervalMs = 15000, logger = console } = {}) {
  let running = false,
    stopped = false;
  async function tick(time) {
    if (running || stopped) return;
    running = true;
    try {
      return await dispatchAgendaReminders(services, time);
    } catch (error) {
      logger.error?.("事项提醒处理失败", { code: error.code ?? "AGENDA_REMINDER_ERROR" });
    } finally {
      running = false;
    }
  }
  const timer = enabled ? setInterval(() => void tick(), intervalMs) : null;
  timer?.unref?.();
  return {
    tick,
    stop() {
      stopped = true;
      if (timer) clearInterval(timer);
    },
  };
}
