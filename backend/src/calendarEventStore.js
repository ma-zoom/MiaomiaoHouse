import { addMinutes, minute } from "../../shared/calendarEvents.mjs";

export const calendarSchema = `CREATE TABLE IF NOT EXISTS calendar_events (
  user_id BIGINT UNSIGNED NOT NULL,
  event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version INT UNSIGNED NOT NULL,
  payload JSON NULL,
  mutation_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  first_day DATE NULL,
  last_day DATE NULL,
  next_due BIGINT NULL,
  last_fired BIGINT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, event_id),
  INDEX idx_calendar_window (user_id, last_day, first_day),
  INDEX idx_calendar_due (next_due)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`;

// 此处仅计算索引的外包范围，实际交集以每个实例的时间为准。
function bounds(data) {
  if (!data) return { first: null, last: null };
  const { event, exceptions } = data;
  let first = event.start.slice(0, 10);
  let last = event.repeat === "none" ? event.end.slice(0, 10) : "9999-12-31";
  if (event.until) {
    last =
      addMinutes(event.until + event.start.slice(10), minute(event.end) - minute(event.start)).slice(0, 10) ||
      last;
  }
  for (const item of Object.values(exceptions)) {
    if (!item) continue;
    if (item.start.slice(0, 10) < first) first = item.start.slice(0, 10);
    if (item.end.slice(0, 10) > last) last = item.end.slice(0, 10);
  }
  return { first, last };
}
function decode(row) {
  if (!row) return null;
  return {
    id: row.event_id,
    version: Number(row.version),
    hash: row.mutation_hash,
    data: typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload,
    nextDue: row.next_due == null ? null : Number(row.next_due),
    lastFired: row.last_fired == null ? null : Number(row.last_fired),
  };
}
export class MySqlCalendarStore {
  constructor(pool) {
    this.pool = pool;
  }
  async ensure() {
    this.ready ??= this.pool.query(calendarSchema).catch((error) => {
      this.ready = null;
      throw error;
    });
    await this.ready;
  }
  async list(userId, from, to) {
    await this.ensure();
    const [rows] = await this.pool.query(
      "SELECT * FROM calendar_events WHERE user_id=:userId AND last_day>=:from AND first_day<=:to",
      { userId, from, to },
    );
    return rows.map(decode);
  }
  async get(userId, id) {
    await this.ensure();
    const [rows] = await this.pool.query("SELECT * FROM calendar_events WHERE user_id=:userId AND event_id=:id", {
      userId,
      id,
    });
    return decode(rows[0]);
  }
  async due(now) {
    await this.ensure();
    const [rows] = await this.pool.query(
      "SELECT user_id AS userId,event_id AS id FROM calendar_events WHERE next_due<=:now ORDER BY next_due LIMIT 100",
      { now },
    );
    return rows;
  }
  // 提醒写入和游标推进共用一笔事务，编辑与删除也在同一行锁下串行化。
  async change(userId, id, apply) {
    await this.ensure();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(
        "SELECT * FROM calendar_events WHERE user_id=:userId AND event_id=:id FOR UPDATE",
        { userId, id },
      );
      const { record, result } = await apply(decode(rows[0]), connection);
      if (record) {
        const params = {
          userId,
          id,
          version: record.version,
          hash: record.hash,
          nextDue: record.nextDue,
          lastFired: record.lastFired,
          payload: record.data ? JSON.stringify(record.data) : null,
          ...bounds(record.data),
        };
        if (rows.length) {
          await connection.query(
            `UPDATE calendar_events SET version=:version, payload=:payload,
            mutation_hash=:hash,first_day=:first,last_day=:last,next_due=:nextDue,last_fired=:lastFired
            WHERE user_id=:userId AND event_id=:id`,
            params,
          );
        } else {
          await connection.query(
            `INSERT INTO calendar_events
            (user_id,event_id,version,payload,mutation_hash,first_day,last_day,next_due,last_fired)
            VALUES (:userId,:id,:version,:payload,:hash,:first,:last,:nextDue,:lastFired)`,
            params,
          );
        }
      }
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

export class MemoryCalendarStore {
  rows = new Map();
  queue = Promise.resolve();
  async list(userId) {
    return [...this.rows.values()].filter((r) => r.userId === userId && r.data).map((r) => structuredClone(r));
  }
  async get(userId, id) {
    return structuredClone(this.rows.get(userId + "/" + id));
  }
  async due(now) {
    return [...this.rows.values()]
      .filter((r) => r.nextDue != null && r.nextDue <= now)
      .map(({ userId, id }) => ({ userId, id }));
  }
  change(userId, id, apply) {
    const key = userId + "/" + id;
    const task = this.queue.then(async () => {
      const { record, result } = await apply(structuredClone(this.rows.get(key) ?? null), null);
      if (record) this.rows.set(key, { ...record, userId });
      return result;
    });
    this.queue = task.catch(() => {});
    return task;
  }
}
