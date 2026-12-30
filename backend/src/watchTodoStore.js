export const WATCH_TODO_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS watch_todo_links (
  user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  workspace_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  allow_complete TINYINT(1) NOT NULL DEFAULT 0,
  expires_at_ms BIGINT UNSIGNED NOT NULL,
  CONSTRAINT fk_watch_link_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
`;

export class MySqlWatchTodoStore {
  constructor(pool) { this.pool = pool; }

  async get(userId) {
    return this.read("user_id", userId);
  }

  async find(hash) {
    return this.read("token_hash", hash);
  }

  async read(field, value) {
    const [[row]] = await this.pool.execute(
      `SELECT user_id, workspace_id, allow_complete, expires_at_ms
         FROM watch_todo_links WHERE ${field} = ?`, [value]
    );
    return row ? {
      userId: Number(row.user_id), workspaceId: Number(row.workspace_id),
      allowComplete: !!row.allow_complete, expiresAt: Number(row.expires_at_ms)
    } : null;
  }

  async issue(link) {
    await this.pool.execute(
      `INSERT INTO watch_todo_links (user_id, workspace_id, token_hash, allow_complete, expires_at_ms)
       VALUES (:userId, :workspaceId, :hash, :allowComplete, :expiresAt)
       ON DUPLICATE KEY UPDATE workspace_id = :workspaceId, token_hash = :hash,
         allow_complete = :allowComplete, expires_at_ms = :expiresAt`, link
    );
  }

  async restrict(userId) {
    await this.pool.execute("UPDATE watch_todo_links SET allow_complete = 0 WHERE user_id = ?", [userId]);
  }

  async keepOnlyWorkspace(userId, workspaceId, connection = this.pool) {
    await connection.execute("DELETE FROM watch_todo_links WHERE user_id = ? AND workspace_id <> ?", [userId, workspaceId]);
  }

  async revoke(userId) {
    await this.pool.execute("DELETE FROM watch_todo_links WHERE user_id = ?", [userId]);
  }
}

export class MemoryWatchTodoStore {
  links = new Map();
  async get(userId) { return this.links.get(Number(userId)); }
  async find(hash) { return [...this.links.values()].find(link => link.hash === hash); }
  async issue(link) { this.links.set(link.userId, { ...link }); }
  async restrict(userId) {
    const link = await this.get(userId);
    if (link) link.allowComplete = false;
  }
  async keepOnlyWorkspace(userId, workspaceId) {
    if (this.links.get(Number(userId))?.workspaceId !== workspaceId) this.links.delete(Number(userId));
  }
  async revoke(userId) { this.links.delete(Number(userId)); }
}
