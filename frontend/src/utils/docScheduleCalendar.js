import { computed, onScopeDispose, ref, watch } from "vue";

export function shiftCalendarMonth(month, offset) {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const date = new Date(`${month}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.getUTCFullYear() >= 1000 && date.getUTCFullYear() <= 9999 ? date.toISOString().slice(0, 7) : month;
}

export function calendarMonthDays(month) {
  if (!shiftCalendarMonth(month, 0)) return [];
  const first = new Date(`${month}-01T12:00:00Z`);
  const offset = (first.getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(first);
    date.setUTCDate(1 - offset + index);
    const key = date.toISOString().slice(0, 10);
    return { date: key, day: date.getUTCDate(), inMonth: key.startsWith(month + "-") };
  });
}

export function useDocScheduleCalendar({ token, scope, month, pageSize, blocks, enabled, request }) {
  const data = ref(null), dataKey = ref(""), loading = ref(false), error = ref("");
  const cache = new Map();
  let controller, timer, revision = 0, disposed = false, activeKey = "";
  const key = computed(() => JSON.stringify([token(), scope(), month.value, pageSize()]));
  const days = computed(() => dataKey.value === key.value ? data.value?.days || [] : []);
  async function refresh(force = false) {
    if (disposed || !enabled() || !token()) return;
    const requestKey = key.value;
    if (!force && loading.value && activeKey === requestKey) return;
    const version = ++revision;
    controller?.abort(); clearTimeout(timer);
    activeKey = requestKey;
    error.value = "";
    const saved = cache.get(requestKey);
    if (!force && saved && Date.now() - saved.at < 30_000) {
      data.value = saved.data; dataKey.value = requestKey; loading.value = false;
      return;
    }
    loading.value = true;
    controller = new AbortController();
    timer = setTimeout(() => controller.abort(), 10000);
    const current = () => !disposed && version === revision && requestKey === key.value && enabled();
    try {
      const result = await request(token(), month.value, pageSize(), controller.signal);
      if (!current()) return;
      if (result?.month !== month.value || result.pageSize !== pageSize() || !Array.isArray(result.days)) throw new Error("Invalid calendar response");
      data.value = result; dataKey.value = requestKey;
      if (cache.size >= 12) cache.delete(cache.keys().next().value);
      cache.set(requestKey, { data: result, at: Date.now() });
    } catch {
      if (current()) { data.value = null; dataKey.value = requestKey; error.value = "日历暂时无法加载"; }
    } finally {
      if (!disposed && version === revision) { clearTimeout(timer); loading.value = false; }
    }
  }
  const signature = computed(() => JSON.stringify(blocks.value.filter(b => (b.record_type || "daily") === "daily").map(b => [b.id, b.schedule_date]).sort()));
  watch(signature, () => { cache.clear(); if (enabled()) void refresh(true); });
  watch([key, enabled], () => {
    if (enabled()) void refresh();
    else { revision++; controller?.abort(); clearTimeout(timer); loading.value = false; }
  }, { immediate: true });
  onScopeDispose(() => { disposed = true; revision++; controller?.abort(); clearTimeout(timer); cache.clear(); });
  return { days, loading, error, refresh };
}
