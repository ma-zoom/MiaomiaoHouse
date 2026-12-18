<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Blocks,
  LoaderCircle,
  Medal,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Rows3,
  ShieldCheck,
  Timer,
  Trophy
} from "@lucide/vue";
import {
  deleteTetrisGame,
  getTetrisData,
  getTetrisLeaderboard,
  saveTetrisGame,
  startTetrisGame
} from "../api/client.js";
import { vibrate, vibrateLight, vibrateLose } from "../utils/haptics.js";
import { useHorizontalSwipe } from "../utils/swipeNav.js";
import { useAppToastSource } from "../utils/appToast.js";

const props = defineProps({
  sessionToken: {
    type: String,
    required: true
  },
  canViewLeaderboard: {
    type: Boolean,
    default: false
  }
});

const defaultPresets = [
  { difficulty: "casual", label: "悠闲", gravityMs: 900, levelStep: 8 },
  { difficulty: "classic", label: "经典", gravityMs: 700, levelStep: 6 },
  { difficulty: "blitz", label: "疾速", gravityMs: 480, levelStep: 4 }
];

const BOARD_WIDTH = 10;
const BOARD_HEIGHT = 20;
const LINE_SCORES = [0, 100, 300, 500, 800];
const SAVE_DEBOUNCE_MS = 700;

// 七种方块（1-7）：I O T S Z J L，矩阵含形状与颜色编号。
const PIECE_MATRICES = {
  1: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]],
  2: [[2, 2], [2, 2]],
  3: [[0, 3, 0], [3, 3, 3], [0, 0, 0]],
  4: [[0, 4, 4], [4, 4, 0], [0, 0, 0]],
  5: [[5, 5, 0], [0, 5, 5], [0, 0, 0]],
  6: [[6, 0, 0], [6, 6, 6], [0, 0, 0]],
  7: [[0, 0, 7], [7, 7, 7], [0, 0, 0]]
};

// mulberry32：确定性 PRNG，客户端按种子复现方块序列。
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 7-bag 随机：每个 bag 内 7 种方块各出现一次。
function buildPieceSequence(seed, length) {
  const rng = mulberry32(seed);
  const sequence = [];
  while (sequence.length < length) {
    const bag = [1, 2, 3, 4, 5, 6, 7];
    for (let i = 6; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    sequence.push(...bag);
  }
  return sequence;
}

const presets = ref(defaultPresets);
const selectedDifficulty = ref("classic");
const games = reactive({ casual: null, classic: null, blitz: null });
const personalBests = ref([]);
const leaderboard = ref([]);
const serverAllowsLeaderboard = ref(false);
const isLoading = ref(true);
const isStarting = ref(false);
const isLeaderboardLoading = ref(false);
const errorMessage = ref("");
useAppToastSource(errorMessage, { type: "error", key: "tetris-error", actionLabel: "重新载入", onAction: loadData });
const saveMessage = ref("");
const isPaused = ref(false);
const nowTick = ref(Date.now());
const cellSize = ref(24);
const boardViewportRef = ref(null);
let resizeObserver = null;

// 按可用高度自适应格子尺寸：20 行 + 19 个 1px 间隙 + 边框内边距。
function recomputeCellSize() {
  const viewport = boardViewportRef.value;
  if (!viewport) return;
  const availableHeight = viewport.clientHeight;
  const availableWidth = viewport.clientWidth;
  if (availableHeight <= 0 || availableWidth <= 0) return;
  // 预留 NEXT 面板宽度（约 4.5 格）与间距。
  const widthBudget = availableWidth - 24 - 4.5 * 24 - 14;
  const byHeight = Math.floor((availableHeight - 22) / 20);
  const byWidth = Math.floor(widthBudget / 10);
  const next = Math.max(13, Math.min(26, byHeight, byWidth));
  cellSize.value = next;
}
const currentPiece = ref(null);

let isUnmounted = false;
let leaderboardRequestId = 0;
let loadRequestId = 0;
let saveTimer = null;
let gravityTimer = null;
let saveChain = Promise.resolve();
let pendingSnapshot = null;
let pieceSequence = [];
let timerInterval = null;

const currentPreset = computed(() => {
  return presets.value.find((item) => item.difficulty === selectedDifficulty.value)
    || defaultPresets[1];
});
const currentGame = computed(() => games[selectedDifficulty.value] || null);
const statusLabel = computed(() => {
  if (!currentGame.value) return "待开局";
  if (currentGame.value.status === "over") return "已结束";
  return isPaused.value ? "已暂停" : "进行中";
});
const statusTone = computed(() => {
  if (!currentGame.value) return "idle";
  if (currentGame.value.status === "over") return "won";
  return isPaused.value ? "paused" : "playing";
});

const gravityMs = computed(() => {
  const game = currentGame.value;
  if (!game) return currentPreset.value.gravityMs;
  return Math.max(70, currentPreset.value.gravityMs - (game.level - 1) * 55);
});

const isRunning = computed(() =>
  currentGame.value?.status === "playing" && !isPaused.value && !isLoading.value
);

// 展示棋盘 = 已锁定格子 + 落点投影 + 当前方块。
const displayBoard = computed(() => {
  const game = currentGame.value;
  if (!game) return [];
  const cells = [...game.board];

  if (currentPiece.value && game.status === "playing") {
    const { matrix, x, y } = currentPiece.value;
    // 投影（ghost）
    let ghostY = y;
    while (!collides(cells, matrix, x, ghostY + 1)) ghostY += 1;
    if (ghostY !== y) {
      forEachBlock(matrix, (bx, by, value) => {
        const boardIndex = (ghostY + by) * BOARD_WIDTH + x + bx;
        if (boardIndex >= 0 && cells[boardIndex] === 0) cells[boardIndex] = value;
      });
    }
    forEachBlock(matrix, (bx, by, value) => {
      const boardIndex = (y + by) * BOARD_WIDTH + x + bx;
      if (boardIndex >= 0 && boardIndex < cells.length) cells[boardIndex] = value;
    });
  }

  return cells;
});

const boardIndexes = computed(() =>
  Array.from({ length: BOARD_WIDTH * BOARD_HEIGHT }, (_, index) => index)
);

const nextPieces = computed(() => {
  const game = currentGame.value;
  if (!game || pieceSequence.length === 0) return [];
  const result = [];
  for (let i = 0; i < 3; i += 1) {
    const index = game.nextIndex + i;
    if (index < pieceSequence.length) {
      result.push({ type: pieceSequence[index], matrix: PIECE_MATRICES[pieceSequence[index]] });
    }
  }
  return result;
});

const elapsedText = computed(() => {
  const game = currentGame.value;
  if (!game || !game.startedAt) return "00:00";
  const startedAt = new Date(game.startedAt).getTime();
  if (!Number.isFinite(startedAt)) return "00:00";
  const end = game.status === "over" && game.updatedAt
    ? new Date(game.updatedAt).getTime()
    : nowTick.value;
  const seconds = Math.max(0, Math.floor((end - startedAt) / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
});

function bestFor(difficulty) {
  return personalBests.value.find((item) => item.difficulty === difficulty) || null;
}

function forEachBlock(matrix, handler) {
  for (let row = 0; row < matrix.length; row += 1) {
    for (let col = 0; col < matrix[row].length; col += 1) {
      if (matrix[row][col] > 0) handler(col, row, matrix[row][col]);
    }
  }
}

function collides(board, matrix, offsetX, offsetY) {
  let hit = false;
  forEachBlock(matrix, (bx, by) => {
    if (hit) return;
    const x = offsetX + bx;
    const y = offsetY + by;
    if (x < 0 || x >= BOARD_WIDTH || y >= BOARD_HEIGHT) {
      hit = true;
      return;
    }
    if (y >= 0 && board[y * BOARD_WIDTH + x] > 0) hit = true;
  });
  return hit;
}

function rotateMatrix(matrix) {
  const size = matrix.length;
  const rotated = Array.from({ length: size }, () => Array.from({ length: size }, () => 0));
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      rotated[col][size - 1 - row] = matrix[row][col];
    }
  }
  return rotated;
}

function ensureSequence(seed, length) {
  if (pieceSequence.length < length) {
    pieceSequence = buildPieceSequence(seed, Math.max(length + 21, 42));
  }
}

function decorateGame(item) {
  if (!item) return null;
  return {
    ...item,
    board: Array.isArray(item.board) ? [...item.board] : [],
    score: Number(item.score) || 0,
    lines: Number(item.lines) || 0,
    level: Number(item.level) || 1,
    nextIndex: Number(item.nextIndex) || 0,
    revision: Number(item.revision) || 1,
    seed: Number(item.seed) || 1
  };
}

async function loadData(options = {}) {
  const requestId = ++loadRequestId;
  if (!options.background) isLoading.value = true;
  try {
    const data = await getTetrisData(props.sessionToken);
    if (isUnmounted || requestId !== loadRequestId) return;
    if (Array.isArray(data.presets) && data.presets.length > 0) {
      presets.value = data.presets;
    }
    const gamesMap = { casual: null, classic: null, blitz: null };
    (data.progress || []).forEach((item) => {
      if (Object.hasOwn(gamesMap, item.difficulty)) gamesMap[item.difficulty] = decorateGame(item);
    });
    Object.keys(games).forEach((key) => {
      games[key] = gamesMap[key];
    });
    personalBests.value = Array.isArray(data.personalBests) ? data.personalBests : [];
    serverAllowsLeaderboard.value = data.canViewLeaderboard === true;
    errorMessage.value = "";
    resumeRuntime();
  } catch (error) {
    if (!isUnmounted && requestId === loadRequestId) {
      errorMessage.value = error.message || "读取俄罗斯方块进度失败。";
    }
  } finally {
    if (!isUnmounted && requestId === loadRequestId) isLoading.value = false;
  }
}

async function loadLeaderboard() {
  if (!canViewLeaderboard.value) return;
  const requestId = ++leaderboardRequestId;
  isLeaderboardLoading.value = true;
  try {
    const data = await getTetrisLeaderboard(props.sessionToken, selectedDifficulty.value, 20);
    if (isUnmounted || requestId !== leaderboardRequestId) return;
    leaderboard.value = Array.isArray(data.items) ? data.items : [];
  } catch (error) {
    if (!isUnmounted && requestId === leaderboardRequestId) {
      leaderboard.value = [];
      if (error.status !== 403) errorMessage.value = error.message || "读取俄罗斯方块排行榜失败。";
    }
  } finally {
    if (!isUnmounted && requestId !== leaderboardRequestId) isLeaderboardLoading.value = false;
  }
}

const canViewLeaderboard = computed(() => props.canViewLeaderboard && serverAllowsLeaderboard.value);

function stopGravity() {
  if (gravityTimer) {
    clearTimeout(gravityTimer);
    gravityTimer = null;
  }
}

function scheduleGravity() {
  stopGravity();
  if (!isRunning.value) return;
  gravityTimer = setTimeout(() => {
    gravityTimer = null;
    stepDown();
    if (!isUnmounted) scheduleGravity();
  }, gravityMs.value);
}

function spawnPiece() {
  const game = currentGame.value;
  if (!game || game.status !== "playing") return;
  ensureSequence(game.seed, game.nextIndex + 1);
  const type = pieceSequence[game.nextIndex];
  const matrix = PIECE_MATRICES[type].map((row) => [...row]);
  games[selectedDifficulty.value] = { ...game, nextIndex: game.nextIndex + 1 };
  const spawnX = Math.floor((BOARD_WIDTH - matrix.length) / 2);
  if (collides(currentGame.value.board, matrix, spawnX, 0)) {
    currentPiece.value = { type, matrix, x: spawnX, y: 0 };
    endGame();
    return;
  }
  currentPiece.value = { type, matrix, x: spawnX, y: 0 };
}

function resumeRuntime() {
  const game = currentGame.value;
  currentPiece.value = null;
  stopGravity();
  if (!game || game.status !== "playing") return;
  isPaused.value = false;
  ensureSequence(game.seed, game.nextIndex + 1);
  spawnPiece();
  scheduleGravity();
}

function clearLineAnimation(rows) {
  // 简单起见直接在锁定时清行；行消失的闪烁由 CSS 过渡体现。
  return rows;
}

function lockPiece() {
  const game = currentGame.value;
  const piece = currentPiece.value;
  if (!game || !piece) return;
  const board = [...game.board];
  forEachBlock(piece.matrix, (bx, by, value) => {
    const y = piece.y + by;
    const x = piece.x + bx;
    if (y >= 0 && y < BOARD_HEIGHT && x >= 0 && x < BOARD_WIDTH) {
      board[y * BOARD_WIDTH + x] = value;
    }
  });

  // 消行
  let clearedLines = 0;
  for (let row = BOARD_HEIGHT - 1; row >= 0; row -= 1) {
    const rowFull = Array.from({ length: BOARD_WIDTH }, (_, col) => board[row * BOARD_WIDTH + col])
      .every((value) => value > 0);
    if (rowFull) {
      board.splice(row * BOARD_WIDTH, BOARD_WIDTH);
      board.unshift(...Array.from({ length: BOARD_WIDTH }, () => 0));
      clearedLines += 1;
    }
  }

  let { score, lines, level } = game;
  score += LINE_SCORES[clearedLines] * level;
  lines += clearedLines;
  const nextLevel = Math.min(15, 1 + Math.floor(lines / currentPreset.value.levelStep));
  if (nextLevel > level) level = nextLevel;

  // 快照在生成新方块之前：nextIndex 指向待生成块，恢复时直接 spawn。
  const snapshot = {
    board: [...board],
    score,
    lines,
    level,
    nextIndex: game.nextIndex
  };
  games[selectedDifficulty.value] = { ...game, ...snapshot };
  clearLineAnimation(clearedLines);
  // 消行触觉反馈：单行轻震，多行连震更强。
  if (clearedLines >= 2) vibrate([25, 30, 25]);
  else if (clearedLines === 1) vibrateLight();

  // 顶部溢出判定：锁定块有格子停在棋盘上方则结束。
  let overflow = false;
  forEachBlock(piece.matrix, (bx, by) => {
    if (piece.y + by < 0) overflow = true;
  });

  scheduleSave();
  if (overflow) {
    endGame();
    return;
  }
  spawnPiece();
  if (currentGame.value?.status === "playing") scheduleGravity();
}

function stepDown() {
  const game = currentGame.value;
  const piece = currentPiece.value;
  if (!game || !piece || game.status !== "playing" || isPaused.value) return;
  if (!collides(game.board, piece.matrix, piece.x, piece.y + 1)) {
    currentPiece.value = { ...piece, y: piece.y + 1 };
  } else {
    lockPiece();
  }
}

function moveHorizontal(delta) {
  const game = currentGame.value;
  const piece = currentPiece.value;
  if (!game || !piece || game.status !== "playing" || isPaused.value) return;
  if (!collides(game.board, piece.matrix, piece.x + delta, piece.y)) {
    currentPiece.value = { ...piece, x: piece.x + delta };
  }
}

function rotate() {
  const game = currentGame.value;
  const piece = currentPiece.value;
  if (!game || !piece || game.status !== "playing" || isPaused.value) return;
  const rotated = rotateMatrix(piece.matrix);
  // 简单踢墙：依次尝试原位、左右各 1-2 格偏移。
  const kicks = [0, -1, 1, -2, 2];
  for (const kick of kicks) {
    if (!collides(game.board, rotated, piece.x + kick, piece.y)) {
      currentPiece.value = { ...piece, matrix: rotated, x: piece.x + kick };
      return;
    }
  }
}

function softDrop() {
  const game = currentGame.value;
  const piece = currentPiece.value;
  if (!game || !piece || game.status !== "playing" || isPaused.value) return;
  if (!collides(game.board, piece.matrix, piece.x, piece.y + 1)) {
    currentPiece.value = { ...piece, y: piece.y + 1 };
    games[selectedDifficulty.value] = { ...game, score: game.score + 1 };
  } else {
    lockPiece();
  }
  scheduleGravity();
}

function hardDrop() {
  const game = currentGame.value;
  const piece = currentPiece.value;
  if (!game || !piece || game.status !== "playing" || isPaused.value) return;
  let dropY = piece.y;
  let distance = 0;
  while (!collides(game.board, piece.matrix, piece.x, dropY + 1)) {
    dropY += 1;
    distance += 1;
  }
  currentPiece.value = { ...piece, y: dropY };
  games[selectedDifficulty.value] = { ...game, score: game.score + distance * 2 };
  lockPiece();
  scheduleGravity();
}

function togglePause() {
  const game = currentGame.value;
  if (!game || game.status !== "playing") return;
  isPaused.value = !isPaused.value;
  if (isPaused.value) {
    stopGravity();
    flushSave();
  } else {
    scheduleGravity();
  }
}

function buildSnapshot(includeCurrent = false) {
  const game = currentGame.value;
  if (!game) return null;
  const snapshot = {
    board: [...game.board],
    score: game.score,
    lines: game.lines,
    level: game.level,
    nextIndex: game.nextIndex
  };
  if (includeCurrent && currentPiece.value) {
    // 把当前活动方块也折算进棋盘，并回退 nextIndex，恢复时重新 spawn。
    const piece = currentPiece.value;
    forEachBlock(piece.matrix, (bx, by, value) => {
      const y = piece.y + by;
      const x = piece.x + bx;
      if (y >= 0 && y < BOARD_HEIGHT && x >= 0 && x < BOARD_WIDTH) {
        snapshot.board[y * BOARD_WIDTH + x] = value;
      }
    });
    snapshot.nextIndex = Math.max(0, snapshot.nextIndex - 1);
  }
  return snapshot;
}

function enqueueSave(action, keepalive = false) {
  const game = currentGame.value;
  if (!game) return;
  const payload = {
    type: action,
    revision: game.revision,
    state: pendingSnapshot || buildSnapshot(action === "end")
  };
  pendingSnapshot = null;
  if (!payload.state) return;

  saveChain = saveChain.then(async () => {
    const latest = currentGame.value;
    if (!latest || isUnmounted) return;
    try {
      const result = await saveTetrisGame(props.sessionToken, latest.gameId, {
        ...payload,
        keepalive
      });
      if (!isUnmounted && result.item) {
        // 仅在本地仍是同一对局时更新 revision，避免覆盖后续本地状态。
        if (currentGame.value?.gameId === result.item.gameId) {
          games[selectedDifficulty.value] = {
            ...currentGame.value,
            revision: result.item.revision
          };
        }
        if (result.completed && result.score) {
          saveMessage.value = `本局 ${result.score.score} 分 · ${result.score.lines} 行`;
          if (result.personalBests) personalBests.value = result.personalBests;
        } else {
          saveMessage.value = "进度已保存";
        }
      }
    } catch (error) {
      if (!isUnmounted) {
        if (error.status === 409) {
          errorMessage.value = error.message || "俄罗斯方块进度已在其他页面更新。";
          await loadData({ background: true });
        } else if (error.status !== 404) {
          saveMessage.value = error.message || "保存失败，稍后重试。";
        }
      }
    }
  });
}

function scheduleSave() {
  if (!currentGame.value || currentGame.value.status !== "playing") return;
  pendingSnapshot = buildSnapshot(false);
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    enqueueSave("save");
  }, SAVE_DEBOUNCE_MS);
}

function flushSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (currentGame.value?.status === "playing") {
    pendingSnapshot = buildSnapshot(true);
    enqueueSave("save");
  }
}

function endGame() {
  const game = currentGame.value;
  if (!game || game.status !== "playing") return;
  stopGravity();
  vibrateLose();
  games[selectedDifficulty.value] = { ...game, status: "over" };
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  pendingSnapshot = buildSnapshot(false);
  enqueueSave("end");
}

async function selectDifficulty(difficulty) {
  if (difficulty === selectedDifficulty.value || isStarting.value || isLoading.value) return;
  flushSave();
  stopGravity();
  selectedDifficulty.value = difficulty;
  errorMessage.value = "";
  resumeRuntime();
  if (canViewLeaderboard.value) await loadLeaderboard();
}

// 难度卡横滑切换：触屏上左右滑动难度区直接切换难度。
const difficultyDeckRef = ref(null);
const difficultySwipe = useHorizontalSwipe(difficultyDeckRef, (direction) => {
  const keys = presets.value.map((item) => item.difficulty);
  const index = keys.indexOf(selectedDifficulty.value);
  if (index < 0) return;
  const next = (index + (direction === "left" ? 1 : -1) + keys.length) % keys.length;
  void selectDifficulty(keys[next]);
});

async function startGame() {
  if (isStarting.value) return;
  const difficulty = selectedDifficulty.value;
  isStarting.value = true;
  errorMessage.value = "";
  try {
    const result = await startTetrisGame(props.sessionToken, difficulty);
    if (isUnmounted) return;
    games[difficulty] = decorateGame(result.item);
    pieceSequence = [];
    isPaused.value = false;
    resumeRuntime();
    saveMessage.value = "新对局已保存";
  } catch (error) {
    if (!isUnmounted) {
      errorMessage.value = error.message || "新建俄罗斯方块对局失败。";
      if (error.status === 409) await loadData({ background: true });
    }
  } finally {
    if (!isUnmounted) isStarting.value = false;
  }
}

async function resetGame() {
  const game = currentGame.value;
  if (!game || isStarting.value) return;
  const shouldConfirm = game.status === "playing" && (game.score > 0 || game.lines > 0);
  if (shouldConfirm && !window.confirm("当前对局仍在进行，确认放弃并重新开局吗？放弃的对局不会计入成绩。")) return;

  stopGravity();
  isActingPause();
  try {
    await deleteTetrisGame(props.sessionToken, game.gameId, game.revision);
  } catch (error) {
    if (error.status !== 404) {
      errorMessage.value = error.message || "清除旧对局失败。";
      await loadData({ background: true });
      return;
    }
    // 404 表示对局已在其他页面结束，继续开新局。
  }
  games[selectedDifficulty.value] = null;
  currentPiece.value = null;
  await startGame();
}

function isActingPause() {
  // 占位：删除对局期间暂停重力即可。
  stopGravity();
}

function handleKeydown(event) {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target;
  if (target?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName)) return;
  if (event.key === "p" || event.key === "P") {
    event.preventDefault();
    togglePause();
    return;
  }
  if (!currentGame.value || currentGame.value.status !== "playing") return;
  switch (event.key) {
    case "ArrowLeft":
      event.preventDefault();
      moveHorizontal(-1);
      break;
    case "ArrowRight":
      event.preventDefault();
      moveHorizontal(1);
      break;
    case "ArrowDown":
      event.preventDefault();
      softDrop();
      break;
    case "ArrowUp":
    case "x":
    case "X":
      event.preventDefault();
      rotate();
      break;
    case " ":
      event.preventDefault();
      hardDrop();
      break;
    default:
      break;
  }
}

// 触屏手势：左右滑移动、上滑旋转、下滑软降、快速长滑硬降。
let touchStartX = 0;
let touchStartY = 0;
let touchStartTime = 0;

function handleTouchStart(event) {
  const touch = event.changedTouches[0];
  touchStartX = touch.clientX;
  touchStartY = touch.clientY;
  touchStartTime = Date.now();
}

function handleTouchEnd(event) {
  const touch = event.changedTouches[0];
  const deltaX = touch.clientX - touchStartX;
  const deltaY = touch.clientY - touchStartY;
  if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < 24) return;
  if (Math.abs(deltaX) > Math.abs(deltaY)) {
    moveHorizontal(deltaX > 0 ? 1 : -1);
    return;
  }
  if (deltaY < 0) {
    rotate();
    return;
  }
  const elapsed = Date.now() - touchStartTime;
  if (elapsed <= 220 && Math.abs(deltaY) >= 90) {
    hardDrop();
  } else {
    softDrop();
  }
}

onMounted(async () => {
  window.addEventListener("keydown", handleKeydown);
  difficultySwipe.bind();
  timerInterval = window.setInterval(() => {
    nowTick.value = Date.now();
  }, 1000);
  if (boardViewportRef.value && "ResizeObserver" in window) {
    resizeObserver = new ResizeObserver(() => recomputeCellSize());
    resizeObserver.observe(boardViewportRef.value);
  }
  window.addEventListener("resize", recomputeCellSize);
  await loadData();
  recomputeCellSize();
  if (canViewLeaderboard.value) await loadLeaderboard();
});

onBeforeUnmount(() => {
  isUnmounted = true;
  window.removeEventListener("keydown", handleKeydown);
  window.removeEventListener("resize", recomputeCellSize);
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
  stopGravity();
  if (timerInterval) clearInterval(timerInterval);
  if (saveTimer) clearTimeout(saveTimer);
  // 组件卸载时用 keepalive 尽力保存最后进度。
  if (currentGame.value?.status === "playing") {
    pendingSnapshot = buildSnapshot(true);
    enqueueSave("save", true);
  }
});

watch(() => props.canViewLeaderboard, (allowed) => {
  if (!allowed) {
    leaderboardRequestId += 1;
    leaderboard.value = [];
    isLeaderboardLoading.value = false;
  } else {
    serverAllowsLeaderboard.value = true;
    void loadLeaderboard();
  }
});
</script>

<template>
  <section class="tetris-page board-game-page" aria-labelledby="tetris-title">
    <div ref="difficultyDeckRef" class="difficulty-deck" aria-label="俄罗斯方块难度">
      <button
        v-for="preset in presets"
        :key="preset.difficulty"
        class="difficulty-card"
        :class="{ active: selectedDifficulty === preset.difficulty }"
        type="button"
        :disabled="isLoading || isStarting"
        :aria-pressed="selectedDifficulty === preset.difficulty"
        @click="selectDifficulty(preset.difficulty)"
      >
        <span class="difficulty-name">{{ preset.label }}</span>
        <span class="difficulty-spec">{{ preset.gravityMs }}ms 重力</span>
        <span class="difficulty-best">
          最高 {{ bestFor(preset.difficulty) ? bestFor(preset.difficulty).score : "----" }}
        </span>
      </button>
    </div>

    <div class="tetris-layout">
      <article class="tetris-console" :class="`status-${statusTone}`">
        <header class="console-header">
          <div class="console-brand">
            <span class="console-mark"><Blocks :size="18" stroke-width="2.2" /></span>
            <div>
              <h2 id="tetris-title">BLOCKS / 07</h2>
              <p>{{ currentPreset.label }}对局 · {{ statusLabel }}</p>
            </div>
          </div>

          <div class="console-meters">
            <div class="meter-block">
              <span><Medal :size="13" /> SCORE</span>
              <strong>{{ currentGame ? currentGame.score : 0 }}</strong>
            </div>
            <button
              class="reset-switch"
              type="button"
              :disabled="!currentGame || isStarting"
              :title="currentGame?.status === 'playing' ? '放弃并重新开始' : '再来一局'"
              @click="resetGame"
            >
              <RotateCcw :size="19" stroke-width="2" />
            </button>
            <div class="meter-block meter-time">
              <span><Timer :size="13" /> TIME</span>
              <strong>{{ elapsedText }}</strong>
            </div>
          </div>
        </header>

        <div class="console-control-row">
          <div class="status-lamp" :class="statusTone">
            <span></span>
            {{ statusLabel }}
          </div>
          <button
            v-if="currentGame?.status === 'playing'"
            class="pause-button"
            type="button"
            @click="togglePause"
          >
            <component :is="isPaused ? Play : Pause" :size="14" />
            {{ isPaused ? "继续" : "暂停" }}
          </button>
          <div v-if="currentGame?.status === 'playing'" class="progress-hint">
            <Rows3 :size="12" /> {{ currentGame.lines }} 行 · LV {{ currentGame.level }}
          </div>
          <p class="save-indicator" role="status" aria-live="polite">{{ saveMessage || "锁定后自动保存" }}</p>
        </div>

        <div ref="boardViewportRef" class="board-viewport">
          <div v-if="isLoading" class="board-loading">
            <LoaderCircle :size="28" class="spin" />
            正在读取断点进度
          </div>
          <template v-else>
            <div
              v-if="!currentGame"
              class="board-empty"
              role="button"
              tabindex="0"
              @click="startGame"
              @keydown.prevent.enter="startGame"
              @keydown.prevent.space="startGame"
            >
              <Blocks :size="34" stroke-width="1.8" />
              <strong>开始新的一局</strong>
              <p>键盘或触摸滑动操作，空格 / 快速下滑硬降</p>
            </div>
            <div v-else class="playfield-wrap" :style="{ '--cell': `${cellSize}px` }">
              <aside class="next-panel" aria-label="接下来的方块">
                <span class="next-caption">NEXT</span>
                <div
                  v-for="(piece, index) in nextPieces"
                  :key="`next-${index}`"
                  class="next-piece"
                  :class="{ dim: index > 0 }"
                >
                  <div
                    v-for="(row, rowIndex) in piece.matrix"
                    :key="`next-${index}-${rowIndex}`"
                    class="next-row"
                  >
                    <span
                      v-for="(cell, colIndex) in row"
                      :key="`next-${index}-${rowIndex}-${colIndex}`"
                      class="next-cell"
                      :class="cell > 0 ? `piece-${cell}` : 'next-blank'"
                    ></span>
                  </div>
                </div>
              </aside>

              <div
                class="piece-board"
                role="grid"
                aria-label="俄罗斯方块棋盘，10 列 20 行"
                @touchstart.passive="handleTouchStart"
                @touchend.passive="handleTouchEnd"
              >
                <span
                  v-for="(cell, index) in displayBoard"
                  :key="`cell-${index}`"
                  class="board-cell"
                  :class="cell > 0 ? `piece-${cell}` : ''"
                ></span>

                <div v-if="isPaused && currentGame.status === 'playing'" class="board-overlay">
                  <Pause :size="26" />
                  <strong>已暂停</strong>
                  <p>按 P 继续</p>
                </div>
                <div v-else-if="currentGame.status === 'over'" class="board-overlay">
                  <strong>游戏结束</strong>
                  <p>{{ currentGame.score }} 分 · {{ currentGame.lines }} 行 · LV {{ currentGame.level }}</p>
                  <button type="button" :disabled="isStarting" @click="resetGame">
                    <RotateCcw :size="15" />
                    再来一局
                  </button>
                </div>
              </div>
            </div>
          </template>
        </div>

        <footer class="console-footer">
          <div class="touch-dock" role="group" aria-label="触屏操作">
            <button
              type="button"
              class="touch-btn"
              :disabled="!isRunning"
              aria-label="左移一格"
              @pointerdown.prevent="moveHorizontal(-1)"
            >
              <ArrowLeft :size="20" stroke-width="2.2" />
            </button>
            <button
              type="button"
              class="touch-btn"
              :disabled="!isRunning"
              aria-label="右移一格"
              @pointerdown.prevent="moveHorizontal(1)"
            >
              <ArrowRight :size="20" stroke-width="2.2" />
            </button>
            <button
              type="button"
              class="touch-btn touch-primary"
              :disabled="!isRunning"
              aria-label="旋转方块"
              @pointerdown.prevent="rotate()"
            >
              <RotateCw :size="20" stroke-width="2.2" />
            </button>
            <button
              type="button"
              class="touch-btn"
              :disabled="!isRunning"
              aria-label="软降一格"
              @pointerdown.prevent="softDrop()"
            >
              <ArrowDown :size="20" stroke-width="2.2" />
            </button>
            <button
              type="button"
              class="touch-btn touch-primary"
              :disabled="!isRunning"
              aria-label="硬降到底"
              @pointerdown.prevent="hardDrop()"
            >
              <ArrowDownToLine :size="20" stroke-width="2.2" />
            </button>
          </div>
          <p class="footer-tip">
            <template v-if="!currentGame">点击上方区域开始，消行得分，撑得越久越快。</template>
            <template v-else-if="currentGame.status === 'playing'">← → 移动 / ↑ 旋转 / ↓ 软降 / 空格硬降 / P 暂停；触屏可滑动棋盘或用下方按键。</template>
            <template v-else>成绩已入库，点击"再来一局"继续。</template>
          </p>
        </footer>
      </article>

      <aside class="record-panel">
        <section class="personal-record-card">
          <div class="panel-heading">
            <div>
              <span class="eyebrow">PERSONAL FILE</span>
              <h3>我的最好成绩</h3>
            </div>
            <Medal :size="22" stroke-width="1.8" />
          </div>
          <div class="best-readout">
            <span>{{ currentPreset.label }}最高分</span>
            <strong>{{ bestFor(selectedDifficulty) ? bestFor(selectedDifficulty).score : "----" }}</strong>
            <small>{{ bestFor(selectedDifficulty) ? `${bestFor(selectedDifficulty).lines} 行 · LV ${bestFor(selectedDifficulty).level}` : "完成首局后记录" }}</small>
          </div>
          <div class="best-list">
            <div v-for="preset in presets" :key="preset.difficulty">
              <span>{{ preset.label }}</span>
              <b>{{ bestFor(preset.difficulty) ? bestFor(preset.difficulty).score : "暂无" }}</b>
            </div>
          </div>
        </section>

        <section v-if="canViewLeaderboard" class="leaderboard-card">
          <div class="panel-heading">
            <div>
              <span class="eyebrow">BLOCK RANK</span>
              <h3>{{ currentPreset.label }}排行榜</h3>
            </div>
            <Trophy :size="21" stroke-width="1.8" />
          </div>

          <div v-if="isLeaderboardLoading" class="rank-loading">
            <LoaderCircle :size="18" class="spin" />
            读取榜单
          </div>
          <ol v-else-if="leaderboard.length > 0" class="rank-list">
            <li
              v-for="(item, index) in leaderboard"
              :key="`${item.rank}-${item.displayName}-${item.score}-${index}`"
              :class="{ current: item.isCurrentUser }"
            >
              <span class="rank-number">{{ String(item.rank).padStart(2, "0") }}</span>
              <span class="rank-name" :title="item.displayName">{{ item.displayName }}</span>
              <strong>{{ item.score }}</strong>
              <small>{{ item.lines }}行</small>
            </li>
          </ol>
          <div v-else class="empty-rank">
            <Trophy :size="28" stroke-width="1.5" />
            <p>这个难度还没有成绩记录</p>
          </div>
        </section>

        <section v-else class="private-record-note">
          <ShieldCheck :size="20" />
          <div>
            <strong>个人记录模式</strong>
            <p>当前角色只显示自己的最好成绩。</p>
          </div>
        </section>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.tetris-page {
  --ink: #142421;
  --muted: #62736f;
  --mint: #0f766e;
  display: flex;
  min-height: 0;
  height: 100%;
  flex-direction: column;
  overflow: hidden;
  padding: 6px 8px 0;
  color: var(--ink);
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
}

.difficulty-deck {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 9px;
  max-width: 760px;
  width: 100%;
  flex: 0 0 auto;
  margin: 0 auto 8px;
}

.difficulty-card {
  position: relative;
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 2px 10px;
  overflow: hidden;
  border: 1px solid rgba(100, 116, 139, 0.22);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.72);
  padding: 7px 11px 6px;
  text-align: left;
  transition: border-color 160ms ease, background 160ms ease, transform 160ms ease;
}

.difficulty-card::before {
  position: absolute;
  inset: 0 auto 0 0;
  width: 3px;
  background: transparent;
  content: "";
}

.difficulty-card:hover {
  border-color: rgba(15, 118, 110, 0.38);
  background: rgba(240, 253, 250, 0.9);
  transform: translateY(-1px);
}

.difficulty-card.active {
  border-color: rgba(15, 118, 110, 0.5);
  background: #ecfdf8;
  box-shadow: 0 7px 20px rgba(15, 118, 110, 0.09);
}

.difficulty-card.active::before {
  background: #0f766e;
}

.difficulty-name {
  color: #173e38;
  font-size: 14px;
  font-weight: 800;
}

.difficulty-spec,
.difficulty-best {
  color: var(--muted);
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.02em;
}

.difficulty-spec {
  align-self: center;
  grid-row: 1;
  grid-column: 2;
}

.difficulty-best {
  grid-column: 1 / -1;
}

.game-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  max-width: 1120px;
  width: 100%;
  flex: 0 0 auto;
  margin: 0 auto 8px;
  border: 1px solid #fecaca;
  border-radius: 8px;
  background: #fff1f2;
  padding: 8px 12px;
  color: #9f1239;
  font-size: 12px;
  font-weight: 650;
}

.game-alert button {
  flex: 0 0 auto;
  border-bottom: 1px solid currentColor;
  font-weight: 800;
}

.tetris-layout {
  display: grid;
  width: 100%;
  min-height: 0;
  flex: 1 1 auto;
  grid-template-columns: minmax(0, 1fr) 286px;
  align-items: stretch;
  gap: 14px;
  overflow: hidden;
  max-width: 1220px;
  margin: 0 auto;
}

.tetris-console {
  display: grid;
  min-width: 0;
  min-height: 0;
  grid-template-rows: auto auto minmax(0, 1fr) auto;
  overflow: hidden;
  border: 1px solid rgba(70, 91, 86, 0.32);
  border-radius: 13px;
  background:
    linear-gradient(rgba(255, 255, 255, 0.72), rgba(250, 252, 249, 0.72)),
    repeating-linear-gradient(90deg, #e9eeea 0, #e9eeea 1px, transparent 1px, transparent 8px);
  box-shadow: 0 16px 38px rgba(44, 62, 57, 0.12);
}

.console-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  border-bottom: 1px solid rgba(78, 98, 93, 0.24);
  background: #e9efeb;
  padding: 11px 14px;
}

.console-brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.console-mark {
  display: grid;
  width: 36px;
  height: 36px;
  place-items: center;
  border: 1px solid rgba(15, 118, 110, 0.25);
  border-radius: 50%;
  background: #f8fffc;
  color: #0f766e;
  box-shadow: inset 0 0 0 4px #d9e7e1;
}

.console-brand h2 {
  margin: 0;
  color: #162420;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.08em;
}

.console-brand p {
  margin: 2px 0 0;
  color: #62736f;
  font-size: 11px;
  font-weight: 650;
}

.console-meters {
  display: flex;
  align-items: center;
  gap: 10px;
}

.meter-block {
  display: grid;
  gap: 1px;
  border: 1px solid rgba(78, 98, 93, 0.2);
  border-radius: 7px;
  background: #f4f7f4;
  padding: 4px 10px;
  text-align: center;
}

.meter-block span {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  color: #71827b;
  font-size: 9px;
  font-weight: 750;
  letter-spacing: 0.1em;
}

.meter-block strong {
  color: #162420;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 15px;
  font-weight: 700;
}

.reset-switch {
  display: grid;
  width: 36px;
  height: 36px;
  place-items: center;
  border: 1px solid rgba(78, 98, 93, 0.26);
  border-radius: 50%;
  background: #f8faf7;
  color: #3f504b;
  cursor: pointer;
  transition: transform 160ms ease, border-color 160ms ease, color 160ms ease;
}

.reset-switch:hover:not(:disabled) {
  border-color: rgba(15, 118, 110, 0.45);
  color: #0f766e;
  transform: rotate(-60deg);
}

.reset-switch:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.console-control-row {
  display: flex;
  align-items: center;
  gap: 12px;
  border-bottom: 1px solid rgba(78, 98, 93, 0.18);
  padding: 7px 14px;
}

.status-lamp {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  border: 1px solid rgba(78, 98, 93, 0.24);
  border-radius: 999px;
  background: #f4f7f4;
  padding: 3px 10px;
  color: #55655f;
  font-size: 11px;
  font-weight: 750;
}

.status-lamp span {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #94a3a0;
}

.status-lamp.playing span {
  background: #22b573;
  box-shadow: 0 0 6px rgba(34, 181, 115, 0.7);
}

.status-lamp.paused span {
  background: #f59e0b;
  box-shadow: 0 0 6px rgba(245, 158, 11, 0.7);
}

.status-lamp.won span {
  background: #64748b;
  box-shadow: 0 0 6px rgba(100, 116, 139, 0.7);
}

.pause-button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid rgba(78, 98, 93, 0.26);
  border-radius: 999px;
  background: #f6f9f6;
  padding: 3px 11px;
  color: #45564f;
  font-size: 11px;
  font-weight: 750;
  cursor: pointer;
  transition: border-color 140ms ease, color 140ms ease;
}

.pause-button:hover {
  border-color: rgba(15, 118, 110, 0.5);
  color: #0f766e;
}

.progress-hint {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #62736f;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 11px;
  font-weight: 650;
}

.save-indicator {
  margin: 0 0 0 auto;
  color: #8aa19a;
  font-size: 11px;
  font-weight: 650;
}

.board-viewport {
  display: grid;
  min-height: 0;
  place-items: center;
  padding: 12px;
}

.board-loading {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  color: #62736f;
  font-size: 13px;
  font-weight: 650;
}

.board-loading .spin,
.rank-loading .spin {
  animation: spin 900ms linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.board-empty {
  display: grid;
  width: min(340px, 80%);
  gap: 8px;
  place-items: center;
  border: 2px dashed rgba(15, 118, 110, 0.3);
  border-radius: 14px;
  padding: 34px 22px;
  color: #0f766e;
  cursor: pointer;
  transition: border-color 160ms ease, background 160ms ease, transform 160ms ease;
}

.board-empty:hover {
  border-color: rgba(15, 118, 110, 0.55);
  background: rgba(236, 253, 248, 0.6);
  transform: translateY(-2px);
}

.board-empty strong {
  font-size: 15px;
  font-weight: 800;
}

.board-empty p {
  margin: 0;
  color: #62736f;
  font-size: 12px;
  font-weight: 600;
}

.playfield-wrap {
  display: flex;
  align-items: flex-start;
  gap: 14px;
}

.next-panel {
  display: grid;
  gap: 8px;
  border: 1px solid rgba(70, 91, 86, 0.28);
  border-radius: 11px;
  background: rgba(255, 255, 255, 0.7);
  padding: 10px 12px;
}

.next-caption {
  color: #8aa19a;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 9px;
  font-weight: 750;
  letter-spacing: 0.14em;
}

.next-piece {
  display: grid;
  gap: 2px;
}

.next-piece.dim {
  opacity: 0.55;
}

.next-row {
  display: flex;
  gap: 2px;
}

.next-cell {
  width: calc(var(--cell, 24px) * 0.58);
  height: calc(var(--cell, 24px) * 0.58);
  border-radius: 3px;
}

.next-blank {
  background: transparent;
}

.piece-board {
  position: relative;
  display: grid;
  grid-template-columns: repeat(10, var(--cell, 24px));
  grid-auto-rows: var(--cell, 24px);
  gap: 1px;
  border: 1px solid rgba(70, 91, 86, 0.32);
  border-radius: 8px;
  background: #1d2b27;
  padding: 4px;
  box-shadow: inset 0 0 14px rgba(0, 0, 0, 0.35);
}

.board-cell {
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.045);
  transition: background 90ms linear;
}

.board-cell.piece-1 { background: #2dd4bf; }
.board-cell.piece-2 { background: #facc15; }
.board-cell.piece-3 { background: #c084fc; }
.board-cell.piece-4 { background: #4ade80; }
.board-cell.piece-5 { background: #f87171; }
.board-cell.piece-6 { background: #60a5fa; }
.board-cell.piece-7 { background: #fb923c; }

.next-cell.piece-1 { background: #2dd4bf; }
.next-cell.piece-2 { background: #facc15; }
.next-cell.piece-3 { background: #c084fc; }
.next-cell.piece-4 { background: #4ade80; }
.next-cell.piece-5 { background: #f87171; }
.next-cell.piece-6 { background: #60a5fa; }
.next-cell.piece-7 { background: #fb923c; }

.board-overlay {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: grid;
  gap: 6px;
  place-items: center;
  border-radius: 8px;
  background: rgba(13, 23, 20, 0.78);
  backdrop-filter: blur(2px);
  color: #f2fbf6;
  text-align: center;
}

.board-overlay strong {
  font-size: 18px;
  font-weight: 800;
  letter-spacing: 0.04em;
}

.board-overlay p {
  margin: 0;
  color: #c6ded3;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 12px;
  font-weight: 650;
}

.board-overlay button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  border: 1px solid rgba(255, 255, 255, 0.36);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.14);
  padding: 6px 16px;
  color: #fff;
  font-size: 12px;
  font-weight: 750;
  cursor: pointer;
  transition: background 160ms ease;
}

.board-overlay button:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.24);
}

.console-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  border-top: 1px solid rgba(78, 98, 93, 0.2);
  padding: 9px 14px;
}

.touch-dock {
  display: none;
  gap: 8px;
}

.touch-btn {
  display: grid;
  width: 46px;
  height: 46px;
  place-items: center;
  border: 1px solid rgba(70, 91, 86, 0.3);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.72);
  color: #37504a;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
  transition: background 120ms ease, transform 120ms ease, border-color 120ms ease;
}

.touch-btn:active:not(:disabled) {
  border-color: rgba(15, 118, 110, 0.55);
  background: rgba(236, 253, 248, 0.95);
  color: #0f766e;
  transform: scale(0.92);
}

.touch-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.touch-btn.touch-primary {
  border-color: rgba(15, 118, 110, 0.42);
  background: rgba(236, 253, 248, 0.85);
  color: #0f766e;
}

.footer-tip {
  margin: 0;
  color: #7d8f88;
  font-size: 11px;
  font-weight: 600;
}

.record-panel {
  display: grid;
  min-height: 0;
  gap: 12px;
  grid-template-rows: auto minmax(0, 1fr);
  overflow: hidden;
}

.personal-record-card,
.leaderboard-card {
  border: 1px solid rgba(70, 91, 86, 0.28);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.82);
  padding: 12px;
  box-shadow: 0 10px 26px rgba(44, 62, 57, 0.08);
}

.leaderboard-card {
  display: grid;
  min-height: 0;
  grid-template-rows: auto minmax(0, 1fr);
  overflow: hidden;
}

.panel-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
  color: #37504a;
}

.panel-heading h3 {
  margin: 1px 0 0;
  font-size: 14px;
  font-weight: 800;
}

.eyebrow {
  color: #8aa19a;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 9px;
  font-weight: 750;
  letter-spacing: 0.14em;
}

.best-readout {
  display: grid;
  gap: 2px;
  border: 1px dashed rgba(15, 118, 110, 0.32);
  border-radius: 10px;
  background: #f2faf6;
  padding: 10px 12px;
  margin-bottom: 9px;
}

.best-readout span {
  color: #62736f;
  font-size: 11px;
  font-weight: 700;
}

.best-readout strong {
  color: #0f766e;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 26px;
  font-weight: 800;
  line-height: 1.1;
}

.best-readout small {
  color: #8aa19a;
  font-size: 10px;
  font-weight: 650;
}

.best-list {
  display: grid;
  gap: 4px;
}

.best-list > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-radius: 6px;
  background: #f6f9f6;
  padding: 5px 10px;
  font-size: 11px;
  font-weight: 650;
}

.best-list span {
  color: #55655f;
}

.best-list b {
  color: #173e38;
  font-family: "SFMono-Regular", Consolas, monospace;
}

.rank-loading {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: #62736f;
  font-size: 12px;
  font-weight: 650;
}

.rank-list {
  display: grid;
  min-height: 0;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-y: auto;
}

.rank-list li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  border-radius: 7px;
  background: #f6f9f6;
  padding: 6px 9px;
  font-size: 11px;
}

.rank-list li.current {
  background: #e4f7ef;
  box-shadow: inset 0 0 0 1px rgba(15, 118, 110, 0.3);
}

.rank-number {
  color: #9fb2ab;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 10px;
  font-weight: 750;
}

.rank-list li.current .rank-number {
  color: #0f766e;
}

.rank-name {
  overflow: hidden;
  color: #2c3f39;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rank-list strong {
  color: #173e38;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-weight: 750;
}

.rank-list small {
  color: #8aa19a;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 10px;
}

.empty-rank {
  display: grid;
  gap: 6px;
  place-items: center;
  color: #9fb2ab;
  padding: 22px 0;
}

.empty-rank p {
  margin: 0;
  font-size: 11px;
  font-weight: 650;
}

.private-record-note {
  display: flex;
  align-items: center;
  gap: 10px;
  border: 1px dashed rgba(78, 98, 93, 0.3);
  border-radius: 12px;
  padding: 14px;
  color: #55655f;
}

.private-record-note strong {
  display: block;
  color: #37504a;
  font-size: 12px;
  font-weight: 800;
}

.private-record-note p {
  margin: 2px 0 0;
  font-size: 11px;
}

@media (max-width: 1080px) {
  .tetris-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .record-panel {
    grid-template-rows: none;
  }
}

/* 触屏设备或窄屏：显示虚拟按键。 */
@media (pointer: coarse), (max-width: 620px) {
  .touch-dock {
    display: flex;
  }

  .console-footer {
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px 12px;
  }

  .footer-tip {
    width: 100%;
    text-align: center;
  }
}
</style>
