import { DEFAULT_HOME_PREFERENCES } from "../../shared/homePreferences.mjs";

export const HOME_PREFERENCES_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS user_home_preferences (
    user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
    fluid_background_enabled TINYINT(1) NOT NULL DEFAULT 1,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    CONSTRAINT fk_home_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
`;

export class MemoryHomePreferencesStore {
  constructor() {
    this.items = new Map();
  }

  async get(userId) {
    const stored = this.items.get(Number(userId));
    return stored ? { ...stored } : { ...DEFAULT_HOME_PREFERENCES };
  }

  async save(userId, value) {
    const next = { fluidBackgroundEnabled: Boolean(value?.fluidBackgroundEnabled) };
    this.items.set(Number(userId), next);
    return { ...next };
  }
}

export class MySqlHomePreferencesStore {
  constructor(pool) {
    this.pool = pool;
  }

  async get(userId) {
    const [rows] = await this.pool.execute(
      "SELECT fluid_background_enabled FROM user_home_preferences WHERE user_id = :userId",
      { userId }
    );
    return {
      fluidBackgroundEnabled: rows[0]
        ? Boolean(rows[0].fluid_background_enabled)
        : DEFAULT_HOME_PREFERENCES.fluidBackgroundEnabled
    };
  }

  async save(userId, value) {
    const next = { fluidBackgroundEnabled: Boolean(value?.fluidBackgroundEnabled) };
    await this.pool.execute(
      `INSERT INTO user_home_preferences (user_id, fluid_background_enabled)
       VALUES (:userId, :fluidEnabled)
       ON DUPLICATE KEY UPDATE fluid_background_enabled = :fluidEnabled, updated_at = NOW(3)`,
      { userId, fluidEnabled: next.fluidBackgroundEnabled ? 1 : 0 }
    );
    return { ...next };
  }
}
