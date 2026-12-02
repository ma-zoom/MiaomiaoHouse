import crypto from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { MemoryGame2048Store } from "../src/game2048Store.js";
import { MemoryCommandLibraryStore } from "../src/commandLibraryStore.js";
import { MemoryDocLinkStore } from "../src/docLinkStore.js";
import { MemoryDocScheduleStore } from "../src/docScheduleStore.js";
import { generateDynamicToken } from "../src/dynamicToken.js";
import { MemoryFoodRecipeStore } from "../src/foodRecipeStore.js";
import { MemoryHolidayOverrideStore } from "../src/holidayOverrideStore.js";
import { MemoryLoginLogStore } from "../src/loginLogStore.js";
import { MemoryMinesweeperStore } from "../src/minesweeperStore.js";
import { MemoryReactionTestStore } from "../src/reactionTestStore.js";
import { MemoryMemoryMatchStore } from "../src/memoryMatchStore.js";
import { MemoryLightsOutStore } from "../src/lightsOutStore.js";
import { MemoryTetrisStore } from "../src/tetrisStore.js";
import { MemorySudokuStore } from "../src/sudokuStore.js";
import {
  GAME_LEADERBOARD_PERMISSION_KEY,
  GAME_PERMISSION_KEY,
  MemoryRoleStore
} from "../src/roleService.js";
import { createSessionService, MemorySessionStore } from "../src/sessionService.js";
import { MemorySlidingPuzzleStore } from "../src/slidingPuzzleStore.js";
import { MemoryStockWatchlistStore } from "../src/stockWatchlistStore.js";
import { hashPassword, MemoryUserStore } from "../src/userService.js";

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

const MAMA_PASSWORD = sha256("mamaSecretPassword");
const MAMA_PASSWORD_FIELDS = await hashPassword(MAMA_PASSWORD);

function createTestApp(options = {}) {
  const userStore = new MemoryUserStore({ defaultSuperAdminPasswordFields: MAMA_PASSWORD_FIELDS });
  const roleStore = new MemoryRoleStore();
  const reactionTestStore = new MemoryReactionTestStore(options.reactionOptions);
  const game2048Store = new MemoryGame2048Store(options.game2048Options);
  const slidingPuzzleStore = new MemorySlidingPuzzleStore(options.slidingPuzzleOptions);
  const memoryMatchStore = new MemoryMemoryMatchStore(options.memoryMatchOptions);
  const lightsOutStore = new MemoryLightsOutStore(options.lightsOutOptions);
  const tetrisStore = new MemoryTetrisStore(options.tetrisOptions);
  const sudokuStore = new MemorySudokuStore(options.sudokuOptions);
  const sessionService = createSessionService({ store: new MemorySessionStore(), idleMinutes: 10 });
  return {
    app: createApp({
      sessionService,
      loginLogStore: new MemoryLoginLogStore(),
      userStore,
      roleStore,
      holidayOverrideStore: new MemoryHolidayOverrideStore(),
      exchangeRateService: {},
      weatherService: {},
      stockService: {},
      fundService: {},
      docScheduleStore: new MemoryDocScheduleStore(),
      foodRecipeStore: new MemoryFoodRecipeStore(),
      stockWatchlistStore: new MemoryStockWatchlistStore(),
      docLinkStore: new MemoryDocLinkStore(),
      commandLibraryStore: new MemoryCommandLibraryStore(),
      minesweeperStore: new MemoryMinesweeperStore(),
      reactionTestStore,
      game2048Store,
      slidingPuzzleStore,
      memoryMatchStore,
      lightsOutStore,
      tetrisStore,
      sudokuStore,
      desktopAppService: {},
      codexQuotaService: {}
    }),
    reactionTestStore,
    game2048Store,
    slidingPuzzleStore,
    memoryMatchStore,
    lightsOutStore,
    tetrisStore,
    sudokuStore
  };
}

async function loginMama(app) {
  const response = await request(app)
    .post("/api/auth/login")
    .send({
      username: "MAMA",
      dynamicToken: generateDynamicToken(new Date()),
      password: MAMA_PASSWORD
    })
    .expect(200);
  return `Bearer ${response.body.token}`;
}

async function createGamer(app, adminAuth, username, menuKeys) {
  await request(app)
    .post("/api/roles")
    .set("Authorization", adminAuth)
    .send({ key: `${username}-role`, name: `${username}角色`, menuKeys: ["home"] })
    .expect(201);
  await request(app)
    .post("/api/users")
    .set("Authorization", adminAuth)
    .send({
      username,
      displayName: username,
      password: sha256("secret123"),
      role: `${username}-role`
    })
    .expect(201);
  await request(app)
    .put(`/api/roles/${username}-role/menu-permissions`)
    .set("Authorization", adminAuth)
    .send({ menuKeys })
    .expect(200);
  const login = await request(app)
    .post("/api/auth/login")
    .send({ username, password: sha256("secret123") })
    .expect(200);
  return `Bearer ${login.body.token}`;
}

describe("reaction test api", () => {
  it("requires menu access and records attempts with best tracking", async () => {
    let nowMs = Date.parse("2026-08-15T09:00:00.000Z");
    const { app } = createTestApp({
      reactionOptions: { now: () => new Date(nowMs) }
    });
    await request(app).get("/api/reaction-test").expect(401);
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "reflexer", [
      "home",
      GAME_PERMISSION_KEY,
      GAME_LEADERBOARD_PERMISSION_KEY
    ]);

    await request(app)
      .get("/api/2048")
      .set("Authorization", userAuth)
      .expect(200);
    await request(app)
      .get("/api/2048/leaderboard?difficulty=classic")
      .set("Authorization", userAuth)
      .expect(200);

    await request(app)
      .get("/api/reaction-test")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.best).toBeNull();
        expect(res.body.recentAttempts).toEqual([]);
        expect(res.body.canViewLeaderboard).toBe(true);
      });

    nowMs += 1000;
    await request(app)
      .post("/api/reaction-test/attempts")
      .set("Authorization", userAuth)
      .send({ reactionMs: 305 })
      .expect(201)
      .expect((res) => {
        expect(res.body.attempt.reactionMs).toBe(305);
        expect(res.body.best.reactionMs).toBe(305);
      });

    nowMs += 1000;
    await request(app)
      .post("/api/reaction-test/attempts")
      .set("Authorization", userAuth)
      .send({ reactionMs: 260 })
      .expect(201)
      .expect((res) => {
        expect(res.body.best.reactionMs).toBe(260);
      });

    await request(app)
      .post("/api/reaction-test/attempts")
      .set("Authorization", userAuth)
      .send({ reactionMs: 42 })
      .expect(400);

    await request(app)
      .get("/api/reaction-test/leaderboard")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.items).toHaveLength(1);
        expect(res.body.items[0]).toMatchObject({
          rank: 1,
          reactionMs: 260,
          isCurrentUser: true
        });
      });
  });

  it("hides the leaderboard without the dedicated permission", async () => {
    const { app } = createTestApp();
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "solorunner", ["home", GAME_PERMISSION_KEY]);

    await request(app)
      .get("/api/reaction-test")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.canViewLeaderboard).toBe(false);
      });

    await request(app)
      .get("/api/reaction-test/leaderboard")
      .set("Authorization", userAuth)
      .expect(403);
  });
});

describe("2048 api", () => {
  it("runs a full game flow with server-side state and score recording", async () => {
    const { app, game2048Store } = createTestApp();
    await request(app).get("/api/2048").expect(401);
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "merger", [
      "home",
      GAME_PERMISSION_KEY,
      GAME_LEADERBOARD_PERMISSION_KEY
    ]);

    await request(app)
      .get("/api/2048")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.presets).toEqual(expect.any(Array));
        expect(res.body.progress).toEqual([]);
        expect(res.body.personalBests).toEqual([]);
        expect(res.body.canViewLeaderboard).toBe(true);
      });

    const created = await request(app)
      .post("/api/2048/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "classic" })
      .expect(201);
    const game = created.body.item;
    expect(game.board.filter((value) => value > 0)).toHaveLength(2);
    expect(game.status).toBe("playing");

    await request(app)
      .post("/api/2048/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "classic" })
      .expect(409);

    await request(app)
      .put(`/api/2048/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "move", direction: "spin", revision: 1 })
      .expect(400);

    const internalGame = await game2048Store.getGame(2, game.gameId);
    let effectiveMove = false;
    let revision = 1;
    for (const direction of ["left", "right", "up", "down"]) {
      const response = await request(app)
        .put(`/api/2048/games/${game.gameId}`)
        .set("Authorization", userAuth)
        .send({ type: "move", direction, revision })
        .expect(200);
      expect(response.body.item.status).toBe("playing");
      if (response.body.moved) {
        effectiveMove = true;
        revision = response.body.item.revision;
        expect(response.body.item.moves).toBeGreaterThanOrEqual(1);
      }
    }
    expect(effectiveMove).toBe(true);
    expect(internalGame).not.toBeNull();

    const ended = await request(app)
      .put(`/api/2048/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "end", revision })
      .expect(200);
    expect(ended.body.completed).toBe(true);
    expect(ended.body.item.status).toBe("over");
    expect(ended.body.score.score).toBeGreaterThanOrEqual(0);
    expect(ended.body.personalBests.length).toBeGreaterThanOrEqual(1);

    const duplicate = await request(app)
      .put(`/api/2048/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "end", revision: ended.body.item.revision })
      .expect(200);
    expect(duplicate.body.duplicate).toBe(true);
    expect(duplicate.body.item).toBeNull();

    await request(app)
      .get("/api/2048/leaderboard?difficulty=classic")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.items.length).toBeGreaterThanOrEqual(1);
        expect(res.body.items[0].isCurrentUser).toBe(true);
      });

    await request(app)
      .post("/api/2048/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "nope" })
      .expect(400);
  });

  it("supports abandoning a game without recording a score", async () => {
    const { app, game2048Store } = createTestApp();
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "quitter", ["home", GAME_PERMISSION_KEY]);

    const created = await request(app)
      .post("/api/2048/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "mini" })
      .expect(201);
    const gameId = created.body.item.gameId;

    await request(app)
      .delete(`/api/2048/games/${gameId}?revision=1`)
      .set("Authorization", userAuth)
      .expect(200);

    expect(await game2048Store.getGame(2, gameId)).toBeNull();
    expect(await game2048Store.listPersonalBests(2)).toEqual([]);

    await request(app)
      .delete(`/api/2048/games/${gameId}?revision=1`)
      .set("Authorization", userAuth)
      .expect(404);

    await request(app)
      .get("/api/2048/leaderboard?difficulty=classic")
      .set("Authorization", userAuth)
      .expect(403);
  });
});

describe("sliding puzzle api", () => {
  it("requires menu access and guards the leaderboard separately", async () => {
    const { app } = createTestApp();
    await request(app).get("/api/sliding-puzzle").expect(401);
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "slider", [
      "home",
      GAME_PERMISSION_KEY,
      GAME_LEADERBOARD_PERMISSION_KEY
    ]);
    const noAccessAuth = await createGamer(app, adminAuth, "lonelyslider", ["home"]);

    await request(app)
      .get("/api/sliding-puzzle")
      .set("Authorization", noAccessAuth)
      .expect(403);

    await request(app)
      .get("/api/sliding-puzzle")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.presets).toEqual(expect.any(Array));
        expect(res.body.progress).toEqual([]);
        expect(res.body.personalBests).toEqual([]);
        expect(res.body.canViewLeaderboard).toBe(true);
      });
  });

  it("runs a full game flow: create, move, solve, score, leaderboard", async () => {
    const { app, slidingPuzzleStore } = createTestApp();
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "solver", [
      "home",
      GAME_PERMISSION_KEY,
      GAME_LEADERBOARD_PERMISSION_KEY
    ]);

    const created = await request(app)
      .post("/api/sliding-puzzle/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "mini" })
      .expect(201);
    const game = created.body.item;
    expect(game.size).toBe(3);
    expect(game.status).toBe("playing");
    expect(game.board).toHaveLength(9);

    // 同一难度重复开局冲突。
    await request(app)
      .post("/api/sliding-puzzle/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "mini" })
      .expect(409);

    await request(app)
      .put(`/api/sliding-puzzle/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "move", direction: "diagonal", revision: 1 })
      .expect(400);

    // 摆成只差一步的局面后还原。
    slidingPuzzleStore.progress.get(slidingPuzzleStore.progressKey(2, "mini")).board = [
      1, 2, 3, 4, 5, 6, 7, 0, 8
    ];

    const solved = await request(app)
      .put(`/api/sliding-puzzle/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "move", direction: "left", revision: 1 })
      .expect(200);
    expect(solved.body.completed).toBe(true);
    expect(solved.body.item.status).toBe("over");
    expect(solved.body.item.board).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 0]);
    expect(solved.body.score.moves).toBe(1);
    expect(solved.body.personalBests.length).toBeGreaterThanOrEqual(1);

    const duplicate = await request(app)
      .put(`/api/sliding-puzzle/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "move", direction: "left", revision: 2 })
      .expect(200);
    expect(duplicate.body.duplicate).toBe(true);
    expect(duplicate.body.item).toBeNull();

    await request(app)
      .get("/api/sliding-puzzle/leaderboard?difficulty=mini")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.items.length).toBeGreaterThanOrEqual(1);
        expect(res.body.items[0]).toMatchObject({
          rank: 1,
          moves: 1,
          isCurrentUser: true
        });
      });
  });

  it("supports abandoning a game without recording a score", async () => {
    const { app, slidingPuzzleStore } = createTestApp();
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "quitterslider", ["home", GAME_PERMISSION_KEY]);

    const created = await request(app)
      .post("/api/sliding-puzzle/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "classic" })
      .expect(201);
    const gameId = created.body.item.gameId;

    await request(app)
      .delete(`/api/sliding-puzzle/games/${gameId}?revision=1`)
      .set("Authorization", userAuth)
      .expect(200);

    expect(await slidingPuzzleStore.getGame(2, gameId)).toBeNull();
    expect(await slidingPuzzleStore.listPersonalBests(2)).toEqual([]);

    await request(app)
      .delete(`/api/sliding-puzzle/games/${gameId}?revision=1`)
      .set("Authorization", userAuth)
      .expect(404);
  });
});

describe("memory match api", () => {
  it("requires menu access and guards the leaderboard separately", async () => {
    const { app } = createTestApp();
    await request(app).get("/api/memory-match").expect(401);
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "memorizer", [
      "home",
      GAME_PERMISSION_KEY,
      GAME_LEADERBOARD_PERMISSION_KEY
    ]);
    const noAccessAuth = await createGamer(app, adminAuth, "lonelymemorizer", ["home"]);

    await request(app)
      .get("/api/memory-match")
      .set("Authorization", noAccessAuth)
      .expect(403);

    await request(app)
      .get("/api/memory-match")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.presets).toEqual(expect.any(Array));
        expect(res.body.progress).toEqual([]);
        expect(res.body.canViewLeaderboard).toBe(true);
      });

    await request(app)
      .get("/api/memory-match/leaderboard?difficulty=easy")
      .set("Authorization", noAccessAuth)
      .expect(403);
  });

  it("runs a full game flow: create, flip pairs, complete, score, leaderboard", async () => {
    const { app, memoryMatchStore } = createTestApp();
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "pairmaster", [
      "home",
      GAME_PERMISSION_KEY,
      GAME_LEADERBOARD_PERMISSION_KEY
    ]);

    const created = await request(app)
      .post("/api/memory-match/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "easy" })
      .expect(201);
    const game = created.body.item;
    expect(game.pairs).toBe(6);
    expect(game.deck).toHaveLength(12);
    expect(game.status).toBe("playing");

    // 用可控牌面：0..5 各两张按顺序排列。
    memoryMatchStore.progress.get(memoryMatchStore.progressKey(2, "easy")).deck = [
      0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5
    ];

    // 翻同一张牌被拒绝。
    await request(app)
      .put(`/api/memory-match/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "flip", cardIndex: 0, revision: 1 })
      .expect(200);
    await request(app)
      .put(`/api/memory-match/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "flip", cardIndex: 0, revision: 2 })
      .expect(400);

    // 重新开局（此时 revision 已到 2，先放弃再开）。
    await request(app)
      .delete(`/api/memory-match/games/${game.gameId}?revision=2`)
      .set("Authorization", userAuth)
      .expect(200);

    const restarted = await request(app)
      .post("/api/memory-match/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "easy" })
      .expect(201);
    const gameId = restarted.body.item.gameId;
    memoryMatchStore.progress.get(memoryMatchStore.progressKey(2, "easy")).deck = [
      0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5
    ];

    let revision = 1;
    let finalResult = null;
    for (let symbol = 0; symbol < 6; symbol += 1) {
      await request(app)
        .put(`/api/memory-match/games/${gameId}`)
        .set("Authorization", userAuth)
        .send({ type: "flip", cardIndex: symbol, revision })
        .expect(200);
      revision += 1;
      const response = await request(app)
        .put(`/api/memory-match/games/${gameId}`)
        .set("Authorization", userAuth)
        .send({ type: "flip", cardIndex: symbol + 6, revision })
        .expect(200);
      revision += 1;
      finalResult = response.body;
    }

    expect(finalResult.completed).toBe(true);
    expect(finalResult.item.status).toBe("over");
    expect(finalResult.score).toMatchObject({ difficulty: "easy", pairs: 6, moves: 6 });
    expect(finalResult.personalBests.length).toBeGreaterThanOrEqual(1);

    const duplicate = await request(app)
      .put(`/api/memory-match/games/${gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "flip", cardIndex: 0, revision })
      .expect(200);
    expect(duplicate.body.duplicate).toBe(true);
    expect(duplicate.body.item).toBeNull();

    await request(app)
      .get("/api/memory-match/leaderboard?difficulty=easy")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.items.length).toBeGreaterThanOrEqual(1);
        expect(res.body.items[0]).toMatchObject({
          rank: 1,
          moves: 6,
          isCurrentUser: true
        });
      });
  });
});

describe("lights out api", () => {
  it("requires menu access and guards the leaderboard separately", async () => {
    const { app } = createTestApp();
    await request(app).get("/api/lights-out").expect(401);
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "lamper", [
      "home",
      GAME_PERMISSION_KEY,
      GAME_LEADERBOARD_PERMISSION_KEY
    ]);
    const noAccessAuth = await createGamer(app, adminAuth, "lonelylamper", ["home"]);

    await request(app)
      .get("/api/lights-out")
      .set("Authorization", noAccessAuth)
      .expect(403);

    await request(app)
      .get("/api/lights-out")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.presets).toEqual(expect.any(Array));
        expect(res.body.progress).toEqual([]);
        expect(res.body.canViewLeaderboard).toBe(true);
      });

    await request(app)
      .get("/api/lights-out/leaderboard?difficulty=classic")
      .set("Authorization", noAccessAuth)
      .expect(403);
  });

  it("runs a full game flow: create, click, solve, score, leaderboard", async () => {
    const { app, lightsOutStore } = createTestApp();
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "darkness", [
      "home",
      GAME_PERMISSION_KEY,
      GAME_LEADERBOARD_PERMISSION_KEY
    ]);

    const created = await request(app)
      .post("/api/lights-out/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "mini" })
      .expect(201);
    const game = created.body.item;
    expect(game.size).toBe(3);
    expect(game.board).toHaveLength(9);
    expect(game.status).toBe("playing");

    await request(app)
      .post("/api/lights-out/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "mini" })
      .expect(409);

    await request(app)
      .put(`/api/lights-out/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "click", cellIndex: 99, revision: 1 })
      .expect(400);

    // 摆成十字亮灯局面（从全灭点中心而来）：再点中心即全灭。
    lightsOutStore.progress.get(lightsOutStore.progressKey(2, "mini")).board = [
      0, 1, 0, 1, 1, 1, 0, 1, 0
    ];

    const solved = await request(app)
      .put(`/api/lights-out/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "click", cellIndex: 4, revision: 1 })
      .expect(200);
    expect(solved.body.completed).toBe(true);
    expect(solved.body.item.board).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(solved.body.score.moves).toBe(1);
    expect(solved.body.personalBests.length).toBeGreaterThanOrEqual(1);

    const duplicate = await request(app)
      .put(`/api/lights-out/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "click", cellIndex: 4, revision: 2 })
      .expect(200);
    expect(duplicate.body.duplicate).toBe(true);
    expect(duplicate.body.item).toBeNull();

    await request(app)
      .get("/api/lights-out/leaderboard?difficulty=mini")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.items.length).toBeGreaterThanOrEqual(1);
        expect(res.body.items[0]).toMatchObject({
          rank: 1,
          moves: 1,
          isCurrentUser: true
        });
      });
  });

  it("supports abandoning a game without recording a score", async () => {
    const { app, lightsOutStore } = createTestApp();
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "quitterlamp", ["home", GAME_PERMISSION_KEY]);

    const created = await request(app)
      .post("/api/lights-out/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "classic" })
      .expect(201);
    const gameId = created.body.item.gameId;

    await request(app)
      .delete(`/api/lights-out/games/${gameId}?revision=1`)
      .set("Authorization", userAuth)
      .expect(200);

    expect(await lightsOutStore.getGame(2, gameId)).toBeNull();
    expect(await lightsOutStore.listPersonalBests(2)).toEqual([]);

    await request(app)
      .delete(`/api/lights-out/games/${gameId}?revision=1`)
      .set("Authorization", userAuth)
      .expect(404);
  });
});

describe("tetris api", () => {
  const emptyBoard = Array.from({ length: 200 }, () => 0);

  it("requires menu access and guards the leaderboard separately", async () => {
    const { app } = createTestApp();
    await request(app).get("/api/tetris").expect(401);
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "stacker", [
      "home",
      GAME_PERMISSION_KEY,
      GAME_LEADERBOARD_PERMISSION_KEY
    ]);
    const noAccessAuth = await createGamer(app, adminAuth, "lonelystacker", ["home"]);

    await request(app)
      .get("/api/tetris")
      .set("Authorization", noAccessAuth)
      .expect(403);

    await request(app)
      .get("/api/tetris")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.presets).toEqual(expect.any(Array));
        expect(res.body.progress).toEqual([]);
        expect(res.body.canViewLeaderboard).toBe(true);
      });

    await request(app)
      .get("/api/tetris/leaderboard?difficulty=classic")
      .set("Authorization", noAccessAuth)
      .expect(403);
  });

  it("runs a full game flow: create, save snapshots, end with score", async () => {
    const { app } = createTestApp();
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "tetromino", [
      "home",
      GAME_PERMISSION_KEY,
      GAME_LEADERBOARD_PERMISSION_KEY
    ]);

    const created = await request(app)
      .post("/api/tetris/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "classic" })
      .expect(201);
    const game = created.body.item;
    expect(game.board).toHaveLength(200);
    expect(game.seed).toBeGreaterThan(0);
    expect(game.status).toBe("playing");

    await request(app)
      .post("/api/tetris/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "classic" })
      .expect(409);

    await request(app)
      .put(`/api/tetris/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "save", revision: 1, state: { board: [0, 1], score: 0, lines: 0, level: 1, nextIndex: 0 } })
      .expect(400);

    const saved = await request(app)
      .put(`/api/tetris/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({
        type: "save",
        revision: 1,
        state: { board: emptyBoard, score: 240, lines: 2, level: 1, nextIndex: 7 }
      })
      .expect(200);
    expect(saved.body.item.revision).toBe(2);
    expect(saved.body.item.score).toBe(240);
    expect(saved.body.completed).toBe(false);

    // 恢复进度接口返回同一对局。
    await request(app)
      .get("/api/tetris")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.progress).toHaveLength(1);
        expect(res.body.progress[0].nextIndex).toBe(7);
      });

    const ended = await request(app)
      .put(`/api/tetris/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({
        type: "end",
        revision: 2,
        state: { board: emptyBoard, score: 1240, lines: 9, level: 2, nextIndex: 20 }
      })
      .expect(200);
    expect(ended.body.completed).toBe(true);
    expect(ended.body.score).toMatchObject({ difficulty: "classic", score: 1240, lines: 9, level: 2 });
    expect(ended.body.personalBests.length).toBeGreaterThanOrEqual(1);

    const duplicate = await request(app)
      .put(`/api/tetris/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({
        type: "end",
        revision: 3,
        state: { board: emptyBoard, score: 0, lines: 0, level: 1, nextIndex: 0 }
      })
      .expect(200);
    expect(duplicate.body.duplicate).toBe(true);
    expect(duplicate.body.item).toBeNull();

    await request(app)
      .get("/api/tetris/leaderboard?difficulty=classic")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.items.length).toBeGreaterThanOrEqual(1);
        expect(res.body.items[0]).toMatchObject({
          rank: 1,
          score: 1240,
          lines: 9,
          isCurrentUser: true
        });
      });
  });

  it("supports abandoning a game without recording a score", async () => {
    const { app, tetrisStore } = createTestApp();
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "quitterblock", ["home", GAME_PERMISSION_KEY]);

    const created = await request(app)
      .post("/api/tetris/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "blitz" })
      .expect(201);
    const gameId = created.body.item.gameId;

    await request(app)
      .delete(`/api/tetris/games/${gameId}?revision=1`)
      .set("Authorization", userAuth)
      .expect(200);

    expect(await tetrisStore.getGame(2, gameId)).toBeNull();
    expect(await tetrisStore.listPersonalBests(2)).toEqual([]);

    await request(app)
      .delete(`/api/tetris/games/${gameId}?revision=1`)
      .set("Authorization", userAuth)
      .expect(404);
  });
});

describe("sudoku api", () => {
  it("requires menu access and guards the leaderboard separately", async () => {
    const { app } = createTestApp();
    await request(app).get("/api/sudoku").expect(401);
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "gridmaster", [
      "home",
      GAME_PERMISSION_KEY,
      GAME_LEADERBOARD_PERMISSION_KEY
    ]);
    const noAccessAuth = await createGamer(app, adminAuth, "lonelygrid", ["home"]);

    await request(app)
      .get("/api/sudoku")
      .set("Authorization", noAccessAuth)
      .expect(403);

    await request(app)
      .get("/api/sudoku")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.presets).toEqual(expect.any(Array));
        expect(res.body.progress).toEqual([]);
        expect(res.body.personalBests).toEqual([]);
        expect(res.body.canViewLeaderboard).toBe(true);
      });

    await request(app)
      .get("/api/sudoku/leaderboard?difficulty=classic")
      .set("Authorization", noAccessAuth)
      .expect(403);
  });

  it("runs a full game flow: create, fill, solve, score, leaderboard", async () => {
    const { app, sudokuStore } = createTestApp();
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "solver9x9", [
      "home",
      GAME_PERMISSION_KEY,
      GAME_LEADERBOARD_PERMISSION_KEY
    ]);

    const created = await request(app)
      .post("/api/sudoku/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "easy" })
      .expect(201);
    const game = created.body.item;
    expect(game.puzzle).toHaveLength(81);
    expect(game.board).toEqual(game.puzzle);
    expect(game.status).toBe("playing");
    // 解答不下发。
    expect(game.solution).toBeUndefined();

    await request(app)
      .post("/api/sudoku/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "easy" })
      .expect(409);

    await request(app)
      .post("/api/sudoku/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "nope" })
      .expect(400);

    const entry = sudokuStore.progress.get(sudokuStore.progressKey(2, "easy"));
    const emptyIndexes = [];
    entry.puzzle.forEach((value, index) => {
      if (value === 0) emptyIndexes.push(index);
    });
    const givenIndex = entry.puzzle.findIndex((value) => value > 0);

    // 给定格不能修改。
    await request(app)
      .put(`/api/sudoku/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "fill", cellIndex: givenIndex, value: 1, revision: 1 })
      .expect(400);

    await request(app)
      .put(`/api/sudoku/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "fill", cellIndex: 0, value: 42, revision: 1 })
      .expect(400);

    // 逐格填入正确解。
    let revision = 1;
    let finalResult = null;
    for (const index of emptyIndexes) {
      const response = await request(app)
        .put(`/api/sudoku/games/${game.gameId}`)
        .set("Authorization", userAuth)
        .send({ type: "fill", cellIndex: index, value: entry.solution[index], revision })
        .expect(200);
      revision = response.body.item.revision;
      finalResult = response.body;
    }
    expect(finalResult.completed).toBe(true);
    expect(finalResult.item.status).toBe("over");
    expect(finalResult.score).toMatchObject({ difficulty: "easy" });
    expect(finalResult.score.moves).toBe(emptyIndexes.length);
    expect(finalResult.personalBests.length).toBeGreaterThanOrEqual(1);

    const duplicate = await request(app)
      .put(`/api/sudoku/games/${game.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "erase", cellIndex: emptyIndexes[0], revision })
      .expect(200);
    expect(duplicate.body.duplicate).toBe(true);
    expect(duplicate.body.item).toBeNull();

    await request(app)
      .get("/api/sudoku/leaderboard?difficulty=easy")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.items.length).toBeGreaterThanOrEqual(1);
        expect(res.body.items[0]).toMatchObject({
          rank: 1,
          isCurrentUser: true
        });
      });
  });

  it("supports abandoning a game without recording a score", async () => {
    const { app, sudokuStore } = createTestApp();
    const adminAuth = await loginMama(app);
    const userAuth = await createGamer(app, adminAuth, "quittergrid", ["home", GAME_PERMISSION_KEY]);

    const created = await request(app)
      .post("/api/sudoku/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "hard" })
      .expect(201);
    const gameId = created.body.item.gameId;

    await request(app)
      .delete(`/api/sudoku/games/${gameId}?revision=1`)
      .set("Authorization", userAuth)
      .expect(200);

    expect(await sudokuStore.getGame(2, gameId)).toBeNull();
    expect(await sudokuStore.listPersonalBests(2)).toEqual([]);

    await request(app)
      .delete(`/api/sudoku/games/${gameId}?revision=1`)
      .set("Authorization", userAuth)
      .expect(404);
  });
});
