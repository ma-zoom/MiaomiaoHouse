<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { Activity, Gauge, LoaderCircle, Medal, ShieldCheck, Timer, Trophy, Zap } from "@lucide/vue";
import {
  getReactionLeaderboard,
  getReactionTestData,
  saveReactionAttempt
} from "../api/client.js";
import { vibrateLight, vibrateWin } from "../utils/haptics.js";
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

const phase = ref("idle");
const lastMs = ref(null);
const best = ref(null);
const recentAttempts = ref([]);
const leaderboard = ref([]);
const serverAllowsLeaderboard = ref(false);
const isLoading = ref(true);
const isSaving = ref(false);
const errorMessage = ref("");
useAppToastSource(errorMessage, { type: "error", key: "reaction-test-error", actionLabel: "重新载入", onAction: loadData });
const saveMessage = ref("");

let waitTimer = null;
let readyAt = 0;
let isUnmounted = false;
let leaderboardRequestId = 0;

const canViewLeaderboard = computed(() => props.canViewLeaderboard && serverAllowsLeaderboard.value);
const recentAverage = computed(() => {
  const values = recentAttempts.value.map((item) => item.reactionMs);
  if (values.length === 0) return null;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
});
const arenaMeta = computed(() => {
  switch (phase.value) {
    case "waiting":
      return { label: "等待变绿", hint: "沉住气，绿色出现的瞬间再点", tone: "waiting" };
    case "ready":
      return { label: "现在点击！", hint: "快！", tone: "ready" };
    case "result":
      return {
        label: lastMs.value !== null ? `${lastMs.value} ms` : "完成",
        hint: "点击任意处再来一轮",
        tone: "result"
      };
    case "foul":
      return { label: "太早了", hint: "抢跑无效，点击重新开始", tone: "foul" };
    default:
      return { label: "点击开始", hint: "测试你的手速：变绿立刻点击", tone: "idle" };
  }
});

function clearWaitTimer() {
  if (waitTimer !== null) {
    window.clearTimeout(waitTimer);
    waitTimer = null;
  }
}

function beginTurn() {
  clearWaitTimer();
  phase.value = "waiting";
  const delay = 1200 + Math.floor(Math.random() * 2600);
  waitTimer = window.setTimeout(() => {
    waitTimer = null;
    readyAt = performance.now();
    phase.value = "ready";
  }, delay);
}

async function saveAttempt(reactionMs) {
  isSaving.value = true;
  try {
    const result = await saveReactionAttempt(props.sessionToken, reactionMs);
    if (isUnmounted) return;
    if (result.best) best.value = result.best;
    if (result.attempt) {
      recentAttempts.value = [...recentAttempts.value, result.attempt].slice(-10);
    }
    const isRecord = best.value?.id === result.attempt?.id;
    saveMessage.value = isRecord ? "新纪录已写入数据库" : "成绩已保存";
    // 新纪录给胜利震感，普通成绩轻反馈。
    if (isRecord) vibrateWin();
    else vibrateLight();
    if (canViewLeaderboard.value) void loadLeaderboard();
  } catch (error) {
    if (!isUnmounted) errorMessage.value = error.message || "反应成绩保存失败。";
  } finally {
    if (!isUnmounted) isSaving.value = false;
  }
}

function handleArenaAction() {
  if (isLoading.value) return;
  errorMessage.value = "";
  if (phase.value === "waiting") {
    clearWaitTimer();
    phase.value = "foul";
    return;
  }
  if (phase.value === "ready") {
    lastMs.value = Math.max(1, Math.round(performance.now() - readyAt));
    phase.value = "result";
    void saveAttempt(lastMs.value);
    return;
  }
  beginTurn();
}

function handleKeydown(event) {
  if (event.defaultPrevented) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target;
  if (target?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName)) return;
  if (event.code === "Space" || event.key === "Enter") {
    event.preventDefault();
    handleArenaAction();
  }
}

async function loadLeaderboard() {
  if (!canViewLeaderboard.value) return;
  const requestId = ++leaderboardRequestId;
  try {
    const data = await getReactionLeaderboard(props.sessionToken, 20);
    if (requestId === leaderboardRequestId) {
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
  }
}

async function loadData() {
  isLoading.value = true;
  errorMessage.value = "";
  try {
    const data = await getReactionTestData(props.sessionToken);
    if (isUnmounted) return;
    best.value = data.best || null;
    recentAttempts.value = Array.isArray(data.recentAttempts) ? data.recentAttempts : [];
    serverAllowsLeaderboard.value = data.canViewLeaderboard === true;
    if (canViewLeaderboard.value) await loadLeaderboard();
  } catch (error) {
    if (!isUnmounted) errorMessage.value = error.message || "反应力数据加载失败。";
  } finally {
    if (!isUnmounted) isLoading.value = false;
  }
}

function formatMs(value) {
  const ms = Number(value);
  return Number.isFinite(ms) ? `${ms} ms` : "-- ms";
}

function formatTime(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

onMounted(async () => {
  window.addEventListener("keydown", handleKeydown);
  await loadData();
});

onBeforeUnmount(() => {
  isUnmounted = true;
  clearWaitTimer();
  window.removeEventListener("keydown", handleKeydown);
});
</script>

<template>
  <section class="reaction-page" aria-labelledby="reaction-title">
    <div class="reaction-layout">
      <article class="reaction-console">
        <header class="console-header">
          <div class="console-brand">
            <span class="console-mark"><Zap :size="18" stroke-width="2.2" /></span>
            <div>
              <h2 id="reaction-title">REFLEX / 02</h2>
              <p>反应力测试 · {{ arenaMeta.label }}</p>
            </div>
          </div>
          <div class="console-meters">
            <div class="meter-block">
              <span><Medal :size="13" /> BEST</span>
              <strong>{{ best ? best.reactionMs : "----" }}</strong>
            </div>
            <div class="meter-block meter-time">
              <span><Timer :size="13" /> LAST</span>
              <strong>{{ lastMs !== null ? lastMs : "----" }}</strong>
            </div>
          </div>
        </header>

        <div
          class="reaction-arena"
          :class="`arena-${arenaMeta.tone}`"
          role="button"
          tabindex="0"
          :aria-label="`反应力测试区域，${arenaMeta.label}`"
          @click="handleArenaAction"
          @keydown.prevent.enter="handleArenaAction"
          @keydown.prevent.space="handleArenaAction"
        >
          <div v-if="isLoading" class="arena-loading">
            <LoaderCircle :size="28" class="spin" />
            正在读取记录
          </div>
          <template v-else>
            <Zap :size="42" stroke-width="2" class="arena-icon" />
            <strong class="arena-label">{{ arenaMeta.label }}</strong>
            <p class="arena-hint">{{ arenaMeta.hint }}</p>
            <p v-if="isSaving" class="arena-saving"><LoaderCircle :size="14" class="spin" /> 正在保存</p>
          </template>
        </div>

        <footer class="console-footer">
          <p><Gauge :size="15" /> 空格键等效点击；抢跑视为无效，立刻重来。</p>
          <p class="save-indicator" role="status" aria-live="polite">{{ saveMessage || "每次成绩自动保存" }}</p>
        </footer>
      </article>

      <aside class="record-panel">
        <section class="personal-record-card">
          <div class="panel-heading">
            <div>
              <span class="eyebrow">PERSONAL FILE</span>
              <h3>我的反应档案</h3>
            </div>
            <Activity :size="22" stroke-width="1.8" />
          </div>
          <div class="best-readout">
            <span>历史最快</span>
            <strong>{{ best ? `${best.reactionMs} ms` : "-- ms" }}</strong>
            <small>{{ best ? `达成于 ${formatTime(best.createdAt)}` : "完成首次测试后记录" }}</small>
          </div>
          <div class="stat-row">
            <div>
              <span>近10次均值</span>
              <b>{{ recentAverage !== null ? `${recentAverage} ms` : "暂无" }}</b>
            </div>
            <div>
              <span>测试次数</span>
              <b>{{ recentAttempts.length }}</b>
            </div>
          </div>
          <div v-if="recentAttempts.length > 0" class="attempt-list">
            <div v-for="attempt in [...recentAttempts].reverse()" :key="attempt.id">
              <span>{{ formatTime(attempt.createdAt) }}</span>
              <b :class="{ record: best?.id === attempt.id }">{{ attempt.reactionMs }} ms</b>
            </div>
          </div>
        </section>

        <section v-if="canViewLeaderboard" class="leaderboard-card">
          <div class="panel-heading">
            <div>
              <span class="eyebrow">REFLEX RANK</span>
              <h3>反应力排行榜</h3>
            </div>
            <Trophy :size="21" stroke-width="1.8" />
          </div>
          <ol v-if="leaderboard.length > 0" class="rank-list">
            <li
              v-for="(item, index) in leaderboard"
              :key="`${item.rank}-${item.displayName}-${item.reactionMs}-${index}`"
              :class="{ current: item.isCurrentUser }"
            >
              <span class="rank-number">{{ String(item.rank).padStart(2, "0") }}</span>
              <span class="rank-name" :title="item.displayName">{{ item.displayName }}</span>
              <strong>{{ item.reactionMs }} ms</strong>
            </li>
          </ol>
          <div v-else class="empty-rank">
            <Trophy :size="28" stroke-width="1.5" />
            <p>还没有任何反应记录</p>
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
.reaction-page {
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

.reaction-layout {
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

.reaction-console {
  display: grid;
  min-width: 0;
  min-height: 0;
  grid-template-rows: auto minmax(0, 1fr) auto;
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

.reaction-arena {
  position: relative;
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 8px;
  margin: 14px;
  border-radius: 12px;
  border: 1px solid rgba(78, 98, 93, 0.26);
  cursor: pointer;
  user-select: none;
  transition: background 90ms ease, border-color 90ms ease, box-shadow 90ms ease;
  outline: none;
}

.reaction-arena:focus-visible {
  box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.35);
}

.arena-idle {
  background: linear-gradient(160deg, #eef2ef, #e2e8e4);
}

.arena-waiting {
  background: linear-gradient(160deg, #fde2e2, #f8c9c9);
  border-color: rgba(220, 69, 69, 0.4);
}

.arena-ready {
  background: linear-gradient(160deg, #bbf7d0, #86efac);
  border-color: rgba(22, 163, 74, 0.5);
}

.arena-result {
  background: linear-gradient(160deg, #ccfbf1, #99f6e4);
  border-color: rgba(15, 118, 110, 0.45);
}

.arena-foul {
  background: linear-gradient(160deg, #fef3c7, #fde68a);
  border-color: rgba(217, 119, 6, 0.45);
}

.arena-icon {
  color: rgba(20, 36, 33, 0.55);
}

.arena-ready .arena-icon {
  color: #14532d;
}

.arena-label {
  color: #162420;
  font-size: clamp(28px, 6vw, 54px);
  font-weight: 850;
  letter-spacing: 0.02em;
}

.arena-hint {
  margin: 0;
  color: #43534d;
  font-size: 13px;
  font-weight: 650;
}

.arena-loading {
  display: grid;
  justify-items: center;
  gap: 10px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 650;
}

.arena-saving {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--mint);
  font-size: 11px;
  font-weight: 700;
}

.console-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-top: 1px solid rgba(78, 98, 93, 0.24);
  background: #e9efeb;
  padding: 8px 14px;
}

.console-footer p {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: #62736f;
  font-size: 11px;
  font-weight: 650;
}

.save-indicator {
  color: var(--mint) !important;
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

.stat-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-bottom: 10px;
}

.stat-row div {
  display: grid;
  gap: 2px;
  border: 1px solid rgba(100, 116, 139, 0.18);
  border-radius: 8px;
  background: #f6f9f6;
  padding: 7px 10px;
}

.stat-row span {
  color: #71827b;
  font-size: 10px;
  font-weight: 700;
}

.stat-row b {
  color: #162420;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-size: 14px;
}

.attempt-list {
  display: grid;
  max-height: 168px;
  gap: 3px;
  overflow: hidden auto;
}

.attempt-list div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px dashed rgba(100, 116, 139, 0.16);
  padding: 4px 2px;
  font-size: 11px;
}

.attempt-list span {
  color: #94a3b8;
  font-family: "SFMono-Regular", Consolas, monospace;
}

.attempt-list b {
  color: #162420;
  font-family: "SFMono-Regular", Consolas, monospace;
  font-weight: 700;
}

.attempt-list b.record {
  color: #0f766e;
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
  animation: reaction-spin 900ms linear infinite;
}

@keyframes reaction-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 960px) {
  .reaction-layout {
    grid-template-columns: minmax(0, 1fr);
    overflow: hidden auto;
  }
}
</style>
