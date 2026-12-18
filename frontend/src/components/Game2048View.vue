<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Crown,
  Grid2x2,
  LoaderCircle,
  Medal,
  RotateCcw,
  ShieldCheck,
  StopCircle,
  Trophy
} from "@lucide/vue";
import {
  delete2048Game,
  get2048Data,
  get2048Leaderboard,
  save2048Game,
  start2048Game
} from "../api/client.js";
import { vibrateLight, vibrateWin } from "../utils/haptics.js";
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
  { difficulty: "classic", label: "经典", size: 4, target: 2048 },
  { difficulty: "big", label: "宽域", size: 5, target: 2048 },
  { difficulty: "mini", label: "疾速", size: 3, target: 512 }
];

const presets = ref(defaultPresets);
const selectedDifficulty = ref("classic");
const games = reactive({ classic: null, big: null, mini: null });
const personalBests = ref([]);
const leaderboard = ref([]);
const serverAllowsLeaderboard = ref(false);
const isLoading = ref(true);
const isStarting = ref(false);
const isActing = ref(false);
const isLeaderboardLoading = ref(false);
const errorMessage = ref("");
useAppToastSource(errorMessage, { type: "error", key: "game-2048-error", actionLabel: "重新载入", onAction: loadData });
const saveMessage = ref("");

let isUnmounted = false;
let leaderboardRequestId = 0;
let actionPromise = null;
let loadRequestId = 0;
let touchStartX = 0;
let touchStartY = 0;
let nextTileId = 1;
let animCleanupTimer = null;
let pendingMergeTimer = null;

function cancelPendingMerge() {
  if (pendingMergeTimer) {
    clearTimeout(pendingMergeTimer);
    pendingMergeTimer = null;
  }
}

const currentPreset = computed(() => {
  return presets.value.find((item) => item.difficulty === selectedDifficulty.value)
    || defaultPresets[0];
});
const currentGame = computed(() => games[selectedDifficulty.value]);
const boardSize = computed(() => currentGame.value?.size || currentPreset.value.size);
const boardCells = computed(() => {
  const board = currentGame.value?.board;
  if (Array.isArray(board) && board.length === boardSize.value * boardSize.value) return board;
  return Array.from({ length: boardSize.value * boardSize.value }, () => 0);
});
const boardIndexes = computed(() => Array.from({ length: boardCells.value.length }, (_, index) => index));
const boardStyle = computed(() => ({
  "--board-size": boardSize.value,
  "--cell-limit": boardSize.value >= 5 ? "64px" : boardSize.value === 4 ? "76px" : "92px",
  "--cell-gap": "8px",
  "--board-pad": "8px"
}));
const statusLabel = computed(() => {
  if (isStarting.value) return "洗牌中";
  if (!currentGame.value) return "等待开局";
  if (currentGame.value.status === "over") return "本局结束";
  if (currentGame.value.won) return `已合成 ${currentGame.value.target}`;
  return "合并进行中";
});
const statusTone = computed(() => {
  if (!currentGame.value) return "idle";
  if (currentGame.value.status === "over") return "over";
  if (currentGame.value.won) return "won";
  return "playing";
});
const currentBest = computed(() => personalBests.value.find(
  (item) => item.difficulty === selectedDifficulty.value
));
const canViewLeaderboard = computed(() => props.canViewLeaderboard && serverAllowsLeaderboard.value);
const tiles = ref([]);

function buildTilesFromBoard(board, size) {
  if (!Array.isArray(board) || board.length === 0) return [];
  return board
    .map((value, index) => value > 0 ? {
      id: nextTileId++,
      value,
      row: Math.floor(index / size),
      col: index % size,
      isNew: false,
      isMerged: false
    } : null)
    .filter(Boolean);
}

function computeLocalMove(board, size, direction) {
  const destMap = new Map();
  const mergedTiles = new Map();
  const next = [...board];

  for (let lineIndex = 0; lineIndex < size; lineIndex += 1) {
    const indexes = [];
    for (let step = 0; step < size; step += 1) {
      if (direction === "left") indexes.push(lineIndex * size + step);
      else if (direction === "right") indexes.push(lineIndex * size + (size - 1 - step));
      else if (direction === "up") indexes.push(step * size + lineIndex);
      else indexes.push((size - 1 - step) * size + lineIndex);
    }

    const lineTiles = [];
    for (const idx of indexes) {
      if (next[idx] > 0) lineTiles.push({ value: next[idx], idx });
    }

    const result = [];
    let i = 0;
    let destPos = 0;
    while (i < lineTiles.length) {
      if (i + 1 < lineTiles.length && lineTiles[i].value === lineTiles[i + 1].value) {
        const toIdx = indexes[destPos];
        const mergedValue = lineTiles[i].value * 2;
        destMap.set(lineTiles[i].idx, toIdx);
        destMap.set(lineTiles[i + 1].idx, toIdx);
        mergedTiles.set(toIdx, mergedValue);
        result.push(mergedValue);
        i += 2;
      } else {
        const toIdx = indexes[destPos];
        destMap.set(lineTiles[i].idx, toIdx);
        result.push(lineTiles[i].value);
        i += 1;
      }
      destPos += 1;
    }

    while (result.length < indexes.length) result.push(0);
    for (let j = 0; j < indexes.length; j += 1) {
      next[indexes[j]] = result[j] || 0;
    }
  }

  const hasMovement = board.some((v, idx) => v !== next[idx]);
  return { newBoard: next, destMap, mergedTiles, hasMovement };
}

function reconcileTiles(serverBoard, size) {
  const newTiles = [];
  const usedIds = new Set();
  const tilesByPos = new Map();

  for (const tile of tiles.value) {
    const key = `${tile.row},${tile.col}`;
    if (!tilesByPos.has(key)) tilesByPos.set(key, []);
    tilesByPos.get(key).push(tile);
  }

  for (let i = 0; i < serverBoard.length; i += 1) {
    const value = serverBoard[i];
    if (value === 0) continue;
    const row = Math.floor(i / size);
    const col = i % size;
    const key = `${row},${col}`;
    const candidates = (tilesByPos.get(key) || []).filter((t) => !usedIds.has(t.id));

    if (candidates.length > 0) {
      let match = candidates.find((t) => t.value === value);
      if (!match) match = candidates.find((t) => t.value * 2 === value);
      if (!match) match = candidates[0];
      usedIds.add(match.id);
      newTiles.push({
        ...match,
        value,
        row,
        col,
        isNew: match.isNew,
        isMerged: match.isMerged || match.value !== value
      });
      continue;
    }

    newTiles.push({
      id: nextTileId++,
      value,
      row,
      col,
      isNew: true,
      isMerged: false
    });
  }

  tiles.value = newTiles;
}

function scheduleAnimCleanup() {
  if (animCleanupTimer) clearTimeout(animCleanupTimer);
  animCleanupTimer = setTimeout(() => {
    if (isUnmounted) return;
    tiles.value = tiles.value.map((t) => ({ ...t, isNew: false, isMerged: false }));
    animCleanupTimer = null;
  }, 260);
}

function applyLocalMerges(mergedTiles, size) {
  if (isUnmounted || mergedTiles.size === 0) return;
  const nextTiles = [];
  const appliedDests = new Set();

  for (const tile of tiles.value) {
    const destIdx = tile.row * size + tile.col;
    const mergedValue = mergedTiles.get(destIdx);

    if (mergedValue === undefined) {
      nextTiles.push(tile);
      continue;
    }
    if (appliedDests.has(destIdx)) {
      // 同一目标格的第二个方块已被合并吸收，直接移除。
      continue;
    }

    appliedDests.add(destIdx);
    nextTiles.push({
      ...tile,
      value: mergedValue,
      isNew: false,
      isMerged: tile.value !== mergedValue
    });
  }

  tiles.value = nextTiles;
  scheduleAnimCleanup();
}

function decorateGame(item) {
  if (!item) return null;
  return {
    ...item,
    board: Array.isArray(item.board) ? [...item.board] : [],
    score: Number(item.score) || 0,
    moves: Number(item.moves) || 0,
    bestTile: Number(item.bestTile) || 0,
    won: item.won === true,
    revision: Number(item.revision) || 1,
    persisted: item.status !== "over"
  };
}

async function loadData(options = {}) {
  const requestId = ++loadRequestId;
  while (actionPromise) await actionPromise.catch(() => {});
  if (!options.background) isLoading.value = true;
  if (!options.preserveMessage) errorMessage.value = "";
  try {
    const data = await get2048Data(props.sessionToken);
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
    const loadedGame = games[selectedDifficulty.value];
    tiles.value = loadedGame ? buildTilesFromBoard(loadedGame.board, loadedGame.size) : [];
    personalBests.value = Array.isArray(data.personalBests) ? data.personalBests : [];
    serverAllowsLeaderboard.value = data.canViewLeaderboard === true;
    if (canViewLeaderboard.value) await loadLeaderboard();
  } catch (error) {
    if (!isUnmounted && requestId === loadRequestId) {
      errorMessage.value = error.message || "2048数据加载失败。";
    }
  } finally {
    if (!isUnmounted && requestId === loadRequestId) isLoading.value = false;
  }
}

async function loadLeaderboard() {
  if (!canViewLeaderboard.value) return;
  const requestId = ++leaderboardRequestId;
  const difficulty = selectedDifficulty.value;
  isLeaderboardLoading.value = true;
  try {
    const data = await get2048Leaderboard(props.sessionToken, difficulty, 20);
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
  if (difficulty === selectedDifficulty.value || isStarting.value || isLoading.value) return;
  selectedDifficulty.value = difficulty;
  errorMessage.value = "";
  const game = games[difficulty];
  tiles.value = game ? buildTilesFromBoard(game.board, game.size) : [];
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
  if (isStarting.value || isActing.value) return;
  const difficulty = selectedDifficulty.value;
  isStarting.value = true;
  errorMessage.value = "";
  try {
    const result = await start2048Game(props.sessionToken, difficulty);
    if (isUnmounted) return;
    games[difficulty] = decorateGame(result.item);
    if (difficulty === selectedDifficulty.value) {
      tiles.value = buildTilesFromBoard(result.item.board, result.item.size);
    }
    saveMessage.value = "新棋盘已保存";
  } catch (error) {
    if (!isUnmounted) errorMessage.value = error.message || "新建2048对局失败。";
  } finally {
    if (!isUnmounted) isStarting.value = false;
  }
}

async function performAction(game, type, direction = null) {
  if (!game || game.status !== "playing") return null;
  while (actionPromise) await actionPromise.catch(() => {});
  const latestGame = games[game.difficulty];
  if (!latestGame || latestGame.gameId !== game.gameId || latestGame.status !== "playing") return null;
  game = latestGame;
  const difficulty = game.difficulty;
  const payload = { type, revision: game.revision };
  if (direction !== null) payload.direction = direction;
  if (isUnmounted) return null;
  isActing.value = true;
  const requestPromise = save2048Game(props.sessionToken, game.gameId, payload);
  actionPromise = requestPromise;
  try {
    const result = await requestPromise;
    if (result.item) games[difficulty] = decorateGame(result.item);
    if (result.completed) {
      if (result.item) games[difficulty] = decorateGame(result.item);
      else games[difficulty] = null;
      personalBests.value = Array.isArray(result.personalBests) ? result.personalBests : personalBests.value;
      saveMessage.value = "成绩已写入数据库";
      vibrateWin();
      if (canViewLeaderboard.value) void loadLeaderboard();
    } else if (result.moved) {
      saveMessage.value = "操作已保存";
    }
    return result;
  } catch (error) {
    if (!isUnmounted) {
      errorMessage.value = error.message || "2048操作失败。";
      if (error.status === 409) {
        if (actionPromise === requestPromise) actionPromise = null;
        await loadData({ preserveMessage: true, background: true });
      }
    }
    throw error;
  } finally {
    if (actionPromise === requestPromise) actionPromise = null;
    isActing.value = false;
  }
}

async function move(direction) {
  if (isLoading.value || isStarting.value || isActing.value) return;
  const game = currentGame.value;
  if (!game) {
    await startGame();
    return;
  }
  if (game.status !== "playing") return;

  const size = boardSize.value;
  const currentBoard = [...game.board];
  const { newBoard, destMap, mergedTiles, hasMovement } = computeLocalMove(currentBoard, size, direction);

  if (hasMovement) {
    tiles.value = tiles.value.map((tile) => {
      const sourceIdx = tile.row * size + tile.col;
      const destIdx = destMap.get(sourceIdx);
      if (destIdx !== undefined && destIdx !== sourceIdx) {
        return { ...tile, row: Math.floor(destIdx / size), col: destIdx % size, isNew: false, isMerged: false };
      }
      return tile;
    });

    // 滑动动画结束后立即在本地应用合并数值，不等待服务器响应。
    if (mergedTiles.size > 0) {
      const slideDuration = 120;
      if (pendingMergeTimer) clearTimeout(pendingMergeTimer);
      pendingMergeTimer = setTimeout(() => {
        pendingMergeTimer = null;
        applyLocalMerges(mergedTiles, size);
        // 合并数值出现的同时给一次轻触觉反馈。
        vibrateLight();
      }, slideDuration);
    }
  }

  const slideStart = performance.now();
  try {
    const result = await performAction(game, "move", direction);
    if (!result) {
      cancelPendingMerge();
      if (hasMovement) {
        const latest = currentGame.value;
        tiles.value = latest ? buildTilesFromBoard(latest.board, latest.size) : [];
      }
      return;
    }
    if (hasMovement && (result.moved || result.completed)) {
      const elapsed = performance.now() - slideStart;
      const slideDuration = 120;
      if (elapsed < slideDuration) {
        await new Promise((resolve) => setTimeout(resolve, slideDuration - elapsed));
      }
      cancelPendingMerge();
      const serverBoard = result.item ? result.item.board : currentBoard;
      reconcileTiles(serverBoard, size);
      scheduleAnimCleanup();
    }
  } catch {
    cancelPendingMerge();
    if (hasMovement) {
      const latest = currentGame.value;
      tiles.value = latest
        ? buildTilesFromBoard(latest.board, latest.size)
        : buildTilesFromBoard(currentBoard, size);
    }
  }
}

async function endGame() {
  const game = currentGame.value;
  if (!game || game.status !== "playing" || isActing.value) return;
  if (game.moves < 1) return;
  if (!window.confirm("结束本局并把当前分数计入成绩吗？")) return;
  try {
    await performAction(game, "end");
  } catch {
    // 错误信息由 performAction 统一处理。
  }
}

async function resetGame() {
  const game = currentGame.value;
  if (!game || isStarting.value || isActing.value) return;
  const shouldConfirm = game.status === "playing" && game.moves > 0;
  if (shouldConfirm && !window.confirm("当前棋局仍在进行，确认放弃并重新开局吗？放弃的棋局不会计入成绩。")) return;

  if (game.persisted) {
    isActing.value = true;
    try {
      await delete2048Game(props.sessionToken, game.gameId, game.revision);
    } catch (error) {
      if (error.status !== 404) {
        errorMessage.value = error.message || "清除旧对局失败。";
        await loadData({ preserveMessage: true, background: true });
        return;
      }
      // 404 表示对局已在其他页面结束，继续开新局。
    } finally {
      isActing.value = false;
    }
  }
  games[selectedDifficulty.value] = null;
  tiles.value = [];
  await startGame();
}

const keyDirectionMap = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  w: "up",
  s: "down",
  a: "left",
  d: "right",
  W: "up",
  S: "down",
  A: "left",
  D: "right"
};

function handleKeydown(event) {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target;
  if (target?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName)) return;
  const direction = keyDirectionMap[event.key];
  if (direction) {
    event.preventDefault();
    void move(direction);
  }
}

function handleTouchStart(event) {
  const touch = event.changedTouches[0];
  touchStartX = touch.clientX;
  touchStartY = touch.clientY;
}

function handleTouchEnd(event) {
  const touch = event.changedTouches[0];
  const deltaX = touch.clientX - touchStartX;
  const deltaY = touch.clientY - touchStartY;
  if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < 28) return;
  if (Math.abs(deltaX) > Math.abs(deltaY)) {
    void move(deltaX > 0 ? "right" : "left");
  } else {
    void move(deltaY > 0 ? "down" : "up");
  }
}

function tileClass(value) {
  if (value <= 0) return "";
  if (value > 4096) return "tile-super";
  return `tile-${value}`;
}

function bestFor(difficulty) {
  return personalBests.value.find((item) => item.difficulty === difficulty) || null;
}

onMounted(async () => {
  window.addEventListener("keydown", handleKeydown);
  difficultySwipe.bind();
  await loadData();
});

onBeforeUnmount(() => {
  isUnmounted = true;
  if (animCleanupTimer) clearTimeout(animCleanupTimer);
  cancelPendingMerge();
  window.removeEventListener("keydown", handleKeydown);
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
  <section class="g2048-page board-game-page" aria-labelledby="g2048-title">
    <div ref="difficultyDeckRef" class="difficulty-deck" aria-label="2048难度">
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
        <span class="difficulty-spec">{{ preset.size }} x {{ preset.size }} / 目标 {{ preset.target }}</span>
        <span class="difficulty-best">
          最高 {{ bestFor(preset.difficulty) ? bestFor(preset.difficulty).score : "----" }}
        </span>
      </button>
    </div>

    <div class="g2048-layout">
      <article class="g2048-console" :class="`status-${statusTone}`">
        <header class="console-header">
          <div class="console-brand">
            <span class="console-mark"><Grid2x2 :size="18" stroke-width="2.2" /></span>
            <div>
              <h2 id="g2048-title">MERGE / 03</h2>
              <p>{{ currentPreset.label }}棋盘 · {{ statusLabel }}</p>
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
              :disabled="!currentGame || isStarting || isActing"
              :title="currentGame?.status === 'playing' ? '放弃并重新开始' : '再来一局'"
              @click="resetGame"
            >
              <RotateCcw :size="19" stroke-width="2" />
            </button>
            <div class="meter-block meter-time">
              <span><Trophy :size="13" /> MOVES</span>
              <strong>{{ currentGame ? currentGame.moves : 0 }}</strong>
            </div>
          </div>
        </header>

        <div class="console-control-row">
          <div class="status-lamp" :class="statusTone">
            <span></span>
            {{ statusLabel }}
          </div>
          <div v-if="currentGame?.won && currentGame.status === 'playing'" class="won-badge">
            <Crown :size="14" /> 已达成 {{ currentGame.target }}，可继续冲击高分
          </div>
          <button
            v-if="currentGame?.status === 'playing' && currentGame.moves > 0"
            class="end-button"
            type="button"
            :disabled="isActing"
            title="结束本局并把当前分数计入成绩"
            @click="endGame"
          >
            <StopCircle :size="14" />
            结束并计分
          </button>
          <p class="save-indicator" role="status" aria-live="polite">{{ saveMessage || "每步自动保存" }}</p>
        </div>

        <div class="board-viewport">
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
              <Grid2x2 :size="34" stroke-width="1.8" />
              <strong>开始新的一局</strong>
              <p>方向键 / WASD / 滑动 合并数字</p>
            </div>
            <div
              v-else
              class="tile-board"
              :style="boardStyle"
              role="grid"
              :aria-label="`${currentPreset.label}2048棋盘，${boardSize} 行 ${boardSize} 列`"
              @touchstart.passive="handleTouchStart"
              @touchend.passive="handleTouchEnd"
            >
              <div
                v-for="index in boardIndexes"
                :key="`bg-${currentGame.gameId}-${index}`"
                class="tile-cell-bg"
              ></div>
              <div
                v-for="tile in tiles"
                :key="tile.id"
                class="tile-wrapper"
                :style="{ '--tile-row': tile.row, '--tile-col': tile.col }"
              >
                <div
                  class="tile"
                  :class="[tileClass(tile.value), { 'tile-new': tile.isNew, 'tile-merged': tile.isMerged }]"
                >
                  <span>{{ tile.value }}</span>
                </div>
              </div>
              <div v-if="currentGame.status === 'over'" class="board-overlay">
                <strong>{{ currentGame.won ? "完美收官" : "无路可走" }}</strong>
                <p>本局 {{ currentGame.score }} 分 · 最大 {{ currentGame.bestTile }}</p>
                <button type="button" :disabled="isStarting || isActing" @click="resetGame">
                  <RotateCcw :size="15" />
                  再来一局
                </button>
              </div>
            </div>
          </template>
        </div>

        <footer class="console-footer">
          <div class="dpad" role="group" aria-label="方向控制">
            <button type="button" :disabled="!currentGame || currentGame.status !== 'playing' || isActing" aria-label="向上合并" @click="move('up')"><ArrowUp :size="15" /></button>
            <button type="button" :disabled="!currentGame || currentGame.status !== 'playing' || isActing" aria-label="向左合并" @click="move('left')"><ArrowLeft :size="15" /></button>
            <button type="button" :disabled="!currentGame || currentGame.status !== 'playing' || isActing" aria-label="向右合并" @click="move('right')"><ArrowRight :size="15" /></button>
            <button type="button" :disabled="!currentGame || currentGame.status !== 'playing' || isActing" aria-label="向下合并" @click="move('down')"><ArrowDown :size="15" /></button>
          </div>
          <p class="footer-tip">
            <template v-if="!currentGame">点击上方区域开始，相同数字相撞会合并翻倍。</template>
            <template v-else-if="currentGame.status === 'playing'">方向键 / WASD / 滑动均可操作，结束或卡死时计入成绩。</template>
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
            <strong>{{ currentBest ? currentBest.score : "----" }}</strong>
            <small>{{ currentBest ? `最大方块 ${currentBest.bestTile} · ${currentBest.moves} 步` : "完成首局后记录" }}</small>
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
              <span class="eyebrow">MERGE RANK</span>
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
.g2048-page {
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

.g2048-layout {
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

.g2048-console {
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

.meter-time strong {
  color: var(--mint);
}

.reset-switch {
  display: grid;
  width: 38px;
  height: 38px;
  place-items: center;
  border: 1px solid rgba(78, 98, 93, 0.24);
  border-radius: 9px;
  background: linear-gradient(#ffffff, #dce4e0);
  color: #33453f;
  cursor: pointer;
  transition: transform 140ms ease, box-shadow 140ms ease;
}

.reset-switch:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 6px 14px rgba(44, 62, 57, 0.18);
}

.reset-switch:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.console-control-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 14px;
}

.status-lamp {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  border: 1px solid rgba(78, 98, 93, 0.24);
  border-radius: 999px;
  background: #f4f7f4;
  padding: 4px 12px;
  color: #44544e;
  font-size: 11px;
  font-weight: 750;
}

.status-lamp span {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #94a3b8;
}

.status-lamp.playing span {
  background: #10b981;
}

.status-lamp.won span {
  background: #f59e0b;
}

.status-lamp.over span {
  background: #ef4444;
}

.won-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid rgba(217, 119, 6, 0.35);
  border-radius: 999px;
  background: #fffbeb;
  padding: 4px 12px;
  color: #92400e;
  font-size: 11px;
  font-weight: 750;
}

.end-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid rgba(15, 118, 110, 0.35);
  border-radius: 999px;
  background: #ecfdf8;
  padding: 4px 12px;
  color: #0f766e;
  font-size: 11px;
  font-weight: 750;
  cursor: pointer;
}

.end-button:hover:not(:disabled) {
  background: #d1fae5;
}

.end-button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.save-indicator {
  margin-left: auto;
  color: var(--mint);
  font-size: 11px;
  font-weight: 650;
}

.board-viewport {
  display: grid;
  place-items: center;
  min-height: 0;
  padding: 8px 14px;
  overflow: hidden;
}

.board-loading {
  display: grid;
  justify-items: center;
  gap: 10px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 650;
}

.board-empty {
  display: grid;
  justify-items: center;
  gap: 8px;
  border: 2px dashed rgba(15, 118, 110, 0.3);
  border-radius: 14px;
  background: rgba(236, 253, 248, 0.6);
  padding: 44px 64px;
  color: var(--mint);
  cursor: pointer;
  transition: background 140ms ease;
}

.board-empty:hover,
.board-empty:focus-visible {
  background: rgba(209, 250, 229, 0.75);
}

.board-empty strong {
  color: #173e38;
  font-size: 17px;
}

.board-empty p {
  margin: 0;
  color: var(--muted);
  font-size: 12px;
}

.tile-board {
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--board-size), var(--cell-size));
  grid-auto-rows: var(--cell-size);
  gap: var(--cell-gap, 8px);
  border: 1px solid rgba(70, 91, 86, 0.3);
  border-radius: 13px;
  background: #cad4cf;
  padding: var(--board-pad, 8px);
  box-shadow: inset 0 0 0 3px rgba(216, 230, 223, 0.6);
  touch-action: none;
}

.tile-cell-bg {
  border-radius: 8px;
  background: rgba(226, 232, 229, 0.85);
}

.tile-wrapper {
  position: absolute;
  top: 0;
  left: 0;
  width: var(--cell-size);
  height: var(--cell-size);
  transform: translate(
    calc(var(--board-pad, 8px) + var(--tile-col) * (var(--cell-size) + var(--cell-gap, 8px))),
    calc(var(--board-pad, 8px) + var(--tile-row) * (var(--cell-size) + var(--cell-gap, 8px)))
  );
  transition: transform 120ms ease-in-out;
  z-index: 1;
  pointer-events: none;
}

.tile {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  border-radius: 8px;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-weight: 800;
  font-size: calc(var(--cell-size) * 0.4);
  user-select: none;
}

.tile-new {
  animation: tile-appear 180ms ease;
}

.tile-merged {
  animation: tile-merge 200ms ease;
}

@keyframes tile-appear {
  0% {
    transform: scale(0);
  }

  60% {
    transform: scale(1.1);
  }

  100% {
    transform: scale(1);
  }
}

@keyframes tile-merge {
  0% {
    transform: scale(1);
  }

  50% {
    transform: scale(1.18);
  }

  100% {
    transform: scale(1);
  }
}

.tile-2 {
  background: #eef2ef;
  color: #44544e;
}

.tile-4 {
  background: #e3ecec;
  color: #3c5148;
}

.tile-8 {
  background: #fde9d9;
  color: #7c3e14;
}

.tile-16 {
  background: #fbdcbe;
  color: #7a3c10;
}

.tile-32 {
  background: #f9c9a8;
  color: #74330b;
}

.tile-64 {
  background: #f7b487;
  color: #6d2f09;
}

.tile-128 {
  background: #f6cf72;
  color: #6b4a0a;
}

.tile-256 {
  background: #f4bf52;
  color: #664406;
}

.tile-512 {
  background: #f2ae33;
  color: #5f3e04;
}

.tile-1024 {
  background: #f09c15;
  color: #583803;
  font-size: calc(var(--cell-size) * 0.3);
}

.tile-2048 {
  background: linear-gradient(145deg, #16a34a, #0f766e);
  color: #f0fdf4;
  font-size: calc(var(--cell-size) * 0.3);
}

.tile-super {
  background: linear-gradient(145deg, #7c3aed, #4c1d95);
  color: #f5f3ff;
  font-size: calc(var(--cell-size) * 0.26);
}

.board-overlay {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 8px;
  border-radius: 13px;
  background: rgba(28, 42, 38, 0.82);
  color: #f8fffc;
  animation: overlay-in 200ms ease;
}

@keyframes overlay-in {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

.board-overlay strong {
  font-size: 22px;
  font-weight: 850;
}

.board-overlay p {
  margin: 0;
  color: #c7d6d0;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 12px;
}

.board-overlay button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid rgba(209, 250, 229, 0.5);
  border-radius: 999px;
  background: rgba(15, 118, 110, 0.9);
  padding: 7px 16px;
  color: #ecfdf5;
  font-size: 13px;
  font-weight: 750;
  cursor: pointer;
  margin-top: 6px;
}

.board-overlay button:hover:not(:disabled) {
  background: rgba(13, 148, 136, 1);
}

.console-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  border-top: 1px solid rgba(78, 98, 93, 0.24);
  background: #e9efeb;
  padding: 8px 14px;
}

.dpad {
  display: grid;
  grid-template-columns: repeat(4, 30px);
  gap: 5px;
}

.dpad button {
  display: grid;
  height: 28px;
  place-items: center;
  border: 1px solid rgba(78, 98, 93, 0.26);
  border-radius: 7px;
  background: #f8faf8;
  color: #33453f;
  cursor: pointer;
  transition: background 120ms ease;
}

.dpad button:hover:not(:disabled) {
  background: #d8e6df;
}

.dpad button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.footer-tip {
  margin: 0;
  color: #62736f;
  font-size: 11px;
  font-weight: 650;
}

.record-panel {
  display: grid;
  min-height: 0;
  align-content: start;
  gap: 12px;
  overflow: hidden auto;
}

.personal-record-card,
.leaderboard-card,
.private-record-note {
  border: 1px solid rgba(70, 91, 86, 0.32);
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.82);
  box-shadow: 0 16px 38px rgba(44, 62, 57, 0.12);
  padding: 12px 14px;
}

.panel-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
  color: #0f766e;
}

.panel-heading h3 {
  margin: 2px 0 0;
  color: #162420;
  font-size: 14px;
  font-weight: 800;
}

.eyebrow {
  color: #94a3b8;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.22em;
}

.best-readout {
  display: grid;
  gap: 3px;
  border: 1px dashed rgba(15, 118, 110, 0.35);
  border-radius: 9px;
  background: #ecfdf8;
  padding: 10px 12px;
  margin-bottom: 10px;
}

.best-readout span {
  color: #62736f;
  font-size: 10px;
  font-weight: 750;
}

.best-readout strong {
  color: #0f766e;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 26px;
  font-weight: 750;
}

.best-readout small {
  color: #71827b;
  font-size: 10px;
}

.best-list {
  display: grid;
  gap: 3px;
}

.best-list div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px dashed rgba(100, 116, 139, 0.16);
  padding: 5px 2px;
}

.best-list span {
  color: #62736f;
  font-size: 11px;
  font-weight: 700;
}

.best-list b {
  color: #162420;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 12px;
}

.rank-loading {
  display: grid;
  justify-items: center;
  gap: 8px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 650;
  padding: 16px 0;
}

.rank-list {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.rank-list li {
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  border-radius: 7px;
  background: #f2f6f3;
  padding: 6px 9px;
}

.rank-list li.current {
  background: #ecfdf5;
  box-shadow: inset 0 0 0 1px rgba(15, 118, 110, 0.35);
}

.rank-number {
  color: #94a3b8;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 11px;
  font-weight: 750;
}

.rank-name {
  overflow: hidden;
  color: #162420;
  font-size: 12px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rank-list strong {
  color: #0f766e;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 12px;
}

.empty-rank {
  display: grid;
  justify-items: center;
  gap: 8px;
  color: #94a3b8;
  padding: 18px 0 12px;
  text-align: center;
}

.empty-rank p {
  margin: 0;
  font-size: 12px;
  font-weight: 650;
}

.private-record-note {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--mint);
}

.private-record-note strong {
  display: block;
  color: #162420;
  font-size: 12px;
}

.private-record-note p {
  margin: 2px 0 0;
  color: #71827b;
  font-size: 11px;
}

.spin {
  animation: g2048-spin 900ms linear infinite;
}

@keyframes g2048-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 960px) {
  .g2048-layout {
    grid-template-columns: minmax(0, 1fr);
    overflow: hidden auto;
  }
}
</style>
