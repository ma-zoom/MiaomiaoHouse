import crypto from "node:crypto";

export const MINESWEEPER_PRESETS = Object.freeze({
  beginner: Object.freeze({ difficulty: "beginner", label: "初级", rows: 9, cols: 9, mineCount: 10 }),
  intermediate: Object.freeze({ difficulty: "intermediate", label: "中级", rows: 16, cols: 16, mineCount: 40 }),
  expert: Object.freeze({ difficulty: "expert", label: "高级", rows: 16, cols: 30, mineCount: 99 })
});

export const MINESWEEPER_DIFFICULTIES = Object.freeze(Object.keys(MINESWEEPER_PRESETS));
export const MINESWEEPER_MAX_ELAPSED_MS = 7 * 24 * 60 * 60 * 1000;

function createStoreError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function ensureProgressColumn(pool, columnName, definition) {
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS column_count
       FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'user_minesweeper_progress'
        AND column_name = :columnName`,
    { columnName }
  );
  if (Number(rows[0]?.column_count) > 0) return;

  try {
    await pool.query(`ALTER TABLE user_minesweeper_progress ADD COLUMN ${columnName} ${definition}`);
  } catch (error) {
    // Startup migration and another process can win the same ALTER race.
    if (error?.code !== "ER_DUP_FIELDNAME" && error?.errno !== 1060) throw error;
  }
}

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function parseJsonArray(value) {
  if (Array.isArray(value)) return value.map(Number);
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(Number) : [];
  } catch {
    return [];
  }
}

function cloneGame(game) {
  if (!game) return null;
  const { userId: _userId, ...publicGame } = game;
  return {
    ...publicGame,
    mines: [...game.mines],
    revealed: [...game.revealed],
    flagged: [...game.flagged],
    lastActiveAt: game.lastActiveAt ?? null
  };
}

function mapProgressRow(row) {
  return {
    gameId: row.game_id,
    difficulty: row.difficulty,
    rows: Number(row.board_rows),
    cols: Number(row.board_cols),
    mineCount: Number(row.mine_count),
    mines: parseJsonArray(row.mines_json),
    revealed: parseJsonArray(row.revealed_json),
    flagged: parseJsonArray(row.flagged_json),
    status: row.status,
    explodedIndex: row.exploded_index === null || row.exploded_index === undefined
      ? null
      : Number(row.exploded_index),
    elapsedMs: Number(row.elapsed_ms),
    revision: Number(row.revision),
    timerActive: row.timer_active !== 0 && row.timer_active !== false,
    lastActiveAt: toIso(row.last_active_at),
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
    rows: Number(row.board_rows),
    cols: Number(row.board_cols),
    mineCount: Number(row.mine_count),
    durationMs: Number(row.duration_ms),
    completedAt: toIso(row.completed_at)
  };
}

function getNeighborIndexes(index, rows, cols) {
  const row = Math.floor(index / cols);
  const col = index % cols;
  const neighbors = [];
  for (let rowOffset = -1; rowOffset <= 1; rowOffset += 1) {
    for (let colOffset = -1; colOffset <= 1; colOffset += 1) {
      if (rowOffset === 0 && colOffset === 0) continue;
      const nextRow = row + rowOffset;
      const nextCol = col + colOffset;
      if (nextRow >= 0 && nextRow < rows && nextCol >= 0 && nextCol < cols) {
        neighbors.push(nextRow * cols + nextCol);
      }
    }
  }
  return neighbors;
}

function generateMines(rows, cols, mineCount, firstIndex) {
  const excluded = new Set([firstIndex, ...getNeighborIndexes(firstIndex, rows, cols)]);
  let candidates = Array.from({ length: rows * cols }, (_, index) => index)
    .filter((index) => !excluded.has(index));

  if (candidates.length < mineCount) {
    candidates = Array.from({ length: rows * cols }, (_, index) => index)
      .filter((index) => index !== firstIndex);
  }

  for (let index = candidates.length - 1; index > 0; index -= 1) {
    const swapIndex = crypto.randomInt(index + 1);
    [candidates[index], candidates[swapIndex]] = [candidates[swapIndex], candidates[index]];
  }
  return candidates.slice(0, mineCount).sort((left, right) => left - right);
}

export function revealMinesweeperArea(startIndex, rows, cols, mines) {
  const mineSet = new Set(mines);
  if (mineSet.has(startIndex)) return [startIndex];

  const revealed = new Set();
  const queue = [startIndex];
  while (queue.length > 0) {
    const index = queue.shift();
    if (revealed.has(index) || mineSet.has(index)) continue;
    revealed.add(index);
    const neighbors = getNeighborIndexes(index, rows, cols);
    const adjacentMines = neighbors.filter((neighbor) => mineSet.has(neighbor)).length;
    if (adjacentMines === 0) {
      neighbors.forEach((neighbor) => {
        if (!revealed.has(neighbor) && !mineSet.has(neighbor)) queue.push(neighbor);
      });
    }
  }
  return [...revealed].sort((left, right) => left - right);
}

export function createMinesweeperGame(difficulty, firstIndex, gameId = crypto.randomUUID()) {
  const preset = MINESWEEPER_PRESETS[difficulty];
  if (!preset) throw createStoreError("扫雷难度不正确。");
  const cellCount = preset.rows * preset.cols;
  if (!Number.isInteger(firstIndex) || firstIndex < 0 || firstIndex >= cellCount) {
    throw createStoreError("首次翻开的格子不正确。");
  }

  let mines = [];
  let revealed = [];
  for (let attempt = 0; attempt < 100; attempt += 1) {
    mines = generateMines(preset.rows, preset.cols, preset.mineCount, firstIndex);
    revealed = revealMinesweeperArea(firstIndex, preset.rows, preset.cols, mines);
    if (revealed.length < cellCount - preset.mineCount) break;
  }
  if (revealed.length >= cellCount - preset.mineCount) {
    throw createStoreError("暂时无法生成有效雷区，请重试。", 503);
  }
  return {
    gameId,
    difficulty,
    rows: preset.rows,
    cols: preset.cols,
    mineCount: preset.mineCount,
    mines,
    revealed,
    flagged: [],
    status: "playing",
    explodedIndex: null,
    elapsedMs: 0,
    revision: 1,
    timerActive: true,
    lastActiveAt: null
  };
}

export function toPublicMinesweeperGame(game) {
  if (!game) return null;
  const mineSet = new Set(game.mines);
  const numbers = Object.fromEntries(
    game.revealed
      .filter((index) => !mineSet.has(index))
      .map((index) => [index, getNeighborIndexes(index, game.rows, game.cols)
        .filter((neighbor) => mineSet.has(neighbor)).length])
  );
  return {
    gameId: game.gameId,
    difficulty: game.difficulty,
    rows: game.rows,
    cols: game.cols,
    mineCount: game.mineCount,
    revealed: [...game.revealed],
    flagged: [...game.flagged],
    numbers,
    mines: game.status === "playing" ? undefined : [...game.mines],
    status: game.status,
    explodedIndex: game.explodedIndex ?? null,
    elapsedMs: Number(game.elapsedMs) || 0,
    revision: game.revision,
    timerActive: game.timerActive === true,
    activeSince: game.timerActive ? toIso(game.lastActiveAt) : null,
    startedAt: toIso(game.startedAt),
    updatedAt: toIso(game.updatedAt)
  };
}

function normalizeActionIndex(value, game) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value >= game.rows * game.cols) {
    throw createStoreError("扫雷格子位置不正确。");
  }
  return value;
}

export function normalizeMinesweeperAction(game, input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw createStoreError("扫雷操作格式不正确。");
  }
  const type = input.type;
  if (!["reveal", "toggle_flag", "chord", "pause", "resume"].includes(type)) {
    throw createStoreError("扫雷操作类型不正确。");
  }
  if (typeof input.revision !== "number" || !Number.isSafeInteger(input.revision) || input.revision < 1) {
    throw createStoreError("扫雷进度版本不正确。");
  }
  return {
    type,
    revision: input.revision,
    index: ["reveal", "toggle_flag", "chord"].includes(type)
      ? normalizeActionIndex(input.index, game)
      : null
  };
}

function accrueElapsed(game, now) {
  if (!game.timerActive || !game.lastActiveAt) return;
  const previous = new Date(game.lastActiveAt).getTime();
  const current = now.getTime();
  if (Number.isFinite(previous) && current > previous) {
    game.elapsedMs = Math.min(
      MINESWEEPER_MAX_ELAPSED_MS,
      Number(game.elapsedMs || 0) + current - previous
    );
  }
  game.lastActiveAt = now;
}

function revealServerArea(game, startIndex) {
  const mineSet = new Set(game.mines);
  const flaggedSet = new Set(game.flagged);
  if (mineSet.has(startIndex)) {
    game.revealed = [...new Set([...game.revealed, startIndex])].sort((a, b) => a - b);
    game.status = "lost";
    game.explodedIndex = startIndex;
    return;
  }
  const revealed = new Set(game.revealed);
  revealMinesweeperArea(startIndex, game.rows, game.cols, game.mines).forEach((index) => {
    if (!flaggedSet.has(index)) revealed.add(index);
  });
  game.revealed = [...revealed].sort((a, b) => a - b);
}

export function applyMinesweeperAction(game, action, now = new Date()) {
  if (!game || game.revision !== action.revision) {
    throw createStoreError("扫雷进度已在其他页面更新，请重新载入。", 409);
  }
  const next = cloneGame(game);

  if (action.type === "resume") {
    if (next.status !== "playing") throw createStoreError("当前对局不能继续。", 409);
    if (next.timerActive) accrueElapsed(next, now);
    next.timerActive = true;
    next.lastActiveAt = now;
  } else if (action.type === "pause") {
    accrueElapsed(next, now);
    next.timerActive = false;
    next.lastActiveAt = null;
  } else {
    if (next.status !== "playing") throw createStoreError("当前对局已经结束。", 409);
    if (next.timerActive) accrueElapsed(next, now);
    else {
      next.timerActive = true;
      next.lastActiveAt = now;
    }

    if (action.type === "toggle_flag") {
      if (!next.revealed.includes(action.index)) {
        const flagged = new Set(next.flagged);
        if (flagged.has(action.index)) flagged.delete(action.index);
        else if (flagged.size < next.mineCount) flagged.add(action.index);
        next.flagged = [...flagged].sort((a, b) => a - b);
      }
    } else if (action.type === "reveal") {
      if (!next.flagged.includes(action.index) && !next.revealed.includes(action.index)) {
        revealServerArea(next, action.index);
      }
    } else {
      if (!next.revealed.includes(action.index)) throw createStoreError("只能对已翻开的数字执行连开。", 409);
      const mineSet = new Set(next.mines);
      const neighbors = getNeighborIndexes(action.index, next.rows, next.cols);
      const adjacentMines = neighbors.filter((index) => mineSet.has(index)).length;
      const adjacentFlags = neighbors.filter((index) => next.flagged.includes(index)).length;
      if (adjacentMines <= 0 || adjacentFlags !== adjacentMines) {
        throw createStoreError("周围旗标数量与数字不一致。", 409);
      }
      for (const index of neighbors) {
        if (!next.flagged.includes(index) && !next.revealed.includes(index)) {
          revealServerArea(next, index);
          if (next.status === "lost") break;
        }
      }
    }
  }

  const safeCount = next.rows * next.cols - next.mineCount;
  if (next.status === "playing" && next.revealed.length === safeCount) {
    next.status = "won";
  }
  if (next.status !== "playing") {
    next.timerActive = false;
    next.lastActiveAt = null;
    next.elapsedMs = Math.max(1, next.elapsedMs);
  }
  next.revision += 1;
  next.updatedAt = now.toISOString();
  return next;
}

export class MySqlMinesweeperStore {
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
      CREATE TABLE IF NOT EXISTS user_minesweeper_progress (
        user_id BIGINT UNSIGNED NOT NULL,
        difficulty VARCHAR(16) NOT NULL,
        game_id CHAR(36) NOT NULL,
        board_rows SMALLINT UNSIGNED NOT NULL,
        board_cols SMALLINT UNSIGNED NOT NULL,
        mine_count SMALLINT UNSIGNED NOT NULL,
        mines_json JSON NOT NULL,
        revealed_json JSON NOT NULL,
        flagged_json JSON NOT NULL,
        status ENUM('playing', 'lost') NOT NULL DEFAULT 'playing',
        exploded_index INT UNSIGNED NULL,
        elapsed_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        timer_active TINYINT(1) NOT NULL DEFAULT 1,
        last_active_at DATETIME(3) NULL,
        started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (user_id, difficulty),
        UNIQUE KEY uk_minesweeper_progress_game (user_id, game_id),
        INDEX idx_minesweeper_progress_updated (user_id, updated_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS minesweeper_scores (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        game_id CHAR(36) NOT NULL,
        difficulty VARCHAR(16) NOT NULL,
        board_rows SMALLINT UNSIGNED NOT NULL,
        board_cols SMALLINT UNSIGNED NOT NULL,
        mine_count SMALLINT UNSIGNED NOT NULL,
        duration_ms BIGINT UNSIGNED NOT NULL,
        completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        UNIQUE KEY uk_minesweeper_score_game (user_id, game_id),
        INDEX idx_minesweeper_scores_user (user_id, difficulty, duration_ms, completed_at),
        INDEX idx_minesweeper_scores_rank (difficulty, duration_ms, completed_at, id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    await ensureProgressColumn(
      this.pool,
      "timer_active",
      "TINYINT(1) NOT NULL DEFAULT 0 AFTER revision"
    );
    await ensureProgressColumn(
      this.pool,
      "last_active_at",
      "DATETIME(3) NULL AFTER timer_active"
    );
  }

  async listProgress(userId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT game_id, difficulty, board_rows, board_cols, mine_count,
              mines_json, revealed_json, flagged_json, status, exploded_index,
              elapsed_ms, revision, timer_active, last_active_at, started_at, updated_at
         FROM user_minesweeper_progress
        WHERE user_id = :userId
        ORDER BY updated_at DESC`,
      { userId }
    );
    return rows.map(mapProgressRow);
  }

  async getGame(userId, gameId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT game_id, difficulty, board_rows, board_cols, mine_count,
              mines_json, revealed_json, flagged_json, status, exploded_index,
              elapsed_ms, revision, timer_active, last_active_at, started_at, updated_at
         FROM user_minesweeper_progress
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
        `INSERT INTO user_minesweeper_progress
        (user_id, difficulty, game_id, board_rows, board_cols, mine_count,
         mines_json, revealed_json, flagged_json, status, exploded_index,
         elapsed_ms, revision, timer_active, last_active_at, started_at, updated_at)
       VALUES
        (:userId, :difficulty, :gameId, :rows, :cols, :mineCount,
         :minesJson, :revealedJson, :flaggedJson, 'playing', NULL,
         0, 1, 1, NOW(3), NOW(3), NOW(3))`,
        {
          userId,
          ...game,
          minesJson: JSON.stringify(game.mines),
          revealedJson: JSON.stringify(game.revealed),
          flaggedJson: JSON.stringify(game.flagged)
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
        `SELECT game_id, difficulty, board_rows, board_cols, mine_count,
                mines_json, revealed_json, flagged_json, status, exploded_index,
                elapsed_ms, revision, timer_active, last_active_at, started_at, updated_at
           FROM user_minesweeper_progress
          WHERE user_id = :userId AND game_id = :gameId
          LIMIT 1
          FOR UPDATE`,
        { userId, gameId }
      );
      if (!rows[0]) {
        const [scoreRows] = await connection.query(
          `SELECT id, user_id, game_id, difficulty, board_rows, board_cols,
                  mine_count, duration_ms, completed_at
             FROM minesweeper_scores
            WHERE user_id = :userId AND game_id = :gameId
            LIMIT 1`,
          { userId, gameId }
        );
        if (scoreRows[0]) {
          await connection.commit();
          return { game: null, score: mapScoreRow(scoreRows[0]), completed: true, duplicate: true };
        }
        throw createStoreError("扫雷进度不存在。", 404);
      }

      const current = mapProgressRow(rows[0]);
      const next = applyMinesweeperAction(current, action, new Date());
      if (next.status === "won") {
        const [result] = await connection.query(
          `INSERT INTO minesweeper_scores
            (user_id, game_id, difficulty, board_rows, board_cols, mine_count,
             duration_ms, completed_at)
           VALUES
            (:userId, :gameId, :difficulty, :rows, :cols, :mineCount,
             :durationMs, NOW(3))`,
          {
            userId,
            gameId,
            difficulty: next.difficulty,
            rows: next.rows,
            cols: next.cols,
            mineCount: next.mineCount,
            durationMs: next.elapsedMs
          }
        );
        await connection.query(
          `DELETE FROM user_minesweeper_progress
            WHERE user_id = :userId AND game_id = :gameId`,
          { userId, gameId }
        );
        const [scoreRows] = await connection.query(
          `SELECT id, user_id, game_id, difficulty, board_rows, board_cols,
                  mine_count, duration_ms, completed_at
             FROM minesweeper_scores
            WHERE id = :id
            LIMIT 1`,
          { id: result.insertId }
        );
        await connection.commit();
        return { game: next, score: mapScoreRow(scoreRows[0]), completed: true, duplicate: false };
      }

      await connection.query(
        `UPDATE user_minesweeper_progress
            SET revealed_json = :revealedJson,
                flagged_json = :flaggedJson,
                status = :status,
                exploded_index = :explodedIndex,
                elapsed_ms = :elapsedMs,
                revision = :nextRevision,
                timer_active = :timerActive,
                last_active_at = :lastActiveAt,
                updated_at = NOW(3)
          WHERE user_id = :userId
            AND game_id = :gameId
            AND revision = :revision`,
        {
          userId,
          gameId,
          revision: action.revision,
          nextRevision: next.revision,
          revealedJson: JSON.stringify(next.revealed),
          flaggedJson: JSON.stringify(next.flagged),
          status: next.status,
          explodedIndex: next.explodedIndex,
          elapsedMs: next.elapsedMs,
          timerActive: next.timerActive ? 1 : 0,
          lastActiveAt: next.lastActiveAt
        }
      );
      await connection.commit();
      return { game: next, score: null, completed: false, duplicate: false };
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
      `DELETE FROM user_minesweeper_progress
        WHERE user_id = :userId AND game_id = :gameId AND revision = :revision`,
      { userId, gameId, revision }
    );
    if (result.affectedRows > 0) return true;
    const current = await this.getGame(userId, gameId);
    if (!current) return false;
    throw createStoreError("扫雷进度已在其他页面更新，请重新载入。", 409);
  }

  async getScoreByGame(userId, gameId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT id, user_id, game_id, difficulty, board_rows, board_cols,
              mine_count, duration_ms, completed_at
         FROM minesweeper_scores
        WHERE user_id = :userId AND game_id = :gameId
        LIMIT 1`,
      { userId, gameId }
    );
    return rows[0] ? mapScoreRow(rows[0]) : null;
  }

  async listPersonalBests(userId) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT id, user_id, game_id, difficulty, board_rows, board_cols,
              mine_count, duration_ms, completed_at
         FROM (
           SELECT score.*,
                  ROW_NUMBER() OVER (
                    PARTITION BY difficulty
                    ORDER BY duration_ms ASC, completed_at ASC, id ASC
                  ) AS score_order
             FROM minesweeper_scores AS score
            WHERE user_id = :userId
         ) AS ranked_scores
        WHERE score_order = 1
        ORDER BY FIELD(difficulty, 'beginner', 'intermediate', 'expert')`,
      { userId }
    );
    return rows.map(mapScoreRow);
  }

  async listLeaderboard(difficulty, limit = 20) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT id, user_id, game_id, difficulty, board_rows, board_cols,
              mine_count, duration_ms, completed_at
         FROM (
           SELECT score.*,
                  ROW_NUMBER() OVER (
                    PARTITION BY user_id
                    ORDER BY duration_ms ASC, completed_at ASC, id ASC
                  ) AS user_order
             FROM minesweeper_scores AS score
             JOIN users AS account ON account.id = score.user_id AND account.status = 'active'
             JOIN roles AS account_role
               ON account_role.role_key = account.role AND account_role.status = 'active'
            WHERE score.difficulty = :difficulty
         ) AS ranked_scores
        WHERE user_order = 1
        ORDER BY duration_ms ASC, completed_at ASC, id ASC
        LIMIT :limit`,
      { difficulty, limit }
    );
    return rows.map(mapScoreRow);
  }
}

export class MemoryMinesweeperStore {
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
      timerActive: true,
      lastActiveAt: now,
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
      return { game: null, score: { ...existingScore }, completed: true, duplicate: true };
    }
    const entry = [...this.progress.entries()].find(([, item]) =>
      item.userId === Number(userId) && item.gameId === gameId
    );
    if (!entry) throw createStoreError("扫雷进度不存在。", 404);
    const next = applyMinesweeperAction(entry[1], action, this.now());
    if (next.status === "won") {
      const score = {
        id: this.nextScoreId++,
        userId: Number(userId),
        gameId,
        difficulty: next.difficulty,
        rows: next.rows,
        cols: next.cols,
        mineCount: next.mineCount,
        durationMs: next.elapsedMs,
        completedAt: this.now().toISOString()
      };
      this.scores.push(score);
      this.progress.delete(entry[0]);
      return { game: cloneGame(next), score: { ...score }, completed: true, duplicate: false };
    }
    const saved = { ...next, userId: Number(userId) };
    this.progress.set(entry[0], saved);
    return { game: cloneGame(saved), score: null, completed: false, duplicate: false };
  }

  async removeGame(userId, gameId, revision) {
    const entry = [...this.progress.entries()].find(([, item]) =>
      item.userId === Number(userId) && item.gameId === gameId
    );
    if (!entry) return false;
    if (entry[1].revision !== revision) {
      throw createStoreError("扫雷进度已在其他页面更新，请重新载入。", 409);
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
        || String(left.completedAt).localeCompare(String(right.completedAt))
        || left.id - right.id)
      .forEach((score) => {
        if (!bestByDifficulty.has(score.difficulty)) bestByDifficulty.set(score.difficulty, score);
      });
    return MINESWEEPER_DIFFICULTIES
      .map((difficulty) => bestByDifficulty.get(difficulty))
      .filter(Boolean)
      .map((score) => ({ ...score }));
  }

  async listLeaderboard(difficulty, limit = 20) {
    const bestByUser = new Map();
    this.scores
      .filter((score) => score.difficulty === difficulty)
      .sort((left, right) => left.durationMs - right.durationMs
        || String(left.completedAt).localeCompare(String(right.completedAt))
        || left.id - right.id)
      .forEach((score) => {
        if (!bestByUser.has(score.userId)) bestByUser.set(score.userId, score);
      });
    return [...bestByUser.values()].slice(0, limit).map((score) => ({ ...score }));
  }
}
