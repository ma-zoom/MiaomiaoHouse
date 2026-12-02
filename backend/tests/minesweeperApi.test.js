import crypto from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { MemoryCommandLibraryStore } from "../src/commandLibraryStore.js";
import { MemoryDocLinkStore } from "../src/docLinkStore.js";
import { MemoryDocScheduleStore } from "../src/docScheduleStore.js";
import { generateDynamicToken } from "../src/dynamicToken.js";
import { MemoryFoodRecipeStore } from "../src/foodRecipeStore.js";
import { MemoryHolidayOverrideStore } from "../src/holidayOverrideStore.js";
import { MemoryLoginLogStore } from "../src/loginLogStore.js";
import { MemoryMinesweeperStore } from "../src/minesweeperStore.js";
import {
  GAME_LEADERBOARD_PERMISSION_KEY,
  GAME_PERMISSION_KEY,
  MemoryRoleStore
} from "../src/roleService.js";
import { createSessionService, MemorySessionStore } from "../src/sessionService.js";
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
  const minesweeperStore = new MemoryMinesweeperStore(options.minesweeperOptions);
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
      minesweeperStore,
      desktopAppService: {},
      codexQuotaService: {}
    }),
    minesweeperStore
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

describe("minesweeper api", () => {
  it("persists separate difficulties and enforces leaderboard permission independently", async () => {
    let nowMs = Date.parse("2026-08-12T01:00:00.000Z");
    const { app, minesweeperStore } = createTestApp({
      minesweeperOptions: { now: () => new Date(nowMs) }
    });
    await request(app).get("/api/minesweeper").expect(401);
    const adminAuth = await loginMama(app);

    await request(app)
      .post("/api/roles")
      .set("Authorization", adminAuth)
      .send({ key: "gamer", name: "游戏用户", menuKeys: ["home"] })
      .expect(201);
    await request(app)
      .post("/api/users")
      .set("Authorization", adminAuth)
      .send({
        username: "mineuser",
        displayName: "Mine User",
        password: sha256("secret123"),
        role: "gamer"
      })
      .expect(201);
    const login = await request(app)
      .post("/api/auth/login")
      .send({ username: "mineuser", password: sha256("secret123") })
      .expect(200);
    const userAuth = `Bearer ${login.body.token}`;

    await request(app)
      .get("/api/minesweeper")
      .set("Authorization", userAuth)
      .expect(403);

    await request(app)
      .put("/api/roles/gamer/menu-permissions")
      .set("Authorization", adminAuth)
      .send({ menuKeys: ["home", GAME_PERMISSION_KEY] })
      .expect(200)
      .expect((res) => {
        expect(res.body.item.menuKeys).toContain(GAME_PERMISSION_KEY);
        expect(res.body.item.menuKeys).not.toContain(GAME_LEADERBOARD_PERMISSION_KEY);
      });

    await request(app)
      .get("/api/minesweeper")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.progress).toEqual([]);
        expect(res.body.personalBests).toEqual([]);
        expect(res.body.canViewLeaderboard).toBe(false);
      });

    const beginner = await request(app)
      .post("/api/minesweeper/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "beginner", firstIndex: 0 })
      .expect(201);
    const beginnerGame = beginner.body.item;
    expect(beginnerGame.mines).toBeUndefined();
    expect(beginnerGame.revealed).toContain(0);
    expect(beginnerGame.numbers).toEqual(expect.any(Object));

    await request(app)
      .post("/api/minesweeper/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "beginner", firstIndex: 1 })
      .expect(409);

    const internalGame = await minesweeperStore.getGame(2, beginnerGame.gameId);
    const safeTargets = Array.from(
      { length: internalGame.rows * internalGame.cols },
      (_, index) => index
    ).filter((index) => !internalGame.mines.includes(index));
    nowMs += 1000;
    const firstTarget = internalGame.mines[0];
    const saved = await request(app)
      .put(`/api/minesweeper/games/${beginnerGame.gameId}`)
      .set("Authorization", userAuth)
      .send({
        type: "toggle_flag",
        index: firstTarget,
        elapsedMs: 1,
        revision: 1
      })
      .expect(200);
    expect(saved.body.item.revision).toBe(2);
    expect(saved.body.item.elapsedMs).toBe(1000);
    expect(saved.body.item.mines).toBeUndefined();

    await request(app)
      .put(`/api/minesweeper/games/${beginnerGame.gameId}`)
      .set("Authorization", userAuth)
      .send({
        type: "toggle_flag",
        index: firstTarget,
        revision: 1
      })
      .expect(409);

    await request(app)
      .put(`/api/minesweeper/games/${beginnerGame.gameId}`)
      .set("Authorization", userAuth)
      .send({
        revealed: safeTargets,
        flagged: [],
        elapsedMs: 1,
        revision: 2
      })
      .expect(400);

    const intermediate = await request(app)
      .post("/api/minesweeper/games")
      .set("Authorization", userAuth)
      .send({ difficulty: "intermediate", firstIndex: 0 })
      .expect(201);

    await request(app)
      .get("/api/minesweeper")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.progress.map((item) => item.difficulty).sort()).toEqual([
          "beginner",
          "intermediate"
        ]);
      });

    let current = saved.body.item;
    let winningResponse = null;
    for (const index of safeTargets) {
      if (current.revealed.includes(index)) continue;
      nowMs += 100;
      const response = await request(app)
        .put(`/api/minesweeper/games/${beginnerGame.gameId}`)
        .set("Authorization", userAuth)
        .send({ type: "reveal", index, revision: current.revision })
        .expect(200);
      if (response.body.completed) {
        winningResponse = response;
        break;
      }
      current = response.body.item;
    }
    expect(winningResponse).not.toBeNull();
    expect(winningResponse.body.score.durationMs).toBeGreaterThanOrEqual(1000);
    expect(winningResponse.body.personalBests).toEqual([
      expect.objectContaining({ difficulty: "beginner" })
    ]);

    await request(app)
      .put(`/api/minesweeper/games/${beginnerGame.gameId}`)
      .set("Authorization", userAuth)
      .send({ type: "pause", revision: current.revision })
      .expect(200)
      .expect((res) => expect(res.body.duplicate).toBe(true));

    await request(app)
      .get("/api/minesweeper")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.progress).toEqual([
          expect.objectContaining({ gameId: intermediate.body.item.gameId, difficulty: "intermediate" })
        ]);
      });

    await request(app)
      .get("/api/minesweeper/leaderboard?difficulty=beginner")
      .set("Authorization", userAuth)
      .expect(403);

    await request(app)
      .put("/api/roles/gamer/menu-permissions")
      .set("Authorization", adminAuth)
      .send({ menuKeys: ["home", GAME_PERMISSION_KEY, GAME_LEADERBOARD_PERMISSION_KEY] })
      .expect(200);

    await request(app)
      .get("/api/minesweeper/leaderboard?difficulty=beginner")
      .set("Authorization", userAuth)
      .expect(200)
      .expect((res) => {
        expect(res.body.items).toEqual([
          expect.objectContaining({
            rank: 1,
            displayName: "Mine User",
            durationMs: winningResponse.body.score.durationMs,
            isCurrentUser: true
          })
        ]);
      });
  });
});
