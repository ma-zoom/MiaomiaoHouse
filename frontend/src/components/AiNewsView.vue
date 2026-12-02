<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from "vue";
import {
  ArrowUpToLine,
  Calendar,
  ChevronRight,
  ChevronDown,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  X
} from "@lucide/vue";
import { getAiNewsRss, refreshAiNewsRss } from "../api/client.js";

const props = defineProps({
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
const rawXml = ref("");
const parsedIssues = ref([]); // 结构化早报列表：{ date, coverImage, videoLinks, categories: [{ name, items: [...] }] }
const selectedDate = ref(""); // 当前选中的日期
const searchQuery = ref("");
const tocSearchQuery = ref(""); // 右侧导读大纲搜索关键词
const activeImage = ref(""); // 用于灯箱大图预览的图片URL
const activeNewsId = ref(""); // 当前正滚动在视窗中的新闻ID
const showOverviewTOC = ref(false); // 控制顶部手风琴大纲折叠状态
const isDateDropdownOpen = ref(false); // 控制顶部日期下拉菜单展示状态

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
  const container = newsScrollRef.value;
  showBackToTop.value = Boolean(container && (usesNaturalPageScroll()
    ? container.getBoundingClientRect().top < -240
    : container.scrollTop > 240));
}

function backToTop() {
  const container = newsScrollRef.value;
  if (!container) return;
  if (usesNaturalPageScroll()) {
    container.scrollIntoView({ behavior: getNewsScrollBehavior(), block: "start" });
  } else {
    container.scrollTo({ top: 0, behavior: getNewsScrollBehavior() });
  }
  activeNewsId.value = "";
}

watch([newsScrollRef, selectedDate, searchQuery], updateBackToTop, { flush: "post" });

// 切换下拉选择器显隐
function toggleDateDropdown() {
  isDateDropdownOpen.value = !isDateDropdownOpen.value;
}

// 捕获点击外部区域进行下拉框自收起
function handleGlobalClick(e) {
  const container = document.getElementById("date-dropdown-container");
  if (container && !container.contains(e.target)) {
    isDateDropdownOpen.value = false;
  }
}

// 格式化展示的日期 (比如 今天、昨天、6月28日 周日)
function formatIssueDate(dateStr) {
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
      return `${month}月${day}日 ${dayOfWeek}`;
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
  rawXml.value = xmlText;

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
    console.error("加载 AI 早报失败:", error);
    errorMessage.value = error.message || "无法拉取早报内容，请稍后再试。";
  } finally {
    isLoading.value = false;
  }
}

const isRefreshing = ref(false);
const refreshError = ref("");
const showRefreshToast = ref(false);
let toastTimeout = null;

// 手动刷新早报数据
async function handleManualRefresh() {
  if (isRefreshing.value) return;
  isRefreshing.value = true;
  refreshError.value = "";
  try {
    const xmlText = await refreshAiNewsRss(props.sessionToken);
    // 手动刷新可能新增了今天的早报，刷新成功后始终展示最新一期。
    renderRssData(xmlText, true);
    
    // 显示成功 Toast 提示
    showRefreshToast.value = true;
    if (toastTimeout) clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      showRefreshToast.value = false;
    }, 3000);
  } catch (error) {
    console.error("强制手动刷新早报失败:", error);
    refreshError.value = error.message || "网络异常，刷新失败。";
    setTimeout(() => {
      refreshError.value = "";
    }, 4000);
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

// 右侧导读大纲搜索结果：分类名命中时保留整个分类，资讯命中时仅保留对应条目。
const filteredTocCategories = computed(() => {
  if (!currentIssue.value) return [];

  const query = tocSearchQuery.value.trim().toLowerCase();
  if (!query) return currentIssue.value.categories;

  return currentIssue.value.categories
    .map((category) => {
      const categoryMatches = category.name.toLowerCase().includes(query);
      const items = categoryMatches
        ? category.items
        : category.items.filter((item) =>
            `${item.id} ${item.title}`.toLowerCase().includes(query)
          );

      return { ...category, items };
    })
    .filter((category) => category.items.length > 0);
});

// 侧边栏日期列表（如果是搜索状态，只显示有搜索结果对应的日期；或者仅显示全部日期）
const sidebarIssues = computed(() => {
  return parsedIssues.value;
});

// 分类快捷导航定位
function scrollToCategory(catName) {
  const elementId = `cat-${catName}`;
  const container = document.getElementById("news-body-scroll");
  const element = document.getElementById(elementId);
  if (element && usesNaturalPageScroll()) {
    element.scrollIntoView({ behavior: getNewsScrollBehavior(), block: "start" });
    return;
  }
  if (container && element) {
    const targetTop = element.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
    container.scrollTo({
      top: targetTop - 16,
      behavior: getNewsScrollBehavior()
    });
  }
}

// 具体新闻快讯平滑定位
function scrollToNews(newsId) {
  const cleanId = newsId.replace("#", "");
  const elementId = `news-${cleanId}`;
  const container = document.getElementById("news-body-scroll");
  const element = document.getElementById(elementId);
  if (element && usesNaturalPageScroll()) {
    element.scrollIntoView({ behavior: getNewsScrollBehavior(), block: "start" });
    activeNewsId.value = newsId;
    return;
  }
  if (container && element) {
    const targetTop = element.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
    container.scrollTo({
      top: targetTop - 16,
      behavior: getNewsScrollBehavior()
    });
    activeNewsId.value = newsId;
  }
}

// 监听滚动进行大纲目录高亮追踪
function handleScroll(e) {
  if (!currentIssue.value) return;

  const container = e.target;
  const containerTop = container.getBoundingClientRect().top;
  let matchedId = "";

  currentIssue.value.categories.forEach((cat) => {
    cat.items.forEach((item) => {
      const cleanId = item.id.replace("#", "");
      const el = document.getElementById(`news-${cleanId}`);
      if (el) {
        const elRect = el.getBoundingClientRect();
        const diff = elRect.top - containerTop;

        // 如果卡片在滚动区域内（顶端在顶部 120 像素内，且没有完全滚出顶部）
        if (diff <= 120 && diff > -elRect.height + 20) {
          matchedId = item.id;
        }
      }
    });
  });

  if (matchedId) {
    activeNewsId.value = matchedId;
  }
}

// 切换到具体日期并清空检索条件
function selectIssueDate(dateStr) {
  selectedDate.value = dateStr;
  searchQuery.value = ""; // 切回杂志视图
  tocSearchQuery.value = "";
  activeNewsId.value = ""; // 重置活跃标题
  showOverviewTOC.value = false; // 折叠顶部大纲
  isDateDropdownOpen.value = false; // 关闭下拉菜单
}

onMounted(() => {
  void fetchAndParseRss();
  window.addEventListener("click", handleGlobalClick);
  window.addEventListener("scroll", updateBackToTop, { capture: true, passive: true });
  window.addEventListener("resize", updateBackToTop);
});

onBeforeUnmount(() => {
  window.removeEventListener("click", handleGlobalClick);
  window.removeEventListener("scroll", updateBackToTop, true);
  window.removeEventListener("resize", updateBackToTop);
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

    <!-- 2. 出错提示 -->
    <div v-else-if="errorMessage" class="ai-news-error flex flex-col items-center justify-center h-full p-8 text-center bg-white/50 backdrop-blur rounded-2xl border border-slate-200/50" role="alert">
      <div class="p-4 bg-rose-50 text-rose-500 rounded-full mb-4">
        <X :size="32" />
      </div>
      <h3 class="text-lg font-bold text-slate-800 mb-2">获取早报失败</h3>
      <p class="text-slate-500 text-sm max-w-md mb-6">{{ errorMessage }}</p>
      <button type="button" class="btn btn-teal text-white px-6 rounded-xl shadow-lg shadow-teal-500/20" @click="fetchAndParseRss">
        重新加载
      </button>
    </div>

    <!-- 3. 正常主页面 -->
    <div v-else class="ai-news-shell flex h-full overflow-hidden">
      <!-- 主体：内容展示区 -->
      <main class="ai-news-main flex-1 flex flex-col bg-white/70 backdrop-blur-md border border-slate-200/50 rounded-2xl overflow-hidden relative">
        
        <!-- B1. 全局搜索结果视图 -->
        <div v-if="searchQuery" ref="newsScrollRef" class="ai-news-search-view flex-1 flex flex-col overflow-y-auto p-6">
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
              :key="`${item.issueDate}-${item.id}`"
              class="ai-news-card ai-news-search-card group relative bg-slate-50/70 hover:bg-slate-50 border border-slate-200/40 rounded-2xl p-5 hover:-translate-y-0.5 hover:shadow-md transition-all duration-300"
            >
              <!-- 日期与分类角标 -->
              <div class="flex items-center gap-2 mb-3">
                <button
                  type="button"
                  class="ai-news-result-date cursor-pointer text-xs font-bold text-teal-600 bg-teal-50 px-2 py-0.5 rounded hover:bg-teal-100"
                  title="点击跳转此日早报"
                  @click="selectIssueDate(item.issueDate)"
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
                  @click="activeImage = img"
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

        <!-- B2. 日期杂志阅读视图 -->
        <div v-else-if="currentIssue" class="ai-news-reading-view flex-1 flex overflow-hidden">
          
          <!-- 左侧主体内容及页脚包裹区 -->
          <div class="ai-news-reading-column flex-1 flex flex-col overflow-hidden">
            
            <!-- 面板滚动区 -->
            <div ref="newsScrollRef" class="ai-news-scroll flex-1 overflow-y-auto space-y-6 pb-12 scroll-smooth" id="news-body-scroll" @scroll="handleScroll">
              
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
                    <div class="ai-news-date-dropdown relative" id="date-dropdown-container">
                      <button 
                        type="button"
                        class="ai-news-date-trigger flex items-center gap-1.5 text-lg md:text-xl font-extrabold tracking-tight text-slate-850 focus:outline-none hover:text-teal-600 transition-colors"
                        aria-controls="ai-news-date-menu"
                        :aria-expanded="isDateDropdownOpen"
                        @click.stop="toggleDateDropdown"
                      >
                        <span>AI 早报 {{ currentIssue.date }}</span>
                        <ChevronDown :size="16" class="mt-0.5 text-slate-450 transition-transform duration-300" :class="{ 'rotate-180': isDateDropdownOpen }" />
                      </button>
                      
                      <!-- 下拉菜单，最近一周的早报列表 -->
                      <div 
                        v-show="isDateDropdownOpen"
                        id="ai-news-date-menu"
                        class="ai-news-date-menu absolute left-0 mt-2 w-64 bg-white/95 backdrop-blur-md text-slate-800 rounded-xl shadow-xl shadow-slate-200/50 border border-slate-200/50 p-1.5 z-30"
                        role="menu"
                        aria-label="最近一周早报"
                      >
                        <button
                          v-for="issue in sidebarIssues"
                          :key="issue.date"
                          type="button"
                          class="w-full text-left px-3 py-2 text-xs rounded-lg hover:bg-teal-50 hover:text-teal-700 transition-colors flex items-center justify-between outline-none whitespace-nowrap"
                          :class="[selectedDate === issue.date ? 'text-teal-700 font-bold bg-teal-50/50' : 'text-slate-600']"
                          role="menuitemradio"
                          :aria-checked="selectedDate === issue.date"
                          @click="selectIssueDate(issue.date)"
                        >
                          <div class="flex items-center gap-2">
                            <span class="w-1.5 h-1.5 rounded-full" :class="[selectedDate === issue.date ? 'bg-teal-500 animate-pulse' : 'bg-slate-300']"></span>
                            <span class="font-mono">{{ issue.date }}</span>
                          </div>
                          <span 
                            class="text-2xs font-medium"
                            :class="[selectedDate === issue.date ? 'text-teal-600' : 'text-slate-400']"
                          >
                            {{ formatIssueDate(issue.date) }}
                          </span>
                        </button>
                      </div>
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

              <!-- 顶部折叠快讯大纲目录 (小屏友好，大屏辅助) -->
              <div class="ai-news-overview-wrap px-6 flex-shrink-0">
                <div class="ai-news-overview bg-slate-50 border border-slate-200/40 rounded-2xl hover:bg-slate-100/30 transition-all duration-300">
                  <button
                    type="button"
                    class="ai-news-overview-trigger w-full px-5 py-3.5 flex items-center justify-between text-left font-bold text-slate-800 text-sm focus:outline-none"
                    aria-controls="ai-news-overview-content"
                    :aria-expanded="showOverviewTOC"
                    @click="showOverviewTOC = !showOverviewTOC"
                  >
                    <div class="flex items-center gap-2">
                      <Sparkles class="text-teal-500" :size="16" />
                      <span>今日快讯大纲目录</span>
                      <span class="text-2xs font-normal text-slate-400">
                        (共包含 {{ currentIssue.categories.reduce((acc, cat) => acc + cat.items.length, 0) }} 条快讯)
                      </span>
                    </div>
                    <div class="flex items-center gap-3">
                      <!-- 收起时展示分类的小徽章 -->
                      <div v-if="!showOverviewTOC" class="hidden sm:flex gap-1.5">
                        <span
                          v-for="cat in currentIssue.categories"
                          :key="cat.name"
                          class="px-2 py-0.5 bg-white border border-slate-200/60 rounded-md text-2xs text-slate-500"
                        >
                          {{ cat.name }}
                        </span>
                      </div>
                      <ChevronRight
                        :size="16"
                        class="text-slate-400 transition-transform duration-300"
                        :class="{ 'rotate-90': showOverviewTOC }"
                      />
                    </div>
                  </button>

                  <div v-show="showOverviewTOC" id="ai-news-overview-content" class="ai-news-overview-content border-t border-slate-200/40 p-4">
                    <div class="ai-news-overview-grid grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div v-for="cat in currentIssue.categories" :key="cat.name" class="space-y-2">
                        <!-- 大类标题 -->
                        <button
                          type="button"
                          class="text-xs font-bold text-slate-800 hover:text-teal-600 flex items-center gap-1.5 outline-none"
                          @click="scrollToCategory(cat.name)"
                        >
                          <span class="w-1.5 h-3 rounded-sm bg-teal-500"></span>
                          <span>{{ cat.name }}</span>
                        </button>
                        <!-- 子标题条目 -->
                        <nav class="space-y-1 pl-3 border-l border-slate-200/50" aria-label="大纲细目">
                          <button
                            v-for="item in cat.items"
                            :key="item.id"
                            type="button"
                            class="w-full text-left text-xs py-1.5 px-2 rounded-lg hover:bg-white text-slate-500 hover:text-teal-600 transition-all flex items-start gap-1.5 outline-none"
                            @click="scrollToNews(item.id)"
                          >
                            <span class="font-mono text-slate-400/80 text-2xs mt-0.5">{{ item.id }}</span>
                            <span class="line-clamp-1 flex-1">{{ item.title }}</span>
                          </button>
                        </nav>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- 新闻快讯流 -->
              <div class="ai-news-feed px-6 space-y-10 max-w-4xl">
                <section
                  v-for="cat in currentIssue.categories"
                  :key="cat.name"
                  :id="`cat-${cat.name}`"
                  class="scroll-mt-6"
                >
                  <!-- 类别横幅 -->
                  <div class="ai-news-category-header flex items-center gap-3 border-b border-slate-100 pb-3 mb-5">
                    <div class="w-2.5 h-5 rounded-sm bg-gradient-to-b from-teal-500 to-emerald-400"></div>
                    <h2 class="text-base font-extrabold text-slate-800 uppercase tracking-wide">
                      {{ cat.name }}
                    </h2>
                    <span class="text-2xs font-bold text-slate-400">
                      {{ cat.items.length }} 篇资讯
                    </span>
                  </div>

                  <!-- 类别内的新闻流 -->
                  <div class="space-y-6">
                    <article
                      v-for="item in cat.items"
                      :key="item.id"
                      :id="`news-${item.id.replace('#', '')}`"
                      class="ai-news-card group relative bg-slate-50/40 hover:bg-slate-50/90 border border-slate-200/30 rounded-2xl p-5 hover:-translate-y-0.5 hover:shadow-md hover:shadow-slate-100 transition-all duration-300"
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
                          @click="activeImage = img"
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

          <!-- 右侧大纲 TOC 目录树栏 (lg以上可见) -->
          <aside class="ai-news-desktop-toc hidden lg:flex w-96 flex-col flex-shrink-0 border-l border-slate-100 bg-slate-50/10 p-4 overflow-y-auto">
            <div class="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 px-2 flex items-center gap-1.5">
              <FileText :size="12" />
              <span>导读大纲</span>
            </div>

            <div class="relative mb-4 px-2">
              <span class="absolute inset-y-0 left-4 flex items-center pointer-events-none text-slate-400">
                <Search :size="13" />
              </span>
              <input
                v-model="tocSearchQuery"
                type="text"
                placeholder="搜索导读..."
                aria-label="搜索右侧导读大纲"
                class="w-full h-8 rounded-lg border border-slate-200 bg-white/80 pl-8 pr-7 text-xs text-slate-700 placeholder-slate-400 outline-none transition-colors focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
              />
              <button
                v-if="tocSearchQuery"
                type="button"
                class="absolute inset-y-0 right-4 flex items-center text-slate-400 hover:text-slate-700"
                title="清除导读搜索"
                aria-label="清除导读搜索"
                @click="tocSearchQuery = ''"
              >
                <X :size="12" />
              </button>
            </div>
            
            <div v-if="filteredTocCategories.length > 0" class="space-y-4">
              <div v-for="cat in filteredTocCategories" :key="cat.name" class="space-y-1.5">
                <!-- 大类标题跳转 -->
                <button
                  type="button"
                  class="w-full text-left text-xs font-bold text-slate-700 hover:text-teal-600 flex items-center gap-1.5 px-2 py-1 outline-none transition-colors"
                  @click="scrollToCategory(cat.name)"
                >
                  <span class="w-1.5 h-1.5 rounded-full bg-teal-500"></span>
                  <span>{{ cat.name }}</span>
                </button>
                
                <!-- 新闻细目大纲链接 -->
                <nav class="space-y-1 pl-2.5 border-l border-slate-200/80 ml-2" aria-label="侧边大纲">
                  <button
                    v-for="item in cat.items"
                    :key="item.id"
                    type="button"
                    class="w-full text-left text-2xs py-1 px-2 rounded-lg transition-all duration-200 leading-normal flex items-start gap-1.5 outline-none"
                    :class="[
                      activeNewsId === item.id
                        ? 'text-teal-600 bg-teal-500/10 font-bold border-r-2 border-teal-500'
                        : 'hover:bg-slate-100/60 text-slate-500 hover:text-teal-600'
                    ]"
                    @click="scrollToNews(item.id)"
                  >
                    <span class="font-mono text-slate-400/80 flex-shrink-0 mt-0.5">{{ item.id }}</span>
                    <span class="line-clamp-2">{{ item.title }}</span>
                  </button>
                </nav>
              </div>
            </div>

            <div v-else class="flex flex-1 flex-col items-center justify-center px-5 pb-12 text-center">
              <Search :size="20" class="mb-2 text-slate-300" />
              <p class="text-xs font-medium text-slate-500">未找到匹配导读</p>
              <p class="mt-1 text-2xs text-slate-400">试试资讯标题、编号或分类名称</p>
            </div>
          </aside>
        </div>

        <!-- B3. 暂无早报数据 -->
        <div v-else class="ai-news-empty flex-1 flex flex-col items-center justify-center text-center p-8" role="status">
          <div class="p-4 bg-slate-50 text-slate-400 rounded-full mb-3">
            <Calendar :size="28" />
          </div>
          <p class="text-slate-800 font-bold mb-1">暂无早报数据</p>
          <p class="text-slate-500 text-xs">可能上游源目前没有包含最新的早报条目。</p>
        </div>
      </main>
    </div>

    <Teleport to="body">
      <button
        v-if="showBackToTop && !isLoading && !errorMessage && !activeImage"
        type="button"
        class="ai-news-back-to-top"
        title="回到文档顶部"
        aria-label="回到文档顶部"
        @click="backToTop"
      >
        <ArrowUpToLine :size="18" aria-hidden="true" />
        <span>回到顶部</span>
      </button>
    </Teleport>

    <!-- 4. 高清图片灯箱弹窗 (Lightbox) -->
    <Transition name="fade">
      <div
        v-if="activeImage"
        class="ai-news-lightbox fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md cursor-zoom-out"
        role="dialog"
        aria-modal="true"
        aria-label="新闻图片大图预览"
        @click="activeImage = ''"
      >
        <!-- 弹窗大图 -->
        <div class="ai-news-lightbox-dialog relative max-w-full max-h-full flex items-center justify-center" @click.stop>
          <img
            :src="activeImage"
            alt="大图预览"
            class="max-w-[92vw] max-h-[88vh] object-contain rounded-2xl shadow-2xl border border-white/10"
          />
          <!-- 关闭按钮 -->
          <button
            type="button"
            class="ai-news-lightbox-close absolute -top-3 -right-3 md:-top-4 md:-right-4 p-2 bg-slate-900/90 text-white rounded-full hover:bg-slate-800 hover:scale-105 border border-white/20 transition-all cursor-pointer shadow-lg"
            title="关闭大图"
            aria-label="关闭大图预览"
            @click="activeImage = ''"
          >
            <X :size="20" />
          </button>
        </div>
      </div>
    </Transition>

    <!-- 5. 刷新成功与错误轻量级弹出提示 (Toast) -->
    <Transition name="toast-fade">
      <div 
        v-if="showRefreshToast" 
        class="ai-news-toast ai-news-toast--success fixed top-6 left-1/2 -translate-x-1/2 z-[9999] bg-teal-600/95 backdrop-blur-md text-white px-5 py-3 rounded-xl shadow-2xl shadow-teal-900/10 border border-teal-500/25 text-xs font-bold flex items-center gap-2 transition-all duration-300"
        role="status"
        aria-live="polite"
      >
        <Sparkles :size="14" class="text-teal-200" />
        <span>AI 早报数据已刷新到最新！</span>
      </div>
    </Transition>

    <Transition name="toast-fade">
      <div 
        v-if="refreshError" 
        class="ai-news-toast ai-news-toast--error fixed top-6 left-1/2 -translate-x-1/2 z-[9999] bg-rose-600/95 backdrop-blur-md text-white px-5 py-3 rounded-xl shadow-2xl shadow-rose-900/10 border border-rose-500/25 text-xs font-bold flex items-center gap-2 transition-all duration-300"
        role="alert"
        aria-live="assertive"
      >
        <X :size="14" class="text-rose-200" />
        <span>{{ refreshError }}</span>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.ai-news-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  overflow: hidden;
  padding: 0.25rem 1.5rem;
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

/* Toast 弹出渐变动画 */
.toast-fade-enter-active,
.toast-fade-leave-active {
  transition: opacity 0.25s cubic-bezier(0.4, 0, 0.2, 1), transform 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}
.toast-fade-enter-from,
.toast-fade-leave-to {
  opacity: 0;
  transform: translate(-50%, -12px);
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
    max-height: none;
    padding: 0;
    background: transparent;
    text-align: left;
  }

  .ai-news-image-button img {
    display: block;
    width: 100%;
    height: auto;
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

  .ai-news-date-menu {
    right: 0;
    left: auto;
    width: min(280px, calc(100vw - 52px));
    max-height: min(52dvh, 360px);
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
  }

  .ai-news-date-menu > button {
    min-height: 44px;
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

  .ai-news-overview-trigger {
    min-height: 52px;
    gap: 8px;
    padding: 10px 12px;
  }

  .ai-news-overview-trigger > div:first-child {
    min-width: 0;
    flex-wrap: wrap;
    gap: 6px;
  }

  .ai-news-overview-trigger .text-2xs {
    width: 100%;
    padding-left: 22px;
    font-size: 11px;
    line-height: 1.4;
  }

  .ai-news-overview-content {
    padding: 10px;
  }

  .ai-news-overview-grid {
    grid-template-columns: minmax(0, 1fr) !important;
    gap: 12px !important;
  }

  .ai-news-overview-grid button {
    min-height: 44px;
    padding-block: 8px;
    font-size: 13px;
    line-height: 1.45;
  }

  .ai-news-overview-grid nav button > span:last-child {
    -webkit-line-clamp: 2;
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

  .ai-news-toast {
    top: auto !important;
    right: 16px;
    bottom: calc(16px + env(safe-area-inset-bottom));
    left: 16px !important;
    z-index: 50;
    width: fit-content;
    max-width: calc(100vw - 32px);
    margin-inline: auto;
    padding: 12px 14px;
    transform: none !important;
    font-size: 13px;
    line-height: 1.4;
  }

  .toast-fade-enter-from,
  .toast-fade-leave-to {
    transform: translateY(12px) !important;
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

  .ai-news-date-menu {
    right: auto;
    left: 0;
    width: calc(100vw - 60px);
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
  .ai-news-date-badge, .ai-news-category-header > span, .ai-news-overview-trigger .text-2xs { font-size: 12px; }
  .ai-news-container .text-slate-400 { color: var(--mobile-muted); }
  .ai-news-summary :deep(a), .ai-news-copy :deep(a) { color: var(--mobile-accent); text-decoration: underline; text-underline-offset: 3px; }
}
</style>
