import { DEFAULT_MOBILE_START_PAGE } from "../../shared/launchPreferences.mjs";
export const LAUNCH_PREFERENCES_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS user_launch_preferences (
    user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
    mobile_start_page VARCHAR(32) NOT NULL DEFAULT 'personal-todo',
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    CONSTRAINT fk_launch_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
`;
export class MemoryLaunchPreferencesStore {
  constructor() { this.items = new Map(); }
  async get(userId) { return { mobileStartPage: this.items.get(Number(userId)) ?? DEFAULT_MOBILE_START_PAGE }; }
  async save(userId, value) { this.items.set(Number(userId), value.mobileStartPage); return { ...value }; }
}
export class MySqlLaunchPreferencesStore {
  constructor(pool) { this.pool = pool; }
  async get(userId) {
    const [rows] = await this.pool.execute("SELECT mobile_start_page FROM user_launch_preferences WHERE user_id = :userId", { userId });
    return { mobileStartPage: rows[0]?.mobile_start_page ?? DEFAULT_MOBILE_START_PAGE };
  }
  async save(userId, value) {
    await this.pool.execute(`INSERT INTO user_launch_preferences (user_id, mobile_start_page) VALUES (:userId, :page)
      ON DUPLICATE KEY UPDATE mobile_start_page = :page, updated_at = NOW(3)`, { userId, page: value.mobileStartPage });
    return { ...value };
  }
}
