import crypto from "node:crypto";

export const GAME_2048_PRESETS = Object.freeze({
  classic: Object.freeze({ difficulty: "classic", label: "经典", size: 4, target: 2048 }),
  big: Object.freeze({ difficulty: "big", label: "宽域", size: 5, target: 2048 }),
  mini: Object.freeze({ difficulty: "mini", label: "疾速", size: 3, target: 512 })
});

export const GAME_2048_DIFFICULTIES = Object.freeze(Object.keys(GAME_2048_PRESETS));
export const GAME_2048_DIRECTIONS = Object.freeze(["up", "down", "left", "right"]);
export const GAME_2048_MAX_ELAPSED_MS = 30 * 24 * 60 * 60 * 1000;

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
    throw createStoreError("2048棋盘数据不正确。", 500);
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
    target: GAME_2048_PRESETS[row.difficulty]?.target ?? 2048,
    board: parseBoard(row.board_json, size),
    score: Number(row.score),
    moves: Number(row.moves),
    bestTile: Number(row.best_tile),
    won: row.won !== 0 && row.won !== false,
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
    score: Number(row.score),
    bestTile: Number(row.best_tile),
    moves: Number(row.moves),
    durationMs: Number(row.duration_ms),
    completedAt: toIso(row.completed_at)
  };
}

function spawnTile(board) {
  const emptyIndexes = board
    .map((value, index) => (value === 0 ? index : -1))
    .filter((index) => index >= 0);
  if (emptyIndexes.length === 0) return false;
  const index = emptyIndexes[crypto.randomInt(emptyIndexes.length)];
  board[index] = crypto.randomInt(100) < 90 ? 2 : 4;
  return true;
}

function slideLine(line) {
  const tiles = line.filter((value) => value > 0);
  const result = [];
  let gained = 0;
  for (let i = 0; i < tiles.length; i += 1) {
    if (i + 1 < tiles.length && tiles[i] === tiles[i + 1]) {
      const merged = tiles[i] * 2;
      result.push(merged);
      gained += merged;
      i += 1;
    } else {
      result.push(tiles[i]);
    }
  }
  while (result.length < line.length) result.push(0);
  return { line: result, gained };
}

export function hasAnyMoves(board, size) {
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      const index = row * size + col;
      if (board[index] === 0) return true;
      if (col + 1 < size && board[index] === board[index + 1]) return true;
      if (row + 1 < size && board[index] === board[index + size]) return true;
    }
  }
  return false;
}

export function applyGame2048Move(board, size, direction) {
  const next = [...board];
  let gained = 0;
  let moved = false;

  for (let lineIndex = 0; lineIndex < size; lineIndex += 1) {
    const indexes = [];
    for (let step = 0; step < size; step += 1) {
      if (direction === "left") indexes.push(lineIndex * size + step);
      else if (direction === "right") indexes.push(lineIndex * size + (size - 1 - step));
      else if (direction === "up") indexes.push(step * size + lineIndex);
      else indexes.push((size - 1 - step) * size + lineIndex);
    }

    const line = indexes.map((index) => next[index]);
    const slid = slideLine(line);
    gained += slid.gained;
    indexes.forEach((index, position) => {
      if (next[index] !== slid.line[position]) moved = true;
      next[index] = slid.line[position];
    });
  }

  return { board: next, gained, moved };
}

export function createGame2048(difficulty, gameId = crypto.randomUUID()) {
  const preset = GAME_2048_PRESETS[difficulty];
  if (!preset) throw createStoreError("2048难度不正确。");
  const board = Array.from({ length: preset.size * preset.size }, () => 0);
  spawnTile(board);
  spawnTile(board);
  return {
    gameId,
    difficulty,
    size: preset.size,
    target: preset.target,
    board,
    score: 0,
    moves: 0,
    bestTile: Math.max(...board),
    won: false,
    status: "playing",
    revision: 1,
    lastActiveAt: null
  };
}

export function toPublicGame2048(game) {
  if (!game) return null;
  return {
    gameId: game.gameId,
    difficulty: game.difficulty,
    size: game.size,
    target: game.target,
    board: [...game.board],
    score: Number(game.score) || 0,
    moves: Number(game.moves) || 0,
    bestTile: Number(game.bestTile) || 0,
    won: game.won === true,
    status: game.status,
    revision: game.revision,
    startedAt: toIso(game.startedAt),
    updatedAt: toIso(game.updatedAt)
  };
}

export function normalizeGame2048Action(game, input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw createStoreError("2048操作格式不正确。");
  }
  const type = input.type;
  if (!["move", "end"].includes(type)) {
    throw createStoreError("2048操作类型不正确。");
  }
  if (typeof input.revision !== "number" || !Number.isSafeInteger(input.revision) || input.revision < 1) {
    throw createStoreError("2048进度版本不正确。");
  }
  let direction = null;
  if (type === "move") {
    direction = input.direction;
    if (!GAME_2048_DIRECTIONS.includes(direction)) {
      throw createStoreError("2048移动方向不正确。");
    }
  }
  return { type, revision: input.revision, direction };
}

function computeElapsedMs(game, now) {
  const startedAt = new Date(game.startedAt || now).getTime();
  const current = now.getTime();
  if (!Number.isFinite(startedAt) || current <= startedAt) return 1;
  return Math.min(GAME_2048_MAX_ELAPSED_MS, current - startedAt);
}

export function applyGame2048Action(game, action, now = new Date()) {
  if (!game || game.revision !== action.revision) {
    throw createStoreError("2048进度已在其他页面更新，请重新载入。", 409);
  }
  const next = cloneGame(game);
  if (next.status !== "playing") {
    throw createStoreError("当前对局已经结束。", 409);
  }

  let moved = false;
  if (action.type === "end") {
    next.status = "over";
  } else {
    const result = applyGame2048Move(next.board, next.size, action.direction);
    if (result.moved) {
      moved = true;
      next.board = result.board;
      next.score += result.gained;
      next.moves += 1;
      spawnTile(next.board);
      next.bestTile = Math.max(next.bestTile, ...next.board);
      if (!next.won && next.bestTile >= next.target) next.won = true;
      if (!hasAnyMoves(next.board, next.size)) next.status = "over";
    }
  }

  if (moved || action.type === "end") {
    next.revision += 1;
    next.updatedAt = now.toISOString();
  }
  if (next.status === "over") {
    next.durationMs = Math.max(1, computeElapsedMs(next, now));
  }
  return { game: next, moved };
}

export class MySqlGame2048Store {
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
      CREATE TABLE IF NOT EXISTS user_2048_progress (
        user_id BIGINT UNSIGNED NOT NULL,
        difficulty VARCHAR(16) NOT NULL,
        game_id CHAR(36) NOT NULL,
        board_size SMALLINT UNSIGNED NOT NULL,
        board_json JSON NOT NULL,
        score BIGINT UNSIGNED NOT NULL DEFAULT 0,
        moves INT UNSIGNED NOT NULL DEFAULT 0,
        best_tile INT UNSIGNED NOT NULL DEFAULT 0,
        won TINYINT(1) NOT NULL DEFAULT 0,
        status ENUM('playing', 'over') NOT NULL DEFAULT 'playing',
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (user_id, difficulty),
        UNIQUE KEY uk_2048_progress_game (user_id, game_id),
        INDEX idx_2048_progress_updated (user_id, updated_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS game_2048_scores (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        game_id CHAR(36) NOT NULL,
        difficulty VARCHAR(16) NOT NULL,
        board_size SMALLINT UNSIGNED NOT NULL,
        score BIGINT UNSIGNED NOT NULL,
        best_tile INT UNSIGNED NOT NULL,
        moves INT UNSIGNED NOT NULL,
        duration_ms BIGINT UNSIGNED NOT NULL,
        completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        UNIQUE KEY uk_2048_score_game (user_id, game_id),
        INDEX idx_2048_scores_user (user_id, difficulty, score, completed_at),
        INDEX idx_2048_scores_rank (difficulty, score, completed_at, id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  }

  progressColumns() {
    return `game_id, difficulty, board_size, board_json, score, moves, best_tile,
            won, status, revision, started_at, updated_at`;
  }

  async listProgress(userId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT ${this.progressColumns()}
         FROM user_2048_progress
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
         FROM user_2048_progress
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
        `INSERT INTO user_2048_progress
          (user_id, difficulty, game_id, board_size, board_json, score, moves,
           best_tile, won, status, revision, started_at, updated_at)
         VALUES
          (:userId, :difficulty, :gameId, :size, :boardJson, 0, 0,
           :bestTile, 0, 'playing', 1, NOW(3), NOW(3))`,
        {
          userId,
          difficulty: game.difficulty,
          gameId: game.gameId,
          size: game.size,
          boardJson: JSON.stringify(game.board),
          bestTile: game.bestTile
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
           FROM user_2048_progress
          WHERE user_id = :userId AND game_id = :gameId
          LIMIT 1
          FOR UPDATE`,
        { userId, gameId }
      );
      if (!rows[0]) {
        const [scoreRows] = await connection.query(
          `SELECT id, user_id, game_id, difficulty, board_size, score, best_tile,
                  moves, duration_ms, completed_at
             FROM game_2048_scores
            WHERE user_id = :userId AND game_id = :gameId
            LIMIT 1`,
          { userId, gameId }
        );
        if (scoreRows[0]) {
          await connection.commit();
          return { game: null, moved: false, score: mapScoreRow(scoreRows[0]), completed: true, duplicate: true };
        }
        throw createStoreError("2048进度不存在。", 404);
      }

      const current = mapProgressRow(rows[0]);
      const { game: next, moved } = applyGame2048Action(current, action, new Date());
      if (next.status === "over") {
        const [result] = await connection.query(
          `INSERT INTO game_2048_scores
            (user_id, game_id, difficulty, board_size, score, best_tile, moves,
             duration_ms, completed_at)
           VALUES
            (:userId, :gameId, :difficulty, :size, :score, :bestTile, :moves,
             :durationMs, NOW(3))`,
          {
            userId,
            gameId,
            difficulty: next.difficulty,
            size: next.size,
            score: next.score,
            bestTile: next.bestTile,
            moves: next.moves,
            durationMs: next.durationMs
          }
        );
        await connection.query(
          `DELETE FROM user_2048_progress
            WHERE user_id = :userId AND game_id = :gameId`,
          { userId, gameId }
        );
        const [scoreRows] = await connection.query(
          `SELECT id, user_id, game_id, difficulty, board_size, score, best_tile,
                  moves, duration_ms, completed_at
             FROM game_2048_scores
            WHERE id = :id
            LIMIT 1`,
          { id: result.insertId }
        );
        await connection.commit();
        return { game: next, moved, score: mapScoreRow(scoreRows[0]), completed: true, duplicate: false };
      }

      if (moved) {
        await connection.query(
          `UPDATE user_2048_progress
              SET board_json = :boardJson,
                  score = :score,
                  moves = :moves,
                  best_tile = :bestTile,
                  won = :won,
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
            moves: next.moves,
            bestTile: next.bestTile,
            won: next.won ? 1 : 0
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
      `DELETE FROM user_2048_progress
        WHERE user_id = :userId AND game_id = :gameId AND revision = :revision`,
      { userId, gameId, revision }
    );
    if (result.affectedRows > 0) return true;
    const current = await this.getGame(userId, gameId);
    if (!current) return false;
    throw createStoreError("2048进度已在其他页面更新，请重新载入。", 409);
  }

  async getScoreByGame(userId, gameId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT id, user_id, game_id, difficulty, board_size, score, best_tile,
              moves, duration_ms, completed_at
         FROM game_2048_scores
        WHERE user_id = :userId AND game_id = :gameId
        LIMIT 1`,
      { userId, gameId }
    );
    return rows[0] ? mapScoreRow(rows[0]) : null;
  }

  async listPersonalBests(userId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT id, user_id, game_id, difficulty, board_size, score, best_tile,
              moves, duration_ms, completed_at
         FROM (
           SELECT score.*,
                  ROW_NUMBER() OVER (
                    PARTITION BY difficulty
                    ORDER BY score DESC, completed_at ASC, id ASC
                  ) AS score_order
             FROM game_2048_scores AS score
            WHERE user_id = :userId
         ) AS ranked_scores
        WHERE score_order = 1
        ORDER BY FIELD(difficulty, 'classic', 'big', 'mini')`,
      { userId }
    );
    return rows.map(mapScoreRow);
  }

  async listLeaderboard(difficulty, limit = 20) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT id, user_id, game_id, difficulty, board_size, score, best_tile,
              moves, duration_ms, completed_at
         FROM (
           SELECT score.*,
                  ROW_NUMBER() OVER (
                    PARTITION BY user_id
                    ORDER BY score DESC, completed_at ASC, id ASC
                  ) AS user_order
             FROM game_2048_scores AS score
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

export class MemoryGame2048Store {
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
    if (!entry) throw createStoreError("2048进度不存在。", 404);
    const { game: next, moved } = applyGame2048Action(entry[1], action, this.now());
    if (next.status === "over") {
      const score = {
        id: this.nextScoreId++,
        userId: Number(userId),
        gameId,
        difficulty: next.difficulty,
        size: next.size,
        score: next.score,
        bestTile: next.bestTile,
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
      throw createStoreError("2048进度已在其他页面更新，请重新载入。", 409);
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
    return GAME_2048_DIFFICULTIES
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
