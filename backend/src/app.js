import { MemoryWorkReportStore, MySqlWorkReportStore } from "./workReportStore.js";
import { createWorkReportService } from "./workReportService.js";
import { createWorkReportRouter } from "./workReportRoutes.js";
import { MemoryCalendarStore, MySqlCalendarStore } from "./calendarEventStore.js";
import { createCalendarEventRouter, startCalendarScheduler } from "./calendarEventRoutes.js";
import { agendaViewer, createAgendaRouter } from "./agendaRoutes.js";
import { createAgendaCompatibility } from "./agendaCompatibility.js";
import { createAgendaInbox } from "./agendaInbox.js";
import { startAgendaScheduler } from "./agendaReminders.js";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import fs from "node:fs";
import path from "node:path";
import util from "node:util";
import { MemoryTodoDayOrders, MySqlTodoDayOrders, saveTodoDayOrder, visibleDayOrders } from "./todoDayOrder.js";
import { createPickupCodeRouter } from "./pickupCodeRoutes.js";
import { MemoryPickupCodeStore, MySqlPickupCodeStore } from "./pickupCodeStore.js";
import { createPersistentTodoRouter } from "./persistentTodoRoutes.js";
import { MemoryPersistentTodoStore, MySqlPersistentTodoStore } from "./persistentTodoStore.js";
import { createWatchTodoRouter } from "./watchTodoRoutes.js";
import { MemoryWatchTodoStore, MySqlWatchTodoStore } from "./watchTodoStore.js";
import { createRequireAuth, requireSuperAdmin } from "./authMiddleware.js";
import { CONFIG } from "./config.js";
import { getPool } from "./db.js";
import { MemoryWorkPreferencesStore, MySqlWorkPreferencesStore } from "./workPreferencesStore.js";
import { normalizeWorkPreferences } from "../../shared/workPreferences.mjs";
import { normalizeLaunchPreferences } from "../../shared/launchPreferences.mjs";
import { MemoryLaunchPreferencesStore, MySqlLaunchPreferencesStore } from "./launchPreferencesStore.js";
import { normalizeHomePreferences } from "../../shared/homePreferences.mjs";
import { MemoryHomePreferencesStore, MySqlHomePreferencesStore } from "./homePreferencesStore.js";
import { MemoryTodoPreferencesStore, MySqlTodoPreferencesStore } from "./todoPreferencesStore.js";
import { normalizeTodoPreferences } from "../../shared/todoPreferences.mjs";
import { normalizeStockPurchaseBasis } from "../../shared/stockHolding.mjs";
import { createDailyNewsService } from "./dailyNewsService.js";
import { createExchangeRateService } from "./exchangeRateService.js";
import { MySqlHolidayOverrideStore } from "./holidayOverrideStore.js";
import { LoginAttemptLimiter } from "./loginAttemptLimiter.js";
import { LOGIN_LOG_RETENTION_DAYS, MySqlLoginLogStore, normalizeLoginLogFilters } from "./loginLogStore.js";
import { MySqlSessionStore } from "./mysqlSessionStore.js";
import { createSessionService } from "./sessionService.js";
import { createWeatherService } from "./weatherService.js";
import { createWeatherComparisonService } from "./weatherComparisonService.js";
import { createWeatherLocationService } from "./weatherLocationService.js";
import { createWeatherAddressService } from "./weatherAddressService.js";
import { createWeatherInsightsService } from "./weatherInsightsService.js";
import { MySqlDocScheduleStore } from "./docScheduleStore.js";
import { createDocScheduleRecoveryRouter } from "./docScheduleRecoveryRoutes.js";
import { createDocScheduleCalendarRouter } from "./docScheduleCalendarRoutes.js";
import { MemoryDocScheduleCategoryStore, MySqlDocScheduleCategoryStore } from "./docScheduleCategoryStore.js";
import { createDocScheduleCategoryRouter } from "./docScheduleCategoryRoutes.js";
import { isMamaUser, MySqlPersonalTodoWorkspaceStore } from "./personalTodoWorkspaceStore.js";
import { MySqlWebPushStore } from "./webPushStore.js";
import { createWebPushService, startWebPushWorker } from "./webPushService.js";
import { registerWebPushRoutes } from "./webPushRoutes.js";
import {
  MemoryNotificationStore,
  MySqlNotificationStore,
  startTodoReminderScheduler
} from "./notificationStore.js";
import { MemoryAccountingStore, MySqlAccountingStore } from "./accountingStore.js";
import { MemoryMenstrualCycleStore, MySqlMenstrualCycleStore } from "./menstrualCycleStore.js";
import { createMenstrualCycleService } from "./menstrualCycleService.js";
import { registerMenstrualCycleRoutes } from "./menstrualCycleRoutes.js";
import { MemoryPixelPetStore, MySqlPixelPetStore } from "./pixelPetStore.js";
import { createPixelPetService } from "./pixelPetService.js";
import { createPixelPetRouter, createPixelPetSharingRouter } from "./pixelPetRoutes.js";
import { MemoryNoteStore, MySqlNoteStore } from "./noteStore.js";
import { createNoteService } from "./noteService.js";
import { createNoteRouter } from "./noteRoutes.js";
import { MySqlAdminUserDataStore, normalizeAdminUserDataQuery } from "./adminUserDataStore.js";
import { MySqlFoodRecipeStore } from "./foodRecipeStore.js";
import { createStockService } from "./stockService.js";
import { createFundService } from "./fundService.js";
import { MySqlStockWatchlistStore } from "./stockWatchlistStore.js";
import { MySqlDocLinkStore } from "./docLinkStore.js";
import { createDesktopAppService } from "./desktopAppService.js";
import { MySqlDesktopAppStore } from "./desktopAppStore.js";
import { createCodexQuotaService } from "./codexQuotaService.js";
import { MySqlCommandLibraryStore } from "./commandLibraryStore.js";
import { MemoryAiChatStore, MySqlAiChatStore } from "./aiChatStore.js";
import { createAiProviderService } from "./aiProviderService.js";
import { createAiChatService } from "./aiChatService.js";
import {
  createMinesweeperGame,
  MINESWEEPER_DIFFICULTIES,
  MINESWEEPER_PRESETS,
  MySqlMinesweeperStore,
  normalizeMinesweeperAction,
  toPublicMinesweeperGame
} from "./minesweeperStore.js";
import {
  MySqlReactionTestStore,
  normalizeReactionMs,
  REACTION_RECENT_LIMIT
} from "./reactionTestStore.js";
import {
  createGame2048,
  GAME_2048_DIFFICULTIES,
  GAME_2048_PRESETS,
  MySqlGame2048Store,
  normalizeGame2048Action,
  toPublicGame2048
} from "./game2048Store.js";
import {
  createSlidingPuzzle,
  MySqlSlidingPuzzleStore,
  normalizeSlidingPuzzleAction,
  SLIDING_PUZZLE_DIFFICULTIES,
  SLIDING_PUZZLE_PRESETS,
  toPublicSlidingPuzzle
} from "./slidingPuzzleStore.js";
import {
  createMemoryMatch,
  MEMORY_MATCH_DIFFICULTIES,
  MEMORY_MATCH_PRESETS,
  MySqlMemoryMatchStore,
  normalizeMemoryMatchAction,
  toPublicMemoryMatch
} from "./memoryMatchStore.js";
import {
  createLightsOut,
  LIGHTS_OUT_DIFFICULTIES,
  LIGHTS_OUT_PRESETS,
  MySqlLightsOutStore,
  normalizeLightsOutAction,
  toPublicLightsOut
} from "./lightsOutStore.js";
import {
  createTetris,
  MySqlTetrisStore,
  normalizeTetrisAction,
  TETRIS_DIFFICULTIES,
  TETRIS_PRESETS,
  toPublicTetris
} from "./tetrisStore.js";
import {
  createSudoku,
  MySqlSudokuStore,
  normalizeSudokuAction,
  SUDOKU_DIFFICULTIES,
  SUDOKU_PRESETS,
  toPublicSudoku
} from "./sudokuStore.js";
import {
  createUserService,
  DEFAULT_SUPER_ADMIN_USERNAME,
  MySqlUserStore,
  normalizeUsername
} from "./userService.js";
import {
  createRoleService,
  GAME_LEADERBOARD_PERMISSION_KEY,
  GAME_PERMISSION_KEY,
  MySqlRoleStore
} from "./roleService.js";



function formatLocalTime() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `[${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}]`;
}

const logDir = path.join(process.cwd(), "logs");

function writeToFile(message) {
  if (process.env.NODE_ENV === "test") return;
  try {
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
    }
    const today = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const dateStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    const logFilePath = path.join(logDir, `${dateStr}.log`);
    fs.appendFile(logFilePath, message + "\n", "utf8", () => {});
  } catch (error) {
    // Prevent logging crashes from affecting the main app process
  }
}

let isLoggerSetup = false;
function setupLogger() {
  if (isLoggerSetup || process.env.NODE_ENV === "test") {
    return;
  }
  isLoggerSetup = true;

  const wrapConsole = (method) => {
    const original = console[method];
    console[method] = function (...args) {
      const timePrefix = formatLocalTime();
      let msg = "";
      if (args.length > 0 && typeof args[0] === "string") {
        args[0] = `${timePrefix} ${args[0]}`;
        msg = util.format(...args);
      } else {
        args.unshift(timePrefix);
        msg = util.format(...args);
      }

      original.apply(console, args);

      const level = method.toUpperCase();
      const fileMsg = msg.replace(timePrefix, `${timePrefix} [${level}]`);
      writeToFile(fileMsg);
    };
  };

  ["log", "info", "warn", "error"].forEach(wrapConsole);
}

function getClientIp(req) {
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  return String(ip).replace(/^::ffff:/, "");
}

function requireLocalDesktopControl(req, res, next) {
  const clientIp = getClientIp(req).toLowerCase();
  const isLoopback = clientIp === "127.0.0.1" || clientIp === "::1" || clientIp === "localhost";
  if (!isLoopback) {
    return res.status(403).json({ message: "桌面应用仅允许从本机打开。" });
  }
  return next();
}

function isValidDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

function parsePositiveIntParam(value, fallback, max) {
  if (value === undefined) {
    return fallback;
  }

  const text = String(value).trim();
  if (!/^\d+$/.test(text)) {
    return null;
  }

  const parsed = Number.parseInt(text, 10);
  if (parsed < 1) {
    return null;
  }

  return Math.min(parsed, max);
}

function normalizeDocumentLinks(value) {
  if (!Array.isArray(value)) {
    const error = new Error("文档链接必须为数组。");
    error.status = 400;
    throw error;
  }
  if (value.length > 8) {
    const error = new Error("最多可配置 8 个文档链接。");
    error.status = 400;
    throw error;
  }
  return value.map((item, index) => {
    const title = String(item?.title || "").trim();
    const url = String(item?.url || "").trim();
    const note = String(item?.note || "").trim();
    if (!title || title.length > 64) {
      const error = new Error(`第 ${index + 1} 个文档标题不能为空且不能超过 64 个字符。`);
      error.status = 400;
      throw error;
    }
    if (!url || url.length > 2048) {
      const error = new Error(`第 ${index + 1} 个文档链接不能为空且不能超过 2048 个字符。`);
      error.status = 400;
      throw error;
    }
    if (note.length > 255) {
      const error = new Error(`第 ${index + 1} 个文档备注不能超过 255 个字符。`);
      error.status = 400;
      throw error;
    }
    let parsedUrl;
    try {
      parsedUrl = new URL(url);
    } catch {
      const error = new Error(`第 ${index + 1} 个文档链接格式不正确。`);
      error.status = 400;
      throw error;
    }
    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      const error = new Error(`第 ${index + 1} 个文档链接仅支持 HTTP 或 HTTPS。`);
      error.status = 400;
      throw error;
    }
    return { title, url: parsedUrl.href, note };
  });
}

function normalizeHoldingMap(value, type) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    const error = new Error(type === "stock" ? "股票持仓格式不正确。" : "基金持仓格式不正确。");
    error.status = 400;
    throw error;
  }

  const entries = Object.entries(value);
  if (entries.length > 500) {
    const error = new Error("单类持仓最多保存 500 条。" );
    error.status = 400;
    throw error;
  }

  const normalized = Object.create(null);
  for (const [rawCode, holding] of entries) {
    const code = String(rawCode || "").trim();
    const validCode = type === "fund"
      ? /^\d{6}$/.test(code)
      : /^[A-Za-z0-9._-]{1,32}$/.test(code);
    if (!validCode || ["__proto__", "prototype", "constructor"].includes(code)) {
      const error = new Error(`持仓代码不合法：${code || "空代码"}`);
      error.status = 400;
      throw error;
    }
    if (!holding || typeof holding !== "object" || Array.isArray(holding)) {
      const error = new Error(`持仓数据不合法：${code}`);
      error.status = 400;
      throw error;
    }

    const price = Number(holding.price);
    const count = Number(holding.count);
    if (!Number.isFinite(price) || !Number.isFinite(count) || price <= 0 || count <= 0) {
      const error = new Error(`持仓成本价和数量必须为正数：${code}`);
      error.status = 400;
      throw error;
    }
    if (type === "stock" && !Number.isInteger(count)) {
      const error = new Error(`股票持仓数量必须为整数：${code}`);
      error.status = 400;
      throw error;
    }
    normalized[code] = { price, count };
    if (type === "stock" && holding.purchaseBasis != null) {
      const purchaseBasis = normalizeStockPurchaseBasis(holding.purchaseBasis, count, price * count);
      if (!purchaseBasis) {
        const error = new Error(`股票买入记录不合法（${code}）。`);
        error.status = 400;
        throw error;
      }
      normalized[code].purchaseBasis = purchaseBasis;
    }
  }

  return normalized;
}

function commandLibraryInputError(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function parseCommandLibraryId(value, label) {
  const validType = typeof value === "number"
    || (typeof value === "string" && /^[1-9]\d*$/.test(value));
  const id = Number(value);
  if (!validType || !Number.isSafeInteger(id) || id <= 0) {
    throw commandLibraryInputError(`${label} ID 不正确。`);
  }
  return id;
}

function normalizeCommandCategoryInput(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw commandLibraryInputError("分类数据格式不正确。");
  }
  if (typeof input.name !== "string") {
    throw commandLibraryInputError("分类名称格式不正确。");
  }
  if (input.description != null && typeof input.description !== "string") {
    throw commandLibraryInputError("分类说明格式不正确。");
  }
  const name = input.name.trim();
  const description = (input.description || "").trim();
  if (!name) throw commandLibraryInputError("分类名称不能为空。");
  if (name.length > 80) throw commandLibraryInputError("分类名称不能超过 80 个字符。");
  if (description.length > 255) throw commandLibraryInputError("分类说明不能超过 255 个字符。");
  return { name, description };
}

function normalizeCommandInput(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw commandLibraryInputError("命令数据格式不正确。");
  }
  if (typeof input.title !== "string") {
    throw commandLibraryInputError("命令标题格式不正确。");
  }
  if (input.description != null && typeof input.description !== "string") {
    throw commandLibraryInputError("命令说明格式不正确。");
  }
  if (typeof input.commandText !== "string") {
    throw commandLibraryInputError("命令内容格式不正确。");
  }
  const categoryId = parseCommandLibraryId(input.categoryId, "分类");
  const title = input.title.trim();
  const description = (input.description || "").trim();
  const commandText = input.commandText;
  if (!title) throw commandLibraryInputError("命令标题不能为空。");
  if (title.length > 120) throw commandLibraryInputError("命令标题不能超过 120 个字符。");
  if (description.length > 500) throw commandLibraryInputError("命令说明不能超过 500 个字符。");
  if (!commandText.trim()) throw commandLibraryInputError("命令内容不能为空。");
  if (commandText.length > 16000) throw commandLibraryInputError("命令内容不能超过 16000 个字符。");
  return { categoryId, title, description, commandText };
}

function normalizeCommandLibraryOrder(value, label) {
  if (!Array.isArray(value)) throw commandLibraryInputError(`${label}排序列表格式不正确。`);
  return value.map((id) => parseCommandLibraryId(id, label));
}

function normalizeMinesweeperGameId(value) {
  const gameId = String(value || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(gameId)) {
    const error = new Error("扫雷对局标识不正确。");
    error.status = 400;
    throw error;
  }
  return gameId;
}

function normalizeGame2048GameId(value) {
  const gameId = String(value || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(gameId)) {
    const error = new Error("2048对局标识不正确。");
    error.status = 400;
    throw error;
  }
  return gameId;
}

function normalizeGame2048Difficulty(value) {
  const difficulty = String(value || "").trim();
  if (!GAME_2048_DIFFICULTIES.includes(difficulty)) {
    const error = new Error("2048难度不正确。");
    error.status = 400;
    throw error;
  }
  return difficulty;
}

function normalizeSlidingPuzzleGameId(value) {
  const gameId = String(value || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(gameId)) {
    const error = new Error("华容道对局标识不正确。");
    error.status = 400;
    throw error;
  }
  return gameId;
}

function normalizeSlidingPuzzleDifficulty(value) {
  const difficulty = String(value || "").trim();
  if (!SLIDING_PUZZLE_DIFFICULTIES.includes(difficulty)) {
    const error = new Error("华容道难度不正确。");
    error.status = 400;
    throw error;
  }
  return difficulty;
}

function normalizeMemoryMatchGameId(value) {
  const gameId = String(value || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(gameId)) {
    const error = new Error("记忆翻牌对局标识不正确。");
    error.status = 400;
    throw error;
  }
  return gameId;
}

function normalizeMemoryMatchDifficulty(value) {
  const difficulty = String(value || "").trim();
  if (!MEMORY_MATCH_DIFFICULTIES.includes(difficulty)) {
    const error = new Error("记忆翻牌难度不正确。");
    error.status = 400;
    throw error;
  }
  return difficulty;
}

function normalizeLightsOutGameId(value) {
  const gameId = String(value || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(gameId)) {
    const error = new Error("点灯对局标识不正确。");
    error.status = 400;
    throw error;
  }
  return gameId;
}

function normalizeLightsOutDifficulty(value) {
  const difficulty = String(value || "").trim();
  if (!LIGHTS_OUT_DIFFICULTIES.includes(difficulty)) {
    const error = new Error("点灯难度不正确。");
    error.status = 400;
    throw error;
  }
  return difficulty;
}

function normalizeTetrisGameId(value) {
  const gameId = String(value || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(gameId)) {
    const error = new Error("俄罗斯方块对局标识不正确。");
    error.status = 400;
    throw error;
  }
  return gameId;
}

function normalizeTetrisDifficulty(value) {
  const difficulty = String(value || "").trim();
  if (!TETRIS_DIFFICULTIES.includes(difficulty)) {
    const error = new Error("俄罗斯方块难度不正确。");
    error.status = 400;
    throw error;
  }
  return difficulty;
}

function normalizeSudokuGameId(value) {
  const gameId = String(value || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(gameId)) {
    const error = new Error("数独对局标识不正确。");
    error.status = 400;
    throw error;
  }
  return gameId;
}

function normalizeSudokuDifficulty(value) {
  const difficulty = String(value || "").trim();
  if (!SUDOKU_DIFFICULTIES.includes(difficulty)) {
    const error = new Error("数独难度不正确。");
    error.status = 400;
    throw error;
  }
  return difficulty;
}

function normalizeMinesweeperDifficulty(value) {
  const difficulty = String(value || "").trim();
  if (!MINESWEEPER_DIFFICULTIES.includes(difficulty)) {
    const error = new Error("扫雷难度不正确。");
    error.status = 400;
    throw error;
  }
  return difficulty;
}

function normalizeMinesweeperRevision(value) {
  if (typeof value !== "number" && !(typeof value === "string" && /^[1-9]\d*$/.test(value))) {
    const error = new Error("扫雷进度版本不正确。");
    error.status = 400;
    throw error;
  }
  const revision = Number(value);
  if (!Number.isSafeInteger(revision) || revision < 1) {
    const error = new Error("扫雷进度版本不正确。");
    error.status = 400;
    throw error;
  }
  return revision;
}

export function createApp(options = {}) {
  const sessionService =
    options.sessionService ??
    createSessionService({
      store: new MySqlSessionStore(getPool()),
      idleMinutes: CONFIG.sessionIdleMinutes
    });
  const loginAttemptLimiter =
    options.loginAttemptLimiter ?? new LoginAttemptLimiter(CONFIG.loginSecurity);
  const loginLogStore = options.loginLogStore ?? new MySqlLoginLogStore(getPool());
  const userStore = options.userStore ?? new MySqlUserStore(getPool());
  const launchPreferencesStore = options.launchPreferencesStore
    ?? (process.env.NODE_ENV === "test" ? new MemoryLaunchPreferencesStore() : new MySqlLaunchPreferencesStore(getPool()));
  const homePreferencesStore = options.homePreferencesStore
    ?? (process.env.NODE_ENV === "test" ? new MemoryHomePreferencesStore() : new MySqlHomePreferencesStore(getPool()));
  const todoPreferencesStore = options.todoPreferencesStore
    ?? (process.env.NODE_ENV === "test" ? new MemoryTodoPreferencesStore() : new MySqlTodoPreferencesStore(getPool()));
  const workPreferencesStore = options.workPreferencesStore
    ?? (process.env.NODE_ENV === "test" ? new MemoryWorkPreferencesStore() : new MySqlWorkPreferencesStore(getPool()));
  const roleStore = options.roleStore ?? new MySqlRoleStore(getPool());
  const roleService = options.roleService ?? createRoleService({ store: roleStore });
  const userService = options.userService ?? createUserService({ store: userStore, roleService });
  const holidayOverrideStore =
    options.holidayOverrideStore ?? new MySqlHolidayOverrideStore(getPool());
  const dailyNewsService = options.dailyNewsService ?? createDailyNewsService();
  const exchangeRateService = options.exchangeRateService ?? createExchangeRateService();
  const weatherService = options.weatherService ?? createWeatherService();
  const weatherLocationService = options.weatherLocationService ?? createWeatherLocationService();
  const weatherAddressService = options.weatherAddressService ?? createWeatherAddressService();
  const weatherComparisonService = options.weatherComparisonService ?? createWeatherComparisonService({ locationService: weatherLocationService });
  const weatherInsightsService = options.weatherInsightsService ?? createWeatherInsightsService();
  const stockService = options.stockService ?? createStockService();
  const fundService = options.fundService ?? createFundService();
  const docScheduleStore =
    options.docScheduleStore ?? new MySqlDocScheduleStore(getPool());
  const docScheduleCategoryStore = options.docScheduleCategoryStore ?? (docScheduleStore.pool
    ? new MySqlDocScheduleCategoryStore(docScheduleStore.pool) : new MemoryDocScheduleCategoryStore(docScheduleStore));
  const personalTodoStore =
    options.personalTodoStore ?? new MySqlPersonalTodoWorkspaceStore(getPool());
  const dayOrders = options.dayOrders ?? (process.env.NODE_ENV === "test"
    ? new MemoryTodoDayOrders() : new MySqlTodoDayOrders(getPool()));
  const pickupStore = options.pickupStore ?? (process.env.NODE_ENV === "test"
    ? new MemoryPickupCodeStore() : new MySqlPickupCodeStore(getPool()));
  const persistentTodoStore = options.persistentTodoStore ?? (process.env.NODE_ENV === "test"
    ? new MemoryPersistentTodoStore() : new MySqlPersistentTodoStore(getPool()));
  const watchTodoStore = options.watchTodoStore ?? (process.env.NODE_ENV === "test"
    ? new MemoryWatchTodoStore() : new MySqlWatchTodoStore(getPool()));
  const notificationStore =
    options.notificationStore
    ?? (process.env.NODE_ENV === "test" ? new MemoryNotificationStore() : new MySqlNotificationStore(getPool()));
  // 测试只使用显式注入的推送服务，避免本地 .env 启用后触发真实存储/投递。
  const webPushService = options.webPushService
    ?? createWebPushService(process.env.NODE_ENV === "test" ? { env: {} } : {});
  const webPushStore = options.webPushStore ?? new MySqlWebPushStore(getPool());
  // 只有明确切换到统一调度后才停止旧调度，普通部署沿用原行为。
  const unified = options.agendaReminders === true;
  if (unified && !options.agendaStore) throw new Error("统一提醒需要提供统一事项存储");
  const agendaServices = unified ? {
    store: options.agendaStore, notificationStore, todoStore: personalTodoStore,
    pushStore: webPushService.enabled ? webPushStore : null,
    viewerFor: async id => {
      const user = await userStore.findById(Number(id));
      return user?.status === "active" ? agendaViewer(user, roleService, personalTodoStore) : null;
    }
  } : null;
  const agendaInbox = unified ? createAgendaInbox(agendaServices) : null;
  const webPushWorker = startWebPushWorker({
    store: webPushStore, service: webPushService, agendaInbox,
    enabled: options.enableReminderScheduler !== false && process.env.NODE_ENV !== "test"
  });
  // 待办提醒调度器：测试环境默认关闭，可用 options 显式控制。
  const reminderScheduler = unified ? startAgendaScheduler(agendaServices, {
    enabled: options.enableReminderScheduler !== false && process.env.NODE_ENV !== "test"
  }) : options.reminderScheduler
    ?? startTodoReminderScheduler({
      todoStore: personalTodoStore,
      notificationStore,
      pushStore: webPushService.enabled ? webPushStore : null,
      isUserActive: process.env.NODE_ENV === "test"
        ? async (id) => (await userStore.findById(id))?.status === "active" : null,
      enabled: options.enableReminderScheduler !== false && process.env.NODE_ENV !== "test"
    });
  const accountingStore =
    options.accountingStore
    ?? (process.env.NODE_ENV === "test"
      ? new MemoryAccountingStore()
      : new MySqlAccountingStore(getPool()));
  const menstrualCycleService = createMenstrualCycleService({
    store: options.menstrualCycleStore ?? (process.env.NODE_ENV === "test" ? new MemoryMenstrualCycleStore() : new MySqlMenstrualCycleStore(getPool())),
    now: options.menstrualNow
  });
  const pixelPetService = createPixelPetService({
    store: options.pixelPetStore ?? (process.env.NODE_ENV === "test" ? new MemoryPixelPetStore() : new MySqlPixelPetStore(getPool())),
    now: options.pixelPetNow,
    getUsers: () => userService.listUsers?.() ?? null,
    canAccessMenu: (user) => roleService.userCanAccessMenu(user, "pixel-pet")
  });
  const adminUserDataStore =
    options.adminUserDataStore ?? new MySqlAdminUserDataStore(getPool(), unified ? options.agendaStore : null);
  const foodRecipeStore =
    options.foodRecipeStore ?? new MySqlFoodRecipeStore(getPool());
  const stockWatchlistStore =
    options.stockWatchlistStore ?? new MySqlStockWatchlistStore(getPool());
  const docLinkStore = options.docLinkStore ?? new MySqlDocLinkStore(getPool());
  const commandLibraryStore = options.commandLibraryStore ?? new MySqlCommandLibraryStore(getPool());
  const aiProviderService = options.aiProviderService ?? createAiProviderService({ config: CONFIG.aiChat });
  const aiChatService = options.aiChatService ?? createAiChatService({
    store: options.aiChatStore
      ?? (process.env.NODE_ENV === "test" ? new MemoryAiChatStore() : new MySqlAiChatStore(getPool())),
    providerService: aiProviderService,
    config: CONFIG.aiChat
  });
  const workReportService = createWorkReportService({ blockStore: docScheduleStore,
    categoryStore: docScheduleCategoryStore, providerService: aiProviderService, config: CONFIG.aiChat,
    store: options.workReportStore ?? (docScheduleStore.pool ? new MySqlWorkReportStore(docScheduleStore.pool) : new MemoryWorkReportStore()) });
  const minesweeperStore = options.minesweeperStore ?? new MySqlMinesweeperStore(getPool());
  const reactionTestStore = options.reactionTestStore ?? new MySqlReactionTestStore(getPool());
  const game2048Store = options.game2048Store ?? new MySqlGame2048Store(getPool());
  const slidingPuzzleStore = options.slidingPuzzleStore ?? new MySqlSlidingPuzzleStore(getPool());
  const memoryMatchStore = options.memoryMatchStore ?? new MySqlMemoryMatchStore(getPool());
  const lightsOutStore = options.lightsOutStore ?? new MySqlLightsOutStore(getPool());
  const tetrisStore = options.tetrisStore ?? new MySqlTetrisStore(getPool());
  const sudokuStore = options.sudokuStore ?? new MySqlSudokuStore(getPool());
  const desktopAppService = options.desktopAppService ?? createDesktopAppService({
    store: options.desktopAppStore ?? new MySqlDesktopAppStore(getPool()),
    isEnabled: CONFIG.desktopAppsEnabled
  });
  const codexQuotaService = options.codexQuotaService ?? createCodexQuotaService({
    isEnabled: CONFIG.codexQuotaEnabled
  });


  const requireAuth = createRequireAuth(sessionService, userService);
  const requireMenuAccess = (menuKey) => async (req, res, next) => {
    try {
      if (await roleService.userCanAccessMenu(req.auth?.session?.user, menuKey)) {
        return next();
      }

      return res.status(403).json({
        message: "当前角色没有访问该菜单的权限。"
      });
    } catch (error) {
      return next(error);
    }
  };
  const requireAnyMenuAccess = (...menuKeys) => async (req, res, next) => {
    try {
      const accessResults = await Promise.all(
        menuKeys.map((menuKey) => roleService.userCanAccessMenu(req.auth?.session?.user, menuKey))
      );
      if (accessResults.some(Boolean)) return next();

      return res.status(403).json({
        message: "当前角色没有访问相关菜单的权限。"
      });
    } catch (error) {
      return next(error);
    }
  };
  const requireMama = (req, res, next) => {
    if (req.auth?.session?.user?.role !== "super_admin" || !isMamaUser(req.auth.session.user)) {
      return res.status(403).json({ message: "只有 MAMA 可以配置共享成员。" });
    }
    return next();
  };
  const resolvePersonalTodoWorkspace = async (req) => {
    const active = await personalTodoStore.getActiveWorkspaceForUser(req.auth.session.user);
    // 客户端只能核对打开表单时的工作区，不能凭参数选择工作区。
    const expected = req.body?.expectedWorkspaceId ?? req.query.expectedWorkspaceId;
    if (expected !== undefined && String(active.id) !== String(expected)) {
      throw Object.assign(new Error("待办工作区已变化，请刷新后重新确认。"), { status: 409, code: "TODO_WORKSPACE_CHANGED" });
    }
    return active;
  };
  const getPublicWorkspaceContext = async (req) => {
    const workspace = await resolvePersonalTodoWorkspace(req);
    const rawMembers = await personalTodoStore.getWorkspaceMembers(workspace.id);
    const knownUsers = await userService.listUsers();
    const userById = new Map(knownUsers.map((user) => [Number(user.id), user]));
    const members = rawMembers.map((member) => {
      const user = userById.get(Number(member.userId));
      return {
        userId: Number(member.userId),
        username: member.username || user?.username || "",
        displayName: member.displayName || user?.displayName || user?.username || `用户${member.userId}`,
        role: member.role,
        status: member.status || user?.status || "disabled",
        isCurrentUser: Number(member.userId) === Number(req.auth.session.user.id)
      };
    }).filter((member) => member.status === "active");
    return {
      id: workspace.id,
      name: workspace.name,
      type: workspace.type,
      isShared: workspace.isShared,
      memberRole: workspace.memberRole,
      memberCount: members.length,
      members
    };
  };
  const enrichPersonalTodoActors = async (items) => {
    const users = await userService.listUsers();
    const userById = new Map(users.map((user) => [Number(user.id), user]));
    return items.map((item) => {
      const creator = userById.get(Number(item.created_by_user_id));
      const updater = userById.get(Number(item.updated_by_user_id));
      return {
        ...item,
        created_by_display_name: creator?.displayName || creator?.username || "未知成员",
        updated_by_display_name: updater?.displayName || updater?.username || "未知成员"
      };
    });
  };
  const getPublicAccountingBookContext = async (book, req) => {
    const rawMembers = await accountingStore.getBookMembers(book.id);
    const knownUsers = await userService.listUsers();
    const userById = new Map(knownUsers.map((user) => [Number(user.id), user]));
    const members = rawMembers.map((member) => {
      const user = userById.get(Number(member.userId));
      return {
        userId: Number(member.userId),
        username: member.username || user?.username || "",
        displayName: member.displayName || user?.displayName || user?.username || `用户${member.userId}`,
        role: member.role,
        status: member.status || user?.status || "disabled",
        isCurrentUser: Number(member.userId) === Number(req.auth.session.user.id)
      };
    }).filter((member) => member.status === "active");
    return {
      ...book,
      memberCount: members.length,
      members
    };
  };
  const enrichAccountingActors = async (items) => {
    const users = await userService.listUsers();
    const userById = new Map(users.map((user) => [Number(user.id), user]));
    return items.map((item) => {
      const creator = userById.get(Number(item.created_by_user_id));
      const updater = userById.get(Number(item.updated_by_user_id));
      return {
        ...item,
        created_by_display_name: creator?.displayName || creator?.username || "未知成员",
        updated_by_display_name: updater?.displayName || updater?.username || "未知成员"
      };
    });
  };
  const app = express();
  // 挂载提醒调度器句柄，便于测试手动触发与优雅停机。
  app.locals.reminderScheduler = reminderScheduler;
  const calendarStore = options.calendarStore ?? (process.env.NODE_ENV === "test"
    ? new MemoryCalendarStore() : new MySqlCalendarStore(getPool()));
  app.locals.calendarScheduler = unified ? { tick: async () => {}, stop() {} } : startCalendarScheduler({
    store: calendarStore, notificationStore,
    enabled: process.env.NODE_ENV !== "test" && options.enableReminderScheduler !== false,
    canNotify: async (id) => {
      const user = await userStore.findById(id);
      return user?.status === "active" && await roleService.userCanAccessMenu(user, "calendar");
    }
  });
  app.locals.webPushWorker = webPushWorker;

  app.set("trust proxy", CONFIG.trustProxy || "loopback");
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || CONFIG.frontendOrigins.includes(origin)) {
          return callback(null, true);
        }

        return callback(new Error(`CORS origin is not allowed: ${origin}`));
      }
    })
  );
  app.use("/api/notes", createNoteRouter({ requireAuth, requireMenuAccess,
    service: createNoteService(options.noteStore ?? (process.env.NODE_ENV === "test" ? new MemoryNoteStore() : new MySqlNoteStore(getPool()))) }));
  app.use("/api/doc-schedule/work-reports", express.json({ limit: "1mb" }));
  app.use(express.json({ limit: "32kb" }));

  if (process.env.NODE_ENV !== "test") {
    setupLogger();
    morgan.token("local-date", () => formatLocalTime());
    morgan.token("private-url", (req) => {
      if (req.originalUrl?.startsWith("/api/watch")) return "/api/watch/[private]";
      return req.path?.startsWith("/api/menstrual-cycle") ? "/api/menstrual-cycle/[private]" : req.originalUrl;
    });
    app.use(
      morgan("[:local-date] [backend] :method :private-url :status :response-time ms - :res[content-length]", {
        stream: {
          write: (message) => {
            const trimmed = message.trim();
            process.stdout.write(message);
            writeToFile(trimmed);
          }
        }
      })
    );
  }

  app.use("/api/watch", createWatchTodoRouter({
    links: watchTodoStore, persistentTodoStore, pickupStore, dayOrders,
    todos: personalTodoStore, agenda: unified ? options.agendaStore : null,
    roleService, userService, requireAuth, requireMenuAccess
  }));

  app.get("/api/health", async (_req, res) => {
    try {
      await getPool().query("SELECT 1 AS ok");
      return res.json({
        ok: true,
        database: "ok",
        time: new Date().toISOString()
      });
    } catch (error) {
      return res.status(503).json({
        ok: false,
        database: "unavailable",
        message: error.message
      });
    }
  });

  // 登录日志埋点：写入失败不应阻断登录主流程
  async function recordLoginLog(entry) {
    try {
      await loginLogStore.create(entry);
    } catch (error) {
      console.error("[LoginLog] 写入登录日志失败:", error);
    }
  }

  app.post("/api/auth/login", async (req, res, next) => {
    try {
      const ipAddress = getClientIp(req);
      const userAgent = String(req.get("user-agent") || "").slice(0, 255);
      const username = normalizeUsername(req.body?.username || DEFAULT_SUPER_ADMIN_USERNAME);
      const dynamicToken = String(req.body?.dynamicToken ?? "").trim();
      const password = String(req.body?.password ?? "");
      const currentLimit = loginAttemptLimiter.check(ipAddress);

      if (currentLimit.limited) {
        await recordLoginLog({
          userId: null,
          username,
          ipAddress,
          userAgent,
          status: "locked",
          message: `IP 已被锁定，剩余 ${currentLimit.retryAfterSeconds} 秒。`
        });
        res.set("Retry-After", String(currentLimit.retryAfterSeconds));
        return res.status(429).json({
          message: "登录尝试过多，请稍后再试。",
          retryAfterSeconds: currentLimit.retryAfterSeconds
        });
      }

      const authResult = await userService.authenticate({
        username,
        dynamicToken,
        password
      });

      if (!authResult.ok) {
        const nextLimit = loginAttemptLimiter.recordFailure(ipAddress);

        await recordLoginLog({
          userId: null,
          username,
          ipAddress,
          userAgent,
          status: "failed",
          message: authResult.message
        });

        if (nextLimit.limited) {
          await recordLoginLog({
            userId: null,
            username,
            ipAddress,
            userAgent,
            status: "locked",
            message: `连续失败次数过多，IP 已被锁定 ${nextLimit.retryAfterSeconds} 秒。`
          });
          res.set("Retry-After", String(nextLimit.retryAfterSeconds));
          return res.status(429).json({
            message: "登录尝试过多，请稍后再试。",
            retryAfterSeconds: nextLimit.retryAfterSeconds
          });
        }

        return res.status(401).json({
          message: authResult.message
        });
      }

      loginAttemptLimiter.recordSuccess(ipAddress);
      const session = await sessionService.issueToken({
        ipAddress,
        user: authResult.user
      });
      await recordLoginLog({
        userId: authResult.user?.id ?? null,
        username,
        ipAddress,
        userAgent,
        status: "success",
        message: "登录成功。"
      });
      return res.json({
        ...session,
        user: { ...await userService.getPublicUser(authResult.user), ...(unified ? { unifiedAgenda: true } : {}), launchPreferences: await launchPreferencesStore.get(authResult.user.id) }
      });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/auth/me", requireAuth, async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
      const user = await userService.getPublicUser(req.auth.session.user);
      user.launchPreferences = await launchPreferencesStore.get(req.auth.session.user.id);
      if (unified) user.unifiedAgenda = true;
      return res.json({
        authenticated: true,
        user,
        expiresInSeconds: sessionService.expiresInSeconds,
        lastActiveAt: req.auth.session.lastActiveAt.toISOString(),
        expiresAt: req.auth.session.expiresAt.toISOString()
      });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/auth/me/launch-preferences", requireAuth, async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try { return res.json({ preferences: await launchPreferencesStore.get(req.auth.session.user.id) }); }
    catch (error) { return next(error); }
  });
  app.put("/api/auth/me/launch-preferences", requireAuth, async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    let preferences;
    try { preferences = normalizeLaunchPreferences(req.body); }
    catch (error) { return res.status(400).json({ message: error.message }); }
    try {
      const user = await userService.getPublicUser(req.auth.session.user);
      if (preferences.mobileStartPage !== "home" && !user.permissions?.menuKeys?.includes(preferences.mobileStartPage)) {
        return res.status(403).json({ message: "当前账号没有该页面的访问权限。" });
      }
      return res.json({ preferences: await launchPreferencesStore.save(req.auth.session.user.id, preferences) });
    } catch (error) { return next(error); }
  });

  app.get("/api/auth/me/home-preferences", requireAuth, async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try { return res.json({ preferences: await homePreferencesStore.get(req.auth.session.user.id) }); }
    catch (error) { return next(error); }
  });

  app.put("/api/auth/me/home-preferences", requireAuth, async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    let preferences;
    try { preferences = normalizeHomePreferences(req.body); }
    catch (error) { return res.status(400).json({ message: error.message }); }
    try { return res.json({ preferences: await homePreferencesStore.save(req.auth.session.user.id, preferences) }); }
    catch (error) { return next(error); }
  });

  app.get("/api/auth/me/todo-preferences", requireAuth, requireMenuAccess("personal-todo"), async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try { return res.json({ preferences: await todoPreferencesStore.get(req.auth.session.user.id) }); }
    catch (error) { return next(error); }
  });

  app.put("/api/auth/me/todo-preferences", requireAuth, requireMenuAccess("personal-todo"), async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    let preferences;
    try { preferences = normalizeTodoPreferences(req.body); }
    catch (error) { return res.status(400).json({ message: error.message }); }
    try { return res.json({ preferences: await todoPreferencesStore.save(req.auth.session.user.id, preferences) }); }
    catch (error) { return next(error); }
  });

  app.get("/api/auth/me/work-preferences", requireAuth, async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
      return res.json({ preferences: await workPreferencesStore.get(req.auth.session.user.id) });
    } catch (error) { return next(error); }
  });

  app.put("/api/auth/me/work-preferences", requireAuth, async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    let preferences;
    try { preferences = normalizeWorkPreferences(req.body); }
    catch (error) { return res.status(400).json({ message: error.message, field: error.field }); }
    try {
      const saved = await workPreferencesStore.save(req.auth.session.user.id, preferences);
      if (!saved) return res.status(409).json({ message: "设置已在其他浏览器或设备更新，请重新同步后再修改。" });
      return res.json({ preferences: saved });
    } catch (error) { return next(error); }
  });

  app.put("/api/auth/me/time-events", requireAuth, async (req, res, next) => {
    try {
      const { event1Date, event1Title, event2Date, event2Title } = req.body;
      const user = req.auth.session.user;

      const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
      if (event1Date && !dateRegex.test(event1Date)) {
        return res.status(400).json({ error: "时间1格式必须为 YYYY-MM-DD" });
      }
      if (event2Date && !dateRegex.test(event2Date)) {
        return res.status(400).json({ error: "时间2格式必须为 YYYY-MM-DD" });
      }

      const updatedUser = await userService.updateUser(user.id, {
        displayName: user.displayName,
        role: user.role,
        status: user.status,
        event1Date: event1Date || null,
        event1Title: event1Title !== undefined ? (event1Title ? String(event1Title).trim().slice(0, 64) : null) : user.event1Title,
        event2Date: event2Date || null,
        event2Title: event2Title !== undefined ? (event2Title ? String(event2Title).trim().slice(0, 64) : null) : user.event2Title
      });

      req.auth.session.user = updatedUser;

      return res.json({
        success: true,
        user: updatedUser
      });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/auth/me/weather-coords", requireAuth, async (req, res, next) => {
    try {
      const { latitude, longitude, cityName, admin1, country } = req.body;
      const user = req.auth.session.user;

      if (latitude !== undefined && latitude !== null) {
        const latVal = parseFloat(latitude);
        if (isNaN(latVal) || latVal < -90 || latVal > 90) {
          return res.status(400).json({ error: "纬度不合法，必须在 -90 到 90 之间" });
        }
      }

      if (longitude !== undefined && longitude !== null) {
        const lonVal = parseFloat(longitude);
        if (isNaN(lonVal) || lonVal < -180 || lonVal > 180) {
          return res.status(400).json({ error: "经度不合法，必须在 -180 到 180 之间" });
        }
      }

      const updatedUser = await userService.updateUser(user.id, {
        displayName: user.displayName,
        role: user.role,
        status: user.status,
        weatherLat: latitude !== undefined ? (latitude !== null ? parseFloat(latitude) : null) : user.weatherLat,
        weatherLng: longitude !== undefined ? (longitude !== null ? parseFloat(longitude) : null) : user.weatherLng,
        weatherCityName: cityName !== undefined ? cityName : user.weatherCityName,
        weatherAdmin1: admin1 !== undefined ? admin1 : user.weatherAdmin1,
        weatherCountry: country !== undefined ? country : user.weatherCountry
      });

      req.auth.session.user = updatedUser;

      return res.json({
        success: true,
        user: updatedUser
      });
    } catch (error) {
      return next(error);
    }
  });


  app.get("/api/menus", requireAuth, async (_req, res, next) => {
    try {
      const items = await roleService.listMenus();
      return res.json(items);
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/desktop-apps", requireAuth, requireLocalDesktopControl, requireMenuAccess("home"), async (req, res, next) => {
    try {
      return res.json({ items: await desktopAppService.list(req.auth.session.user.id) });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/codex-quota", requireAuth, requireLocalDesktopControl, requireMenuAccess("home"), async (_req, res, next) => {
    try {
      return res.json(await codexQuotaService.getQuota());
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/desktop-apps", requireAuth, requireLocalDesktopControl, requireMenuAccess("home"), async (req, res, next) => {
    try {
      const item = await desktopAppService.create(req.auth.session.user.id, req.body);
      return res.status(201).json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/desktop-apps/:id", requireAuth, requireLocalDesktopControl, requireMenuAccess("home"), async (req, res, next) => {
    try {
      const item = await desktopAppService.update(req.auth.session.user.id, req.params.id, req.body);
      return res.json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/desktop-apps/:id", requireAuth, requireLocalDesktopControl, requireMenuAccess("home"), async (req, res, next) => {
    try {
      const removed = await desktopAppService.remove(req.auth.session.user.id, req.params.id);
      if (!removed) return res.status(404).json({ message: "应用配置不存在。" });
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/desktop-apps/:id/launch", requireAuth, requireLocalDesktopControl, requireMenuAccess("home"), async (req, res, next) => {
    try {
      const item = await desktopAppService.launch(req.auth.session.user.id, req.params.id);
      console.info(`[desktop-app] ${req.auth.session.user.username} launched ${item.id}`);
      return res.json({ success: true, item });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/menus/:key", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      const item = await roleService.updateMenu(req.params.key, req.body);
      if (!item) {
        return res.status(404).json({ error: "菜单不存在。" });
      }
      return res.json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/menus", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      const item = await roleService.createMenu(req.body);
      return res.status(201).json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/menus/:key", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      await roleService.deleteMenu(req.params.key);
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/minesweeper", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const userId = req.auth.session.user.id;
      const [progress, personalBests] = await Promise.all([
        minesweeperStore.listProgress(userId),
        minesweeperStore.listPersonalBests(userId)
      ]);
      const canViewLeaderboard = await roleService.userCanAccessMenu(
        req.auth.session.user,
        GAME_LEADERBOARD_PERMISSION_KEY
      );
      return res.json({
        presets: MINESWEEPER_DIFFICULTIES.map((key) => ({ ...MINESWEEPER_PRESETS[key] })),
        progress: progress.map(toPublicMinesweeperGame),
        personalBests,
        canViewLeaderboard
      });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/minesweeper/games", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const difficulty = normalizeMinesweeperDifficulty(req.body?.difficulty);
      const firstIndex = req.body?.firstIndex;
      if (typeof firstIndex !== "number" || !Number.isSafeInteger(firstIndex)) {
        return res.status(400).json({ message: "首次翻开的格子不正确。" });
      }
      const game = createMinesweeperGame(difficulty, firstIndex);
      const item = await minesweeperStore.createGame(req.auth.session.user.id, game);
      return res.status(201).json({ item: toPublicMinesweeperGame(item) });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/minesweeper/games/:gameId", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const userId = req.auth.session.user.id;
      const gameId = normalizeMinesweeperGameId(req.params.gameId);
      const current = await minesweeperStore.getGame(userId, gameId);
      if (!current) {
        const existing = await minesweeperStore.getScoreByGame(userId, gameId);
        if (!existing) return res.status(404).json({ message: "扫雷进度不存在。" });
        return res.json({
          item: null,
          completed: true,
          duplicate: true,
          score: existing,
          personalBests: await minesweeperStore.listPersonalBests(userId)
        });
      }
      const action = normalizeMinesweeperAction(current, req.body);
      const result = await minesweeperStore.applyAction(userId, gameId, action);
      const personalBests = result.completed
        ? await minesweeperStore.listPersonalBests(userId)
        : undefined;
      return res.json({
        item: toPublicMinesweeperGame(result.game),
        completed: result.completed,
        duplicate: result.duplicate,
        score: result.score,
        personalBests
      });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/minesweeper/games/:gameId", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const gameId = normalizeMinesweeperGameId(req.params.gameId);
      const revision = normalizeMinesweeperRevision(req.query.revision);
      const removed = await minesweeperStore.removeGame(req.auth.session.user.id, gameId, revision);
      if (!removed) return res.status(404).json({ message: "扫雷进度不存在。" });
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.get(
    "/api/minesweeper/leaderboard",
    requireAuth,
    requireMenuAccess(GAME_PERMISSION_KEY),
    requireMenuAccess(GAME_LEADERBOARD_PERMISSION_KEY),
    async (req, res, next) => {
      try {
        const difficulty = normalizeMinesweeperDifficulty(req.query.difficulty || "beginner");
        const limit = parsePositiveIntParam(req.query.limit, 20, 100);
        if (limit === null) return res.status(400).json({ message: "排行榜数量必须为正整数。" });
        const scores = await minesweeperStore.listLeaderboard(difficulty, 100);
        const userEntries = await Promise.all(scores.map(async (score) => {
          const user = await userStore.findById(score.userId);
          return user?.status === "active" ? { score, user } : null;
        }));
        let lastDuration = null;
        let lastRank = 0;
        const items = userEntries.filter(Boolean).map(({ score, user }, index) => {
          const rank = score.durationMs === lastDuration ? lastRank : index + 1;
          lastDuration = score.durationMs;
          lastRank = rank;
          return {
            rank,
            displayName: user.displayName || "匿名玩家",
            durationMs: score.durationMs,
            isCurrentUser: score.userId === req.auth.session.user.id
          };
        }).slice(0, limit);
        return res.json({ difficulty, items });
      } catch (error) {
        return next(error);
      }
    }
  );

  app.get("/api/reaction-test", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const userId = req.auth.session.user.id;
      const [best, recentAttempts] = await Promise.all([
        reactionTestStore.getPersonalBest(userId),
        reactionTestStore.listRecentAttempts(userId, REACTION_RECENT_LIMIT)
      ]);
      const canViewLeaderboard = await roleService.userCanAccessMenu(
        req.auth.session.user,
        GAME_LEADERBOARD_PERMISSION_KEY
      );
      return res.json({ best, recentAttempts, canViewLeaderboard });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/reaction-test/attempts", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      let reactionMs;
      try {
        reactionMs = normalizeReactionMs(req.body?.reactionMs);
      } catch {
        return res.status(400).json({ message: "反应时间数值不正确。" });
      }
      const { attempt, best } = await reactionTestStore.recordAttempt(
        req.auth.session.user.id,
        reactionMs
      );
      return res.status(201).json({ attempt, best });
    } catch (error) {
      return next(error);
    }
  });

  app.get(
    "/api/reaction-test/leaderboard",
    requireAuth,
    requireMenuAccess(GAME_PERMISSION_KEY),
    requireMenuAccess(GAME_LEADERBOARD_PERMISSION_KEY),
    async (req, res, next) => {
      try {
        const limit = parsePositiveIntParam(req.query.limit, 20, 100);
        if (limit === null) return res.status(400).json({ message: "排行榜数量必须为正整数。" });
        const scores = await reactionTestStore.listLeaderboard(100);
        const userEntries = await Promise.all(scores.map(async (score) => {
          const user = await userStore.findById(score.userId);
          return user?.status === "active" ? { score, user } : null;
        }));
        let lastMs = null;
        let lastRank = 0;
        const items = userEntries.filter(Boolean).map(({ score, user }, index) => {
          const rank = score.reactionMs === lastMs ? lastRank : index + 1;
          lastMs = score.reactionMs;
          lastRank = rank;
          return {
            rank,
            displayName: user.displayName || "匿名玩家",
            reactionMs: score.reactionMs,
            isCurrentUser: score.userId === req.auth.session.user.id
          };
        }).slice(0, limit);
        return res.json({ items });
      } catch (error) {
        return next(error);
      }
    }
  );

  app.get("/api/2048", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const userId = req.auth.session.user.id;
      const [progress, personalBests] = await Promise.all([
        game2048Store.listProgress(userId),
        game2048Store.listPersonalBests(userId)
      ]);
      const canViewLeaderboard = await roleService.userCanAccessMenu(
        req.auth.session.user,
        GAME_LEADERBOARD_PERMISSION_KEY
      );
      return res.json({
        presets: GAME_2048_DIFFICULTIES.map((key) => ({ ...GAME_2048_PRESETS[key] })),
        progress: progress.map(toPublicGame2048),
        personalBests,
        canViewLeaderboard
      });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/2048/games", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const difficulty = normalizeGame2048Difficulty(req.body?.difficulty);
      const game = createGame2048(difficulty);
      const item = await game2048Store.createGame(req.auth.session.user.id, game);
      return res.status(201).json({ item: toPublicGame2048(item) });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/2048/games/:gameId", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const userId = req.auth.session.user.id;
      const gameId = normalizeGame2048GameId(req.params.gameId);
      const current = await game2048Store.getGame(userId, gameId);
      if (!current) {
        const existing = await game2048Store.getScoreByGame(userId, gameId);
        if (!existing) return res.status(404).json({ message: "2048进度不存在。" });
        return res.json({
          item: null,
          moved: false,
          completed: true,
          duplicate: true,
          score: existing,
          personalBests: await game2048Store.listPersonalBests(userId)
        });
      }
      const action = normalizeGame2048Action(current, req.body);
      const result = await game2048Store.applyAction(userId, gameId, action);
      const personalBests = result.completed
        ? await game2048Store.listPersonalBests(userId)
        : undefined;
      return res.json({
        item: toPublicGame2048(result.game),
        moved: result.moved,
        completed: result.completed,
        duplicate: result.duplicate,
        score: result.score,
        personalBests
      });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/2048/games/:gameId", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const gameId = normalizeGame2048GameId(req.params.gameId);
      const revision = normalizeMinesweeperRevision(req.query.revision);
      const removed = await game2048Store.removeGame(req.auth.session.user.id, gameId, revision);
      if (!removed) return res.status(404).json({ message: "2048进度不存在。" });
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.get(
    "/api/2048/leaderboard",
    requireAuth,
    requireMenuAccess(GAME_PERMISSION_KEY),
    requireMenuAccess(GAME_LEADERBOARD_PERMISSION_KEY),
    async (req, res, next) => {
      try {
        const difficulty = normalizeGame2048Difficulty(req.query.difficulty || "classic");
        const limit = parsePositiveIntParam(req.query.limit, 20, 100);
        if (limit === null) return res.status(400).json({ message: "排行榜数量必须为正整数。" });
        const scores = await game2048Store.listLeaderboard(difficulty, 100);
        const userEntries = await Promise.all(scores.map(async (score) => {
          const user = await userStore.findById(score.userId);
          return user?.status === "active" ? { score, user } : null;
        }));
        let lastScore = null;
        let lastRank = 0;
        const items = userEntries.filter(Boolean).map(({ score, user }, index) => {
          const rank = score.score === lastScore ? lastRank : index + 1;
          lastScore = score.score;
          lastRank = rank;
          return {
            rank,
            displayName: user.displayName || "匿名玩家",
            score: score.score,
            bestTile: score.bestTile,
            isCurrentUser: score.userId === req.auth.session.user.id
          };
        }).slice(0, limit);
        return res.json({ difficulty, items });
      } catch (error) {
        return next(error);
      }
    }
  );

  app.get("/api/sliding-puzzle", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const userId = req.auth.session.user.id;
      const [progress, personalBests] = await Promise.all([
        slidingPuzzleStore.listProgress(userId),
        slidingPuzzleStore.listPersonalBests(userId)
      ]);
      const canViewLeaderboard = await roleService.userCanAccessMenu(
        req.auth.session.user,
        GAME_LEADERBOARD_PERMISSION_KEY
      );
      return res.json({
        presets: SLIDING_PUZZLE_DIFFICULTIES.map((key) => ({ ...SLIDING_PUZZLE_PRESETS[key] })),
        progress: progress.map(toPublicSlidingPuzzle),
        personalBests,
        canViewLeaderboard
      });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/sliding-puzzle/games", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const difficulty = normalizeSlidingPuzzleDifficulty(req.body?.difficulty);
      const game = createSlidingPuzzle(difficulty);
      const item = await slidingPuzzleStore.createGame(req.auth.session.user.id, game);
      return res.status(201).json({ item: toPublicSlidingPuzzle(item) });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/sliding-puzzle/games/:gameId", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const userId = req.auth.session.user.id;
      const gameId = normalizeSlidingPuzzleGameId(req.params.gameId);
      const current = await slidingPuzzleStore.getGame(userId, gameId);
      if (!current) {
        const existing = await slidingPuzzleStore.getScoreByGame(userId, gameId);
        if (!existing) return res.status(404).json({ message: "华容道进度不存在。" });
        return res.json({
          item: null,
          moved: false,
          completed: true,
          duplicate: true,
          score: existing,
          personalBests: await slidingPuzzleStore.listPersonalBests(userId)
        });
      }
      const action = normalizeSlidingPuzzleAction(current, req.body);
      const result = await slidingPuzzleStore.applyAction(userId, gameId, action);
      const personalBests = result.completed
        ? await slidingPuzzleStore.listPersonalBests(userId)
        : undefined;
      return res.json({
        item: toPublicSlidingPuzzle(result.game),
        moved: result.moved,
        completed: result.completed,
        duplicate: result.duplicate,
        score: result.score,
        personalBests
      });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/sliding-puzzle/games/:gameId", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const gameId = normalizeSlidingPuzzleGameId(req.params.gameId);
      const revision = normalizeMinesweeperRevision(req.query.revision);
      const removed = await slidingPuzzleStore.removeGame(req.auth.session.user.id, gameId, revision);
      if (!removed) return res.status(404).json({ message: "华容道进度不存在。" });
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.get(
    "/api/sliding-puzzle/leaderboard",
    requireAuth,
    requireMenuAccess(GAME_PERMISSION_KEY),
    requireMenuAccess(GAME_LEADERBOARD_PERMISSION_KEY),
    async (req, res, next) => {
      try {
        const difficulty = normalizeSlidingPuzzleDifficulty(req.query.difficulty || "classic");
        const limit = parsePositiveIntParam(req.query.limit, 20, 100);
        if (limit === null) return res.status(400).json({ message: "排行榜数量必须为正整数。" });
        const scores = await slidingPuzzleStore.listLeaderboard(difficulty, 100);
        const userEntries = await Promise.all(scores.map(async (score) => {
          const user = await userStore.findById(score.userId);
          return user?.status === "active" ? { score, user } : null;
        }));
        let lastKey = null;
        let lastRank = 0;
        const items = userEntries.filter(Boolean).map(({ score, user }, index) => {
          const rankKey = `${score.moves}:${score.durationMs}`;
          const rank = rankKey === lastKey ? lastRank : index + 1;
          lastKey = rankKey;
          lastRank = rank;
          return {
            rank,
            displayName: user.displayName || "匿名玩家",
            moves: score.moves,
            durationMs: score.durationMs,
            isCurrentUser: score.userId === req.auth.session.user.id
          };
        }).slice(0, limit);
        return res.json({ difficulty, items });
      } catch (error) {
        return next(error);
      }
    }
  );

  app.get("/api/memory-match", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const userId = req.auth.session.user.id;
      const [progress, personalBests] = await Promise.all([
        memoryMatchStore.listProgress(userId),
        memoryMatchStore.listPersonalBests(userId)
      ]);
      const canViewLeaderboard = await roleService.userCanAccessMenu(
        req.auth.session.user,
        GAME_LEADERBOARD_PERMISSION_KEY
      );
      return res.json({
        presets: MEMORY_MATCH_DIFFICULTIES.map((key) => ({ ...MEMORY_MATCH_PRESETS[key] })),
        progress: progress.map(toPublicMemoryMatch),
        personalBests,
        canViewLeaderboard
      });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/memory-match/games", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const difficulty = normalizeMemoryMatchDifficulty(req.body?.difficulty);
      const game = createMemoryMatch(difficulty);
      const item = await memoryMatchStore.createGame(req.auth.session.user.id, game);
      return res.status(201).json({ item: toPublicMemoryMatch(item) });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/memory-match/games/:gameId", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const userId = req.auth.session.user.id;
      const gameId = normalizeMemoryMatchGameId(req.params.gameId);
      const current = await memoryMatchStore.getGame(userId, gameId);
      if (!current) {
        const existing = await memoryMatchStore.getScoreByGame(userId, gameId);
        if (!existing) return res.status(404).json({ message: "记忆翻牌进度不存在。" });
        return res.json({
          item: null,
          moved: false,
          completed: true,
          duplicate: true,
          score: existing,
          personalBests: await memoryMatchStore.listPersonalBests(userId)
        });
      }
      const action = normalizeMemoryMatchAction(current, req.body);
      const result = await memoryMatchStore.applyAction(userId, gameId, action);
      const personalBests = result.completed
        ? await memoryMatchStore.listPersonalBests(userId)
        : undefined;
      return res.json({
        item: toPublicMemoryMatch(result.game),
        moved: result.moved,
        completed: result.completed,
        duplicate: result.duplicate,
        score: result.score,
        personalBests
      });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/memory-match/games/:gameId", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const gameId = normalizeMemoryMatchGameId(req.params.gameId);
      const revision = normalizeMinesweeperRevision(req.query.revision);
      const removed = await memoryMatchStore.removeGame(req.auth.session.user.id, gameId, revision);
      if (!removed) return res.status(404).json({ message: "记忆翻牌进度不存在。" });
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.get(
    "/api/memory-match/leaderboard",
    requireAuth,
    requireMenuAccess(GAME_PERMISSION_KEY),
    requireMenuAccess(GAME_LEADERBOARD_PERMISSION_KEY),
    async (req, res, next) => {
      try {
        const difficulty = normalizeMemoryMatchDifficulty(req.query.difficulty || "classic");
        const limit = parsePositiveIntParam(req.query.limit, 20, 100);
        if (limit === null) return res.status(400).json({ message: "排行榜数量必须为正整数。" });
        const scores = await memoryMatchStore.listLeaderboard(difficulty, 100);
        const userEntries = await Promise.all(scores.map(async (score) => {
          const user = await userStore.findById(score.userId);
          return user?.status === "active" ? { score, user } : null;
        }));
        let lastKey = null;
        let lastRank = 0;
        const items = userEntries.filter(Boolean).map(({ score, user }, index) => {
          const rankKey = `${score.moves}:${score.durationMs}`;
          const rank = rankKey === lastKey ? lastRank : index + 1;
          lastKey = rankKey;
          lastRank = rank;
          return {
            rank,
            displayName: user.displayName || "匿名玩家",
            moves: score.moves,
            durationMs: score.durationMs,
            isCurrentUser: score.userId === req.auth.session.user.id
          };
        }).slice(0, limit);
        return res.json({ difficulty, items });
      } catch (error) {
        return next(error);
      }
    }
  );

  app.get("/api/lights-out", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const userId = req.auth.session.user.id;
      const [progress, personalBests] = await Promise.all([
        lightsOutStore.listProgress(userId),
        lightsOutStore.listPersonalBests(userId)
      ]);
      const canViewLeaderboard = await roleService.userCanAccessMenu(
        req.auth.session.user,
        GAME_LEADERBOARD_PERMISSION_KEY
      );
      return res.json({
        presets: LIGHTS_OUT_DIFFICULTIES.map((key) => ({ ...LIGHTS_OUT_PRESETS[key] })),
        progress: progress.map(toPublicLightsOut),
        personalBests,
        canViewLeaderboard
      });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/lights-out/games", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const difficulty = normalizeLightsOutDifficulty(req.body?.difficulty);
      const game = createLightsOut(difficulty);
      const item = await lightsOutStore.createGame(req.auth.session.user.id, game);
      return res.status(201).json({ item: toPublicLightsOut(item) });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/lights-out/games/:gameId", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const userId = req.auth.session.user.id;
      const gameId = normalizeLightsOutGameId(req.params.gameId);
      const current = await lightsOutStore.getGame(userId, gameId);
      if (!current) {
        const existing = await lightsOutStore.getScoreByGame(userId, gameId);
        if (!existing) return res.status(404).json({ message: "点灯进度不存在。" });
        return res.json({
          item: null,
          moved: false,
          completed: true,
          duplicate: true,
          score: existing,
          personalBests: await lightsOutStore.listPersonalBests(userId)
        });
      }
      const action = normalizeLightsOutAction(current, req.body);
      const result = await lightsOutStore.applyAction(userId, gameId, action);
      const personalBests = result.completed
        ? await lightsOutStore.listPersonalBests(userId)
        : undefined;
      return res.json({
        item: toPublicLightsOut(result.game),
        moved: result.moved,
        completed: result.completed,
        duplicate: result.duplicate,
        score: result.score,
        personalBests
      });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/lights-out/games/:gameId", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const gameId = normalizeLightsOutGameId(req.params.gameId);
      const revision = normalizeMinesweeperRevision(req.query.revision);
      const removed = await lightsOutStore.removeGame(req.auth.session.user.id, gameId, revision);
      if (!removed) return res.status(404).json({ message: "点灯进度不存在。" });
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.get(
    "/api/lights-out/leaderboard",
    requireAuth,
    requireMenuAccess(GAME_PERMISSION_KEY),
    requireMenuAccess(GAME_LEADERBOARD_PERMISSION_KEY),
    async (req, res, next) => {
      try {
        const difficulty = normalizeLightsOutDifficulty(req.query.difficulty || "classic");
        const limit = parsePositiveIntParam(req.query.limit, 20, 100);
        if (limit === null) return res.status(400).json({ message: "排行榜数量必须为正整数。" });
        const scores = await lightsOutStore.listLeaderboard(difficulty, 100);
        const userEntries = await Promise.all(scores.map(async (score) => {
          const user = await userStore.findById(score.userId);
          return user?.status === "active" ? { score, user } : null;
        }));
        let lastKey = null;
        let lastRank = 0;
        const items = userEntries.filter(Boolean).map(({ score, user }, index) => {
          const rankKey = `${score.moves}:${score.durationMs}`;
          const rank = rankKey === lastKey ? lastRank : index + 1;
          lastKey = rankKey;
          lastRank = rank;
          return {
            rank,
            displayName: user.displayName || "匿名玩家",
            moves: score.moves,
            durationMs: score.durationMs,
            isCurrentUser: score.userId === req.auth.session.user.id
          };
        }).slice(0, limit);
        return res.json({ difficulty, items });
      } catch (error) {
        return next(error);
      }
    }
  );

  app.get("/api/tetris", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const userId = req.auth.session.user.id;
      const [progress, personalBests] = await Promise.all([
        tetrisStore.listProgress(userId),
        tetrisStore.listPersonalBests(userId)
      ]);
      const canViewLeaderboard = await roleService.userCanAccessMenu(
        req.auth.session.user,
        GAME_LEADERBOARD_PERMISSION_KEY
      );
      return res.json({
        presets: TETRIS_DIFFICULTIES.map((key) => ({ ...TETRIS_PRESETS[key] })),
        progress: progress.map(toPublicTetris),
        personalBests,
        canViewLeaderboard
      });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/tetris/games", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const difficulty = normalizeTetrisDifficulty(req.body?.difficulty);
      const game = createTetris(difficulty);
      const item = await tetrisStore.createGame(req.auth.session.user.id, game);
      return res.status(201).json({ item: toPublicTetris(item) });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/tetris/games/:gameId", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const userId = req.auth.session.user.id;
      const gameId = normalizeTetrisGameId(req.params.gameId);
      const current = await tetrisStore.getGame(userId, gameId);
      if (!current) {
        const existing = await tetrisStore.getScoreByGame(userId, gameId);
        if (!existing) return res.status(404).json({ message: "俄罗斯方块进度不存在。" });
        return res.json({
          item: null,
          moved: false,
          completed: true,
          duplicate: true,
          score: existing,
          personalBests: await tetrisStore.listPersonalBests(userId)
        });
      }
      const action = normalizeTetrisAction(current, req.body);
      const result = await tetrisStore.applyAction(userId, gameId, action);
      const personalBests = result.completed
        ? await tetrisStore.listPersonalBests(userId)
        : undefined;
      return res.json({
        item: toPublicTetris(result.game),
        moved: result.moved,
        completed: result.completed,
        duplicate: result.duplicate,
        score: result.score,
        personalBests
      });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/tetris/games/:gameId", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const gameId = normalizeTetrisGameId(req.params.gameId);
      const revision = normalizeMinesweeperRevision(req.query.revision);
      const removed = await tetrisStore.removeGame(req.auth.session.user.id, gameId, revision);
      if (!removed) return res.status(404).json({ message: "俄罗斯方块进度不存在。" });
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.get(
    "/api/tetris/leaderboard",
    requireAuth,
    requireMenuAccess(GAME_PERMISSION_KEY),
    requireMenuAccess(GAME_LEADERBOARD_PERMISSION_KEY),
    async (req, res, next) => {
      try {
        const difficulty = normalizeTetrisDifficulty(req.query.difficulty || "classic");
        const limit = parsePositiveIntParam(req.query.limit, 20, 100);
        if (limit === null) return res.status(400).json({ message: "排行榜数量必须为正整数。" });
        const scores = await tetrisStore.listLeaderboard(difficulty, 100);
        const userEntries = await Promise.all(scores.map(async (score) => {
          const user = await userStore.findById(score.userId);
          return user?.status === "active" ? { score, user } : null;
        }));
        let lastScore = null;
        let lastRank = 0;
        const items = userEntries.filter(Boolean).map(({ score, user }, index) => {
          const rank = score.score === lastScore ? lastRank : index + 1;
          lastScore = score.score;
          lastRank = rank;
          return {
            rank,
            displayName: user.displayName || "匿名玩家",
            score: score.score,
            lines: score.lines,
            isCurrentUser: score.userId === req.auth.session.user.id
          };
        }).slice(0, limit);
        return res.json({ difficulty, items });
      } catch (error) {
        return next(error);
      }
    }
  );

  app.get("/api/sudoku", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const userId = req.auth.session.user.id;
      const [progress, personalBests] = await Promise.all([
        sudokuStore.listProgress(userId),
        sudokuStore.listPersonalBests(userId)
      ]);
      const canViewLeaderboard = await roleService.userCanAccessMenu(
        req.auth.session.user,
        GAME_LEADERBOARD_PERMISSION_KEY
      );
      return res.json({
        presets: SUDOKU_DIFFICULTIES.map((key) => ({ ...SUDOKU_PRESETS[key] })),
        progress: progress.map(toPublicSudoku),
        personalBests,
        canViewLeaderboard
      });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/sudoku/games", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const difficulty = normalizeSudokuDifficulty(req.body?.difficulty);
      const game = createSudoku(difficulty);
      const item = await sudokuStore.createGame(req.auth.session.user.id, game);
      return res.status(201).json({ item: toPublicSudoku(item) });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/sudoku/games/:gameId", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const userId = req.auth.session.user.id;
      const gameId = normalizeSudokuGameId(req.params.gameId);
      const current = await sudokuStore.getGame(userId, gameId);
      if (!current) {
        const existing = await sudokuStore.getScoreByGame(userId, gameId);
        if (!existing) return res.status(404).json({ message: "数独进度不存在。" });
        return res.json({
          item: null,
          moved: false,
          completed: true,
          duplicate: true,
          score: existing,
          personalBests: await sudokuStore.listPersonalBests(userId)
        });
      }
      const action = normalizeSudokuAction(current, req.body);
      const result = await sudokuStore.applyAction(userId, gameId, action);
      const personalBests = result.completed
        ? await sudokuStore.listPersonalBests(userId)
        : undefined;
      return res.json({
        item: toPublicSudoku(result.game),
        moved: result.moved,
        completed: result.completed,
        duplicate: result.duplicate,
        score: result.score,
        personalBests
      });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/sudoku/games/:gameId", requireAuth, requireMenuAccess(GAME_PERMISSION_KEY), async (req, res, next) => {
    try {
      const gameId = normalizeSudokuGameId(req.params.gameId);
      const revision = normalizeMinesweeperRevision(req.query.revision);
      const removed = await sudokuStore.removeGame(req.auth.session.user.id, gameId, revision);
      if (!removed) return res.status(404).json({ message: "数独进度不存在。" });
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.get(
    "/api/sudoku/leaderboard",
    requireAuth,
    requireMenuAccess(GAME_PERMISSION_KEY),
    requireMenuAccess(GAME_LEADERBOARD_PERMISSION_KEY),
    async (req, res, next) => {
      try {
        const difficulty = normalizeSudokuDifficulty(req.query.difficulty || "classic");
        const limit = parsePositiveIntParam(req.query.limit, 20, 100);
        if (limit === null) return res.status(400).json({ message: "排行榜数量必须为正整数。" });
        const scores = await sudokuStore.listLeaderboard(difficulty, 100);
        const userEntries = await Promise.all(scores.map(async (score) => {
          const user = await userStore.findById(score.userId);
          return user?.status === "active" ? { score, user } : null;
        }));
        let lastKey = null;
        let lastRank = 0;
        const items = userEntries.filter(Boolean).map(({ score, user }, index) => {
          const rankKey = `${score.durationMs}:${score.moves}`;
          const rank = rankKey === lastKey ? lastRank : index + 1;
          lastKey = rankKey;
          lastRank = rank;
          return {
            rank,
            displayName: user.displayName || "匿名玩家",
            durationMs: score.durationMs,
            moves: score.moves,
            isCurrentUser: score.userId === req.auth.session.user.id
          };
        }).slice(0, limit);
        return res.json({ difficulty, items });
      } catch (error) {
        return next(error);
      }
    }
  );

  app.get("/api/dev-guide/command-library", requireAuth, requireMenuAccess("dev-guide"), async (req, res, next) => {
    try {
      return res.json({ categories: await commandLibraryStore.list(req.auth.session.user.id) });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/dev-guide/command-categories", requireAuth, requireMenuAccess("dev-guide"), async (req, res, next) => {
    try {
      const item = await commandLibraryStore.createCategory(
        req.auth.session.user.id,
        normalizeCommandCategoryInput(req.body)
      );
      return res.status(201).json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/dev-guide/command-categories/reorder", requireAuth, requireMenuAccess("dev-guide"), async (req, res, next) => {
    try {
      const categories = await commandLibraryStore.reorderCategories(
        req.auth.session.user.id,
        normalizeCommandLibraryOrder(req.body?.categoryIds, "分类")
      );
      return res.json({ categories });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/dev-guide/command-categories/:id", requireAuth, requireMenuAccess("dev-guide"), async (req, res, next) => {
    try {
      const item = await commandLibraryStore.updateCategory(
        req.auth.session.user.id,
        parseCommandLibraryId(req.params.id, "分类"),
        normalizeCommandCategoryInput(req.body)
      );
      if (!item) return res.status(404).json({ message: "分类不存在。" });
      return res.json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/dev-guide/command-categories/:id", requireAuth, requireMenuAccess("dev-guide"), async (req, res, next) => {
    try {
      const removed = await commandLibraryStore.deleteCategory(
        req.auth.session.user.id,
        parseCommandLibraryId(req.params.id, "分类")
      );
      if (!removed) return res.status(404).json({ message: "分类不存在。" });
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/dev-guide/commands", requireAuth, requireMenuAccess("dev-guide"), async (req, res, next) => {
    try {
      const item = await commandLibraryStore.createCommand(
        req.auth.session.user.id,
        normalizeCommandInput(req.body)
      );
      return res.status(201).json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/dev-guide/commands/reorder", requireAuth, requireMenuAccess("dev-guide"), async (req, res, next) => {
    try {
      const categoryId = parseCommandLibraryId(req.body?.categoryId, "分类");
      const categories = await commandLibraryStore.reorderCommands(
        req.auth.session.user.id,
        categoryId,
        normalizeCommandLibraryOrder(req.body?.commandIds, "命令")
      );
      return res.json({ categories });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/dev-guide/commands/:id", requireAuth, requireMenuAccess("dev-guide"), async (req, res, next) => {
    try {
      const item = await commandLibraryStore.updateCommand(
        req.auth.session.user.id,
        parseCommandLibraryId(req.params.id, "命令"),
        normalizeCommandInput(req.body)
      );
      if (!item) return res.status(404).json({ message: "命令不存在。" });
      return res.json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/dev-guide/commands/:id", requireAuth, requireMenuAccess("dev-guide"), async (req, res, next) => {
    try {
      const removed = await commandLibraryStore.deleteCommand(
        req.auth.session.user.id,
        parseCommandLibraryId(req.params.id, "命令")
      );
      if (!removed) return res.status(404).json({ message: "命令不存在。" });
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/roles", requireAuth, requireSuperAdmin, async (_req, res, next) => {
    try {
      const result = await roleService.listRoles();
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/settings/theme", async (_req, res, next) => {
    try {
      return res.json(await roleService.getGlobalThemeSettings());
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/settings/theme", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      return res.json(await roleService.updateGlobalThemeSettings(req.body));
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/settings/sidebar-pet", requireAuth, requireSuperAdmin, async (_req, res, next) => {
    try {
      return res.json(await roleService.getGlobalSidebarPetSettings());
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/settings/sidebar-pet", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      return res.json(await roleService.updateGlobalSidebarPetSettings(req.body));
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/settings/codex-quota", requireAuth, requireSuperAdmin, async (_req, res, next) => {
    try {
      return res.json(await roleService.getGlobalCodexQuotaSettings());
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/settings/codex-quota", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      return res.json(await roleService.updateGlobalCodexQuotaSettings(req.body));
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/roles", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      const item = await roleService.createRole(req.body);
      return res.status(201).json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/roles/:key/menu-permissions", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      const item = await roleService.setRoleMenuPermissions(
        req.params.key,
        req.body?.menuKeys,
        req.body?.menuLayout
      );
      return res.json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/roles/:key", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      const item = await roleService.updateRole(req.params.key, req.body);
      return res.json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/roles/:key", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      const item = await roleService.disableRole(req.params.key);
      return res.json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/auth/logout", requireAuth, async (req, res, next) => {
    try {
      await sessionService.logout(req.auth.token);
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  // 登录日志查询（仅超级管理员）
  app.get("/api/auth/login-logs", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      const result = await loginLogStore.list(normalizeLoginLogFilters(req.query));
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  // 在线用户列表（按用户聚合活跃会话，仅超级管理员）
  app.get("/api/auth/online-users", requireAuth, requireSuperAdmin, async (_req, res, next) => {
    try {
      const sessions = await sessionService.listActiveSessions();
      const usersById = new Map();

      for (const session of sessions) {
        const existing = usersById.get(session.userId);
        if (!existing) {
          usersById.set(session.userId, {
            userId: session.userId,
            username: session.username,
            displayName: session.displayName,
            role: session.role,
            sessionCount: 1,
            ipAddress: session.ipAddress,
            loginAt: session.createdAt,
            lastActiveAt: session.lastActiveAt,
            expiresAt: session.expiresAt
          });
          continue;
        }

        existing.sessionCount += 1;
        if (session.createdAt < existing.loginAt) {
          existing.loginAt = session.createdAt;
          existing.ipAddress = session.ipAddress;
        }
        if (session.lastActiveAt > existing.lastActiveAt) {
          existing.lastActiveAt = session.lastActiveAt;
        }
        if (session.expiresAt > existing.expiresAt) {
          existing.expiresAt = session.expiresAt;
        }
      }

      const items = [...usersById.values()].sort(
        (left, right) => right.lastActiveAt - left.lastActiveAt
      );

      return res.json({
        items,
        onlineUserCount: items.length,
        totalSessions: sessions.length,
        serverTime: new Date().toISOString()
      });
    } catch (error) {
      return next(error);
    }
  });

  // 强制下线指定用户（撤销其全部活跃会话，仅超级管理员）
  app.post("/api/auth/online-users/:userId/kick", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      const userId = Number.parseInt(req.params.userId, 10);
      if (!Number.isFinite(userId)) {
        return res.status(400).json({ message: "用户 ID 不正确。" });
      }

      const user = await userStore.findById(userId);
      if (!user) {
        return res.status(404).json({ message: "用户不存在。" });
      }

      const revokedCount = await sessionService.revokeUserSessions(userId);
      return res.json({
        success: true,
        userId,
        username: user.username,
        revokedCount
      });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/users", requireAuth, requireSuperAdmin, async (_req, res, next) => {
    try {
      const items = await userService.listUsers();
      return res.json({ items });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/admin/user-data", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      const filters = normalizeAdminUserDataQuery(req.query);
      await Promise.all([
        personalTodoStore.ensureSchema?.(),
        accountingStore.ensureSchema?.()
      ]);
      return res.json({
        type: filters.type,
        filters: {
          userId: filters.userId,
          startDate: filters.startDate,
          endDate: filters.endDate
        },
        ...(await adminUserDataStore.query(filters))
      });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/users", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      const item = await userService.createUser(req.body);
      return res.status(201).json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/users/:id", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isFinite(id)) {
        return res.status(400).json({ message: "用户 ID 不正确。" });
      }

      const item = await userService.updateUser(id, req.body);
      return res.json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/users/:id", requireAuth, requireSuperAdmin, async (req, res, next) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isFinite(id)) {
        return res.status(400).json({ message: "用户 ID 不正确。" });
      }

      const item = await userService.disableUser(id);
      return res.json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/holiday-overrides", requireAuth, requireAnyMenuAccess("home", "accounting", "calendar"), async (_req, res, next) => {
    try {
      const items = await holidayOverrideStore.list();
      res.set("Cache-Control", "no-store");
      return res.json({ items });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/holiday-overrides/:date", requireAuth, requireAnyMenuAccess("home", "calendar"), async (req, res, next) => {
    try {
      const hasPermission = await roleService.userCanAccessMenu(req.auth.session.user, "holiday-override-edit");
      if (!hasPermission) {
        return res.status(403).json({ message: "权限不足，缺少假期设置操作权限。" });
      }

      const date = String(req.params.date || "").trim();
      const type = String(req.body?.type || "").trim();
      const defaultName = type === "holiday" ? "公司放假" : "调休上班";
      const name = String(req.body?.name || defaultName).trim().slice(0, 64);

      if (!isValidDateKey(date)) {
        return res.status(400).json({ message: "日期格式不正确。" });
      }

      if (!['holiday', 'workday'].includes(type)) {
        return res.status(400).json({ message: "配置类型不正确。" });
      }

      const item = await holidayOverrideStore.upsert({
        date,
        type,
        name: name || defaultName
      });
      return res.json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/holiday-overrides/:date", requireAuth, requireAnyMenuAccess("home", "calendar"), async (req, res, next) => {
    try {
      const hasPermission = await roleService.userCanAccessMenu(req.auth.session.user, "holiday-override-edit");
      if (!hasPermission) {
        return res.status(403).json({ message: "权限不足，缺少假期设置操作权限。" });
      }

      const date = String(req.params.date || "").trim();

      if (!isValidDateKey(date)) {
        return res.status(400).json({ message: "日期格式不正确。" });
      }

      await holidayOverrideStore.remove(date);
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/exchange-rates", requireAuth, requireMenuAccess("conversion"), async (req, res) => {
    try {
      const data = await exchangeRateService.getLatestRates({
        force: req.query.refresh === "1"
      });
      return res.json(data);
    } catch (error) {
      return res.status(503).json({
        message: "暂时无法获取汇率，请稍后重试。",
        detail: process.env.NODE_ENV === "production" ? undefined : error.message
      });
    }
  });

  app.get("/api/weather/search", requireAuth, requireMenuAccess("weather"), async (req, res, next) => {
    try {
      const name = String(req.query.name || "").trim();
      if (!name) {
        return res.status(400).json({ message: "请输入要搜索的城市名称。" });
      }
      const data = await weatherService.searchCities(req.auth.session.user.id, name);
      return res.json(data);
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/weather/address", requireAuth, requireMenuAccess("weather"), async (req, res, next) => {
    try {
      res.set("Cache-Control", "no-store");
      return res.json(await weatherAddressService.getAddress(req.query.lat, req.query.lon, { coordinateSystem: req.query.coordinateSystem, accuracy: req.query.accuracy }));
    } catch (error) { return next(error); }
  });

  app.get("/api/weather/location", requireAuth, requireMenuAccess("weather"), async (req, res, next) => {
    try {
      res.set("Cache-Control", "no-store");
      return res.json(await weatherLocationService.getLocation(req.query.lat, req.query.lon));
    } catch (error) { return next(error); }
  });

  app.get("/api/weather/comparison", requireAuth, requireMenuAccess("weather"), async (req, res, next) => {
    try {
      const data = await weatherComparisonService.getComparison(req.query.lat, req.query.lon);
      res.set("Cache-Control", "no-store");
      return res.json(data);
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/weather/insights", requireAuth, requireMenuAccess("weather"), async (req, res, next) => {
    try {
      res.set("Cache-Control", "no-store");
      const force = req.query.refresh === "1" || req.query.force === "true";
      const data = await weatherInsightsService.getInsights(req.query.lat, req.query.lon, { force });
      return res.json(data);
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/weather/forecast", requireAuth, requireMenuAccess("weather"), async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
      const lat = req.query.lat;
      const lon = req.query.lon;
      const force = req.query.refresh === "1" || req.query.force === "true";
      if (!lat || !lon) {
        return res.status(400).json({ message: "缺少经纬度参数。" });
      }
      const data = await weatherService.getWeatherForecast(req.auth.session.user.id, lat, lon, force);
      return res.json(data);
    } catch (error) {
      if (error.retryAfterSeconds) {
        res.set("Retry-After", String(error.retryAfterSeconds));
        return res.status(error.status || 503).json({ message: error.status === 429 ? error.message : "天气暂时无法更新，请稍后重试。", retryAfterSeconds: error.retryAfterSeconds });
      }
      return next(error);
    }
  });

  app.get("/api/stock/watchlist", requireAuth, requireMenuAccess("stock"), async (req, res, next) => {
    try {
      const data = await stockWatchlistStore.list(req.auth.session.user.id);
      return res.json(data);
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/stock/watchlist/sync", requireAuth, requireMenuAccess("stock"), async (req, res, next) => {
    try {
      const { watchlist, pinnedCodes, fundWatchlist, fundPinnedCodes } = req.body || {};
      await stockWatchlistStore.sync(req.auth.session.user.id, {
        watchlist,
        pinnedCodes,
        fundWatchlist,
        fundPinnedCodes
      });
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/stock/holdings", requireAuth, requireMenuAccess("stock"), async (req, res, next) => {
    try {
      const data = await userStore.getStockHoldings(req.auth.session.user.id);
      if (!data) {
        return res.status(404).json({ message: "用户不存在。" });
      }
      return res.json(data);
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/stock/holdings", requireAuth, requireMenuAccess("stock"), async (req, res, next) => {
    try {
      const holdings = normalizeHoldingMap(req.body?.holdings, "stock");
      const fundHoldings = normalizeHoldingMap(req.body?.fundHoldings, "fund");
      const data = await userStore.updateStockHoldings(
        req.auth.session.user.id,
        holdings,
        fundHoldings
      );
      if (!data) {
        return res.status(404).json({ message: "用户不存在。" });
      }
      return res.json({ success: true, ...data });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/stock/realtime", requireAuth, requireMenuAccess("stock"), async (req, res, next) => {
    try {
      const codes = String(req.query.codes || "").trim();
      if (!codes) {
        return res.status(400).json({ message: "缺少 codes 参数。" });
      }
      const data = await stockService.getRealtime(codes);
      return res.json(data);
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/stock/trend", requireAuth, requireMenuAccess("stock"), async (req, res, next) => {
    try {
      const code = String(req.query.code || "").trim();
      if (!code) {
        return res.status(400).json({ message: "缺少 code 参数。" });
      }
      const data = await stockService.getTrend(code);
      return res.json(data);
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/stock/kline", requireAuth, requireMenuAccess("stock"), async (req, res, next) => {
    try {
      const code = String(req.query.code || "").trim();
      const limit = parseInt(req.query.limit) || 100;
      if (!code) {
        return res.status(400).json({ message: "缺少 code 参数。" });
      }
      const data = await stockService.getKline(code, limit);
      return res.json(data);
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/stock/fund/realtime", requireAuth, requireMenuAccess("stock"), async (req, res, next) => {
    try {
      const codes = String(req.query.codes || "").trim();
      if (!codes) {
        return res.status(400).json({ message: "缺少 codes 参数。" });
      }
      const data = await fundService.getRealtime(codes);
      return res.json(data);
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/stock/fund/kline", requireAuth, requireMenuAccess("stock"), async (req, res, next) => {
    try {
      const code = String(req.query.code || "").trim();
      const limit = parseInt(req.query.limit) || 100;
      if (!code) {
        return res.status(400).json({ message: "缺少 code 参数。" });
      }
      const data = await fundService.getKline(code, limit);
      return res.json(data);
    } catch (error) {
      return next(error);
    }
  });

  app.use("/api/doc-schedule/work-reports", requireAuth, requireMenuAccess("doc-schedule"), createWorkReportRouter({
    service: workReportService, canUseAi: user => roleService.userCanAccessMenu(user, "ai-chat")
  }));
  // 迁移与提醒切换完成前，仅在显式传入统一事项存储的环境开放新接口。
  if (options.agendaStore) {
    app.use("/api/agenda", requireAuth, requireAnyMenuAccess("calendar", "personal-todo"),
      createAgendaRouter({ store: options.agendaStore, roleService, personalTodoStore, reminders: agendaInbox, dayOrders }));
  }
  if (unified) {
    const bridge = { store: options.agendaStore, roleService, personalTodoStore, enrich: enrichPersonalTodoActors };
    app.use("/api/calendar/events", requireAuth, requireMenuAccess("calendar"), createAgendaCompatibility(bridge, true));
    app.use("/api/personal-todos", requireAuth, requireMenuAccess("personal-todo"), createAgendaCompatibility(bridge, false));
  } else {
    app.use("/api/calendar/events", requireAuth, requireMenuAccess("calendar"), createCalendarEventRouter(calendarStore));
  }
  app.use("/api/doc-schedule/calendar", requireAuth, requireMenuAccess("doc-schedule"), createDocScheduleCalendarRouter(docScheduleStore));

  app.get("/api/doc-schedule/blocks", requireAuth, requireMenuAccess("doc-schedule"), async (req, res, next) => {
    try {
      const recordType = String(req.query.recordType || req.query.record_type || "daily").trim();
      const periodStart = req.query.periodStart === undefined && req.query.period_start === undefined
        ? null
        : String(req.query.periodStart || req.query.period_start).trim();
      if (!["daily", "private_todo", "weekly"].includes(recordType)) {
        return res.status(400).json({ message: "记录类型不正确。" });
      }
      if (periodStart && !isValidDateKey(periodStart)) {
        return res.status(400).json({ message: "周期开始日期不正确。" });
      }
      const usePagination = req.query.page !== undefined || req.query.pageSize !== undefined;
      if (usePagination) {
        if (recordType !== "daily" || periodStart) {
          return res.status(400).json({ message: "分页仅支持日报记录。" });
        }
        const page = parsePositiveIntParam(req.query.page, 1, 100000);
        const pageSize = parsePositiveIntParam(req.query.pageSize, 7, 30);

        if (page === null || pageSize === null) {
          return res.status(400).json({ message: "分页参数必须为正整数。" });
        }

        const result = await docScheduleStore.listPage(req.auth.session.user.id, page, pageSize);
        return res.json(result);
      }

      const today = new Date();
      const format = (d) => d.toISOString().split("T")[0];
      
      const defaultStart = new Date(today.getTime() - 15 * 24 * 60 * 60 * 1000);
      const defaultEnd = new Date(today.getTime() + 15 * 24 * 60 * 60 * 1000);
      
      const startDate = String(req.query.startDate || (recordType === "weekly" && periodStart ? periodStart : format(defaultStart))).trim();
      const endDate = String(req.query.endDate || (recordType === "weekly" && periodStart ? periodStart : format(defaultEnd))).trim();
      
      if (!isValidDateKey(startDate) || !isValidDateKey(endDate)) {
        return res.status(400).json({ message: "日期格式不正确。" });
      }

      const items = await docScheduleStore.list(req.auth.session.user.id, startDate, endDate, { recordType, periodStart });
      return res.json({ items });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/doc-schedule/date-range", requireAuth, requireMenuAccess("doc-schedule"), async (req, res, next) => {
    try {
      const range = await docScheduleStore.getDateRange(req.auth.session.user.id);
      return res.json(range);
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/doc-schedule/document-links", requireAuth, requireMenuAccess("doc-schedule"), async (req, res, next) => {
    try {
      const items = await docLinkStore.list(req.auth.session.user.id);
      return res.json({ items });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/doc-schedule/document-links", requireAuth, requireMenuAccess("doc-schedule"), async (req, res, next) => {
    try {
      const items = await docLinkStore.replace(
        req.auth.session.user.id,
        normalizeDocumentLinks(req.body?.items)
      );
      return res.json({ items });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/doc-schedule/weekly-reports", requireAuth, requireMenuAccess("doc-schedule"), async (req, res, next) => {
    try {
      const items = await docScheduleStore.listWeeklyReports(req.auth.session.user.id);
      return res.json({ items });
    } catch (error) {
      return next(error);
    }
  });

  app.use("/api/doc-schedule", requireAuth, requireMenuAccess("doc-schedule"), createDocScheduleCategoryRouter(docScheduleCategoryStore));

  app.post("/api/doc-schedule/blocks", requireAuth, requireMenuAccess("doc-schedule"), async (req, res, next) => {
    try {
      const { id, schedule_date, record_type, recordType, period_start, periodStart, block_type, content, completed, parent_category, category, todo_time, sequence } = req.body;
      
      if (!schedule_date || !isValidDateKey(schedule_date)) {
        return res.status(400).json({ message: "日期不正确。" });
      }
      if (block_type && !["text", "todo"].includes(block_type)) {
        return res.status(400).json({ message: "块类型不正确。" });
      }
      const requestedRecordType = record_type ?? recordType;
      const requestedPeriodStart = period_start ?? periodStart;
      if (requestedRecordType && !["daily", "private_todo", "weekly"].includes(requestedRecordType)) {
        return res.status(400).json({ message: "记录类型不正确。" });
      }
      if (requestedPeriodStart && !isValidDateKey(requestedPeriodStart)) {
        return res.status(400).json({ message: "周期开始日期不正确。" });
      }
      if (requestedRecordType === "weekly" && !requestedPeriodStart && Number(schedule_date.slice(0, 4)) < 5000) {
        return res.status(400).json({ message: "周报必须提供周期开始日期。" });
      }

      await docScheduleCategoryStore.prune(req.auth.session.user.id);
      const item = await docScheduleStore.create(req.auth.session.user.id, {
        id,
        schedule_date,
        record_type: requestedRecordType,
        period_start: requestedPeriodStart,
        block_type,
        content,
        completed,
        parent_category,
        category,
        todo_time,
        sequence
      });
      return res.json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/doc-schedule/blocks/reorder", requireAuth, requireMenuAccess("doc-schedule"), async (req, res, next) => {
    try {
      const { blocks } = req.body;
      if (!blocks || !Array.isArray(blocks)) {
        return res.status(400).json({ message: "块列表必须为数组。" });
      }

      for (const item of blocks) {
        if (!item.id || !item.schedule_date || !isValidDateKey(item.schedule_date) || typeof item.sequence !== "number") {
          return res.status(400).json({ message: "排序数据格式不正确。" });
        }
      }

      await docScheduleStore.reorder(req.auth.session.user.id, blocks);
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.use("/api/doc-schedule/blocks", requireAuth, requireMenuAccess("doc-schedule"), createDocScheduleRecoveryRouter(docScheduleStore, {
    afterCategoryChange: (userId) => docScheduleCategoryStore.prune(userId)
  }));

  app.put("/api/doc-schedule/blocks/:id", requireAuth, requireMenuAccess("doc-schedule"), async (req, res, next) => {
    try {
      const id = String(req.params.id || "").trim();
      const { schedule_date, record_type, recordType, period_start, periodStart, block_type, content, completed, parent_category, category, todo_time, sequence } = req.body;

      if (!schedule_date || !isValidDateKey(schedule_date)) {
        return res.status(400).json({ message: "日期不正确。" });
      }
      if (block_type && !["text", "todo"].includes(block_type)) {
        return res.status(400).json({ message: "块类型不正确。" });
      }
      const requestedRecordType = record_type ?? recordType;
      const requestedPeriodStart = period_start ?? periodStart;
      if (requestedRecordType && !["daily", "private_todo", "weekly"].includes(requestedRecordType)) {
        return res.status(400).json({ message: "记录类型不正确。" });
      }
      if (requestedPeriodStart && !isValidDateKey(requestedPeriodStart)) {
        return res.status(400).json({ message: "周期开始日期不正确。" });
      }
      if (requestedRecordType === "weekly" && !requestedPeriodStart && Number(schedule_date.slice(0, 4)) < 5000) {
        return res.status(400).json({ message: "周报必须提供周期开始日期。" });
      }

      const item = await docScheduleStore.update(req.auth.session.user.id, id, {
        schedule_date,
        record_type: requestedRecordType,
        period_start: requestedPeriodStart,
        block_type,
        content,
        completed,
        parent_category,
        category,
        todo_time,
        sequence
      });

      if (!item) {
        return res.status(404).json({ message: "日报记录不存在。" });
      }

      await docScheduleCategoryStore.prune(req.auth.session.user.id);
      return res.json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/doc-schedule/blocks/:id", requireAuth, requireMenuAccess("doc-schedule"), async (req, res, next) => {
    try {
      const id = String(req.params.id || "").trim();
      const removed = await docScheduleStore.remove(req.auth.session.user.id, id);
      if (!removed) {
        return res.status(404).json({ message: "日报记录不存在。" });
      }
      await docScheduleCategoryStore.prune(req.auth.session.user.id);
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/accounting-sharing", requireAuth, requireMama, async (req, res, next) => {
    try {
      const mamaUser = req.auth.session.user;
      const [users, sharedMemberIds] = await Promise.all([
        userService.listUsers(),
        accountingStore.getSharedMemberIds(mamaUser)
      ]);
      const sharedSet = new Set(sharedMemberIds.map(Number));
      const candidates = await Promise.all(
        users
          .filter((user) => !isMamaUser(user))
          .map(async (user) => ({
            userId: Number(user.id),
            username: user.username,
            displayName: user.displayName || user.username,
            role: user.role,
            roleName: user.roleName || user.role,
            status: user.status,
            hasAccountingAccess: await roleService.userCanAccessMenu(user, "accounting"),
            shared: sharedSet.has(Number(user.id))
          }))
      );
      return res.json({ items: candidates });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/accounting-sharing/:userId", requireAuth, requireMama, async (req, res, next) => {
    try {
      const targetUserId = Number.parseInt(req.params.userId, 10);
      if (!Number.isSafeInteger(targetUserId) || targetUserId <= 0) {
        return res.status(400).json({ message: "用户 ID 不正确。" });
      }
      const users = await userService.listUsers();
      const targetUser = users.find((user) => Number(user.id) === targetUserId);
      if (!targetUser || isMamaUser(targetUser)) {
        return res.status(404).json({ message: "可配置用户不存在。" });
      }
      const enabled = req.body?.enabled === true;
      if (enabled) {
        if (targetUser.status !== "active") {
          return res.status(400).json({ message: "停用用户不能加入共同账本。" });
        }
        if (!(await roleService.userCanAccessMenu(targetUser, "accounting"))) {
          return res.status(400).json({ message: "请先为该用户所属角色开通日常记账菜单权限。" });
        }
      }
      const result = await accountingStore.setSharedMember(req.auth.session.user, targetUser, enabled);
      return res.json({
        item: {
          userId: targetUserId,
          username: targetUser.username,
          displayName: targetUser.displayName || targetUser.username,
          shared: result.enabled
        }
      });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/accounting/bootstrap", requireAuth, requireMenuAccess("accounting"), async (req, res, next) => {
    try {
      const result = await accountingStore.bootstrap(req.auth.session.user);
      result.book = await getPublicAccountingBookContext(result.book, req);
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/accounting/transactions", requireAuth, requireMenuAccess("accounting"), async (req, res, next) => {
    try {
      const result = await accountingStore.listDay(req.auth.session.user, req.query.date);
      result.items = await enrichAccountingActors(result.items);
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/accounting/calendar", requireAuth, requireMenuAccess("accounting"), async (req, res, next) => {
    try {
      return res.json(await accountingStore.calendar(req.auth.session.user, req.query.month));
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/accounting/transactions", requireAuth, requireMenuAccess("accounting"), async (req, res, next) => {
    try {
      const item = await accountingStore.create(req.auth.session.user, req.body || {});
      const [enrichedItem] = await enrichAccountingActors([item]);
      return res.status(201).json({ item: enrichedItem });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/accounting/transactions/:id", requireAuth, requireMenuAccess("accounting"), async (req, res, next) => {
    try {
      const item = await accountingStore.update(req.auth.session.user, req.params.id, req.body || {});
      if (!item) return res.status(404).json({ message: "账单不存在。" });
      const [enrichedItem] = await enrichAccountingActors([item]);
      return res.json({ item: enrichedItem });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/accounting/transactions/:id", requireAuth, requireMenuAccess("accounting"), async (req, res, next) => {
    try {
      const removed = await accountingStore.remove(
        req.auth.session.user,
        req.params.id,
        req.query.revision
      );
      if (!removed) return res.status(404).json({ message: "账单不存在。" });
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/personal-todo-order", requireAuth, requireMenuAccess("personal-todo"),
    saveTodoDayOrder({
      store: dayOrders, todos: personalTodoStore, resolveWorkspace: resolvePersonalTodoWorkspace,
      agenda: unified ? options.agendaStore : null, viewerFor: user => agendaViewer(user, roleService, personalTodoStore)
    }));

  app.use("/api/pickup-codes", requireAuth, requireMenuAccess("personal-todo"),
    createPickupCodeRouter(pickupStore, resolvePersonalTodoWorkspace));

  app.use("/api/persistent-todos", requireAuth, requireMenuAccess("personal-todo"),
    createPersistentTodoRouter(persistentTodoStore, resolvePersonalTodoWorkspace));

  app.get("/api/personal-todo-workspace", requireAuth, requireMenuAccess("personal-todo"), async (req, res, next) => {
    try {
      return res.json({ workspace: await getPublicWorkspaceContext(req) });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/personal-todo-sharing", requireAuth, requireMama, async (req, res, next) => {
    try {
      const mamaUserId = Number(req.auth.session.user.id);
      const [users, sharedMemberIds] = await Promise.all([
        userService.listUsers(),
        personalTodoStore.getSharedMemberIds(mamaUserId)
      ]);
      const sharedSet = new Set(sharedMemberIds.map(Number));
      const candidates = await Promise.all(
        users
          .filter((user) => !isMamaUser(user))
          .map(async (user) => ({
            userId: Number(user.id),
            username: user.username,
            displayName: user.displayName || user.username,
            role: user.role,
            roleName: user.roleName || user.role,
            status: user.status,
            hasTodoAccess: await roleService.userCanAccessMenu(user, "personal-todo"),
            shared: sharedSet.has(Number(user.id)),
            incompletePersonalTodoCount: await personalTodoStore.countIncompletePersonalTodos(user.id, agendaServices?.store)
          }))
      );
      return res.json({ items: candidates });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/personal-todo-sharing/:userId", requireAuth, requireMama, async (req, res, next) => {
    try {
      const targetUserId = Number.parseInt(req.params.userId, 10);
      if (!Number.isSafeInteger(targetUserId) || targetUserId <= 0) {
        return res.status(400).json({ message: "用户 ID 不正确。" });
      }
      const users = await userService.listUsers();
      const targetUser = users.find((user) => Number(user.id) === targetUserId);
      if (!targetUser || isMamaUser(targetUser)) {
        return res.status(404).json({ message: "可配置用户不存在。" });
      }
      const enabled = req.body?.enabled === true;
      if (enabled) {
        if (targetUser.status !== "active") {
          return res.status(400).json({ message: "停用用户不能加入共同待办。" });
        }
        if (!(await roleService.userCanAccessMenu(targetUser, "personal-todo"))) {
          return res.status(400).json({ message: "请先为该用户所属角色开通个人待办菜单权限。" });
        }
      }
      const result = await personalTodoStore.setSharedMember(
        Number(req.auth.session.user.id),
        targetUserId,
        { enabled, migrateIncomplete: req.body?.migrateIncomplete === true, agendaStore: agendaServices?.store, watchTodoStore }
      );
      return res.json({
        item: {
          userId: targetUserId,
          username: targetUser.username,
          displayName: targetUser.displayName || targetUser.username,
          shared: result.enabled,
          migratedCount: result.migratedCount
        }
      });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/personal-todos", requireAuth, requireMenuAccess("personal-todo"), async (req, res, next) => {
    try {
      const today = new Date();
      const format = (d) => d.toISOString().split("T")[0];
      const defaultStart = new Date(today.getTime() - 15 * 24 * 60 * 60 * 1000);
      const defaultEnd = new Date(today.getTime() + 45 * 24 * 60 * 60 * 1000);
      const startDate = String(req.query.startDate || format(defaultStart)).trim();
      const endDate = String(req.query.endDate || format(defaultEnd)).trim();
      if (!isValidDateKey(startDate) || !isValidDateKey(endDate)) {
        return res.status(400).json({ message: "日期格式不正确。" });
      }
      const workspace = await resolvePersonalTodoWorkspace(req);
      const items = await personalTodoStore.list(workspace.id, startDate, endDate);
      const orders = await visibleDayOrders(dayOrders, workspace.id, startDate, endDate, items);
      return res.json({ items: await enrichPersonalTodoActors(items), workspaceId: workspace.id, orders });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/personal-todos/:id", requireAuth, requireMenuAccess("personal-todo"), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ message: "待办编号不正确。" });
      const workspace = await resolvePersonalTodoWorkspace(req);
      const item = await personalTodoStore.get(workspace.id, id);
      if (!item) return res.status(404).json({ message: "待办已删除或不可访问。" });
      const [enriched] = await enrichPersonalTodoActors([item]);
      return res.set("Cache-Control", "no-store").json({ item: enriched });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/personal-todos", requireAuth, requireMenuAccess("personal-todo"), async (req, res, next) => {
    try {
      const workspace = await resolvePersonalTodoWorkspace(req);
      const item = await personalTodoStore.create(workspace, req.auth.session.user.id, req.body || {});
      const [enrichedItem] = await enrichPersonalTodoActors([item]);
      return res.status(201).json({ item: enrichedItem });
    } catch (error) {
      if (/Invalid remind/i.test(String(error.message))) {
        return res.status(400).json({ message: "提醒时间格式不正确。" });
      }
      if (/Invalid/.test(String(error.message))) {
        return res.status(400).json({ message: "待办内容不正确。" });
      }
      return next(error);
    }
  });

  app.post("/api/personal-todos/carryover", requireAuth, requireMenuAccess("personal-todo"), async (req, res, next) => {
    try {
      const targetDate = String(req.body?.targetDate || req.body?.target_date || "").trim();
      if (!isValidDateKey(targetDate)) {
        return res.status(400).json({ message: "目标日期格式不正确。" });
      }
      const workspace = await resolvePersonalTodoWorkspace(req);
      const result = await personalTodoStore.carryoverPrevious(workspace.id, req.auth.session.user.id, targetDate);
      return res.json(result);
    } catch (error) {
      if (/Invalid/.test(String(error.message))) {
        return res.status(400).json({ message: "目标日期格式不正确。" });
      }
      return next(error);
    }
  });

  app.put("/api/personal-todos/:id", requireAuth, requireMenuAccess("personal-todo"), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ message: "待办编号不正确。" });
      }
      const workspace = await resolvePersonalTodoWorkspace(req);
      const item = await personalTodoStore.update(workspace.id, req.auth.session.user.id, id, req.body || {});
      if (!item) {
        return res.status(404).json({ message: "待办不存在。" });
      }
      const [enrichedItem] = await enrichPersonalTodoActors([item]);
      return res.json({ item: enrichedItem });
    } catch (error) {
      if (/Invalid remind/i.test(String(error.message))) {
        return res.status(400).json({ message: "提醒时间格式不正确。" });
      }
      if (/Invalid/.test(String(error.message))) {
        return res.status(400).json({ message: "待办内容不正确。" });
      }
      return next(error);
    }
  });

  app.delete("/api/personal-todos/:id", requireAuth, requireMenuAccess("personal-todo"), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ message: "待办编号不正确。" });
      }
      const workspace = await resolvePersonalTodoWorkspace(req);
      const removed = await personalTodoStore.remove(
        workspace.id,
        req.auth.session.user.id,
        id,
        req.query.revision
      );
      if (!removed) {
        return res.status(404).json({ message: "待办不存在。" });
      }
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.use("/api/pixel-pet-sharing", createPixelPetSharingRouter({ requireAuth, requireMama, service: pixelPetService }));
  app.use("/api/pixel-pet", createPixelPetRouter({ requireAuth, requireMenuAccess, service: pixelPetService }));
  registerWebPushRoutes(app, { requireAuth, store: webPushStore, service: webPushService });
  registerMenstrualCycleRoutes(app, { requireAuth, requireMenuAccess, service: menstrualCycleService,
    authenticate: (credentials) => userService.authenticate(credentials), limiter: loginAttemptLimiter, now: options.menstrualNow });

  // 站内通知：跨页面轮询，仅要求登录，不绑定具体菜单权限。
  app.get("/api/notifications", requireAuth, async (req, res, next) => {
    try {
      const limit = Number(req.query.limit) || 50;
      const userId = req.auth.session.user.id;
      const links = await agendaInbox?.links(userId);
      const [items, unreadCount] = await Promise.all([
        notificationStore.listRecent(userId, limit, links),
        notificationStore.countUnread(userId, links)
      ]);
      return res.json({ items, unreadCount, serverTime: new Date().toISOString() });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/notifications/:id/read", requireAuth, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ message: "通知编号不正确。" });
      }
      const links = await agendaInbox?.links(req.auth.session.user.id);
      const marked = await notificationStore.markRead(req.auth.session.user.id, id, unified ? { links } : { todoStore: personalTodoStore, userStore });
      if (!marked) {
        return res.status(404).json({ message: "通知不存在。" });
      }
      await agendaInbox?.markPeers(req.auth.session.user.id, id, links);
      const unreadCount = await notificationStore.countUnread(req.auth.session.user.id, await agendaInbox?.links(req.auth.session.user.id));
      return res.json({ success: true, unreadCount });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/notifications", requireAuth, async (req, res, next) => {
    try {
      // 以点击时已加载的最新通知为界，保留之后新生成的提醒。
      const throughId = req.body?.throughId;
      if (!Number.isSafeInteger(throughId) || throughId <= 0) {
        return res.status(400).json({ message: "通知清理范围不正确，请刷新通知后重试。" });
      }
      const userId = req.auth.session.user.id;
      const deletedCount = await notificationStore.clearThrough(userId, throughId);
      const unreadCount = await notificationStore.countUnread(userId, await agendaInbox?.links(userId));
      return res.json({ success: true, deletedCount, unreadCount, throughId });
    } catch (error) {
      return next(error);
    }
  });

  app.put("/api/notifications/read-all", requireAuth, async (req, res, next) => {
    try {
      const links = await agendaInbox?.links(req.auth.session.user.id);
      const markedCount = await notificationStore.markAllRead(req.auth.session.user.id, unified ? { links } : { todoStore: personalTodoStore, userStore });
      await agendaInbox?.markPeers(req.auth.session.user.id, null, links);
      const unreadCount = await notificationStore.countUnread(req.auth.session.user.id, await agendaInbox?.links(req.auth.session.user.id));
      return res.json({ success: true, markedCount, unreadCount });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/food-recipes", requireAuth, requireMenuAccess("food-wheel"), async (req, res, next) => {
    try {
      const items = await foodRecipeStore.list(req.auth.session.user.id);
      return res.json({ items });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/food-recipes/sync", requireAuth, requireMenuAccess("food-wheel"), async (req, res, next) => {
    try {
      const recipes = req.body?.recipes;
      if (!recipes || !Array.isArray(recipes)) {
        return res.status(400).json({ message: "参数错误，recipes 字段应为数组" });
      }
      await foodRecipeStore.sync(req.auth.session.user.id, recipes);
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/ai-chat/models", requireAuth, requireMenuAccess("ai-chat"), async (_req, res, next) => {
    try {
      return res.json(aiChatService.listModels());
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/ai-chat/conversations", requireAuth, requireMenuAccess("ai-chat"), async (req, res, next) => {
    try {
      const items = await aiChatService.listConversations(req.auth.session.user.id);
      return res.json({ items });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/ai-chat/conversations", requireAuth, requireMenuAccess("ai-chat"), async (req, res, next) => {
    try {
      const item = await aiChatService.createConversation(req.auth.session.user.id, req.body || {});
      return res.status(201).json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.patch("/api/ai-chat/conversations/:id", requireAuth, requireMenuAccess("ai-chat"), async (req, res, next) => {
    try {
      const item = await aiChatService.renameConversation(req.auth.session.user.id, req.params.id, req.body || {});
      if (!item) return res.status(404).json({ message: "会话不存在或已删除。" });
      return res.json({ item });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/ai-chat/conversations/:id", requireAuth, requireMenuAccess("ai-chat"), async (req, res, next) => {
    try {
      const removed = await aiChatService.removeConversation(req.auth.session.user.id, req.params.id);
      if (!removed) return res.status(404).json({ message: "会话不存在或已删除。" });
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/ai-chat/conversations/:id/messages", requireAuth, requireMenuAccess("ai-chat"), async (req, res, next) => {
    try {
      const data = await aiChatService.listMessages(req.auth.session.user.id, req.params.id);
      if (!data) return res.status(404).json({ message: "会话不存在或已删除。" });
      return res.json(data);
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/ai-chat/conversations/:id/messages/stream", requireAuth, requireMenuAccess("ai-chat"), async (req, res) => {
    const controller = new AbortController();
    let settled = false;
    const abortIfOpen = () => {
      if (!settled && !controller.signal.aborted) controller.abort(new Error("client_disconnected"));
    };
    req.once("aborted", abortIfOpen);
    res.once("close", abortIfOpen);

    res.status(200);
    res.set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    });
    res.flushHeaders();

    const writeEvent = async (event) => {
      if (res.writableEnded || res.destroyed) return;
      const type = event.type || "message";
      res.write(`event: ${type}\ndata: ${JSON.stringify(event)}\n\n`);
    };
    const heartbeat = setInterval(() => {
      if (!res.writableEnded && !res.destroyed) res.write(": keep-alive\n\n");
    }, 15000);
    heartbeat.unref?.();

    try {
      await aiChatService.streamReply({
        userId: req.auth.session.user.id,
        conversationId: req.params.id,
        content: req.body?.content,
        clientRequestId: req.body?.clientRequestId,
        webSearchEnabled: req.body?.webSearchEnabled,
        signal: controller.signal,
        onEvent: writeEvent
      });
    } catch (error) {
      if (!controller.signal.aborted) {
        const safeErrorCodes = new Set([
          "invalid_request", "conversation_not_found", "generation_in_progress", "revision_conflict",
          "provider_not_configured", "model_unavailable", "insufficient_balance", "rate_limited",
          "web_search_unavailable",
          "provider_overloaded", "provider_auth_failed", "request_timeout", "content_filtered",
          "generation_canceled", "invalid_provider_response", "provider_error"
        ]);
        const safeCode = safeErrorCodes.has(error?.code) ? error.code : "provider_error";
        await writeEvent({
          type: "error",
          code: safeCode,
          message: safeErrorCodes.has(error?.code) ? error.message : "AI 对话服务暂时不可用。"
        });
      }
    } finally {
      settled = true;
      clearInterval(heartbeat);
      req.removeListener("aborted", abortIfOpen);
      if (!res.writableEnded && !res.destroyed) res.end();
    }
  });

  app.get("/api/food-recipes/nearby", requireAuth, requireMenuAccess("food-wheel"), async (req, res, next) => {
    try {
      const { lng, lat } = req.query;
      if (!lng || !lat) {
        return res.status(400).json({ message: "缺失经纬度参数 (lng, lat)" });
      }

      // 1. 对经纬度保留3位小数网格合并（约 100-110 米范围的物理网格）
      const lngGrid = Math.round(Number(lng) * 1000) / 1000;
      const latGrid = Math.round(Number(lat) * 1000) / 1000;
      const latLonKey = `${lngGrid}_${latGrid}`;

      // 2. 判断 24 小时 TTL 的缓存命中
      const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 小时缓存
      const now = Date.now();

      const cached = await foodRecipeStore.getNearbyCache(latLonKey);
      if (cached) {
        const age = now - new Date(cached.updated_at).getTime();
        if (age < CACHE_TTL_MS) {
          try {
            const items = JSON.parse(cached.results_json);
            return res.json({ items, cached: true });
          } catch (e) {
            console.error("解析美食周边缓存 JSON 失败，重新发起高德请求:", e);
          }
        }
      }

      // 3. 无缓存或已过期，请求高德地图 Web 服务
      const key = CONFIG.amapKey;
      if (!key) {
        return res.status(400).json({ 
          message: "后端未配置 AMAP_KEY（高德地图Web服务Key），请在后端的 .env 配置文件中进行配置后使用本功能" 
        });
      }

      // 请求高德地图 POI 周边搜索 API，这里将 offset 扩大至 40，预留部分空间做停业过滤，保障最终至少能截取到 25 个活跃商户
      const url = `https://restapi.amap.com/v3/place/around?key=${key}&location=${lng},${lat}&types=050000&radius=5000&offset=40&page=1&extensions=base&show_fields=business_status`;

      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`高德 API 响应异常，HTTP 状态码: ${response.status}`);
      }

      const data = await response.json();
      if (data.status !== "1") {
        throw new Error(`高德地图数据检索失败: ${data.info || "未知错误"}`);
      }

      // 提取商户名，过滤停业、歇业商户并格式化成食谱项
      const pois = data.pois || [];
      const closedShopRegex = /已?停业|已?关门|暂停营业|已?撤店|歇业|已?关闭/;

      const items = pois
        .filter(poi => {
          // 1. 根据商铺名称检测黑名单
          const name = poi.name || "";
          if (closedShopRegex.test(name)) return false;

          // 2. 根据地址检测黑名单
          const address = poi.address || "";
          if (closedShopRegex.test(address)) return false;

          // 3. 根据高德返回的 business_status 字段检测（若有提供）
          const bizStatus = String(poi.business_status || "").toLowerCase();
          if (bizStatus.includes("closed") || bizStatus.includes("pause") || bizStatus.includes("停业") || bizStatus.includes("关闭")) {
            return false;
          }

          return true;
        })
        .map((poi, idx) => ({
          id: `nearby_${poi.id || idx}`,
          name: poi.name,
          weight: 3 // 默认权重
        }))
        .slice(0, 25); // 切片截取前 25 项

      // 4. 将高德拉取并清洗的结果写入缓存
      try {
        await foodRecipeStore.setNearbyCache(latLonKey, JSON.stringify(items));
      } catch (err) {
        console.error("写入美食周边网格缓存失败，但不影响本次正常返回:", err);
      }

      return res.json({ items, cached: false });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/ai-news/headlines", requireAuth, requireMenuAccess("ai-news"), async (req, res, next) => {
    try {
      res.set("Cache-Control", "no-store");
      res.json(await dailyNewsService.getHeadlines(req.query.refresh === "1"));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/ai-news/boards/:source", requireAuth, requireMenuAccess("ai-news"), async (req, res, next) => {
    try {
      res.set("Cache-Control", "no-store");
      res.json(await dailyNewsService.getBoard(req.params.source, req.query.refresh === "1"));
    } catch (error) {
      next(error);
    }
  });

  // 动态拼装最新 RSS XML 报文
  async function buildMergedRssXml() {
    const db = getPool();
    // 默认返回最近 30 天的日报（足够前端展示最近 7 天的要求）
    const [rows] = await db.query(
      "SELECT xml_content FROM ai_news ORDER BY issue_date DESC LIMIT 30"
    );
    const itemsXml = rows.map(r => r.xml_content).join("\n");
    
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>AI 早报</title>
    <link>https://daily.juya.uk</link>
    <description>每日最新 AI 行业动态与前沿技术资讯</description>
    ${itemsXml}
  </channel>
</rss>`;
  }

  // 抓取上游 RSS 数据并分日拆解存入数据库
  async function fetchAndSaveRss() {
    try {
      const response = await fetch("https://daily.juya.uk/rss.xml", {
        headers: {
          "User-Agent": "Ma-Light-App/0.1",
          Accept: "application/xml, text/xml"
        },
        signal: AbortSignal.timeout(10000)
      });

      if (response.ok) {
        const xmlText = await response.text();
        if (!/<\/rss>\s*$/i.test(xmlText)) throw new Error("上游早报格式异常");
        
        // 正则切分所有的 <item> 段落
        const itemRegex = /<item>[\s\S]*?<\/item>/g;
        const items = xmlText.match(itemRegex) || [];
        
        const db = getPool();
        const cleanCdata = (str) => str.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
        
        // 上游可能以 HTTP 200 返回空频道或验证页，保留已有归档。
        let saved = 0;
        for (const itemStr of items) {
          const titleMatch = itemStr.match(/<title>([\s\S]*?)<\/title>/);
          const title = titleMatch ? cleanCdata(titleMatch[1]) : "";
          
          const pubDateMatch = itemStr.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
          const pubDate = pubDateMatch ? cleanCdata(pubDateMatch[1]) : "";
          
          const dateMatch = title.match(/\d{4}-\d{2}-\d{2}/);
          const issueDate = dateMatch ? dateMatch[0] : "";
          
          // 概览里也有 h3。与前端一致，正文标题内需要有带 # 的编号。
          const content = itemStr.match(/<content:encoded>([\s\S]*?)<\/content:encoded>/)?.[1] || "";
          const html = content.replace(/&lt;/g, "<").replace(/&gt;/g, ">");
          const hasArticle = html.match(/<h3\b[^>]*>[\s\S]*?<\/h3>/gi)
            ?.some((heading) => /<code\b[^>]*>\s*#/i.test(heading));
          if (issueDate && hasArticle && /<h2\b/i.test(html)) {
            await db.query(
              `INSERT INTO ai_news (issue_date, pub_date, title, xml_content, updated_at) 
               VALUES (?, ?, ?, ?, NOW(3)) 
               ON DUPLICATE KEY UPDATE 
                 pub_date = VALUES(pub_date), 
                 title = VALUES(title), 
                 xml_content = VALUES(xml_content), 
                 updated_at = NOW(3)`,
              [issueDate, pubDate, title, itemStr]
            );
            saved++;
          }
        }
        
        if (!saved) throw new Error("上游未返回可用的 AI 早报");
        console.log(`成功从外部抓取并解析写入了 ${saved} 条 AI早报日报记录`);
        
        // 返回最新拼装出来的 RSS XML 报文
        return await buildMergedRssXml();
      } else {
        throw new Error(`上游服务器返回异常状态: ${response.status}`);
      }
    } catch (error) {
      console.error("分拆抓取上游 AI 早报错误:", error.message);
      throw error;
    }
  }

  app.get("/api/ai-news/rss", requireAuth, requireMenuAccess("ai-news"), async (req, res, next) => {
    try {
      const db = getPool();
      
      // 检查数据库中最新一条记录的更新时间
      const [rows] = await db.query("SELECT updated_at FROM ai_news ORDER BY issue_date DESC LIMIT 1");
      const latestRecord = rows[0];

      const cacheDuration = 12 * 60 * 60 * 1000; // 12小时持久缓存
      const now = Date.now();
      
      let xmlText = "";
      let shouldFetch = false;

      if (!latestRecord) {
        shouldFetch = true;
      } else {
        const updatedAt = new Date(latestRecord.updated_at).getTime();
        if (now - updatedAt > cacheDuration) {
          shouldFetch = true;
        }
      }

      if (shouldFetch) {
        console.log("AI早报最新数据库记录已过期或空置，正在获取最新早报并持久化分拆归档...");
        try {
          xmlText = await fetchAndSaveRss();
        } catch (fetchError) {
          const [countRows] = await db.query("SELECT COUNT(*) AS count FROM ai_news");
          if (countRows[0]?.count > 0) {
            console.warn("分拆拉取外部早报失败，已降级返回数据库中既存的历史归档合并 XML。");
            xmlText = await buildMergedRssXml();
          } else {
            throw fetchError;
          }
        }
      } else {
        xmlText = await buildMergedRssXml();
      }

      res.set("Content-Type", "application/xml; charset=utf-8");
      return res.send(xmlText);
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/ai-news/rss/refresh", requireAuth, requireMenuAccess("ai-news"), async (req, res, next) => {
    try {
      console.log("用户触发手动强制刷新 AI 早报...");
      const xmlText = await fetchAndSaveRss();
      res.set("Content-Type", "application/xml; charset=utf-8");
      return res.send(xmlText);
    } catch (error) {
      res.status(500).json({
        success: false,
        message: `刷新失败: ${error.message || "未知网络异常"}`
      });
    }
  });

  app.use((_req, res) => {
    return res.status(404).json({ message: "接口不存在。" });
  });

  app.use((error, _req, res, _next) => {
    const status = error.status || 500;
    return res.status(status).json({
      message: status < 500 ? error.message : "服务端处理失败。",
      ...(error.code === "TODO_WORKSPACE_CHANGED" ? { code: error.code } : {}),
      detail: process.env.NODE_ENV === "production" && !error.status ? undefined : error.message
    });
  });

  // 在非测试环境下自动启动每小时一次的会话垃圾物理清理定时器，防数据库无限期膨胀
  if (process.env.NODE_ENV !== "test") {
    const sessionCleanInterval = 60 * 60 * 1000; // 1小时
    const sessionJanitor = setInterval(async () => {
      try {
        console.log("[Janitor] 开始清理已过期和已注销的会话记录...");
        await sessionService.cleanExpired();
      } catch (err) {
        console.error("[Janitor] 清理过期会话失败:", err);
      }

      try {
        if (typeof loginLogStore.cleanOlderThan === "function") {
          const threshold = new Date(Date.now() - LOGIN_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);
          const removed = await loginLogStore.cleanOlderThan(threshold);
          if (removed > 0) {
            console.log(`[Janitor] 已清理 ${removed} 条超过 ${LOGIN_LOG_RETENTION_DAYS} 天的登录日志。`);
          }
        }
      } catch (err) {
        console.error("[Janitor] 清理过期登录日志失败:", err);
      }
    }, sessionCleanInterval);

    if (sessionJanitor && typeof sessionJanitor.unref === "function") {
      sessionJanitor.unref();
    }
  }

  return app;
}
