import crypto from "node:crypto";

export const TETRIS_PRESETS = Object.freeze({
  casual: Object.freeze({ difficulty: "casual", label: "悠闲", gravityMs: 900, levelStep: 8 }),
  classic: Object.freeze({ difficulty: "classic", label: "经典", gravityMs: 700, levelStep: 6 }),
  blitz: Object.freeze({ difficulty: "blitz", label: "疾速", gravityMs: 480, levelStep: 4 })
});

export const TETRIS_DIFFICULTIES = Object.freeze(Object.keys(TETRIS_PRESETS));
export const TETRIS_BOARD_WIDTH = 10;
export const TETRIS_BOARD_HEIGHT = 20;
export const TETRIS_MAX_SCORE = 100 * 1000 * 1000;
export const TETRIS_MAX_LINES = 100 * 1000;
export const TETRIS_MAX_LEVEL = 1000;
export const TETRIS_MAX_ELAPSED_MS = 12 * 60 * 60 * 1000;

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

function parseBoard(value) {
  let source = value;
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      source = [];
    }
  }
  if (
    !Array.isArray(source)
    || source.length !== TETRIS_BOARD_WIDTH * TETRIS_BOARD_HEIGHT
    || source.some((cell) => !Number.isSafeInteger(cell) || cell < 0 || cell > 7)
  ) {
    throw createStoreError("俄罗斯方块棋盘数据不正确。", 500);
  }
  return source.map(Number);
}

function cloneGame(game) {
  if (!game) return null;
  const { userId: _userId, ...publicGame } = game;
  return {
    ...publicGame,
    board: [...game.board],
    lastActiveAt: game.lastActiveAt ?? null
  };
}

function mapProgressRow(row) {
  return {
    gameId: row.game_id,
    difficulty: row.difficulty,
    seed: Number(row.seed),
    board: parseBoard(row.board_json),
    score: Number(row.score),
    lines: Number(row.lines_cleared),
    level: Number(row.level),
    nextIndex: Number(row.next_index),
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
    score: Number(row.score),
    lines: Number(row.lines_cleared),
    level: Number(row.level),
    durationMs: Number(row.duration_ms),
    completedAt: toIso(row.completed_at)
  };
}

export function createTetris(difficulty, gameId = crypto.randomUUID()) {
  const preset = TETRIS_PRESETS[difficulty];
  if (!preset) throw createStoreError("俄罗斯方块难度不正确。");
  return {
    gameId,
    difficulty,
    seed: crypto.randomInt(1, 2 ** 31),
    board: Array.from(
      { length: TETRIS_BOARD_WIDTH * TETRIS_BOARD_HEIGHT },
      () => 0
    ),
    score: 0,
    lines: 0,
    level: 1,
    nextIndex: 0,
    status: "playing",
    revision: 1,
    startedAt: null,
    updatedAt: null,
    lastActiveAt: null
  };
}

export function toPublicTetris(game) {
  if (!game) return null;
  return {
    gameId: game.gameId,
    difficulty: game.difficulty,
    seed: game.seed,
    board: [...game.board],
    score: Number(game.score) || 0,
    lines: Number(game.lines) || 0,
    level: Number(game.level) || 1,
    nextIndex: Number(game.nextIndex) || 0,
    status: game.status,
    revision: game.revision,
    startedAt: toIso(game.startedAt),
    updatedAt: toIso(game.updatedAt)
  };
}

export function normalizeTetrisAction(game, input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw createStoreError("俄罗斯方块操作格式不正确。");
  }
  if (!["save", "end"].includes(input.type)) {
    throw createStoreError("俄罗斯方块操作类型不正确。");
  }
  if (typeof input.revision !== "number" || !Number.isSafeInteger(input.revision) || input.revision < 1) {
    throw createStoreError("俄罗斯方块进度版本不正确。");
  }
  const state = input.state;
  if (!state || typeof state !== "object" || Array.isArray(state)) {
    throw createStoreError("俄罗斯方块状态不正确。");
  }
  if (
    !Number.isSafeInteger(state.score) || state.score < 0 || state.score > TETRIS_MAX_SCORE
    || !Number.isSafeInteger(state.lines) || state.lines < 0 || state.lines > TETRIS_MAX_LINES
    || !Number.isSafeInteger(state.level) || state.level < 1 || state.level > TETRIS_MAX_LEVEL
    || !Number.isSafeInteger(state.nextIndex) || state.nextIndex < 0
  ) {
    throw createStoreError("俄罗斯方块状态不正确。");
  }
  let board = state.board;
  if (typeof board === "string") {
    try {
      board = JSON.parse(board);
    } catch {
      board = [];
    }
  }
  if (
    !Array.isArray(board)
    || board.length !== TETRIS_BOARD_WIDTH * TETRIS_BOARD_HEIGHT
    || board.some((cell) => !Number.isSafeInteger(cell) || cell < 0 || cell > 7)
  ) {
    throw createStoreError("俄罗斯方块棋盘不正确。");
  }
  return {
    type: input.type,
    revision: input.revision,
    state: {
      board,
      score: state.score,
      lines: state.lines,
      level: state.level,
      nextIndex: state.nextIndex
    }
  };
}

function computeElapsedMs(game, now) {
  const startedAt = new Date(game.startedAt || now).getTime();
  const current = now.getTime();
  if (!Number.isFinite(startedAt) || current <= startedAt) return 1;
  return Math.min(TETRIS_MAX_ELAPSED_MS, current - startedAt);
}

export function applyTetrisAction(game, action, now = new Date()) {
  if (!game || game.revision !== action.revision) {
    throw createStoreError("俄罗斯方块进度已在其他页面更新，请重新载入。", 409);
  }
  const next = cloneGame(game);
  if (next.status !== "playing") {
    throw createStoreError("当前对局已经结束。", 409);
  }

  next.board = [...action.state.board];
  next.score = action.state.score;
  next.lines = action.state.lines;
  next.level = action.state.level;
  next.nextIndex = action.state.nextIndex;
  next.revision += 1;
  next.updatedAt = now.toISOString();

  if (action.type === "end") {
    next.status = "over";
    next.durationMs = Math.max(1, computeElapsedMs(next, now));
  }
  return { game: next, moved: true };
}

export class MySqlTetrisStore {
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
      CREATE TABLE IF NOT EXISTS user_tetris_progress (
        user_id BIGINT UNSIGNED NOT NULL,
        difficulty VARCHAR(16) NOT NULL,
        game_id CHAR(36) NOT NULL,
        seed INT UNSIGNED NOT NULL,
        board_json JSON NOT NULL,
        score BIGINT UNSIGNED NOT NULL DEFAULT 0,
        lines_cleared INT UNSIGNED NOT NULL DEFAULT 0,
        level INT UNSIGNED NOT NULL DEFAULT 1,
        next_index INT UNSIGNED NOT NULL DEFAULT 0,
        status ENUM('playing', 'over') NOT NULL DEFAULT 'playing',
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (user_id, difficulty),
        UNIQUE KEY uk_tetris_progress_game (user_id, game_id),
        INDEX idx_tetris_progress_updated (user_id, updated_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS tetris_scores (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        game_id CHAR(36) NOT NULL,
        difficulty VARCHAR(16) NOT NULL,
        score BIGINT UNSIGNED NOT NULL,
        lines_cleared INT UNSIGNED NOT NULL,
        level INT UNSIGNED NOT NULL,
        duration_ms BIGINT UNSIGNED NOT NULL,
        completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        UNIQUE KEY uk_tetris_score_game (user_id, game_id),
        INDEX idx_tetris_scores_user (user_id, difficulty, score, completed_at),
        INDEX idx_tetris_scores_rank (difficulty, score, completed_at, id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  }

  progressColumns() {
    return `game_id, difficulty, seed, board_json, score, lines_cleared,
            level, next_index, status, revision, started_at, updated_at`;
  }

  scoreColumns() {
    return `id, user_id, game_id, difficulty, score, lines_cleared,
            level, duration_ms, completed_at`;
  }

  async listProgress(userId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT ${this.progressColumns()}
         FROM user_tetris_progress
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
         FROM user_tetris_progress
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
        `INSERT INTO user_tetris_progress
          (user_id, difficulty, game_id, seed, board_json, score, lines_cleared, level,
           next_index, status, revision, started_at, updated_at)
         VALUES
          (:userId, :difficulty, :gameId, :seed, :boardJson, 0, 0, 1,
           0, 'playing', 1, NOW(3), NOW(3))`,
        {
          userId,
          difficulty: game.difficulty,
          gameId: game.gameId,
          seed: game.seed,
          boardJson: JSON.stringify(game.board)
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
           FROM user_tetris_progress
          WHERE user_id = :userId AND game_id = :gameId
          LIMIT 1
          FOR UPDATE`,
        { userId, gameId }
      );
      if (!rows[0]) {
        const [scoreRows] = await connection.query(
          `SELECT ${this.scoreColumns()}
             FROM tetris_scores
            WHERE user_id = :userId AND game_id = :gameId
            LIMIT 1`,
          { userId, gameId }
        );
        if (scoreRows[0]) {
          await connection.commit();
          return { game: null, moved: false, score: mapScoreRow(scoreRows[0]), completed: true, duplicate: true };
        }
        throw createStoreError("俄罗斯方块进度不存在。", 404);
      }

      const current = mapProgressRow(rows[0]);
      const { game: next, moved } = applyTetrisAction(current, action, new Date());
      if (next.status === "over") {
        const [result] = await connection.query(
          `INSERT INTO tetris_scores
            (user_id, game_id, difficulty, score, lines_cleared, level, duration_ms, completed_at)
           VALUES
            (:userId, :gameId, :difficulty, :score, :lines, :level, :durationMs, NOW(3))`,
          {
            userId,
            gameId,
            difficulty: next.difficulty,
            score: next.score,
            lines: next.lines,
            level: next.level,
            durationMs: next.durationMs
          }
        );
        await connection.query(
          `DELETE FROM user_tetris_progress
            WHERE user_id = :userId AND game_id = :gameId`,
          { userId, gameId }
        );
        const [scoreRows] = await connection.query(
          `SELECT ${this.scoreColumns()}
             FROM tetris_scores
            WHERE id = :id
            LIMIT 1`,
          { id: result.insertId }
        );
        await connection.commit();
        return { game: next, moved, score: mapScoreRow(scoreRows[0]), completed: true, duplicate: false };
      }

      await connection.query(
        `UPDATE user_tetris_progress
            SET board_json = :boardJson,
                score = :score,
                lines_cleared = :lines,
                level = :level,
                next_index = :nextIndex,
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
          boardJson: JSON.stringify(next.board),
          score: next.score,
          lines: next.lines,
          level: next.level,
          nextIndex: next.nextIndex
        }
      );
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
      `DELETE FROM user_tetris_progress
        WHERE user_id = :userId AND game_id = :gameId AND revision = :revision`,
      { userId, gameId, revision }
    );
    if (result.affectedRows > 0) return true;
    const current = await this.getGame(userId, gameId);
    if (!current) return false;
    throw createStoreError("俄罗斯方块进度已在其他页面更新，请重新载入。", 409);
  }

  async getScoreByGame(userId, gameId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT ${this.scoreColumns()}
         FROM tetris_scores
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
                    ORDER BY score DESC, completed_at ASC, id ASC
                  ) AS score_order
             FROM tetris_scores AS score
            WHERE user_id = :userId
         ) AS ranked_scores
        WHERE score_order = 1
        ORDER BY FIELD(difficulty, 'casual', 'classic', 'blitz')`,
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
                    ORDER BY score DESC, completed_at ASC, id ASC
                  ) AS user_order
             FROM tetris_scores AS score
             JOIN users AS account ON account.id = score.user_id AND account.status = 'active'
             JOIN roles AS account_role
               ON account_role.role_key = account.role AND account_role.status = 'active'
            WHERE score.difficulty = :difficulty
         ) AS ranked_scores
        WHERE user_order = 1
        ORDER BY score DESC, completed_at ASC, id ASC
        LIMIT :limit`,
      { difficulty, limit }
    );
    return rows.map(mapScoreRow);
  }
}

export class MemoryTetrisStore {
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
    if (!entry) throw createStoreError("俄罗斯方块进度不存在。", 404);
    const { game: next, moved } = applyTetrisAction(entry[1], action, this.now());
    if (next.status === "over") {
      const score = {
        id: this.nextScoreId++,
        userId: Number(userId),
        gameId,
        difficulty: next.difficulty,
        score: next.score,
        lines: next.lines,
        level: next.level,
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
      throw createStoreError("俄罗斯方块进度已在其他页面更新，请重新载入。", 409);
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
      .sort((left, right) => right.score - left.score
        || String(left.completedAt).localeCompare(String(right.completedAt))
        || left.id - right.id)
      .forEach((score) => {
        if (!bestByDifficulty.has(score.difficulty)) bestByDifficulty.set(score.difficulty, score);
      });
    return TETRIS_DIFFICULTIES
      .map((difficulty) => bestByDifficulty.get(difficulty))
      .filter(Boolean)
      .map((score) => ({ ...score }));
  }

  async listLeaderboard(difficulty, limit = 20) {
    const bestByUser = new Map();
    this.scores
      .filter((score) => score.difficulty === difficulty)
      .sort((left, right) => right.score - left.score
        || String(left.completedAt).localeCompare(String(right.completedAt))
        || left.id - right.id)
      .forEach((score) => {
        if (!bestByUser.has(score.userId)) bestByUser.set(score.userId, score);
      });
    return [...bestByUser.values()].slice(0, limit).map((score) => ({ ...score }));
  }
}
