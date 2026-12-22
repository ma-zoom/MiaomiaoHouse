<script setup>
import { computed, nextTick, ref, watch } from "vue";
import { Check, Loader2, Search, X } from "@lucide/vue";
import { searchCities } from "../api/client.js";

const props = defineProps({
  sessionToken: String,
  city: { type: Object, required: true },
  mobile: Boolean,
  night: Boolean
});
const emit = defineEmits(["select", "close"]);
const input = ref(null);
const panel = ref(null);
const query = ref("");
const results = ref([]);
const status = ref("idle");
const active = ref(-1);
const expanded = ref(false);
const position = ref({});
const visible = computed(() => expanded.value && !!query.value.trim());

function focus() {
  input.value?.focus({ preventScroll: true });
}
function clear() {
  query.value = "";
  expanded.value = false;
}
defineExpose({ focus, clear });

function isCurrent(city) {
  return props.city.name === city.name && props.city.latitude === city.latitude && props.city.longitude === city.longitude;
}

function region(city) {
  return [city.admin1 || city.admin2, city.country].filter(Boolean).join(" · ");
}

function select(city) {
  emit("select", { ...city, admin1: city.admin1 || city.admin2 || "" });
}

const retry = ref(0);
watch([query, () => props.sessionToken, retry], ([text, token], _, onCleanup) => {
  const term = text.trim();
  results.value = [];
  active.value = -1;
  expanded.value = !!term;
  status.value = term ? "loading" : "idle";
  if (!term) return;

  // 清空、换词或卸载后，迟到的请求不能再改变候选列表。
  let stale = false;
  const timer = setTimeout(async () => {
    try {
      const data = await searchCities(token, term);
      if (stale) return;
      results.value = data?.results || [];
      status.value = "ready";
    } catch {
      if (!stale) status.value = "failed";
    }
  }, 400);
  onCleanup(() => {
    stale = true;
    clearTimeout(timer);
  });
});

function retrySearch() {
  focus();
  retry.value++;
}

function onKeydown(event) {
  if (event.isComposing) return;
  const { key } = event;
  if (key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    if (props.mobile && !query.value) emit("close");
    else clear();
    return;
  }
  if (!query.value.trim()) return;
  if (key === "Enter" && visible.value) {
    event.preventDefault();
    if (status.value === "failed") retrySearch();
    else if (results.value[active.value]) select(results.value[active.value]);
    return;
  }
  if (key !== "ArrowDown" && key !== "ArrowUp") return;
  event.preventDefault();
  expanded.value = true;
  const count = results.value.length;
  if (!count) return;
  if (key === "ArrowDown") active.value = (active.value + 1) % count;
  else active.value = active.value <= 0 ? count - 1 : active.value - 1;
  // 只滚动候选列表，避免方向键带动天气页。
  nextTick(() => {
    const list = panel.value;
    const row = list?.querySelector(".is-active");
    if (!row) return;
    const top = row.offsetTop;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = top + row.offsetHeight - list.clientHeight;
    }
  });
}

// 桌面浮层挂在 body 上，锚定搜索框右侧。手机端直接使用城市选择对话框。
watch(visible, (open, _, onCleanup) => {
  if (!open || props.mobile) return;
  const field = input.value;
  function align(event) {
    if (event?.target === panel.value) return;
    const rect = field.getBoundingClientRect();
    if (rect.bottom <= 0 || rect.top >= window.innerHeight) {
      expanded.value = false;
      return;
    }
    position.value = {
      top: rect.bottom + 6 + "px",
      right: Math.max(12, document.documentElement.clientWidth - rect.right) + "px",
      width: Math.max(320, rect.width) + "px",
      maxHeight: Math.min(344, window.innerHeight - rect.bottom - 18) + "px"
    };
  }
  function dismiss(event) {
    if (field.parentElement.contains(event.target) || panel.value?.contains(event.target)) return;
    expanded.value = false;
    active.value = -1;
  }
  align();
  const observer = new ResizeObserver(() => align());
  observer.observe(field);
  window.addEventListener("resize", align);
  window.addEventListener("scroll", align, true);
  document.addEventListener("pointerdown", dismiss, true);
  document.addEventListener("focusin", dismiss, true);
  onCleanup(() => {
    observer.disconnect();
    window.removeEventListener("resize", align);
    window.removeEventListener("scroll", align, true);
    document.removeEventListener("pointerdown", dismiss, true);
    document.removeEventListener("focusin", dismiss, true);
  });
});
</script>

<template>
  <div id="weather-city-search-panel" class="weather-search" :class="{ 'has-query': visible, 'is-mobile': mobile }">
    <Search :size="15" aria-hidden="true" />
    <input
      id="weather-city-search"
      ref="input"
      v-model="query"
      class="weather-search-input"
      type="text"
      role="combobox"
      autocomplete="off"
      placeholder="城市名或拼音"
      aria-label="搜索国内城市，可输入城市名或拼音"
      aria-autocomplete="list"
      :aria-expanded="visible && results.length > 0"
      :aria-controls="visible && results.length ? 'weather-city-results' : undefined"
      :aria-activedescendant="visible && active >= 0 ? 'weather-city-' + active : undefined"
      @focus="expanded = true"
      @click="expanded = true"
      @keydown="onKeydown"
    />
    <button v-if="query" type="button" class="weather-search-clear" aria-label="清除城市搜索内容" @click="clear(); focus()">
      <X :size="16" aria-hidden="true" />
    </button>
    <Teleport to="body" :disabled="mobile">
      <div
        v-if="visible"
        ref="panel"
        class="weather-city-popover weather-control-surface"
        :class="{ 'is-floating': !mobile, 'weather-local-night': !mobile && night }"
        :style="mobile ? undefined : position"
      >
        <ul v-if="results.length" id="weather-city-results" role="listbox" aria-label="城市搜索结果">
          <li
            v-for="(item, index) in results"
            :id="'weather-city-' + index"
            :key="index"
            class="weather-search-result"
            :class="{ 'is-active': index === active }"
            role="option"
            :aria-selected="isCurrent(item)"
            @mousedown.prevent
            @click="select(item)"
          >
            <span class="weather-result-place"><strong>{{ item.name }}</strong>{{ region(item) }}</span>
            <span>纬度 {{ item.latitude.toFixed(2) }}　经度 {{ item.longitude.toFixed(2) }}</span>
            <Check v-if="isCurrent(item)" :size="16" aria-hidden="true" />
          </li>
        </ul>
        <div v-else class="weather-search-status" role="status">
          <template v-if="status === 'loading'"><Loader2 :size="16" class="animate-spin" aria-hidden="true" />正在搜索城市…</template>
          <template v-else-if="status === 'failed'">
            搜索失败，请稍后重试
            <button type="button" class="weather-control" @click="retrySearch">重试</button>
          </template>
          <template v-else>未找到相关城市，请试试其他城市名或拼音</template>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.weather-search {
  position: relative;
  min-width: 0;
  color: var(--weather-control-muted);
}
.weather-search > svg {
  position: absolute;
  inset: 0 auto 0 11px;
  margin-block: auto;
  pointer-events: none;
}
.weather-search-input {
  width: 100%;
  height: 34px;
  padding: 0 34px 0 33px;
  border: 1px solid var(--weather-control-border);
  border-radius: var(--weather-control-radius);
  background: var(--weather-control-bg);
  color: var(--weather-control-text);
  font: inherit;
  font-size: 13px;
}
.weather-search-input::placeholder { color: var(--weather-control-muted); }
.weather-search-input:focus, .weather-search-clear:focus-visible {
  outline: 2px solid var(--weather-control-focus);
  outline-offset: 1px;
}
.weather-search-clear {
  position: absolute;
  inset: 0 0 auto auto;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: var(--weather-control-radius);
  cursor: pointer;
}
.weather-search-clear:hover { color: var(--weather-control-primary); }
.weather-city-popover {
  position: relative;
  overflow-y: auto;
  overscroll-behavior: contain;
  color: var(--weather-control-muted);
  font-size: 12px;
  line-height: 18px;
}
.weather-city-popover.is-floating {
  position: fixed;
  z-index: 60;
  padding: 5px;
  border: 1px solid var(--weather-control-border);
  border-radius: 13px;
  background: var(--weather-control-bg);
  box-shadow: 0 12px 32px rgb(15 23 42 / .18);
}
.weather-search-result {
  display: grid;
  align-items: center;
  grid-template-columns: minmax(0, 1fr) auto;
  padding: 7px 10px;
  border-radius: 8px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.weather-search-result > span { grid-column: 1; }
.weather-search-result > svg { grid-column: 2; grid-row: 1 / 3; color: var(--weather-control-primary); }
.weather-result-place { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 8px; }
.weather-result-place strong { color: var(--weather-control-text); font-size: 14px; line-height: 21px; }
.weather-search-result[aria-selected="true"] { background: var(--weather-control-selected-bg); }
.weather-search-result[aria-selected="true"] strong { color: var(--weather-control-selected-text); }
@media (hover: hover) {
  .weather-search-result:hover { background: var(--weather-control-hover); }
}
.weather-search-result.is-active { outline: 2px solid var(--weather-control-focus); outline-offset: -2px; }
.weather-search-status {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 64px;
  padding: 8px;
  text-align: center;
  font-size: 13px;
}
.is-mobile .weather-search-input { height: 44px; padding-right: 44px; font-size: 16px; }
.is-mobile .weather-search-clear { width: 44px; height: 44px; }
.is-mobile .weather-city-popover {
  margin-top: 12px;
  max-height: min(318px, max(88px, var(--weather-picker-viewport, 100dvh) - 170px));
}
.is-mobile .weather-search-status { min-height: 96px; }
</style>
