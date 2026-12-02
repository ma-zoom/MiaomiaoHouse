<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import {
  Bomb,
  Clock3,
  Flag,
  Gauge,
  LoaderCircle,
  Medal,
  MousePointer2,
  RotateCcw,
  ShieldCheck,
  Trophy
} from "@lucide/vue";
import {
  deleteMinesweeperGame,
  getMinesweeperData,
  getMinesweeperLeaderboard,
  saveMinesweeperGame,
  startMinesweeperGame
} from "../api/client.js";
import { vibrateAction, vibrateLose, vibrateWin } from "../utils/haptics.js";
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
  { difficulty: "beginner", label: "初级", rows: 9, cols: 9, mineCount: 10 },
  { difficulty: "intermediate", label: "中级", rows: 16, cols: 16, mineCount: 40 },
  { difficulty: "expert", label: "高级", rows: 16, cols: 30, mineCount: 99 }
];

const presets = ref(defaultPresets);
const selectedDifficulty = ref("beginner");
const games = reactive({ beginner: null, intermediate: null, expert: null });
const personalBests = ref([]);
const leaderboard = ref([]);
const serverAllowsLeaderboard = ref(false);
const isLoading = ref(true);
const isStarting = ref(false);
const isActing = ref(false);
const isLeaderboardLoading = ref(false);
const flagMode = ref(false);
const errorMessage = ref("");
useAppToastSource(errorMessage, { type: "error", key: "minesweeper-error", actionLabel: "重新载入", onAction: loadData });
const saveMessage = ref("");
const nowTick = ref(Date.now());

let timerId = null;
let isUnmounted = false;
let leaderboardRequestId = 0;
let actionPromise = null;
let loadRequestId = 0;
let wantsTimerActive = true;
const focusedCellIndex = ref(0);
const cellRefs = new Map();

const currentPreset = computed(() => {
  return presets.value.find((item) => item.difficulty === selectedDifficulty.value)
    || defaultPresets[0];
});
const currentGame = computed(() => games[selectedDifficulty.value]);
const boardRows = computed(() => currentGame.value?.rows || currentPreset.value.rows);
const boardCols = computed(() => currentGame.value?.cols || currentPreset.value.cols);
const boardCellCount = computed(() => boardRows.value * boardCols.value);
const boardIndexes = computed(() => Array.from({ length: boardCellCount.value }, (_, index) => index));
const revealedSet = computed(() => new Set(currentGame.value?.revealed || []));
const flaggedSet = computed(() => new Set(currentGame.value?.flagged || []));
const remainingMines = computed(() => {
  const mineCount = currentGame.value?.mineCount || currentPreset.value.mineCount;
  return Math.max(0, mineCount - (currentGame.value?.flagged.length || 0));
});
const elapsedMs = computed(() => getDisplayedElapsed(currentGame.value));
const statusLabel = computed(() => {
  if (isStarting.value) return "布置雷区";
  if (!currentGame.value) return "等待开局";
  if (isActing.value) return "同步操作";
  if (currentGame.value.status === "won") return "清场完成";
  if (currentGame.value.status === "lost") return "触雷结束";
  return "排雷进行中";
});
const statusTone = computed(() => {
  if (currentGame.value?.status === "won") return "won";
  if (currentGame.value?.status === "lost") return "lost";
  return currentGame.value ? "playing" : "idle";
});
const boardStyle = computed(() => ({
  "--board-cols": boardCols.value,
  "--cell-size": boardCols.value >= 30 ? "30px" : boardCols.value >= 16 ? "34px" : "42px"
}));
const currentBest = computed(() => personalBests.value.find(
  (item) => item.difficulty === selectedDifficulty.value
));
const canViewLeaderboard = computed(() => props.canViewLeaderboard && serverAllowsLeaderboard.value);

function decorateGame(item) {
  if (!item) return null;
  return {
    ...item,
    mines: Array.isArray(item.mines) ? [...item.mines] : [],
    revealed: Array.isArray(item.revealed) ? [...item.revealed] : [],
    flagged: Array.isArray(item.flagged) ? [...item.flagged] : [],
    numbers: item.numbers && typeof item.numbers === "object" ? { ...item.numbers } : {},
    explodedIndex: item.explodedIndex ?? null,
    elapsedMs: Number(item.elapsedMs) || 0,
    revision: Number(item.revision) || 1,
    timerActive: item.timerActive === true,
    activeSince: item.activeSince || null,
    persisted: item.status !== "won"
  };
}

function getDisplayedElapsed(game) {
  nowTick.value;
  if (!game) return 0;
  if (game.timerActive && game.activeSince) {
    const activeSince = new Date(game.activeSince).getTime();
    if (Number.isFinite(activeSince)) {
      return Math.max(0, Math.round(game.elapsedMs + Date.now() - activeSince));
    }
  }
  return Math.max(0, Number(game.elapsedMs) || 0);
}

async function loadData(options = {}) {
  const requestId = ++loadRequestId;
  while (actionPromise) await actionPromise.catch(() => {});
  if (!options.skipPause) await pauseCurrentGame({ background: true });
  if (!options.background) isLoading.value = true;
  if (!options.preserveMessage) errorMessage.value = "";
  try {
    const data = await getMinesweeperData(props.sessionToken);
    if (isUnmounted || requestId !== loadRequestId) return;
    presets.value = Array.isArray(data.presets) && data.presets.length > 0
      ? data.presets
      : defaultPresets;
    Object.keys(games).forEach((key) => {
      games[key] = null;
    });
    (data.progress || []).forEach((item) => {
      if (Object.hasOwn(games, item.difficulty)) games[item.difficulty] = decorateGame(item);
    });
    await pauseCurrentGame({ background: true });
    personalBests.value = Array.isArray(data.personalBests) ? data.personalBests : [];
    serverAllowsLeaderboard.value = data.canViewLeaderboard === true;
    if (canViewLeaderboard.value) await loadLeaderboard();
  } catch (error) {
    if (!isUnmounted && requestId === loadRequestId) {
      errorMessage.value = error.message || "扫雷数据加载失败。";
    }
  } finally {
    if (!isUnmounted && requestId === loadRequestId) {
      isLoading.value = false;
      wantsTimerActive = !document.hidden;
      await syncTimerState({ background: true });
    }
  }
}

async function loadLeaderboard() {
  if (!canViewLeaderboard.value) return;
  const requestId = ++leaderboardRequestId;
  const difficulty = selectedDifficulty.value;
  isLeaderboardLoading.value = true;
  try {
    const data = await getMinesweeperLeaderboard(
      props.sessionToken,
      difficulty,
      20
    );
    if (requestId === leaderboardRequestId && difficulty === selectedDifficulty.value) {
      leaderboard.value = Array.isArray(data.items) ? data.items : [];
    }
  } catch (error) {
    if (requestId !== leaderboardRequestId) return;
    if (error.status === 403) {
      serverAllowsLeaderboard.value = false;
      leaderboard.value = [];
    } else {
      errorMessage.value = error.message || "排行榜加载失败。";
    }
  } finally {
    if (requestId === leaderboardRequestId) isLeaderboardLoading.value = false;
  }
}

async function selectDifficulty(difficulty) {
  if (difficulty === selectedDifficulty.value || isStarting.value || isActing.value || isLoading.value) return;
  wantsTimerActive = false;
  await syncTimerState();
  selectedDifficulty.value = difficulty;
  flagMode.value = false;
  errorMessage.value = "";
  focusedCellIndex.value = 0;
  wantsTimerActive = true;
  await syncTimerState();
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

function adjacentMineCount(index, game = currentGame.value) {
  return Number(game?.numbers?.[index] ?? 0);
}

async function startGame(firstIndex) {
  if (isStarting.value || isActing.value) return;
  const difficulty = selectedDifficulty.value;
  isStarting.value = true;
  errorMessage.value = "";
  try {
    const result = await startMinesweeperGame(
      props.sessionToken,
      difficulty,
      firstIndex
    );
    const game = decorateGame(result.item);
    if (isUnmounted) {
      await saveMinesweeperGame(props.sessionToken, game.gameId, {
        type: "pause",
        revision: game.revision,
        keepalive: true
      }).catch(() => {});
      return;
    }
    games[difficulty] = game;
    flagMode.value = false;
    saveMessage.value = "新雷区已保存";
    await syncTimerState({ background: true });
  } catch (error) {
    errorMessage.value = error.message || "新建扫雷对局失败。";
  } finally {
    isStarting.value = false;
  }
}

async function performAction(game, type, index = null, options = {}) {
  if (!game || game.status !== "playing") return null;
  while (actionPromise) await actionPromise.catch(() => {});
  const latestGame = games[game.difficulty];
  if (!latestGame || latestGame.gameId !== game.gameId || latestGame.status !== "playing") return null;
  game = latestGame;
  if (type === "sync_timer") {
    type = wantsTimerActive && !document.hidden && !isUnmounted ? "resume" : "pause";
  }
  if (type === "pause" && !game.timerActive) return null;
  if (type === "resume" && game.timerActive) return null;
  if (isUnmounted && type !== "pause") return null;
  const difficulty = game.difficulty;
  const payload = { type, revision: game.revision };
  if (index !== null) payload.index = index;
  if (options.keepalive) payload.keepalive = true;
  if (!options.background) isActing.value = true;
  const requestPromise = saveMinesweeperGame(props.sessionToken, game.gameId, payload);
  actionPromise = requestPromise;
  try {
    const result = await requestPromise;
    if (result.item) games[difficulty] = decorateGame(result.item);
    if (result.completed) {
      if (result.item) {
        const wonGame = decorateGame(result.item);
        wonGame.status = "won";
        wonGame.persisted = false;
        wonGame.timerActive = false;
        games[difficulty] = wonGame;
      } else {
        games[difficulty] = null;
      }
      personalBests.value = Array.isArray(result.personalBests) ? result.personalBests : personalBests.value;
      saveMessage.value = "成绩已写入数据库";
      if (canViewLeaderboard.value) void loadLeaderboard();
    } else {
      saveMessage.value = type === "pause" ? "进度已暂停" : "操作已保存";
    }
    return result;
  } catch (error) {
    if (!isUnmounted) {
      errorMessage.value = error.message || "扫雷操作失败。";
      if (error.status === 409) {
        if (actionPromise === requestPromise) actionPromise = null;
        await loadData({ preserveMessage: true, background: true, skipPause: true });
      }
    }
    throw error;
  } finally {
    if (actionPromise === requestPromise) actionPromise = null;
    if (!options.background) isActing.value = false;
  }
}

async function pauseCurrentGame(options = {}) {
  wantsTimerActive = false;
  await syncTimerState(options);
}

async function resumeCurrentGame(options = {}) {
  wantsTimerActive = true;
  await syncTimerState(options);
}

async function syncTimerState(options = {}) {
  const game = currentGame.value;
  if (!game || game.status !== "playing") return;
  try {
    await performAction(game, "sync_timer", null, options);
  } catch {
    // 错误信息由 performAction 统一处理。
  }
}

async function revealCell(index) {
  if (isLoading.value || isStarting.value || isActing.value) return;
  const game = currentGame.value;
  if (!game) {
    await startGame(index);
    return;
  }
  if (game.status !== "playing") return;
  if (flagMode.value) {
    await toggleFlag(index);
    return;
  }
  if (game.flagged.includes(index)) return;

  if (game.revealed.includes(index)) {
    if (adjacentMineCount(index, game) <= 0) return;
    await performAction(game, "chord", index);
  } else {
    await performAction(game, "reveal", index);
  }
  // 触觉反馈：触雷长震，胜利轻震（不支持震动的浏览器自动跳过）。
  const status = currentGame.value?.status;
  if (status === "lost") vibrateLose();
  else if (status === "won") vibrateWin();
}

async function toggleFlag(index) {
  const game = currentGame.value;
  if (!game || game.status !== "playing" || game.revealed.includes(index) || isActing.value) return;
  await performAction(game, "toggle_flag", index);
}

function handleContextMenu(event, index) {
  event.preventDefault();
  // 触屏长按时部分浏览器会先触发 contextmenu：取消自身计时器，统一走这条路径，避免双次切换。
  if (longPressTimer) {
    clearLongPressTimer();
    suppressNextClick = true;
    lastLongPressAt = Date.now();
    vibrateAction();
    void toggleFlag(index);
    return;
  }
  if (Date.now() - lastLongPressAt < 700) return;
  if (!currentGame.value && !isStarting.value) return;
  void toggleFlag(index);
}

// 触屏长按插旗：按住 500ms 切换旗标，移动超过 10px 视为滚动而取消。
const LONG_PRESS_MS = 500;
let longPressTimer = null;
let longPressStartX = 0;
let longPressStartY = 0;
let suppressNextClick = false;
let lastLongPressAt = 0;

function clearLongPressTimer() {
  if (longPressTimer) {
    clearTimeout(longPressTimer);
    longPressTimer = null;
  }
}

function handleCellTouchStart(event, index) {
  const touch = event.changedTouches[0];
  longPressStartX = touch.clientX;
  longPressStartY = touch.clientY;
  clearLongPressTimer();
  // 插旗模式下点按本身就是插旗，未开局时点按负责开局，都无需长按。
  if (flagMode.value || !currentGame.value || currentGame.value.status !== "playing") return;
  longPressTimer = setTimeout(() => {
    longPressTimer = null;
    suppressNextClick = true;
    lastLongPressAt = Date.now();
    vibrateAction();
    void toggleFlag(index);
  }, LONG_PRESS_MS);
}

function handleCellTouchMove(event) {
  if (!longPressTimer) return;
  const touch = event.changedTouches[0];
  if (Math.abs(touch.clientX - longPressStartX) > 10
    || Math.abs(touch.clientY - longPressStartY) > 10) {
    clearLongPressTimer();
  }
}

function handleCellTouchEnd() {
  clearLongPressTimer();
}

function handleCellClick(index) {
  if (suppressNextClick) {
    suppressNextClick = false;
    return;
  }
  void revealCell(index);
}

async function resetGame() {
  const game = currentGame.value;
  if (!game || isStarting.value || isActing.value) return;
  const shouldConfirm = game.status === "playing" && game.revealed.length > 0;
  if (shouldConfirm && !window.confirm("当前难度仍在进行中，确认放弃并重新布置雷区吗？")) return;

  if (!game.persisted) {
    games[selectedDifficulty.value] = null;
    flagMode.value = false;
    return;
  }
  isActing.value = true;
  try {
    await deleteMinesweeperGame(props.sessionToken, game.gameId, game.revision);
    games[selectedDifficulty.value] = null;
    flagMode.value = false;
    saveMessage.value = "等待选择第一格";
  } catch (error) {
    if (error.status === 404) {
      games[selectedDifficulty.value] = null;
      saveMessage.value = "对局已在其他页面结束";
    } else {
      errorMessage.value = error.message || "清除旧对局失败。";
      await loadData({ preserveMessage: true, skipPause: true });
    }
  } finally {
    isActing.value = false;
  }
}

function cellState(index) {
  const game = currentGame.value;
  if (!game) return "covered";
  const isMine = currentGame.value?.mines?.includes(index) === true;
  const isRevealed = revealedSet.value.has(index);
  const isFlagged = flaggedSet.value.has(index);
  if (game.status === "lost" && index === game.explodedIndex) return "exploded";
  if (game.status === "lost" && isMine && isFlagged) return "correct-flag";
  if (game.status === "lost" && isMine) return "mine";
  if (game.status === "lost" && isFlagged && !isMine) return "wrong-flag";
  if (game.status === "won" && isMine) return "correct-flag";
  if (isFlagged) return "flagged";
  if (isRevealed) return "revealed";
  return "covered";
}

function cellLabel(index) {
  const state = cellState(index);
  const row = Math.floor(index / boardCols.value) + 1;
  const col = index % boardCols.value + 1;
  if (state === "flagged" || state === "correct-flag") return `第 ${row} 行第 ${col} 列，已插旗`;
  if (["mine", "exploded"].includes(state)) return `第 ${row} 行第 ${col} 列，地雷`;
  if (state === "revealed") return `第 ${row} 行第 ${col} 列，周围 ${adjacentMineCount(index)} 个雷`;
  return `第 ${row} 行第 ${col} 列，未翻开`;
}

function bestFor(difficulty) {
  return personalBests.value.find((item) => item.difficulty === difficulty) || null;
}

function formatDuration(value, showMilliseconds = false) {
  const totalMs = Math.max(0, Number(value) || 0);
  const totalSeconds = Math.floor(totalMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const base = hours > 0
    ? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
    : `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  return showMilliseconds ? `${base}.${String(Math.floor((totalMs % 1000) / 10)).padStart(2, "0")}` : base;
}

function handleVisibilityChange() {
  wantsTimerActive = !document.hidden;
  void syncTimerState({ background: true, keepalive: document.hidden });
}

function handlePageHide() {
  wantsTimerActive = false;
  void syncTimerState({ background: true, keepalive: true });
}

function handleModeShortcut(event) {
  const target = event.target;
  if (
    event.ctrlKey
    || event.metaKey
    || event.altKey
    || target?.isContentEditable
    || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName)
  ) return;

  const key = event.key.toLowerCase();
  if (key === "d") {
    event.preventDefault();
    flagMode.value = false;
  } else if (key === "f" && currentGame.value?.status === "playing") {
    event.preventDefault();
    flagMode.value = true;
  }
}

function setCellRef(element, index) {
  if (element) cellRefs.set(index, element);
  else cellRefs.delete(index);
}

function focusCell(index) {
  const normalized = Math.max(0, Math.min(boardCellCount.value - 1, index));
  focusedCellIndex.value = normalized;
  void nextTick(() => cellRefs.get(normalized)?.focus());
}

function handleCellKeydown(event, index) {
  const rowStart = Math.floor(index / boardCols.value) * boardCols.value;
  const rowEnd = Math.min(rowStart + boardCols.value - 1, boardCellCount.value - 1);
  const targets = {
    ArrowLeft: Math.max(rowStart, index - 1),
    ArrowRight: Math.min(rowEnd, index + 1),
    ArrowUp: index >= boardCols.value ? index - boardCols.value : index,
    ArrowDown: index + boardCols.value < boardCellCount.value ? index + boardCols.value : index,
    Home: rowStart,
    End: rowEnd
  };
  if (Object.hasOwn(targets, event.key)) {
    event.preventDefault();
    focusCell(targets[event.key]);
  }
}

onMounted(async () => {
  timerId = window.setInterval(() => {
    nowTick.value = Date.now();
  }, 250);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("pagehide", handlePageHide);
  window.addEventListener("keydown", handleModeShortcut);
  difficultySwipe.bind();
  await loadData();
});

onBeforeUnmount(() => {
  isUnmounted = true;
  wantsTimerActive = false;
  clearLongPressTimer();
  void syncTimerState({ background: true, keepalive: true });
  if (timerId) window.clearInterval(timerId);
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  window.removeEventListener("pagehide", handlePageHide);
  window.removeEventListener("keydown", handleModeShortcut);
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

defineExpose({
  pause: () => pauseCurrentGame()
});
</script>

<template>
  <section class="minesweeper-page" aria-labelledby="minesweeper-title">
    <div ref="difficultyDeckRef" class="difficulty-deck" aria-label="扫雷难度">
      <button
        v-for="preset in presets"
        :key="preset.difficulty"
        class="difficulty-card"
        :class="{ active: selectedDifficulty === preset.difficulty }"
        type="button"
        :disabled="isLoading || isStarting || isActing"
        :aria-pressed="selectedDifficulty === preset.difficulty"
        @click="selectDifficulty(preset.difficulty)"
      >
        <span class="difficulty-name">{{ preset.label }}</span>
        <span class="difficulty-spec">{{ preset.cols }} x {{ preset.rows }} / {{ preset.mineCount }} 雷</span>
        <span class="difficulty-best">
          最好 {{ bestFor(preset.difficulty) ? formatDuration(bestFor(preset.difficulty).durationMs, true) : "--:--.--" }}
        </span>
      </button>
    </div>

    <div class="minesweeper-layout">
      <article class="mine-console" :class="`status-${statusTone}`">
        <header class="console-header">
          <div class="console-brand">
            <span class="console-mark"><Bomb :size="18" stroke-width="2.2" /></span>
            <div>
              <h2 id="minesweeper-title">MINE / 01</h2>
              <p>{{ currentPreset.label }}雷区 · {{ statusLabel }}</p>
            </div>
          </div>

          <div class="console-meters">
            <div class="meter-block">
              <span><Bomb :size="13" /> REM</span>
              <strong>{{ String(remainingMines).padStart(3, "0") }}</strong>
            </div>
            <button
              class="reset-switch"
              type="button"
              :disabled="!currentGame || isStarting || isActing"
              :title="currentGame?.status === 'playing' ? '放弃并重新开始' : '再来一局'"
              @click="resetGame"
            >
              <RotateCcw :size="19" stroke-width="2" />
            </button>
            <div class="meter-block meter-time">
              <span><Clock3 :size="13" /> TIME</span>
              <strong>{{ formatDuration(elapsedMs) }}</strong>
            </div>
          </div>
        </header>

        <div class="console-control-row">
          <div class="status-lamp" :class="statusTone">
            <span></span>
            <span class="sr-only" aria-live="polite">{{ statusLabel }}</span>
            {{ statusLabel }}
          </div>
          <div class="input-mode" role="group" aria-label="格子操作模式">
            <button
              type="button"
              :class="{ active: !flagMode }"
              :aria-pressed="!flagMode"
              aria-keyshortcuts="D"
              @click="flagMode = false"
            >
              <MousePointer2 :size="14" />
              挖掘
              <kbd>D</kbd>
            </button>
            <button
              type="button"
              :class="{ active: flagMode }"
              :aria-pressed="flagMode"
              aria-keyshortcuts="F"
              :disabled="!currentGame || currentGame.status !== 'playing'"
              @click="flagMode = true"
            >
              <Flag :size="14" />
              插旗
              <kbd>F</kbd>
            </button>
          </div>
          <p class="save-indicator" role="status" aria-live="polite">{{ saveMessage || "每次操作自动保存" }}</p>
        </div>

        <div class="board-viewport">
          <div v-if="isLoading" class="board-loading">
            <LoaderCircle :size="28" class="spin" />
            正在读取断点进度
          </div>
          <div
            v-else
            class="mine-board"
            :class="{ 'flag-cursor': flagMode }"
            :style="boardStyle"
            role="grid"
            :aria-label="`${currentPreset.label}扫雷棋盘，${boardRows} 行 ${boardCols} 列`"
            :aria-rowcount="boardRows"
            :aria-colcount="boardCols"
          >
            <button
              v-for="index in boardIndexes"
              :key="index"
              :ref="(element) => setCellRef(element, index)"
              class="mine-cell"
              :class="[
                `cell-${cellState(index)}`,
                cellState(index) === 'revealed' ? `number-${adjacentMineCount(index)}` : ''
              ]"
              type="button"
              role="gridcell"
              :aria-label="cellLabel(index)"
              :disabled="isStarting || isActing"
              :tabindex="focusedCellIndex === index ? 0 : -1"
              :aria-rowindex="Math.floor(index / boardCols) + 1"
              :aria-colindex="(index % boardCols) + 1"
              @click="handleCellClick(index)"
              @contextmenu="handleContextMenu($event, index)"
              @touchstart.passive="handleCellTouchStart($event, index)"
              @touchmove.passive="handleCellTouchMove"
              @touchend.passive="handleCellTouchEnd"
              @touchcancel.passive="handleCellTouchEnd"
              @focus="focusedCellIndex = index"
              @keydown="handleCellKeydown($event, index)"
            >
              <Flag
                v-if="['flagged', 'correct-flag'].includes(cellState(index))"
                :size="Math.min(boardCols >= 30 ? 15 : 18, 18)"
                fill="currentColor"
              />
              <Bomb
                v-else-if="['mine', 'exploded'].includes(cellState(index))"
                :size="boardCols >= 30 ? 16 : 19"
                fill="currentColor"
              />
              <span v-else-if="cellState(index) === 'wrong-flag'" class="wrong-mark">x</span>
              <span v-else-if="cellState(index) === 'revealed' && adjacentMineCount(index) > 0">
                {{ adjacentMineCount(index) }}
              </span>
            </button>
          </div>
        </div>

        <footer class="console-footer">
          <p v-if="!currentGame"><ShieldCheck :size="15" /> 第一格永远安全，点击任意格开始计时。</p>
          <p v-else-if="currentGame.status === 'playing'"><Gauge :size="15" /> 右键或长按可插旗，数字周围旗数相符时再次点击可连开。</p>
          <p v-else-if="currentGame.status === 'lost'"><Bomb :size="15" /> 红色位置是触发点，检查旗标后重新布置雷区。</p>
          <p v-else><Trophy :size="15" /> 本局 {{ formatDuration(currentGame.elapsedMs, true) }}，成绩已进入个人记录。</p>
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
            <span>{{ currentPreset.label }}记录</span>
            <strong>{{ currentBest ? formatDuration(currentBest.durationMs, true) : "--:--.--" }}</strong>
            <small>{{ currentBest ? "胜局用时" : "完成首局后记录" }}</small>
          </div>
          <div class="best-list">
            <div v-for="preset in presets" :key="preset.difficulty">
              <span>{{ preset.label }}</span>
              <b>{{ bestFor(preset.difficulty) ? formatDuration(bestFor(preset.difficulty).durationMs, true) : "暂无" }}</b>
            </div>
          </div>
        </section>

        <section v-if="canViewLeaderboard" class="leaderboard-card">
          <div class="panel-heading">
            <div>
              <span class="eyebrow">CLEARANCE RANK</span>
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
              :key="`${item.rank}-${item.displayName}-${item.durationMs}-${index}`"
              :class="{ current: item.isCurrentUser }"
            >
              <span class="rank-number">{{ String(item.rank).padStart(2, "0") }}</span>
              <span class="rank-name" :title="item.displayName">{{ item.displayName }}</span>
              <strong>{{ formatDuration(item.durationMs, true) }}</strong>
            </li>
          </ol>
          <div v-else class="empty-rank">
            <Trophy :size="28" stroke-width="1.5" />
            <p>这个难度还没有通关记录</p>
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
.minesweeper-page {
  --ink: #142421;
  --muted: #62736f;
  --mint: #0f766e;
  --signal: #f59e0b;
  --danger: #dc4545;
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

.minesweeper-layout {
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

.mine-console {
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
  color: #19312c;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 0.12em;
}

.console-brand p {
  margin: 2px 0 0;
  color: #667770;
  font-size: 11px;
  font-weight: 650;
}

.console-meters {
  display: flex;
  align-items: center;
  gap: 7px;
}

.meter-block {
  display: grid;
  min-width: 74px;
  border: 1px solid #293b36;
  border-radius: 6px;
  background: #162420;
  padding: 5px 8px 4px;
  box-shadow: inset 0 0 10px rgba(0, 0, 0, 0.28);
}

.meter-block span {
  display: flex;
  align-items: center;
  gap: 4px;
  color: #93a69e;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 8px;
  font-weight: 800;
  letter-spacing: 0.1em;
}

.meter-block strong {
  color: #ffbd52;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 20px;
  font-variant-numeric: tabular-nums;
  font-weight: 800;
  line-height: 1;
  text-shadow: 0 0 8px rgba(245, 158, 11, 0.35);
}

.meter-time {
  min-width: 94px;
}

.reset-switch {
  display: grid;
  width: 39px;
  height: 39px;
  place-items: center;
  border: 1px solid #a9b7b2;
  border-radius: 7px;
  background: linear-gradient(#ffffff, #dce4e0);
  color: #36554d;
  box-shadow: 0 2px 0 #a4b0ac;
}

.reset-switch:hover:not(:disabled) {
  color: #0f766e;
  transform: translateY(1px);
  box-shadow: 0 1px 0 #a4b0ac;
}

.reset-switch:disabled {
  cursor: not-allowed;
  opacity: 0.42;
}

.console-control-row {
  display: flex;
  min-height: 40px;
  align-items: center;
  gap: 12px;
  border-bottom: 1px solid rgba(78, 98, 93, 0.18);
  background: rgba(246, 249, 246, 0.88);
  padding: 6px 14px;
}

.status-lamp {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #61716c;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.04em;
}

.status-lamp span {
  width: 8px;
  height: 8px;
  border: 1px solid rgba(0, 0, 0, 0.18);
  border-radius: 50%;
  background: #94a3b8;
  box-shadow: 0 0 0 3px rgba(148, 163, 184, 0.13);
}

.status-lamp.playing span {
  background: #10b981;
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.13), 0 0 8px rgba(16, 185, 129, 0.5);
}

.status-lamp.won span {
  background: #f59e0b;
  box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.13), 0 0 8px rgba(245, 158, 11, 0.5);
}

.status-lamp.lost span {
  background: #ef4444;
  box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.13), 0 0 8px rgba(239, 68, 68, 0.48);
}

.input-mode {
  display: inline-flex;
  border: 1px solid #ccd7d2;
  border-radius: 6px;
  background: #edf2ef;
  padding: 2px;
}

.input-mode button {
  display: inline-flex;
  height: 25px;
  align-items: center;
  gap: 4px;
  border-radius: 4px;
  padding: 0 8px;
  color: #687872;
  font-size: 10px;
  font-weight: 750;
}

.input-mode button.active {
  background: #ffffff;
  color: #0f766e;
  box-shadow: 0 1px 3px rgba(38, 57, 51, 0.14);
}

.input-mode kbd {
  display: inline-grid;
  min-width: 16px;
  height: 16px;
  place-items: center;
  border: 1px solid currentColor;
  border-radius: 3px;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 8px;
  line-height: 1;
  opacity: 0.65;
}

.save-indicator {
  margin: 0 0 0 auto;
  color: #82908c;
  font-size: 10px;
  font-weight: 650;
}

.board-viewport {
  display: grid;
  min-height: 0;
  place-items: center;
  overflow: auto;
  overscroll-behavior: contain;
  background:
    radial-gradient(circle at 50% 40%, rgba(255, 255, 255, 0.98), rgba(235, 241, 237, 0.88)),
    #edf2ef;
  padding: 12px;
  scrollbar-gutter: stable;
}

.board-loading {
  display: flex;
  align-items: center;
  gap: 9px;
  color: #64748b;
  font-size: 12px;
  font-weight: 700;
}

.mine-board {
  display: grid;
  grid-template-columns: repeat(var(--board-cols), var(--cell-size));
  width: max-content;
  border: 5px solid #71827b;
  border-top-color: #53645e;
  border-left-color: #53645e;
  border-radius: 4px;
  background: #71827b;
  box-shadow: 0 13px 24px rgba(44, 62, 57, 0.22), 0 0 0 1px #40514b;
}

.mine-cell {
  display: grid;
  width: var(--cell-size);
  height: var(--cell-size);
  place-items: center;
  border: 1px solid #8e9e98;
  border-top: 3px solid #f8fbf9;
  border-left: 3px solid #f8fbf9;
  border-right: 3px solid #7d8d87;
  border-bottom: 3px solid #7d8d87;
  border-radius: 0;
  background: #cad4cf;
  color: #263a34;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: calc(var(--cell-size) * 0.48);
  font-weight: 950;
  line-height: 1;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: manipulation;
}

.mine-cell:hover:not(:disabled):not(.cell-revealed) {
  background: #d8e6df;
}

.mine-cell:focus-visible {
  position: relative;
  z-index: 2;
  outline: 3px solid #14b8a6;
  outline-offset: -3px;
}

.mine-cell.cell-revealed,
.mine-cell.cell-mine,
.mine-cell.cell-exploded,
.mine-cell.cell-wrong-flag,
.mine-cell.cell-correct-flag {
  border: 1px solid #9aa9a3;
  background: #e4e9e6;
}

.mine-cell.cell-flagged {
  color: #c2414f;
}

.mine-cell.cell-correct-flag {
  background: #d7eee4;
  color: #08735f;
}

.mine-cell.cell-mine {
  color: #374c45;
}

.mine-cell.cell-exploded {
  background: #e75b5b;
  color: #fff7f7;
}

.mine-cell.cell-wrong-flag {
  background: #fee2e2;
  color: #be123c;
}

.wrong-mark {
  font-size: calc(var(--cell-size) * 0.58);
}

.mine-cell.number-1 { color: #1769aa; }
.mine-cell.number-2 { color: #138a5b; }
.mine-cell.number-3 { color: #c2413c; }
.mine-cell.number-4 { color: #5544a4; }
.mine-cell.number-5 { color: #9a4b1f; }
.mine-cell.number-6 { color: #087a83; }
.mine-cell.number-7 { color: #263238; }
.mine-cell.number-8 { color: #64748b; }

.flag-cursor .mine-cell.cell-covered {
  cursor: crosshair;
}

.console-footer {
  border-top: 1px solid rgba(78, 98, 93, 0.2);
  background: #edf2ef;
  padding: 8px 14px;
}

.console-footer p {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: #64736e;
  font-size: 10px;
  font-weight: 650;
}

.record-panel {
  display: grid;
  min-height: 0;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 12px;
  overflow: hidden;
}

.personal-record-card,
.leaderboard-card,
.private-record-note {
  overflow: hidden;
  border: 1px solid rgba(100, 116, 139, 0.22);
  border-radius: 11px;
  background: rgba(255, 255, 255, 0.82);
  box-shadow: 0 10px 28px rgba(44, 62, 57, 0.08);
}

.panel-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px solid rgba(100, 116, 139, 0.16);
  background: #f2f6f3;
  padding: 10px 12px;
  color: #496159;
}

.eyebrow {
  display: block;
  color: #83918c;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 8px;
  font-weight: 850;
  letter-spacing: 0.12em;
}

.panel-heading h3 {
  margin: 1px 0 0;
  color: #233c35;
  font-size: 13px;
  font-weight: 850;
}

.best-readout {
  display: grid;
  justify-items: center;
  padding: 16px 12px 13px;
}

.best-readout span,
.best-readout small {
  color: #7a8a84;
  font-size: 9px;
  font-weight: 750;
}

.best-readout strong {
  margin: 3px 0;
  color: #0f766e;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 27px;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.05em;
}

.best-list {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  border-top: 1px solid rgba(100, 116, 139, 0.14);
}

.best-list div {
  display: grid;
  gap: 2px;
  padding: 8px 5px;
  text-align: center;
}

.best-list div + div {
  border-left: 1px solid rgba(100, 116, 139, 0.14);
}

.best-list span {
  color: #82918c;
  font-size: 9px;
  font-weight: 750;
}

.best-list b {
  color: #334b44;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 9px;
}

.leaderboard-card {
  display: flex;
  min-height: 0;
  flex-direction: column;
}

.rank-loading,
.empty-rank {
  display: flex;
  min-height: 0;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: #81908b;
  font-size: 11px;
  font-weight: 650;
}

.empty-rank {
  flex-direction: column;
}

.empty-rank p {
  margin: 0;
}

.rank-list {
  min-height: 0;
  flex: 1 1 auto;
  overflow: auto;
  margin: 0;
  padding: 5px 7px 8px;
  list-style: none;
}

.rank-list li {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr) auto;
  align-items: center;
  gap: 7px;
  min-height: 34px;
  border-bottom: 1px dashed rgba(100, 116, 139, 0.17);
  padding: 0 5px;
}

.rank-list li.current {
  border-radius: 5px;
  background: #ecfdf5;
}

.rank-number {
  color: #94a39e;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 11px;
  font-weight: 850;
}

.rank-list li:nth-child(1) .rank-number { color: #ca8a04; }
.rank-list li:nth-child(2) .rank-number { color: #64748b; }
.rank-list li:nth-child(3) .rank-number { color: #b45309; }

.rank-name {
  overflow: hidden;
  color: #415650;
  font-size: 11px;
  font-weight: 720;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rank-list strong {
  color: #173e38;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.private-record-note {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 12px;
  color: #557068;
}

.private-record-note strong {
  color: #2f4d44;
  font-size: 11px;
}

.private-record-note p {
  margin: 2px 0 0;
  color: #788984;
  font-size: 10px;
  line-height: 1.5;
}

.spin {
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.dark .minesweeper-page {
  --ink: #e5eeea;
  --muted: #94a7a0;
}

.dark .difficulty-card,
.dark .personal-record-card,
.dark .leaderboard-card,
.dark .private-record-note {
  border-color: rgba(148, 163, 184, 0.2);
  background: rgba(28, 42, 38, 0.88);
}

.dark .difficulty-card.active {
  border-color: rgba(45, 212, 191, 0.46);
  background: rgba(17, 94, 89, 0.35);
}

.dark .difficulty-name,
.dark .panel-heading h3,
.dark .rank-list strong,
.dark .rank-name,
.dark .best-list b {
  color: #d8e9e3;
}

.dark .mine-console {
  border-color: rgba(148, 163, 184, 0.26);
  background: #1d2a26;
}

.dark .console-header,
.dark .console-footer,
.dark .panel-heading {
  border-color: rgba(148, 163, 184, 0.18);
  background: #263630;
}

.dark .console-brand h2,
.dark .console-brand p,
.dark .console-footer p {
  color: #c5d6d0;
}

.dark .console-control-row {
  border-color: rgba(148, 163, 184, 0.16);
  background: #1f2e29;
}

.dark .board-viewport {
  background: radial-gradient(circle at 50% 40%, #273a34, #18241f);
}

.dark .rank-list li.current {
  background: rgba(15, 118, 110, 0.27);
}

@media (max-width: 1080px) {
  .minesweeper-layout {
    grid-template-columns: minmax(0, 1fr) 220px;
  }

  .board-viewport {
    padding: 16px 12px;
  }
}

@media (max-width: 900px) {
  .minesweeper-layout {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(0, 1fr) auto;
  }

  .record-panel {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: 112px;
    gap: 8px;
  }

  .record-panel .best-readout {
    display: none;
  }

  .record-panel .panel-heading {
    padding: 7px 10px;
  }

  .record-panel .leaderboard-card {
    min-height: 0;
  }

  .record-panel .rank-list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    overflow: auto;
  }

  .private-record-note {
    align-self: start;
  }

}

@media (max-width: 820px) {
  .minesweeper-page {
    display: block;
    height: auto;
    overflow: visible;
    padding: 8px 0 0;
  }

  .minesweeper-layout {
    height: auto;
    overflow: visible;
  }

  .mine-console {
    height: auto;
  }

  .record-panel {
    grid-template-rows: auto;
    overflow: visible;
  }

  .record-panel .best-readout {
    display: grid;
  }

  .record-panel .rank-list {
    display: block;
    max-height: 300px;
    min-height: 190px;
  }

  .leaderboard-card {
    min-height: 250px;
  }

  .rank-loading,
  .empty-rank {
    min-height: 190px;
  }

  .board-viewport {
    min-height: 430px;
    max-height: none;
    justify-content: start;
  }
}

@media (max-width: 620px) {
  .difficulty-deck {
    gap: 6px;
  }

  .difficulty-card {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 1px;
    padding: 8px 7px 7px 9px;
  }

  .difficulty-name {
    font-size: 12px;
  }

  .difficulty-spec,
  .difficulty-best {
    max-width: 100%;
    overflow: hidden;
    font-size: 8px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .console-header {
    align-items: flex-start;
    padding: 9px;
  }

  .console-mark,
  .console-brand p {
    display: none;
  }

  .console-brand h2 {
    margin-top: 5px;
    font-size: 12px;
  }

  .console-meters {
    gap: 4px;
  }

  .meter-block {
    min-width: 59px;
    padding: 4px 5px;
  }

  .meter-time {
    min-width: 74px;
  }

  .meter-block strong {
    font-size: 16px;
  }

  .reset-switch {
    width: 34px;
    height: 34px;
  }

  .console-control-row {
    flex-wrap: wrap;
    gap: 6px 10px;
    padding: 6px 9px;
  }

  .save-indicator {
    width: 100%;
    margin-left: 0;
  }

  .board-viewport {
    min-height: 390px;
    padding: 12px 8px;
  }

  .mine-board {
    --cell-size: 29px !important;
  }

  .record-panel {
    grid-template-columns: 1fr;
  }

  .console-footer p {
    align-items: flex-start;
    line-height: 1.45;
  }
}

@media (prefers-reduced-motion: reduce) {
  .difficulty-card,
  .reset-switch {
    transition: none;
  }

  .spin {
    animation-duration: 1.8s;
  }
}
</style>
