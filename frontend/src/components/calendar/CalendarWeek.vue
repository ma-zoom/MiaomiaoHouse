<script setup>
import { inject } from "vue";
import { AlarmClock, ClipboardList, ChevronRight, ListChecks } from "@lucide/vue";
import AgendaRows from "../agenda/AgendaRows.vue";
import CalendarLegend from "./CalendarLegend.vue";
import CalendarStrip from "./CalendarStrip.vue";
import CalendarTimeline from "./CalendarTimeline.vue";
defineProps({ days: Array, compact: Boolean, status: String, source: String });
const tools = inject("calendar-todos");
const agenda = inject("calendar-agenda");
defineEmits(["go", "jump", "list", "create", "event"]);
</script>
<template>
  <div v-if="compact" class="surface mobweek">
    <CalendarStrip class="pinned" :days="days" @select="$emit('jump', $event)" />
    <button v-if="tools.allowed && !tools.enabled" class="ct-link ct-connect" @click="tools.begin('connect')">
      显示个人待办
    </button>
    <div class="groups">
      <template v-for="day in days" :key="day?.date">
        <div v-if="day" class="daygroup" :class="day.style" :data-date="day.date">
          <button class="when" :aria-label="day.aria + '，查看全天'" @click="$emit('go', 'day', day.date)">
            <b>{{ day.day }}</b
            ><small>{{ day.weekday }}</small>
          </button>
          <div class="what">
            <div v-if="day.flag || day.festival || status === 'hidden'" class="whyl">
              <b v-if="day.flag" class="flag" :class="day.flag">{{ day.mark }}</b
              ><span class="truncate">{{ day.shortPolicy || day.lunar }}</span>
            </div>
            <AgendaRows v-if="day.unified" :day="day" embedded />
            <template v-else>
              <button
                v-for="entry in day.events.slice(0, 3)"
                :key="entry.key"
                class="taskline scheduled"
                @click="$emit('event', entry)"
              >
                <em class="point"></em><span>{{ entry.label }}</span
                ><b class="truncate">{{ entry.title }}</b>
              </button>
              <button v-if="day.events.length > 3" class="cal-more" @click="$emit('list', day.events)">
                全部 {{ day.events.length }} 项日程
              </button>
              <small v-if="!day.events.length">{{
                day.eventState === "error"
                  ? "日程未能更新"
                  : day.eventState === "pending"
                    ? "读取中…"
                    : day.tasks.length
                      ? ""
                      : "暂无日程"
              }}</small>
              <button
                v-for="task in day.tasks.slice(0, 3)"
                :key="task.id"
                class="taskline"
                :class="{ flexible: !task.time }"
                @click="tools.begin('list', day.date)"
              >
                <em class="point"></em><span>{{ task.other ? "跨日提醒" : task.label }}</span
                ><b class="truncate">{{ task.content }}</b>
              </button>
              <button
                v-if="tools.enabled"
                class="ct-link"
                :aria-label="day.date + ' 管理待办'"
                @click="tools.begin('list', day.date)"
              >
                {{ status === "ready" ? "待办 " + day.tasks.length + " · 管理与新增" : day.shortEmpty }}
              </button>
            </template>
          </div>
          <button
            class="open-day"
            :aria-label="'查看' + day.day + '日全天'"
            @click="$emit('go', 'day', day.date)"
          >
            <ChevronRight :size="15" />
          </button>
        </div>
      </template>
    </div>
  </div>
  <div v-else class="surface weekdesk with-events">
    <div class="weekpaper">
      <div class="weekcolumns">
        <div v-for="(day, i) in days" :key="i" class="col" :class="day?.style" :data-date="day?.date">
          <template v-if="day">
            <button
              class="weekdaytitle"
              :aria-label="day.aria + '，查看全天'"
              :aria-current="day.today ? 'date' : undefined"
              @click="$emit('go', 'day', day.date)"
            >
              <b>{{ day.weekday }}</b
              ><b v-if="day.flag" class="flag" :class="day.flag">{{ day.mark }}</b
              ><strong>{{ day.day }}</strong
              ><small>{{ day.label }}</small>
            </button>
            <div class="workstatus">
              <div v-if="day.flag" :class="day.flag">
                <span class="truncate">{{ day.shortPolicy }}</span>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
    <CalendarTimeline
      :days="days"
      @create="(d, t) => $emit('create', d, t)"
      @open="$emit('event', $event)"
      @list="$emit('list', $event)"
    />
    <div v-if="status !== 'hidden'" class="week-task-section">
      <strong>{{ agenda.unified ? "未定时事项" : "本周待办" }}</strong>
      <div class="weekcolumns">
        <div v-for="(day, i) in days" :key="i" class="col">
          <template v-if="day">
            <div v-if="status !== 'hidden'" class="agroup">
              <template v-if="day.unified">
                <button
                  class="ct-link"
                  :aria-label="day.date + ' 添加事项'"
                  @click="agenda.addTask(day.date)"
                >
                  {{ day.tasks.length }} 项 ＋
                </button>
                <button
                  v-for="row in day.tasks.slice(0, 3)"
                  class="timeblock flexible"
                  :class="{ 'ag-finished': row.status === 'done' }"
                  :key="row.key"
                  @click="agenda.edit(row)"
                  :data-occurrence="row.key"
                >
                  <b>{{ row.status === "done" ? "✓ " : "" }}{{ row.title }}</b>
                </button>
                <button v-if="day.tasks.length > 3" class="cal-more" @click="agenda.showList(day.tasks)">
                  查看全部 {{ day.tasks.length }} 项
                </button>
              </template>
              <template v-else>
                <button
                  class="ct-link"
                  :aria-label="day.date + ' 管理待办'"
                  @click="tools.begin('list', day.date)"
                >
                  {{ status === "ready" ? "待办 " + day.tasks.length + " ＋" : day.shortEmpty }}
                </button>
                <button
                  v-for="task in day.tasks.slice(0, 3)"
                  :key="task.id"
                  class="timeblock"
                  :class="{ flexible: !task.time }"
                  @click="tools.begin('list', day.date)"
                >
                  <span
                    ><component :is="task.time ? AlarmClock : ClipboardList" :size="15" />{{
                      task.label
                    }}</span
                  ><b>{{ task.content }}</b>
                </button>
                <button v-if="day.tasks.length > 3" class="cal-more" @click="$emit('go', 'day', day.date)">
                  查看全部 {{ day.tasks.length }} 项
                </button>
              </template>
            </div>
          </template>
        </div>
      </div>
    </div>
    <button v-if="tools.allowed && !tools.enabled" class="ct-link ct-connect" @click="tools.begin('connect')">
      显示个人待办
    </button>
    <div class="bottom">
      <CalendarLegend :unified="agenda.unified" :enabled="status !== 'hidden'" /><span
        v-if="source"
        class="source"
        ><ListChecks :size="17" />{{ source }}</span
      >
    </div>
  </div>
</template>
