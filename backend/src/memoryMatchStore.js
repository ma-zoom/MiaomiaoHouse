import crypto from "node:crypto";

export const MEMORY_MATCH_PRESETS = Object.freeze({
  easy: Object.freeze({ difficulty: "easy", label: "轻松", cols: 4, rows: 3, pairs: 6 }),
  classic: Object.freeze({ difficulty: "classic", label: "经典", cols: 4, rows: 4, pairs: 8 }),
  challenge: Object.freeze({ difficulty: "challenge", label: "挑战", cols: 6, rows: 4, pairs: 12 })
});

export const MEMORY_MATCH_DIFFICULTIES = Object.freeze(Object.keys(MEMORY_MATCH_PRESETS));
export const MEMORY_MATCH_MAX_ELAPSED_MS = 24 * 60 * 60 * 1000;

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

function parseJsonArray(value, length) {
  let source = value;
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      source = [];
    }
  }
  if (!Array.isArray(source) || (length && source.length !== length)) {
    throw createStoreError("记忆翻牌数据不正确。", 500);
  }
  return source;
}

function cloneGame(game) {
  if (!game) return null;
  const { userId: _userId, ...publicGame } = game;
  return {
    ...publicGame,
    deck: [...game.deck],
    matched: [...game.matched],
    flipped: [...game.flipped],
    lastActiveAt: game.lastActiveAt ?? null
  };
}

function mapProgressRow(row) {
  const cols = Number(row.board_cols);
  const rows = Number(row.board_rows);
  const pairs = Number(row.pairs);
  return {
    gameId: row.game_id,
    difficulty: row.difficulty,
    cols,
    rows,
    pairs,
    deck: parseJsonArray(row.deck_json, pairs * 2).map(Number),
    matched: parseJsonArray(row.matched_json, pairs * 2).map((value) => value === 1 || value === true),
    flipped: parseJsonArray(row.flipped_json).map(Number),
    moves: Number(row.moves),
    status: row.status,
    revision: Number(row.revision),
    startedAt: toIso(row.started_at),
    updatedAt: toIso(row.updated_at)
  };
}

function mapScoreRow(row) {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    gameId: row.game_id,
    difficulty: row.difficulty,
    pairs: Number(row.pairs),
    moves: Number(row.moves),
    durationMs: Number(row.duration_ms),
    completedAt: toIso(row.completed_at)
  };
}

export function createMemoryMatchDeck(pairs) {
  const deck = [];
  for (let symbol = 0; symbol < pairs; symbol += 1) {
    deck.push(symbol, symbol);
  }
  // Fisher-Yates 洗牌
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function createMemoryMatch(difficulty, gameId = crypto.randomUUID()) {
  const preset = MEMORY_MATCH_PRESETS[difficulty];
  if (!preset) throw createStoreError("记忆翻牌难度不正确。");
  const deck = createMemoryMatchDeck(preset.pairs);
  return {
    gameId,
    difficulty,
    cols: preset.cols,
    rows: preset.rows,
    pairs: preset.pairs,
    deck,
    matched: deck.map(() => false),
    flipped: [],
    moves: 0,
    status: "playing",
    revision: 1,
    startedAt: null,
    updatedAt: null,
    lastActiveAt: null
  };
}

export function toPublicMemoryMatch(game) {
  if (!game) return null;
  return {
    gameId: game.gameId,
    difficulty: game.difficulty,
    cols: game.cols,
    rows: game.rows,
    pairs: game.pairs,
    deck: [...game.deck],
    matched: [...game.matched],
    flipped: [...game.flipped],
    moves: Number(game.moves) || 0,
    status: game.status,
    revision: game.revision,
    startedAt: toIso(game.startedAt),
    updatedAt: toIso(game.updatedAt)
  };
}

export function normalizeMemoryMatchAction(game, input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw createStoreError("记忆翻牌操作格式不正确。");
  }
  if (input.type !== "flip") {
    throw createStoreError("记忆翻牌操作类型不正确。");
  }
  if (typeof input.revision !== "number" || !Number.isSafeInteger(input.revision) || input.revision < 1) {
    throw createStoreError("记忆翻牌进度版本不正确。");
  }
  const cardIndex = input.cardIndex;
  if (typeof cardIndex !== "number" || !Number.isSafeInteger(cardIndex) || cardIndex < 0) {
    throw createStoreError("记忆翻牌牌位不正确。");
  }
  if (game && cardIndex >= game.deck.length) {
    throw createStoreError("记忆翻牌牌位不正确。");
  }
  return { type: "flip", cardIndex, revision: input.revision };
}

function computeElapsedMs(game, now) {
  const startedAt = new Date(game.startedAt || now).getTime();
  const current = now.getTime();
  if (!Number.isFinite(startedAt) || current <= startedAt) return 1;
  return Math.min(MEMORY_MATCH_MAX_ELAPSED_MS, current - startedAt);
}

export function applyMemoryMatchAction(game, action, now = new Date()) {
  if (!game || game.revision !== action.revision) {
    throw createStoreError("记忆翻牌进度已在其他页面更新，请重新载入。", 409);
  }
  const next = cloneGame(game);
  if (next.status !== "playing") {
    throw createStoreError("当前对局已经结束。", 409);
  }
  if (action.cardIndex >= next.deck.length) {
    throw createStoreError("记忆翻牌牌位不正确。");
  }

  // 已有两张未配对的翻牌时，先自动合上再翻开新牌。
  if (next.flipped.length >= 2) {
    next.flipped = [];
  }
  if (next.matched[action.cardIndex]) {
    throw createStoreError("这张牌已经配对成功。");
  }
  if (next.flipped.includes(action.cardIndex)) {
    throw createStoreError("这张牌已经翻开。");
  }

  next.flipped = [...next.flipped, action.cardIndex];
  next.revision += 1;
  next.updatedAt = now.toISOString();

  if (next.flipped.length === 2) {
    const [first, second] = next.flipped;
    next.moves += 1;
    if (next.deck[first] === next.deck[second]) {
      next.matched[first] = true;
      next.matched[second] = true;
      next.flipped = [];
      if (next.matched.every(Boolean)) {
        next.status = "over";
        next.durationMs = Math.max(1, computeElapsedMs(next, now));
      }
    }
  }

  return { game: next, moved: true };
}

export class MySqlMemoryMatchStore {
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
      CREATE TABLE IF NOT EXISTS user_memory_match_progress (
        user_id BIGINT UNSIGNED NOT NULL,
        difficulty VARCHAR(16) NOT NULL,
        game_id CHAR(36) NOT NULL,
        board_cols SMALLINT UNSIGNED NOT NULL,
        board_rows SMALLINT UNSIGNED NOT NULL,
        pairs SMALLINT UNSIGNED NOT NULL,
        deck_json JSON NOT NULL,
        matched_json JSON NOT NULL,
        flipped_json JSON NOT NULL,
        moves INT UNSIGNED NOT NULL DEFAULT 0,
        status ENUM('playing', 'over') NOT NULL DEFAULT 'playing',
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (user_id, difficulty),
        UNIQUE KEY uk_memory_progress_game (user_id, game_id),
        INDEX idx_memory_progress_updated (user_id, updated_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS memory_match_scores (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        game_id CHAR(36) NOT NULL,
        difficulty VARCHAR(16) NOT NULL,
        pairs SMALLINT UNSIGNED NOT NULL,
        moves INT UNSIGNED NOT NULL,
        duration_ms BIGINT UNSIGNED NOT NULL,
        completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        UNIQUE KEY uk_memory_score_game (user_id, game_id),
        INDEX idx_memory_scores_user (user_id, difficulty, moves, duration_ms),
        INDEX idx_memory_scores_rank (difficulty, moves, duration_ms, completed_at, id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  }

  progressColumns() {
    return `game_id, difficulty, board_cols, board_rows, pairs, deck_json, matched_json,
            flipped_json, moves, status, revision, started_at, updated_at`;
  }

  scoreColumns() {
    return `id, user_id, game_id, difficulty, pairs, moves, duration_ms, completed_at`;
  }

  async listProgress(userId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT ${this.progressColumns()}
         FROM user_memory_match_progress
        WHERE user_id = :userId
        ORDER BY updated_at DESC`,
      { userId }
    );
    return rows.map(mapProgressRow);
  }

  async getGame(userId, gameId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT ${this.progressColumns()}
         FROM user_memory_match_progress
        WHERE user_id = :userId AND game_id = :gameId
        LIMIT 1`,
      { userId, gameId }
    );
    return rows[0] ? mapProgressRow(rows[0]) : null;
  }

  async createGame(userId, game) {
    await this.ensureReady();
    try {
      await this.pool.query(
        `INSERT INTO user_memory_match_progress
          (user_id, difficulty, game_id, board_cols, board_rows, pairs,
           deck_json, matched_json, flipped_json, moves, status, revision, started_at, updated_at)
         VALUES
          (:userId, :difficulty, :gameId, :cols, :rows, :pairs,
           :deckJson, :matchedJson, :flippedJson, 0, 'playing', 1, NOW(3), NOW(3))`,
        {
          userId,
          difficulty: game.difficulty,
          gameId: game.gameId,
          cols: game.cols,
          rows: game.rows,
          pairs: game.pairs,
          deckJson: JSON.stringify(game.deck),
          matchedJson: JSON.stringify(game.matched.map((value) => (value ? 1 : 0))),
          flippedJson: JSON.stringify(game.flipped)
        }
      );
    } catch (error) {
      if (error?.code === "ER_DUP_ENTRY") {
        throw createStoreError("该难度已有进行中的对局，请先继续或放弃当前对局。", 409);
      }
      throw error;
    }
    return this.getGame(userId, game.gameId);
  }

  async applyAction(userId, gameId, action) {
    await this.ensureReady();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(
        `SELECT ${this.progressColumns()}
           FROM user_memory_match_progress
          WHERE user_id = :userId AND game_id = :gameId
          LIMIT 1
          FOR UPDATE`,
        { userId, gameId }
      );
      if (!rows[0]) {
        const [scoreRows] = await connection.query(
          `SELECT ${this.scoreColumns()}
             FROM memory_match_scores
            WHERE user_id = :userId AND game_id = :gameId
            LIMIT 1`,
          { userId, gameId }
        );
        if (scoreRows[0]) {
          await connection.commit();
          return { game: null, moved: false, score: mapScoreRow(scoreRows[0]), completed: true, duplicate: true };
        }
        throw createStoreError("记忆翻牌进度不存在。", 404);
      }

      const current = mapProgressRow(rows[0]);
      const { game: next, moved } = applyMemoryMatchAction(current, action, new Date());
      if (next.status === "over") {
        const [result] = await connection.query(
          `INSERT INTO memory_match_scores
            (user_id, game_id, difficulty, pairs, moves, duration_ms, completed_at)
           VALUES
            (:userId, :gameId, :difficulty, :pairs, :moves, :durationMs, NOW(3))`,
          {
            userId,
            gameId,
            difficulty: next.difficulty,
            pairs: next.pairs,
            moves: next.moves,
            durationMs: next.durationMs
          }
        );
        await connection.query(
          `DELETE FROM user_memory_match_progress
            WHERE user_id = :userId AND game_id = :gameId`,
          { userId, gameId }
        );
        const [scoreRows] = await connection.query(
          `SELECT ${this.scoreColumns()}
             FROM memory_match_scores
            WHERE id = :id
            LIMIT 1`,
          { id: result.insertId }
        );
        await connection.commit();
        return { game: next, moved, score: mapScoreRow(scoreRows[0]), completed: true, duplicate: false };
      }

      if (moved) {
        await connection.query(
          `UPDATE user_memory_match_progress
              SET deck_json = :deckJson,
                  matched_json = :matchedJson,
                  flipped_json = :flippedJson,
                  moves = :moves,
                  revision = :nextRevision,
                  updated_at = NOW(3)
            WHERE user_id = :userId
              AND game_id = :gameId
              AND revision = :revision`,
          {
            userId,
            gameId,
            revision: action.revision,
            nextRevision: next.revision,
            deckJson: JSON.stringify(next.deck),
            matchedJson: JSON.stringify(next.matched.map((value) => (value ? 1 : 0))),
            flippedJson: JSON.stringify(next.flipped),
            moves: next.moves
          }
        );
      }
      await connection.commit();
      return { game: next, moved, score: null, completed: false, duplicate: false };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async removeGame(userId, gameId, revision) {
    await this.ensureReady();
    const [result] = await this.pool.query(
      `DELETE FROM user_memory_match_progress
        WHERE user_id = :userId AND game_id = :gameId AND revision = :revision`,
      { userId, gameId, revision }
    );
    if (result.affectedRows > 0) return true;
    const current = await this.getGame(userId, gameId);
    if (!current) return false;
    throw createStoreError("记忆翻牌进度已在其他页面更新，请重新载入。", 409);
  }

  async getScoreByGame(userId, gameId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT ${this.scoreColumns()}
         FROM memory_match_scores
        WHERE user_id = :userId AND game_id = :gameId
        LIMIT 1`,
      { userId, gameId }
    );
    return rows[0] ? mapScoreRow(rows[0]) : null;
  }

  async listPersonalBests(userId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT ${this.scoreColumns()}
         FROM (
           SELECT score.*,
                  ROW_NUMBER() OVER (
                    PARTITION BY difficulty
                    ORDER BY moves ASC, duration_ms ASC, completed_at ASC, id ASC
                  ) AS score_order
             FROM memory_match_scores AS score
            WHERE user_id = :userId
         ) AS ranked_scores
        WHERE score_order = 1
        ORDER BY FIELD(difficulty, 'easy', 'classic', 'challenge')`,
      { userId }
    );
    return rows.map(mapScoreRow);
  }

  async listLeaderboard(difficulty, limit = 20) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT ${this.scoreColumns()}
         FROM (
           SELECT score.*,
                  ROW_NUMBER() OVER (
                    PARTITION BY user_id
                    ORDER BY moves ASC, duration_ms ASC, completed_at ASC, id ASC
                  ) AS user_order
             FROM memory_match_scores AS score
             JOIN users AS account ON account.id = score.user_id AND account.status = 'active'
             JOIN roles AS account_role
               ON account_role.role_key = account.role AND account_role.status = 'active'
            WHERE score.difficulty = :difficulty
         ) AS ranked_scores
        WHERE user_order = 1
        ORDER BY moves ASC, duration_ms ASC, completed_at ASC, id ASC
        LIMIT :limit`,
      { difficulty, limit }
    );
    return rows.map(mapScoreRow);
  }
}

export class MemoryMemoryMatchStore {
  constructor(options = {}) {
    this.progress = new Map();
    this.scores = [];
    this.nextScoreId = 1;
    this.now = options.now || (() => new Date());
  }

  progressKey(userId, difficulty) {
    return `${userId}:${difficulty}`;
  }

  async listProgress(userId) {
    return [...this.progress.values()]
      .filter((item) => item.userId === Number(userId))
      .sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)))
      .map(cloneGame);
  }

  async getGame(userId, gameId) {
    const game = [...this.progress.values()].find(
      (item) => item.userId === Number(userId) && item.gameId === gameId
    );
    return cloneGame(game);
  }

  async createGame(userId, game) {
    if (this.progress.has(this.progressKey(userId, game.difficulty))) {
      throw createStoreError("该难度已有进行中的对局，请先继续或放弃当前对局。", 409);
    }
    const now = this.now().toISOString();
    const saved = {
      ...cloneGame(game),
      userId: Number(userId),
      revision: 1,
      startedAt: now,
      updatedAt: now
    };
    this.progress.set(this.progressKey(userId, game.difficulty), saved);
    return cloneGame(saved);
  }

  async applyAction(userId, gameId, action) {
    const existingScore = this.scores.find(
      (item) => item.userId === Number(userId) && item.gameId === gameId
    );
    if (existingScore) {
      return { game: null, moved: false, score: { ...existingScore }, completed: true, duplicate: true };
    }
    const entry = [...this.progress.entries()].find(([, item]) =>
      item.userId === Number(userId) && item.gameId === gameId
    );
    if (!entry) throw createStoreError("记忆翻牌进度不存在。", 404);
    const { game: next, moved } = applyMemoryMatchAction(entry[1], action, this.now());
    if (next.status === "over") {
      const score = {
        id: this.nextScoreId++,
        userId: Number(userId),
        gameId,
        difficulty: next.difficulty,
        pairs: next.pairs,
        moves: next.moves,
        durationMs: next.durationMs,
        completedAt: this.now().toISOString()
      };
      this.scores.push(score);
      this.progress.delete(entry[0]);
      return { game: cloneGame(next), moved, score: { ...score }, completed: true, duplicate: false };
    }
    const saved = { ...next, userId: Number(userId) };
    this.progress.set(entry[0], saved);
    return { game: cloneGame(saved), moved, score: null, completed: false, duplicate: false };
  }

  async removeGame(userId, gameId, revision) {
    const entry = [...this.progress.entries()].find(([, item]) =>
      item.userId === Number(userId) && item.gameId === gameId
    );
    if (!entry) return false;
    if (entry[1].revision !== revision) {
      throw createStoreError("记忆翻牌进度已在其他页面更新，请重新载入。", 409);
    }
    this.progress.delete(entry[0]);
    return true;
  }

  async getScoreByGame(userId, gameId) {
    const score = this.scores.find(
      (item) => item.userId === Number(userId) && item.gameId === gameId
    );
    return score ? { ...score } : null;
  }

  async listPersonalBests(userId) {
    const bestByDifficulty = new Map();
    this.scores
      .filter((score) => score.userId === Number(userId))
      .sort((left, right) => left.moves - right.moves
        || left.durationMs - right.durationMs
        || String(left.completedAt).localeCompare(String(right.completedAt))
        || left.id - right.id)
      .forEach((score) => {
        if (!bestByDifficulty.has(score.difficulty)) bestByDifficulty.set(score.difficulty, score);
      });
    return MEMORY_MATCH_DIFFICULTIES
      .map((difficulty) => bestByDifficulty.get(difficulty))
      .filter(Boolean)
      .map((score) => ({ ...score }));
  }

  async listLeaderboard(difficulty, limit = 20) {
    const bestByUser = new Map();
    this.scores
      .filter((score) => score.difficulty === difficulty)
      .sort((left, right) => left.moves - right.moves
        || left.durationMs - right.durationMs
        || String(left.completedAt).localeCompare(String(right.completedAt))
        || left.id - right.id)
      .forEach((score) => {
        if (!bestByUser.has(score.userId)) bestByUser.set(score.userId, score);
      });
    return [...bestByUser.values()].slice(0, limit).map((score) => ({ ...score }));
  }
}
