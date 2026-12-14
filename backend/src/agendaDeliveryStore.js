import { agendaSourceId } from "./agendaProjection.js";
import { minute } from "../../shared/calendarEvents.mjs";

// 旧待办没有分钟游标。只有尚未处理的指定时间提醒可从 remind_at 首次入队。
export function dueMinute({ reminder: r }) {
  if (r.next_due != null) return Number(r.next_due);
  if (r.last_fired == null && r.reminder_state === "pending" && r.remind_at)
    return minute(r.remind_at.slice(0, 16).replace(" ", "T"));
  return null;
}

export function memoryDeliveryActions(records, batches, deliveries) {
  return {
    dueAgenda(now, limit) {
      return [...records.values()]
        .filter((record) => {
          if (record.item.is_deleted || (record.ref && batches.get(record.ref.batch_id)?.status !== "active"))
            return false;
          const due = dueMinute(record);
          return due != null && due <= now;
        })
        .sort((a, b) => dueMinute(a) - dueMinute(b))
        .slice(0, limit)
        .map((r) => r.item.item_id);
    },
    inbox(userId, notifications) {
      const list = [];
      for (const n of notifications ?? []) {
        if (String(n.user_id) !== String(userId)) continue;
        const notification_id = String(n.id);
        if (n.type === "calendar_reminder") list.push({ notification_id, workspace_id: null, legacy: true });
        if (n.type === "todo_reminder" && n.todo_id) {
          const record = records.get(agendaSourceId("todo/" + n.todo_id));
          if (
            record?.item.workspace_id &&
            !record.item.is_deleted &&
            (!record.ref || batches.get(record.ref.batch_id)?.status === "active")
          )
            list.push({ notification_id, workspace_id: record.item.workspace_id, legacy: true });
        }
        if (n.type === "agenda_reminder") {
          const delivery = deliveries.get(notification_id);
          if (delivery?.user_id === String(userId)) list.push(delivery);
        }
      }
      return list;
    },
    peers(key, version) {
      return [...deliveries.values()].filter(
        (d) => d.occurrence_key === key && d.reminder_version === version,
      );
    },
    saveDelivery(row) {
      deliveries.set(String(row.notification_id), structuredClone(row));
    },
  };
}

export function sqlDeliveryActions(connection, rows) {
  const read = (sql, params) => rows(connection, sql, params);
  return {
    async dueAgenda(now, limit, time) {
      const result = await read(
        `SELECT i.item_id FROM agenda_reminders m JOIN agenda_items i ON i.item_id=m.item_id
        LEFT JOIN agenda_refs r ON r.item_id=i.item_id LEFT JOIN agenda_batches b ON b.batch_id=r.batch_id
        WHERE i.is_deleted=0 AND (r.item_id IS NULL OR b.status='active') AND
        (m.next_due<=? OR (m.next_due IS NULL AND m.last_fired IS NULL AND m.reminder_state='pending' AND m.remind_at<=?))
        ORDER BY m.next_due,m.remind_at,i.item_id LIMIT ?`,
        [now, time, limit],
      );
      return result.map((row) => row.item_id);
    },
    async inbox(userId) {
      const rows = await read(
        `SELECT d.* FROM agenda_deliveries d JOIN user_notifications n
        ON n.id=d.notification_id AND n.user_id=d.user_id WHERE d.user_id=? AND n.type='agenda_reminder'`,
        [userId],
      );
      const history = await read(
        `SELECT n.id AS notification_id,i.workspace_id,1 AS legacy
        FROM user_notifications n
        LEFT JOIN agenda_refs r ON n.type='todo_reminder' AND r.source_key=CONCAT('todo/',n.todo_id)
        LEFT JOIN agenda_batches b ON b.batch_id=r.batch_id AND b.status='active'
        LEFT JOIN agenda_items i ON i.item_id=r.item_id AND i.is_deleted=0 AND b.batch_id IS NOT NULL
        WHERE n.user_id=? AND (n.type='calendar_reminder' OR
          (n.type='todo_reminder' AND i.workspace_id IS NOT NULL AND n.todo_id<=9007199254740991))`,
        [userId],
      );
      return [...rows, ...history];
    },
    peers(key, version) {
      return read("SELECT * FROM agenda_deliveries WHERE occurrence_key=? AND reminder_version=?", [
        key,
        version,
      ]);
    },
    async saveDelivery(row) {
      await connection.query("INSERT INTO agenda_deliveries SET ?", [row]);
    },
  };
}
