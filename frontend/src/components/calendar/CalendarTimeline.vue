<script setup>
import { computed, inject, ref, watch, onMounted, onBeforeUnmount, nextTick } from "vue";
import { Clock3, List, Repeat2, Bell } from "@lucide/vue";
import { arrangeTimed, clockText } from "../../utils/calendarEventLayout.js";
import { nowInChina } from "../../../../shared/calendarEvents.mjs";
const props = defineProps({ days: Array, compact: Boolean });
const emit = defineEmits(["open", "create", "list"]);
const agenda = inject("calendar-agenda", null);
const itemLabel = computed(() => (agenda?.unified ? "事项" : "日程"));
const multiple = computed(() => props.days.length > 1);
const columns = computed(() =>
  props.days.map((d) => {
    const events = d?.events || [];
    return {
      day: d,
      allDay: events.filter((e) => e.allDay),
      blocks: arrangeTimed(events, multiple.value || props.compact ? 2 : 4),
    };
  }),
);
const all = computed(() => columns.value.flatMap((c) => c.day?.events || []));
const scroll = ref(null),
  now = ref(nowInChina() % 1440);
let timer,
  manuallyMoved = false,
  initialized = false;
function position(block) {
  return {
    top: block.begin / 14.4 + "%",
    height: (block.finish - block.begin) / 14.4 + "%",
    left: (block.column * 100) / block.columns + "%",
    width: 100 / block.columns + "%",
  };
}
function locate() {
  if (!scroll.value || manuallyMoved || initialized) return;
  initialized = props.days.find(Boolean)?.eventState === "ready";
  const first = Math.min(...all.value.filter((item) => !item.allDay).map((item) => item.begin));
  const baseline = Number.isFinite(first) ? first : props.days.some((d) => d?.today) ? now.value : 540;
  scroll.value.scrollTop = (Math.max(0, baseline - 60) * scroll.value.scrollHeight) / 1440;
}
watch(
  () => props.days[0]?.date,
  () => {
    manuallyMoved = false;
    initialized = false;
    nextTick(locate);
  },
);
watch(
  () => props.days.map((d) => d?.eventState).join(),
  () => nextTick(locate),
);
onMounted(() => {
  locate();
  timer = setInterval(() => {
    now.value = nowInChina() % 1440;
  }, 15000);
});
onBeforeUnmount(() => clearInterval(timer));
function openList() {
  const unique = new Map(all.value.map((e) => [e.key, e]));
  // 周列表按原始起止时间展示，避免跨天事件被列出多次。
  const items = [...unique.values()].sort((a, b) => a.start.localeCompare(b.start));
  if (items.length) emit("list", items);
}
</script>
<template>
  <section class="schedule-axis" :class="{ weekly: multiple }" :style="{ '--columns': days.length }">
    <div class="schedule-heading">
      <strong
        ><Clock3 :size="17" />{{
          agenda?.unified ? (multiple ? "本周时间轴" : "当天时间轴") : multiple ? "本周日程" : "当天日程"
        }}</strong
      >
      <button @click="openList" :disabled="!all.length">
        <List :size="15" />
        {{
          days.find(Boolean)?.eventState === "error"
            ? "未能更新"
            : days.find(Boolean)?.eventState === "pending"
              ? "更新中…"
              : "共 " + new Set(all.map((e) => e.key)).size + " 项"
        }}
      </button>
    </div>
    <div class="schedule-allday">
      <span>全天</span>
      <div v-for="(c, i) in columns" :key="i">
        <button
          v-for="item in c.allDay.slice(0, 2)"
          :key="item.key"
          class="schedule-whole truncate"
          :class="{ 'ag-finished': item.status === 'done', 'ag-focused': item.key === agenda?.pinpoint }"
          :data-occurrence="item.key"
          @click="$emit('open', item)"
        >
          {{ item.status === "done" ? "✓ " : "" }}{{ item.title }}
        </button>
        <button v-if="c.allDay.length > 2" class="schedule-expand" @click="$emit('list', c.allDay)">
          另有 {{ c.allDay.length - 2 }} 项
        </button>
        <button
          v-else-if="!c.allDay.length && c.day"
          class="schedule-blank"
          :aria-label="c.day.date + ' 新建全天' + itemLabel"
          @click="$emit('create', c.day.date, 'all')"
        >
          ＋
        </button>
      </div>
    </div>
    <div
      class="schedule-hours"
      ref="scroll"
      @wheel.passive="manuallyMoved = true"
      @pointerdown="manuallyMoved = true"
      @keydown="manuallyMoved = true"
    >
      <div class="schedule-track">
        <div class="schedule-ticks">
          <span v-for="n in 24" :key="n">{{ clockText((n - 1) * 60) }}</span>
        </div>
        <div v-for="(c, i) in columns" :key="i" class="schedule-column" :class="{ chosen: c.day?.selected }">
          <template v-if="c.day">
            <button
              v-for="n in 48"
              :key="n"
              class="schedule-slot"
              :aria-label="c.day.date + ' ' + clockText((n - 1) * 30) + ' 新建' + itemLabel"
              tabindex="-1"
              @click="$emit('create', c.day.date, clockText((n - 1) * 30))"
            ></button>
            <button
              v-for="block in c.blocks"
              :key="block.key"
              class="schedule-block"
              :data-occurrence="block.key"
              :class="{
                'ag-finished': block.status === 'done',
                'ag-focused': block.key === agenda?.pinpoint,
                dense: block.items,
                tiny: block.finish - block.begin < 40,
                parallel: block.columns > 1,
              }"
              :style="position(block)"
              :aria-label="
                block.items ? block.items.length + ' 项重叠' + itemLabel : block.title + ' ' + block.label
              "
              @click="block.items ? $emit('list', block.items) : $emit('open', block)"
            >
              <b class="truncate">{{
                block.items
                  ? block.items.length + " 项重叠" + itemLabel
                  : (block.status === "done" ? "✓ " : "") + block.title
              }}</b>
              <span v-if="!block.items"
                ><Repeat2 v-if="block.series" :size="12" /><Bell
                  v-if="block.reminder != null && block.reminder.state !== 'canceled'"
                  :size="11"
                />{{ multiple && block.columns > 1 ? block.label.slice(0, 5) : block.label }}
                <span v-if="!multiple">{{ block.location }}</span></span
              >
            </button>
            <div
              v-if="c.day.today"
              class="schedule-now"
              :style="{ top: now / 14.4 + '%' }"
              :aria-label="'当前时间 ' + clockText(now)"
            ></div>
          </template>
        </div>
      </div>
    </div>
  </section>
</template>
