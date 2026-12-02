import crypto from "node:crypto";
import { jsonValue } from "./workReportSources.js";

export const WORK_REPORTS_SQL = `CREATE TABLE IF NOT EXISTS doc_schedule_work_reports (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  report_date DATE NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'draft',
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  payload JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_work_reports_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`;

const copy = (value) => JSON.parse(JSON.stringify(value));
const summary = (row) => ({
  id: row.id,
  range: row.range,
  status: row.status,
  revision: row.revision,
  mode: row.mode,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});
const publicRow = (row) =>
  row
    ? {
        ...jsonValue(row.payload),
        saved: true,
        id: row.id,
        status: row.status,
        revision: Number(row.revision),
        createdAt: new Date(row.created_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString(),
      }
    : null;

export class MemoryWorkReportStore {
  constructor() {
    this.reports = new Map();
  }
  async create(
    userId,
    input,
    id = crypto.randomUUID(),
    { revision = 1, status = "draft" } = {},
  ) {
    const existing = this.reports.get(id);
    if (existing) return existing.userId === userId ? copy(existing) : null;
    const time = new Date().toISOString();
    const item = {
      ...copy(input),
      id,
      userId,
      status,
      revision,
      saved: true,
      createdAt: time,
      updatedAt: time,
    };
    this.reports.set(id, item);
    return copy(item);
  }
  async find(userId, id) {
    const item = this.reports.get(id);
    return item?.userId === userId ? copy(item) : null;
  }
  async list(userId) {
    return [...this.reports.values()]
      .filter((row) => row.userId === userId)
      .sort(
        (a, b) =>
          b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
      )
      .map(summary);
  }
  async remove(userId, { ids = [], all = false }) {
    let deletedCount = 0;
    for (const [id, row] of this.reports)
      if (row.userId === userId && (all || ids.includes(id))) {
        this.reports.delete(id);
        deletedCount++;
      }
    return deletedCount;
  }
  async save(userId, id, input) {
    const current = await this.find(userId, id);
    if (!current) return { missing: true };
    if (current.status === "confirmed")
      return input.status === "confirmed" &&
        current.oral === input.oral &&
        current.detail === input.detail
        ? { item: current }
        : { locked: true, item: current };
    if (current.revision !== input.revision)
      return { conflict: true, item: current };
    const item = {
      ...current,
      oral: input.oral,
      detail: input.detail,
      status: input.status,
      revision: current.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    this.reports.set(id, copy(item));
    return { item };
  }
}

export class MySqlWorkReportStore {
  constructor(pool) {
    this.pool = pool;
  }
  async create(
    userId,
    input,
    id = crypto.randomUUID(),
    { revision = 1, status = "draft" } = {},
  ) {
    const range = input.range;
    await this.pool.query(
      `INSERT INTO doc_schedule_work_reports
      (id, user_id, report_date, start_date, end_date, payload, revision, status)
      VALUES (:id, :userId, :reportDate, :startDate, :endDate, :payload, :revision, :status)
      ON DUPLICATE KEY UPDATE id = id`,
      {
        id,
        userId,
        ...range,
        payload: JSON.stringify(input),
        revision,
        status,
      },
    );
    return this.find(userId, id);
  }
  async find(userId, id) {
    const [rows] = await this.pool.query(
      "SELECT * FROM doc_schedule_work_reports WHERE user_id = :userId AND id = :id",
      { userId, id },
    );
    return publicRow(rows[0]);
  }
  async list(userId) {
    const [rows] = await this.pool.query(
      `SELECT id, status, revision, created_at, updated_at,
      JSON_OBJECT('range', JSON_EXTRACT(payload, '$.range'), 'mode', JSON_EXTRACT(payload, '$.mode')) AS payload
      FROM doc_schedule_work_reports WHERE user_id = :userId ORDER BY created_at DESC, id DESC`,
      { userId },
    );
    return rows.map((row) => summary(publicRow(row)));
  }
  async remove(userId, { ids = [], all = false }) {
    if (!all && !ids.length) return 0;
    const args = { userId };
    ids.forEach((id, index) => {
      args[`id${index}`] = id;
    });
    const clause = all
      ? ""
      : ` AND id IN (${ids.map((_, index) => `:id${index}`).join(",")})`;
    const [result] = await this.pool.query(
      `DELETE FROM doc_schedule_work_reports WHERE user_id = :userId${clause}`,
      args,
    );
    return result.affectedRows;
  }
  async save(userId, id, input) {
    const current = await this.find(userId, id);
    if (!current) return { missing: true };
    if (current.status === "confirmed")
      return input.status === "confirmed" &&
        current.oral === input.oral &&
        current.detail === input.detail
        ? { item: current }
        : { locked: true, item: current };
    if (current.revision !== input.revision)
      return { conflict: true, item: current };
    const { revision, createdAt, updatedAt, ...payload } = {
      ...current,
      oral: input.oral,
      detail: input.detail,
    };
    const [result] = await this.pool.query(
      `UPDATE doc_schedule_work_reports SET payload = :payload,
      status = :status, revision = revision + 1 WHERE id = :id AND user_id = :userId
      AND status = 'draft' AND revision = :revision`,
      {
        id,
        userId,
        payload: JSON.stringify(payload),
        status: input.status,
        revision: input.revision,
      },
    );
    const item = await this.find(userId, id);
    return result.affectedRows ? { item } : { conflict: true, item };
  }
}
