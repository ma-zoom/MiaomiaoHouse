<script setup>
import { computed } from "vue";
import { ChevronRight, CalendarDays, Sun } from "@lucide/vue";
import { dateFacts, lunarYear } from "../../utils/calendarAlmanac.js";
import CalendarStrip from "./CalendarStrip.vue";
import CalendarMonthStats from "./CalendarMonthStats.vue";
import CalendarLandscape from "./CalendarLandscape.vue";
const props = defineProps({ view: String, day: Object, days: Array, info: Object });
const emit = defineEmits(["go", "policy", "holidays"]);
const facts = computed(() => dateFacts(props.day.date, props.info.today));
const traditional = computed(() => props.info.lunar && lunarYear(props.day.date));
const next = computed(() => props.info.nextHoliday);
const year = computed(() => props.day.date.slice(0, 4));
const visibleDays = computed(() => props.days?.filter(Boolean) ?? []);
</script>

<template>
  <div class="almanac-layout" :class="'alm-' + view">
    <section v-if="view === 'week'" class="surface alm-week-list" aria-label="本周班休">
      <button
        v-for="item in visibleDays"
        :key="item.date"
        type="button"
        :aria-label="item.aria"
        :class="item.style"
        :aria-pressed="item.selected"
        @click="emit('go', 'week', item.date)"
      >
        <span>{{ item.weekday }}</span
        ><strong>{{ item.month }}/{{ item.day }}</strong>
        <span>{{ item.lunar }}</span>
        <b>{{ item.festival || item.solar?.name }}</b>
        <span>{{ item.flag ? item.policy : item.style.weekend ? "休息" : "工作日" }}</span>
      </button>
    </section>
    <section class="surface alm-detail" aria-live="polite">
      <CalendarStrip v-if="view === 'day'" :days="days" @select="(value) => emit('go', 'day', value)" />
      <header>
        <CalendarLandscape :view="view" almanac />
        <strong>{{ day.day }}</strong>
        <div>
          <b>{{ year }} 年 {{ day.month }} 月 · {{ day.longWeekday }}</b>
          <span v-if="day.lunar"
            >{{ day.lunar
            }}<template v-if="traditional">
              · {{ traditional.name }}{{ traditional.animal }}年</template
            ></span
          >
        </div>
      </header>
      <div class="alm-content" :key="day.date">
        <button type="button" class="alm-line alm-policy" @click="emit('policy')">
          <b v-if="day.flag" class="flag" :class="day.flag">{{ day.mark }}</b>
          <span>{{ day.policy }}</span
          ><ChevronRight :size="15" />
        </button>
        <div class="alm-line">
          <span>相隔天数</span><b>{{ facts.distance }}</b>
        </div>
        <div v-if="day.festival || day.solar" class="alm-line">
          <span>节日节气</span>
          <b>{{ [day.festival, day.solar?.name].filter(Boolean).join(" · ") }}</b>
        </div>
        <div v-if="facts.week" class="alm-line">
          <span>周序</span><b>{{ facts.isoYear }} 年第 {{ facts.week }} 周</b>
        </div>
        <div class="alm-line">
          <span>年度进度</span><b>第 {{ facts.number }} 天 · 还剩 {{ facts.remaining }} 天</b>
        </div>
        <section v-if="facts.month.length" class="alm-group alm-season">
          <h3>
            <Sun :size="15" />本月节气<small v-if="facts.month[0].estimated">推算</small>
            <span>共 {{ facts.month.length }} 个</span>
          </h3>
          <div class="alm-terms">
            <button
              v-for="term in facts.month"
              :key="term.date"
              type="button"
              :class="{ selected: term.date === day.date }"
              :aria-pressed="term.date === day.date"
              @click="emit('go', view, term.date)"
            >
              {{ term.name }} <b>{{ Number(term.date.slice(-2)) }} 日</b>
            </button>
          </div>
        </section>
        <section class="alm-group alm-month-stats">
          <h3>
            <CalendarDays :size="15" />本月班休<small v-if="info.estimated">预计</small>
            <span>共 {{ info.month.days.length }} 天</span>
          </h3>
          <div class="alm-stats">
            <CalendarMonthStats :month="info.month" />
          </div>
        </section>
        <section v-if="next" class="alm-group alm-break">
          <h3>
            <CalendarDays :size="15" />{{ next.daysLeft ? "下次放假" : "假期中" }}
            <small v-if="next.estimated || info.estimated">预计</small>
            <span>{{ next.daysLeft ? "距所选日 " + next.daysLeft + " 天" : "还剩 " + next.remaining + " 天" }}</span>
          </h3>
          <button type="button" class="alm-line alm-next" @click="emit('go', view, next.start)">
            <span>{{ next.name }} · 连休 {{ next.rest }} 天</span>
            <b>{{ next.start.startsWith(year) ? "" : next.start.slice(0, 4) + " 年 " }}{{ next.rangeText }}</b>
            <ChevronRight :size="14" />
          </button>
          <button v-if="next.returnDate" type="button" class="alm-line alm-return"
            @click="emit('go', view, next.returnDate)">
            <span>返工日期</span>
            <b>{{ next.returnDate.startsWith(year) ? "" : next.returnDate.slice(0, 4) + " 年 " }}{{ next.returnText }}</b>
            <ChevronRight :size="14" />
          </button>
        </section>
      </div>
      <button type="button" class="alm-footer" @click="emit('holidays')">
        查看全年假期与统计<ChevronRight :size="16" />
      </button>
    </section>
  </div>
</template>
