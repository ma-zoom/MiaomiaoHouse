<script setup>
import { computed } from "vue";
import { ChevronRight } from "@lucide/vue";
import { calendarMonthDays, weekdays, monthTarget } from "../../utils/calendarDates.js";
import CalendarLegend from "./CalendarLegend.vue";
const props = defineProps({ almanac: Boolean, unified: Boolean, date: String, today: String, describe: Function });
defineEmits(["go"]);
const months = computed(() =>
  Array.from({ length: 12 }, (_, i) => {
    const key = props.date.slice(0, 5) + String(i + 1).padStart(2, "0");
    return {
      key,
      cells: calendarMonthDays(key).map((c) => (c.inMonth ? props.describe(c.date, true) : null)),
    };
  }),
);
</script>
<template>
  <div class="surface yr">
    <CalendarLegend :almanac="almanac" :unified="unified" annual class="pinned" />
    <div class="miniwrap">
      <button
        v-for="(m, i) in months"
        :key="m.key"
        :aria-label="i + 1 + '月，查看月历'"
        class="mini"
        :class="{ target: date.startsWith(m.key) }"
        @click="$emit('go', 'month', monthTarget(m.key, date, today))"
      >
        <span class="minititle"
          ><b>{{ i + 1 }}<small>月</small></b
          ><ChevronRight :size="15"
        /></span>
        <span class="calmini" aria-hidden="true">
          <span v-for="name in weekdays" :key="name" class="dow">{{ name }}</span>
          <span v-for="(cell, n) in m.cells" :key="n" :class="cell ? ['miniD', cell.style] : ''"
            ><span v-if="cell">{{ cell.day }}</span></span
          >
        </span>
      </button>
    </div>
  </div>
</template>
