<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import {
  Eraser,
  Grid3x3,
  LoaderCircle,
  Medal,
  RotateCcw,
  ShieldCheck,
  Timer,
  Trophy
} from "@lucide/vue";
import {
  deleteSudokuGame,
  getSudokuData,
  getSudokuLeaderboard,
  saveSudokuGame,
  startSudokuGame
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
  { difficulty: "easy", label: "轻松", holes: 36 },
  { difficulty: "classic", label: "经典", holes: 46 },
  { difficulty: "hard", label: "大师", holes: 52 }
];

const presets = ref(defaultPresets);
const selectedDifficulty = ref("classic");
const games = reactive({ easy: null, classic: null, hard: null });
const personalBests = ref([]);
const leaderboard = ref([]);
const serverAllowsLeaderboard = ref(false);
const isLoading = ref(true);
const isStarting = ref(false);
const isActing = ref(false);
const isLeaderboardLoading = ref(false);
const errorMessage = ref("");
useAppToastSource(errorMessage, { type: "error", key: "sudoku-error", actionLabel: "重新载入", onAction: loadData });
const saveMessage = ref("");
const nowTick = ref(Date.now());
const selectedCell = ref(-1);

let isUnmounted = false;
let leaderboardRequestId = 0;
let actionPromise = null;
let loadRequestId = 0;
let timerInterval = null;

const currentPreset = computed(() => {
  return presets.value.find((item) => item.difficulty === selectedDifficulty.value)
    || defaultPresets[1];
});
const currentGame = computed(() => games[selectedDifficulty.value] || null);
const statusLabel = computed(() => {
  if (!currentGame.value) return "待开局";
  return currentGame.value.status === "over" ? "已完成" : "进行中";
});
const statusTone = computed(() => {
  if (!currentGame.value) return "idle";
  return currentGame.value.status === "over" ? "won" : "playing";
});

const filledCount = computed(() => {
  const game = currentGame.value;
  if (!game) return 0;
  return game.board.filter((value) => value > 0).length;
});

const emptyCount = computed(() => 81 - filledCount.value);

// 本地冲突检测：同行/列/宫内重复的数字。
const conflictSet = computed(() => {
  const game = currentGame.value;
  if (!game) return new Set();
  const conflicts = new Set();
  const board = game.board;

  const groups = [];
  for (let row = 0; row < 9; row += 1) {
    groups.push(Array.from({ length: 9 }, (_, col) => row * 9 + col));
  }
  for (let col = 0; col < 9; col += 1) {
    groups.push(Array.from({ length: 9 }, (_, row) => row * 9 + col));
  }
  for (let box = 0; box < 9; box += 1) {
    const boxRow = Math.floor(box / 3) * 3;
    const boxCol = (box % 3) * 3;
    groups.push(Array.from({ length: 9 }, (_, i) =>
      (boxRow + Math.floor(i / 3)) * 9 + boxCol + (i % 3)
    ));
  }

  for (const group of groups) {
    const seen = new Map();
    for (const index of group) {
      const value = board[index];
      if (value === 0) continue;
      if (seen.has(value)) {
        conflicts.add(index);
        conflicts.add(seen.get(value));
      } else {
        seen.set(value, index);
      }
    }
  }
  return conflicts;
});

// 每个数字还剩几个未填（9 减去棋盘上出现次数）。
const digitRemaining = computed(() => {
  const game = currentGame.value;
  const counts = Array.from({ length: 9 }, () => 9);
  if (game) {
    game.board.forEach((value) => {
      if (value > 0) counts[value - 1] -= 1;
    });
  }
  return counts;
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
    puzzle: Array.isArray(item.puzzle) ? [...item.puzzle] : [],
    board: Array.isArray(item.board) ? [...item.board] : [],
    moves: Number(item.moves) || 0,
    revision: Number(item.revision) || 1
  };
}

async function loadData(options = {}) {
  const requestId = ++loadRequestId;
  if (!options.background) isLoading.value = true;
  try {
    const data = await getSudokuData(props.sessionToken);
    if (isUnmounted || requestId !== loadRequestId) return;
    if (Array.isArray(data.presets) && data.presets.length > 0) {
      presets.value = data.presets;
    }
    const gamesMap = { easy: null, classic: null, hard: null };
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
      errorMessage.value = error.message || "读取数独进度失败。";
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
    const data = await getSudokuLeaderboard(props.sessionToken, selectedDifficulty.value, 20);
    if (isUnmounted || requestId !== leaderboardRequestId) return;
    leaderboard.value = Array.isArray(data.items) ? data.items : [];
  } catch (error) {
    if (!isUnmounted && requestId === leaderboardRequestId) {
      leaderboard.value = [];
      if (error.status !== 403) errorMessage.value = error.message || "读取数独排行榜失败。";
    }
  } finally {
    if (!isUnmounted && requestId === leaderboardRequestId) isLeaderboardLoading.value = false;
  }
}

const canViewLeaderboard = computed(() => props.canViewLeaderboard && serverAllowsLeaderboard.value);

async function selectDifficulty(difficulty) {
  if (difficulty === selectedDifficulty.value || isStarting.value || isLoading.value) return;
  selectedDifficulty.value = difficulty;
  selectedCell.value = -1;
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
    const result = await startSudokuGame(props.sessionToken, difficulty);
    if (isUnmounted) return;
    games[difficulty] = decorateGame(result.item);
    selectedCell.value = -1;
    saveMessage.value = "新谜题已生成";
  } catch (error) {
    if (!isUnmounted) {
      errorMessage.value = error.message || "生成数独谜题失败。";
      if (error.status === 409) await loadData({ background: true });
    }
  } finally {
    if (!isUnmounted) isStarting.value = false;
  }
}

async function performAction(game, action) {
  if (actionPromise) return null;
  isActing.value = true;
  const requestPromise = (async () => {
    try {
      const result = await saveSudokuGame(props.sessionToken, game.gameId, action);
      if (!isUnmounted) {
        games[result.item?.difficulty || selectedDifficulty.value] = decorateGame(result.item);
        if (result.personalBests) personalBests.value = result.personalBests;
        if (result.completed && result.score) {
          saveMessage.value = `完成：${result.score.moves} 步 / ${formatDuration(result.score.durationMs)}`;
          vibrateWin();
        } else {
          saveMessage.value = "已保存";
        }
      }
      return result;
    } catch (error) {
      if (!isUnmounted) {
        errorMessage.value = error.message || "数独操作失败。";
        if (error.status === 409) {
          if (actionPromise === requestPromise) actionPromise = null;
          await loadData({ background: true });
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

function isGivenCell(cellIndex) {
  const game = currentGame.value;
  if (!game) return false;
  return game.puzzle[cellIndex] !== 0;
}

async function inputDigit(value) {
  const cell = selectedCell.value;
  if (cell < 0) return;
  const game = currentGame.value;
  if (!game || game.status !== "playing" || isActing.value) return;
  if (isGivenCell(cell)) return;

  const action = value === 0
    ? { type: "erase", cellIndex: cell, revision: game.revision }
    : { type: "fill", cellIndex: cell, value, revision: game.revision };

  // 乐观更新。
  const optimisticBoard = [...game.board];
  optimisticBoard[cell] = value;
  games[selectedDifficulty.value] = { ...game, board: optimisticBoard, moves: game.moves + 1 };

  try {
    await performAction(game, action);
  } catch {
    // performAction 已在 409 时重新拉取，乐观更新会被覆盖。
  }
}

async function resetGame() {
  const game = currentGame.value;
  if (!game || isStarting.value || isActing.value) return;
  const shouldConfirm = game.status === "playing" && game.moves > 0;
  if (shouldConfirm && !window.confirm("当前谜题仍在进行，确认放弃并重新开局吗？放弃的谜题不会计入成绩。")) return;

  isActing.value = true;
  try {
    await deleteSudokuGame(props.sessionToken, game.gameId, game.revision);
  } catch (error) {
    if (error.status !== 404) {
      errorMessage.value = error.message || "清除旧对局失败。";
      await loadData({ background: true });
      return;
    }
    // 404 表示对局已在其他页面结束，继续开新局。
  } finally {
    isActing.value = false;
  }
  games[selectedDifficulty.value] = null;
  await startGame();
}

function cellClass(index) {
  const game = currentGame.value;
  const classes = [];
  if (!game) return classes;
  const row = Math.floor(index / 9);
  const col = index % 9;
  const selected = selectedCell.value;

  if (isGivenCell(index)) classes.push("given");
  if (conflictSet.value.has(index)) classes.push("conflict");

  if (selected >= 0) {
    const selRow = Math.floor(selected / 9);
    const selCol = selected % 9;
    if (selected === index) classes.push("selected");
    else if (row === selRow || col === selCol
      || (Math.floor(row / 3) === Math.floor(selRow / 3)
        && Math.floor(col / 3) === Math.floor(selCol / 3))) {
      classes.push("peer");
    }
    // 与选中格相同数字的格子高亮。
    if (game.board[selected] > 0 && game.board[index] === game.board[selected] && selected !== index) {
      classes.push("same-value");
    }
  }

  // 3x3 宫边框。
  if (col % 3 === 2 && col !== 8) classes.push("box-border-right");
  if (row % 3 === 2 && row !== 8) classes.push("box-border-bottom");
  return classes;
}

function moveSelection(deltaRow, deltaCol) {
  if (selectedCell.value < 0) {
    selectedCell.value = 40;
    return;
  }
  const row = Math.floor(selectedCell.value / 9);
  const col = selectedCell.value % 9;
  const nextRow = Math.min(8, Math.max(0, row + deltaRow));
  const nextCol = Math.min(8, Math.max(0, col + deltaCol));
  selectedCell.value = nextRow * 9 + nextCol;
}

function handleKeydown(event) {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target;
  if (target?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName)) return;

  if (!currentGame.value || currentGame.value.status !== "playing") return;
  const key = event.key;
  if (key >= "1" && key <= "9") {
    event.preventDefault();
    void inputDigit(Number(key));
  } else if (key === "Backspace" || key === "Delete" || key === "0") {
    event.preventDefault();
    void inputDigit(0);
  } else if (key === "ArrowUp") {
    event.preventDefault();
    moveSelection(-1, 0);
  } else if (key === "ArrowDown") {
    event.preventDefault();
    moveSelection(1, 0);
  } else if (key === "ArrowLeft") {
    event.preventDefault();
    moveSelection(0, -1);
  } else if (key === "ArrowRight") {
    event.preventDefault();
    moveSelection(0, 1);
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
  window.removeEventListener("keydown", handleKeydown);
  if (timerInterval) clearInterval(timerInterval);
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
  <section class="sudoku-page board-game-page" aria-labelledby="sudoku-title">
    <div ref="difficultyDeckRef" class="difficulty-deck" aria-label="数独难度">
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
        <span class="difficulty-spec">挖空 {{ preset.holes }} 格</span>
        <span class="difficulty-best">
          最快 {{ bestFor(preset.difficulty) ? formatDuration(bestFor(preset.difficulty).durationMs) : "----" }}
        </span>
      </button>
    </div>

    <div class="sudoku-layout">
      <article class="sudoku-console" :class="`status-${statusTone}`">
        <header class="console-header">
          <div class="console-brand">
            <span class="console-mark"><Grid3x3 :size="18" stroke-width="2.2" /></span>
            <div>
              <h2 id="sudoku-title">GRID / 08</h2>
              <p>{{ currentPreset.label }}谜题 · {{ statusLabel }}</p>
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
            剩余 {{ emptyCount }} 格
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
              <Grid3x3 :size="34" stroke-width="1.8" />
              <strong>开始新的一局</strong>
              <p>每行每列每宫 1-9 不重复</p>
            </div>
            <div v-else class="playfield-wrap">
              <div
                class="sudoku-board"
                role="grid"
                aria-label="数独棋盘，9 行 9 列"
              >
                <button
                  v-for="(value, index) in currentGame.board"
                  :key="`cell-${currentGame.gameId}-${index}`"
                  class="sudoku-cell"
                  :class="cellClass(index)"
                  type="button"
                  :disabled="currentGame.status !== 'playing' || isGivenCell(index)"
                  :aria-label="`第 ${Math.floor(index / 9) + 1} 行第 ${index % 9 + 1} 列${isGivenCell(index) ? '，给定数字 ' + value : value > 0 ? '，当前 ' + value : '，空格'}`"
                  @click="selectedCell = index"
                >
                  {{ value > 0 ? value : "" }}
                </button>

                <div v-if="currentGame.status === 'over'" class="board-overlay">
                  <strong>谜题完成</strong>
                  <p>{{ currentGame.moves }} 步 · {{ elapsedText }}</p>
                  <button type="button" :disabled="isStarting || isActing" @click="resetGame">
                    <RotateCcw :size="15" />
                    再来一局
                  </button>
                </div>
              </div>

              <aside class="input-panel" aria-label="数字输入">
                <div class="digit-grid">
                  <button
                    v-for="digit in 9"
                    :key="`digit-${digit}`"
                    class="digit-button"
                    type="button"
                    :disabled="currentGame.status !== 'playing' || selectedCell < 0 || isGivenCell(selectedCell) || isActing"
                    @click="inputDigit(digit)"
                  >
                    {{ digit }}
                    <small v-if="digitRemaining[digit - 1] > 0">{{ digitRemaining[digit - 1] }}</small>
                  </button>
                </div>
                <button
                  class="erase-button"
                  type="button"
                  :disabled="currentGame.status !== 'playing' || selectedCell < 0 || isGivenCell(selectedCell) || isActing"
                  @click="inputDigit(0)"
                >
                  <Eraser :size="14" />
                  擦除
                </button>
              </aside>
            </div>
          </template>
        </div>

        <footer class="console-footer">
          <p class="footer-tip">
            <template v-if="!currentGame">点击上方区域开始，红字表示同行/列/宫冲突。</template>
            <template v-else-if="currentGame.status === 'playing'">点选格子后，用键盘或下方数字键填写，退格/擦除清除。</template>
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
            <span>{{ currentPreset.label }}最快完成</span>
            <strong>{{ bestFor(selectedDifficulty) ? formatDuration(bestFor(selectedDifficulty).durationMs) : "--:--" }}</strong>
            <small>{{ bestFor(selectedDifficulty) ? `${bestFor(selectedDifficulty).moves} 步操作` : "完成首局后记录" }}</small>
          </div>
          <div class="best-list">
            <div v-for="preset in presets" :key="preset.difficulty">
              <span>{{ preset.label }}</span>
              <b>{{ bestFor(preset.difficulty) ? formatDuration(bestFor(preset.difficulty).durationMs) : "暂无" }}</b>
            </div>
          </div>
        </section>

        <section v-if="canViewLeaderboard" class="leaderboard-card">
          <div class="panel-heading">
            <div>
              <span class="eyebrow">GRID RANK</span>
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
              :key="`${item.rank}-${item.displayName}-${index}`"
              :class="{ current: item.isCurrentUser }"
            >
              <span class="rank-number">{{ String(item.rank).padStart(2, "0") }}</span>
              <span class="rank-name" :title="item.displayName">{{ item.displayName }}</span>
              <strong>{{ formatDuration(item.durationMs) }}</strong>
              <small>{{ item.moves }} 步</small>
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
.sudoku-page {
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

.sudoku-layout {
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

.sudoku-console {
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

.sudoku-board {
  position: relative;
  display: grid;
  /* 右侧键盘宽 150px，另留 14px 间距与棋盘两侧边框。 */
  --square: min(44px, calc((100cqi - 150px - 14px - 4px) / 9));
  grid-template-columns: repeat(9, var(--square));
  grid-auto-rows: var(--square);
  border: 2px solid #3d5049;
  border-radius: 6px;
  background: #fdfefc;
  overflow: hidden;
}

.sudoku-cell {
  display: grid;
  place-items: center;
  border: 0.5px solid rgba(70, 91, 86, 0.22);
  background: #fdfefc;
  color: #1d6fa8;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: min(21px, 7cqi);
  line-height: 1;
  font-weight: 700;
  cursor: pointer;
  padding: 0;
  transition: background 90ms ease;
}

.sudoku-cell.given {
  background: #e8eeea;
  color: #22332e;
  font-weight: 800;
  cursor: default;
}

.sudoku-cell.peer {
  background: #eef5f0;
}

.sudoku-cell.given.peer {
  background: #dde8e1;
}

.sudoku-cell.same-value {
  background: #d9ede2;
}

.sudoku-cell.selected {
  background: #c6e8da;
  box-shadow: inset 0 0 0 2px rgba(15, 118, 110, 0.55);
}

.sudoku-cell.conflict {
  color: #dc4545;
}

.sudoku-cell.conflict.selected {
  color: #b91c1c;
}

.sudoku-cell.box-border-right {
  border-right: 2px solid #3d5049;
}

.sudoku-cell.box-border-bottom {
  border-bottom: 2px solid #3d5049;
}

.sudoku-cell:focus-visible {
  outline: 2px solid rgba(15, 118, 110, 0.6);
  outline-offset: -2px;
}

.sudoku-cell:disabled {
  cursor: default;
}

.board-overlay {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: grid;
  gap: 6px;
  place-items: center;
  border-radius: 4px;
  background: rgba(23, 41, 37, 0.74);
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

.input-panel {
  display: grid;
  gap: 8px;
  align-content: start;
}

.digit-grid {
  display: grid;
  grid-template-columns: repeat(3, 46px);
  gap: 6px;
}

.digit-button {
  position: relative;
  display: grid;
  place-items: center;
  height: 42px;
  border: 1px solid rgba(78, 98, 93, 0.28);
  border-radius: 9px;
  background: #f6f9f6;
  color: #1d4e46;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 18px;
  font-weight: 800;
  cursor: pointer;
  transition: border-color 140ms ease, background 140ms ease, transform 120ms ease;
}

.digit-button:hover:not(:disabled) {
  border-color: rgba(15, 118, 110, 0.5);
  background: #e4f5ee;
  transform: translateY(-1px);
}

.digit-button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.digit-button small {
  position: absolute;
  top: 2px;
  right: 5px;
  color: #94a3a0;
  font-size: 9px;
  font-weight: 700;
}

.erase-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  border: 1px solid rgba(78, 98, 93, 0.28);
  border-radius: 9px;
  background: #f6f9f6;
  color: #55655f;
  font-size: 12px;
  font-weight: 750;
  cursor: pointer;
  transition: border-color 140ms ease, color 140ms ease;
}

.erase-button:hover:not(:disabled) {
  border-color: rgba(220, 69, 69, 0.45);
  color: #dc4545;
}

.erase-button:disabled {
  opacity: 0.4;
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
  .sudoku-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .record-panel {
    grid-template-rows: none;
  }
}

/* 触屏键盘移到棋盘下方。九个 44px 按键加八个间隙需 436px。 */
@media (pointer: coarse), (max-width: 620px) {
  .playfield-wrap {
    flex-direction: column;
    align-items: center;
    gap: 12px;
    width: min(436px, 100%);
  }

  .sudoku-board {
    --square: min(44px, calc((100cqi - 4px) / 9));
  }

  .input-panel {
    width: 100%;
  }

  .digit-grid {
    grid-template-columns: repeat(9, minmax(0, 1fr));
    gap: 5px;
  }

  @container (width < 436px) {
    .digit-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  }

  .digit-button {
    height: 48px;
    font-size: 20px;
    touch-action: manipulation;
  }

  .digit-button small {
    top: 1px;
    right: 3px;
    font-size: 8px;
  }

  .erase-button {
    height: 44px;
    touch-action: manipulation;
  }
}
</style>
