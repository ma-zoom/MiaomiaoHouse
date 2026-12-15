<script setup>
import { computed, ref, onMounted, onBeforeUnmount, watch } from "vue";
import { X, CalendarDays, ChevronRight } from "@lucide/vue";
import { dayOffset, isDateKey } from "../utils/calendarDates.js";
import { isPendingTask, needsIndividualEdit, planningTargets } from "../utils/todoPlanning.js";
import { useMobileVisualViewport } from "../utils/useMobileVisualViewport.js";

const props = defineProps({
  rows: Array,
  filter: String,
  today: String,
  date: String,
  label: String,
  overrides: Map,
  ready: Boolean,
  quadrants: Array,
  move: Function,
  reload: Function,
});
const emit = defineEmits(["filter", "close", "edit"]);
const viewport = useMobileVisualViewport();
const root = ref(null);
const previous = document.activeElement;
const chosen = ref([]);
const preset = ref(props.filter === "backlog" ? "today" : "tomorrow");
const manualDate = ref("");
const message = ref("");
const failed = ref(false);
const busy = ref(false);
const abort = new AbortController();
onMounted(() => root.value.showModal());
onBeforeUnmount(() => {
  abort.abort();
  root.value?.close();
  if (previous?.isConnected) previous.focus({ preventScroll: true });
});
const targets = computed(() => planningTargets(props.today, props.overrides, props.ready));
// 快捷日期跟随今天与排班变化，手动填写的日期保持不变。
const activeTarget = computed(() => targets.value.find((item) => item.key === preset.value));
const target = computed({
  get: () => activeTarget.value?.date ?? manualDate.value,
  set(value) {
    preset.value = "";
    manualDate.value = value;
  },
});
const shortcuts = computed(() => [
  ["day", props.today, "今天"],
  ["day", dayOffset(props.today, 1), "明天"],
  ["backlog", dayOffset(props.today, -1), "遗留待办"],
  ["recent", props.today, "近期未完成"],
  ["open", props.date, "当天未完成"],
  ["done", props.date, "当天已完成"],
]);
const pending = computed(() => props.rows.filter(isPendingTask));
const groups = computed(() =>
  [...props.quadrants, { key: null, title: "待分类" }]
    .map((q) => ({
      ...q,
      rows: pending.value.filter((r) => r.quadrant === q.key),
    }))
    .filter((g) => g.rows.length),
);
const available = computed(() =>
  pending.value.filter((row) => !needsIndividualEdit(row) && row.todo_date !== target.value),
);
const selected = computed(() => available.value.filter((row) => chosen.value.includes(row.id)));
const all = computed(() => available.value.length && selected.value.length === available.value.length);
const estimated = computed(() => !!activeTarget.value?.estimate);
function close() {
  if (!busy.value) emit("close");
}
watch(target, () => {
  chosen.value = chosen.value.filter((id) => available.value.some((row) => row.id === id));
});
watch(
  [target, chosen],
  () => {
    if (!busy.value) message.value = "";
  },
  { flush: "sync" },
);
watch(
  () => props.rows,
  () => {
    if (!busy.value) chosen.value = [];
  },
);
async function submit() {
  if (busy.value || !selected.value.length || !isDateKey(target.value)) return;
  const batch = selected.value;
  const destination = target.value;
  busy.value = true;
  failed.value = false;
  let completed = 0;
  try {
    for (const row of batch) {
      if (abort.signal.aborted) return;
      message.value = "正在改期 " + (completed + 1) + " / " + batch.length;
      await props.move(row, destination, abort.signal);
      completed++;
    }
    message.value = "已将 " + completed + " 项移至 " + destination;
  } catch (error) {
    failed.value = true;
    message.value =
      "已改期 " +
      completed +
      " 项。" +
      (error.status === 409 ? "待办已变化，请核对后重试。" : error.message || "未完成，请核对后重试。");
  } finally {
    if (!abort.signal.aborted) {
      chosen.value = [];
      const ok = await props.reload();
      if (!ok) {
        failed.value = true;
        message.value = "清单未能刷新，请关闭后刷新确认。";
      }
      busy.value = false;
    }
  }
}
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="root"
      class="tp"
      aria-labelledby="tp-title"
      data-mobile-viewport
      :style="viewport.style.value"
      @cancel.prevent="close"
      @click.self="close"
    >
      <div class="tp-box">
        <header>
          <h2 id="tp-title">筛选与改期</h2>
          <button type="button" aria-label="关闭筛选与改期" :disabled="busy" @click="close">
            <X :size="19" />
          </button>
        </header>
        <nav aria-label="查看待办">
          <button
            v-for="[scope, day, name] in shortcuts"
            :key="name"
            type="button"
            :disabled="busy || !day"
            :aria-pressed="scope === filter && (scope === 'backlog' || day === date)"
            @click="emit('filter', scope, day)"
          >
            {{ name }}
          </button>
        </nav>
        <div v-if="filter === 'backlog'" class="tp-range">
          <button
            :disabled="busy || !dayOffset(date, -59)"
            @click="emit('filter', 'backlog', dayOffset(date, -30))"
          >
            更早 30 天
          </button>
          <span>{{ date.slice(0, 4) }} · {{ label }}</span>
          <button
            :disabled="busy || date >= dayOffset(today, -1)"
            @click="
              emit(
                'filter',
                'backlog',
                dayOffset(date, 30) >= today ? dayOffset(today, -1) : dayOffset(date, 30),
              )
            "
          >
            较近 30 天
          </button>
        </div>
        <div class="tp-title">
          <strong>{{ filter === "backlog" ? "遗留待办" : label }} · {{ pending.length }} 项未完成</strong>
          <button
            :disabled="busy || !available.length"
            @click="chosen = all ? [] : available.map((r) => r.id)"
          >
            {{ all ? "取消全选" : "全选可改期项" }}
          </button>
        </div>
        <div class="tp-list">
          <p v-if="!pending.length">当前范围内没有未完成待办</p>
          <section v-for="group in groups" :key="group.key">
            <h3>{{ group.title }}</h3>
            <template v-for="row in group.rows" :key="row.id">
              <button
                v-if="needsIndividualEdit(row)"
                type="button"
                class="tp-item"
                :disabled="busy"
                @click="emit('edit', row)"
              >
                <CalendarDays :size="16" /><span>{{ row.content }}</span
                ><small>单独编辑</small><ChevronRight :size="15" />
              </button>
              <label v-else class="tp-item">
                <input
                  type="checkbox"
                  v-model="chosen"
                  :value="row.id"
                  :disabled="busy || row.todo_date === target"
                />
                <span>{{ row.content }}</span
                ><small>{{ row.todo_date === target ? "已在目标日" : row.todo_date }}</small>
              </label>
            </template>
          </section>
        </div>
        <footer>
          <div class="tp-dates">
            <button
              v-for="item in targets"
              :key="item.key"
              :disabled="busy"
              :aria-pressed="preset === item.key"
              @click="preset = item.key"
            >
              {{ item.label }}
            </button>
          </div>
          <div class="tp-actions">
            <input
              aria-label="改期至"
              type="date"
              v-model="target"
              min="1000-01-01"
              max="9999-12-31"
              :disabled="busy"
            />
            <button
              class="tp-apply"
              :disabled="busy || !isDateKey(target) || !selected.length"
              @click="submit"
            >
              改期 {{ selected.length }} 项
            </button>
          </div>
          <p role="status" :class="{ failure: failed && message }">
            {{
              message || (estimated ? "排班不完整，下一工作日按已知安排估算" : "重复或带提醒的事项请单独编辑")
            }}
          </p>
        </footer>
      </div>
    </dialog>
  </Teleport>
</template>
<style scoped>
.tp {
  --bg: #fff;
  --sub: #566980;
  --surface: #f1f5f9;
  --line: #e2e8f0;
  --ink: #182b41;
  --accent: #0f766e;
  --tint: #def5ec;
  --pad: 20px;
  position: fixed;
  inset: 0;
  margin: auto;
  width: min(500px, calc(100% - 24px));
  max-width: 100%;
  height: min(650px, calc(var(--mobile-visible-height, 100dvh) - 28px));
  max-height: none;
  border: none;
  border-radius: 20px;
  padding: 0;
  box-shadow: 0 16px 70px #07132635;
  color: var(--ink);
  background: var(--bg);
  font-size: 14px;
}
:global(html.dark .tp) {
  --bg: #122033;
  --sub: #adc0d4;
  --surface: #1d3049;
  --line: #30445c;
  --ink: #eef5ff;
  --accent: #5eead4;
  --tint: #16413e;
  color-scheme: dark;
}
.tp::backdrop {
  background: #0b182d70;
}
.tp-box {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: auto;
  overscroll-behavior: contain;
}
header,
.tp-title,
.tp-range,
.tp-item,
.tp-actions,
.tp-dates {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
header,
.tp-title,
.tp-range,
footer {
  padding: 0 var(--pad);
}
header {
  min-height: 56px;
}
h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 650;
}
button {
  color: var(--accent);
  min-height: 40px;
  cursor: pointer;
  font-weight: 600;
}
button:disabled {
  opacity: 0.45;
  cursor: default;
}
header button {
  width: 44px;
  display: grid;
  place-items: center;
  color: var(--sub);
  border-radius: 10px;
}
.tp button:focus-visible,
.tp input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
nav {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
  padding: 0 var(--pad) 8px;
}
nav button,
.tp-dates button {
  border-radius: 10px;
  background: var(--surface);
  color: var(--ink);
  font-size: 13px;
}
nav button[aria-pressed="true"],
nav button:hover,
.tp-dates button[aria-pressed="true"],
.tp-dates button:hover {
  background: var(--tint);
  color: var(--accent);
}
.tp-title,
.tp-range {
  font-size: 13px;
  min-height: 44px;
  color: var(--sub);
}
.tp-title strong {
  font-weight: 600;
}
.tp-list {
  border-block: 1px solid var(--line);
  flex: 1 0 100px;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 8px var(--pad);
  scrollbar-width: thin;
}
.tp-list p {
  padding: 18px 0;
  color: var(--sub);
  text-align: center;
}
h3 {
  font-size: 12px;
  color: var(--sub);
  margin: 8px 0 2px;
  font-weight: 600;
}
.tp-item {
  width: 100%;
  cursor: pointer;
  text-align: left;
  min-height: 44px;
  font-weight: 500;
  color: var(--ink);
}
.tp-item input {
  accent-color: #0f766e;
  width: 17px;
  height: 17px;
}
.tp-item span {
  flex: 1;
  overflow-wrap: anywhere;
}
.tp-item small {
  font-size: 12px;
  color: var(--sub);
}
footer {
  padding-top: 10px;
  padding-bottom: max(8px, env(safe-area-inset-bottom));
}
.tp-dates {
  display: grid;
  grid-template-columns: 1fr 1fr 1.5fr 1.15fr;
  gap: 5px;
}
.tp-actions {
  margin-top: 10px;
}
.tp-actions input {
  flex: 1;
  min-width: 0;
  font-size: 16px;
  min-height: 44px;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 0 9px;
  background: var(--bg);
}
.tp-apply {
  background: #0f766e;
  color: white;
  min-height: 44px;
  border-radius: 10px;
  padding: 0 16px;
}
footer p {
  font-size: 12px;
  color: var(--sub);
  min-height: 32px;
  margin: 6px 0 0;
  overflow: auto;
  max-height: 32px;
}
footer p.failure {
  color: #e05259;
}
@media (max-width: 560px) {
  .tp {
    --pad: 14px;
    width: 100%;
    margin: auto 0 0;
    border-radius: 18px 18px 0 0;
    inset: var(--mobile-visible-top, 0) 0
      max(0px, 100dvh - var(--mobile-visible-height, 100dvh) - var(--mobile-visible-top, 0px));
  }
  .tp-range,
  .tp-title {
    font-size: 12px;
    gap: 4px;
  }
  .tp-range {
    flex-wrap: wrap;
    justify-content: space-between;
  }
  .tp-range span {
    text-align: center;
  }
  .tp-range button {
    white-space: nowrap;
  }
  button {
    min-height: 44px;
  }
}
</style>
