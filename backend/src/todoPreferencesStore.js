export const TODO_PREFERENCES_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS user_todo_preferences (
    user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
    mode VARCHAR(16) NOT NULL DEFAULT 'quadrant',
    quadrant_layout VARCHAR(8) NOT NULL DEFAULT 'grid',
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    CONSTRAINT fk_todo_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
`;

export class MemoryTodoPreferencesStore {
  constructor() { this.items = new Map(); }
  async get(userId) { return structuredClone(this.items.get(Number(userId)) ?? null); }
  async save(userId, value) {
    this.items.set(Number(userId), { ...value });
    return { ...value };
  }
}

export class MySqlTodoPreferencesStore {
  constructor(pool) { this.pool = pool; }
  async get(userId) {
    const [rows] = await this.pool.execute(
      "SELECT mode, quadrant_layout FROM user_todo_preferences WHERE user_id = :userId",
      { userId }
    );
    return rows[0] ? { mode: rows[0].mode, quadrantLayout: rows[0].quadrant_layout } : null;
  }
  async save(userId, value) {
    await this.pool.execute(
      `INSERT INTO user_todo_preferences (user_id, mode, quadrant_layout) VALUES (:userId, :mode, :layout)
       ON DUPLICATE KEY UPDATE mode = :mode, quadrant_layout = :layout, updated_at = NOW(3)`,
      { userId, mode: value.mode, layout: value.quadrantLayout }
    );
    return { ...value };
  }
}
