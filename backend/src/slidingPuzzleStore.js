import crypto from "node:crypto";

export const SLIDING_PUZZLE_PRESETS = Object.freeze({
  mini: Object.freeze({ difficulty: "mini", label: "轻快", size: 3, shuffleMoves: 80 }),
  classic: Object.freeze({ difficulty: "classic", label: "经典", size: 4, shuffleMoves: 260 }),
  big: Object.freeze({ difficulty: "big", label: "大师", size: 5, shuffleMoves: 520 })
});

export const SLIDING_PUZZLE_DIFFICULTIES = Object.freeze(Object.keys(SLIDING_PUZZLE_PRESETS));
export const SLIDING_PUZZLE_DIRECTIONS = Object.freeze(["up", "down", "left", "right"]);
export const SLIDING_PUZZLE_MAX_ELAPSED_MS = 24 * 60 * 60 * 1000;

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

function parseBoard(value, size) {
  let source = value;
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      source = [];
    }
  }
  if (!Array.isArray(source) || source.length !== size * size) {
    throw createStoreError("华容道棋盘数据不正确。", 500);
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
  const size = Number(row.board_size);
  return {
    gameId: row.game_id,
    difficulty: row.difficulty,
    size,
    board: parseBoard(row.board_json, size),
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
    size: Number(row.board_size),
    moves: Number(row.moves),
    durationMs: Number(row.duration_ms),
    completedAt: toIso(row.completed_at)
  };
}

export function findEmptyIndex(board) {
  return board.findIndex((value) => value === 0);
}

export function isSlidingPuzzleSolved(board) {
  for (let i = 0; i < board.length - 1; i += 1) {
    if (board[i] !== i + 1) return false;
  }
  return board[board.length - 1] === 0;
}

// direction 表示"数字块滑动的方向"：例如 "up" 表示空格下方的块向上滑入空格。
export function applySlidingPuzzleMove(board, size, direction) {
  const next = [...board];
  const emptyIndex = findEmptyIndex(next);
  const emptyRow = Math.floor(emptyIndex / size);
  const emptyCol = emptyIndex % size;

  let sourceRow = emptyRow;
  let sourceCol = emptyCol;
  if (direction === "up") sourceRow = emptyRow + 1;
  else if (direction === "down") sourceRow = emptyRow - 1;
  else if (direction === "left") sourceCol = emptyCol + 1;
  else sourceCol = emptyCol - 1;

  if (sourceRow < 0 || sourceRow >= size || sourceCol < 0 || sourceCol >= size) {
    return { board: next, moved: false, tileValue: 0 };
  }

  const sourceIndex = sourceRow * size + sourceCol;
  next[emptyIndex] = next[sourceIndex];
  next[sourceIndex] = 0;
  return { board: next, moved: true, tileValue: next[emptyIndex] };
}

function shuffleBoard(size, shuffleMoves) {
  const board = Array.from({ length: size * size }, (_, index) =>
    index === size * size - 1 ? 0 : index + 1
  );
  let lastDirection = "";
  const opposite = { up: "down", down: "up", left: "right", right: "left" };

  for (let step = 0; step < shuffleMoves; step += 1) {
    const candidates = SLIDING_PUZZLE_DIRECTIONS.filter((dir) => dir !== opposite[lastDirection]);
    let moved = false;
    while (!moved && candidates.length > 0) {
      const pick = candidates.splice(crypto.randomInt(candidates.length), 1)[0];
      const result = applySlidingPuzzleMove(board, size, pick);
      if (result.moved) {
        board.splice(0, board.length, ...result.board);
        lastDirection = pick;
        moved = true;
      }
    }
    if (!moved) lastDirection = "";
  }

  // 打乱后若恰好还原，则再执行若干步确保开局非终局。
  if (isSlidingPuzzleSolved(board)) {
    const extra = applySlidingPuzzleMove(board, size, "left");
    if (extra.moved) board.splice(0, board.length, ...extra.board);
  }
  return board;
}

export function createSlidingPuzzle(difficulty, gameId = crypto.randomUUID()) {
  const preset = SLIDING_PUZZLE_PRESETS[difficulty];
  if (!preset) throw createStoreError("华容道难度不正确。");
  const board = shuffleBoard(preset.size, preset.shuffleMoves);
  return {
    gameId,
    difficulty,
    size: preset.size,
    board,
    moves: 0,
    status: "playing",
    revision: 1,
    startedAt: null,
    updatedAt: null,
    lastActiveAt: null
  };
}

export function toPublicSlidingPuzzle(game) {
  if (!game) return null;
  return {
    gameId: game.gameId,
    difficulty: game.difficulty,
    size: game.size,
    board: [...game.board],
    moves: Number(game.moves) || 0,
    status: game.status,
    revision: game.revision,
    startedAt: toIso(game.startedAt),
    updatedAt: toIso(game.updatedAt)
  };
}

export function normalizeSlidingPuzzleAction(game, input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw createStoreError("华容道操作格式不正确。");
  }
  if (input.type !== "move") {
    throw createStoreError("华容道操作类型不正确。");
  }
  if (typeof input.revision !== "number" || !Number.isSafeInteger(input.revision) || input.revision < 1) {
    throw createStoreError("华容道进度版本不正确。");
  }
  if (!SLIDING_PUZZLE_DIRECTIONS.includes(input.direction)) {
    throw createStoreError("华容道移动方向不正确。");
  }
  return { type: "move", direction: input.direction, revision: input.revision };
}

function computeElapsedMs(game, now) {
  const startedAt = new Date(game.startedAt || now).getTime();
  const current = now.getTime();
  if (!Number.isFinite(startedAt) || current <= startedAt) return 1;
  return Math.min(SLIDING_PUZZLE_MAX_ELAPSED_MS, current - startedAt);
}

export function applySlidingPuzzleAction(game, action, now = new Date()) {
  if (!game || game.revision !== action.revision) {
    throw createStoreError("华容道进度已在其他页面更新，请重新载入。", 409);
  }
  const next = cloneGame(game);
  if (next.status !== "playing") {
    throw createStoreError("当前对局已经结束。", 409);
  }

  const result = applySlidingPuzzleMove(next.board, next.size, action.direction);
  if (!result.moved) {
    return { game: next, moved: false };
  }

  next.board = result.board;
  next.moves += 1;
  next.revision += 1;
  next.updatedAt = now.toISOString();
  if (isSlidingPuzzleSolved(next.board)) {
    next.status = "over";
    next.durationMs = Math.max(1, computeElapsedMs(next, now));
  }
  return { game: next, moved: true };
}

export class MySqlSlidingPuzzleStore {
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
      CREATE TABLE IF NOT EXISTS user_sliding_puzzle_progress (
        user_id BIGINT UNSIGNED NOT NULL,
        difficulty VARCHAR(16) NOT NULL,
        game_id CHAR(36) NOT NULL,
        board_size SMALLINT UNSIGNED NOT NULL,
        board_json JSON NOT NULL,
        moves INT UNSIGNED NOT NULL DEFAULT 0,
        status ENUM('playing', 'over') NOT NULL DEFAULT 'playing',
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (user_id, difficulty),
        UNIQUE KEY uk_sliding_progress_game (user_id, game_id),
        INDEX idx_sliding_progress_updated (user_id, updated_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS sliding_puzzle_scores (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        game_id CHAR(36) NOT NULL,
        difficulty VARCHAR(16) NOT NULL,
        board_size SMALLINT UNSIGNED NOT NULL,
        moves INT UNSIGNED NOT NULL,
        duration_ms BIGINT UNSIGNED NOT NULL,
        completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        UNIQUE KEY uk_sliding_score_game (user_id, game_id),
        INDEX idx_sliding_scores_user (user_id, difficulty, moves, duration_ms),
        INDEX idx_sliding_scores_rank (difficulty, moves, duration_ms, completed_at, id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  }

  progressColumns() {
    return `game_id, difficulty, board_size, board_json, moves, status, revision, started_at, updated_at`;
  }

  async listProgress(userId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT ${this.progressColumns()}
         FROM user_sliding_puzzle_progress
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
         FROM user_sliding_puzzle_progress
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
        `INSERT INTO user_sliding_puzzle_progress
          (user_id, difficulty, game_id, board_size, board_json, moves, status, revision, started_at, updated_at)
         VALUES
          (:userId, :difficulty, :gameId, :size, :boardJson, 0, 'playing', 1, NOW(3), NOW(3))`,
        {
          userId,
          difficulty: game.difficulty,
          gameId: game.gameId,
          size: game.size,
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
           FROM user_sliding_puzzle_progress
          WHERE user_id = :userId AND game_id = :gameId
          LIMIT 1
          FOR UPDATE`,
        { userId, gameId }
      );
      if (!rows[0]) {
        const [scoreRows] = await connection.query(
          `SELECT id, user_id, game_id, difficulty, board_size, moves, duration_ms, completed_at
             FROM sliding_puzzle_scores
            WHERE user_id = :userId AND game_id = :gameId
            LIMIT 1`,
          { userId, gameId }
        );
        if (scoreRows[0]) {
          await connection.commit();
          return { game: null, moved: false, score: mapScoreRow(scoreRows[0]), completed: true, duplicate: true };
        }
        throw createStoreError("华容道进度不存在。", 404);
      }

      const current = mapProgressRow(rows[0]);
      const { game: next, moved } = applySlidingPuzzleAction(current, action, new Date());
      if (next.status === "over") {
        const [result] = await connection.query(
          `INSERT INTO sliding_puzzle_scores
            (user_id, game_id, difficulty, board_size, moves, duration_ms, completed_at)
           VALUES
            (:userId, :gameId, :difficulty, :size, :moves, :durationMs, NOW(3))`,
          {
            userId,
            gameId,
            difficulty: next.difficulty,
            size: next.size,
            moves: next.moves,
            durationMs: next.durationMs
          }
        );
        await connection.query(
          `DELETE FROM user_sliding_puzzle_progress
            WHERE user_id = :userId AND game_id = :gameId`,
          { userId, gameId }
        );
        const [scoreRows] = await connection.query(
          `SELECT id, user_id, game_id, difficulty, board_size, moves, duration_ms, completed_at
             FROM sliding_puzzle_scores
            WHERE id = :id
            LIMIT 1`,
          { id: result.insertId }
        );
        await connection.commit();
        return { game: next, moved, score: mapScoreRow(scoreRows[0]), completed: true, duplicate: false };
      }

      if (moved) {
        await connection.query(
          `UPDATE user_sliding_puzzle_progress
              SET board_json = :boardJson,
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
            boardJson: JSON.stringify(next.board),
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
      `DELETE FROM user_sliding_puzzle_progress
        WHERE user_id = :userId AND game_id = :gameId AND revision = :revision`,
      { userId, gameId, revision }
    );
    if (result.affectedRows > 0) return true;
    const current = await this.getGame(userId, gameId);
    if (!current) return false;
    throw createStoreError("华容道进度已在其他页面更新，请重新载入。", 409);
  }

  async getScoreByGame(userId, gameId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT id, user_id, game_id, difficulty, board_size, moves, duration_ms, completed_at
         FROM sliding_puzzle_scores
        WHERE user_id = :userId AND game_id = :gameId
        LIMIT 1`,
      { userId, gameId }
    );
    return rows[0] ? mapScoreRow(rows[0]) : null;
  }

  async listPersonalBests(userId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT id, user_id, game_id, difficulty, board_size, moves, duration_ms, completed_at
         FROM (
           SELECT score.*,
                  ROW_NUMBER() OVER (
                    PARTITION BY difficulty
                    ORDER BY moves ASC, duration_ms ASC, completed_at ASC, id ASC
                  ) AS score_order
             FROM sliding_puzzle_scores AS score
            WHERE user_id = :userId
         ) AS ranked_scores
        WHERE score_order = 1
        ORDER BY FIELD(difficulty, 'mini', 'classic', 'big')`,
      { userId }
    );
    return rows.map(mapScoreRow);
  }

  async listLeaderboard(difficulty, limit = 20) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT id, user_id, game_id, difficulty, board_size, moves, duration_ms, completed_at
         FROM (
           SELECT score.*,
                  ROW_NUMBER() OVER (
                    PARTITION BY user_id
                    ORDER BY moves ASC, duration_ms ASC, completed_at ASC, id ASC
                  ) AS user_order
             FROM sliding_puzzle_scores AS score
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

export class MemorySlidingPuzzleStore {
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
    if (!entry) throw createStoreError("华容道进度不存在。", 404);
    const { game: next, moved } = applySlidingPuzzleAction(entry[1], action, this.now());
    if (next.status === "over") {
      const score = {
        id: this.nextScoreId++,
        userId: Number(userId),
        gameId,
        difficulty: next.difficulty,
        size: next.size,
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
      throw createStoreError("华容道进度已在其他页面更新，请重新载入。", 409);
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
    return SLIDING_PUZZLE_DIFFICULTIES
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
