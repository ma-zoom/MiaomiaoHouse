import { defaultCycleProfile } from "./menstrualCycleService.js";

const emptyState = () => ({ profile: defaultCycleProfile(), periods: [], dailyLogs: [], receipts: [] });
const copy = (value) => structuredClone(value);
const decode = (value) => typeof value === "string" ? JSON.parse(value) : value;
function assertUser(userId) {
  if (!Number.isSafeInteger(userId) || userId < 1) throw new Error("Explicit menstrual record owner required");
}

export class MemoryMenstrualCycleStore {
  constructor() { this.users = new Map(); this.locks = new Map(); }
  async read(userId, options = {}) {
    assertUser(userId);
    const state = copy(this.users.get(userId) ?? emptyState());
    state.dailyLogs = state.dailyLogs.filter((log) => options.date ? log.date === options.date : options.from && options.to ? log.date >= options.from && log.date <= options.to : false);
    return state;
  }
  async transaction(userId, action) {
    assertUser(userId);
    const previous = this.locks.get(userId) ?? Promise.resolve();
    let release;
    const lock = new Promise((resolve) => { release = resolve; });
    this.locks.set(userId, lock);
    await previous;
    try {
      const state = copy(this.users.get(userId) ?? emptyState());
      const result = await action(state);
      delete state.clearAll;
      this.users.set(userId, copy(state));
      return copy(result);
    } finally {
      release();
      if (this.locks.get(userId) === lock) this.locks.delete(userId);
    }
  }
}

// Dates and ownership are indexed SQL columns; payload holds validated optional
// values and version metadata. No application/API cache contains health records.
export class MySqlMenstrualCycleStore {
  constructor(pool) { this.pool = pool; this.schemaReady = null; }
  async ensureSchema() {
    if (!this.schemaReady) this.schemaReady = this.createSchema().catch((error) => { this.schemaReady = null; throw error; });
    return this.schemaReady;
  }
  async createSchema() {
    await this.pool.query(`CREATE TABLE IF NOT EXISTS menstrual_profiles (
      user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
      profile_json JSON NOT NULL,
      CONSTRAINT fk_menstrual_profile_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS menstrual_periods (
      id CHAR(36) NOT NULL PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL,
      start_date DATE NOT NULL, end_date DATE NULL,
      end_state ENUM('ongoing','confirmed','unknown') NOT NULL,
      record_json JSON NOT NULL,
      UNIQUE KEY uk_menstrual_start (user_id, start_date),
      CONSTRAINT fk_menstrual_period_user FOREIGN KEY (user_id) REFERENCES menstrual_profiles(user_id) ON DELETE CASCADE,
      CONSTRAINT ck_menstrual_period_dates CHECK ((end_state = 'confirmed' AND end_date IS NOT NULL AND end_date >= start_date) OR (end_state <> 'confirmed' AND end_date IS NULL))
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS menstrual_daily_logs (
      id CHAR(36) NOT NULL PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL,
      log_date DATE NOT NULL, record_json JSON NOT NULL,
      UNIQUE KEY uk_menstrual_day (user_id, log_date),
      CONSTRAINT fk_menstrual_daily_user FOREIGN KEY (user_id) REFERENCES menstrual_profiles(user_id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    // Receipts survive individual deletion so a lost-response retry cannot recreate a deleted period.
    await this.pool.query(`CREATE TABLE IF NOT EXISTS menstrual_request_receipts (
      user_id BIGINT UNSIGNED NOT NULL, request_key VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      period_id CHAR(36) NOT NULL, fingerprint CHAR(64) NOT NULL,
      PRIMARY KEY (user_id, request_key),
      CONSTRAINT fk_menstrual_receipt_user FOREIGN KEY (user_id) REFERENCES menstrual_profiles(user_id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
  }
  async load(connection, userId, options = {}, lock = false) {
    const [profiles] = await connection.query(`SELECT profile_json FROM menstrual_profiles WHERE user_id = ?${lock ? " FOR UPDATE" : ""}`, [userId]);
    const [periods] = await connection.query("SELECT record_json FROM menstrual_periods WHERE user_id = ? ORDER BY start_date", [userId]);
    let daily = [];
    if (options.date) [daily] = await connection.query("SELECT record_json FROM menstrual_daily_logs WHERE user_id = ? AND log_date = ?", [userId, options.date]);
    else if (options.from && options.to) [daily] = await connection.query("SELECT record_json FROM menstrual_daily_logs WHERE user_id = ? AND log_date BETWEEN ? AND ?", [userId, options.from, options.to]);
    let receipts = [];
    if (lock) [receipts] = await connection.query("SELECT request_key AS `key`, period_id AS id, fingerprint FROM menstrual_request_receipts WHERE user_id = ?", [userId]);
    return { profile: profiles.length ? decode(profiles[0].profile_json) : defaultCycleProfile(),
      periods: periods.map((row) => decode(row.record_json)), dailyLogs: daily.map((row) => decode(row.record_json)), receipts };
  }
  async read(userId, options = {}) {
    assertUser(userId);
    await this.ensureSchema();
    const connection = await this.pool.getConnection();
    try {
      // A consistent snapshot also prevents a simultaneous clear from mixing generations.
      await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await connection.beginTransaction();
      const state = await this.load(connection, userId, options);
      await connection.commit();
      return state;
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }
  async transaction(userId, action, options = {}) {
    assertUser(userId);
    await this.ensureSchema();
    const connection = await this.pool.getConnection();
    try {
      await connection.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
      await connection.beginTransaction();
      await connection.query("INSERT INTO menstrual_profiles (user_id, profile_json) VALUES (?, ?) ON DUPLICATE KEY UPDATE user_id = user_id", [userId, JSON.stringify(defaultCycleProfile())]);
      const state = await this.load(connection, userId, options, true);
      const before = copy(state);
      const result = await action(state);
      await connection.query("UPDATE menstrual_profiles SET profile_json = ? WHERE user_id = ?", [JSON.stringify(state.profile), userId]);
      if (state.clearAll) {
        for (const table of ["menstrual_periods", "menstrual_daily_logs", "menstrual_request_receipts"]) await connection.query(`DELETE FROM ${table} WHERE user_id = ?`, [userId]);
      } else {
        await this.saveChanges(connection, userId, before, state);
      }
      await connection.commit();
      return copy(result);
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }
  async saveChanges(connection, userId, before, state) {
    for (const [key, table] of [["periods", "menstrual_periods"], ["dailyLogs", "menstrual_daily_logs"]]) {
      const original = new Map(before[key].map((item) => [item.id, item]));
      const remaining = new Set(state[key].map((item) => item.id));
      for (const old of before[key]) if (!remaining.has(old.id)) await connection.query(`DELETE FROM ${table} WHERE user_id = ? AND id = ?`, [userId, old.id]);
      for (const item of state[key]) {
        if (JSON.stringify(original.get(item.id)) === JSON.stringify(item)) continue;
        if (key === "periods") {
          if (original.has(item.id)) await connection.query("UPDATE menstrual_periods SET start_date = ?, end_date = ?, end_state = ?, record_json = ? WHERE user_id = ? AND id = ?", [item.startDate, item.endDate, item.endState, JSON.stringify(item), userId, item.id]);
          else await connection.query("INSERT INTO menstrual_periods (id, user_id, start_date, end_date, end_state, record_json) VALUES (?, ?, ?, ?, ?, ?)", [item.id, userId, item.startDate, item.endDate, item.endState, JSON.stringify(item)]);
        } else {
          if (original.has(item.id)) await connection.query("UPDATE menstrual_daily_logs SET record_json = ? WHERE user_id = ? AND id = ?", [JSON.stringify(item), userId, item.id]);
          else await connection.query("INSERT INTO menstrual_daily_logs (id, user_id, log_date, record_json) VALUES (?, ?, ?, ?)", [item.id, userId, item.date, JSON.stringify(item)]);
        }
      }
    }
    const known = new Set(before.receipts.map((r) => r.key));
    for (const receipt of state.receipts) if (!known.has(receipt.key)) await connection.query("INSERT INTO menstrual_request_receipts (user_id, request_key, period_id, fingerprint) VALUES (?, ?, ?, ?)", [userId, receipt.key, receipt.id, receipt.fingerprint]);
  }
}
