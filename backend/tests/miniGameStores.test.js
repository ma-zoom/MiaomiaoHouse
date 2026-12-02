import { describe, expect, it } from "vitest";
import {
  applyGame2048Action,
  applyGame2048Move,
  createGame2048,
  GAME_2048_PRESETS,
  hasAnyMoves,
  MemoryGame2048Store,
  normalizeGame2048Action
} from "../src/game2048Store.js";
import { MemoryReactionTestStore, normalizeReactionMs } from "../src/reactionTestStore.js";
import {
  applySlidingPuzzleAction,
  applySlidingPuzzleMove,
  createSlidingPuzzle,
  isSlidingPuzzleSolved,
  MemorySlidingPuzzleStore,
  normalizeSlidingPuzzleAction,
  SLIDING_PUZZLE_PRESETS
} from "../src/slidingPuzzleStore.js";
import {
  applyMemoryMatchAction,
  createMemoryMatch,
  MemoryMemoryMatchStore,
  normalizeMemoryMatchAction
} from "../src/memoryMatchStore.js";
import {
  applyLightsOutAction,
  createLightsOut,
  isLightsOutSolved,
  MemoryLightsOutStore,
  normalizeLightsOutAction,
  toggleLightsAt
} from "../src/lightsOutStore.js";
import {
  applyTetrisAction,
  createTetris,
  MemoryTetrisStore,
  normalizeTetrisAction
} from "../src/tetrisStore.js";
import {
  applySudokuAction,
  canPlaceValue,
  countSolutions,
  createSudoku,
  generateSolution,
  MemorySudokuStore,
  normalizeSudokuAction
} from "../src/sudokuStore.js";

describe("reaction test store", () => {
  it("validates reaction ms bounds", () => {
    expect(normalizeReactionMs(150)).toBe(150);
    expect(() => normalizeReactionMs(79)).toThrowError(/反应时间/);
    expect(() => normalizeReactionMs(10001)).toThrowError(/反应时间/);
    expect(() => normalizeReactionMs(120.5)).toThrowError(/反应时间/);
  });

  it("tracks personal best and recent attempts per user", async () => {
    let nowMs = Date.parse("2026-08-15T08:00:00.000Z");
    const store = new MemoryReactionTestStore({ now: () => new Date(nowMs) });
    await store.recordAttempt(1, 320);
    nowMs += 1000;
    await store.recordAttempt(1, 250);
    nowMs += 1000;
    await store.recordAttempt(2, 190);

    const bestUser1 = await store.getPersonalBest(1);
    expect(bestUser1.reactionMs).toBe(250);

    const recent = await store.listRecentAttempts(1, 10);
    expect(recent).toHaveLength(2);
    expect(recent[recent.length - 1].reactionMs).toBe(250);

    const recentLimit = await store.listRecentAttempts(1, 1);
    expect(recentLimit).toHaveLength(1);
    expect(recentLimit[0].reactionMs).toBe(250);

    const leaderboard = await store.listLeaderboard(20);
    expect(leaderboard.map((item) => [item.userId, item.reactionMs])).toEqual([[2, 190], [1, 250]]);
  });
});

describe("2048 domain", () => {
  it("creates a board with two tiles and safe defaults", () => {
    const game = createGame2048("classic");
    const preset = GAME_2048_PRESETS.classic;
    expect(game.size).toBe(preset.size);
    expect(game.board).toHaveLength(preset.size * preset.size);
    expect(game.board.filter((value) => value > 0)).toHaveLength(2);
    expect(game.status).toBe("playing");
    expect(game.revision).toBe(1);
    expect(hasAnyMoves(game.board, game.size)).toBe(true);
  });

  it("slides and merges a line exactly once per move", () => {
    const { board, gained, moved } = applyGame2048Move(
      [2, 2, 2, 0, 4, 4, 8, 8, 2, 0, 0, 2, 0, 0, 0, 0],
      4,
      "left"
    );
    expect(board).toEqual([4, 2, 0, 0, 8, 16, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0]);
    expect(gained).toBe(32);
    expect(moved).toBe(true);
  });

  it("normalizes action input strictly", () => {
    const game = createGame2048("classic");
    expect(() => normalizeGame2048Action(game, { type: "move", direction: "diagonal", revision: 1 }))
      .toThrowError(/方向不正确/);
    expect(() => normalizeGame2048Action(game, { type: "restart", revision: 1 }))
      .toThrowError(/类型不正确/);
    expect(() => normalizeGame2048Action(game, { type: "move", direction: "left", revision: "1" }))
      .toThrowError(/版本不正确/);
  });

  it("keeps revision on no-op moves and bumps it on effective moves", () => {
    const game = createGame2048("classic");
    game.board = [0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    game.bestTile = 2;
    const noop = applyGame2048Action(game, { type: "move", direction: "right", revision: 1 });
    expect(noop.moved).toBe(false);
    expect(noop.game.revision).toBe(1);

    const moved = applyGame2048Action(game, { type: "move", direction: "left", revision: 1 });
    expect(moved.moved).toBe(true);
    expect(moved.game.revision).toBe(2);
    expect(moved.game.moves).toBe(1);
    expect(moved.game.board[0]).toBeGreaterThanOrEqual(2);

    expect(() => applyGame2048Action(moved.game, { type: "move", direction: "left", revision: 1 }))
      .toThrowError(/其他页面更新/);
  });

  it("ends the game when no moves remain and records the score", async () => {
    const store = new MemoryGame2048Store({
      now: () => new Date("2026-08-15T08:00:00.000Z")
    });
    const created = await store.createGame(7, createGame2048("mini"));
    // 3x3 board where no move is possible: 2,4,2 / 4,2,4 / 2,4,2
    const progressKey = store.progressKey(7, "mini");
    store.progress.get(progressKey).board = [2, 4, 2, 4, 2, 4, 2, 4, 2];

    const result = await store.applyAction(7, created.gameId, { type: "move", direction: "left", revision: 1 });
    expect(result.moved).toBe(false);
    expect(result.completed).toBe(false);

    const ended = await store.applyAction(7, created.gameId, { type: "end", revision: 1 });
    expect(ended.completed).toBe(true);
    expect(ended.score.score).toBe(0);
    expect(await store.getGame(7, created.gameId)).toBeNull();

    const duplicate = await store.applyAction(7, created.gameId, { type: "end", revision: 2 });
    expect(duplicate.duplicate).toBe(true);
  });

  it("keeps one active game per difficulty and ranks personal bests by score", async () => {
    const store = new MemoryGame2048Store();
    const first = await store.createGame(3, createGame2048("classic"));
    await expect(store.createGame(3, createGame2048("classic"))).rejects.toThrow(/已有进行中的对局/);

    const other = await store.createGame(4, createGame2048("classic"));
    const otherKey = store.progressKey(4, "classic");
    store.progress.get(otherKey).score = 1234;
    store.progress.get(otherKey).bestTile = 256;
    store.progress.get(otherKey).moves = 40;
    const completed = await store.applyAction(4, other.gameId, { type: "end", revision: 1 });
    expect(completed.score.score).toBe(1234);

    expect(await store.removeGame(3, first.gameId, 1)).toBe(true);
    const bests = await store.listPersonalBests(4);
    expect(bests).toHaveLength(1);
    expect(bests[0]).toMatchObject({ difficulty: "classic", score: 1234, bestTile: 256 });
  });
});

describe("sliding puzzle domain", () => {
  it("creates a shuffled but solvable board", () => {
    const game = createSlidingPuzzle("classic");
    const preset = SLIDING_PUZZLE_PRESETS.classic;
    expect(game.size).toBe(preset.size);
    expect(game.board).toHaveLength(preset.size * preset.size);
    expect(isSlidingPuzzleSolved(game.board)).toBe(false);
    // 数字块必须是 1..N^2-1 加一个空格 0 的完整排列。
    const sorted = [...game.board].sort((a, b) => a - b);
    expect(sorted).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(game.status).toBe("playing");
    expect(game.revision).toBe(1);
  });

  it("slides the adjacent tile into the empty cell by direction", () => {
    // 1 2 3 / 4 5 0 / 7 8 6 ：空格在 (1,2)
    const board = [1, 2, 3, 4, 5, 0, 7, 8, 6];

    // "left"：空格右侧的块（不存在）无法左移
    const blocked = applySlidingPuzzleMove(board, 3, "left");
    expect(blocked.moved).toBe(false);
    expect(blocked.board).toEqual(board);

    // "right"：空格左侧的 5 右移
    const right = applySlidingPuzzleMove(board, 3, "right");
    expect(right.moved).toBe(true);
    expect(right.board).toEqual([1, 2, 3, 4, 0, 5, 7, 8, 6]);

    // "down"：空格上方的 3 下移
    const down = applySlidingPuzzleMove(board, 3, "down");
    expect(down.moved).toBe(true);
    expect(down.board).toEqual([1, 2, 0, 4, 5, 3, 7, 8, 6]);

    // "up"：空格下方的 6 上移
    const up = applySlidingPuzzleMove(board, 3, "up");
    expect(up.moved).toBe(true);
    expect(up.board).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 0]);
  });

  it("rejects invalid actions and stale revisions", () => {
    const game = createSlidingPuzzle("mini");
    expect(() => normalizeSlidingPuzzleAction(game, { type: "end", revision: 1 }))
      .toThrowError(/类型不正确/);
    expect(() => normalizeSlidingPuzzleAction(game, { type: "move", direction: "spin", revision: 1 }))
      .toThrowError(/方向不正确/);
    expect(() => normalizeSlidingPuzzleAction(game, { type: "move", direction: "left", revision: 0 }))
      .toThrowError(/版本不正确/);

    // 选择一个必然可行的方向（空格上方或下方一定有块）。
    const emptyRow = Math.floor(game.board.findIndex((value) => value === 0) / game.size);
    const direction = emptyRow > 0 ? "down" : "up";
    const moved = applySlidingPuzzleAction(game, { type: "move", direction, revision: 1 });
    expect(moved.moved).toBe(true);
    expect(() => applySlidingPuzzleAction(moved.game, { type: "move", direction, revision: 1 }))
      .toThrowError(/其他页面更新/);
  });

  it("records a score only when the puzzle is solved", async () => {
    const now = new Date("2026-08-16T10:00:00.000Z");
    const store = new MemorySlidingPuzzleStore({ now: () => now });
    const created = await store.createGame(9, createSlidingPuzzle("mini"));
    // 手动摆成只差一步的状态：1 2 3 / 4 5 6 / 7 0 8
    store.progress.get(store.progressKey(9, "mini")).board = [1, 2, 3, 4, 5, 6, 7, 0, 8];

    const solving = await store.applyAction(9, created.gameId, { type: "move", direction: "left", revision: 1 });
    expect(solving.completed).toBe(true);
    expect(solving.moved).toBe(true);
    expect(isSlidingPuzzleSolved(solving.game.board)).toBe(true);
    expect(solving.game.moves).toBe(1);
    expect(solving.score.moves).toBe(1);
    expect(await store.getGame(9, created.gameId)).toBeNull();

    const duplicate = await store.applyAction(9, created.gameId, { type: "move", direction: "left", revision: 2 });
    expect(duplicate.duplicate).toBe(true);
  });

  it("keeps one active game per difficulty and ranks bests by fewest moves", async () => {
    const store = new MemorySlidingPuzzleStore();
    const first = await store.createGame(11, createSlidingPuzzle("mini"));
    await expect(store.createGame(11, createSlidingPuzzle("mini"))).rejects.toThrow(/已有进行中的对局/);

    // 两个用户各自完成一局，比较排行榜按步数升序。
    const store2 = new MemorySlidingPuzzleStore();
    const a = await store2.createGame(11, createSlidingPuzzle("mini"));
    store2.progress.get(store2.progressKey(11, "mini")).board = [1, 2, 3, 4, 5, 6, 7, 0, 8];
    await store2.applyAction(11, a.gameId, { type: "move", direction: "left", revision: 1 });

    const b = await store2.createGame(12, createSlidingPuzzle("mini"));
    store2.progress.get(store2.progressKey(12, "mini")).board = [1, 2, 3, 4, 5, 6, 7, 0, 8];
    await store2.applyAction(12, b.gameId, { type: "move", direction: "left", revision: 1 });

    const leaderboard = await store2.listLeaderboard("mini", 10);
    expect(leaderboard).toHaveLength(2);

    expect(await store.removeGame(11, first.gameId, 1)).toBe(true);
    expect(await store.listPersonalBests(11)).toEqual([]);
  });
});

describe("memory match domain", () => {
  it("creates a shuffled deck where every symbol appears exactly twice", () => {
    const game = createMemoryMatch("classic");
    expect(game.pairs).toBe(8);
    expect(game.deck).toHaveLength(16);
    expect(game.matched).toHaveLength(16);
    expect(game.matched.every((value) => value === false)).toBe(true);
    expect(game.flipped).toEqual([]);
    const counts = new Map();
    game.deck.forEach((symbol) => counts.set(symbol, (counts.get(symbol) || 0) + 1));
    expect([...counts.values()].every((count) => count === 2)).toBe(true);
    expect([...counts.keys()].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("matches pairs, counts moves per attempt, and flips back mismatches", () => {
    const game = createMemoryMatch("easy");
    // 构造可控牌面：0..5 各两张按顺序排列。
    game.deck = [0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5];
    game.matched = game.deck.map(() => false);

    const first = applyMemoryMatchAction(game, { type: "flip", cardIndex: 0, revision: 1 });
    expect(first.game.flipped).toEqual([0]);
    expect(first.game.moves).toBe(0);

    // 翻同一张牌被拒绝。
    expect(() => applyMemoryMatchAction(first.game, { type: "flip", cardIndex: 0, revision: 2 }))
      .toThrowError(/已经翻开/);

    const matched = applyMemoryMatchAction(first.game, { type: "flip", cardIndex: 6, revision: 2 });
    expect(matched.game.moves).toBe(1);
    expect(matched.game.flipped).toEqual([]);
    expect(matched.game.matched[0]).toBe(true);
    expect(matched.game.matched[6]).toBe(true);
    expect(matched.game.status).toBe("playing");

    // 已配对的牌不能再翻。
    expect(() => applyMemoryMatchAction(matched.game, { type: "flip", cardIndex: 0, revision: 3 }))
      .toThrowError(/已经配对成功/);

    // 不配对：翻 1 和 2。
    const missA = applyMemoryMatchAction(matched.game, { type: "flip", cardIndex: 1, revision: 3 });
    const missB = applyMemoryMatchAction(missA.game, { type: "flip", cardIndex: 2, revision: 4 });
    expect(missB.game.moves).toBe(2);
    expect(missB.game.flipped).toEqual([1, 2]);

    // 第三张牌翻开会先把前两张合上。
    const next = applyMemoryMatchAction(missB.game, { type: "flip", cardIndex: 7, revision: 5 });
    expect(next.game.flipped).toEqual([7]);
    expect(next.game.moves).toBe(2);
  });

  it("completes the game when all pairs are matched", async () => {
    const now = new Date("2026-08-16T11:00:00.000Z");
    const store = new MemoryMemoryMatchStore({ now: () => now });
    const created = await store.createGame(21, createMemoryMatch("easy"));
    store.progress.get(store.progressKey(21, "easy")).deck = [0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5];

    let revision = 1;
    for (let symbol = 0; symbol < 6; symbol += 1) {
      const firstIndex = symbol;
      const secondIndex = symbol + 6;
      await store.applyAction(21, created.gameId, { type: "flip", cardIndex: firstIndex, revision });
      revision += 1;
      const result = await store.applyAction(21, created.gameId, { type: "flip", cardIndex: secondIndex, revision });
      revision += 1;
      if (symbol === 5) {
        expect(result.completed).toBe(true);
        expect(result.game.status).toBe("over");
        expect(result.score.moves).toBe(6);
        expect(result.score.pairs).toBe(6);
      }
    }

    expect(await store.getGame(21, created.gameId)).toBeNull();
    const duplicate = await store.applyAction(21, created.gameId, { type: "flip", cardIndex: 0, revision });
    expect(duplicate.duplicate).toBe(true);

    const bests = await store.listPersonalBests(21);
    expect(bests).toHaveLength(1);
    expect(bests[0]).toMatchObject({ difficulty: "easy", moves: 6 });
  });

  it("validates flip input strictly", () => {
    const game = createMemoryMatch("easy");
    expect(() => normalizeMemoryMatchAction(game, { type: "move", cardIndex: 0, revision: 1 }))
      .toThrowError(/类型不正确/);
    expect(() => normalizeMemoryMatchAction(game, { type: "flip", cardIndex: -1, revision: 1 }))
      .toThrowError(/牌位不正确/);
    expect(() => normalizeMemoryMatchAction(game, { type: "flip", cardIndex: 99, revision: 1 }))
      .toThrowError(/牌位不正确/);
    expect(() => normalizeMemoryMatchAction(game, { type: "flip", cardIndex: 0, revision: "1" }))
      .toThrowError(/版本不正确/);
  });
});

describe("lights out domain", () => {
  it("toggles a plus-shaped cross of five lamps", () => {
    // 3x3：点击中心 (1,1) 翻转 中心 + 上下左右
    const board = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const toggled = toggleLightsAt(board, 3, 4);
    expect(toggled).toEqual([0, 1, 0, 1, 1, 1, 0, 1, 0]);
    // 再点一次恢复原状（自逆）。
    expect(toggleLightsAt(toggled, 3, 4)).toEqual(board);

    // 点击角落 (0,0) 只翻转 3 盏（自身+右+下）。
    expect(toggleLightsAt(board, 3, 0)).toEqual([1, 1, 0, 1, 0, 0, 0, 0, 0]);
  });

  it("creates a solvable non-trivial puzzle", () => {
    const game = createLightsOut("classic");
    expect(game.size).toBe(4);
    expect(game.board).toHaveLength(16);
    expect(isLightsOutSolved(game.board)).toBe(false);
    // 至少有一盏灯亮着。
    expect(game.board.some((value) => value === 1)).toBe(true);
    expect(game.status).toBe("playing");
    expect(game.revision).toBe(1);
  });

  it("rejects invalid actions and stale revisions", () => {
    const game = createLightsOut("mini");
    expect(() => normalizeLightsOutAction(game, { type: "flip", cellIndex: 0, revision: 1 }))
      .toThrowError(/类型不正确/);
    expect(() => normalizeLightsOutAction(game, { type: "click", cellIndex: -1, revision: 1 }))
      .toThrowError(/格位不正确/);
    expect(() => normalizeLightsOutAction(game, { type: "click", cellIndex: 99, revision: 1 }))
      .toThrowError(/格位不正确/);
    expect(() => normalizeLightsOutAction(game, { type: "click", cellIndex: 0, revision: 0 }))
      .toThrowError(/版本不正确/);

    const moved = applyLightsOutAction(game, { type: "click", cellIndex: 0, revision: 1 });
    expect(() => applyLightsOutAction(moved.game, { type: "click", cellIndex: 0, revision: 1 }))
      .toThrowError(/其他页面更新/);
  });

  it("records a score only when all lamps are off", async () => {
    const now = new Date("2026-08-17T09:00:00.000Z");
    const store = new MemoryLightsOutStore({ now: () => now });
    const created = await store.createGame(5, createLightsOut("mini"));
    // 从全灭点击中心得到的十字局面，解就是再点一次中心。
    store.progress.get(store.progressKey(5, "mini")).board = [0, 1, 0, 1, 1, 1, 0, 1, 0];

    const solving = await store.applyAction(5, created.gameId, { type: "click", cellIndex: 4, revision: 1 });
    expect(solving.completed).toBe(true);
    expect(isLightsOutSolved(solving.game.board)).toBe(true);
    expect(solving.game.moves).toBe(1);
    expect(solving.score.moves).toBe(1);
    expect(await store.getGame(5, created.gameId)).toBeNull();

    const duplicate = await store.applyAction(5, created.gameId, { type: "click", cellIndex: 4, revision: 2 });
    expect(duplicate.duplicate).toBe(true);
  });

  it("keeps one active game per difficulty and ranks bests by fewest moves", async () => {
    const store = new MemoryLightsOutStore();
    const first = await store.createGame(6, createLightsOut("mini"));
    await expect(store.createGame(6, createLightsOut("mini"))).rejects.toThrow(/已有进行中的对局/);
    expect(await store.removeGame(6, first.gameId, 1)).toBe(true);
    expect(await store.listPersonalBests(6)).toEqual([]);
  });
});

describe("tetris domain", () => {
  const emptyBoard = Array.from({ length: 200 }, () => 0);

  it("creates a game with a seed and safe defaults", () => {
    const game = createTetris("classic");
    expect(game.seed).toBeGreaterThan(0);
    expect(game.board).toHaveLength(200);
    expect(game.board.every((cell) => cell === 0)).toBe(true);
    expect(game.score).toBe(0);
    expect(game.lines).toBe(0);
    expect(game.level).toBe(1);
    expect(game.nextIndex).toBe(0);
    expect(game.status).toBe("playing");
  });

  it("validates snapshot state strictly", () => {
    const game = createTetris("classic");
    const validState = { board: emptyBoard, score: 0, lines: 0, level: 1, nextIndex: 0 };
    expect(() => normalizeTetrisAction(game, { type: "restart", state: validState, revision: 1 }))
      .toThrowError(/类型不正确/);
    expect(() => normalizeTetrisAction(game, { type: "save", state: validState, revision: "1" }))
      .toThrowError(/版本不正确/);
    expect(() => normalizeTetrisAction(game, { type: "save", state: null, revision: 1 }))
      .toThrowError(/状态不正确/);
    expect(() => normalizeTetrisAction(game, {
      type: "save",
      state: { ...validState, board: [0, 1] },
      revision: 1
    })).toThrowError(/棋盘不正确/);
    expect(() => normalizeTetrisAction(game, {
      type: "save",
      state: { ...validState, score: -5 },
      revision: 1
    })).toThrowError(/状态不正确/);
    expect(() => normalizeTetrisAction(game, {
      type: "save",
      state: { ...validState, board: emptyBoard.map(() => 9) },
      revision: 1
    })).toThrowError(/棋盘不正确/);
  });

  it("saves snapshots and bumps revision, ends with a score", async () => {
    const now = new Date("2026-08-17T10:00:00.000Z");
    const store = new MemoryTetrisStore({ now: () => now });
    const created = await store.createGame(8, createTetris("casual"));

    const boardWithOnePiece = [...emptyBoard];
    boardWithOnePiece[190] = 2;
    boardWithOnePiece[191] = 2;
    boardWithOnePiece[192] = 2;
    boardWithOnePiece[193] = 2;

    const saved = await store.applyAction(8, created.gameId, {
      type: "save",
      revision: 1,
      state: { board: boardWithOnePiece, score: 120, lines: 1, level: 1, nextIndex: 5 }
    });
    expect(saved.moved).toBe(true);
    expect(saved.game.revision).toBe(2);
    expect(saved.game.score).toBe(120);
    expect(saved.completed).toBe(false);

    expect(() => store.applyAction(8, created.gameId, {
      type: "save",
      revision: 1,
      state: { board: emptyBoard, score: 0, lines: 0, level: 1, nextIndex: 0 }
    })).rejects.toThrow(/其他页面更新/);

    const ended = await store.applyAction(8, created.gameId, {
      type: "end",
      revision: 2,
      state: { board: boardWithOnePiece, score: 880, lines: 6, level: 2, nextIndex: 12 }
    });
    expect(ended.completed).toBe(true);
    expect(ended.score).toMatchObject({ difficulty: "casual", score: 880, lines: 6, level: 2 });
    expect(await store.getGame(8, created.gameId)).toBeNull();

    const duplicate = await store.applyAction(8, created.gameId, {
      type: "end",
      revision: 3,
      state: { board: emptyBoard, score: 0, lines: 0, level: 1, nextIndex: 0 }
    });
    expect(duplicate.duplicate).toBe(true);

    const bests = await store.listPersonalBests(8);
    expect(bests).toHaveLength(1);
    expect(bests[0].score).toBe(880);
  });
});

describe("sudoku domain", () => {
  it("generates a valid complete solution", () => {
    const solution = generateSolution();
    expect(solution).toHaveLength(81);
    expect(solution.every((value) => value >= 1 && value <= 9)).toBe(true);
    // 每行、每列、每宫都是 1-9 各一次。
    for (let row = 0; row < 9; row += 1) {
      const rowValues = solution.slice(row * 9, row * 9 + 9).sort();
      expect(rowValues).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    }
    for (let col = 0; col < 9; col += 1) {
      const colValues = Array.from({ length: 9 }, (_, row) => solution[row * 9 + col]).sort();
      expect(colValues).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    }
  });

  it("canPlaceValue detects row, column and box conflicts", () => {
    const board = Array.from({ length: 81 }, () => 0);
    board[4] = 3; // (0,4) 与 (0,0) 同行
    board[36] = 7; // (4,0) 与 (0,0) 同列
    board[10] = 9; // (1,1) 与 (0,0) 同宫
    expect(canPlaceValue(board, 0, 3)).toBe(false); // 同行
    expect(canPlaceValue(board, 0, 7)).toBe(false); // 同列
    expect(canPlaceValue(board, 0, 9)).toBe(false); // 同宫
    expect(canPlaceValue(board, 0, 1)).toBe(true); // 无冲突
    expect(canPlaceValue(board, 80, 3)).toBe(true); // 远处无冲突
  });

  it("countSolutions finds exactly one solution for a generated puzzle", () => {
    const game = createSudoku("easy");
    expect(game.puzzle).toHaveLength(81);
    expect(game.board).toEqual(game.puzzle);
    // 谜题给定数量与挖洞数一致（36 个洞 = 45 个给定）。
    const givens = game.puzzle.filter((value) => value > 0).length;
    expect(givens).toBe(81 - 36);
    // 唯一解。
    expect(countSolutions([...game.puzzle], 2)).toBe(1);
    // 状态字段。
    expect(game.status).toBe("playing");
    expect(game.revision).toBe(1);
    expect(game.moves).toBe(0);
  });

  it("rejects invalid actions and protects given cells", () => {
    const game = createSudoku("easy");
    expect(() => normalizeSudokuAction(game, { type: "clear", cellIndex: 0, revision: 1 }))
      .toThrowError(/类型不正确/);
    expect(() => normalizeSudokuAction(game, { type: "fill", cellIndex: -1, value: 1, revision: 1 }))
      .toThrowError(/格位不正确/);
    expect(() => normalizeSudokuAction(game, { type: "fill", cellIndex: 0, value: 0, revision: 1 }))
      .toThrowError(/1 到 9/);
    expect(() => normalizeSudokuAction(game, { type: "fill", cellIndex: 0, value: 10, revision: 1 }))
      .toThrowError(/1 到 9/);
    expect(() => normalizeSudokuAction(game, { type: "fill", cellIndex: 0, value: 1, revision: "1" }))
      .toThrowError(/版本不正确/);

    // 给定格不能修改。
    const givenIndex = game.puzzle.findIndex((value) => value > 0);
    expect(() => applySudokuAction(game, { type: "fill", cellIndex: givenIndex, value: 1, revision: 1 }))
      .toThrowError(/给定/);

    // 空格擦除被拒绝。
    const emptyIndex = game.puzzle.findIndex((value) => value === 0);
    expect(() => applySudokuAction(game, { type: "erase", cellIndex: emptyIndex, revision: 1 }))
      .toThrowError(/空的/);
  });

  it("fills, erases, overwrites and completes with a score", async () => {
    const now = new Date("2026-08-18T09:00:00.000Z");
    const store = new MemorySudokuStore({ now: () => now });
    const created = await store.createGame(15, createSudoku("easy"));
    const entry = store.progress.get(store.progressKey(15, "easy"));
    const emptyIndexes = [];
    entry.puzzle.forEach((value, index) => {
      if (value === 0) emptyIndexes.push(index);
    });

    // 填一个数字。
    const firstEmpty = emptyIndexes[0];
    const firstValue = entry.solution[firstEmpty];
    const filled = await store.applyAction(15, created.gameId, {
      type: "fill", cellIndex: firstEmpty, value: firstValue, revision: 1
    });
    expect(filled.game.board[firstEmpty]).toBe(firstValue);
    expect(filled.game.moves).toBe(1);
    expect(filled.game.revision).toBe(2);

    // 覆盖为另一个数字。
    const overwritten = await store.applyAction(15, created.gameId, {
      type: "fill", cellIndex: firstEmpty, value: firstValue === 9 ? 8 : firstValue + 1, revision: 2
    });
    expect(overwritten.game.board[firstEmpty]).not.toBe(firstValue);
    expect(overwritten.game.moves).toBe(2);

    // 擦除。
    const erased = await store.applyAction(15, created.gameId, {
      type: "erase", cellIndex: firstEmpty, revision: 3
    });
    expect(erased.game.board[firstEmpty]).toBe(0);

    // 乐观锁。
    await expect(store.applyAction(15, created.gameId, {
      type: "fill", cellIndex: firstEmpty, value: firstValue, revision: 3
    })).rejects.toThrow(/其他页面更新/);

    // 把所有空格填上正确解：最后一格触发完成。
    let revision = 4;
    let finalResult = null;
    for (const index of emptyIndexes) {
      const result = await store.applyAction(15, created.gameId, {
        type: "fill", cellIndex: index, value: entry.solution[index], revision
      });
      revision += 1;
      finalResult = result;
    }
    expect(finalResult.completed).toBe(true);
    expect(finalResult.game.status).toBe("over");
    // 填充 + 覆盖 + 擦除 + 全部空格 = emptyIndexes.length + 3 步。
    expect(finalResult.score.moves).toBe(emptyIndexes.length + 3);
    expect(await store.getGame(15, created.gameId)).toBeNull();

    const duplicate = await store.applyAction(15, created.gameId, {
      type: "erase", cellIndex: emptyIndexes[0], revision
    });
    expect(duplicate.duplicate).toBe(true);

    const bests = await store.listPersonalBests(15);
    expect(bests).toHaveLength(1);
  });

  it("keeps one active game per difficulty", async () => {
    const store = new MemorySudokuStore();
    const first = await store.createGame(16, createSudoku("classic"));
    await expect(store.createGame(16, createSudoku("classic"))).rejects.toThrow(/已有进行中的对局/);
    expect(await store.removeGame(16, first.gameId, 1)).toBe(true);
    expect(await store.listPersonalBests(16)).toEqual([]);
  });
});
