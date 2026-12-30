<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { ArrowDown, ArrowUp, ChevronRight, Newspaper, RefreshCw } from "@lucide/vue";
import { getDailyNews } from "../api/client.js";
import { dismissAppToast, showAppToast } from "../utils/appToast.js";
import { boards, newsStatus, newsTime, unavailableSources } from "../utils/dailyNews.js";
import { shanghaiToday } from "../utils/calendarDates.js";
import AiNewsView from "./AiNewsView.vue";
import DailyBoard from "./DailyBoard.vue";
import "../styles/dailyNews.css";

const props = defineProps({
  sessionToken: { type: String, required: true },
  storageScope: { type: String, required: true }
});

const sections = [
  { key: "news", label: "今日要闻" },
  { key: "ranks", label: "热榜" },
  { key: "ai", label: "AI 早报" }
];
const section = ref("news");
const selectedBoard = ref(boards[0].key);
const visitedAi = ref(false);
const root = ref(null);
const feedPane = ref(null);
const width = ref(0);
const mobile = window.matchMedia("(max-width:820px), (hover:none) and (pointer:coarse) and (orientation:landscape) and (max-width:960px) and (max-height:500px)");
const naturalScroll = ref(mobile.matches);
const multiBoard = computed(() => !naturalScroll.value && width.value >= 870);
const preview = computed(() => !naturalScroll.value && width.value >= 700);
const visibleKeys = computed(() => {
  if (section.value === "ai") return [];
  if (section.value === "news") return preview.value ? ["headlines", "toutiao"] : ["headlines"];
  return multiBoard.value ? boards.map((b) => b.key) : [selectedBoard.value];
});
const labels = { headlines: "新闻", ...Object.fromEntries(boards.map((b) => [b.key, b.label])) };
const feeds = reactive(Object.fromEntries(Object.keys(labels).map((key) => [key, {
  loading: false, data: null, failed: false, unavailable: [], checked: 0
}])));
const refreshing = computed(() => visibleKeys.value.some((key) => feeds[key].loading));
const news = computed(() => feeds.headlines.data);
const pageSize = 20;
const limit = ref(pageSize);
const leadsTitle = computed(() => {
  const data = news.value;
  if (data.day !== data.today) return data.day + " 要闻";
  return data.leads.every((group) => group.links.length > 1) ? "多家报道" : "要闻精选";
});
const toastKey = "daily-news-load";
const controller = new AbortController();

async function load(key, refresh = false) {
  const feed = feeds[key];
  const ttl = feed.failed ? 60000 : (key === "headlines" ? 30 : 15) * 60000;
  const newDay = key === "headlines" && feed.data && feed.data.today !== shanghaiToday();
  if (feed.loading || (!refresh && !newDay && Date.now() - feed.checked < ttl)) return;
  feed.loading = true;
  try {
    const data = await getDailyNews(props.sessionToken, key, refresh, controller.signal);
    if (controller.signal.aborted) return;
    const articles = key === "headlines";
    const hasItems = articles ? data.leads.length || data.latest.length : data.items.length;
    feed.unavailable = articles ? unavailableSources(data) : [];
    feed.failed = !hasItems || (articles ? feed.unavailable.length > 0 : data.stale);
    if (hasItems) {
      if (articles && feed.data?.day !== data.day) limit.value = pageSize;
      feed.data = data;
    }
  } catch {
    if (controller.signal.aborted) return;
    feed.unavailable = [];
    feed.failed = true;
  } finally {
    feed.loading = false;
    // 共享缓存可能早于本次打开，不从收件时间重新计算整段有效期。
    feed.checked = Date.now();
    if (!feed.failed && feed.data) {
      const updatedAt = feed.data.updatedAt ?? Math.min(...feed.data.sources.map((s) => s.updatedAt));
      feed.checked = Math.min(feed.checked, updatedAt);
    }
  }
  if (!visibleKeys.value.includes(key) || controller.signal.aborted) return;
  const failed = visibleKeys.value.filter((id) => feeds[id].failed);
  if (failed.length) {
    const names = failed.flatMap((id) => feeds[id].unavailable.length ? feeds[id].unavailable : [labels[id]]);
    showAppToast(names.join("、") + "暂时无法更新。", {
      key: toastKey, type: "warning", duration: 5500,
      actionLabel: "重试", onAction: () => refreshVisible()
    });
  } else {
    dismissAppToast(toastKey);
  }
}

function refreshVisible() {
  return Promise.all(visibleKeys.value.map((key) => load(key, true)));
}

watch(visibleKeys, (keys) => {
  dismissAppToast(toastKey);
  keys.forEach((key) => load(key));
}, { immediate: true });

// 桌面列表各自滚动，手机沿用浏览器滚动，按栏目和榜单分别恢复阅读位置。
const positions = new Map();
let viewportWidth = window.innerWidth;
function readingKey() {
  return section.value === "ranks" ? selectedBoard.value : section.value;
}
// 旋转时标题换行会改变行高。保留工具栏下第一条内容及其偏移，避免只恢复像素值。
function rememberPosition() {
  if (!naturalScroll.value || window.innerWidth !== viewportWidth) return;
  const toolbar = section.value === "ranks" ? ".daily-platforms" : ".daily-toolbar";
  const top = Math.max(68, root.value.querySelector(toolbar)?.getBoundingClientRect().bottom || 0);
  const element = window.scrollY > 0 && document.elementFromPoint?.(viewportWidth / 2, top + 4);
  const row = element ? element.closest(".daily-story, .daily-lead, .daily-board li, .ai-news-card") : null;
  positions.set(readingKey(), { y: window.scrollY, row, offset: row?.getBoundingClientRect().top });
}
function restorePosition() {
  if (!naturalScroll.value) return;
  const saved = positions.get(readingKey());
  let top = saved?.y ?? 0;
  if (saved?.row?.isConnected && saved.row.getClientRects().length) {
    top = window.scrollY + saved.row.getBoundingClientRect().top - saved.offset;
  }
  window.scrollTo({ top, behavior: "instant" });
}
async function switchView(key, board = selectedBoard.value) {
  if (key === section.value && board === selectedBoard.value) return;
  rememberPosition();
  if (key === "ai") visitedAi.value = true;
  section.value = key;
  selectedBoard.value = board;
  await nextTick();
  restorePosition();
}

function backToTop() {
  const scroller = naturalScroll.value ? window : feedPane.value;
  scroller.scrollTo({ top: 0, behavior: "instant" });
}
const observer = new ResizeObserver(([entry]) => {
  width.value = entry.contentRect.width;
  if (viewportWidth === window.innerWidth) return;
  viewportWidth = window.innerWidth;
  if (naturalScroll.value && positions.has(readingKey())) nextTick(restorePosition);
});
function handleMedia() { naturalScroll.value = mobile.matches; }
onMounted(() => {
  observer.observe(root.value);
  window.addEventListener("scroll", rememberPosition, { passive: true });
  mobile.addEventListener("change", handleMedia);
});
onBeforeUnmount(() => {
  observer.disconnect();
  window.removeEventListener("scroll", rememberPosition);
  mobile.removeEventListener("change", handleMedia);
  controller.abort();
  dismissAppToast(toastKey);
});
</script>

<template>
  <div ref="root" class="daily-news" :class="{ 'daily-reading': section === 'ai' }">
    <header class="daily-toolbar">
      <h1><Newspaper :size="19" aria-hidden="true" />每日资讯</h1>
      <nav aria-label="资讯栏目">
        <button v-for="item in sections" :key="item.key" type="button"
          :aria-pressed="section === item.key" @click="switchView(item.key)">{{ item.label }}</button>
      </nav>
      <button v-if="section !== 'ai'" type="button" class="daily-refresh" :aria-busy="refreshing"
        :aria-disabled="refreshing" :aria-label="section === 'news' ? '刷新今日要闻' : '刷新热榜'"
        title="刷新当前栏目" @click="!refreshing && refreshVisible()">
        <RefreshCw :size="17" aria-hidden="true" />
      </button>
      <span v-else class="daily-refresh-space" aria-hidden="true"></span>
    </header>

    <div v-show="section === 'news'" class="daily-front" :class="{ 'with-preview': preview }">
      <section ref="feedPane" class="daily-feed" aria-label="新闻报道" :aria-busy="feeds.headlines.loading">
        <template v-if="news">
          <template v-if="news.leads.length">
            <div class="daily-heading">
              <h2>{{ leadsTitle }}</h2>
              <span class="daily-time">{{ newsStatus(feeds.headlines) }}</span>
            </div>
            <article v-for="item in news.leads" :key="item.links[0].url" class="daily-lead">
              <h3><a :href="item.links[0].url" target="_blank" rel="noopener noreferrer">{{ item.title }}</a></h3>
              <div class="daily-origins">
                <a v-for="link in item.links" :key="link.url" :href="link.url" target="_blank" rel="noopener noreferrer">
                  {{ link.publisher }}<time>{{ newsTime(link.publishedAt, news.day) }}</time>
                </a>
              </div>
            </article>
          </template>
          <template v-if="news.latest.length">
            <div class="daily-heading">
              <h2>{{ news.day === news.today ? '最新消息' : news.day + ' 消息' }}</h2>
              <span class="daily-time">{{ news.leads.length ? news.latest.length + ' 条' : newsStatus(feeds.headlines) }}</span>
            </div>
            <article v-for="item in news.latest.slice(0, limit)" :key="item.links[0].url" class="daily-story">
              <a :href="item.links[0].url" class="daily-headline" target="_blank" rel="noopener noreferrer">
                <time>{{ newsTime(item.links[0].publishedAt, news.day) }}</time>
                <h3>{{ item.title }}</h3>
                <span>{{ item.links[0].publisher }}</span>
              </a>
              <a v-if="item.links[1]" class="daily-other" :href="item.links[1].url" target="_blank" rel="noopener noreferrer">
                {{ item.links[1].publisher }} {{ newsTime(item.links[1].publishedAt, news.day) }}
                <ChevronRight :size="13" aria-hidden="true" />
              </a>
            </article>
            <div class="daily-paging">
              <button v-if="limit < news.latest.length" type="button" class="daily-action" @click="limit += pageSize">
                <ArrowDown :size="15" aria-hidden="true" />加载更多
              </button>
              <button v-else type="button" class="daily-action" @click="backToTop">
                <ArrowUp :size="15" aria-hidden="true" />回到顶部
              </button>
            </div>
          </template>
        </template>
        <div v-else-if="feeds.headlines.loading" class="daily-skeleton" role="status" aria-label="正在加载今日要闻">
          <i v-for="n in 8" :key="n"></i>
        </div>
        <div v-else class="daily-empty">
          <span>暂无新闻数据</span>
          <button type="button" class="daily-action" @click="load('headlines', true)">重新加载</button>
        </div>
      </section>
      <aside v-if="preview" aria-label="热门话题">
        <DailyBoard :board="boards[0]" :feed="feeds.toutiao" preview
          @more="switchView('ranks', 'toutiao')" @retry="load('toutiao', true)" />
      </aside>
    </div>

    <div v-show="section === 'ranks'" class="daily-ranks" :class="{ 'daily-columns': multiBoard }">
      <nav v-if="!multiBoard" class="daily-platforms" aria-label="选择热榜平台">
        <button v-for="board in boards" :key="board.key" type="button" :aria-pressed="selectedBoard === board.key"
          @click="switchView('ranks', board.key)">{{ board.label }}</button>
      </nav>
      <DailyBoard v-for="board in boards" v-show="multiBoard || selectedBoard === board.key" :key="board.key"
        :board="board" :feed="feeds[board.key]" :single="!multiBoard" @retry="load(board.key, true)" />
    </div>

    <AiNewsView v-if="visitedAi" v-show="section === 'ai'" :active="section === 'ai'"
      :session-token="sessionToken" :storage-scope="storageScope" />
  </div>
</template>
