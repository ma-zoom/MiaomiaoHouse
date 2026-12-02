import { describe, expect, it } from "vitest";
import {
  applyMinesweeperAction,
  createMinesweeperGame,
  MemoryMinesweeperStore,
  MINESWEEPER_PRESETS,
  normalizeMinesweeperAction,
  toPublicMinesweeperGame
} from "../src/minesweeperStore.js";

function neighborIndexes(index, rows, cols) {
  const row = Math.floor(index / cols);
  const col = index % cols;
  const result = [];
  for (let rowOffset = -1; rowOffset <= 1; rowOffset += 1) {
    for (let colOffset = -1; colOffset <= 1; colOffset += 1) {
      if (rowOffset === 0 && colOffset === 0) continue;
      const nextRow = row + rowOffset;
      const nextCol = col + colOffset;
      if (nextRow >= 0 && nextRow < rows && nextCol >= 0 && nextCol < cols) {
        result.push(nextRow * cols + nextCol);
      }
    }
  }
  return result;
}

function smallGame(gameId = "00000000-0000-4000-8000-000000000001") {
  return {
    gameId,
    difficulty: "beginner",
    rows: 2,
    cols: 2,
    mineCount: 1,
    mines: [3],
    revealed: [0],
    flagged: [],
    status: "playing",
    explodedIndex: null,
    elapsedMs: 0,
    revision: 1,
    timerActive: true,
    lastActiveAt: "2026-08-12T01:00:00.000Z",
    startedAt: "2026-08-12T01:00:00.000Z",
    updatedAt: "2026-08-12T01:00:00.000Z"
  };
}

describe("minesweeper domain", () => {
  it("creates a first-click-safe standard board without exposing live mines", () => {
    const preset = MINESWEEPER_PRESETS.intermediate;
    const firstIndex = 119;
    const game = createMinesweeperGame("intermediate", firstIndex);
    const protectedIndexes = new Set([
      firstIndex,
      ...neighborIndexes(firstIndex, preset.rows, preset.cols)
    ]);
    const publicGame = toPublicMinesweeperGame(game);

    expect(game).toMatchObject({
      difficulty: "intermediate",
      rows: 16,
      cols: 16,
      mineCount: 40,
      status: "playing",
      revision: 1
    });
    expect(game.mines).toHaveLength(40);
    expect(new Set(game.mines).size).toBe(40);
    expect(game.mines.some((index) => protectedIndexes.has(index))).toBe(false);
    expect(game.revealed).toContain(firstIndex);
    expect(game.revealed.some((index) => game.mines.includes(index))).toBe(false);
    expect(publicGame.mines).toBeUndefined();
    expect(Object.keys(publicGame.numbers).map(Number)).toEqual(game.revealed);
  });

  it("uses strict action input and server-side active-time accounting", () => {
    const game = smallGame();
    expect(() => normalizeMinesweeperAction(game, {
      type: "reveal",
      index: false,
      revision: 1
    })).toThrowError(/位置不正确/);
    expect(() => normalizeMinesweeperAction(game, {
      type: "reveal",
      index: 1,
      revision: "1"
    })).toThrowError(/版本不正确/);

    const flagged = applyMinesweeperAction(
      game,
      { type: "toggle_flag", index: 3, revision: 1 },
      new Date("2026-08-12T01:00:01.000Z")
    );
    expect(flagged).toMatchObject({ flagged: [3], elapsedMs: 1000, revision: 2 });

    const paused = applyMinesweeperAction(
      flagged,
      { type: "pause", index: null, revision: 2 },
      new Date("2026-08-12T01:00:02.500Z")
    );
    expect(paused).toMatchObject({ elapsedMs: 2500, revision: 3, timerActive: false });

    const resumed = applyMinesweeperAction(
      paused,
      { type: "resume", index: null, revision: 3 },
      new Date("2026-08-12T02:00:00.000Z")
    );
    expect(resumed.elapsedMs).toBe(2500);
    const revealed = applyMinesweeperAction(
      resumed,
      { type: "reveal", index: 1, revision: 4 },
      new Date("2026-08-12T02:00:01.000Z")
    );
    expect(revealed.elapsedMs).toBe(3500);
    expect(() => applyMinesweeperAction(
      revealed,
      { type: "pause", index: null, revision: 4 },
      new Date("2026-08-12T02:00:02.000Z")
    )).toThrowError(/其他页面更新/);
  });
});

describe("MemoryMinesweeperStore", () => {
  it("keeps difficulty progress, protects revisions, and ranks server-timed wins", async () => {
    let nowMs = Date.parse("2026-08-12T01:00:00.000Z");
    const store = new MemoryMinesweeperStore({ now: () => new Date(nowMs) });
    const first = await store.createGame(1, smallGame());
    const intermediate = await store.createGame(1, {
      ...smallGame("00000000-0000-4000-8000-000000000002"),
      difficulty: "intermediate"
    });

    expect(await store.listProgress(1)).toHaveLength(2);
    expect(await store.listProgress(2)).toEqual([]);
    expect(first.userId).toBeUndefined();
    await expect(store.createGame(1, smallGame(
      "00000000-0000-4000-8000-000000000003"
    ))).rejects.toMatchObject({ status: 409 });

    nowMs += 1000;
    const firstReveal = await store.applyAction(1, first.gameId, {
      type: "reveal",
      index: 1,
      revision: 1
    });
    expect(firstReveal.game).toMatchObject({ revision: 2, elapsedMs: 1000 });
    await expect(store.applyAction(1, first.gameId, {
      type: "reveal",
      index: 2,
      revision: 1
    })).rejects.toMatchObject({ status: 409 });
    await expect(store.removeGame(1, first.gameId, 1)).rejects.toMatchObject({ status: 409 });

    nowMs += 1000;
    const win = await store.applyAction(1, first.gameId, {
      type: "reveal",
      index: 2,
      revision: 2
    });
    expect(win).toMatchObject({
      completed: true,
      duplicate: false,
      score: expect.objectContaining({ userId: 1, durationMs: 2000 })
    });
    expect((await store.listProgress(1)).map((item) => item.gameId)).toEqual([intermediate.gameId]);

    const slower = await store.createGame(1, smallGame(
      "00000000-0000-4000-8000-000000000004"
    ));
    nowMs += 4000;
    const slowerStep = await store.applyAction(1, slower.gameId, {
      type: "reveal",
      index: 1,
      revision: 1
    });
    nowMs += 4000;
    await store.applyAction(1, slower.gameId, {
      type: "reveal",
      index: 2,
      revision: slowerStep.game.revision
    });

    const fasterOtherUser = await store.createGame(2, smallGame(
      "00000000-0000-4000-8000-000000000005"
    ));
    nowMs += 500;
    const otherStep = await store.applyAction(2, fasterOtherUser.gameId, {
      type: "reveal",
      index: 1,
      revision: 1
    });
    nowMs += 500;
    await store.applyAction(2, fasterOtherUser.gameId, {
      type: "reveal",
      index: 2,
      revision: otherStep.game.revision
    });

    expect(await store.listPersonalBests(1)).toEqual([
      expect.objectContaining({ userId: 1, durationMs: 2000, difficulty: "beginner" })
    ]);
    expect(await store.listLeaderboard("beginner", 20)).toEqual([
      expect.objectContaining({ userId: 2, durationMs: 1000 }),
      expect.objectContaining({ userId: 1, durationMs: 2000 })
    ]);
  });
});
