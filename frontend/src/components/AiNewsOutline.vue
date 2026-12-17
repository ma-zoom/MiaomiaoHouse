<script setup>
import { computed, h, onMounted, ref, watch } from "vue";
import { FileText, Search, X } from "@lucide/vue";
import { countNews, filterNewsOutline, newsAnchor } from "../utils/aiNewsNavigation.js";

const props = defineProps({
  groups: { type: Array, required: true },
  activeId: { type: String, default: "" },
  byDate: Boolean,
  popup: Boolean
});
const emit = defineEmits(["jump", "close"]);
const query = defineModel({ type: String, default: "" });
const list = ref(null);
const search = ref(null);
const visibleGroups = computed(() => filterNewsOutline(props.groups, query.value));
const visibleCount = computed(() => countNews(visibleGroups.value));

function MatchText({ text }) {
  const term = query.value.trim();
  const index = term ? text.toLowerCase().indexOf(term.toLowerCase()) : -1;
  if (index < 0) return text;
  const end = index + term.length;
  return [text.slice(0, index), h("mark", text.slice(index, end)), text.slice(end)];
}

function clearSearch() {
  query.value = "";
  search.value?.focus({ preventScroll: true });
}

function handleEscape(event) {
  if (!query.value) return;
  event.preventDefault();
  clearSearch();
}

// 仅滚动导读自身。scrollIntoView 还可能带动外层阅读区域。
function revealCurrent() {
  const panel = list.value;
  const row = panel?.querySelector('[aria-current="location"]');
  if (!row || !panel.clientHeight) return;
  const bounds = panel.getBoundingClientRect();
  const target = row.getBoundingClientRect();
  const heading = row.closest("section").querySelector("h3").offsetHeight;
  if (target.top < bounds.top + heading) panel.scrollTop += target.top - bounds.top - heading;
  else if (target.bottom > bounds.bottom) panel.scrollTop += target.bottom - bounds.bottom;
}

watch(query, (value) => {
  if (list.value) list.value.scrollTop = 0;
  if (!value.trim()) revealCurrent();
}, { flush: "post" });
watch(() => props.activeId, revealCurrent, { flush: "post" });
onMounted(() => requestAnimationFrame(revealCurrent));
</script>

<template>
  <div class="news-outline" :class="{ 'is-popup': popup }">
    <header>
      <FileText :size="16" aria-hidden="true" />
      <h2>{{ byDate ? "搜索结果" : "导读大纲" }}</h2>
      <span aria-live="polite">{{ visibleGroups.length }} {{ byDate ? "期" : "类" }} · {{ visibleCount }} 条</span>
      <button v-if="popup" type="button" aria-label="关闭导读" @click="emit('close')"><X :size="18" /></button>
    </header>
    <div class="outline-search">
      <Search :size="15" aria-hidden="true" />
      <input ref="search" v-model="query" type="text" :placeholder="byDate ? '筛选日期、标题或编号' : '搜索分类、标题或编号'"
        :aria-label="popup ? '搜索导读大纲' : '搜索右侧导读大纲'" autocomplete="off"
        @keydown.esc="handleEscape" />
      <button v-if="query" type="button" aria-label="清除导读搜索" @click="clearSearch"><X :size="16" /></button>
    </div>
    <div ref="list" class="outline-list">
      <section v-for="group in visibleGroups" :key="group.name">
        <h3>
          <button type="button" class="outline-category"
            @click="emit('jump', byDate ? newsAnchor(group.items[0]) : 'cat-' + group.name)">
            <span><MatchText :text="group.name" /></span>
            <span>{{ group.items.length }} 条</span>
          </button>
        </h3>
        <nav :aria-label="group.name">
          <button v-for="item in group.items" :key="item.id" type="button" class="outline-item"
            :aria-current="activeId === newsAnchor(item) ? 'location' : undefined"
            :title="item.title" @click="emit('jump', newsAnchor(item))">
            <span class="outline-number"><MatchText :text="item.id" /></span>
            <span class="outline-title"><MatchText :text="item.title" /></span>
          </button>
        </nav>
      </section>
      <p v-if="!visibleCount" role="status">{{ query.trim() ? "未找到匹配导读" : "暂无匹配快讯" }}</p>
    </div>
  </div>
</template>

<style scoped>
.news-outline {
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 1;
  color: var(--news-ink);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
header, .outline-search, button { display: flex; align-items: center; gap: 7px; }
header { min-height: 30px; margin-bottom: 8px; color: var(--news-accent); }
h2, h3 { margin: 0; font-weight: 750; }
h2 { color: var(--news-ink); font-size: 15px; }
header > span { margin-left: auto; font-size: 12px; color: var(--news-muted); }
button {
  border: 0;
  padding: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  border-radius: 8px;
}
header button, .outline-search button { width: 36px; height: 36px; justify-content: center; }
button:focus-visible { outline: 2px solid var(--news-accent); outline-offset: -2px; }
.outline-search {
  margin-bottom: 10px;
  border: 1px solid var(--news-line);
  border-radius: 10px;
  padding-left: 10px;
  background: var(--news-base);
  color: var(--news-muted);
}
.outline-search:focus-within { border-color: var(--news-accent); }
.outline-search input {
  min-width: 0;
  flex: 1;
  height: 36px;
  border: none;
  outline: none;
  background: transparent;
  font: inherit;
  color: var(--news-ink);
}
.outline-search input::placeholder { color: var(--news-muted); }
.outline-list {
  min-height: 0;
  flex: 1;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--news-line) transparent;
  padding-right: 3px;
  scroll-padding-top: 36px;
}
.outline-list p { padding: 24px 0; text-align: center; color: var(--news-muted); }
section + section { margin-top: 8px; }
h3 { position: sticky; top: 0; background: var(--news-base); z-index: 1; }
.outline-category {
  min-height: 30px;
  width: 100%;
  padding: 4px 9px;
  background: var(--news-tint);
  color: var(--news-accent);
  overflow-wrap: anywhere;
}
.outline-category::before { content: ""; flex: none; width: 3px; height: 13px; border-radius: 3px; background: currentColor; }
.outline-category span:last-child { flex: none; margin-left: auto; font-size: 12px; font-weight: 600; }
.outline-item {
  width: 100%;
  min-height: 27px;
  padding: 3px 8px;
  line-height: 1.45;
  align-items: baseline;
}
.outline-title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.outline-number { flex: none; min-width: 3ch; color: var(--news-muted); font-size: 11px; }
button:hover { color: var(--news-accent); background: var(--news-soft); }
.outline-item[aria-current] {
  color: var(--news-accent);
  font-weight: 700;
  background: var(--news-soft);
  box-shadow: inset 3px 0 var(--news-accent);
}
.outline-item[aria-current] .outline-number { color: inherit; }
.news-outline :deep(mark) { color: inherit; background: #eab30845; border-radius: 2px; }
@media (max-width: 1200px) {
  .outline-item { font-size: 12px; padding-inline: 6px; }
}
.is-popup { font-size: 14px; }
.is-popup .outline-item { font-size: inherit; }
.is-popup button, .is-popup input { min-height: 44px; }
.is-popup header button, .is-popup .outline-search button { width: 44px; }
.is-popup input { font-size: 16px; }
.is-popup .outline-list { scroll-padding-top: 46px; }
@media (pointer: coarse) {
  .outline-item, .outline-category { min-height: 44px; }
}
</style>
