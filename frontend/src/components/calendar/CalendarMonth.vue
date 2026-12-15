<script setup>
import { computed, ref, watch, nextTick } from "vue";
import { ArrowRight, CalendarDays, ListChecks, ChevronRight } from "@lucide/vue";
import CalendarAlmanac from "./CalendarAlmanac.vue";
import AgendaRows from "../agenda/AgendaRows.vue";
import { monthStats } from "../../utils/agendaItems.js";
import { dateName, weekdays, dayOffset } from "../../utils/calendarDates.js";
import CalendarLegend from "./CalendarLegend.vue";
import landscape from "../../assets/calendar-landscape.png";
const props = defineProps({ almanac: Object, cells: Array, day: Object, compact: Boolean, status: String, source: String });
// 同一跨天日程只计一次，忽略月历补齐的上月和下月日期。
const totals = computed(() => {
  const days = props.cells.filter((cell) => cell && !cell.style.adj);
  return {
    ...monthStats(days),
    events: new Set(days.flatMap((cell) => cell.events.map((event) => event.key))).size,
    tasks: days.reduce((count, cell) => count + cell.tasks.length, 0),
  };
});
const emit = defineEmits(["go", "policy", "event", "list", "holidays"]);
let focusAfterMove = "";
const focusDate = ref(props.day.date),
  table = ref(null);
const rows = computed(() => Array.from({ length: 6 }, (_, i) => props.cells.slice(7 * i, 7 * i + 7)));
watch(
  () => props.day.date,
  (date) => {
    focusDate.value = date;
    if (focusAfterMove === date) focus(date);
    focusAfterMove = "";
  },
);
function arrow(event, cell) {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
  if (!step) return;
  event.preventDefault();
  const date = dayOffset(cell.date, step);
  if (!date) return;
  if (!props.cells.some((c) => c?.date === date)) {
    emit("go", "month", date);
    focusAfterMove = date;
  } else focus(date);
}
function focus(date) {
  focusDate.value = date;
  nextTick(() => table.value?.querySelector('[data-date="' + date + '"]')?.focus());
}
</script>
<template>
  <div class="mo">
    <div class="surface monthgrid" ref="table">
      <div v-if="!compact" class="month-overview">
        <img class="landscape" :src="landscape" alt="" />
        <template v-if="almanac">
          <strong>本月班休{{ almanac.estimated ? "（预计）" : "" }}</strong>
          <span>工作 <b>{{ almanac.month.work }}</b> 天</span>
          <span>休息 <b>{{ almanac.month.rest }}</b> 天</span>
          <span>补班 <b>{{ almanac.month.shifts.length }}</b> 天</span>
        </template>
        <template v-else>
        <strong>本月安排</strong>
        <span v-if="day.unified"
          ><CalendarDays :size="16" />总数 <b>{{ day.eventState === "ready" ? totals.total : "—" }}</b></span
        >
        <span v-if="day.unified"
          ><ListChecks :size="16" />已完成 <b>{{ day.eventState === "ready" ? totals.done : "—" }}</b></span
        >
        <span v-else
          ><CalendarDays :size="16" />日程 <b>{{ day.eventState === "ready" ? totals.events : "—" }}</b></span
        >
        <span v-if="!day.unified && status !== 'hidden'"
          ><ListChecks :size="16" />未完成待办 <b>{{ status === "ready" ? totals.tasks : "—" }}</b></span
        >
        </template>
      </div>
      <div class="month-board" role="grid" aria-label="月历">
        <div class="weekdays" role="row">
          <span v-for="name in weekdays" :key="name" role="columnheader">周{{ name }}</span>
        </div>
        <div class="grid42" role="rowgroup">
          <div v-for="(row, index) in rows" :key="index" role="row" class="cal-row">
            <button
              v-for="(cell, n) in row"
              :key="n"
              class="dt"
              :class="cell?.style"
              role="gridcell"
              :data-date="cell?.date"
              :aria-label="cell?.aria"
              :disabled="!cell"
              :aria-current="cell?.today ? 'date' : undefined"
              :aria-selected="cell?.selected"
              :tabindex="focusDate === cell?.date ? 0 : -1"
              @keydown="arrow($event, cell)"
              @click="$emit('go', 'month', cell.date)"
            >
              <template v-if="cell">
                <span class="dateid"
                  ><strong>{{ cell.style.adj ? cell.month + "/" : "" }}{{ cell.day }}</strong
                  ><small>{{ cell.label }}</small></span
                >
                <b v-if="cell.flag" class="flag" :class="cell.flag">{{ cell.mark }}</b>
                <template v-if="cell.tasks.length || cell.events.length">
                  <em
                    class="point task-dot"
                    :class="{
                      'with-todo': cell.tasks.length,
                      'with-both': cell.tasks.length && cell.events.length,
                    }"
                  ></em>
                  <span v-if="!compact" class="lines">
                    <span
                      v-for="task in cell.previews"
                      :key="task.key"
                      class="tag"
                      :class="task.time ? 'scheduled' : 'flexible'"
                      :title="task.time ? task.time + ' ' + task.title : task.title"
                    >
                      <em class="point"></em>
                      <span class="truncate" :class="{ 'ag-finished': task.done }">
                        <span v-if="task.time" class="tag-time">{{ task.time }}</span
                        >{{ task.title }}
                      </span>
                      <b v-if="task.remaining">+{{ task.remaining }}</b>
                    </span>
                  </span>
                </template>
              </template>
            </button>
          </div>
        </div>
      </div>
      <CalendarLegend v-if="!compact" :almanac="!!almanac" :unified="day.unified" :enabled="status !== 'hidden'" />
    </div>
    <CalendarAlmanac v-if="almanac" view="month" :day="day" :info="almanac"
      @go="(mode, date) => emit('go', mode, date)" @policy="emit('policy')" @holidays="emit('holidays')" />
    <div v-else class="surface summary" aria-live="polite" :aria-busy="status === 'pending'">
      <template v-if="compact">
        <div class="selectedTitle">
          <b
            >{{ dateName(day.date, false) }}<small>{{ day.longWeekday }}</small></b
          >
          <button @click="$emit('go', 'day', day.date)">
            <strong>查看全天<ChevronRight :size="14" /></strong>
          </button>
        </div>
        <button class="selectedSub" @click="$emit('policy')">
          <template v-if="day.lunar">{{ day.lunar }}<span>·</span></template>
          <b v-if="day.flag" :class="day.flag" class="flag">{{ day.mark }}</b
          ><span class="truncate">{{ day.policy }}</span>
          <span v-if="status === 'ready'" class="compactnum">{{ day.arrangements.length }} 项</span
          ><ChevronRight v-else :size="14" />
        </button>
      </template>
      <template v-else>
        <div class="stamp side">
          <img class="landscape" :src="landscape" alt="" />
          <div class="datecopy">
            <div class="hero-num">{{ day.day }}</div>
            <div class="datewords">
              <b>{{ day.month }} 月 · {{ day.longWeekday }}</b
              ><span>{{ day.lunar }}</span>
            </div>
          </div>
        </div>
        <button class="policy" @click="$emit('policy')">
          <b v-if="day.flag" class="flag" :class="day.flag">{{ day.mark }}</b>
          <b class="truncate">{{ day.policy }}</b
          ><ChevronRight :size="16" />
        </button>
      </template>
      <div class="summary-content" :key="day.date">
        <AgendaRows :day="day" />
      </div>
      <button v-if="!compact" class="gotoday" @click="$emit('go', 'day', day.date)">
        查看全天<ArrowRight :size="16" />
      </button>
    </div>
  </div>
</template>
