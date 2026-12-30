<script setup>
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from "vue";
import {
  ArrowUpToLine,
  Calendar,
  ChevronRight,
  ChevronDown,
  ExternalLink,
  FileText,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  X
} from "@lucide/vue";
import { getAiNewsRss, refreshAiNewsRss } from "../api/client.js";
import { showAppToast, useAppToastSource } from "../utils/appToast.js";
import { countNews, groupNewsResults, newsAnchor } from "../utils/aiNewsNavigation.js";
import AiNewsOutline from "./AiNewsOutline.vue";

const props = defineProps({
  active: { type: Boolean, default: true },
  sessionToken: {
    type: String,
    required: true
  },
  storageScope: {
    type: String,
    default: "anonymous"
  }
});

const newsScrollRef = ref(null);
const showBackToTop = ref(false);
const isLoading = ref(true);
const errorMessage = ref("");
useAppToastSource(() => props.active ? errorMessage.value : "", { type: "error", key: "ai-news-load", actionLabel: "重新加载", onAction: fetchAndParseRss });
const parsedIssues = ref([]); // 结构化早报列表：{ date, coverImage, videoLinks, categories: [{ name, items: [...] }] }
const selectedDate = ref(""); // 当前选中的日期
const searchQuery = ref("");
const tocSearchQuery = ref(""); // 右侧导读大纲搜索关键词
const activeImage = ref(""); // 用于灯箱大图预览的图片URL
const activeNewsId = ref(""); // 当前正滚动在视窗中的新闻ID
const dateMenu = ref(null);
const dateTrigger = ref(null);
const lightbox = ref(null);
const outlineDialog = ref(null);
const isDateDropdownOpen = ref(false);
const showOverviewTOC = ref(false);
const hasSearch = computed(() => Boolean(searchQuery.value.trim()));

const AI_NEWS_MOBILE_QUERY = "(max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px)";

function usesNaturalPageScroll() {
  return typeof window !== "undefined" && window.matchMedia(AI_NEWS_MOBILE_QUERY).matches;
}

function getNewsScrollBehavior() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";
}

function updateBackToTop() {
  if (!props.active) return;
  const container = newsScrollRef.value;
  showBackToTop.value = Boolean(container && (usesNaturalPageScroll()
    ? container.getBoundingClientRect().top < -240
    : container.scrollTop > 240));
}

function backToTop() {
  const container = newsScrollRef.value;
  if (!container) return;
  if (usesNaturalPageScroll()) {
    window.scrollTo({ top: 0, behavior: getNewsScrollBehavior() });
  } else {
    container.scrollTo({ top: 0, behavior: getNewsScrollBehavior() });
  }
  activeNewsId.value = "";
}

watch([newsScrollRef, selectedDate, searchQuery, () => props.active], updateBackToTop, { flush: "post" });

function positionDateMenu() {
  const menu = dateMenu.value;
  if (!menu?.open || !dateTrigger.value) return;
  const trigger = dateTrigger.value.getBoundingClientRect();
  menu.style.left = Math.max(10, Math.min(trigger.left, window.innerWidth - menu.offsetWidth - 10)) + "px";
  menu.style.top = Math.max(10, Math.min(trigger.bottom + 6, window.innerHeight - menu.offsetHeight - 10)) + "px";
}

function toggleDateDropdown() {
  if (dateMenu.value.open) return dateMenu.value.close();
  isDateDropdownOpen.value = true;
  dateMenu.value.showModal();
  positionDateMenu();
}

async function openImage(url) {
  activeImage.value = url;
  await nextTick();
  lightbox.value?.showModal();
}

async function toggleOverview() {
  if (outlineDialog.value.open) return outlineDialog.value.close();
  showOverviewTOC.value = true;
  await nextTick();
  outlineDialog.value.showModal();
}

// 格式化展示的日期 (比如 今天、昨天、6月28日 周日)
function formatIssueDate(dateStr, short = false) {
  try {
    const pad = (n) => String(n).padStart(2, "0");
    
    // 动态计算本地今天的 YYYY-MM-DD 字符串
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;

    // 动态计算本地昨天的 YYYY-MM-DD 字符串
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    const yesterdayStr = `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`;

    if (dateStr === todayStr) return "今天";
    if (dateStr === yesterdayStr) return "昨天";

    const parts = dateStr.split("-");
    if (parts.length === 3) {
      const year = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10);
      const day = parseInt(parts[2], 10);
      
      // 使用本地时区安全构造，防止时区漂移引起的星期偏差
      const date = new Date(year, month - 1, day);
      const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
      const dayOfWeek = weekdays[date.getDay()] || "";
      return short ? dayOfWeek : `${month}月${day}日 ${dayOfWeek}`;
    }
    return dateStr;
  } catch (e) {
    return dateStr;
  }
}

// 线性扫描 HTML 结构化解析 RSS 内容
function parseNewsHtml(contentHtml) {
  const htmlDoc = new DOMParser().parseFromString(contentHtml, "text/html");

  // 1. 提取封面图
  const coverImage = htmlDoc.querySelector("p img")?.src || "";

  // 2. 提取视频版链接
  const videoLinks = [];
  const videoParagraph = Array.from(htmlDoc.querySelectorAll("p")).find(
    (p) => p.textContent.includes("视频版")
  );
  if (videoParagraph) {
    videoParagraph.querySelectorAll("a").forEach((a) => {
      videoLinks.push({
        platform: a.textContent.trim(),
        url: a.href
      });
    });
  }

  // 3. 线性扫描提取各分类及其新闻详情
  const elements = htmlDoc.querySelectorAll("h2, h3, blockquote, p, hr");
  let currentCategoryName = "";
  let currentNewsItem = null;
  const parsedCategories = {};
  const categoryOrder = [];

  elements.forEach((el) => {
    if (el.tagName === "H2") {
      const name = el.textContent.trim();
      if (name !== "概览" && name !== "视频版") {
        currentCategoryName = name;
        if (!parsedCategories[currentCategoryName]) {
          parsedCategories[currentCategoryName] = [];
          categoryOrder.push(currentCategoryName);
        }
        currentNewsItem = null; // 重置当前新闻条目
      }
    } else if (el.tagName === "H3" && currentCategoryName) {
      const codeEl = el.querySelector("code");
      if (codeEl && codeEl.textContent.trim().startsWith("#")) {
        const id = codeEl.textContent.trim();
        let title = el.textContent.replace(id, "").trim();
        const link = el.querySelector("a")?.href || "";
        if (el.querySelector("a")) {
          title = el.querySelector("a").textContent.trim();
        }

        currentNewsItem = {
          id,
          title,
          link,
          summary: "",
          paragraphs: [],
          images: [],
          relatedLinks: []
        };
        parsedCategories[currentCategoryName].push(currentNewsItem);
      }
    } else if (currentNewsItem) {
      if (el.tagName === "BLOCKQUOTE") {
        currentNewsItem.summary = el.textContent.trim();
      } else if (el.tagName === "P") {
        if (el.textContent.includes("相关链接")) {
          const nextEl = el.nextElementSibling;
          if (nextEl && nextEl.tagName === "UL") {
            nextEl.querySelectorAll("a").forEach((a) => {
              currentNewsItem.relatedLinks.push({
                text: a.textContent.trim(),
                url: a.href
              });
            });
          }
        } else {
          const img = el.querySelector("img");
          if (img) {
            currentNewsItem.images.push(img.src);
          } else {
            const text = el.textContent.trim();
            if (
              text &&
              !text.includes("提示：内容由AI辅助创作") &&
              !text.includes("查看网页全文") &&
              !text.includes("查看 Markdown")
            ) {
              currentNewsItem.paragraphs.push(text);
            }
          }
        }
      }
    }
  });

  // 整理为数组返回
  const categories = categoryOrder.map((name) => ({
    name,
    items: parsedCategories[name]
  })).filter(cat => cat.items.length > 0);

  return {
    coverImage,
    videoLinks,
    categories
  };
}

// 渲染解析 XML 数据
function renderRssData(xmlText, isFirstLoad = false) {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, "text/xml");
  const items = xmlDoc.querySelectorAll("item");

  const issues = [];
  items.forEach((item) => {
    const date = item.querySelector("title")?.textContent || "";
    const pubDate = item.querySelector("pubDate")?.textContent || "";
    const description = item.querySelector("description")?.textContent || "";

    let contentEncoded = "";
    const encodedNode =
      item.getElementsByTagNameNS("http://purl.org/rss/1.0/modules/content/", "encoded")[0] ||
      item.getElementsByTagName("content:encoded")[0];
    if (encodedNode) {
      contentEncoded = encodedNode.textContent || "";
    }

    if (date && contentEncoded) {
      const { coverImage, videoLinks, categories } = parseNewsHtml(contentEncoded);
      if (!categories.length) return;
      issues.push({
        date,
        pubDate,
        description,
        coverImage,
        videoLinks,
        categories
      });
    }
  });

  // 先验证再替换，避免空响应抹掉用户正在阅读的期次。
  if (!issues.length || xmlDoc.querySelector("parsererror")) {
    throw new Error("没有获取到可阅读的 AI 早报，请稍后重试。");
  }
  // 按日期从新到旧排序
  issues.sort((a, b) => b.date.localeCompare(a.date));
  // 仅保留最近一周的早报 (最多7天)
  const recentIssues = issues.slice(0, 7);
  parsedIssues.value = recentIssues;

  // 仅在首次加载或者没有选中日期时才默认选中第一天
  if (recentIssues.length > 0 && (isFirstLoad || !selectedDate.value)) {
    selectedDate.value = recentIssues[0].date;
  }
}

// 加载并解析 RSS
async function fetchAndParseRss() {
  isLoading.value = true;
  errorMessage.value = "";
  try {
    const xmlText = await getAiNewsRss(props.sessionToken);
    renderRssData(xmlText, true);
  } catch (error) {
    errorMessage.value = error.message || "无法拉取早报内容，请稍后再试。";
  } finally {
    isLoading.value = false;
  }
}

const isRefreshing = ref(false);
// 手动刷新早报数据
async function handleManualRefresh() {
  if (isRefreshing.value) return;
  isRefreshing.value = true;
  try {
    const xmlText = await refreshAiNewsRss(props.sessionToken);
    // 手动刷新可能新增了今天的早报，刷新成功后始终展示最新一期。
    renderRssData(xmlText, true);
    if (props.active) showAppToast("已刷新到最新一期。", { type: "success", key: "ai-news-refresh" });
  } catch (error) {
    if (props.active) showAppToast(error.message || "网络异常，刷新失败。", { type: "error", key: "ai-news-refresh", duration: 4000 });
  } finally {
    isRefreshing.value = false;
  }
}

// 当前选中的早报数据
const currentIssue = computed(() => {
  return parsedIssues.value.find((issue) => issue.date === selectedDate.value) || null;
});

// 计算所有新闻（用于扁平检索）
const allNewsItems = computed(() => {
  const list = [];
  parsedIssues.value.forEach((issue) => {
    issue.categories.forEach((cat) => {
      cat.items.forEach((item) => {
        list.push({
          ...item,
          issueDate: issue.date,
          categoryName: cat.name
        });
      });
    });
  });
  return list;
});

// 全局关键字搜索过滤后的新闻列表
const searchResults = computed(() => {
  const query = searchQuery.value.trim().toLowerCase();
  if (!query) return [];
  return allNewsItems.value.filter((item) => {
    return (
      item.title.toLowerCase().includes(query) ||
      item.summary.toLowerCase().includes(query) ||
      item.paragraphs.some((p) => p.toLowerCase().includes(query))
    );
  });
});

// 普通阅读按分类导航，跨期检索按日期导航。不同期的编号可能重复。
const outlineGroups = computed(() => hasSearch.value
  ? groupNewsResults(searchResults.value)
  : currentIssue.value?.categories || []);
const issueChoices = computed(() => parsedIssues.value.map((issue) => ({
  date: issue.date,
  count: countNews(issue.categories)
})));

let requestedAnchor = "";

function jumpTo(targetId) {
  outlineDialog.value?.close();
  const container = newsScrollRef.value;
  const element = document.getElementById(targetId);
  if (!container || !element) return;
  requestedAnchor = element.matches("section") ? element.querySelector("article")?.id || "" : targetId;
  activeNewsId.value = requestedAnchor;
  if (usesNaturalPageScroll()) {
    element.scrollIntoView({ behavior: getNewsScrollBehavior(), block: "start" });
  } else {
    const top = element.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
    container.scrollTo({ top: top - 16, behavior: getNewsScrollBehavior() });
  }
}

// 只跟随正文的滚动，忽略右侧目录和浮层的滚动。
function handleScroll(event) {
  const container = newsScrollRef.value;
  if (!props.active || !container || !currentIssue.value) return;
  const natural = usesNaturalPageScroll();
  if (event.target !== container && (!natural || (event.target !== document && !event.target.contains?.(container)))) return;

  const viewport = container.getBoundingClientRect();
  const top = natural ? 68 : viewport.top;
  const cards = container.querySelectorAll("article[id]");
  const atEnd = natural ? viewport.bottom <= window.innerHeight + 1
    : container.scrollTop + container.clientHeight >= container.scrollHeight - 1;
  // 文末剩余高度不足时，点击的快讯无法滚到顶部，优先保留该条高亮。
  if (atEnd && cards.length) {
    const target = requestedAnchor && document.getElementById(requestedAnchor);
    activeNewsId.value = target && target.getBoundingClientRect().top >= top
      ? requestedAnchor : cards[cards.length - 1].id;
    requestedAnchor = "";
    return;
  }
  let current = "";
  for (const card of cards) {
    const bounds = card.getBoundingClientRect();
    if (bounds.top > top + 120) break;
    if (bounds.bottom > top + 20) current = card.id;
  }
  if (current === requestedAnchor) requestedAnchor = "";
  activeNewsId.value = current;
}

watch([selectedDate, hasSearch], () => {
  requestedAnchor = "";
  tocSearchQuery.value = "";
  activeNewsId.value = "";
  if (newsScrollRef.value && !usesNaturalPageScroll()) {
    newsScrollRef.value.scrollTo({ top: 0, behavior: "instant" });
  }
}, { flush: "post" });

function selectIssueDate(dateStr) {
  dateMenu.value?.close();
  selectedDate.value = dateStr;
  searchQuery.value = "";
  tocSearchQuery.value = "";
}

async function openSearchResult(item) {
  selectIssueDate(item.issueDate);
  await nextTick();
  jumpTo(newsAnchor({ id: item.id }));
}

onMounted(() => {
  void fetchAndParseRss();
  window.addEventListener("scroll", handleScroll, { capture: true, passive: true });
  window.addEventListener("scroll", updateBackToTop, { capture: true, passive: true });
  window.addEventListener("resize", updateBackToTop);
  window.addEventListener("resize", positionDateMenu);
});

onBeforeUnmount(() => {
  window.removeEventListener("scroll", handleScroll, true);
  window.removeEventListener("scroll", updateBackToTop, true);
  window.removeEventListener("resize", updateBackToTop);
  window.removeEventListener("resize", positionDateMenu);
});
</script>

<template>
  <div class="ai-news-container">
    <!-- 1. 加载中与骨架屏 -->
    <div v-if="isLoading" class="ai-news-loading flex h-full animate-pulse" role="status" aria-live="polite" aria-label="正在加载 AI 早报">
      <!-- 主板骨架 -->
      <div class="ai-news-loading-panel flex-1 bg-white/50 backdrop-blur border border-slate-200/50 rounded-2xl p-6 flex flex-col gap-6">
        <div class="h-28 bg-slate-200/80 rounded-2xl w-full"></div>
        <div class="flex gap-3">
          <div v-for="i in 4" :key="i" class="h-8 w-24 bg-slate-200/50 rounded-full"></div>
        </div>
        <div class="space-y-4 flex-1">
          <div class="h-6 w-32 bg-slate-200/80 rounded"></div>
          <div class="space-y-2">
            <div class="h-20 bg-slate-200/40 rounded-xl w-full"></div>
            <div class="h-4 bg-slate-200/40 rounded w-full"></div>
            <div class="h-4 bg-slate-200/40 rounded w-5/6"></div>
          </div>
        </div>
      </div>
    </div>

    <!-- 3. 正常主页面 -->
    <div v-else class="ai-news-shell flex h-full overflow-hidden">
      <!-- 主体：内容展示区 -->
      <main class="ai-news-main flex-1 flex flex-col bg-white/70 backdrop-blur-md border border-slate-200/50 rounded-2xl overflow-hidden relative">
        <div v-if="currentIssue" class="ai-news-reading-view flex-1 flex overflow-hidden">
          
          <!-- 左侧主体内容及页脚包裹区 -->
          <div class="ai-news-reading-column flex-1 flex flex-col overflow-hidden">
            
            <!-- 面板滚动区 -->
            <div ref="newsScrollRef" class="ai-news-scroll flex-1 overflow-y-auto space-y-6 pb-12 scroll-smooth" id="news-body-scroll">
              
              <!-- 头部精美封面 Banner -->
              <div class="ai-news-hero relative h-20 md:h-24 flex-shrink-0 flex items-center group/banner border-b border-slate-200/50">
                <!-- 背景遮罩裁剪包裹器 (裁剪模糊背景的左右溢出) -->
                <div class="absolute inset-0 overflow-hidden rounded-t-2xl z-0">
                  <!-- 封面背景模糊大图 -->
                  <div
                    v-if="currentIssue.coverImage"
                    class="absolute inset-0 bg-cover bg-center scale-105 blur-md saturate-125 opacity-25 group-hover/banner:scale-110 transition-transform duration-1000"
                    :style="{ backgroundImage: `url(${currentIssue.coverImage})` }"
                  ></div>
                  <!-- 纯渐变打底 (以防无图) -->
                  <div class="absolute inset-0 bg-gradient-to-tr from-slate-100/95 via-slate-50 to-teal-50/70 z-0"></div>
                </div>
                
                <!-- 前景排版 -->
                <div class="ai-news-hero-content relative z-10 w-full px-5 py-4 text-slate-800 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <!-- 左侧：下拉日期选择 -->
                  <div class="ai-news-issue-selector flex items-center gap-3">
                    <span class="ai-news-date-badge text-2xs font-bold bg-teal-500 text-white px-2.5 py-1 rounded-full uppercase tracking-wider flex-shrink-0 shadow-sm shadow-teal-500/10">
                      {{ formatIssueDate(currentIssue.date) }}
                    </span>
                    <div class="ai-news-date-dropdown relative">
                      <button 
                        type="button"
                        class="ai-news-date-trigger flex items-center gap-1.5 text-lg md:text-xl font-extrabold tracking-tight text-slate-850 focus:outline-none hover:text-teal-600 transition-colors"
                        ref="dateTrigger"
                        aria-controls="ai-news-date-menu"
                        aria-haspopup="dialog"
                        :aria-expanded="isDateDropdownOpen"
                        @click.stop="toggleDateDropdown"
                      >
                        <span>AI 早报 {{ currentIssue.date }}</span>
                        <ChevronDown :size="16" class="mt-0.5 text-slate-450 transition-transform duration-300" :class="{ 'rotate-180': isDateDropdownOpen }" />
                      </button>
                    </div>
                  </div>

                  <!-- 右侧：视频链接与搜索框 -->
                  <div class="ai-news-toolbar flex items-center gap-3" role="group" aria-label="早报操作">
                    <!-- 视频版快进小按钮 -->
                    <div v-if="currentIssue.videoLinks.length > 0" class="ai-news-video-links flex flex-wrap gap-1.5">
                      <a
                        v-for="v in currentIssue.videoLinks"
                        :key="v.platform"
                        :href="v.url"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="ai-news-video-link btn btn-xs h-7 bg-slate-100/90 hover:bg-slate-200 border border-slate-200/60 text-slate-700 rounded-lg flex items-center gap-1 transition-all shadow-sm text-3xs"
                        :title="`前往观看 ${v.platform} 视频版本`"
                      >
                        <Play :size="8" class="fill-current text-teal-600" />
                        <span>{{ v.platform }}</span>
                      </a>
                    </div>

                    <!-- 手动刷新按钮 -->
                    <button
                      type="button"
                      class="ai-news-refresh btn btn-xs h-7 w-7 bg-slate-100/90 hover:bg-slate-200 border border-slate-200/60 text-slate-700 rounded-lg flex items-center justify-center transition-all shadow-sm outline-none"
                      :class="{ 'pointer-events-none opacity-60': isRefreshing }"
                      :disabled="isRefreshing"
                      :aria-busy="isRefreshing"
                      aria-label="刷新 AI 早报数据"
                      title="刷新 AI 早报数据"
                      @click="handleManualRefresh"
                    >
                      <RefreshCw 
                        :size="12" 
                        class="text-slate-650"
                        :class="{ 'animate-spin': isRefreshing }"
                      />
                    </button>

                    <!-- 搜索框 -->
                    <div class="ai-news-searchbox relative">
                      <span class="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-450">
                        <Search :size="12" />
                      </span>
                      <input
                        id="ai-news-search-input"
                        v-model="searchQuery"
                        @keydown.esc="searchQuery = ''"
                        type="text"
                        placeholder="搜索快讯..."
                        aria-label="搜索 AI 早报快讯"
                        class="w-36 md:w-44 pl-7 pr-6 py-1 h-7 bg-slate-100 hover:bg-slate-200/50 focus:bg-white text-xs text-slate-800 placeholder-slate-450 rounded-lg border border-slate-200/35 focus:border-teal-500/30 outline-none transition-all"
                      />
                      <button
                        v-if="searchQuery"
                        type="button"
                        class="ai-news-search-clear absolute inset-y-0 right-0 pr-2.5 flex items-center text-slate-400 hover:text-slate-650"
                        aria-label="清除早报搜索内容"
                        @click="searchQuery = ''"
                      >
                        <X :size="10" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <!-- 桌面与手机共用同一份导读，弹出时不推移正文。 -->
              <div class="ai-news-overview-wrap px-6 flex-shrink-0">
                <button type="button" class="ai-news-overview-trigger"
                  aria-controls="ai-news-overview-content" aria-haspopup="dialog"
                  :aria-expanded="showOverviewTOC" @click="toggleOverview">
                  <Sparkles :size="16" aria-hidden="true" />
                  <strong>{{ hasSearch ? "结果导读" : "本期导读" }}</strong>
                  <span class="overview-count">{{ outlineGroups.length }} {{ hasSearch ? "期" : "类" }} · {{ countNews(outlineGroups) }} 条</span>
                  <span v-if="!hasSearch" class="overview-categories" aria-hidden="true">
                    <span v-for="cat in currentIssue.categories" :key="cat.name">{{ cat.name }}</span>
                  </span>
                  <ChevronRight :size="16" aria-hidden="true" />
                </button>
              </div>

              <!-- B1. 全局搜索结果视图 -->
              <div v-if="hasSearch" class="ai-news-search-view flex flex-col px-6">
                <div class="ai-news-search-header mb-6 flex items-center justify-between border-b border-slate-100 pb-4">
                  <div>
                    <h2 class="text-lg font-bold text-slate-800 flex items-center gap-2">
                      <Sparkles class="text-teal-500" :size="20" />
                      <span>搜索结果</span>
                    </h2>
                    <p class="text-sm text-slate-500 mt-1">
                      找到 <span class="text-teal-600 font-semibold">{{ searchResults.length }}</span> 条关于 “{{ searchQuery }}” 的快讯
                    </p>
                  </div>
                  <button
                    type="button"
                    class="btn btn-sm btn-ghost text-slate-500 hover:text-teal-600 rounded-lg"
                    @click="searchQuery = ''"
                  >
                    返回杂志视图
                  </button>
                </div>

                <!-- 检索卡片流 -->
                <div v-if="searchResults.length > 0" class="ai-news-search-results space-y-6 max-w-4xl">
                  <article
                    v-for="item in searchResults"
                    :key="newsAnchor(item)"
                    :id="newsAnchor(item)"
                    class="ai-news-card ai-news-search-card group relative bg-slate-50/70 hover:bg-slate-50 border border-slate-200/40 rounded-2xl p-5 hover:shadow-md transition-all duration-300"
                  >
                    <!-- 日期与分类角标 -->
                    <div class="flex items-center gap-2 mb-3">
                      <button
                        type="button"
                        class="ai-news-result-date cursor-pointer text-xs font-bold text-teal-600 bg-teal-50 px-2 py-0.5 rounded hover:bg-teal-100"
                        title="定位到当期快讯"
                        @click="openSearchResult(item)"
                      >
                        {{ item.issueDate }}
                      </button>
                      <span class="text-xs text-slate-400">/</span>
                      <span class="text-xs font-medium text-slate-500">{{ item.categoryName }}</span>
                    </div>

                    <!-- 新闻标题 -->
                    <h3 class="ai-news-card-title text-base font-bold text-slate-800 group-hover:text-teal-600 transition-colors mb-2.5 flex items-start gap-2">
                      <span class="text-slate-400/80 font-mono text-sm mt-0.5">{{ item.id }}</span>
                      <a
                        v-if="item.link"
                        :href="item.link"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="hover:underline flex items-center gap-1.5"
                      >
                        <span>{{ item.title }}</span>
                        <ExternalLink :size="14" class="inline text-slate-400 group-hover:text-teal-500 flex-shrink-0" />
                      </a>
                      <span v-else>{{ item.title }}</span>
                    </h3>

                    <!-- 引文摘要 -->
                    <div
                      v-if="item.summary"
                      class="border-l-3 border-teal-500 bg-teal-50/30 px-3.5 py-2.5 rounded-r-lg text-sm text-slate-600/90 italic mb-4 leading-relaxed"
                    >
                      {{ item.summary }}
                    </div>

                    <!-- 正文段落 -->
                    <div class="space-y-2 text-sm text-slate-600 leading-relaxed">
                      <p v-for="(p, pi) in item.paragraphs" :key="pi">{{ p }}</p>
                    </div>

                    <!-- 配图 -->
                    <div v-if="item.images.length > 0" class="ai-news-image-grid flex flex-wrap gap-3 mt-4">
                      <button
                        v-for="(img, imi) in item.images"
                        :key="imi"
                        type="button"
                        class="ai-news-image-button max-w-xs max-h-48 overflow-hidden rounded-xl border border-slate-200/50 shadow-sm cursor-zoom-in"
                        :aria-label="`放大查看新闻附图 ${imi + 1}`"
                        @click="openImage(img)"
                      >
                        <img
                          :src="img"
                          alt="新闻附图"
                          loading="lazy"
                          decoding="async"
                          class="w-full h-full object-cover hover:scale-102 transition-transform duration-300"
                        />
                      </button>
                    </div>

                    <!-- 外部链接 -->
                    <div v-if="item.relatedLinks.length > 0" class="ai-news-related-links flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-slate-200/30">
                      <span class="text-2xs font-bold text-slate-400 uppercase tracking-wider mr-1">参考源：</span>
                      <a
                        v-for="(link, li) in item.relatedLinks"
                        :key="li"
                        :href="link.url"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="text-xs text-teal-600/90 bg-teal-50/50 hover:bg-teal-50 border border-teal-100 hover:border-teal-200 px-2.5 py-1 rounded-full flex items-center gap-1 transition-all"
                      >
                        <span class="truncate max-w-[150px]">{{ link.text }}</span>
                        <ExternalLink :size="10" class="flex-shrink-0" />
                      </a>
                    </div>
                  </article>
                </div>

                <!-- 无搜索结果 -->
                <div v-else class="ai-news-empty-search flex-1 flex flex-col items-center justify-center text-center py-16" role="status">
                  <div class="p-4 bg-slate-50 text-slate-400 rounded-full mb-3">
                    <Search :size="28" />
                  </div>
                  <p class="text-slate-800 font-bold mb-1">未搜索到匹配项</p>
                  <p class="text-slate-500 text-xs max-w-xs">请尝试更换检索关键词（例如“DeepSeek”、“美团”、“GLM”等）</p>
                </div>
              </div>

              <!-- 新闻快讯流 -->
              <div v-else class="ai-news-feed px-6 space-y-10 max-w-4xl">
                <section
                  v-for="cat in currentIssue.categories"
                  :key="cat.name"
                  :id="`cat-${cat.name}`"
                  class="scroll-mt-6"
                >
                  <!-- 类别横幅 -->
                  <div class="ai-news-category-header flex items-center gap-3 border-b border-slate-100 pb-3 mb-5">
                    <div class="category-marker" aria-hidden="true"></div>
                    <h2 class="text-base font-extrabold text-slate-800 uppercase tracking-wide">
                      {{ cat.name }}
                    </h2>
                    <span class="category-count">{{ cat.items.length }} 条</span>
                  </div>

                  <!-- 类别内的新闻流 -->
                  <div class="space-y-6">
                    <article
                      v-for="item in cat.items"
                      :key="item.id"
                      :id="newsAnchor(item)"
                      class="ai-news-card group relative bg-slate-50/40 hover:bg-slate-50/90 border border-slate-200/30 rounded-2xl p-5 hover:shadow-md hover:shadow-slate-100 transition-all duration-300"
                    >
                      <!-- 新闻标题 -->
                      <h3 class="ai-news-card-title text-base font-bold text-slate-800 group-hover:text-teal-600 transition-colors mb-2.5 flex items-start gap-2">
                        <span class="text-slate-400/80 font-mono text-sm mt-0.5">{{ item.id }}</span>
                        <a
                          v-if="item.link"
                          :href="item.link"
                          target="_blank"
                          rel="noopener noreferrer"
                          class="hover:underline flex items-center gap-1.5"
                          :title="`前往查看原文：${item.title}`"
                        >
                          <span>{{ item.title }}</span>
                          <ExternalLink :size="14" class="inline text-slate-400 group-hover:text-teal-500 flex-shrink-0" />
                        </a>
                        <span v-else>{{ item.title }}</span>
                      </h3>

                      <!-- 引文摘要 -->
                      <div
                        v-if="item.summary"
                        class="ai-news-summary border-l-3 border-teal-500 bg-teal-50/20 px-3.5 py-2.5 rounded-r-lg text-sm text-slate-600/90 italic mb-4 leading-relaxed"
                      >
                        {{ item.summary }}
                      </div>

                      <!-- 正文段落 -->
                      <div class="ai-news-copy space-y-2 text-sm text-slate-600 leading-relaxed">
                        <p v-for="(p, pi) in item.paragraphs" :key="pi">{{ p }}</p>
                      </div>

                      <!-- 附图 -->
                      <div v-if="item.images.length > 0" class="ai-news-image-grid flex flex-wrap gap-3 mt-4">
                        <button
                          v-for="(img, imi) in item.images"
                          :key="imi"
                          type="button"
                          class="ai-news-image-button max-w-md max-h-56 overflow-hidden rounded-xl border border-slate-200/50 shadow-sm cursor-zoom-in"
                          :aria-label="`放大查看早报新闻图片 ${imi + 1}`"
                          @click="openImage(img)"
                        >
                          <img
                            :src="img"
                            alt="早报新闻图片"
                            loading="lazy"
                            decoding="async"
                            class="w-full h-full object-cover hover:scale-102 transition-transform duration-300"
                          />
                        </button>
                      </div>

                      <!-- 外部参考链接 Tag 列表 -->
                      <div v-if="item.relatedLinks.length > 0" class="ai-news-related-links flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-slate-200/30">
                        <span class="text-2xs font-bold text-slate-400 uppercase tracking-wider mr-1">参考链接：</span>
                        <a
                          v-for="(link, li) in item.relatedLinks"
                          :key="li"
                          :href="link.url"
                          target="_blank"
                          rel="noopener noreferrer"
                          class="text-xs text-teal-600/90 bg-teal-50/50 hover:bg-teal-50 border border-teal-100 hover:border-teal-200 px-2.5 py-1 rounded-full flex items-center gap-1 transition-all"
                        >
                          <span class="truncate max-w-[150px]">{{ link.text }}</span>
                          <ExternalLink :size="10" class="flex-shrink-0" />
                        </a>
                      </div>
                    </article>
                  </div>
                </section>
              </div>
            </div>

            <!-- 页脚辅助栏 -->
            <footer class="ai-news-footer flex-shrink-0 border-t border-slate-100 px-6 py-4 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-2xs text-slate-400">
              <div class="flex items-center gap-1">
                <FileText :size="12" />
                <span>提示：内容由 AI 辅助创作，可能存在幻觉或事实错误，请酌情参考。</span>
              </div>
              <div class="flex items-center gap-3">
                <a
                  :href="`https://daily.juya.uk/issues/${selectedDate}/`"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="hover:text-teal-600 hover:underline flex items-center gap-0.5"
                >
                  <span>网页全文</span>
                  <ExternalLink :size="10" />
                </a>
                <span class="text-slate-200">|</span>
                <a
                  :href="`https://daily.juya.uk/markdown/${selectedDate}.md`"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="hover:text-teal-600 hover:underline flex items-center gap-0.5"
                >
                  <span>原 Markdown</span>
                  <ExternalLink :size="10" />
                </a>
              </div>
            </footer>
          </div>

          <aside class="ai-news-desktop-toc hidden lg:flex" aria-label="早报导读">
            <AiNewsOutline v-model="tocSearchQuery" :groups="outlineGroups" :by-date="hasSearch"
              :active-id="activeNewsId" @jump="jumpTo" />
          </aside>
        </div>

        <!-- B3. 暂无早报数据 -->
        <div v-else class="ai-news-empty flex-1 flex flex-col items-center justify-center text-center p-8" role="status">
          <div class="p-4 bg-slate-50 text-slate-400 rounded-full mb-3">
            <Calendar :size="28" />
          </div>
          <p class="text-slate-800 font-bold mb-1">暂无早报数据</p>
          <p class="text-slate-500 text-xs">可能上游源目前没有包含最新的早报条目。</p>
          <button type="button" class="btn btn-sm btn-ghost mt-3" @click="fetchAndParseRss">重新加载</button>
        </div>
      </main>
    </div>

    <dialog ref="dateMenu" id="ai-news-date-menu" class="news-popup ai-news-date-menu"
      aria-label="选择早报日期" @close="isDateDropdownOpen = false" @click.self="dateMenu.close()">
      <div class="issue-choices">
        <header>
          <Calendar :size="16" aria-hidden="true" />
          <strong>最近 {{ issueChoices.length }} 期</strong>
          <button type="button" aria-label="关闭日期选择" @click="dateMenu.close()"><X :size="17" /></button>
        </header>
        <button v-for="issue in issueChoices" :key="issue.date" type="button"
          :aria-current="selectedDate === issue.date ? 'date' : undefined"
          :autofocus="selectedDate === issue.date" @click="selectIssueDate(issue.date)">
          <time :datetime="issue.date">{{ issue.date }}</time>
          <span>{{ formatIssueDate(issue.date, true) }}</span>
          <span>{{ issue.count }} 条</span>
        </button>
      </div>
    </dialog>

    <dialog ref="outlineDialog" id="ai-news-overview-content" class="news-popup ai-news-overview-content"
      aria-label="早报导读" @close="showOverviewTOC = false" @click.self="outlineDialog.close()">
      <AiNewsOutline v-if="showOverviewTOC" v-model="tocSearchQuery" :groups="outlineGroups"
        :by-date="hasSearch" :active-id="activeNewsId" popup
        @jump="jumpTo" @close="outlineDialog.close()" />
    </dialog>

    <Teleport to="body">
      <button
        v-if="active && showBackToTop && !isLoading && !errorMessage && !activeImage"
        type="button"
        class="ai-news-back-to-top"
        title="回到文档顶部"
        aria-label="回到文档顶部"
        @click="backToTop"
      >
        <ArrowUpToLine :size="18" aria-hidden="true" />
        <span>回到顶部</span>
      </button>

      <!-- 4. 高清图片灯箱弹窗 (Lightbox) -->
      <dialog
        v-if="activeImage"
        ref="lightbox"
        class="ai-news-lightbox fixed inset-0 items-center justify-center p-4 cursor-zoom-out"
        aria-label="新闻图片大图预览"
        @click="lightbox.close()"
        @close="activeImage = ''"
      >
        <div class="ai-news-lightbox-dialog relative max-w-full max-h-full flex items-center justify-center">
          <img
            :src="activeImage"
            alt="大图预览"
            @click.stop
            class="max-w-[92vw] max-h-[88vh] object-contain rounded-2xl shadow-2xl border border-white/10"
          />
          <!-- 关闭按钮 -->
          <button
            type="button"
            class="ai-news-lightbox-close absolute -top-3 -right-3 md:-top-4 md:-right-4 p-2 bg-slate-900/90 text-white rounded-full hover:bg-slate-800 hover:scale-105 border border-white/20 transition-all cursor-pointer shadow-lg"
            title="关闭大图"
            aria-label="关闭大图预览"
            autofocus
            @click.stop="lightbox.close()"
          >
            <X :size="20" />
          </button>
        </div>
      </dialog>
    </Teleport>
  </div>
</template>

<style scoped>
.ai-news-container {
  --news-base: #fff;
  --news-ink: #26374c;
  --news-muted: #53677f;
  --news-line: #dbe4ec;
  --news-tint: #e6f5f2;
  --news-accent: #0f766e;
  --news-soft: #f2f7fa;
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  overflow: hidden;
  padding: 0.25rem 1.5rem;
}

:global(html.dark .ai-news-container) {
  --news-base: #111c2e;
  --news-ink: #e3ecf7;
  --news-muted: #aec0d4;
  --news-line: #34455b;
  --news-tint: #153c3c;
  --news-accent: #5eead4;
  --news-soft: #1c2d42;
}

.ai-news-reading-column { min-width: 0; }
.ai-news-desktop-toc {
  flex: none;
  width: clamp(260px, calc(100% - 734px), 384px);
  min-height: 0;
  flex-direction: column;
  border-left: 1px solid var(--news-line);
  padding: 12px 10px 12px 14px;
  background: var(--news-base);
}
.ai-news-overview-wrap { container-type: inline-size; }
.ai-news-overview-trigger {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 56px;
  padding: 8px 16px;
  gap: 9px;
  border-radius: 15px;
  border: 1px solid var(--news-line);
  background: var(--news-soft);
  color: var(--news-ink);
  text-align: left;
  white-space: nowrap;
  font-size: 14px;
  cursor: pointer;
}
.ai-news-overview-trigger:hover { border-color: var(--news-accent); }
.ai-news-overview-trigger > svg { flex: none; color: var(--news-accent); }
.ai-news-overview-trigger > svg:last-child { margin-left: auto; }
.overview-count, .category-count {
  flex: none;
  font-size: 12px;
  color: var(--news-muted);
  font-variant-numeric: tabular-nums;
}
.category-marker {
  flex: 0 0 10px;
  height: 20px;
  border-radius: 3px;
  background: linear-gradient(#14b8a6, #34d399);
}
.category-count {
  padding: 1px 8px;
  border-radius: 6px;
  background: var(--news-tint);
  color: var(--news-accent);
  font-weight: 650;
}
.overview-categories { display: flex; min-width: 0; gap: 6px; margin-left: auto; overflow: hidden; }
.overview-categories > span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 3px 7px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--news-muted);
  background: var(--news-base);
}
@container (max-width: 590px) {
  .overview-categories { display: none; }
}

/* 固定缩略图占位，滚动到文章后，前面的懒加载图片不会改变文章位置。 */
.ai-news-image-button {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  background: var(--news-soft);
}
.ai-news-image-button > img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.ai-news-lightbox {
  margin: auto;
  width: 100vw;
  height: 100dvh;
  max-width: none;
  max-height: none;
  border: 0;
  background: transparent;
  overflow: hidden;
  overscroll-behavior: contain;
}
.ai-news-lightbox[open] { display: flex; }
.ai-news-lightbox::backdrop { background: rgb(0 0 0 / 75%); backdrop-filter: blur(8px); }
.ai-news-lightbox-dialog > img { cursor: default; }
.ai-news-lightbox-close:focus-visible { outline: 2px solid white; outline-offset: 2px; }

.news-popup {
  color: var(--news-ink);
  background: var(--news-base);
  margin: auto;
  padding: 0;
  border: 1px solid var(--news-line);
  border-radius: 16px;
  box-shadow: 0 16px 52px rgb(15 23 42 / 18%);
  overscroll-behavior: contain;
  max-height: calc(100dvh - 32px);
  max-width: calc(100vw - 24px);
}
.news-popup::backdrop { background: rgb(15 23 42 / 38%); }
.ai-news-overview-content { width: 480px; height: min(720px, 84dvh); }
.ai-news-overview-content[open] { display: flex; padding: 12px 14px 14px; }
.ai-news-date-menu { margin: 0; width: 284px; }
.ai-news-date-menu::backdrop { background: rgb(15 23 42 / 8%); }
.issue-choices { padding: 6px; }
.issue-choices header, .issue-choices button {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 38px;
  padding-inline: 10px;
  font-size: 13px;
}
.issue-choices header { color: var(--news-accent); padding-right: 0; }
.issue-choices button {
  cursor: pointer;
  color: var(--news-ink);
  border: none;
  border-radius: 9px;
  background: transparent;
  font-variant-numeric: tabular-nums;
}
.issue-choices header button { justify-content: center; margin-left: auto; min-width: 38px; }
.issue-choices > button { width: 100%; }
.issue-choices time { font-weight: 650; }
.issue-choices > button span { color: var(--news-muted); font-size: 12px; }
.issue-choices > button span:last-child { margin-left: auto; }
.issue-choices button:hover { background: var(--news-soft); }
.issue-choices button[aria-current] { background: var(--news-tint); box-shadow: inset 3px 0 var(--news-accent); }
.issue-choices button[aria-current], .issue-choices button[aria-current] span { color: var(--news-accent); font-weight: 700; }
.issue-choices button:focus-visible, .ai-news-overview-trigger:focus-visible, .ai-news-date-trigger:focus-visible {
  outline: 2px solid var(--news-accent);
  outline-offset: -2px;
}
@media (pointer: coarse), (max-width: 820px) {
  .issue-choices button { min-height: 44px; min-width: 44px; }
}
@media (min-width: 821px) {
  .ai-news-hero { height: auto; min-height: 96px; }
  .ai-news-hero-content { flex-wrap: wrap; }
  .ai-news-date-trigger { white-space: nowrap; }
  .ai-news-toolbar { flex-wrap: wrap; max-width: 100%; }
  .ai-news-footer { flex-wrap: wrap; }
  .ai-news-footer > div:last-child { flex-shrink: 0; }
}
@media (min-width: 1024px) and (max-width: 1079px) {
  .ai-news-searchbox input { width: 144px; }
}

.ai-news-back-to-top {
  position: fixed;
  right: max(20px, env(safe-area-inset-right));
  bottom: max(20px, env(safe-area-inset-bottom));
  z-index: 40;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 44px;
  height: 44px;
  padding: 0 12px;
  border: 1px solid #99d5ca;
  border-radius: 12px;
  background: #f0fdfa;
  color: #0f766e;
  box-shadow: 0 4px 16px rgb(15 118 110 / 12%);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  touch-action: manipulation;
}
.ai-news-back-to-top:hover { background: #ccfbf1; border-color: #5ebcaf; }
.ai-news-back-to-top:focus-visible { outline: 2px solid #0d9488; outline-offset: 3px; }
:global(html.dark .ai-news-back-to-top) { color: #99f6e4; background: #163c37; border-color: #39786d; }
:global(html.dark .ai-news-back-to-top:hover) { background: #205148; }

.text-2xs {
  font-size: 0.7rem;
}
.border-l-3 {
  border-left-width: 3px;
}

.btn-teal {
  background-color: #0f766e;
  border-color: #0f766e;
}
.btn-teal:hover {
  background-color: #0d645d;
  border-color: #0d645d;
}

/* Lightbox 渐变动画 */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

/* AI 早报移动端：阅读页采用浏览器自然滚动，PC 内部滚动保持不变。 */
@media (max-width: 820px),
  (hover: none) and (pointer: coarse) and
  (orientation: landscape) and
  (max-width: 960px) and (max-height: 500px) {
  .ai-news-back-to-top { right: max(12px, env(safe-area-inset-right)); bottom: calc(16px + env(safe-area-inset-bottom)); width: 44px; padding: 0; }
  .ai-news-back-to-top > span { display: none; }
  .ai-news-scroll, .ai-news-search-view { scroll-margin-top: calc(68px + env(safe-area-inset-top)); }
  .ai-news-container {
    width: 100%;
    max-width: 720px;
    height: auto;
    min-height: 0;
    margin: 0 auto;
    padding: 0 0 calc(12px + env(safe-area-inset-bottom));
    overflow: visible;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC",
      "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif;
  }

  .ai-news-loading,
  .ai-news-error,
  .ai-news-shell,
  .ai-news-main,
  .ai-news-search-view,
  .ai-news-reading-view,
  .ai-news-reading-column,
  .ai-news-scroll {
    height: auto;
    min-height: 0;
    overflow: visible;
  }

  .ai-news-loading,
  .ai-news-error {
    min-height: 320px;
  }

  .ai-news-loading-panel {
    min-width: 0;
    padding: 16px;
    gap: 16px;
  }

  .ai-news-loading-panel > div:nth-child(2) {
    flex-wrap: wrap;
    gap: 8px;
  }

  .ai-news-main {
    width: 100%;
    border-radius: 18px;
  }

  .ai-news-search-view {
    padding: 14px;
  }

  .ai-news-search-header {
    align-items: stretch;
    flex-direction: column;
    gap: 12px;
    margin-bottom: 16px;
  }

  .ai-news-search-header > div {
    min-width: 0;
  }

  .ai-news-search-header p {
    overflow-wrap: anywhere;
  }

  .ai-news-search-header > button {
    width: 100%;
  }

  .ai-news-search-results {
    width: 100%;
    max-width: none;
  }

  .ai-news-search-results > :not([hidden]) ~ :not([hidden]) {
    margin-top: 12px;
  }

  .ai-news-card {
    min-width: 0;
    padding: 14px;
    transform: none !important;
  }

  .ai-news-result-date {
    display: inline-flex;
    min-height: 44px;
    align-items: center;
    padding-inline: 10px;
  }

  .ai-news-card-title {
    min-width: 0;
    flex-wrap: wrap;
    gap: 6px;
    font-size: 16px;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  .ai-news-card-title > a,
  .ai-news-card-title > span:last-child {
    min-width: 0;
    flex: 1 1 220px;
    flex-wrap: wrap;
    overflow-wrap: anywhere;
  }

  .ai-news-card-title > a {
    min-height: 44px;
    align-items: center;
  }

  .ai-news-summary,
  .ai-news-copy,
  .ai-news-search-card > div:not(.ai-news-image-grid):not(.ai-news-related-links) {
    font-size: 14px;
    line-height: 1.65;
    overflow-wrap: anywhere;
  }

  .ai-news-image-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
  }

  .ai-news-image-button {
    width: 100%;
    max-width: none;
    max-height: 320px;
    padding: 0;
    text-align: left;
  }

  .ai-news-image-button img {
    display: block;
    width: 100%;
    height: 100%;
    max-height: 320px;
    object-fit: contain;
    transform: none !important;
  }

  .ai-news-related-links {
    align-items: stretch;
  }

  .ai-news-related-links > span:first-child {
    width: 100%;
    margin-right: 0;
  }

  .ai-news-related-links > a {
    min-height: 44px;
    max-width: 100%;
    padding: 8px 12px;
  }

  .ai-news-related-links > a > span {
    max-width: min(240px, calc(100vw - 112px));
  }

  .ai-news-empty-search,
  .ai-news-empty {
    min-height: 300px;
    padding: 40px 16px;
  }

  .ai-news-empty-search p:last-child,
  .ai-news-empty p:last-child {
    font-size: 13px;
    line-height: 1.5;
  }

  .ai-news-reading-view {
    display: block;
  }

  .ai-news-scroll {
    padding-bottom: 0;
    scroll-behavior: smooth;
  }

  .ai-news-hero {
    height: auto;
    min-height: 0;
    align-items: stretch;
  }

  .ai-news-hero-content {
    align-items: stretch !important;
    flex-direction: column !important;
    gap: 12px !important;
    padding: 14px 12px !important;
  }

  .ai-news-issue-selector {
    min-width: 0;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .ai-news-date-badge {
    font-size: 11px;
    line-height: 1.25;
  }

  .ai-news-date-dropdown {
    min-width: 0;
    flex: 1 1 220px;
  }

  .ai-news-date-trigger {
    width: 100%;
    min-height: 44px;
    justify-content: space-between;
    font-size: 18px !important;
    line-height: 1.3;
    text-align: left;
  }

  .ai-news-date-trigger > span {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .ai-news-toolbar {
    width: 100%;
    min-width: 0;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .ai-news-video-links {
    min-width: 0;
    flex: 1 1 auto;
    gap: 8px;
  }

  .ai-news-video-link {
    min-height: 44px;
    padding-inline: 12px;
    font-size: 12px;
  }

  .ai-news-refresh,
  .ai-news-search-clear {
    width: 44px;
    min-width: 44px;
    height: 44px;
    min-height: 44px;
    padding: 0;
  }

  .ai-news-searchbox {
    width: 100%;
    flex: 1 0 100%;
  }

  .ai-news-searchbox input {
    width: 100% !important;
    height: 44px;
    padding-right: 48px;
    padding-left: 38px;
    font-size: 16px;
  }

  .ai-news-search-clear {
    right: 0;
    justify-content: center;
  }

  .ai-news-overview-wrap,
  .ai-news-feed {
    width: 100%;
    max-width: none;
    padding-inline: 12px;
  }

  .ai-news-feed > :not([hidden]) ~ :not([hidden]) {
    margin-top: 28px;
  }

  .ai-news-feed section,
  .ai-news-card {
    scroll-margin-top: calc(68px + env(safe-area-inset-top));
  }

  .ai-news-category-header {
    min-width: 0;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 12px;
  }

  .ai-news-category-header h2 {
    min-width: 0;
    font-size: 16px;
    overflow-wrap: anywhere;
  }

  .ai-news-feed section > div:last-child > :not([hidden]) ~ :not([hidden]) {
    margin-top: 12px;
  }

  .ai-news-footer {
    align-items: stretch !important;
    flex-direction: column !important;
    gap: 8px;
    padding: 14px 12px calc(14px + env(safe-area-inset-bottom));
    font-size: 12px;
    line-height: 1.5;
  }

  .ai-news-footer > div:first-child {
    align-items: flex-start;
  }

  .ai-news-footer > div:last-child {
    width: 100%;
    justify-content: flex-start;
    gap: 8px;
  }

  .ai-news-footer a {
    display: inline-flex;
    min-height: 44px;
    align-items: center;
    padding-inline: 8px;
  }

  .ai-news-desktop-toc {
    display: none !important;
  }

  .ai-news-container button,
  .ai-news-container a {
    touch-action: manipulation;
  }

  .ai-news-container button {
    min-height: 44px;
  }

  .ai-news-container button:active:not(:disabled),
  .ai-news-container a:active {
    opacity: 0.76;
  }

  .ai-news-container :is(button, a, input):focus-visible {
    outline: 2px solid rgb(13 148 136);
    outline-offset: 2px;
  }

  .ai-news-lightbox {
    z-index: 50;
    padding: max(12px, env(safe-area-inset-top))
      max(12px, env(safe-area-inset-right))
      max(12px, env(safe-area-inset-bottom))
      max(12px, env(safe-area-inset-left));
    cursor: default;
  }

  .ai-news-lightbox-dialog {
    width: 100%;
    height: 100%;
  }

  .ai-news-lightbox-dialog > img {
    max-width: 100%;
    max-height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
    border-radius: 12px;
  }

  .ai-news-lightbox-close {
    top: max(4px, env(safe-area-inset-top));
    right: max(4px, env(safe-area-inset-right));
    width: 44px;
    min-width: 44px;
    height: 44px;
    min-height: 44px;
    padding: 0;
    transform: none !important;
  }

  .ai-news-overview-trigger {
    min-height: 44px;
    padding: 10px 12px;
    gap: 7px;
  }
}

@media (max-width: 359.98px) {
  .ai-news-search-view,
  .ai-news-card {
    padding: 12px;
  }

  .ai-news-date-badge {
    width: fit-content;
  }

  .ai-news-date-dropdown {
    flex-basis: 100%;
  }

  .ai-news-video-links {
    flex-basis: 100%;
  }

  .ai-news-video-link {
    flex: 1 1 auto;
    justify-content: center;
  }
}

@media (hover: none) and (pointer: coarse) and
  (orientation: landscape) and
  (min-width: 560px) and (max-width: 960px) and (max-height: 500px) {
  .ai-news-container {
    max-width: none;
  }

  .ai-news-hero-content {
    align-items: center !important;
    flex-direction: row !important;
  }

  .ai-news-issue-selector {
    flex: 1 1 44%;
  }

  .ai-news-toolbar {
    width: auto;
    flex: 1 1 48%;
    justify-content: flex-end;
  }

  .ai-news-searchbox {
    min-width: 220px;
    flex: 1 1 220px;
  }

  .ai-news-image-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (prefers-reduced-motion: reduce) {
  .ai-news-container *,
  .ai-news-container *::before,
  .ai-news-container *::after {
    scroll-behavior: auto !important;
    transition-duration: 0.01ms !important;
  }

  .ai-news-container .animate-pulse {
    animation: none !important;
  }
}
/* 移动长文：减少多层横向留白，正文使用完整对比度。 */
@media (max-width: 820px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .ai-news-main { background: var(--mobile-surface); border-color: var(--mobile-border); box-shadow: var(--mobile-card-shadow); }
  .ai-news-hero {
    background: radial-gradient(ellipse at 100% 0, var(--mobile-glow-blue), transparent 65%), radial-gradient(ellipse at 0 0, var(--mobile-glow-teal), transparent 65%), var(--mobile-surface);
    border-bottom: 1px solid var(--mobile-border);
    border-radius: 18px 18px 0 0;
  }
  .ai-news-feed, .ai-news-overview-wrap { padding-inline: 10px; }
  .ai-news-card { padding: 14px 12px; background: var(--mobile-surface-soft); border-color: var(--mobile-border); }
  .ai-news-card-title { font-size: 17px; line-height: 1.55; color: var(--mobile-text); }
  .ai-news-summary, .ai-news-copy,
  .ai-news-search-card > div:not(.ai-news-image-grid):not(.ai-news-related-links) {
    font-size: 16px; line-height: 1.85; color: var(--mobile-text); font-style: normal;
  }
  .ai-news-date-badge, .ai-news-category-header > span { font-size: 12px; }
  .ai-news-container .text-slate-400 { color: var(--mobile-muted); }
  .ai-news-summary :deep(a), .ai-news-copy :deep(a) { color: var(--mobile-accent); text-decoration: underline; text-underline-offset: 3px; }
}
</style>
