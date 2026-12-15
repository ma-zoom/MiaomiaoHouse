import { computed } from "vue";
import { useCalendarSources } from "./useCalendarSources.js";
import { useCalendarEvents } from "./useCalendarEvents.js";

// 主页月历和完整日历共用相同的权限、显示偏好、时间窗口及清单映射。
export function useCalendarData(props, date, range, settingsOpen = computed(() => false), showItems) {
  const sources = useCalendarSources(props, range, settingsOpen, showItems);
  const events = useCalendarEvents(props, date, range, sources);
  const state = computed(() => (props.unifiedAgenda ? events.eventState.value : sources.state.value));
  const tasks = computed(() => (props.unifiedAgenda ? events.tasks.value : sources.tasks.value));
  function refresh() {
    sources.refresh();
    events.refreshEvents();
  }
  return { ...events, sources, tasks, state, refresh };
}
