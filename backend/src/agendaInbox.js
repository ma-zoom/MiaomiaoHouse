import { agendaDetail } from "./agendaService.js";
import { check } from "./agendaDomain.js";
import { allowed, deliveryTime } from "./agendaReminders.js";
import { buildTodoPushContent } from "./todoPushContent.js";
import { agendaSourceId } from "./agendaProjection.js";

const missing = "事项提醒已清除或不再可用";
export function createAgendaInbox({ store, viewerFor, notificationStore }) {
  async function links(userId) {
    await notificationStore.ensureSchema();
    const viewer = await viewerFor(userId);
    if (!viewer || String(viewer.userId) !== String(userId)) return new Map();
    return store.transaction(async (tx) => {
      const map = new Map(),
        permissions = new Map();
      for (const row of await tx.inbox(userId, notificationStore.notifications)) {
        const workspace = row.workspace_id;
        if (!permissions.has(workspace)) permissions.set(workspace, await allowed(tx, viewer, workspace));
        if (!permissions.get(workspace)) continue;
        const id = Number(row.notification_id);
        map.set(id, row);
      }
      return map;
    });
  }

  async function detail(viewer, id) {
    check(/^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)), missing, 404);
    const link = (await links(viewer.userId)).get(Number(id));
    check(link && !link.legacy, missing, 404);
    const { entry } = await agendaDetail(store, viewer, link.item_id, {
      view: link.workspace_id ? "list" : "calendar",
      occurrenceKey: link.occurrence_key,
    });
    check(entry.workspaceId === link.workspace_id, missing, 404);
    return { entry, version: link.reminder_version, dueAt: link.due_at };
  }

  async function push(row) {
    const viewer = await viewerFor(row.user_id);
    if (!viewer) return null;
    try {
      const { entry, version, dueAt } = await detail(viewer, row.notification_id);
      if (
        entry.workspaceId !== String(row.workspace_id) ||
        entry.status !== "open" ||
        entry.reminder?.state !== "sent" ||
        entry.reminder.sentVersion !== version ||
        deliveryTime(entry) !== dueAt
      )
        return null;
      return {
        ...buildTodoPushContent({ content: entry.title, todoDate: entry.date, remindAt: dueAt }),
        tag: "ma-notification-" + row.notification_id,
        url:
          "/personal-todo?agendaNotice=" +
          row.notification_id +
          "&date=" +
          entry.date +
          "&workspaceId=" +
          entry.workspaceId,
      };
    } catch (error) {
      if ([403, 404, 409].includes(error.status)) return null;
      throw error;
    }
  }

  async function markPeers(userId, id, snapshot) {
    const visible = snapshot ?? (await links(userId));
    const selected = id ? [visible.get(id)] : [...visible.values()];
    for (const row of selected) {
      if (!row?.workspace_id || row.legacy) continue;
      const peers = await store.transaction((tx) => tx.peers(row.occurrence_key, row.reminder_version));
      for (const peer of peers) {
        if (peer.user_id === String(userId) || peer.workspace_id !== row.workspace_id) continue;
        const viewer = await viewerFor(peer.user_id);
        if (viewer?.workspace?.type !== "shared") continue;
        if (await store.transaction((tx) => allowed(tx, viewer, row.workspace_id))) {
          await notificationStore.markRead(peer.user_id, peer.notification_id);
        }
      }
    }
  }
  // 切换前已在排队的待办仍需按原编号复核，禁止向已撤权或已改期的设备补发。
  async function legacyPush(row) {
    const viewer = await viewerFor(row.user_id);
    if (!viewer?.canReadTodos || !Number.isSafeInteger(Number(row.todo_id))) return false;
    const itemId = agendaSourceId("todo/" + row.todo_id);
    try {
      const { entry } = await agendaDetail(store, viewer, itemId, {
        view: "list",
        occurrenceKey: itemId + "/once",
      });
      return (
        entry.workspaceId === String(row.workspace_id) &&
        entry.status === "open" &&
        entry.reminder?.state === "sent" &&
        !entry.reminder.sentVersion &&
        deliveryTime(entry) === row.legacy_due
      );
    } catch (error) {
      if ([403, 404, 409].includes(error.status)) return false;
      throw error;
    }
  }
  return { links, detail, push, legacyPush, markPeers };
}
