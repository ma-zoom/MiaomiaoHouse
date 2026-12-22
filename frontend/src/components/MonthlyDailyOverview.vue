<script setup>
import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { ArrowDown, ArrowDownToLine, ArrowUp, Calendar, Check, Copy, FileText, Folder, FolderInput, ListTree, Loader2, RefreshCw, Search, X } from "@lucide/vue";
import { getDocScheduleBlocks, getDocScheduleDateRange, getDocScheduleCategoryMeta } from "../api/client.js";
import { attachCategoryMeta, categoryTitle } from "../../../shared/docScheduleCategory.mjs";
import { showAppToast } from "../utils/appToast.js";
import { copyMonthlyArchive, createMonthlyArchive, createReportCalendar, formatReportDate, getMonthRange, groupMonthlyDailyReports, splitReportSearch } from "../utils/monthlyDailyReport.js";

const props = defineProps({
  sessionToken: { type: String, required: true },
  today: { type: String, required: true },
  importingItems: Boolean
});
const emit = defineEmits(["importItems"]);
const now = new Date();
const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
const month = ref(currentMonth);
const oldestMonth = ref(`${now.getFullYear() - 1}-${String(now.getMonth() + 1).padStart(2, "0")}`);
const newestMonth = ref(currentMonth);
const items = ref([]);
const categoryMetas = ref([]);
const loading = ref(false);
const error = ref("");
const selectedDates = ref([]);
const archiveDialogRef = ref(null);
const archiveTriggerRef = ref(null);
const copying = ref(false);
const copyError = ref("");
const activeDate = ref("");
const readerRef = ref(null);
const dateListRef = ref(null);
const searchOpen = ref(false);
const searchQuery = ref("");
const searchInputRef = ref(null);
const searchTriggerRef = ref(null);
const matchIndex = ref(0);
let requestRevision = 0;
let disposed = false;
let scrollFrame = 0;

const monthLabel = computed(() => `${month.value.slice(0, 4)} 年 ${Number(month.value.slice(5))} 月`);
const monthOptions = computed(() => {
  const result = [];
  let [year, number] = newestMonth.value.split("-").map(Number);
  let key = newestMonth.value;
  while (key >= oldestMonth.value) {
    result.push({ value: key, label: `${year} 年 ${number} 月${key === currentMonth ? " · 本月" : ""}` });
    number -= 1;
    if (number === 0) { year -= 1; number = 12; }
    key = `${year}-${String(number).padStart(2, "0")}`;
  }
  return result;
});
const groups = computed(() => attachCategoryMeta(groupMonthlyDailyReports(items.value, month.value), categoryMetas.value).reverse().map((day) => {
  const entries = day.parentCategories.flatMap((parent) => parent.categories.flatMap((category) => category.blocks))
    .filter((block) => String(block.content || "").trim() || block.todo_time);
  const todos = entries.filter((block) => block.block_type === "todo");
  return { ...day, entryCount: entries.length, todoCount: todos.length, completedCount: todos.filter((block) => block.completed).length };
}));
const totals = computed(() => ({ entries: groups.value.reduce((sum, day) => sum + day.entryCount, 0) }));
const allSelected = computed(() => groups.value.length > 0 && selectedDates.value.length === groups.value.length);
const calendarDays = computed(() => createReportCalendar(month.value, groups.value.map((day) => day.date)));
const navigationWeeks = computed(() => {
  const reportsByDate = new Map(groups.value.map((day) => [day.date, day]));
  const weeks = [];
  for (let offset = 0; offset < calendarDays.value.length; offset += 7) {
    const calendarWeek = calendarDays.value.slice(offset, offset + 7).filter(Boolean);
    const days = calendarWeek.map((day) => reportsByDate.get(day.date)).filter(Boolean).reverse();
    if (!days.length) continue;
    const start = calendarWeek[0].date;
    const end = calendarWeek.at(-1).date;
    weeks.push({
      key: start,
      number: offset / 7 + 1,
      range: `${start.slice(5).replace('-', '/')}–${end.slice(5).replace('-', '/')}`,
      shortRange: `${start.slice(-2)}–${end.slice(-2)}`,
      days
    });
  }
  return weeks.reverse();
});
const dailyCounts = computed(() => new Map(groups.value.map((day) => [day.date, day.entryCount])));
const selectedRangeLabel = computed(() => {
  const dates = [...selectedDates.value].sort();
  return dates.length ? `${dates[0].slice(5)} 至 ${dates.at(-1).slice(5)} · 按日期顺序归档` : "请在月历中勾选要复制的日期";
});

// Assign a global match number in reading order across date, categories and content.
const searchDocument = computed(() => {
  const matches = [];
  const decorate = (text, date) => splitReportSearch(text, searchQuery.value, () => {
    matches.push(date);
    return matches.length - 1;
  });
  return {
    groups: groups.value.map((day) => ({
      ...day,
      title: decorate(formatReportDate(day.date), day.date),
      parentCategories: day.parentCategories.map((parent) => ({
        ...parent,
        title: decorate(parent.name === "默认" ? "工作内容" : parent.name, day.date),
        categories: parent.categories.map((category) => ({
          ...category,
          title: category.name === "常规" && !category.meta?.stage ? [] : decorate(categoryTitle(category.name, category.meta), day.date),
          blocks: category.blocks.map((block) => ({
            ...block,
            parts: decorate(`${block.todo_time ? `${block.todo_time} · ` : ""}${block.content || "（尚未填写）"}`, day.date)
          }))
        }))
      }))
    })),
    matches
  };
});
const resultLabel = computed(() => searchDocument.value.matches.length ? `${matchIndex.value + 1} / ${searchDocument.value.matches.length}` : "0 / 0");
const ReportText = defineComponent({
  props: { parts: Array, current: Number },
  setup: (textProps) => () => h("span", textProps.parts.map((part, index) => part.match === undefined
    ? h("span", { key: index }, part.text)
    : h("mark", { key: index, "data-monthly-match": part.match, class: { current: part.match === textProps.current } }, part.text)))
});

function showOlderMonths() {
  const [year, number] = oldestMonth.value.split("-");
  oldestMonth.value = `${Number(year) - 1}-${number}`;
}

function selectMonth(event) {
  if (event.target.value === "older") {
    showOlderMonths();
    event.target.value = month.value;
    showAppToast("已增加更早一年的月份，请从下拉列表选择", "info");
  } else month.value = event.target.value;
}

async function openArchive() {
  if (loading.value || !groups.value.length) return;
  closeSearch(false);
  copyError.value = "";
  selectedDates.value = [];
  await nextTick();
  archiveDialogRef.value?.showModal();
}
function closeArchive() {
  if (!copying.value) archiveDialogRef.value?.close();
}

async function loadMonth() {
  const revision = ++requestRevision;
  const selectedMonth = month.value;
  loading.value = true;
  error.value = "";
  items.value = [];
  selectedDates.value = [];
  activeDate.value = "";
  matchIndex.value = 0;
  try {
    const { start, end } = getMonthRange(selectedMonth);
    const [response, metaResponse] = await Promise.all([
      getDocScheduleBlocks(props.sessionToken, start, end, { recordType: "daily" }),
      getDocScheduleCategoryMeta(props.sessionToken, start, end)
    ]);
    if (disposed || revision !== requestRevision) return;
    items.value = (response.items || []).filter((block) => (block.record_type || "daily") === "daily" && block.schedule_date >= start && block.schedule_date <= end);
    categoryMetas.value = metaResponse.items || [];
    activeDate.value = groups.value[0]?.date || "";
    await nextTick();
    readerRef.value?.scrollTo({ top: 0, behavior: "auto" });
  } catch (failure) {
    if (disposed || revision !== requestRevision) return;
    error.value = failure.message || "本月日报加载失败，请重试";
  } finally {
    if (!disposed && revision === requestRevision) loading.value = false;
  }
}

function toggleAll() {
  selectedDates.value = allSelected.value ? [] : groups.value.map((day) => day.date);
}
function scrollReaderTo(target, { center = false, smooth = false } = {}) {
  const reader = readerRef.value;
  if (!reader || !target) return;
  const viewportScroll = getComputedStyle(reader).overflowY === "visible";
  const offset = viewportScroll ? (searchOpen.value ? 124 : 72) : 12;
  const height = viewportScroll ? window.innerHeight : reader.clientHeight;
  const top = (viewportScroll ? window.scrollY : reader.scrollTop)
    + target.getBoundingClientRect().top
    - (viewportScroll ? 0 : reader.getBoundingClientRect().top)
    - (center ? Math.max(offset, height * .34) : offset);
  const behavior = smooth && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto";
  (viewportScroll ? window : reader).scrollTo({ top: Math.max(0, top), behavior });
}
function scrollToDate(date) {
  const target = readerRef.value?.querySelector(`[data-report-date="${date}"]`);
  scrollReaderTo(target, { smooth: true });
  activeDate.value = date;
}
function updateActiveDate() {
  if (scrollFrame) return;
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0;
    const root = readerRef.value;
    if (!root) return;
    const offset = Math.max(60, root.getBoundingClientRect().top) + 48;
    const cards = [...root.querySelectorAll("[data-report-date]")];
    const current = cards.find((card) => card.getBoundingClientRect().bottom > offset);
    if (current) activeDate.value = current.dataset.reportDate;
  });
}

async function openSearch() {
  searchOpen.value = true;
  await nextTick();
  searchInputRef.value?.focus();
  searchInputRef.value?.select();
}
function closeSearch(restoreFocus = true) {
  searchQuery.value = "";
  searchOpen.value = false;
  if (restoreFocus) searchTriggerRef.value?.focus();
}
async function focusMatch(step = 0) {
  const matches = searchDocument.value.matches;
  if (!matches.length) return;
  matchIndex.value = (matchIndex.value + step + matches.length) % matches.length;
  await nextTick();
  scrollReaderTo(readerRef.value?.querySelector(`[data-monthly-match="${matchIndex.value}"]`), { center: true });
  activeDate.value = matches[matchIndex.value];
}
function onShortcut(event) {
  if (event.isComposing || archiveDialogRef.value?.open) return;
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "f") {
    event.preventDefault();
    void openSearch();
  } else if (event.key === "Escape" && searchOpen.value) {
    event.preventDefault();
    closeSearch();
  }
}
async function copySelection() {
  if (copying.value || !selectedDates.value.length || loading.value) return;
  copying.value = true;
  copyError.value = "";
  try {
    const { start, end } = getMonthRange(month.value);
    const metaResponse = await getDocScheduleCategoryMeta(props.sessionToken, start, end);
    categoryMetas.value = metaResponse.items || [];
    const archive = createMonthlyArchive(groups.value, selectedDates.value, month.value);
    await copyMonthlyArchive(archive);
    archiveDialogRef.value?.close();
    showAppToast(`已复制 ${archive.count} 天日报，可直接粘贴到钉钉文档`, "success");
  } catch (failure) {
    copyError.value = failure.message || "复制失败，请重试";
  } finally {
    copying.value = false;
  }
}

watch(month, loadMonth);
watch(activeDate, async () => {
  await nextTick();
  const list = dateListRef.value;
  const active = list?.querySelector(".monthly-date-row.active");
  if (!list || !active) return;
  const top = active.getBoundingClientRect().top - list.getBoundingClientRect().top;
  if (top < 0) list.scrollTop += top;
  else if (top + active.offsetHeight > list.clientHeight) list.scrollTop += top + active.offsetHeight - list.clientHeight;
});
watch(searchQuery, async () => { matchIndex.value = 0; await focusMatch(); });
onMounted(() => {
  void loadMonth();
  void getDocScheduleDateRange(props.sessionToken).then((range) => {
    if (disposed) return;
    if (range?.firstDate?.slice(0, 7) < oldestMonth.value) oldestMonth.value = range.firstDate.slice(0, 7);
    if (range?.lastDate?.slice(0, 7) > newestMonth.value) newestMonth.value = range.lastDate.slice(0, 7);
  }).catch(() => { /* Month content still works; earlier months remain available manually. */ });
  window.addEventListener("keydown", onShortcut);
  window.addEventListener("scroll", updateActiveDate, { passive: true });
});
onBeforeUnmount(() => {
  disposed = true;
  requestRevision += 1;
  cancelAnimationFrame(scrollFrame);
  window.removeEventListener("keydown", onShortcut);
  window.removeEventListener("scroll", updateActiveDate);
});
</script>

<template>
  <section class="monthly-overview" aria-label="月度日报总览">
    <header class="monthly-toolbar">
      <div class="monthly-period-controls">
        <Calendar :size="17" class="monthly-period-icon" />
        <label class="month-picker"><span class="sr-only">查看月份</span><select :value="month" aria-label="查看月份" @change="selectMonth"><option v-for="option in monthOptions" :key="option.value" :value="option.value">{{ option.label }}</option><option value="older">显示更早月份…</option></select></label>
        <button v-if="month !== currentMonth" type="button" @click="month = currentMonth">本月</button>
        <span class="monthly-inline-summary">{{ groups.length }} 天 · {{ totals.entries }} 条内容</span>
      </div>
      <div class="monthly-controls">
        <button type="button" class="icon-button" :disabled="loading" aria-label="刷新本月日报" @click="loadMonth"><RefreshCw :size="16" :class="{ spinning: loading }" /></button>
        <button ref="searchTriggerRef" type="button" class="monthly-find-button" :aria-expanded="searchOpen" aria-label="查找本月日报（Ctrl+F）" @click="openSearch"><Search :size="16" /><kbd>Ctrl F</kbd></button>
        <button ref="archiveTriggerRef" type="button" class="monthly-copy-button" :disabled="loading || !groups.length" aria-haspopup="dialog" @click="openArchive"><Copy :size="15" />复制到文档</button>
      </div>
    </header>

    <div v-if="searchOpen" class="monthly-search" role="search" aria-label="查找当前月份内容">
      <Search :size="17" />
      <input ref="searchInputRef" v-model="searchQuery" type="search" aria-label="查找当前月份内容" placeholder="查找本月内容…" @keydown.enter.prevent="!$event.isComposing && focusMatch($event.shiftKey ? -1 : 1)" />
      <span class="match-count" aria-live="polite">{{ resultLabel }}</span>
      <button type="button" class="icon-button" :disabled="!searchDocument.matches.length" aria-label="上一个匹配项（Shift+Enter）" @click="focusMatch(-1)"><ArrowUp :size="16" /></button>
      <button type="button" class="icon-button" :disabled="!searchDocument.matches.length" aria-label="下一个匹配项（Enter）" @click="focusMatch(1)"><ArrowDown :size="16" /></button>
      <button type="button" class="icon-button" aria-label="关闭查找（Esc）" @click="closeSearch"><X :size="17" /></button>
    </div>

    <div v-if="loading" class="monthly-state" role="status"><Loader2 class="spinning" :size="26" /><p>正在整理本月日报…</p></div>
    <div v-else-if="error" class="monthly-state" role="alert"><p>{{ error }}</p><button type="button" @click="loadMonth">重新加载</button></div>
    <div v-else-if="!groups.length" class="monthly-state"><FileText :size="32" /><h4>这个月还没有日报</h4><p>可选择其他月份查看历史记录。</p></div>
    <div v-else class="monthly-body">
      <aside class="monthly-sidebar">
        <div class="monthly-nav-heading"><ListTree :size="16" /><strong>日期导航</strong><span>{{ groups.length }} 天</span></div>
        <nav ref="dateListRef" class="monthly-date-list" aria-label="本月日报日期，按周一至周日分组">
          <section v-for="week in navigationWeeks" :key="week.key" class="monthly-nav-week" :aria-labelledby="`monthly-nav-week-${week.key}`">
            <h4 :id="`monthly-nav-week-${week.key}`" class="monthly-week-heading" :class="{ current: week.days.some(day => day.date === activeDate) }" :title="`本月第 ${week.number} 周 · ${week.range}`">
              <strong>第 {{ week.number }} 周</strong>
              <span class="week-range">{{ week.range }}</span>
              <span class="week-range-compact" aria-hidden="true">{{ week.shortRange }}</span>
            </h4>
            <div v-for="day in week.days" :key="day.date" class="monthly-date-row" :class="{ active: activeDate === day.date }">
              <button type="button" :aria-current="activeDate === day.date ? 'date' : undefined" @click="scrollToDate(day.date)"><strong>{{ day.date.slice(5).replace('-', '/') }}</strong><span>{{ formatReportDate(day.date).slice(-2) }}</span><small>{{ day.entryCount }} 条</small></button>
            </div>
          </section>
        </nav>
        <p class="monthly-nav-hint">点击日期，快速定位</p>
      </aside>

      <div class="monthly-reading-column">
        <div ref="readerRef" class="monthly-reader" tabindex="0" aria-label="本月完整日报内容" @scroll.passive="updateActiveDate">
          <article v-for="day in searchDocument.groups" :key="day.date" :data-report-date="day.date" class="monthly-day">
            <header class="monthly-day-heading">
              <div class="monthly-date-stamp" aria-hidden="true"><strong>{{ day.date.slice(-2) }}</strong><span>{{ Number(day.date.slice(5, 7)) }} 月</span></div>
              <div class="monthly-day-title"><h4><ReportText :parts="day.title" :current="matchIndex" /></h4><p>{{ day.parentCategories.length }} 个分类<span>·</span>{{ day.entryCount }} 条内容</p></div>
              <div v-if="day.todoCount" class="monthly-day-progress" :class="{ complete: day.completedCount === day.todoCount }"><span><Check :size="13" />完成 {{ day.completedCount }} / {{ day.todoCount }}</span><div class="monthly-progress-track" aria-hidden="true"><i :style="{ width: `${day.completedCount / day.todoCount * 100}%` }"></i></div></div>
              <span v-else class="monthly-day-note"><FileText :size="13" />工作记录</span>
            </header>
            <section v-for="(parent, parentIndex) in day.parentCategories" :key="parent.name" class="monthly-category" :style="{ '--category-tone': ['var(--monthly-accent)', 'var(--monthly-violet)', 'var(--monthly-teal)'][parentIndex % 3] }">
              <h5><span class="monthly-category-index"><Folder :size="14" />{{ String(parentIndex + 1).padStart(2, '0') }}</span><ReportText :parts="parent.title" :current="matchIndex" /></h5>
              <div class="monthly-category-content">
                <section v-for="category in parent.categories" :key="category.key" class="monthly-subcategory">
                  <div v-if="category.name !== '常规' || category.meta?.stage" class="monthly-subcategory-heading">
                    <h6><ReportText :parts="category.title" :current="matchIndex" /></h6>
                    <button v-if="day.date !== today && category.name !== '常规'" type="button"
                            class="monthly-import-action monthly-import-category" :aria-disabled="importingItems || undefined"
                            title="引入整个子分类到今日日报"
                            :aria-label="`引入整组到今日日报 · ${day.date} · ${parent.name} / ${category.name}`"
                            @click="!importingItems && emit('importItems', { date: day.date, parent: parent.name, category: category.name })">
                      <FolderInput :size="14" aria-hidden="true" />引入整组
                    </button>
                  </div>
                  <div v-for="block in category.blocks" :key="block.id" class="monthly-entry" :class="{ 'todo-entry': block.block_type === 'todo', completed: block.block_type === 'todo' && block.completed, empty: !block.content }">
                    <span v-if="block.block_type === 'todo'" class="monthly-todo-state" :aria-label="block.completed ? '已完成' : '未完成'" :title="block.completed ? '已完成' : '未完成'"><Check v-if="block.completed" :size="12" /></span>
                    <span v-else class="monthly-text-dot" aria-hidden="true"></span>
                    <p><ReportText :parts="block.parts" :current="matchIndex" /></p>
                    <button v-if="day.date !== today && (block.content?.trim() || block.todo_time || block.completed)" type="button"
                            class="monthly-import-action monthly-import-entry" :aria-disabled="importingItems || undefined"
                            title="引入这条记录到今日日报"
                            :aria-label="`引入这条${block.block_type === 'todo' ? '待办' : '文本'}到今日日报 · ${block.content?.trim().slice(0, 45) || block.todo_time || '空待办'}`"
                            @click="!importingItems && emit('importItems', { date: day.date, parent: parent.name, category: category.name, blockId: block.id })">
                      <ArrowDownToLine :size="13" aria-hidden="true" />引入这条
                    </button>
                  </div>
                </section>
              </div>
            </section>
          </article>
          <p class="monthly-end">本月 {{ groups.length }} 天日报已全部展示</p>
        </div>
      </div>
    </div>

    <dialog ref="archiveDialogRef" class="monthly-archive-dialog" aria-labelledby="monthly-archive-title" aria-describedby="monthly-archive-description" @cancel.prevent="closeArchive" @click="$event.target === archiveDialogRef && closeArchive()" @close="archiveTriggerRef?.focus({ preventScroll: true })">
      <div class="archive-dialog-content">
        <header class="archive-dialog-heading"><div><h3 id="monthly-archive-title"><Copy :size="18" />复制到文档</h3><p id="monthly-archive-description">勾选需要归档的日期，复制后粘贴到钉钉文档。</p></div><button type="button" class="icon-button" :disabled="copying" aria-label="关闭日期选择" autofocus @click="closeArchive"><X :size="19" /></button></header>
        <div class="archive-dialog-scroll">
          <div class="archive-calendar-heading"><strong><Calendar :size="17" />{{ monthLabel }}</strong><button type="button" :disabled="copying" @click="toggleAll">{{ allSelected ? '取消全选' : '全选本月日报' }}</button></div>
          <div class="archive-calendar" aria-label="选择需要复制的日报日期">
            <span v-for="weekday in ['一', '二', '三', '四', '五', '六', '日']" :key="weekday" class="archive-weekday" aria-hidden="true">{{ weekday }}</span>
            <template v-for="(day, index) in calendarDays" :key="day?.date || `empty-${index}`">
              <span v-if="!day" class="archive-calendar-blank" aria-hidden="true"></span>
              <label v-else-if="day.hasReport" class="archive-calendar-day" :class="{ selected: selectedDates.includes(day.date), weekend: day.weekend }">
                <input v-model="selectedDates" type="checkbox" :value="day.date" :disabled="copying" :aria-label="`${day.date}，${dailyCounts.get(day.date)} 条内容`" />
                <strong>{{ day.day }}</strong><span>{{ dailyCounts.get(day.date) ? `${dailyCounts.get(day.date)} 条` : '空白日报' }}</span>
              </label>
              <span v-else class="archive-calendar-day unavailable" :aria-label="`${day.date}，无日报`" title="当天没有日报"><strong>{{ day.day }}</strong><span>无日报</span></span>
            </template>
          </div>
          <p class="archive-calendar-hint"><span></span>有日报的日期可选，灰色日期无日报</p>
          <p v-if="copyError" class="archive-copy-error" role="alert">{{ copyError }}</p>
        </div>
        <footer class="archive-dialog-footer"><div aria-live="polite"><strong>已选择 {{ selectedDates.length }} 天</strong><p>{{ selectedRangeLabel }}</p></div><button type="button" class="monthly-copy-button" :disabled="!selectedDates.length || copying" @click="copySelection"><Loader2 v-if="copying" :size="16" class="spinning" /><Copy v-else :size="16" />{{ copying ? '复制中…' : '复制所选日报' }}</button></footer>
      </div>
    </dialog>
  </section>
</template>

<style scoped>
.monthly-overview { --monthly-bg: #fff; --monthly-soft: #f8fafc; --monthly-text: #1e293b; --monthly-muted: var(--record-muted, #64748b); --monthly-border: var(--record-rule, #e2e8f0); --monthly-accent: var(--record-accent, #2563eb); --monthly-tint: #eff6ff; --monthly-violet: #7c3aed; --monthly-teal: #0f766e; --monthly-success: #15803d; --monthly-success-bg: #f0fdf4; position: relative; color: var(--monthly-text); display: flex; flex-direction: column; flex: 1; min-height: 0; min-width: 0; gap: 8px; }
html.dark .monthly-overview { --monthly-bg: var(--ma-dark-surface, #111827); --monthly-soft: var(--ma-dark-surface-soft, #0f172a); --monthly-text: var(--ma-dark-text, #e2e8f0); --monthly-muted: var(--record-muted, #a5b4c8); --monthly-border: var(--record-rule, var(--ma-dark-border, #334155)); --monthly-accent: var(--record-accent, #93c5fd); --monthly-tint: #172c4c; --monthly-violet: #c4b5fd; --monthly-teal: #5eead4; --monthly-success: #86efac; --monthly-success-bg: #112c27; }
.monthly-overview button, .monthly-overview select { cursor: pointer; }
.monthly-overview button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px; padding: 5px 10px; border: 1px solid var(--monthly-border); border-radius: 8px; background: var(--monthly-bg); font-size: 12px; font-weight: 600; white-space: nowrap; transition: background-color .15s, border-color .15s; }
.monthly-overview button:hover:not(:disabled) { background: var(--monthly-tint); color: var(--monthly-accent); }
.monthly-overview button:disabled { opacity: .5; cursor: not-allowed; }
.monthly-overview :is(button, select, input, [tabindex]):focus-visible { outline: 2px solid var(--monthly-accent); outline-offset: 3px; }
.monthly-overview input[type=checkbox] { width: 15px; height: 15px; accent-color: #2563eb; cursor: pointer; flex-shrink: 0; }
.monthly-toolbar, .monthly-period-controls, .monthly-controls, .monthly-nav-heading, .monthly-day-heading { display: flex; align-items: center; }
.monthly-toolbar { justify-content: space-between; gap: 8px 14px; flex-wrap: wrap; flex-shrink: 0; }
.monthly-period-controls { gap: 8px; min-width: 0; }
.monthly-period-icon { color: var(--monthly-accent); flex-shrink: 0; }
.monthly-controls { gap: 6px; }
.monthly-overview select { min-height: 36px; border: 1px solid var(--monthly-border); border-radius: 8px; padding: 4px 8px; color: var(--monthly-text); background: var(--monthly-bg); font-size: 12px; max-width: 100%; }
.monthly-inline-summary { font-size: 12px; color: var(--monthly-muted); white-space: nowrap; }
.monthly-overview kbd { color: var(--monthly-muted); font-size: 10px; }
.monthly-overview .monthly-copy-button { color: #fff; background: #2563eb; border-color: #2563eb; }
.monthly-overview .monthly-copy-button:hover:not(:disabled) { background: #1d4ed8; color: #fff; }
.monthly-body { display: flex; gap: 10px; flex: 1; min-height: 0; }
.monthly-sidebar { display: flex; flex-direction: column; width: 164px; flex-shrink: 0; background: var(--doc-fluid-panel, var(--monthly-bg)); border: 1px solid var(--monthly-border); border-radius: 12px; min-height: 0; overflow: hidden; }
.monthly-nav-heading { gap: 7px; padding: 10px 12px; border-bottom: 1px solid var(--monthly-border); font-size: 12px; }
.monthly-nav-heading svg { color: var(--monthly-accent); }
.monthly-nav-heading span { margin-left: auto; color: var(--monthly-muted); font-size: 11px; }
.monthly-date-list { overflow-y: auto; overscroll-behavior: contain; min-height: 0; padding: 5px; flex: 1; }
.monthly-nav-week + .monthly-nav-week { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--monthly-border); }
.monthly-week-heading { display: flex; align-items: center; justify-content: space-between; gap: 4px; padding: 6px; margin-bottom: 3px; border-radius: 6px; background: var(--monthly-soft); color: var(--monthly-muted); font-size: 10px; line-height: 1.5; font-variant-numeric: tabular-nums; }
.monthly-week-heading strong { font-weight: 600; white-space: nowrap; }
.monthly-week-heading.current strong { color: var(--monthly-accent); }
.week-range { white-space: nowrap; }
.week-range-compact { display: none; }
.monthly-date-row { border-radius: 8px; margin-block: 2px; }
.monthly-date-row.active { background: var(--monthly-tint); color: var(--monthly-accent); box-shadow: inset 3px 0 var(--monthly-accent); }
.monthly-date-row button { width: 100%; justify-content: flex-start; padding-inline: 10px; min-height: 36px; border: 0; background: transparent; gap: 8px; font-variant-numeric: tabular-nums; }
.monthly-date-row button span { font-size: 12px; font-weight: 400; }
.monthly-date-row small { margin-left: auto; font-size: 12px; color: var(--monthly-muted); font-weight: 400; }
.monthly-nav-hint { border-top: 1px solid var(--monthly-border); padding: 9px; text-align: center; font-size: 11px; color: var(--monthly-muted); }
.monthly-reading-column { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
.monthly-reader { overflow-y: auto; overscroll-behavior: contain; min-height: 0; padding: 0 5px 0 0; flex: 1; scroll-padding-block: 12px; }
.monthly-day { border: 1px solid var(--monthly-border); border-radius: 12px; background: var(--doc-fluid-content, var(--monthly-bg)); overflow: hidden; margin-bottom: 10px; scroll-margin-top: 12px; }
.monthly-day-heading { position: relative; gap: 12px; padding: 10px 14px; border-bottom: 1px solid var(--monthly-border); background: var(--doc-fluid-inset, linear-gradient(110deg, var(--monthly-tint), var(--monthly-bg) 72%)); }
.monthly-date-stamp { display: flex; align-items: baseline; justify-content: center; flex-direction: column; width: 42px; flex-shrink: 0; color: var(--monthly-accent); line-height: 1; }
.monthly-date-stamp strong { font-size: 27px; font-weight: 800; letter-spacing: -1px; font-variant-numeric: tabular-nums; }
.monthly-date-stamp span { font-size: 10px; margin-top: 4px; letter-spacing: 1px; }
.monthly-day-title { min-width: 0; flex: 1; }
.monthly-day-title h4 { font-size: 15px; font-weight: 700; color: var(--record-title); line-height: 1.6; }
.monthly-day-title p { font-size: 12px; color: var(--monthly-muted); margin-top: 3px; }
.monthly-day-title p > span { margin-inline: 7px; }
.monthly-day-progress { width: 92px; flex-shrink: 0; color: var(--monthly-muted); font-size: 11px; }
.monthly-day-progress > span, .monthly-day-note { display: flex; align-items: center; gap: 4px; }
.monthly-day-progress.complete { color: var(--monthly-success); }
.monthly-progress-track { height: 3px; border-radius: 3px; overflow: hidden; background: var(--monthly-border); margin-top: 7px; }
.monthly-progress-track i { display: block; height: 100%; border-radius: inherit; background: var(--monthly-accent); }
.complete .monthly-progress-track i { background: var(--monthly-success); }
.monthly-day-note { font-size: 11px; color: var(--monthly-muted); }
.monthly-category { display: grid; grid-template-columns: 142px minmax(0, 1fr); }
.monthly-category + .monthly-category { border-top: 1px solid var(--monthly-border); }
.monthly-category h5 { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; position: relative; padding: 10px 10px 10px 14px; font-size: 15px; font-weight: 700; overflow-wrap: anywhere; line-height: 1.7; background: var(--doc-fluid-inset, var(--monthly-soft)); border-right: 1px solid var(--monthly-border); }
.monthly-category h5::before { content: ""; position: absolute; left: 0; top: 10px; height: 22px; width: 3px; border-radius: 0 3px 3px 0; background: var(--category-tone); }
.monthly-category-index { display: inline-flex; align-items: center; gap: 6px; color: var(--category-tone); font-size: 10px; font-weight: 600; letter-spacing: 1px; }
.monthly-category-content { min-width: 0; padding: 8px 12px; }
.monthly-subcategory + .monthly-subcategory { margin-top: 8px; }
.monthly-subcategory-heading {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 2px 8px;
  margin-bottom: 4px;
  border-inline-start: 3px solid var(--category-tone);
  border-radius: 5px;
  background: linear-gradient(90deg, color-mix(in srgb, var(--category-tone) 10%, transparent), transparent);
}
.monthly-subcategory h6 { flex: 1; min-width: 0; color: var(--record-title); font-size: 14px; font-weight: 650; overflow-wrap: anywhere; }
.monthly-overview .monthly-import-action {
  flex-shrink: 0;
  gap: 4px;
  min-height: 26px;
  padding: 2px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: color-mix(in srgb, var(--monthly-muted) 72%, var(--monthly-text));
}
.monthly-overview .monthly-import-category { color: var(--monthly-accent); }
.monthly-overview .monthly-import-action[aria-disabled="true"] { opacity: .5; cursor: wait; background: transparent; }
.monthly-entry { display: flex; align-items: flex-start; gap: 7px; padding: 4px 6px; }
.monthly-entry + .monthly-entry { border-top: 1px solid var(--monthly-border); }
.monthly-entry.completed { color: var(--monthly-muted); }
.monthly-entry p { flex: 1; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; line-height: 1.8; min-width: 0; }
.monthly-entry.empty { color: var(--monthly-muted); font-style: italic; }
.monthly-todo-state { flex-shrink: 0; display: grid; place-items: center; width: 15px; height: 15px; border: 1px solid var(--monthly-muted); border-radius: 4px; margin-top: 5px; }
.completed .monthly-todo-state { color: var(--monthly-success); border-color: var(--monthly-success); }
.monthly-text-dot { flex-shrink: 0; width: 4px; height: 4px; margin: 10px 5px 0; border-radius: 50%; background: var(--monthly-muted); }
.monthly-end { text-align: center; color: var(--monthly-muted); font-size: 12px; padding: 4px 0 12px; }
.monthly-state { display: flex; flex: 1; min-height: 180px; flex-direction: column; align-items: center; justify-content: center; gap: 12px; color: var(--monthly-muted); font-size: 13px; border: 1px dashed var(--monthly-border); border-radius: 14px; }
.monthly-search { display: flex; align-items: center; gap: 6px; padding: 7px 10px; background: var(--monthly-bg); border: 1px solid var(--monthly-border); border-radius: 12px; box-shadow: 0 4px 18px #0f172a1a; width: min(100%, 500px); position: absolute; right: 0; top: 42px; z-index: 12; }
.monthly-search > svg { flex-shrink: 0; color: var(--monthly-muted); }
.monthly-search input { min-width: 0; width: 100%; flex: 1; background: transparent; color: var(--monthly-text); border: 0; font-size: 13px; padding: 5px; }
.monthly-search .match-count { font-size: 12px; color: var(--monthly-muted); white-space: nowrap; }
.monthly-overview .icon-button { width: 34px; padding: 4px; flex-shrink: 0; }
.monthly-reader :deep(mark) { color: #713f12; background: #fef08a; border-radius: 2px; }
.monthly-reader :deep(mark.current) { background: #fb923c; color: #431407; outline: 2px solid #ea580c; outline-offset: 1px; }
html.dark .monthly-reader :deep(mark) { color: #fde68a; background: #443316; }
html.dark .monthly-reader :deep(mark.current) { color: #ffedd5; background: #7c3416; outline-color: #fdba74; }
.monthly-archive-dialog { width: min(540px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); margin: auto; padding: 0; border: 1px solid var(--monthly-border); border-radius: 20px; color: var(--monthly-text); background: var(--monthly-bg); box-shadow: 0 24px 80px #02061740; overflow: hidden; }
.monthly-archive-dialog::backdrop { background: #0f172a70; backdrop-filter: blur(3px); }
.archive-dialog-content { display: flex; flex-direction: column; max-height: calc(100dvh - 26px); }
.archive-dialog-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 20px 22px 16px; border-bottom: 1px solid var(--monthly-border); flex-shrink: 0; }
.archive-dialog-heading h3 { display: flex; align-items: center; gap: 8px; font-size: 17px; font-weight: 800; }
.archive-dialog-heading h3 svg { color: var(--monthly-accent); }
.archive-dialog-heading p { margin-top: 6px; color: var(--monthly-muted); font-size: 12px; line-height: 1.7; }
.archive-dialog-scroll { min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 14px 22px; }
.archive-calendar-heading { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
.archive-calendar-heading strong { display: inline-flex; align-items: center; gap: 7px; font-size: 14px; }
.archive-calendar-heading strong svg { color: var(--monthly-accent); }
.archive-calendar { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
.archive-weekday { text-align: center; padding: 2px 0 6px; color: var(--monthly-muted); font-size: 11px; }
.archive-calendar-day { display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 5px; position: relative; min-height: 60px; padding: 7px 8px; border: 1px solid var(--monthly-border); border-radius: 10px; background: var(--monthly-soft); cursor: pointer; }
.archive-calendar-day strong { font-size: 16px; line-height: 1; font-weight: 700; font-variant-numeric: tabular-nums; }
.archive-calendar-day > span { font-size: 10px; color: var(--monthly-muted); white-space: nowrap; }
.archive-calendar-day input { position: absolute; top: 6px; right: 5px; }
.archive-calendar-day:hover:not(.unavailable), .archive-calendar-day.selected { border-color: var(--monthly-accent); background: var(--monthly-tint); color: var(--monthly-accent); }
.archive-calendar-day:focus-within { outline: 2px solid var(--monthly-accent); outline-offset: 2px; }
.archive-calendar-day.selected > span { color: var(--monthly-accent); }
.archive-calendar-day.unavailable { border-color: transparent; background: transparent; color: var(--monthly-muted); cursor: default; opacity: .55; }
.archive-calendar-hint { display: flex; align-items: center; gap: 6px; color: var(--monthly-muted); font-size: 11px; margin-top: 12px; }
.archive-calendar-hint > span { width: 7px; height: 7px; border-radius: 2px; background: var(--monthly-accent); }
.archive-copy-error { margin-top: 10px; padding: 9px 11px; border: 1px solid #fca5a5; border-radius: 8px; color: #b91c1c; background: #fff1f2; font-size: 12px; line-height: 1.6; }
html.dark .archive-copy-error { color: #fecaca; background: #451a22; border-color: #9f3541; }
.archive-dialog-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 22px; background: var(--monthly-soft); border-top: 1px solid var(--monthly-border); flex-shrink: 0; }
.archive-dialog-footer strong { font-size: 13px; }
.archive-dialog-footer p { color: var(--monthly-muted); font-size: 11px; margin-top: 4px; line-height: 1.6; }
.spinning { animation: monthly-spin 1s linear infinite; }
@keyframes monthly-spin { to { transform: rotate(360deg); } }
@media (max-width: 1100px) { .monthly-inline-summary { display: none; } }
@media (max-width: 1023px) {
  .monthly-overview { flex: none; overflow: visible; }
  .monthly-body { align-items: flex-start; }
  .monthly-sidebar { position: sticky; top: 66px; max-height: calc(100dvh - 84px); }
  .monthly-reader { overflow: visible; padding-right: 0; }
  .monthly-day { scroll-margin-top: 72px; }
  .monthly-reader :deep(mark) { scroll-margin-block: 120px; }
  .monthly-search { position: fixed; top: calc(60px + env(safe-area-inset-top)); right: 12px; max-width: calc(100vw - 24px); }
}
@media (max-width: 760px) {
  .monthly-toolbar { gap: 6px; }
  .monthly-period-icon { display: none; }
  .monthly-period-controls { flex: 1; }
  .month-picker { min-width: 0; }
  .month-picker select { width: 100%; }
  .monthly-controls { margin-left: auto; gap: 5px; }
  .monthly-overview button, .monthly-overview select { min-height: 44px; }
  .monthly-find-button kbd { display: none; }
  .monthly-overview .icon-button, .monthly-find-button { width: 44px; padding-inline: 4px; }
  .monthly-body { gap: 8px; }
  .monthly-sidebar { width: 70px; border-radius: 11px; }
  .monthly-nav-heading { padding: 12px 0; justify-content: center; font-size: 11px; }
  .monthly-nav-heading svg, .monthly-nav-heading span, .monthly-nav-hint, .monthly-date-row button > span, .monthly-date-row small { display: none; }
  .monthly-date-list { padding: 3px; }
  .monthly-nav-week + .monthly-nav-week { margin-top: 5px; padding-top: 5px; }
  .monthly-week-heading { flex-direction: column; gap: 0; padding: 4px 2px; }
  .week-range { display: none; }
  .week-range-compact { display: inline; font-size: 9px; }
  .monthly-date-row button { padding-inline: 3px; justify-content: center; font-size: 11px; gap: 0; }
  .monthly-day { border-radius: 11px; margin-bottom: 10px; }
  .monthly-day-heading { padding: 10px; gap: 8px; flex-wrap: wrap; }
  .monthly-date-stamp { width: 30px; }
  .monthly-date-stamp strong { font-size: 22px; }
  .monthly-date-stamp span { font-size: 9px; }
  .monthly-day-title h4 { font-size: 12px; }
  .monthly-day-title p { font-size: 10px; }
  .monthly-day-progress { width: auto; margin-left: auto; font-size: 10px; }
  .monthly-day-progress .monthly-progress-track, .monthly-day-note { display: none; }
  .monthly-category { grid-template-columns: minmax(0, 1fr); }
  .monthly-category h5 { flex-direction: row; align-items: baseline; gap: 8px; padding: 7px 10px; border-right: 0; border-bottom: 1px solid var(--monthly-border); font-size: 12px; }
  .monthly-category h5::before { top: 8px; height: 18px; }
  .monthly-category-index { flex-shrink: 0; }
  .monthly-category-index svg { display: none; }
  .monthly-category-content { padding: 8px; }
  .monthly-overview .monthly-import-action { min-height: 44px; }
  .monthly-entry { gap: 6px; padding-inline: 2px; }
  .monthly-subcategory-heading { padding-inline: 6px 0; flex-wrap: wrap; }
  .monthly-subcategory h6 { flex-basis: 88px; font-size: 13px; }
  .monthly-entry p { font-size: 13px; }
  .monthly-search { gap: 3px; padding: 5px; }
  .monthly-search > svg { display: none; }
  .monthly-search .icon-button { width: 36px; }
}
@media (max-width: 420px) {
  .monthly-day-heading { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 8px; }
  .monthly-date-stamp { grid-row: 1 / span 2; }
  .monthly-day-progress { grid-column: 2; margin-left: 0; }
  .monthly-period-controls { width: 100%; flex-basis: 100%; }
  .month-picker { flex: 1; }
  .monthly-controls { width: 100%; }
  .monthly-controls .monthly-copy-button { margin-left: auto; }
  .archive-dialog-heading { padding: 14px; }
  .archive-dialog-scroll { padding: 12px; }
  .archive-dialog-heading h3 { font-size: 16px; }
  .archive-calendar { gap: 4px; }
  .archive-calendar-day { padding: 6px 4px; min-height: 58px; border-radius: 7px; gap: 7px; }
  .archive-calendar-day strong { font-size: 14px; margin-top: 6px; }
  .archive-calendar-day input { width: 12px !important; height: 12px !important; top: 4px; right: 3px; }
  .archive-calendar-day > span { font-size: 9px; }
  .archive-dialog-footer { padding: 12px; flex-wrap: wrap; }
  .archive-dialog-footer .monthly-copy-button { width: 100%; }
}
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .monthly-overview { flex: 1; min-height: 0; overflow: hidden; }
  .monthly-toolbar { flex-shrink: 0; }
  .monthly-body { align-items: stretch; overflow: hidden; }
  .monthly-sidebar { position: static; max-height: 100%; }
  .monthly-reader { overflow-y: auto; scroll-padding-block: 12px; }
  .monthly-state { min-height: 0; overflow-y: auto; }
  .monthly-search { top: calc(var(--mobile-visible-top, 0px) + 76px + env(safe-area-inset-top)); }
  :global(.is-short-visible-workbench .monthly-search) { top: calc(var(--mobile-visible-top, 0px) + 8px); }
  .monthly-search input, .monthly-overview select { font-size: 16px; }
  .monthly-archive-dialog {
    position: fixed; top: calc(var(--mobile-visible-top, 0px) + 12px); bottom: auto;
    margin-block: 0; max-height: calc(var(--mobile-visible-height, 100dvh) - 24px);
  }
  .archive-dialog-content { max-height: calc(var(--mobile-visible-height, 100dvh) - 26px); }
  :global(.is-short-visible-workbench .archive-dialog-content) { display: block; overflow-y: auto; }
  :global(.is-short-visible-workbench .archive-dialog-scroll) { overflow: visible; }
}
@media (prefers-reduced-motion: reduce) { .spinning { animation: none; } .monthly-overview button { transition: none; } }
</style>
