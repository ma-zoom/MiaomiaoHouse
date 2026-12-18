<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import {
  Anchor,
  Bell,
  Brain,
  Cloud,
  Flame,
  Gem,
  Heart,
  Leaf,
  LoaderCircle,
  Medal,
  Moon,
  RotateCcw,
  Rocket,
  ShieldCheck,
  Star,
  Sun,
  Timer,
  Trophy,
  Zap
} from "@lucide/vue";
import {
  deleteMemoryMatchGame,
  getMemoryMatchData,
  getMemoryMatchLeaderboard,
  saveMemoryMatchGame,
  startMemoryMatchGame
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
  { difficulty: "easy", label: "轻松", cols: 4, pairs: 6 },
  { difficulty: "classic", label: "经典", cols: 4, pairs: 8 },
  { difficulty: "challenge", label: "挑战", cols: 6, pairs: 12 }
];

const CARD_FACES = [
  { icon: Heart, color: "#e11d48" },
  { icon: Star, color: "#f59e0b" },
  { icon: Moon, color: "#7c6cf0" },
  { icon: Sun, color: "#ea8a0a" },
  { icon: Cloud, color: "#4d7ce0" },
  { icon: Zap, color: "#d97706" },
  { icon: Flame, color: "#ea580c" },
  { icon: Leaf, color: "#16a34a" },
  { icon: Gem, color: "#0891b2" },
  { icon: Rocket, color: "#9333ea" },
  { icon: Anchor, color: "#475569" },
  { icon: Bell, color: "#b45309" }
];

const presets = ref(defaultPresets);
const selectedDifficulty = ref("classic");
const games = reactive({ easy: null, classic: null, challenge: null });
const personalBests = ref([]);
const leaderboard = ref([]);
const serverAllowsLeaderboard = ref(false);
const isLoading = ref(true);
const isStarting = ref(false);
const isActing = ref(false);
const isLeaderboardLoading = ref(false);
const errorMessage = ref("");
useAppToastSource(errorMessage, { type: "error", key: "memory-match-error", actionLabel: "重新载入", onAction: loadData });
const saveMessage = ref("");
const nowTick = ref(Date.now());
const revealed = reactive(new Set());
const missPair = ref([]);
const isLocked = ref(false);

let isUnmounted = false;
let leaderboardRequestId = 0;
let actionPromise = null;
let loadRequestId = 0;
let lockTimer = null;
let timerInterval = null;

const currentPreset = computed(() => {
  return presets.value.find((item) => item.difficulty === selectedDifficulty.value)
    || defaultPresets[1];
});
const currentGame = computed(() => games[selectedDifficulty.value] || null);
const statusLabel = computed(() => {
  if (!currentGame.value) return "待开局";
  return currentGame.value.status === "over" ? "已通关" : "进行中";
});
const statusTone = computed(() => {
  if (!currentGame.value) return "idle";
  return currentGame.value.status === "over" ? "won" : "playing";
});

const cards = computed(() => {
  const game = currentGame.value;
  if (!game || !Array.isArray(game.deck)) return [];
  return game.deck.map((symbol, index) => {
    const face = CARD_FACES[symbol % CARD_FACES.length] || CARD_FACES[0];
    const isOpen = game.matched[index] === true || revealed.has(index);
    return {
      index,
      symbol,
      face,
      matched: game.matched[index] === true,
      isOpen,
      isMiss: missPair.value.includes(index)
    };
  });
});

const matchedPairsCount = computed(() => {
  const game = currentGame.value;
  if (!game) return 0;
  return game.matched.filter(Boolean).length / 2;
});

const boardStyle = computed(() => {
  const cols = currentGame.value?.cols || currentPreset.value.cols || 4;
  return {
    "--card-cols": cols,
    "--card-limit": cols >= 6 ? "66px" : "84px"
  };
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
    deck: Array.isArray(item.deck) ? [...item.deck] : [],
    matched: Array.isArray(item.matched) ? [...item.matched] : [],
    flipped: Array.isArray(item.flipped) ? [...item.flipped] : [],
    moves: Number(item.moves) || 0,
    revision: Number(item.revision) || 1,
    pairs: Number(item.pairs) || 8,
    cols: Number(item.cols) || 4,
    rows: Number(item.rows) || 4
  };
}

function syncRevealedFromGame(game) {
  revealed.clear();
  missPair.value = [];
  isLocked.value = false;
  if (lockTimer) {
    clearTimeout(lockTimer);
    lockTimer = null;
  }
  if (game) {
    game.flipped.forEach((index) => revealed.add(index));
  }
}

async function loadData(options = {}) {
  const requestId = ++loadRequestId;
  if (!options.background) isLoading.value = true;
  try {
    const data = await getMemoryMatchData(props.sessionToken);
    if (isUnmounted || requestId !== loadRequestId) return;
    if (Array.isArray(data.presets) && data.presets.length > 0) {
      presets.value = data.presets;
    }
    const gamesMap = { easy: null, classic: null, challenge: null };
    (data.progress || []).forEach((item) => {
      if (Object.hasOwn(gamesMap, item.difficulty)) gamesMap[item.difficulty] = decorateGame(item);
    });
    Object.keys(games).forEach((key) => {
      games[key] = gamesMap[key];
    });
    personalBests.value = Array.isArray(data.personalBests) ? data.personalBests : [];
    serverAllowsLeaderboard.value = data.canViewLeaderboard === true;
    errorMessage.value = "";
    const game = games[selectedDifficulty.value];
    syncRevealedFromGame(game);
  } catch (error) {
    if (!isUnmounted && requestId === loadRequestId) {
      errorMessage.value = error.message || "读取记忆翻牌进度失败。";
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
    const data = await getMemoryMatchLeaderboard(props.sessionToken, selectedDifficulty.value, 20);
    if (isUnmounted || requestId !== leaderboardRequestId) return;
    leaderboard.value = Array.isArray(data.items) ? data.items : [];
  } catch (error) {
    if (!isUnmounted && requestId === leaderboardRequestId) {
      leaderboard.value = [];
      if (error.status !== 403) errorMessage.value = error.message || "读取记忆翻牌排行榜失败。";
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
  syncRevealedFromGame(games[difficulty]);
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
    const result = await startMemoryMatchGame(props.sessionToken, difficulty);
    if (isUnmounted) return;
    games[difficulty] = decorateGame(result.item);
    syncRevealedFromGame(games[difficulty]);
    saveMessage.value = "新牌局已保存";
  } catch (error) {
    if (!isUnmounted) {
      errorMessage.value = error.message || "新建记忆翻牌对局失败。";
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
      const result = await saveMemoryMatchGame(props.sessionToken, game.gameId, action);
      if (!isUnmounted) {
        games[result.item?.difficulty || selectedDifficulty.value] = decorateGame(result.item);
        if (result.personalBests) personalBests.value = result.personalBests;
        if (result.completed && result.score) {
          saveMessage.value = `通关：${result.score.moves} 次 / ${formatDuration(result.score.durationMs)}`;
          vibrateWin();
        }
      }
      return result;
    } catch (error) {
      if (!isUnmounted) {
        errorMessage.value = error.message || "记忆翻牌操作失败。";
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

async function flipCard(cardIndex) {
  if (isLocked.value || isLoading.value || isStarting.value || isActing.value) return;
  const game = currentGame.value;
  if (!game) {
    await startGame();
    return;
  }
  if (game.status !== "playing") return;
  if (game.matched[cardIndex] || revealed.has(cardIndex)) return;

  // 乐观翻开。
  revealed.add(cardIndex);
  try {
    const result = await performAction(game, {
      type: "flip",
      cardIndex,
      revision: game.revision
    });
    if (!result || !result.item) return;

    const item = result.item;
    if (item.flipped.length === 2) {
      const [first, second] = item.flipped;
      if (item.deck[first] !== item.deck[second]) {
        // 不配对：短暂停留后合上。
        missPair.value = [first, second];
        isLocked.value = true;
        lockTimer = setTimeout(() => {
          if (isUnmounted) return;
          revealed.delete(first);
          revealed.delete(second);
          missPair.value = [];
          isLocked.value = false;
          lockTimer = null;
        }, 900);
      } else {
        // 配对成功：轻触觉反馈。
        vibrateLight();
      }
    } else {
      missPair.value = [];
    }
  } catch {
    revealed.delete(cardIndex);
  }
}

async function resetGame() {
  const game = currentGame.value;
  if (!game || isStarting.value || isActing.value) return;
  const shouldConfirm = game.status === "playing" && game.moves > 0;
  if (shouldConfirm && !window.confirm("当前牌局仍在进行，确认放弃并重新开局吗？放弃的牌局不会计入成绩。")) return;

  isActing.value = true;
  try {
    await deleteMemoryMatchGame(props.sessionToken, game.gameId, game.revision);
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
  syncRevealedFromGame(null);
  await startGame();
}

onMounted(async () => {
  difficultySwipe.bind();
  timerInterval = window.setInterval(() => {
    nowTick.value = Date.now();
  }, 1000);
  await loadData();
  if (canViewLeaderboard.value) await loadLeaderboard();
});

onBeforeUnmount(() => {
  isUnmounted = true;
  if (lockTimer) clearTimeout(lockTimer);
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
  <section class="mmatch-page board-game-page" aria-labelledby="mmatch-title">
    <div ref="difficultyDeckRef" class="difficulty-deck" aria-label="记忆翻牌难度">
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
        <span class="difficulty-spec">{{ preset.pairs }} 对配对</span>
        <span class="difficulty-best">
          最好 {{ bestFor(preset.difficulty) ? `${bestFor(preset.difficulty).moves} 次` : "----" }}
        </span>
      </button>
    </div>

    <div class="mmatch-layout">
      <article class="mmatch-console" :class="`status-${statusTone}`">
        <header class="console-header">
          <div class="console-brand">
            <span class="console-mark"><Brain :size="18" stroke-width="2.2" /></span>
            <div>
              <h2 id="mmatch-title">MEMO / 05</h2>
              <p>{{ currentPreset.label }}牌局 · {{ statusLabel }}</p>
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
            已配对 {{ matchedPairsCount }} / {{ currentGame.pairs }}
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
              <Brain :size="34" stroke-width="1.8" />
              <strong>开始新的一局</strong>
              <p>翻开两张相同的牌即配对成功</p>
            </div>
            <div
              v-else
              class="card-board"
              :style="boardStyle"
              role="grid"
              :aria-label="`${currentPreset.label}记忆翻牌，${currentGame.pairs} 对`"
            >
              <button
                v-for="card in cards"
                :key="`${currentGame.gameId}-${card.index}`"
                class="card"
                :class="{ open: card.isOpen, matched: card.matched, miss: card.isMiss }"
                type="button"
                :disabled="card.matched || currentGame.status !== 'playing' || isLocked || isActing"
                :aria-label="card.isOpen ? `已翻开的第 ${card.index + 1} 张牌` : `第 ${card.index + 1} 张背面朝上的牌`"
                @click="flipCard(card.index)"
              >
                <span class="card-inner">
                  <span class="card-face card-face-back">
                    <Brain :size="22" stroke-width="1.6" />
                  </span>
                  <span class="card-face card-face-front" :style="{ '--face-color': card.face.color }">
                    <component :is="card.face.icon" :size="26" stroke-width="1.9" />
                  </span>
                </span>
              </button>

              <div v-if="currentGame.status === 'over'" class="board-overlay">
                <strong>全部配对完成</strong>
                <p>{{ currentGame.moves }} 次翻牌 · {{ elapsedText }}</p>
                <button type="button" :disabled="isStarting || isActing" @click="resetGame">
                  <RotateCcw :size="15" />
                  再来一局
                </button>
              </div>
            </div>
          </template>
        </div>

        <footer class="console-footer">
          <p class="footer-tip">
            <template v-if="!currentGame">点击上方区域开始，翻开两张相同图案的牌即可配对。</template>
            <template v-else-if="currentGame.status === 'playing'">用更少的翻牌次数和更短的时间通关，成绩更好。</template>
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
            <span>{{ currentPreset.label }}最少翻牌次数</span>
            <strong>{{ bestFor(selectedDifficulty) ? bestFor(selectedDifficulty).moves : "----" }}</strong>
            <small>{{ bestFor(selectedDifficulty) ? `用时 ${formatDuration(bestFor(selectedDifficulty).durationMs)}` : "完成首局后记录" }}</small>
          </div>
          <div class="best-list">
            <div v-for="preset in presets" :key="preset.difficulty">
              <span>{{ preset.label }}</span>
              <b>{{ bestFor(preset.difficulty) ? `${bestFor(preset.difficulty).moves} 次` : "暂无" }}</b>
            </div>
          </div>
        </section>

        <section v-if="canViewLeaderboard" class="leaderboard-card">
          <div class="panel-heading">
            <div>
              <span class="eyebrow">MEMORY RANK</span>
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
              <strong>{{ item.moves }} 次</strong>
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
.mmatch-page {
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

.mmatch-layout {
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

.mmatch-console {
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

.card-board {
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--card-cols), var(--card-size));
  grid-auto-rows: var(--card-size);
  gap: 9px;
  border: 1px solid rgba(70, 91, 86, 0.3);
  border-radius: 13px;
  background: #cad4cf;
  padding: 12px;
  box-shadow: inset 0 0 0 3px rgba(216, 230, 223, 0.6);
}

.card {
  border: none;
  background: transparent;
  padding: 0;
  cursor: pointer;
  perspective: 700px;
}

.card:disabled {
  cursor: default;
}

.card:focus-visible {
  outline: 2px solid rgba(15, 118, 110, 0.6);
  outline-offset: 2px;
  border-radius: 10px;
}

.card-inner {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  transform-style: preserve-3d;
  transition: transform 360ms cubic-bezier(0.4, 0.2, 0.2, 1);
}

.card.open .card-inner {
  transform: rotateY(180deg);
}

.card-face {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  border-radius: 10px;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
}

.card-face-back {
  border: 1px solid rgba(70, 91, 86, 0.34);
  background:
    radial-gradient(circle at 25% 25%, rgba(15, 118, 110, 0.16), transparent 55%),
    linear-gradient(160deg, #37544d, #223832);
  color: rgba(216, 236, 228, 0.85);
  box-shadow: 0 2px 5px rgba(44, 62, 57, 0.18);
}

.card:hover:not(:disabled):not(.open) .card-face-back {
  border-color: rgba(15, 118, 110, 0.6);
  box-shadow: 0 4px 10px rgba(15, 118, 110, 0.2);
}

.card-face-front {
  transform: rotateY(180deg);
  border: 1px solid color-mix(in srgb, var(--face-color, #0f766e) 55%, transparent);
  background: linear-gradient(160deg, #fdfefc, #eef4ee);
  color: var(--face-color, #0f766e);
  box-shadow: 0 2px 5px rgba(44, 62, 57, 0.12);
}

.card.matched .card-face-front {
  border-color: rgba(15, 118, 110, 0.55);
  background: linear-gradient(160deg, #d9f6e8, #bdecD5);
  animation: match-pulse 420ms ease;
}

.card.miss .card-face-front {
  border-color: rgba(220, 69, 69, 0.65);
  animation: miss-shake 420ms ease;
}

@keyframes match-pulse {
  0% {
    transform: rotateY(180deg) scale(1);
  }

  45% {
    transform: rotateY(180deg) scale(1.12);
  }

  100% {
    transform: rotateY(180deg) scale(1);
  }
}

@keyframes miss-shake {
  0%,
  100% {
    transform: rotateY(180deg) translateX(0);
  }

  25% {
    transform: rotateY(180deg) translateX(-3px);
  }

  60% {
    transform: rotateY(180deg) translateX(3px);
  }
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
  .mmatch-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .record-panel {
    grid-template-rows: none;
  }
}
</style>
