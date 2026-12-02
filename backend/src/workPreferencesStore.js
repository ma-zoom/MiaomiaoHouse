export const WORK_PREFERENCES_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS user_work_preferences (
    user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
    schedule_json JSON NOT NULL,
    skipped_overtime_dates_json JSON NOT NULL,
    revision INT UNSIGNED NOT NULL DEFAULT 1,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    CONSTRAINT fk_work_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
`;

export class MemoryWorkPreferencesStore {
  constructor() { this.items = new Map(); }
  async get(userId) { return structuredClone(this.items.get(Number(userId)) ?? null); }
  async save(userId, preferences) {
    const current = this.items.get(Number(userId));
    if ((current?.revision ?? 0) !== preferences.revision) return null;
    const saved = { ...structuredClone(preferences), revision: preferences.revision + 1, updatedAt: new Date().toISOString() };
    this.items.set(Number(userId), saved);
    return structuredClone(saved);
  }
}

export class MySqlWorkPreferencesStore {
  constructor(pool) { this.pool = pool; }
  async get(userId) {
    const [rows] = await this.pool.execute(
      `SELECT schedule_json, skipped_overtime_dates_json, revision, updated_at
         FROM user_work_preferences WHERE user_id = :userId LIMIT 1`, { userId }
    );
    if (!rows[0]) return null;
    const row = rows[0];
    const parse = value => typeof value === "string" ? JSON.parse(value) : value;
    return {
      schedule: parse(row.schedule_json), skippedOvertimeDates: parse(row.skipped_overtime_dates_json),
      revision: Number(row.revision), updatedAt: new Date(row.updated_at).toISOString()
    };
  }
  async save(userId, preferences) {
    const values = {
      userId, revision: preferences.revision,
      schedule: JSON.stringify(preferences.schedule), dates: JSON.stringify(preferences.skippedOvertimeDates)
    };
    if (preferences.revision === 0) {
      try {
        await this.pool.execute(
          `INSERT INTO user_work_preferences (user_id, schedule_json, skipped_overtime_dates_json, revision)
           VALUES (:userId, :schedule, :dates, 1)`, values
        );
      } catch (error) {
        if (error.code === "ER_DUP_ENTRY" || error.errno === 1062) return null;
        throw error;
      }
    } else {
      const [result] = await this.pool.execute(
        `UPDATE user_work_preferences SET schedule_json = :schedule, skipped_overtime_dates_json = :dates,
                revision = revision + 1, updated_at = NOW(3)
          WHERE user_id = :userId AND revision = :revision`, values
      );
      if (!result.affectedRows) return null;
    }
    // 返回本次提交的快照与版本，避免后续并发更新使响应混入别的设备设置。
    return { schedule: structuredClone(preferences.schedule), skippedOvertimeDates: [...preferences.skippedOvertimeDates], revision: preferences.revision + 1, updatedAt: new Date().toISOString() };
  }
}
