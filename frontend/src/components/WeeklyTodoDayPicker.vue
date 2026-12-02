<script setup>
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from "vue";
import { CalendarDays, X } from "@lucide/vue";
import { DOC_SCHEDULE_WEEKDAYS, encodeDocScheduleWeekdays, getDocScheduleWeekdays } from "../../../shared/docScheduleTiming.mjs";

const props = defineProps({
  modelValue: { type: String, default: null },
  completed: Boolean
});
const emit = defineEmits(["update:modelValue"]);
const selectedDays = computed(() => getDocScheduleWeekdays(props.modelValue));
const selectionLabel = computed(() => selectedDays.value.map((day) => day.label).join("、"));
const shortLabel = computed(() => selectedDays.value.length === 7
  ? "每天"
  : `周${selectedDays.value.map((day) => day.label.slice(2)).join("、")}`);
const menuId = useId();
const root = ref(null);
const trigger = ref(null);
const menu = ref(null);
const open = ref(false);
const position = ref({ left: "0px", top: "0px" });

function close(restoreFocus = false) {
  open.value = false;
  if (restoreFocus) trigger.value?.focus({ preventScroll: true });
}

async function toggle() {
  if (open.value) return close();
  open.value = true;
  await nextTick();
  if (!open.value) return;
  const anchor = trigger.value.getBoundingClientRect();
  const panel = menu.value.getBoundingClientRect();
  const left = Math.max(8, Math.min(anchor.right - panel.width, window.innerWidth - panel.width - 8));
  const top = anchor.bottom + panel.height + 8 <= window.innerHeight - 8
    ? anchor.bottom + 6
    : Math.max(8, anchor.top - panel.height - 6);
  position.value = { left: `${left}px`, top: `${top}px` };
  await nextTick();
  const initialFocus = menu.value?.querySelector('[aria-pressed="true"]') || menu.value?.querySelector(".weekday-option");
  initialFocus?.focus({ preventScroll: true });
}

function toggleDay(day) {
  const values = selectedDays.value.map((selected) => selected.value);
  const nextValues = values.includes(day.value)
    ? values.filter((value) => value !== day.value)
    : [...values, day.value];
  emit("update:modelValue", encodeDocScheduleWeekdays(nextValues));
}

function clearSelection() {
  emit("update:modelValue", null);
  close(true);
}

function onOutside(event) {
  if (!root.value?.contains(event.target) && !menu.value?.contains(event.target)) close();
}

function onViewportChange() {
  close();
}

function removeListeners() {
  document.removeEventListener("pointerdown", onOutside);
  window.removeEventListener("resize", onViewportChange);
  window.removeEventListener("scroll", onViewportChange, true);
}

watch(open, (value) => {
  if (value) {
    document.addEventListener("pointerdown", onOutside);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
  } else removeListeners();
});
onBeforeUnmount(() => {
  open.value = false;
  removeListeners();
});
</script>

<template>
  <span ref="root" class="weekly-day-picker" :class="{ assigned: selectedDays.length, completed, 'is-open': open }" @click.stop @keydown.esc.stop.prevent="close(true)">
    <button ref="trigger" type="button" class="weekday-trigger"
            :aria-label="selectedDays.length ? `待办星期：${selectionLabel}，点击修改` : '添加星期'"
            aria-haspopup="dialog" :aria-expanded="open" :aria-controls="menuId"
            :title="selectedDays.length ? `安排在${selectionLabel}，点击修改` : '添加星期'"
            @click="toggle" @keydown.down.prevent="toggle">
      <CalendarDays :size="selectedDays.length ? 12 : 14" :stroke-width="selectedDays.length ? 2 : 2.5" aria-hidden="true" />
      <span v-if="selectedDays.length">{{ shortLabel }}</span>
    </button>
    <button v-if="selectedDays.length" type="button" class="weekday-clear" aria-label="清除星期" title="清除星期" @click="clearSelection">
      <X :size="10" :stroke-width="2.5" aria-hidden="true" />
    </button>
    <Teleport to="body">
      <div v-if="open" :id="menuId" ref="menu" class="weekly-day-menu" :style="position"
           role="dialog" aria-label="选择待办星期" @keydown.esc.stop.prevent="close(true)"
           @focusout="event => { if (!menu?.contains(event.relatedTarget) && !root?.contains(event.relatedTarget)) close(); }">
        <header><span>安排到</span><span class="weekday-menu-hint">可多选 · {{ selectedDays.length }} 天</span></header>
        <div class="weekday-options" role="group" aria-label="星期">
          <button v-for="day in DOC_SCHEDULE_WEEKDAYS" :key="day.value" type="button" class="weekday-option"
                  :aria-label="day.label" :aria-pressed="selectedDays.some(selected => selected.value === day.value)"
                  @click="toggleDay(day)">{{ day.label.replace("星期", "周") }}</button>
        </div>
        <footer class="weekday-menu-footer">
          <button type="button" class="weekday-menu-clear" :disabled="!selectedDays.length" @click="clearSelection">清除安排</button>
          <button type="button" class="weekday-menu-done" @click="close(true)">完成</button>
        </footer>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.weekly-day-picker,
.weekly-day-menu {
  --weekday-text: #64748b;
  --weekday-surface: #fff;
  --weekday-hover: #f1f5f9;
  --weekday-border: #e2e8f0;
  --weekday-accent: #6d28d9;
  --weekday-tint: #f5f3ff;
  --weekday-danger: #be123c;
  color: var(--weekday-text);
}
.weekly-day-picker { display: inline-flex; align-items: center; gap: 1px; border: 1px solid transparent; border-radius: 7px; white-space: nowrap; }
.weekly-day-picker:not(.assigned) { opacity: 0; transition: opacity 0.2s; }
.daily-report-row:hover .weekly-day-picker,
.weekly-day-picker:focus-within,
.weekly-day-picker.is-open { opacity: 1; }
.weekday-trigger { display: inline-flex; align-items: center; gap: 4px; min-height: 22px; padding: 2px 5px; border-radius: 6px; background: transparent; color: inherit; font-size: 11px; font-weight: 600; line-height: 16px; cursor: pointer; }
.weekly-day-picker:not(.assigned) .weekday-trigger { min-height: 0; padding: 2px; }
.weekly-day-picker:not(.assigned):hover { color: var(--weekday-accent); background: var(--weekday-tint); }
.weekly-day-picker.assigned { color: var(--weekday-accent); background: var(--weekday-tint); border-color: color-mix(in srgb, var(--weekday-accent) 14%, transparent); }
.weekly-day-picker.completed { color: var(--weekday-text); background: var(--weekday-hover); border-color: var(--weekday-border); }
.weekday-clear { display: grid; place-items: center; width: 15px; height: 18px; margin-right: 3px; border-radius: 4px; color: inherit; cursor: pointer; }
.weekday-clear:hover { color: var(--weekday-danger); background: var(--weekday-hover); }
.weekly-day-menu { position: fixed; z-index: 1300; width: min(258px, calc(100vw - 16px)); padding: 12px; border: 1px solid var(--weekday-border); border-radius: 13px; background: var(--weekday-surface); box-shadow: 0 10px 32px #0f172a1a, 0 2px 8px #0f172a0a; }
.weekly-day-menu header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 9px; font-size: 12px; font-weight: 600; }
.weekday-menu-hint { font-size: 10px; font-weight: 400; }
.weekday-options { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
.weekday-option { min-height: 30px; padding: 4px 0; border-radius: 7px; color: var(--weekday-text); background: var(--weekday-hover); font-size: 11px; font-weight: 600; cursor: pointer; }
.weekday-option:hover { color: var(--weekday-accent); background: var(--weekday-tint); }
.weekday-option[aria-pressed="true"] { color: var(--weekday-accent); background: var(--weekday-tint); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--weekday-accent) 30%, transparent); }
.weekday-menu-footer { display: flex; align-items: center; justify-content: space-between; margin-top: 10px; padding-top: 9px; border-top: 1px solid var(--weekday-border); }
.weekday-menu-clear { color: var(--weekday-text); font-size: 11px; cursor: pointer; }
.weekday-menu-clear:disabled { opacity: 0.45; cursor: default; }
.weekday-menu-clear:hover:not(:disabled) { color: var(--weekday-danger); }
.weekday-menu-done { padding: 4px 12px; border-radius: 6px; color: var(--weekday-accent); background: var(--weekday-tint); font-size: 11px; font-weight: 600; cursor: pointer; }
.weekly-day-picker button:focus-visible,
.weekly-day-menu button:focus-visible { outline: 2px solid var(--weekday-accent); outline-offset: 2px; }
html.dark .weekly-day-picker,
html.dark .weekly-day-menu {
  --weekday-text: #a5b4c8;
  --weekday-surface: #111827;
  --weekday-hover: #1e293b;
  --weekday-border: #334155;
  --weekday-accent: #c4b5fd;
  --weekday-tint: #2b2043;
  --weekday-danger: #fda4af;
}
@media (hover: none), (pointer: coarse) {
  .weekly-day-picker:not(.assigned) { opacity: 1; }
}
@media (pointer: coarse) {
  .weekday-trigger { min-height: 32px; padding-inline: 7px; }
  .weekly-day-picker:not(.assigned) .weekday-trigger { min-height: 32px; padding-inline: 7px; }
  .weekday-clear { width: 24px; height: 28px; }
  .weekday-option { min-height: 40px; }
}
</style>
