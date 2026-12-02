export const REACTION_MS_MIN = 80;
export const REACTION_MS_MAX = 10000;
export const REACTION_RECENT_LIMIT = 10;

function createStoreError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function normalizeReactionMs(value) {
  const reactionMs = Number(value);
  if (!Number.isSafeInteger(reactionMs)
    || reactionMs < REACTION_MS_MIN
    || reactionMs > REACTION_MS_MAX) {
    throw createStoreError(`反应时间需要为 ${REACTION_MS_MIN}-${REACTION_MS_MAX} 毫秒的整数。`);
  }
  return reactionMs;
}

function mapAttemptRow(row) {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    reactionMs: Number(row.reaction_ms),
    createdAt: toIso(row.created_at)
  };
}

export class MySqlReactionTestStore {
  constructor(pool) {
    this.pool = pool;
    this.readyPromise = null;
  }

  async ensureReady() {
    if (!this.readyPromise) {
      this.readyPromise = this.ensureTables().catch((error) => {
        this.readyPromise = null;
        throw error;
      });
    }
    return this.readyPromise;
  }

  async ensureTables() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS reaction_test_scores (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        reaction_ms INT UNSIGNED NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX idx_reaction_scores_user (user_id, reaction_ms, created_at),
        INDEX idx_reaction_scores_rank (reaction_ms, created_at, id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  }

  async recordAttempt(userId, reactionMs) {
    await this.ensureReady();
    const normalized = normalizeReactionMs(reactionMs);
    const [result] = await this.pool.query(
      `INSERT INTO reaction_test_scores (user_id, reaction_ms, created_at)
       VALUES (:userId, :reactionMs, NOW(3))`,
      { userId, reactionMs: normalized }
    );
    const [rows] = await this.pool.query(
      `SELECT id, user_id, reaction_ms, created_at
         FROM reaction_test_scores
        WHERE id = :id
        LIMIT 1`,
      { id: result.insertId }
    );
    const best = await this.getPersonalBest(userId);
    return { attempt: mapAttemptRow(rows[0]), best };
  }

  async getPersonalBest(userId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT id, user_id, reaction_ms, created_at
         FROM reaction_test_scores
        WHERE user_id = :userId
        ORDER BY reaction_ms ASC, created_at ASC, id ASC
        LIMIT 1`,
      { userId }
    );
    return rows[0] ? mapAttemptRow(rows[0]) : null;
  }

  async listRecentAttempts(userId, limit = REACTION_RECENT_LIMIT) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT id, user_id, reaction_ms, created_at
         FROM reaction_test_scores
        WHERE user_id = :userId
        ORDER BY created_at DESC, id DESC
        LIMIT :limit`,
      { userId, limit }
    );
    return rows.map(mapAttemptRow).reverse();
  }

  async listLeaderboard(limit = 20) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT id, user_id, reaction_ms, created_at
         FROM (
           SELECT score.*,
                  ROW_NUMBER() OVER (
                    PARTITION BY user_id
                    ORDER BY reaction_ms ASC, created_at ASC, id ASC
                  ) AS user_order
             FROM reaction_test_scores AS score
             JOIN users AS account ON account.id = score.user_id AND account.status = 'active'
             JOIN roles AS account_role
               ON account_role.role_key = account.role AND account_role.status = 'active'
         ) AS ranked_scores
        WHERE user_order = 1
        ORDER BY reaction_ms ASC, created_at ASC, id ASC
        LIMIT :limit`,
      { limit }
    );
    return rows.map(mapAttemptRow);
  }
}

export class MemoryReactionTestStore {
  constructor(options = {}) {
    this.attempts = [];
    this.nextId = 1;
    this.now = options.now || (() => new Date());
  }

  async recordAttempt(userId, reactionMs) {
    const normalized = normalizeReactionMs(reactionMs);
    const attempt = {
      id: this.nextId++,
      userId: Number(userId),
      reactionMs: normalized,
      createdAt: this.now().toISOString()
    };
    this.attempts.push(attempt);
    return { attempt: { ...attempt }, best: await this.getPersonalBest(userId) };
  }

  async getPersonalBest(userId) {
    const best = this.attempts
      .filter((item) => item.userId === Number(userId))
      .sort((left, right) => left.reactionMs - right.reactionMs
        || String(left.createdAt).localeCompare(String(right.createdAt))
        || left.id - right.id)[0];
    return best ? { ...best } : null;
  }

  async listRecentAttempts(userId, limit = REACTION_RECENT_LIMIT) {
    return this.attempts
      .filter((item) => item.userId === Number(userId))
      .slice(-limit)
      .map((item) => ({ ...item }));
  }

  async listLeaderboard(limit = 20) {
    const bestByUser = new Map();
    this.attempts
      .slice()
      .sort((left, right) => left.reactionMs - right.reactionMs
        || String(left.createdAt).localeCompare(String(right.createdAt))
        || left.id - right.id)
      .forEach((item) => {
        if (!bestByUser.has(item.userId)) bestByUser.set(item.userId, item);
      });
    return [...bestByUser.values()].slice(0, limit).map((item) => ({ ...item }));
  }
}
