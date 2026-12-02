import crypto from "node:crypto";

export const SUDOKU_PRESETS = Object.freeze({
  easy: Object.freeze({ difficulty: "easy", label: "轻松", holes: 36 }),
  classic: Object.freeze({ difficulty: "classic", label: "经典", holes: 46 }),
  hard: Object.freeze({ difficulty: "hard", label: "大师", holes: 52 })
});

export const SUDOKU_DIFFICULTIES = Object.freeze(Object.keys(SUDOKU_PRESETS));
export const SUDOKU_CELLS = 81;
export const SUDOKU_MAX_ELAPSED_MS = 24 * 60 * 60 * 1000;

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

function parseGrid(value, length = SUDOKU_CELLS) {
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
    || source.length !== length
    || source.some((cell) => !Number.isSafeInteger(cell) || cell < 0 || cell > 9)
  ) {
    throw createStoreError("数独棋盘数据不正确。", 500);
  }
  return source.map(Number);
}

function cloneGame(game) {
  if (!game) return null;
  const { userId: _userId, ...publicGame } = game;
  return {
    ...publicGame,
    puzzle: [...game.puzzle],
    solution: [...game.solution],
    board: [...game.board],
    lastActiveAt: game.lastActiveAt ?? null
  };
}

function mapProgressRow(row) {
  return {
    gameId: row.game_id,
    difficulty: row.difficulty,
    puzzle: parseGrid(row.puzzle_json),
    solution: parseGrid(row.solution_json),
    board: parseGrid(row.board_json),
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
    moves: Number(row.moves),
    durationMs: Number(row.duration_ms),
    completedAt: toIso(row.completed_at)
  };
}

function canPlaceValue(board, cellIndex, value) {
  const row = Math.floor(cellIndex / 9);
  const col = cellIndex % 9;
  const boxRow = Math.floor(row / 3) * 3;
  const boxCol = Math.floor(col / 3) * 3;
  for (let i = 0; i < 9; i += 1) {
    if (board[row * 9 + i] === value) return false;
    if (board[i * 9 + col] === value) return false;
    if (board[(boxRow + Math.floor(i / 3)) * 9 + boxCol + (i % 3)] === value) return false;
  }
  return true;
}

// 计数求解器：数到 limit 个解即停，用于唯一解验证。
function countSolutions(board, limit = 2) {
  let count = 0;

  function findEmpty() {
    for (let i = 0; i < SUDOKU_CELLS; i += 1) {
      if (board[i] === 0) return i;
    }
    return -1;
  }

  function solve() {
    if (count >= limit) return;
    const idx = findEmpty();
    if (idx === -1) {
      count += 1;
      return;
    }
    for (let value = 1; value <= 9; value += 1) {
      if (canPlaceValue(board, idx, value)) {
        board[idx] = value;
        solve();
        board[idx] = 0;
        if (count >= limit) return;
      }
    }
  }

  solve();
  return count;
}

function shuffledValues() {
  const values = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = values.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

function generateSolution() {
  const board = Array.from({ length: SUDOKU_CELLS }, () => 0);

  function fill(position) {
    if (position === SUDOKU_CELLS) return true;
    for (const value of shuffledValues()) {
      if (canPlaceValue(board, position, value)) {
        board[position] = value;
        if (fill(position + 1)) return true;
        board[position] = 0;
      }
    }
    return false;
  }

  fill(0);
  return board;
}

// 挖洞法：随机移除数字并验证唯一解，超过一个解则恢复。
function digHoles(solution, targetHoles) {
  const puzzle = [...solution];
  const order = Array.from({ length: SUDOKU_CELLS }, (_, index) => index);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }

  let holes = 0;
  for (const cellIndex of order) {
    if (holes >= targetHoles) break;
    if (puzzle[cellIndex] === 0) continue;
    const backup = puzzle[cellIndex];
    puzzle[cellIndex] = 0;
    if (countSolutions([...puzzle], 2) === 1) {
      holes += 1;
    } else {
      puzzle[cellIndex] = backup;
    }
  }
  return puzzle;
}

export function createSudoku(difficulty, gameId = crypto.randomUUID()) {
  const preset = SUDOKU_PRESETS[difficulty];
  if (!preset) throw createStoreError("数独难度不正确。");
  const solution = generateSolution();
  const puzzle = digHoles(solution, preset.holes);
  return {
    gameId,
    difficulty,
    puzzle,
    solution,
    board: [...puzzle],
    moves: 0,
    status: "playing",
    revision: 1,
    startedAt: null,
    updatedAt: null,
    lastActiveAt: null
  };
}

// 对外导出测试用。
export { countSolutions, canPlaceValue, digHoles, generateSolution };

export function toPublicSudoku(game) {
  if (!game) return null;
  return {
    gameId: game.gameId,
    difficulty: game.difficulty,
    puzzle: [...game.puzzle],
    // 解答不下发：仅在有权限/结束时由服务器自行比对。
    board: [...game.board],
    moves: Number(game.moves) || 0,
    status: game.status,
    revision: game.revision,
    startedAt: toIso(game.startedAt),
    updatedAt: toIso(game.updatedAt)
  };
}

export function normalizeSudokuAction(game, input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw createStoreError("数独操作格式不正确。");
  }
  if (!["fill", "erase"].includes(input.type)) {
    throw createStoreError("数独操作类型不正确。");
  }
  if (typeof input.revision !== "number" || !Number.isSafeInteger(input.revision) || input.revision < 1) {
    throw createStoreError("数独进度版本不正确。");
  }
  const cellIndex = input.cellIndex;
  if (typeof cellIndex !== "number" || !Number.isSafeInteger(cellIndex)
    || cellIndex < 0 || cellIndex >= SUDOKU_CELLS) {
    throw createStoreError("数独格位不正确。");
  }
  let value = 0;
  if (input.type === "fill") {
    value = input.value;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > 9) {
      throw createStoreError("数独数字必须是 1 到 9。");
    }
  }
  return { type: input.type, cellIndex, value, revision: input.revision };
}

function computeElapsedMs(game, now) {
  const startedAt = new Date(game.startedAt || now).getTime();
  const current = now.getTime();
  if (!Number.isFinite(startedAt) || current <= startedAt) return 1;
  return Math.min(SUDOKU_MAX_ELAPSED_MS, current - startedAt);
}

export function applySudokuAction(game, action, now = new Date()) {
  if (!game || game.revision !== action.revision) {
    throw createStoreError("数独进度已在其他页面更新，请重新载入。", 409);
  }
  const next = cloneGame(game);
  if (next.status !== "playing") {
    throw createStoreError("当前对局已经结束。", 409);
  }

  const cellIndex = action.cellIndex;
  if (next.puzzle[cellIndex] !== 0) {
    throw createStoreError("谜题给定的数字不能修改。");
  }

  if (action.type === "erase") {
    if (next.board[cellIndex] === 0) {
      throw createStoreError("该格已经是空的。");
    }
    next.board[cellIndex] = 0;
  } else {
    if (next.board[cellIndex] === action.value) {
      throw createStoreError("该格已是这个数字。");
    }
    next.board[cellIndex] = action.value;
  }

  next.moves += 1;
  next.revision += 1;
  next.updatedAt = now.toISOString();

  // 填满且全对则结束。
  if (next.board.every((value) => value > 0)
    && next.board.every((value, index) => value === next.solution[index])) {
    next.status = "over";
    next.durationMs = Math.max(1, computeElapsedMs(next, now));
  }
  return { game: next, moved: true };
}

export class MySqlSudokuStore {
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
      CREATE TABLE IF NOT EXISTS user_sudoku_progress (
        user_id BIGINT UNSIGNED NOT NULL,
        difficulty VARCHAR(16) NOT NULL,
        game_id CHAR(36) NOT NULL,
        puzzle_json JSON NOT NULL,
        solution_json JSON NOT NULL,
        board_json JSON NOT NULL,
        moves INT UNSIGNED NOT NULL DEFAULT 0,
        status ENUM('playing', 'over') NOT NULL DEFAULT 'playing',
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (user_id, difficulty),
        UNIQUE KEY uk_sudoku_progress_game (user_id, game_id),
        INDEX idx_sudoku_progress_updated (user_id, updated_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS sudoku_scores (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        game_id CHAR(36) NOT NULL,
        difficulty VARCHAR(16) NOT NULL,
        moves INT UNSIGNED NOT NULL,
        duration_ms BIGINT UNSIGNED NOT NULL,
        completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        UNIQUE KEY uk_sudoku_score_game (user_id, game_id),
        INDEX idx_sudoku_scores_user (user_id, difficulty, duration_ms, moves),
        INDEX idx_sudoku_scores_rank (difficulty, duration_ms, moves, completed_at, id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  }

  progressColumns() {
    return `game_id, difficulty, puzzle_json, solution_json, board_json,
            moves, status, revision, started_at, updated_at`;
  }

  scoreColumns() {
    return `id, user_id, game_id, difficulty, moves, duration_ms, completed_at`;
  }

  async listProgress(userId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT ${this.progressColumns()}
         FROM user_sudoku_progress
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
         FROM user_sudoku_progress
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
        `INSERT INTO user_sudoku_progress
          (user_id, difficulty, game_id, puzzle_json, solution_json, board_json,
           moves, status, revision, started_at, updated_at)
         VALUES
          (:userId, :difficulty, :gameId, :puzzleJson, :solutionJson, :boardJson,
           0, 'playing', 1, NOW(3), NOW(3))`,
        {
          userId,
          difficulty: game.difficulty,
          gameId: game.gameId,
          puzzleJson: JSON.stringify(game.puzzle),
          solutionJson: JSON.stringify(game.solution),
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
           FROM user_sudoku_progress
          WHERE user_id = :userId AND game_id = :gameId
          LIMIT 1
          FOR UPDATE`,
        { userId, gameId }
      );
      if (!rows[0]) {
        const [scoreRows] = await connection.query(
          `SELECT ${this.scoreColumns()}
             FROM sudoku_scores
            WHERE user_id = :userId AND game_id = :gameId
            LIMIT 1`,
          { userId, gameId }
        );
        if (scoreRows[0]) {
          await connection.commit();
          return { game: null, moved: false, score: mapScoreRow(scoreRows[0]), completed: true, duplicate: true };
        }
        throw createStoreError("数独进度不存在。", 404);
      }

      const current = mapProgressRow(rows[0]);
      const { game: next, moved } = applySudokuAction(current, action, new Date());
      if (next.status === "over") {
        const [result] = await connection.query(
          `INSERT INTO sudoku_scores
            (user_id, game_id, difficulty, moves, duration_ms, completed_at)
           VALUES
            (:userId, :gameId, :difficulty, :moves, :durationMs, NOW(3))`,
          {
            userId,
            gameId,
            difficulty: next.difficulty,
            moves: next.moves,
            durationMs: next.durationMs
          }
        );
        await connection.query(
          `DELETE FROM user_sudoku_progress
            WHERE user_id = :userId AND game_id = :gameId`,
          { userId, gameId }
        );
        const [scoreRows] = await connection.query(
          `SELECT ${this.scoreColumns()}
             FROM sudoku_scores
            WHERE id = :id
            LIMIT 1`,
          { id: result.insertId }
        );
        await connection.commit();
        return { game: next, moved, score: mapScoreRow(scoreRows[0]), completed: true, duplicate: false };
      }

      if (moved) {
        await connection.query(
          `UPDATE user_sudoku_progress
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
      `DELETE FROM user_sudoku_progress
        WHERE user_id = :userId AND game_id = :gameId AND revision = :revision`,
      { userId, gameId, revision }
    );
    if (result.affectedRows > 0) return true;
    const current = await this.getGame(userId, gameId);
    if (!current) return false;
    throw createStoreError("数独进度已在其他页面更新，请重新载入。", 409);
  }

  async getScoreByGame(userId, gameId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT ${this.scoreColumns()}
         FROM sudoku_scores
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
                    ORDER BY duration_ms ASC, moves ASC, completed_at ASC, id ASC
                  ) AS score_order
             FROM sudoku_scores AS score
            WHERE user_id = :userId
         ) AS ranked_scores
        WHERE score_order = 1
        ORDER BY FIELD(difficulty, 'easy', 'classic', 'hard')`,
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
                    ORDER BY duration_ms ASC, moves ASC, completed_at ASC, id ASC
                  ) AS user_order
             FROM sudoku_scores AS score
             JOIN users AS account ON account.id = score.user_id AND account.status = 'active'
             JOIN roles AS account_role
               ON account_role.role_key = account.role AND account_role.status = 'active'
            WHERE score.difficulty = :difficulty
         ) AS ranked_scores
        WHERE user_order = 1
        ORDER BY duration_ms ASC, moves ASC, completed_at ASC, id ASC
        LIMIT :limit`,
      { difficulty, limit }
    );
    return rows.map(mapScoreRow);
  }
}

export class MemorySudokuStore {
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
    if (!entry) throw createStoreError("数独进度不存在。", 404);
    const { game: next, moved } = applySudokuAction(entry[1], action, this.now());
    if (next.status === "over") {
      const score = {
        id: this.nextScoreId++,
        userId: Number(userId),
        gameId,
        difficulty: next.difficulty,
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
      throw createStoreError("数独进度已在其他页面更新，请重新载入。", 409);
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
      .sort((left, right) => left.durationMs - right.durationMs
        || left.moves - right.moves
        || String(left.completedAt).localeCompare(String(right.completedAt))
        || left.id - right.id)
      .forEach((score) => {
        if (!bestByDifficulty.has(score.difficulty)) bestByDifficulty.set(score.difficulty, score);
      });
    return SUDOKU_DIFFICULTIES
      .map((difficulty) => bestByDifficulty.get(difficulty))
      .filter(Boolean)
      .map((score) => ({ ...score }));
  }

  async listLeaderboard(difficulty, limit = 20) {
    const bestByUser = new Map();
    this.scores
      .filter((score) => score.difficulty === difficulty)
      .sort((left, right) => left.durationMs - right.durationMs
        || left.moves - right.moves
        || String(left.completedAt).localeCompare(String(right.completedAt))
        || left.id - right.id)
      .forEach((score) => {
        if (!bestByUser.has(score.userId)) bestByUser.set(score.userId, score);
      });
    return [...bestByUser.values()].slice(0, limit).map((score) => ({ ...score }));
  }
}
