<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  LoaderCircle,
  Medal,
  Puzzle,
  RotateCcw,
  ShieldCheck,
  Timer,
  Trophy
} from "@lucide/vue";
import {
  deleteSlidingPuzzleGame,
  getSlidingPuzzleData,
  getSlidingPuzzleLeaderboard,
  saveSlidingPuzzleGame,
  startSlidingPuzzleGame
} from "../api/client.js";
import { vibrateWin } from "../utils/haptics.js";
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
  { difficulty: "mini", label: "轻快", size: 3 },
  { difficulty: "classic", label: "经典", size: 4 },
  { difficulty: "big", label: "大师", size: 5 }
];

const presets = ref(defaultPresets);
const selectedDifficulty = ref("classic");
const games = reactive({ mini: null, classic: null, big: null });
const personalBests = ref([]);
const leaderboard = ref([]);
const serverAllowsLeaderboard = ref(false);
const isLoading = ref(true);
const isStarting = ref(false);
const isActing = ref(false);
const isLeaderboardLoading = ref(false);
const errorMessage = ref("");
useAppToastSource(errorMessage, { type: "error", key: "sliding-puzzle-error", actionLabel: "重新载入", onAction: loadData });
const saveMessage = ref("");
const nowTick = ref(Date.now());

let isUnmounted = false;
let leaderboardRequestId = 0;
let actionPromise = null;
let loadRequestId = 0;
let timerInterval = null;

const currentPreset = computed(() => {
  return presets.value.find((item) => item.difficulty === selectedDifficulty.value)
    || defaultPresets[1];
});
const boardSize = computed(() => currentGame.value?.size || currentPreset.value.size || 4);
const currentGame = computed(() => games[selectedDifficulty.value] || null);
const statusLabel = computed(() => {
  if (!currentGame.value) return "待开局";
  return currentGame.value.status === "over" ? "已还原" : "进行中";
});
const statusTone = computed(() => {
  if (!currentGame.value) return "idle";
  return currentGame.value.status === "over" ? "won" : "playing";
});

const tiles = computed(() => {
  const game = currentGame.value;
  if (!game || !Array.isArray(game.board)) return [];
  return game.board
    .map((value, index) => value > 0 ? {
      id: value,
      value,
      row: Math.floor(index / game.size),
      col: index % game.size,
      correct: value === index + 1
    } : null)
    .filter(Boolean);
});

const placedTilesCount = computed(() => {
  const game = currentGame.value;
  if (!game) return 0;
  return game.board.filter((value, index) => value > 0 && value === index + 1).length;
});

const boardStyle = computed(() => ({
  "--board-size": boardSize.value,
  "--cell-limit": boardSize.value >= 5 ? "68px" : boardSize.value === 4 ? "80px" : "96px",
  "--cell-gap": "8px",
  "--board-pad": "9px"
}));

const boardIndexes = computed(() => {
  const size = boardSize.value;
  return Array.from({ length: size * size }, (_, index) => index);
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

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "--:--";
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

function decorateGame(item) {
  if (!item) return null;
  return {
    ...item,
    board: Array.isArray(item.board) ? [...item.board] : [],
    moves: Number(item.moves) || 0,
    revision: Number(item.revision) || 1,
    size: Number(item.size) || 4
  };
}

async function loadData(options = {}) {
  const requestId = ++loadRequestId;
  if (!options.background) isLoading.value = true;
  try {
    const data = await getSlidingPuzzleData(props.sessionToken);
    if (isUnmounted || requestId !== loadRequestId) return;
    if (Array.isArray(data.presets) && data.presets.length > 0) {
      presets.value = data.presets;
    }
    const gamesMap = { mini: null, classic: null, big: null };
    (data.progress || []).forEach((item) => {
      if (Object.hasOwn(gamesMap, item.difficulty)) gamesMap[item.difficulty] = decorateGame(item);
    });
    Object.keys(games).forEach((key) => {
      games[key] = gamesMap[key];
    });
    personalBests.value = Array.isArray(data.personalBests) ? data.personalBests : [];
    serverAllowsLeaderboard.value = data.canViewLeaderboard === true;
    errorMessage.value = "";
  } catch (error) {
    if (!isUnmounted && requestId === loadRequestId) {
      errorMessage.value = error.message || "读取华容道进度失败。";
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
    const data = await getSlidingPuzzleLeaderboard(
      props.sessionToken,
      selectedDifficulty.value,
      20
    );
    if (isUnmounted || requestId !== leaderboardRequestId) return;
    leaderboard.value = Array.isArray(data.items) ? data.items : [];
  } catch (error) {
    if (!isUnmounted && requestId === leaderboardRequestId) {
      leaderboard.value = [];
      if (error.status !== 403) errorMessage.value = error.message || "读取华容道排行榜失败。";
    }
  } finally {
    if (!isUnmounted && requestId === leaderboardRequestId) isLeaderboardLoading.value = false;
  }
}

const canViewLeaderboard = computed(() => props.canViewLeaderboard && serverAllowsLeaderboard.value);

async function selectDifficulty(difficulty) {
  if (difficulty === selectedDifficulty.value || isStarting.value || isLoading.value) return;
  selectedDifficulty.value = difficulty;
  errorMessage.value = "";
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
    const result = await startSlidingPuzzleGame(props.sessionToken, difficulty);
    if (isUnmounted) return;
    games[difficulty] = decorateGame(result.item);
    saveMessage.value = "新棋盘已保存";
  } catch (error) {
    if (!isUnmounted) {
      errorMessage.value = error.message || "新建华容道对局失败。";
      if (error.status === 409) await loadData({ preserveMessage: true, background: true });
    }
  } finally {
    if (!isUnmounted) isStarting.value = false;
  }
}

// 与后端一致的滑动逻辑：direction 表示数字块滑动的方向。
function computeLocalSlide(board, size, direction) {
  const emptyIndex = board.findIndex((value) => value === 0);
  if (emptyIndex < 0) return { moved: false };
  const emptyRow = Math.floor(emptyIndex / size);
  const emptyCol = emptyIndex % size;
  let sourceRow = emptyRow;
  let sourceCol = emptyCol;
  if (direction === "up") sourceRow = emptyRow + 1;
  else if (direction === "down") sourceRow = emptyRow - 1;
  else if (direction === "left") sourceCol = emptyCol + 1;
  else sourceCol = emptyCol - 1;
  if (sourceRow < 0 || sourceRow >= size || sourceCol < 0 || sourceCol >= size) {
    return { moved: false };
  }
  return { moved: true, sourceIndex: sourceRow * size + sourceCol, emptyIndex };
}

// 点击某块时计算它滑向空格的方向。
function directionForTile(tileIndex) {
  const game = currentGame.value;
  if (!game) return null;
  const size = game.size;
  const emptyIndex = game.board.findIndex((value) => value === 0);
  const emptyRow = Math.floor(emptyIndex / size);
  const emptyCol = emptyIndex % size;
  const row = Math.floor(tileIndex / size);
  const col = tileIndex % size;
  if (row === emptyRow + 1 && col === emptyCol) return "up";
  if (row === emptyRow - 1 && col === emptyCol) return "down";
  if (row === emptyRow && col === emptyCol + 1) return "left";
  if (row === emptyRow && col === emptyCol - 1) return "right";
  return null;
}

function previewSlide(direction) {
  const game = currentGame.value;
  if (!game) return null;
  const slide = computeLocalSlide(game.board, game.size, direction);
  if (!slide.moved) return null;
  const nextBoard = [...game.board];
  nextBoard[slide.emptyIndex] = nextBoard[slide.sourceIndex];
  nextBoard[slide.sourceIndex] = 0;
  return { ...slide, nextBoard };
}

async function performAction(game, action) {
  if (actionPromise) return null;
  isActing.value = true;
  const requestPromise = (async () => {
    try {
      const result = await saveSlidingPuzzleGame(props.sessionToken, game.gameId, action);
      if (!isUnmounted) {
        games[result.item?.difficulty || selectedDifficulty.value] = decorateGame(result.item);
        if (result.personalBests) personalBests.value = result.personalBests;
        if (result.completed && result.score) {
          saveMessage.value = `还原成功：${result.score.moves} 步 / ${formatDuration(result.score.durationMs)}`;
          vibrateWin();
        } else {
          saveMessage.value = "操作已保存";
        }
      }
      return result;
    } catch (error) {
      if (!isUnmounted) {
        errorMessage.value = error.message || "华容道操作失败。";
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
  })();
  actionPromise = requestPromise;
  return requestPromise;
}

async function move(direction) {
  if (isLoading.value || isStarting.value || isActing.value) return;
  const game = currentGame.value;
  if (!game) {
    await startGame();
    return;
  }
  if (game.status !== "playing") return;

  const slide = previewSlide(direction);
  if (!slide) return; // 本地判定无效移动，与服务器算法一致。

  // 乐观更新：先把块滑过去，等服务器确认后以服务器棋盘为准。
  const optimistic = { ...game, board: slide.nextBoard, moves: game.moves + 1 };
  games[selectedDifficulty.value] = optimistic;

  try {
    await performAction(game, { type: "move", direction, revision: game.revision });
  } catch {
    // performAction 内部已回滚进度，无需额外处理。
  }
}

function handleTileClick(index) {
  const direction = directionForTile(index);
  if (direction) void move(direction);
}

async function resetGame() {
  const game = currentGame.value;
  if (!game || isStarting.value || isActing.value) return;
  const shouldConfirm = game.status === "playing" && game.moves > 0;
  if (shouldConfirm && !window.confirm("当前棋局仍在进行，确认放弃并重新开局吗？放弃的棋局不会计入成绩。")) return;

  isActing.value = true;
  try {
    await deleteSlidingPuzzleGame(props.sessionToken, game.gameId, game.revision);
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
  games[selectedDifficulty.value] = null;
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

// 触屏滑动：滑动方向即数字块滑入空格的方向（与方向键语义一致）。
let touchStartX = 0;
let touchStartY = 0;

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

onMounted(async () => {
  window.addEventListener("keydown", handleKeydown);
  difficultySwipe.bind();
  timerInterval = window.setInterval(() => {
    nowTick.value = Date.now();
  }, 1000);
  await loadData();
  if (canViewLeaderboard.value) await loadLeaderboard();
});

onBeforeUnmount(() => {
  isUnmounted = true;
  if (timerInterval) clearInterval(timerInterval);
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
  <section class="spuzzle-page board-game-page" aria-labelledby="spuzzle-title">
    <div ref="difficultyDeckRef" class="difficulty-deck" aria-label="华容道难度">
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
        <span class="difficulty-spec">{{ preset.size }} x {{ preset.size }} 华容道</span>
        <span class="difficulty-best">
          最少 {{ bestFor(preset.difficulty) ? `${bestFor(preset.difficulty).moves} 步` : "----" }}
        </span>
      </button>
    </div>

    <div class="spuzzle-layout">
      <article class="spuzzle-console" :class="`status-${statusTone}`">
        <header class="console-header">
          <div class="console-brand">
            <span class="console-mark"><Puzzle :size="18" stroke-width="2.2" /></span>
            <div>
              <h2 id="spuzzle-title">KLotski / 04</h2>
              <p>{{ currentPreset.label }}棋盘 · {{ statusLabel }}</p>
            </div>
          </div>

          <div class="console-meters">
            <div class="meter-block">
              <span><Medal :size="13" /> MOVES</span>
              <strong>{{ currentGame ? currentGame.moves : 0 }}</strong>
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
          <div v-if="currentGame?.status === 'playing'" class="progress-hint">
            已归位 {{ placedTilesCount }} / {{ currentGame.size * currentGame.size - 1 }}
          </div>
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
              <Puzzle :size="34" stroke-width="1.8" />
              <strong>开始新的一局</strong>
              <p>滑动数字块，把 1 到 N 按顺序排列</p>
            </div>
            <div
              v-else
              class="tile-board"
              :style="boardStyle"
              role="grid"
              :aria-label="`${currentPreset.label}华容道棋盘，${boardSize} 行 ${boardSize} 列`"
              @touchstart.passive="handleTouchStart"
              @touchend.passive="handleTouchEnd"
            >
              <div
                v-for="index in boardIndexes"
                :key="`bg-${currentGame.gameId}-${index}`"
                class="tile-cell-bg"
                :class="{ 'tile-cell-empty': index === currentGame.board.findIndex((v) => v === 0) }"
              ></div>
              <div
                v-for="tile in tiles"
                :key="tile.id"
                class="tile-wrapper"
                :class="{ 'tile-correct': tile.correct }"
                :style="{ '--tile-row': tile.row, '--tile-col': tile.col }"
                role="gridcell"
                :aria-label="`数字 ${tile.value}`"
                tabindex="0"
                @click="handleTileClick(tile.row * boardSize + tile.col)"
                @keydown.prevent.enter="handleTileClick(tile.row * boardSize + tile.col)"
                @keydown.prevent.space="handleTileClick(tile.row * boardSize + tile.col)"
              >
                <div class="tile">
                  <span>{{ tile.value }}</span>
                </div>
              </div>
              <div v-if="currentGame.status === 'over'" class="board-overlay">
                <strong>还原成功</strong>
                <p>{{ currentGame.moves }} 步 · {{ elapsedText }}</p>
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
            <button type="button" :disabled="!currentGame || currentGame.status !== 'playing' || isActing" aria-label="向上滑动" @click="move('up')"><ArrowUp :size="15" /></button>
            <button type="button" :disabled="!currentGame || currentGame.status !== 'playing' || isActing" aria-label="向左滑动" @click="move('left')"><ArrowLeft :size="15" /></button>
            <button type="button" :disabled="!currentGame || currentGame.status !== 'playing' || isActing" aria-label="向右滑动" @click="move('right')"><ArrowRight :size="15" /></button>
            <button type="button" :disabled="!currentGame || currentGame.status !== 'playing' || isActing" aria-label="向下滑动" @click="move('down')"><ArrowDown :size="15" /></button>
          </div>
          <p class="footer-tip">
            <template v-if="!currentGame">点击上方区域开始，方向键 / WASD / 触摸滑动 / 点击数字块均可滑动。</template>
            <template v-else-if="currentGame.status === 'playing'">把数字按 1 到 N 排好，空格留在右下角即胜利。</template>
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
            <span>{{ currentPreset.label }}最少步数</span>
            <strong>{{ bestFor(selectedDifficulty) ? bestFor(selectedDifficulty).moves : "----" }}</strong>
            <small>{{ bestFor(selectedDifficulty) ? `用时 ${formatDuration(bestFor(selectedDifficulty).durationMs)}` : "完成首局后记录" }}</small>
          </div>
          <div class="best-list">
            <div v-for="preset in presets" :key="preset.difficulty">
              <span>{{ preset.label }}</span>
              <b>{{ bestFor(preset.difficulty) ? `${bestFor(preset.difficulty).moves} 步` : "暂无" }}</b>
            </div>
          </div>
        </section>

        <section v-if="canViewLeaderboard" class="leaderboard-card">
          <div class="panel-heading">
            <div>
              <span class="eyebrow">SOLVE RANK</span>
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
              :key="`${item.rank}-${item.displayName}-${item.moves}-${index}`"
              :class="{ current: item.isCurrentUser }"
            >
              <span class="rank-number">{{ String(item.rank).padStart(2, "0") }}</span>
              <span class="rank-name" :title="item.displayName">{{ item.displayName }}</span>
              <strong>{{ item.moves }} 步</strong>
              <small>{{ formatDuration(item.durationMs) }}</small>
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
.spuzzle-page {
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

.spuzzle-layout {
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

.spuzzle-console {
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

.status-lamp.won span {
  background: #f59e0b;
  box-shadow: 0 0 6px rgba(245, 158, 11, 0.7);
}

.progress-hint {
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
  padding: 14px;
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

.tile-board {
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--board-size), var(--cell-size));
  grid-auto-rows: var(--cell-size);
  gap: var(--cell-gap, 8px);
  border: 1px solid rgba(70, 91, 86, 0.3);
  border-radius: 13px;
  background: #cad4cf;
  padding: var(--board-pad, 9px);
  box-shadow: inset 0 0 0 3px rgba(216, 230, 223, 0.6);
  touch-action: manipulation;
}

.tile-cell-bg {
  border-radius: 9px;
  background: rgba(226, 232, 229, 0.85);
}

.tile-cell-bg.tile-cell-empty {
  background: rgba(190, 202, 196, 0.55);
  box-shadow: inset 0 2px 6px rgba(70, 91, 86, 0.16);
}

.tile-wrapper {
  position: absolute;
  top: 0;
  left: 0;
  width: var(--cell-size);
  height: var(--cell-size);
  transform: translate(
    calc(var(--board-pad, 9px) + var(--tile-col) * (var(--cell-size) + var(--cell-gap, 8px))),
    calc(var(--board-pad, 9px) + var(--tile-row) * (var(--cell-size) + var(--cell-gap, 8px)))
  );
  transition: transform 130ms ease-in-out;
  z-index: 1;
}

.tile-wrapper.tile-correct .tile {
  border-color: rgba(15, 118, 110, 0.55);
  background: linear-gradient(160deg, #d3f4e6, #b9ecd9);
  box-shadow: inset 0 0 0 1px rgba(15, 118, 110, 0.18), 0 2px 4px rgba(15, 118, 110, 0.12);
}

.tile {
  display: grid;
  width: 100%;
  height: 100%;
  place-items: center;
  border: 1px solid rgba(70, 91, 86, 0.28);
  border-radius: 9px;
  background: linear-gradient(160deg, #fdfefc, #e9f0ea);
  box-shadow: 0 2px 5px rgba(44, 62, 57, 0.14);
  cursor: pointer;
  user-select: none;
}

.tile-wrapper:focus-visible {
  outline: 2px solid rgba(15, 118, 110, 0.6);
  outline-offset: 2px;
  border-radius: 9px;
}

.tile span {
  color: #1c332e;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: calc(var(--cell-size) * 0.38);
  font-weight: 800;
}

.tile-correct .tile span {
  color: #0f766e;
}

.board-overlay {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: grid;
  gap: 6px;
  place-items: center;
  border-radius: 12px;
  background: rgba(23, 41, 37, 0.72);
  backdrop-filter: blur(2px);
  color: #f2fbf6;
  text-align: center;
}

.board-overlay strong {
  font-size: 19px;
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

.board-overlay button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.console-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  border-top: 1px solid rgba(78, 98, 93, 0.2);
  padding: 9px 14px;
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
  background: #f6f9f6;
  color: #45564f;
  cursor: pointer;
  transition: border-color 140ms ease, color 140ms ease, transform 140ms ease;
}

.dpad button:hover:not(:disabled) {
  border-color: rgba(15, 118, 110, 0.5);
  color: #0f766e;
  transform: translateY(-1px);
}

.dpad button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.footer-tip {
  margin: 0;
  color: #7d8f88;
  font-size: 11px;
  font-weight: 600;
  text-align: right;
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
  .spuzzle-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .record-panel {
    grid-template-rows: none;
  }
}

/* 触屏设备或窄屏：放大方向键到适合手指的尺寸。 */
@media (pointer: coarse), (max-width: 620px) {
  .dpad {
    grid-template-columns: repeat(4, 46px);
    gap: 7px;
  }

  .dpad button {
    height: 42px;
    border-radius: 10px;
    touch-action: manipulation;
  }
}
</style>
