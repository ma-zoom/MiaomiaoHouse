<script setup>
import { computed, ref } from "vue";
import { CalendarDays, CalendarRange } from "@lucide/vue";
import {
  calendarOffset,
  dateName,
  daysBetween,
  dayOffset,
  isDateKey,
  weekday,
  weekdays,
} from "../../utils/calendarDates.js";
import { lunarMonths, lunarYear } from "../../utils/calendarAlmanac.js";
import { shiftWorkday, workInterval } from "../../utils/calendarWorkdays.js";
import { lunarFor } from "../../utils/calendarHolidays.js";

const props = defineProps({ initialMode: String, date: String, today: String, lunar: Boolean, rules: Map, ruleState: String });
const emit = defineEmits(["select", "close"]);
const modes = { date: "日期跳转", calculate: "日期推算", interval: "日期间隔", lunar: "农历查询" };
const mode = ref(props.initialMode);
const start = ref(props.date);
const end = ref(props.today);
const lunarInput = ref(lunarYear(props.date)?.year ?? +props.date.slice(0, 4));
const lunarMonth = ref(lunarFor(props.date).month);
const lunarDay = ref(lunarFor(props.date).dayNumber);
const months = computed(() => lunarMonths(lunarInput.value));
const selectedMonth = computed(() => months.value.find(m => m.name === lunarMonth.value));
const amount = ref("7");
const unit = ref("day");
const direction = ref(1);
const validAmount = computed(() => /^\d+$/.test(amount.value) && Number.isSafeInteger(Number(amount.value)));
const target = computed(() => {
  if (mode.value === "lunar") return selectedMonth.value && lunarDay.value > 0 && lunarDay.value <= selectedMonth.value.length
    ? dayOffset(selectedMonth.value.start, lunarDay.value - 1) : "";
  if (mode.value === "interval") return end.value;
  if (mode.value === "date") return start.value;
  if (unit.value === "workday") return validAmount.value ? shiftWorkday(start.value, direction.value * Number(amount.value), props.rules) : "";
  return validAmount.value
    ? calendarOffset(start.value, unit.value, direction.value * Number(amount.value))
    : "";
});
const error = computed(() => {
  if (mode.value === "lunar") {
    if (!months.value.length) return "请输入农历年份 1000 至 9998，或检查浏览器是否支持农历";
    if (!selectedMonth.value) return "该年没有这个月份，请重新选择农历月份";
    return target.value ? "" : "这个月没有该日，请重新选择日期";
  }
  if (!isDateKey(start.value) || (mode.value === "interval" && !isDateKey(end.value)))
    return "请输入有效的公历日期（1000 至 9999 年）";
  if (mode.value === "calculate" && !validAmount.value) return "请输入零或正整数";
  return target.value ? "" : "推算结果超出 1000 至 9999 年，请调整时长";
});
const result = computed(() => {
  if (error.value) return null;
  const date = target.value;
  const diff = daysBetween(["date","lunar"].includes(mode.value) ? props.today : start.value, date);
  const stats = mode.value === "interval" || (mode.value === "calculate" && unit.value === "workday")
    ? workInterval(start.value, date, props.rules) : null;
  const estimate = stats && (stats.estimated || props.ruleState !== "ready") ? "按已知班休估算" : "";
  const days = Math.abs(diff);
  const week = "星期" + weekdays[weekday(date)];
  if (mode.value === "interval") {
    const weeks = Math.floor(days / 7);
    const extra = days % 7;
    const span = weeks ? weeks + " 周" + (extra ? " " + extra + " 天" : "") : "";
    return {
      title: "相差 " + days + " 天",
      info: [span, "含首尾共 " + (days + 1) + " 天", "工作 " + stats.work + " 天，休息 " + stats.rest + " 天", estimate].filter(Boolean).join(" · "),
    };
  }
  const adjusted =
    mode.value === "calculate" &&
    ["month", "year"].includes(unit.value) &&
    start.value.slice(-2) !== date.slice(-2);
  const lunar = (props.lunar || mode.value === "lunar") && lunarFor(date);
  const distance =
    mode.value === "calculate"
      ? "相差 " + days + " 天"
      : diff === 0
        ? "今天"
        : days + " 天" + (diff < 0 ? "前" : "后");
  const note = adjusted ? "已取目标月末" : lunar?.month ? "农历" + lunar.month + lunar.dayLabel : "";
  return { title: dateName(date), week, info: [distance, note, stats ? "不含起始日" : "", estimate].filter(Boolean).join(" · ") };
});
function submit() {
  if (!error.value) emit("select", target.value);
}
</script>

<template>
  <form class="date-tools" novalidate @submit.prevent="submit">
    <div class="date-tools-body">
      <div class="date-options" role="group" aria-label="日期工具">
        <button
          v-for="(label, key) in modes"
          :key="key"
          type="button"
          :aria-pressed="mode === key"
          @click="mode = key"
        >
          {{ label }}
        </button>
      </div>
      <div v-if="mode === 'lunar'" class="date-field">
        <label class="date-caption" for="alm-year">农历年月日</label>
        <div class="lunar-fields">
          <input id="alm-year" v-model="lunarInput" type="number" min="1000" max="9998" inputmode="numeric" aria-label="农历年"/>
          <select v-model="lunarMonth" aria-label="农历月">
            <option v-for="month in months" :key="month.start" :value="month.name">{{ month.name }}</option>
          </select>
          <select v-model="lunarDay" aria-label="农历日">
            <option v-for="n in selectedMonth?.length || 0" :key="n" :value="n">{{ lunarFor(dayOffset(selectedMonth.start, n - 1)).dayLabel }}</option>
          </select>
        </div>
      </div>
      <div v-else class="date-field">
        <div class="date-caption">
          <label for="cal-date-from">{{ mode === "date" ? "公历日期" : "起始日期" }}</label>
          <button v-if="mode !== 'date'" type="button" @click="start = today">用今天</button>
        </div>
        <input
          id="cal-date-from"
          v-model="start"
          type="date"
          min="1000-01-01"
          max="9999-12-31"
          required
          :aria-invalid="!isDateKey(start)"
          aria-describedby="cal-date-result"
        />
      </div>
      <div v-if="mode === 'date'" class="date-shortcuts" role="group" aria-label="快速选择">
        <button
          v-for="(label, index) in ['昨天', '今天', '明天']"
          :key="label"
          type="button"
          :aria-pressed="start === calendarOffset(today, 'day', index - 1)"
          @click="start = calendarOffset(today, 'day', index - 1)"
        >
          {{ label }}
        </button>
      </div>
      <div v-else-if="mode === 'calculate'" class="date-field">
        <label class="date-caption" for="cal-date-amount">推算时长</label>
        <div class="date-delta">
          <input
            id="cal-date-amount"
            v-model="amount"
            type="text"
            inputmode="numeric"
            autocomplete="off"
            required
            :aria-invalid="!validAmount"
            aria-describedby="cal-date-result"
          />
          <select v-model="unit" aria-label="推算单位">
            <option value="day">天</option>
            <option value="workday">工作日</option>
            <option value="week">周</option>
            <option value="month">个月</option>
            <option value="year">年</option>
          </select>
          <div class="date-options" role="group" aria-label="推算方向">
            <button type="button" :aria-pressed="direction === -1" @click="direction = -1">之前</button>
            <button type="button" :aria-pressed="direction === 1" @click="direction = 1">之后</button>
          </div>
        </div>
      </div>
      <div v-else-if="mode === 'interval'" class="date-field">
        <div class="date-caption">
          <label for="cal-date-to">结束日期</label>
          <button type="button" @click="end = today">用今天</button>
        </div>
        <input
          id="cal-date-to"
          v-model="end"
          type="date"
          min="1000-01-01"
          max="9999-12-31"
          required
          :aria-invalid="!isDateKey(end)"
          aria-describedby="cal-date-result"
        />
      </div>
      <output id="cal-date-result" aria-live="polite" aria-atomic="true" :class="{ invalid: error }">
        <template v-if="result">
          <component :is="mode === 'interval' ? CalendarRange : CalendarDays" :size="23" aria-hidden="true" />
          <span
            ><strong>{{ result.title }}</strong> {{ result.week }}<small>{{ result.info }}</small></span
          >
        </template>
        <template v-else>{{ error }}</template>
      </output>
    </div>
    <div class="cal-actions">
      <button type="button" @click="$emit('close')">取消</button>
      <button class="primary" type="submit" :disabled="!!error">
        {{ mode === "interval" ? "跳至结束日" : "跳转日期" }}
      </button>
    </div>
  </form>
</template>

<style>
.calendar-page .cal-modal.date-modal[open] {
  display: flex;
  flex-direction: column;
  width: min(432px, calc(100vw - 28px));
  padding: 0;
  overflow: hidden;
  max-height: calc(100dvh - 28px);
  --date-pad: 22px;
}
.calendar-page .date-modal .cal-dialog-title {
  padding: 16px var(--date-pad) 12px;
  margin: 0;
}
.calendar-page .date-tools {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.calendar-page .date-tools-body {
  display: grid;
  gap: 16px;
  padding: 4px var(--date-pad) 18px;
  overflow: auto;
  overscroll-behavior: contain;
}
.calendar-page .date-options,
.calendar-page .date-shortcuts,
.calendar-page .date-caption {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 14px;
  color: var(--secondary);
}
.calendar-page .date-options {
  padding: 4px;
  border-radius: 12px;
  background: var(--soft);
}
.calendar-page :is(.date-options, .date-shortcuts) button {
  height: 36px;
  flex: 1;
  text-align: center;
  border-radius: 9px;
  font-weight: 550;
}
.calendar-page .date-options button[aria-pressed="true"] {
  background: var(--paper);
  color: var(--chip-ink);
  box-shadow: 0 1px 5px #07142c20;
}
.calendar-page .date-shortcuts {
  gap: 9px;
}
.calendar-page .date-shortcuts button {
  border: 1px solid var(--line);
}
.calendar-page .date-shortcuts button[aria-pressed="true"] {
  background: var(--chip);
  color: var(--chip-ink);
  border-color: var(--outline);
}
.calendar-page .date-caption {
  min-height: 26px;
  margin-bottom: 5px;
  font-weight: 550;
  color: var(--text);
}
.calendar-page .date-caption button {
  color: var(--chip-ink);
  font-size: 13px;
  padding: 2px 5px;
}
.calendar-page .date-delta {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(72px, 0.85fr) minmax(112px, 1.35fr);
  gap: 9px;
}
.calendar-page .date-modal .date-field :is(input, select) {
  min-width: 0;
  width: 100%;
  margin: 0;
  font-family: inherit;
  font-size: 16px;
  height: 44px;
  border-radius: 11px;
  background: var(--soft);
  border: 1px solid var(--line);
  color: var(--ink);
  padding-inline: 10px;
}
.calendar-page .date-tools :is(input, select):focus-visible {
  outline: 2px solid var(--blue);
  outline-offset: -2px;
}
.calendar-page .date-tools output {
  display: flex;
  align-items: center;
  gap: 13px;
  border-radius: 13px;
  min-height: 80px;
  padding: 12px 16px;
  background: var(--tint);
  color: var(--chip-ink);
  font-size: 14px;
}
.calendar-page .date-tools output strong {
  font-size: 18px;
  margin-right: 5px;
  color: var(--ink);
}
.calendar-page .date-tools output small {
  margin-top: 2px;
  color: var(--secondary);
}
.calendar-page .date-tools output.invalid {
  color: var(--danger);
  background: var(--danger-bg);
}
.calendar-page .date-tools .cal-actions {
  flex: none;
  margin: 0;
  padding: 14px var(--date-pad);
  border-top: 1px solid var(--line);
}
.calendar-page .date-tools .primary:disabled {
  opacity: 0.55;
}
@media (hover: hover) {
  .calendar-page .date-tools button[aria-pressed="false"]:hover {
    color: var(--chip-ink);
    background: var(--chip);
  }
}
@media (max-width: 600px) {
  .calendar-page .cal-modal.date-modal[open] {
    --date-pad: 16px;
    inset: auto 0 0;
    width: 100%;
    max-width: 100%;
    margin: 0;
    border-radius: 22px 22px 0 0;
    padding-bottom: env(safe-area-inset-bottom);
  }
  .calendar-page .date-tools .cal-actions button {
    flex: 1;
    text-align: center;
  }
}
@media (max-width: 360px) {
  .calendar-page .date-delta {
    gap: 6px;
  }
  .calendar-page .date-tools output {
    gap: 8px;
    padding: 10px;
  }
  .calendar-page .date-tools output strong {
    font-size: 16px;
  }
}
@media (max-height: 500px) {
  .calendar-page .date-modal :is(.cal-dialog-title, .cal-actions) {
    padding-block: 7px;
  }
  .calendar-page .date-tools-body {
    gap: 9px;
  }
}
@media (max-height: 500px) and (min-width: 610px) {
  .calendar-page .cal-modal.date-modal[open] {
    width: min(680px, calc(100vw - 28px));
    --date-pad: 16px;
  }
  .calendar-page .date-tools-body {
    grid-template-columns: minmax(0, 4fr) minmax(0, 5fr);
    padding-block: 3px 9px;
    align-items: end;
  }
  .calendar-page .date-tools-body > .date-options,
  .calendar-page .date-tools output {
    grid-column: 1 / -1;
  }
  .calendar-page .date-tools output {
    min-height: 64px;
    padding-block: 7px;
  }
}
.calendar-page .lunar-fields { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:6px }
.calendar-page .date-modal .date-delta { grid-template-columns:minmax(0,1fr) 90px minmax(90px,1.3fr); gap:6px }
.calendar-page .date-modal .date-field select { padding-inline:5px }
.calendar-page .date-tools output small { display:block }
@media (max-width:380px) {
  .calendar-page .date-options[aria-label="日期工具"] { display:grid; grid-template-columns:1fr 1fr }
  .calendar-page .date-modal .date-delta { grid-template-columns:minmax(0,1fr) 78px minmax(86px,1.3fr) }
  .calendar-page .date-modal .date-field select { padding-inline:1px }
}
</style>
