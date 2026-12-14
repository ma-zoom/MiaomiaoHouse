import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter, onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
import { agendaNoticeId } from "../../utils/agendaNotificationLink.js";
import { validTarget } from "../../utils/todoBridge.js";
import { getScopedStorageItem, setScopedStorageItem } from "../../utils/userStorage.js";
import {
  calendarMonthDays,
  calendarWeek,
  resolveCalendarQuery,
  shanghaiToday,
  shiftPeriod,
} from "../../utils/calendarDates.js";

// 仅在本次浏览器会话保留滚动位置，按历史条目区分同一个日期的不同入口。
const positions = new Map();
export function useCalendarNavigation(scope, pane, modal) {
  const router = useRouter(),
    route = useRoute();
  const today = ref(shanghaiToday());
  const focusTodo = ref(null);
  const selection = computed(() =>
    resolveCalendarQuery(route.query, getScopedStorageItem("calendar:view", scope), today.value),
  );
  const date = computed(() => selection.value.date),
    view = computed(() => selection.value.view);
  const grid = computed(() => calendarMonthDays(date.value.slice(0, 7)));
  const week = computed(() => calendarWeek(date.value));
  const range = computed(() => {
    if (view.value === "year") return "";
    if (view.value === "day") return date.value + "/" + date.value;
    const days = (view.value === "week" ? week.value : grid.value.map((day) => day.date)).filter(Boolean);
    return days[0] + "/" + days.at(-1);
  });
  let preferredDay, target, currentEntry, previousView;
  const key = () => [scope, history.state?.position, route.fullPath].join("|");
  // 同一历史条目可同时包含时间轴和待办列表，两边都需要恢复。
  const regions = [
    ".miniwrap",
    ".month-board",
    ".summary-content",
    ".week-task-section",
    ".schedule-hours",
    ".schedule-allday",
    ".day-info",
    ".event-day-plan .cal-tasks",
  ];
  let pendingScroll;
  function restoreList() {
    if (!pendingScroll || !pane.value) return;
    pane.value.scrollTop = pendingScroll.top;
    for (const [selector, top] of pendingScroll.regions) {
      const region = pane.value.querySelector(selector);
      if (region) region.scrollTop = top;
    }
    pendingScroll = undefined;
  }
  function remember() {
    if (!pane.value || !currentEntry) return;
    if (positions.size >= 40) positions.delete(positions.keys().next().value);
    const offsets = new Map();
    for (const selector of regions) {
      const region = pane.value.querySelector(selector);
      if (region) offsets.set(selector, region.scrollTop);
    }
    positions.set(currentEntry, { top: pane.value.scrollTop, regions: offsets });
  }
  onBeforeRouteLeave(remember);
  onBeforeRouteUpdate(remember);
  function reveal(selector) {
    const area = pane.value,
      element = area?.querySelector(selector);
    if (!element) return;
    const region = element.closest(".desktop .miniwrap, .desktop .event-day-plan .cal-tasks");
    if (region) {
      element.scrollIntoView({ block: "nearest", inline: "nearest" });
      return;
    }
    const top = area.getBoundingClientRect().top + (area.querySelector(".pinned")?.offsetHeight || 0);
    area.scrollTop += element.getBoundingClientRect().top - top - 8;
  }
  function go(nextView, nextDate, stepping = false) {
    if (!stepping) preferredDay = undefined;
    if (nextView === view.value && nextDate === date.value) return;
    previousView = view.value;
    target = { view: nextView, date: nextDate };
    return router[nextView === view.value ? "replace" : "push"]({ name: "calendar", query: target });
  }
  function step(offset) {
    preferredDay ??= Number(date.value.slice(8));
    go(view.value, shiftPeriod(date.value, view.value, offset, preferredDay), true);
  }
  let lastSelection;
  function sync() {
    if (route.name !== "calendar") return;
    const state = selection.value;
    const notice = agendaNoticeId("calendar", route.query);
    const targetKey =
      state.view === "day" &&
      typeof route.query.agendaKey === "string" &&
      /^[\w-]{1,64}\/(once|\d{4}-\d{2}-\d{2})$/.test(route.query.agendaKey);
    const previous = lastSelection;
    lastSelection = { ...state, notice };
    if (
      route.query.view !== state.view ||
      route.query.date !== state.date ||
      Object.keys(route.query).length !== (notice || targetKey ? 3 : 2)
    ) {
      focusTodo.value =
        state.view === "day" && validTarget(route.query)
          ? { id: Number(route.query.todoId), workspace: Number(route.query.workspaceId), date: state.date }
          : null;
      router.replace({ name: "calendar", query: state });
      return;
    }
    // 只打开或关闭同一天的提醒时保留时间轴与清单的独立滚动位置。
    if ((notice || previous?.notice) && previous?.view === state.view && previous?.date === state.date) {
      currentEntry = key();
      return;
    }
    if (state.date !== focusTodo.value?.date || state.view !== "day") focusTodo.value = null;
    modal.value = "";
    const local = target?.date === state.date && target?.view === state.view;
    target = null;
    if (!local) preferredDay = undefined;
    setScopedStorageItem("calendar:view", scope, state.view);
    currentEntry = key();
    const saved = !local && positions.has(currentEntry) ? positions.get(currentEntry) : undefined;
    pendingScroll = saved;
    nextTick(() => {
      if (!pane.value) return;
      if (saved) pane.value.scrollTop = saved.top;
      else if (state.view === "year") reveal(".mini.target");
      else if (!local || previousView !== "month" || state.view !== "month") {
        pane.value.scrollTop = 0;
        const list = pane.value.querySelector(".event-day-plan .cal-tasks, .week-task-section");
        if (list) list.scrollTop = 0;
      }
    });
  }
  watch(() => route.fullPath, sync, { immediate: true });
  let timer;
  function tick() {
    today.value = shanghaiToday();
    const now = new Date();
    const untilMidnight = 86400000 - ((now.getTime() + 8 * 3600000) % 86400000);
    clearTimeout(timer);
    timer = setTimeout(tick, untilMidnight + 100);
  }
  onMounted(tick);
  onUnmounted(() => clearTimeout(timer));
  function goToday() {
    tick();
    go(view.value, today.value);
    if (view.value === "year") reveal(".mini.target");
    else if (pane.value) pane.value.scrollTop = 0;
  }
  return { focusTodo, date, view, today, grid, week, range, go, goToday, step, tick, reveal, restoreList };
}
