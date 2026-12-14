<script setup>
import { ChevronRight } from "@lucide/vue";
import AgendaRows from "../agenda/AgendaRows.vue";
import CalendarTodoSection from "./CalendarTodoSection.vue";
import CalendarTimeline from "./CalendarTimeline.vue";
import CalendarStrip from "./CalendarStrip.vue";
import landscape from "../../assets/calendar-landscape.png";
import { rangeLabel } from "../../utils/calendarDates.js";
defineProps({ days: Array, day: Object, compact: Boolean, status: String, source: String });
defineEmits(["go", "policy", "event", "list", "create"]);
</script>
<template>
  <div class="surface daypage with-events">
    <div class="banner">
      <img class="landscape" :src="landscape" alt="" />
      <div class="print">
        <strong>{{ day.day }}</strong>
        <div>
          <b>{{ day.longWeekday }}</b>
          <p v-if="day.lunar">{{ day.lunar }}</p>
          <p v-if="day.festival">{{ day.festival }}</p>
        </div>
      </div>
    </div>
    <div class="daybody">
      <div class="day-info">
        <div class="leftweek">
          <div v-if="!compact" class="minor">
            本周 <span>{{ rangeLabel(day.date, "week", true) }}</span>
          </div>
          <CalendarStrip :days="days" @select="$emit('go', 'day', $event)" />
        </div>
        <div class="rule">
          <div v-if="!compact" class="minor">班休安排</div>
          <button class="policy" @click="$emit('policy')">
            <b v-if="day.flag" class="flag" :class="day.flag">{{ day.mark }}</b>
            <b class="truncate">{{ day.policy }}</b
            ><small>{{ day.basis }}</small
            ><ChevronRight :size="16" />
          </button>
        </div>
      </div>
      <div class="event-day-plan">
        <CalendarTimeline
          :days="[day]"
          :compact="compact"
          @create="(d, t) => $emit('create', d, t)"
          @open="$emit('event', $event)"
          @list="$emit('list', $event)"
        />
        <AgendaRows v-if="day.unified" :day="day" untimed />
        <CalendarTodoSection v-else :day="day" />
      </div>
    </div>
  </div>
</template>
