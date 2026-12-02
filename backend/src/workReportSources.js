import crypto from "node:crypto";
import { categoryMetaKey } from "../../shared/docScheduleCategory.mjs";

export const WORK_REPORT_SOURCES_SQL = `CREATE TABLE IF NOT EXISTS doc_schedule_report_sources (
  user_id BIGINT UNSIGNED NOT NULL,
  block_id VARCHAR(36) NOT NULL,
  source_date DATE NOT NULL,
  snapshot JSON NOT NULL,
  meta_snapshot JSON NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, block_id, source_date),
  KEY idx_report_sources_date (user_id, source_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`;

export const WORK_REPORT_EVENTS_SQL = `CREATE TABLE IF NOT EXISTS doc_schedule_report_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  block_id VARCHAR(36) NOT NULL,
  source_date DATE NULL,
  event_kind VARCHAR(24) NOT NULL,
  snapshot JSON NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_report_events_source (user_id, block_id, recorded_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`;

export const jsonValue = (value) =>
  typeof value === "string" ? JSON.parse(value) : value;
export const sourceKey = (row) =>
  JSON.stringify([row.user_id, row.id, row.schedule_date]);
const daily = (row) =>
  row &&
  (row.record_type || "daily") === "daily" &&
  row.schedule_date < "5000-01-01" &&
  row.schedule_date !== "2099-12-31";
const clone = (value) => JSON.parse(JSON.stringify(value));

// Called inside the same transaction as the edit/move. Daily attribution is never
// inferred from an update timestamp or a weekly weekday selection.
export async function captureReportSource(
  connection,
  userId,
  row,
  meta,
  kind = "edit",
) {
  if (!row || !["daily", "weekly"].includes(row.record_type || "daily")) return;
  if (meta === undefined) {
    const [metas] = await connection.query(
      `SELECT stage, custom_label, development_progress, revision
      FROM doc_schedule_category_meta WHERE user_id = :userId AND schedule_date = :date
      AND parent_category = :parent AND category = :category`,
      {
        userId,
        date: row.schedule_date,
        parent: row.parent_category || "默认",
        category: row.category || "常规",
      },
    );
    meta = metas[0] || null;
  }
  const snapshot = { ...row, user_id: userId, completed: !!row.completed };
  if (daily(row) && !row.is_deleted)
    await connection.query(
      `INSERT INTO doc_schedule_report_sources
    (user_id, block_id, source_date, snapshot, meta_snapshot) VALUES (:userId, :id, :date, :snapshot, :meta)
    ON DUPLICATE KEY UPDATE snapshot = VALUES(snapshot), meta_snapshot = VALUES(meta_snapshot)`,
      {
        userId,
        id: row.id,
        date: row.schedule_date,
        snapshot: JSON.stringify(snapshot),
        meta: meta ? JSON.stringify(meta) : null,
      },
    );
  await connection.query(
    `INSERT INTO doc_schedule_report_events
    (user_id, block_id, source_date, event_kind, snapshot, recorded_at) VALUES (:userId, :id, :date, :kind, :snapshot, UTC_TIMESTAMP(3))`,
    {
      userId,
      id: row.id,
      date: daily(row) ? row.schedule_date : null,
      kind,
      snapshot: JSON.stringify({ block: snapshot, meta: meta || null }),
    },
  );
}

export function captureMemoryReportSource(
  store,
  userId,
  row,
  metas = [],
  kind = "edit",
) {
  if (!row || !["daily", "weekly"].includes(row.record_type || "daily")) return;
  store.reportSources ||= new Map();
  store.reportEvents ||= [];
  const meta =
    metas.find(
      (item) =>
        item.user_id === userId &&
        categoryMetaKey(item) === categoryMetaKey(row),
    ) || null;
  const snapshot = clone({
    ...row,
    user_id: userId,
    completed: !!row.completed,
  });
  if (daily(row) && !row.is_deleted)
    store.reportSources.set(sourceKey(snapshot), {
      block: snapshot,
      meta: clone(meta),
    });
  store.reportEvents.push({
    id: crypto.randomUUID(),
    userId,
    kind,
    recordedAt: new Date().toISOString(),
    block: snapshot,
    meta: clone(meta),
  });
}

export async function listArchivedReportSources(
  blockStore,
  userId,
  start,
  end,
) {
  const cutoff = new Date(`${end}T00:00:00+08:00`);
  cutoff.setUTCDate(cutoff.getUTCDate() + 1);
  const applyState = (item, event, recordedAt) => {
    if (
      event?.block?.record_type !== "weekly" ||
      event.block.id !== item.block.id
    )
      return item;
    return {
      block: {
        ...item.block,
        content: event.block.content,
        completed: !!event.block.completed,
        report_state_recorded_at: recordedAt,
      },
      meta: event.meta || item.meta,
    };
  };
  if (!blockStore.pool)
    return [...(blockStore.reportSources?.values() || [])]
      .filter((item) => {
        const live = blockStore.blocks.get(item.block.id);
        return (
          item.block.user_id === userId &&
          item.block.schedule_date >= start &&
          item.block.schedule_date <= end &&
          live &&
          live.user_id === userId &&
          !live.is_deleted &&
          live.record_type !== "private_todo"
        );
      })
      .map((item) => {
        const events = (blockStore.reportEvents || []).filter(
          (event) =>
            event.userId === userId &&
            event.block.id === item.block.id &&
            event.recordedAt < cutoff.toISOString(),
        );
        const latest = events
          .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))
          .at(-1);
        return clone(applyState(item, latest, latest?.recordedAt));
      });
  const [rows] = await blockStore.pool.query(
    `SELECT s.snapshot, s.meta_snapshot, e.snapshot AS latest_snapshot,
    DATE_FORMAT(e.recorded_at, '%Y-%m-%dT%H:%i:%s.000Z') AS state_recorded_at FROM doc_schedule_report_sources s
    JOIN doc_schedule_blocks b ON b.user_id = s.user_id AND b.id = s.block_id
    LEFT JOIN doc_schedule_report_events e ON e.id = (SELECT latest.id FROM doc_schedule_report_events latest
      WHERE latest.user_id = s.user_id AND latest.block_id = s.block_id AND latest.recorded_at < :cutoff
      ORDER BY latest.recorded_at DESC, latest.id DESC LIMIT 1)
    WHERE s.user_id = :userId AND s.source_date BETWEEN :start AND :end AND b.is_deleted = 0
    AND b.record_type IN ('daily', 'weekly')`,
    {
      userId,
      start,
      end,
      cutoff: cutoff.toISOString().slice(0, 19).replace("T", " "),
    },
  );
  return rows.map((row) =>
    applyState(
      { block: jsonValue(row.snapshot), meta: jsonValue(row.meta_snapshot) },
      jsonValue(row.latest_snapshot),
      row.state_recorded_at,
    ),
  );
}

export async function knownReportSourceIds(blockStore, userId) {
  if (!blockStore.pool)
    return [
      ...new Set(
        [...(blockStore.reportSources?.values() || [])]
          .filter((item) => item.block.user_id === userId)
          .map((item) => item.block.id),
      ),
    ];
  const [rows] = await blockStore.pool.query(
    "SELECT DISTINCT block_id FROM doc_schedule_report_sources WHERE user_id = :userId",
    { userId },
  );
  return rows.map((row) => row.block_id);
}
