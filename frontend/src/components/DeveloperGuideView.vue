<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ArrowUp, BookOpen, ChevronDown, ChevronUp, Command, ExternalLink, GitBranch, ListTree, Search, Terminal, X } from "@lucide/vue";
import MarkdownIt from "markdown-it";
import opencodeShortcutsSource from "../content/guides/opencode-shortcuts.md?raw";
import conventionalCommitsSource from "../content/guides/conventional-commits.md?raw";
import CommandLibraryView from "./CommandLibraryView.vue";

const props = defineProps({
  sessionToken: {
    type: String,
    required: true
  }
});
const route = useRoute();
const router = useRouter();

const markdown = new MarkdownIt({
  html: false,
  linkify: true,
  typographer: false
});

markdown.renderer.rules.table_open = () => '<div class="guide-table-scroll"><table>\n';
markdown.renderer.rules.table_close = () => "</table></div>\n";

const defaultLinkRenderer = markdown.renderer.rules.link_open;
markdown.renderer.rules.link_open = (tokens, index, options, env, self) => {
  const href = tokens[index].attrGet("href") || "";
  if (/^https?:\/\//i.test(href)) {
    tokens[index].attrSet("target", "_blank");
    tokens[index].attrSet("rel", "noopener noreferrer");
  }
  return defaultLinkRenderer
    ? defaultLinkRenderer(tokens, index, options, env, self)
    : self.renderToken(tokens, index, options);
};

const documentDefinitions = [
  {
    key: "opencode",
    label: "OpenCode 快捷键",
    shortLabel: "OpenCode",
    title: "OpenCode 快捷键操作指南",
    description: "从 Leader Key 到会话、模型、Agent 与输入编辑，集中整理日常最常用的 TUI 操作。",
    sourceLabel: "OpenCode 官方默认键位",
    sourceUrl: "https://opencode.ai/docs/keybinds/",
    icon: Command,
    tone: "indigo",
    badges: ["Leader Key: Ctrl+X", "TUI 默认配置"],
    source: opencodeShortcutsSource
  },
  {
    key: "conventional-commits",
    label: "Conventional Commits",
    shortLabel: "Git 提交规范",
    title: "Conventional Commits 约定式提交",
    description: "用统一的 type、scope 和说明组织提交历史，并正确标记功能、修复与破坏性变更。",
    sourceLabel: "Conventional Commits 1.0.0",
    sourceUrl: "https://www.conventionalcommits.org/en/v1.0.0/",
    icon: GitBranch,
    tone: "emerald",
    badges: ["规范版本: 1.0.0", "适配本项目示例"],
    source: conventionalCommitsSource
  }
];

function slugifyHeading(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "") || "section";
}

function renderDocument(document) {
  const environment = {};
  const tokens = markdown.parse(document.source, environment);
  const headings = [];
  const slugCounts = new Map();

  tokens.forEach((token, index) => {
    if (token.type !== "heading_open" || !["h2", "h3"].includes(token.tag)) {
      return;
    }

    const title = tokens[index + 1]?.content?.trim();
    if (!title) {
      return;
    }

    const baseSlug = slugifyHeading(title);
    const occurrence = (slugCounts.get(baseSlug) || 0) + 1;
    slugCounts.set(baseSlug, occurrence);
    const suffix = occurrence > 1 ? `-${occurrence}` : "";
    const id = `${document.key}-${baseSlug}${suffix}`;

    token.attrSet("id", id);
    headings.push({ id, title, level: Number(token.tag.slice(1)) });
  });

  return {
    ...document,
    headings,
    html: markdown.renderer.render(tokens, markdown.options, environment)
  };
}

const documents = documentDefinitions.map(renderDocument);
const tabs = [
  {
    key: "command-library",
    shortLabel: "命令库",
    icon: Terminal,
    tone: "amber"
  },
  ...documents
];
const tabKeys = new Set(tabs.map((tab) => tab.key));
const GUIDE_STICKY_OFFSET = 60;

function getDocumentKeyFromLocation() {
  const key = Array.isArray(route.query.doc) ? route.query.doc[0] : route.query.doc;
  return tabKeys.has(key) ? key : tabs[0].key;
}

const guidePageRef = ref(null);
const searchInputRef = ref(null);
const searchTriggerRef = ref(null);
const commandLibraryComponentRef = ref(null);
const activeDocumentKey = ref(getDocumentKeyFromLocation());
const activeHeadingId = ref("");
const searchOpen = ref(false);
const mobileGuide = ref(usesViewportScroll());
const searchQuery = ref("");
const searchMatchCount = ref(0);
const searchMatchIndex = ref(-1);
const searchCurrentContext = ref("");
const searchPending = ref(false);
const activeDocument = computed(() =>
  documents.find((document) => document.key === activeDocumentKey.value) || null
);
const searchResultLabel = computed(() => {
  if (searchPending.value) {
    return "…";
  }
  return searchMatchCount.value > 0
    ? `${searchMatchIndex.value + 1}/${searchMatchCount.value}`
    : "0/0";
});
const searchAnnouncement = computed(() => {
  if (searchPending.value || !searchQuery.value.trim()) {
    return "";
  }
  if (searchMatchCount.value === 0) {
    return `未找到“${searchQuery.value.trim()}”`;
  }
  return `第 ${searchMatchIndex.value + 1} 项，共 ${searchMatchCount.value} 项。${searchCurrentContext.value}`;
});

let searchMatchElements = [];
let searchMatchGroups = [];
let searchRevision = 0;

function prefersReducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

function usesViewportScroll() {
  return window.matchMedia?.("(max-width: 820px)").matches === true;
}

function scrollGuideTo(top, behavior) {
  const options = {
    top: Math.max(0, top),
    behavior: behavior || (prefersReducedMotion() ? "auto" : "smooth")
  };
  if (usesViewportScroll()) {
    window.scrollTo(options);
  } else {
    guidePageRef.value?.scrollTo(options);
  }
}

function cancelGuideScroll() {
  if (usesViewportScroll()) {
    window.scrollTo({ top: window.scrollY, behavior: "auto" });
  } else if (guidePageRef.value) {
    guidePageRef.value.scrollTo({ top: guidePageRef.value.scrollTop, behavior: "auto" });
  }
}

async function selectDocument(documentKey, options = {}) {
  if (!tabKeys.has(documentKey)) {
    return;
  }

  if (options.updateHistory !== false && activeDocumentKey.value !== documentKey) {
    try {
      const failure = await router.push({ name: "dev-guide", query: { ...route.query, doc: documentKey }, hash: "" });
      if (!failure && options.focus === true) {
        await nextTick();
        document.getElementById(`guide-tab-${documentKey}`)?.focus({ preventScroll: true });
      }
    } catch { /* 导航错误由应用导航层提示，保留当前文档。 */ }
    return;
  }

  clearSearchHighlights();
  searchPending.value = false;
  activeDocumentKey.value = documentKey;
  activeHeadingId.value = "";

  await nextTick();

  if (!activeDocument.value) {
    searchQuery.value = "";
    searchOpen.value = false;
    scrollGuideTo(0);
    if (options.focus === true) {
      document.getElementById(`guide-tab-${documentKey}`)?.focus({ preventScroll: true });
    }
    return;
  }

  activeHeadingId.value = activeDocument.value.headings[0]?.id || "";
  if (searchOpen.value && searchQuery.value.trim()) {
    await performSearch({ scroll: options.scroll !== false });
    if (options.scroll !== false && searchMatchCount.value === 0) {
      scrollGuideTo(0);
    }
  } else if (options.scroll !== false) {
    scrollGuideTo(0);
  }
  if (options.focus === true) {
    document.getElementById(`guide-tab-${documentKey}`)?.focus({ preventScroll: true });
  }
}

function handleTabKeydown(event, currentIndex) {
  let nextIndex = currentIndex;
  if (event.key === "ArrowRight") {
    nextIndex = (currentIndex + 1) % tabs.length;
  } else if (event.key === "ArrowLeft") {
    nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
  } else if (event.key === "Home") {
    nextIndex = 0;
  } else if (event.key === "End") {
    nextIndex = tabs.length - 1;
  } else {
    return;
  }

  event.preventDefault();
  void selectDocument(tabs[nextIndex].key, { focus: true });
}

function getSearchRoot() {
  return guidePageRef.value?.querySelector(".guide-prose") || null;
}

function clearSearchHighlights() {
  searchRevision += 1;
  cancelGuideScroll();
  const root = getSearchRoot();
  if (root) {
    root.querySelectorAll("mark[data-guide-search-match]").forEach((mark) => {
      mark.replaceWith(document.createTextNode(mark.textContent || ""));
    });
    root.normalize();
  }
  searchMatchElements = [];
  searchMatchGroups = [];
  searchMatchCount.value = 0;
  searchMatchIndex.value = -1;
  searchCurrentContext.value = "";
}

function scrollToSearchMatch(target) {
  const root = guidePageRef.value;
  if (!root || !target) {
    return;
  }

  const viewportScroll = usesViewportScroll();
  const rootRect = root.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  const currentScrollTop = viewportScroll ? window.scrollY : root.scrollTop;
  const scrollRootTop = viewportScroll ? 0 : rootRect.top;
  const viewportHeight = viewportScroll ? window.innerHeight : root.clientHeight;
  const top = currentScrollTop + targetRect.top - scrollRootTop - viewportHeight * 0.34;
  scrollGuideTo(top, "auto");
}

function focusSearchMatch(index, options = {}) {
  if (searchMatchElements.length === 0) {
    searchMatchIndex.value = -1;
    return;
  }

  const normalizedIndex = (index + searchMatchElements.length) % searchMatchElements.length;
  searchMatchGroups.forEach((group, groupIndex) => {
    group.forEach((element) => {
      const isCurrent = groupIndex === normalizedIndex;
      element.classList.toggle("current", isCurrent);
      if (isCurrent) {
        element.setAttribute("aria-current", "true");
      } else {
        element.removeAttribute("aria-current");
      }
    });
  });
  searchMatchIndex.value = normalizedIndex;
  const contextElement = searchMatchElements[normalizedIndex]
    ?.closest("p, li, td, th, h2, h3, pre, blockquote");
  searchCurrentContext.value = String(contextElement?.textContent || searchMatchElements[normalizedIndex]?.textContent || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);

  if (options.scroll !== false) {
    scrollToSearchMatch(searchMatchElements[normalizedIndex]);
  }
}

async function performSearch(options = {}) {
  searchPending.value = true;
  const revision = ++searchRevision;
  await nextTick();
  if (revision !== searchRevision) {
    return;
  }

  const root = getSearchRoot();
  const query = searchQuery.value.trim();
  clearSearchHighlights();
  const activeRevision = searchRevision;
  if (!root || !query) {
    searchPending.value = false;
    return;
  }

  const normalizedQuery = normalizeSearchText(query).text.trim();
  const textSegments = [];
  let fullText = "";
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return node.nodeValue?.length
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT;
    }
  });

  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.nodeValue || "";
    const start = fullText.length;
    fullText += text;
    textSegments.push({ node, text, start, end: fullText.length });
  }

  const normalizedTextIndex = normalizeSearchText(fullText);
  const normalizedText = normalizedTextIndex.text;
  const matchRanges = [];
  let matchStart = normalizedText.indexOf(normalizedQuery);
  while (matchStart >= 0) {
    const normalizedEnd = matchStart + normalizedQuery.length;
    matchRanges.push({
      start: normalizedTextIndex.rawStarts[matchStart],
      end: normalizedTextIndex.rawEnds[normalizedEnd - 1]
    });
    matchStart = normalizedText.indexOf(normalizedQuery, matchStart + normalizedQuery.length);
  }

  searchMatchGroups = matchRanges.map(() => []);
  for (const segment of textSegments) {
    if (activeRevision !== searchRevision || !segment.node.parentNode) {
      return;
    }

    const intersections = matchRanges
      .map((range, rangeIndex) => ({ range, rangeIndex }))
      .filter(({ range }) => range.start < segment.end && range.end > segment.start);
    if (intersections.length === 0) {
      continue;
    }

    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (const { range, rangeIndex } of intersections) {
      const localStart = Math.max(0, range.start - segment.start);
      const localEnd = Math.min(segment.text.length, range.end - segment.start);
      if (localStart > cursor) {
        fragment.append(document.createTextNode(segment.text.slice(cursor, localStart)));
      }

      const mark = document.createElement("mark");
      mark.className = "guide-search-match";
      mark.dataset.guideSearchMatch = String(rangeIndex);
      mark.textContent = segment.text.slice(localStart, localEnd);
      fragment.append(mark);
      searchMatchGroups[rangeIndex].push(mark);
      cursor = localEnd;
    }

    if (cursor < segment.text.length) {
      fragment.append(document.createTextNode(segment.text.slice(cursor)));
    }
    segment.node.parentNode.replaceChild(fragment, segment.node);
  }

  searchMatchGroups = searchMatchGroups.filter((group) => group.length > 0);
  searchMatchElements = searchMatchGroups.map((group) => group[0]);
  searchMatchCount.value = searchMatchElements.length;
  if (searchMatchElements.length > 0) {
    focusSearchMatch(0, { scroll: options.scroll !== false });
  }
  searchPending.value = false;
}

async function openSearch() {
  if (!activeDocument.value) {
    return;
  }
  searchOpen.value = true;
  await nextTick();
  searchInputRef.value?.focus({ preventScroll: true });
  searchInputRef.value?.select();
}

async function openActiveSearch() {
  if (activeDocument.value) {
    await openSearch();
    return;
  }
  await commandLibraryComponentRef.value?.focusSearch?.();
}

function closeSearch(options = {}) {
  clearSearchHighlights();
  searchPending.value = false;
  searchQuery.value = "";
  searchOpen.value = false;
  if (options.restoreFocus !== false) {
    nextTick(() => searchTriggerRef.value?.focus({ preventScroll: true }));
  }
}

function handleSearchInput() {
  void performSearch();
}

function moveSearchMatch(step) {
  if (searchMatchElements.length > 0) {
    focusSearchMatch(searchMatchIndex.value + step);
  }
}

function handleSearchEnter(event) {
  if (event.isComposing) {
    return;
  }
  event.preventDefault();
  moveSearchMatch(event.shiftKey ? -1 : 1);
}

function normalizeSearchText(value) {
  let normalized = "";
  const rawStarts = [];
  const rawEnds = [];
  let rawOffset = 0;
  let inWhitespace = false;

  for (const character of String(value || "")) {
    const rawStart = rawOffset;
    const rawEnd = rawStart + character.length;
    rawOffset = rawEnd;

    if (/\s/u.test(character)) {
      if (!inWhitespace) {
        normalized += " ";
        rawStarts.push(rawStart);
        rawEnds.push(rawEnd);
        inWhitespace = true;
      } else {
        rawEnds[rawEnds.length - 1] = rawEnd;
      }
      continue;
    }

    inWhitespace = false;
    const folded = character.toLocaleLowerCase();
    for (let index = 0; index < folded.length; index += 1) {
      normalized += folded[index];
      rawStarts.push(rawStart);
      rawEnds.push(rawEnd);
    }
  }

  return { text: normalized, rawStarts, rawEnds };
}

function handleSearchShortcut(event) {
  if (event.isComposing) {
    return;
  }

  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "f") {
    event.preventDefault();
    void openActiveSearch();
    return;
  }

  if (event.key === "Escape" && searchOpen.value) {
    event.preventDefault();
    closeSearch();
  }
}

function scrollToHeading(headingId, options = {}) {
  const root = guidePageRef.value;
  const target = document.getElementById(headingId);
  if (!root || !target) {
    return;
  }

  const viewportScroll = usesViewportScroll();
  const rootRect = root.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  const currentScrollTop = viewportScroll ? window.scrollY : root.scrollTop;
  const scrollRootTop = viewportScroll ? 0 : rootRect.top;
  const top = currentScrollTop + targetRect.top - scrollRootTop - GUIDE_STICKY_OFFSET;
  scrollGuideTo(top);
  activeHeadingId.value = headingId;

  if (options.updateHistory !== false) {
    void router.replace({ name: "dev-guide", query: { ...route.query, doc: activeDocumentKey.value }, hash: `#${headingId}` }).catch(() => {});
  }
}

function scrollToTop() {
  scrollGuideTo(0);
}

function updateActiveHeading() {
  const root = guidePageRef.value;
  if (!root || !activeDocument.value || activeDocument.value.headings.length === 0) {
    return;
  }

  const rootTop = usesViewportScroll() ? 0 : root.getBoundingClientRect().top;
  let currentId = activeDocument.value.headings[0].id;

  for (const heading of activeDocument.value.headings) {
    const element = document.getElementById(heading.id);
    if (!element) {
      continue;
    }
    if (element.getBoundingClientRect().top - rootTop <= GUIDE_STICKY_OFFSET + 30) {
      currentId = heading.id;
    } else {
      break;
    }
  }

  activeHeadingId.value = currentId;
}

let scrollFrame = 0;
function handlePageScroll() {
  if (scrollFrame) {
    return;
  }
  scrollFrame = window.requestAnimationFrame(() => {
    scrollFrame = 0;
    updateActiveHeading();
  });
}

function routeHeadingId() {
  try { return decodeURIComponent(route.hash.slice(1)); } catch { return ""; }
}

async function syncGuideFromRoute() {
  if (route.name !== "dev-guide") return;
  const headingId = routeHeadingId();
  if (getDocumentKeyFromLocation() !== activeDocumentKey.value) {
    await selectDocument(getDocumentKeyFromLocation(), {
      updateHistory: false,
      scroll: !headingId
    });
  }

  if (headingId && activeDocument.value) {
    await nextTick();
    scrollToHeading(headingId, { updateHistory: false });
  }
}

// 只滚动工具标签，不改变文档阅读位置或搜索按钮的位置。
function revealGuideTab() {
  const strip = guidePageRef.value?.querySelector(".guide-tab-options");
  const tab = strip?.querySelector('[aria-selected="true"]');
  if (!tab || strip.scrollWidth <= strip.clientWidth) return;
  const bounds = strip.getBoundingClientRect();
  const selected = tab.getBoundingClientRect();
  if (selected.left < bounds.left) strip.scrollLeft += selected.left - bounds.left;
  else if (selected.right > bounds.right) strip.scrollLeft += selected.right - bounds.right;
}

function handleGuideResize() {
  mobileGuide.value = usesViewportScroll();
  revealGuideTab();
}

watch(activeDocumentKey, revealGuideTab, { flush: "post" });
watch(() => [route.query.doc, route.hash], syncGuideFromRoute, { flush: "post" });

onMounted(async () => {
  window.addEventListener("scroll", handlePageScroll, { passive: true });
  window.addEventListener("keydown", handleSearchShortcut);
  window.addEventListener("resize", handleGuideResize);
  await nextTick();
  revealGuideTab();

  const headingId = routeHeadingId();
  if (headingId && activeDocument.value) {
    scrollToHeading(headingId, { updateHistory: false });
  } else {
    activeHeadingId.value = activeDocument.value?.headings[0]?.id || "";
  }
});

onBeforeUnmount(() => {
  window.removeEventListener("scroll", handlePageScroll);
  window.removeEventListener("keydown", handleSearchShortcut);
  window.removeEventListener("resize", handleGuideResize);
  clearSearchHighlights();
  if (scrollFrame) {
    window.cancelAnimationFrame(scrollFrame);
  }
});
</script>

<template>
  <section
    ref="guidePageRef"
    class="developer-guide-page"
    :class="{ 'command-library-active': !activeDocument }"
    @scroll.passive="handlePageScroll"
  >
    <div class="guide-container">
      <div class="guide-tab-shell">
        <div class="guide-tabs">
          <div class="guide-tab-options" role="tablist" aria-label="开发指南内容">
            <button
              v-for="(guideDocument, index) in tabs"
              :id="`guide-tab-${guideDocument.key}`"
              :key="guideDocument.key"
              class="guide-tab"
              :class="[{ active: activeDocumentKey === guideDocument.key }, `tone-${guideDocument.tone}`]"
              type="button"
              role="tab"
              aria-controls="guide-document-panel"
              :aria-selected="activeDocumentKey === guideDocument.key"
              :tabindex="activeDocumentKey === guideDocument.key ? 0 : -1"
              @click="selectDocument(guideDocument.key)"
              @keydown="handleTabKeydown($event, index)"
            >
              <span class="guide-tab-icon" aria-hidden="true">
                <component :is="guideDocument.icon" :size="16" stroke-width="2" />
              </span>
              <span class="guide-tab-copy">
                <strong>{{ guideDocument.shortLabel }}</strong>
              </span>
            </button>
          </div>

          <button
            ref="searchTriggerRef"
            class="guide-search-trigger"
            type="button"
            :disabled="!activeDocument && !commandLibraryComponentRef?.canSearch"
            :aria-label="activeDocument ? '搜索当前文档' : '搜索命令库'"
            :aria-expanded="activeDocument ? searchOpen : false"
            :title="activeDocument ? '搜索当前文档（Ctrl/⌘+F）' : '搜索命令库（Ctrl/⌘+F）'"
            @click="openActiveSearch"
          >
            <Search :size="17" stroke-width="2.2" />
            <span>搜索</span>
            <kbd>Ctrl F</kbd>
          </button>
        </div>

        <Teleport to="body" :disabled="!mobileGuide">
          <div v-if="searchOpen && activeDocument" class="guide-search-popover" role="search" aria-label="搜索当前文档">
            <Search class="guide-search-leading-icon" :size="17" stroke-width="2" aria-hidden="true" />
            <input
              ref="searchInputRef"
              v-model="searchQuery"
              type="search"
              autocomplete="off"
              spellcheck="false"
              placeholder="搜索当前文档"
              aria-label="搜索关键词"
              @input="handleSearchInput"
              @keydown.enter="handleSearchEnter"
            />
            <span class="guide-search-count" aria-hidden="true">{{ searchResultLabel }}</span>
            <button
              type="button"
              :disabled="searchMatchCount === 0"
              aria-label="上一个匹配项"
              title="上一个匹配项（Shift+Enter）"
              @click="moveSearchMatch(-1)"
            >
              <ChevronUp :size="17" stroke-width="2.2" />
            </button>
            <button
              type="button"
              :disabled="searchMatchCount === 0"
              aria-label="下一个匹配项"
              title="下一个匹配项（Enter）"
              @click="moveSearchMatch(1)"
            >
              <ChevronDown :size="17" stroke-width="2.2" />
            </button>
            <button type="button" aria-label="关闭搜索" title="关闭搜索（Esc）" @click="closeSearch">
              <X :size="17" stroke-width="2.2" />
            </button>
            <span class="guide-search-announcement" aria-live="polite" aria-atomic="true">
              {{ searchAnnouncement }}
            </span>
          </div>
        </Teleport>
      </div>

      <div v-if="activeDocument" class="guide-content-grid">
        <aside class="guide-toc-column" aria-label="文档章节目录">
          <div class="guide-toc-card">
            <div class="guide-toc-title">
              <ListTree :size="17" stroke-width="2" />
              <span>本页目录</span>
            </div>
            <nav>
              <a
                v-for="heading in activeDocument.headings"
                :key="heading.id"
                :class="[{ active: activeHeadingId === heading.id }, `level-${heading.level}`]"
                :href="`#${heading.id}`"
                :aria-current="activeHeadingId === heading.id ? 'location' : undefined"
                @click.prevent="scrollToHeading(heading.id)"
              >
                {{ heading.title }}
              </a>
            </nav>
            <div class="guide-toc-note">
              <BookOpen :size="15" stroke-width="2" />
              <span>点击章节可快速定位</span>
            </div>
          </div>
        </aside>

        <article
          id="guide-document-panel"
          class="guide-document-card"
          role="tabpanel"
          :aria-labelledby="`guide-tab-${activeDocument.key}`"
          tabindex="0"
        >
          <header class="guide-document-header">
            <div class="guide-document-heading">
              <span class="guide-document-icon" :class="`tone-${activeDocument.tone}`" aria-hidden="true">
                <component :is="activeDocument.icon" :size="22" stroke-width="1.9" />
              </span>
              <div>
                <p class="guide-source-label">{{ activeDocument.sourceLabel }}</p>
                <p class="guide-document-title">{{ activeDocument.title }}</p>
                <p class="guide-document-description">{{ activeDocument.description }}</p>
              </div>
            </div>

            <div class="guide-document-actions">
              <div class="guide-badges">
                <span v-for="badge in activeDocument.badges" :key="badge">{{ badge }}</span>
              </div>
              <a
                class="guide-source-link"
                :href="activeDocument.sourceUrl"
                target="_blank"
                rel="noopener noreferrer"
              >
                查看官方文档
                <ExternalLink :size="14" stroke-width="2" />
              </a>
            </div>
          </header>

          <details v-if="activeDocument.headings.length" class="guide-mobile-toc">
            <summary>
              <span><ListTree :size="17" stroke-width="2" />本页目录</span>
              <ChevronDown :size="17" stroke-width="2" aria-hidden="true" />
            </summary>
            <nav aria-label="移动端文档目录">
              <a
                v-for="heading in activeDocument.headings"
                :key="heading.id"
                :class="[{ active: activeHeadingId === heading.id }, `level-${heading.level}`]"
                :href="`#${heading.id}`"
                :aria-current="activeHeadingId === heading.id ? 'location' : undefined"
                @click.prevent="scrollToHeading(heading.id)"
              >
                {{ heading.title }}
              </a>
            </nav>
          </details>

          <div class="guide-prose" v-html="activeDocument.html"></div>

          <footer class="guide-document-footer">
            <p>内容按官方规范整理；版本更新后请以官方文档为准。</p>
            <button type="button" @click="scrollToTop">
              <ArrowUp :size="15" stroke-width="2" />
              返回顶部
            </button>
          </footer>
        </article>
      </div>

      <div
        v-else
        id="guide-document-panel"
        class="guide-command-panel"
        role="tabpanel"
        :aria-labelledby="`guide-tab-${activeDocumentKey}`"
      >
        <CommandLibraryView ref="commandLibraryComponentRef" :session-token="props.sessionToken" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.developer-guide-page {
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  padding: 0 2px 36px;
  color: #0f172a;
  scrollbar-gutter: stable;
}

@media (min-width: 901px) {
  .developer-guide-page.command-library-active {
    padding-bottom: 0;
    overflow: hidden;
    scrollbar-gutter: auto;
  }

  .developer-guide-page.command-library-active .guide-container {
    display: flex;
    height: 100%;
    min-height: 0;
    flex-direction: column;
  }

  .developer-guide-page.command-library-active .guide-tab-shell {
    flex: 0 0 auto;
  }

  .developer-guide-page.command-library-active .guide-command-panel {
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
  }
}

.guide-container {
  width: 100%;
  margin: 0;
}

.guide-tab-shell {
  position: sticky;
  top: 0;
  z-index: 20;
  padding: 0 0 6px;
  border-radius: 16px 16px 0 0;
  background: linear-gradient(to bottom, #f8fafc 82%, rgba(248, 250, 252, 0));
}

.guide-tabs {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 5px;
  padding: 3px;
  overflow: hidden;
  border: 1px solid #e2e8f0;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);
  backdrop-filter: blur(14px);
}

.guide-tab-options {
  container: guide-tools / inline-size;
  display: grid;
  min-width: 0;
  grid-template-columns: repeat(3, minmax(max-content, 1fr));
  gap: 5px;
  overflow-x: auto;
  overscroll-behavior-inline: contain;
  scrollbar-width: none;
}

.guide-tab {
  display: flex;
  gap: 8px;
  align-items: center;
  min-width: 0;
  padding: 5px 10px;
  color: #64748b;
  text-align: left;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  cursor: pointer;
  transition: border-color 160ms ease, background-color 160ms ease, color 160ms ease, box-shadow 160ms ease;
}

.guide-tab:first-child {
  border-top-left-radius: 11px;
}

.guide-tab:last-child {
  border-top-right-radius: 11px;
}

.guide-tab:hover {
  color: #334155;
  background: #f8fafc;
}

.guide-tab.active.tone-indigo {
  color: #3730a3;
  border-color: #c7d2fe;
  background: linear-gradient(135deg, #eef2ff, #f8faff);
  box-shadow: 0 7px 18px rgba(79, 70, 229, 0.1);
}

.guide-tab.active.tone-emerald {
  color: #047857;
  border-color: #a7f3d0;
  background: linear-gradient(135deg, #ecfdf5, #f7fffb);
  box-shadow: 0 7px 18px rgba(5, 150, 105, 0.1);
}

.guide-tab.active.tone-amber {
  color: #92400e;
  border-color: #fde68a;
  background: linear-gradient(135deg, #fffbeb, #fffdf7);
  box-shadow: 0 7px 18px rgba(217, 119, 6, 0.1);
}

.guide-tab:focus-visible,
.guide-document-card:focus-visible,
.guide-source-link:focus-visible,
.guide-search-trigger:focus-visible,
.guide-search-popover button:focus-visible,
.guide-toc-card a:focus-visible,
.guide-mobile-toc a:focus-visible,
.guide-document-footer button:focus-visible {
  outline: 3px solid rgba(99, 102, 241, 0.25);
  outline-offset: 2px;
}

.guide-tab:focus-visible {
  outline-offset: -3px;
}

.guide-search-trigger {
  display: inline-flex;
  min-width: 110px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 9px;
  color: #4338ca;
  font-size: 12px;
  font-weight: 750;
  white-space: nowrap;
  border: 1px solid #c7d2fe;
  border-radius: 11px;
  background: linear-gradient(145deg, #ffffff, #eef2ff);
  box-shadow: 0 5px 14px rgba(79, 70, 229, 0.1);
  cursor: pointer;
  transition: border-color 160ms ease, background-color 160ms ease, box-shadow 160ms ease, transform 160ms ease;
}

.guide-search-trigger:disabled {
  opacity: 0.55;
  cursor: not-allowed;
  box-shadow: none;
}

.guide-search-trigger:hover:enabled {
  border-color: #a5b4fc;
  background: linear-gradient(145deg, #f8faff, #e0e7ff);
  box-shadow: 0 7px 18px rgba(79, 70, 229, 0.14);
  transform: translateY(-1px);
}

.guide-search-trigger kbd {
  padding: 2px 5px;
  color: #6366f1;
  font-family: inherit;
  font-size: 9px;
  font-weight: 700;
  border: 1px solid #c7d2fe;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.82);
}

.guide-search-popover {
  position: absolute;
  top: calc(100% - 3px);
  right: 2px;
  z-index: 40;
  display: grid;
  width: min(470px, calc(100% - 4px));
  min-height: 48px;
  grid-template-columns: auto minmax(120px, 1fr) auto repeat(3, 32px);
  gap: 5px;
  align-items: center;
  padding: 7px 8px;
  border: 1px solid #dbe4f0;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.99);
  box-shadow: 0 18px 46px rgba(15, 23, 42, 0.14), 0 4px 12px rgba(79, 70, 229, 0.06);
  backdrop-filter: blur(14px);
  transition: border-color 160ms ease, box-shadow 160ms ease;
}

.guide-search-popover:focus-within {
  border-color: #a5b4fc;
  box-shadow: 0 0 0 2px rgba(99, 102, 241, 0.1), 0 18px 46px rgba(15, 23, 42, 0.15);
}

.guide-search-leading-icon {
  box-sizing: border-box;
  width: 30px;
  height: 30px;
  padding: 6px;
  color: #4f46e5;
  border-radius: 8px;
  background: #eef2ff;
}

.guide-search-popover input {
  min-width: 0;
  height: 32px;
  padding: 0 7px;
  color: #0f172a;
  font-size: 16px;
  border: 0;
  border-radius: 8px;
  outline: 0;
  background: #f8fafc;
  transition: background-color 160ms ease, box-shadow 160ms ease;
}

.guide-search-popover input:focus {
  outline: none;
  background: #ffffff;
  box-shadow: none;
}

.guide-search-popover input::placeholder {
  color: #94a3b8;
}

.guide-search-count {
  min-width: 38px;
  color: #64748b;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  text-align: center;
  border-left: 1px solid #e2e8f0;
}

.guide-search-announcement {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  white-space: nowrap;
  border: 0;
  clip: rect(0 0 0 0);
  clip-path: inset(50%);
}

.guide-search-popover button {
  display: grid;
  width: 32px;
  height: 32px;
  padding: 0;
  color: #475569;
  place-items: center;
  border: 1px solid transparent;
  border-radius: 9px;
  background: #f8fafc;
  cursor: pointer;
}

.guide-search-popover button:hover:not(:disabled) {
  color: #3730a3;
  border-color: #c7d2fe;
  background: #eef2ff;
}

.guide-search-popover button:disabled {
  color: #cbd5e1;
  cursor: not-allowed;
}

.guide-tab-icon {
  display: grid;
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  color: #475569;
  place-items: center;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #ffffff;
}

.guide-tab.active.tone-indigo .guide-tab-icon {
  color: #4f46e5;
  border-color: #c7d2fe;
}

.guide-tab.active.tone-emerald .guide-tab-icon {
  color: #059669;
  border-color: #a7f3d0;
}

.guide-tab.active.tone-amber .guide-tab-icon {
  color: #d97706;
  border-color: #fde68a;
}

.guide-tab-copy {
  display: flex;
  min-width: 0;
  align-items: center;
}

.guide-tab-copy strong {
  font-size: 13px;
  font-weight: 800;
  white-space: nowrap;
}

.guide-content-grid {
  display: grid;
  grid-template-columns: clamp(245px, 17vw, 270px) minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}

.guide-command-panel {
  min-width: 0;
}

.guide-document-card {
  min-width: 0;
  overflow: hidden;
  border: 1px solid #e2e8f0;
  border-radius: 22px;
  background: #ffffff;
  box-shadow: 0 16px 44px rgba(15, 23, 42, 0.07);
}

.guide-document-header {
  display: flex;
  gap: 18px;
  align-items: flex-start;
  justify-content: space-between;
  padding: 24px 30px 22px;
  border-bottom: 1px solid #eef2f7;
  background: linear-gradient(180deg, #ffffff, #fbfcff);
}

.guide-document-heading {
  display: flex;
  gap: 13px;
  min-width: 0;
}

.guide-document-icon {
  display: grid;
  flex: 0 0 auto;
  width: 43px;
  height: 43px;
  place-items: center;
  border-radius: 13px;
}

.guide-document-icon.tone-indigo {
  color: #4f46e5;
  border: 1px solid #c7d2fe;
  background: #eef2ff;
}

.guide-document-icon.tone-emerald {
  color: #047857;
  border: 1px solid #a7f3d0;
  background: #ecfdf5;
}

.guide-source-label {
  margin: 0 0 4px;
  color: #64748b;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.guide-document-title {
  margin: 0;
  color: #0f172a;
  font-size: 24px;
  font-weight: 850;
  letter-spacing: -0.025em;
}

.guide-document-description {
  max-width: 760px;
  margin: 6px 0 0;
  color: #64748b;
  font-size: 14px;
  line-height: 1.65;
}

.guide-document-actions {
  display: flex;
  flex: 0 0 auto;
  align-items: flex-end;
  flex-direction: column;
  gap: 9px;
}

.guide-badges {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

.guide-badges span {
  padding: 6px 10px;
  color: #475569;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  border: 1px solid rgba(203, 213, 225, 0.82);
  border-radius: 999px;
  background: #ffffff;
}

.guide-source-link {
  display: inline-flex;
  gap: 5px;
  align-items: center;
  color: #4f46e5;
  font-size: 13px;
  font-weight: 750;
  text-decoration: none;
}

.guide-source-link:hover {
  color: #3730a3;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.guide-prose {
  width: 100%;
  max-width: none;
  padding: 28px 36px 36px;
  color: #334155;
  font-size: 15px;
  line-height: 1.78;
}

.guide-prose :deep(h2),
.guide-prose :deep(h3) {
  color: #0f172a;
  scroll-margin-top: 92px;
}

.guide-prose :deep(h2) {
  position: relative;
  margin: 38px 0 15px;
  padding-top: 27px;
  font-size: 24px;
  font-weight: 850;
  line-height: 1.35;
  letter-spacing: -0.025em;
  border-top: 1px solid #eef2f7;
}

.guide-prose :deep(h2:first-child) {
  margin-top: 0;
}

.guide-prose :deep(h2::before) {
  position: absolute;
  top: 27px;
  left: -15px;
  width: 4px;
  height: 26px;
  content: "";
  border-radius: 999px;
  background: linear-gradient(180deg, #6366f1, #22d3ee);
}

.guide-prose :deep(h3) {
  margin: 26px 0 11px;
  font-size: 18px;
  font-weight: 800;
  line-height: 1.45;
}

.guide-prose :deep(p) {
  margin: 0 0 14px;
}

.guide-prose :deep(strong) {
  color: #1e293b;
  font-weight: 750;
}

.guide-prose :deep(a) {
  color: #4f46e5;
  font-weight: 650;
  text-decoration: underline;
  text-decoration-color: #c7d2fe;
  text-underline-offset: 3px;
}

.guide-prose :deep(a:hover) {
  color: #3730a3;
  text-decoration-color: #6366f1;
}

.guide-prose :deep(mark.guide-search-match) {
  padding: 1px 2px;
  color: inherit;
  border-radius: 3px;
  background: #fde68a;
  box-shadow: 0 0 0 1px rgba(217, 119, 6, 0.12);
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
}

.guide-prose :deep(mark.guide-search-match.current) {
  color: #431407;
  background: #fb923c;
  box-shadow: 0 0 0 2px rgba(234, 88, 12, 0.26);
}

.guide-prose :deep(ul),
.guide-prose :deep(ol) {
  margin: 10px 0 17px;
  padding-left: 23px;
}

.guide-prose :deep(li) {
  margin: 5px 0;
  padding-left: 3px;
}

.guide-prose :deep(li::marker) {
  color: #818cf8;
  font-weight: 700;
}

.guide-prose :deep(blockquote) {
  position: relative;
  margin: 0 0 24px;
  padding: 15px 18px 15px 45px;
  color: #475569;
  border: 1px solid #dbeafe;
  border-radius: 14px;
  background: linear-gradient(135deg, #eff6ff, #f8faff);
}

.guide-prose :deep(blockquote::before) {
  position: absolute;
  top: 13px;
  left: 16px;
  color: #6366f1;
  content: "i";
  font-size: 13px;
  font-weight: 900;
}

.guide-prose :deep(blockquote p:last-child) {
  margin-bottom: 0;
}

.guide-prose :deep(code) {
  padding: 2px 6px;
  color: #4338ca;
  font-family: "Cascadia Code", "SFMono-Regular", Consolas, "Liberation Mono", monospace;
  font-size: 0.88em;
  font-weight: 650;
  border: 1px solid #e0e7ff;
  border-radius: 6px;
  background: #f5f7ff;
}

.guide-prose :deep(pre) {
  margin: 15px 0 20px;
  padding: 17px 19px;
  overflow-x: auto;
  color: #dbeafe;
  line-height: 1.65;
  border: 1px solid #1e293b;
  border-radius: 14px;
  background: #0f172a;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04), 0 9px 24px rgba(15, 23, 42, 0.12);
}

.guide-prose :deep(pre code) {
  padding: 0;
  color: inherit;
  font-size: 13.5px;
  font-weight: 500;
  border: 0;
  border-radius: 0;
  background: transparent;
}

.guide-prose :deep(.guide-table-scroll) {
  margin: 15px 0 22px;
  overflow-x: auto;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
}

.guide-prose :deep(table) {
  width: 100%;
  min-width: 610px;
  border-collapse: collapse;
  background: #ffffff;
}

.guide-prose :deep(th),
.guide-prose :deep(td) {
  padding: 11px 14px;
  text-align: left;
  vertical-align: top;
  border-bottom: 1px solid #eef2f7;
}

.guide-prose :deep(th) {
  color: #334155;
  font-size: 13px;
  font-weight: 800;
  white-space: nowrap;
  background: #f8fafc;
}

.guide-prose :deep(td) {
  color: #475569;
  font-size: 13.5px;
}

.guide-prose :deep(tr:last-child td) {
  border-bottom: 0;
}

.guide-prose :deep(hr) {
  height: 1px;
  margin: 30px 0;
  border: 0;
  background: #e2e8f0;
}

.guide-document-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin: 0 27px;
  padding: 18px 4px 22px;
  color: #64748b;
  font-size: 12px;
  border-top: 1px solid #eef2f7;
}

.guide-document-footer p {
  margin: 0;
}

.guide-document-footer button {
  display: inline-flex;
  gap: 5px;
  align-items: center;
  flex: 0 0 auto;
  padding: 7px 10px;
  color: #475569;
  font-size: 12px;
  font-weight: 750;
  border: 1px solid #e2e8f0;
  border-radius: 9px;
  background: #ffffff;
  cursor: pointer;
}

.guide-document-footer button:hover {
  color: #3730a3;
  border-color: #c7d2fe;
  background: #f8faff;
}

.guide-toc-column {
  position: sticky;
  top: 54px;
}

.guide-toc-card {
  display: flex;
  max-height: calc(100vh - 184px);
  overflow: hidden;
  flex-direction: column;
  border: 1px solid #e2e8f0;
  border-radius: 17px;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.06);
}

.guide-toc-title {
  display: flex;
  flex: 0 0 auto;
  gap: 8px;
  align-items: center;
  padding: 15px 16px 13px;
  color: #334155;
  font-size: 14px;
  font-weight: 800;
  border-bottom: 1px solid #eef2f7;
}

.guide-toc-card nav {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  padding: 9px;
  overflow-y: auto;
  flex-direction: column;
  gap: 2px;
}

.guide-toc-card a,
.guide-mobile-toc a {
  display: block;
  padding: 9px 10px;
  overflow: hidden;
  color: #64748b;
  font-size: 13.5px;
  line-height: 1.45;
  text-decoration: none;
  text-overflow: ellipsis;
  border-left: 2px solid transparent;
  border-radius: 6px;
}

.guide-toc-card a {
  display: flex;
  min-height: 34px;
  align-items: center;
  padding-top: 6px;
  padding-bottom: 6px;
  line-height: 1.3;
}

.guide-toc-card a.level-3,
.guide-mobile-toc a.level-3 {
  padding-left: 23px;
  color: #64748b;
  font-size: 13px;
}

.guide-toc-card a:hover,
.guide-mobile-toc a:hover {
  color: #4338ca;
  background: #f8faff;
}

.guide-toc-card a.active,
.guide-mobile-toc a.active {
  color: #4338ca;
  font-weight: 750;
  border-left-color: #6366f1;
  background: #eef2ff;
}

.guide-toc-note {
  display: flex;
  flex: 0 0 auto;
  gap: 6px;
  align-items: center;
  padding: 11px 15px;
  color: #64748b;
  font-size: 11px;
  border-top: 1px solid #eef2f7;
  background: #fbfcfe;
}

.guide-mobile-toc {
  display: none;
  margin: 18px 20px 0;
  border: 1px solid #e2e8f0;
  border-radius: 13px;
  background: #f8fafc;
}

.guide-mobile-toc summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  color: #334155;
  font-size: 14px;
  font-weight: 800;
  list-style: none;
  cursor: pointer;
}

.guide-mobile-toc summary::-webkit-details-marker {
  display: none;
}

.guide-mobile-toc summary span {
  display: inline-flex;
  gap: 7px;
  align-items: center;
}

.guide-mobile-toc[open] summary > svg {
  transform: rotate(180deg);
}

.guide-mobile-toc nav {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px;
  padding: 4px 8px 9px;
  border-top: 1px solid #e2e8f0;
}

@media (max-width: 1300px) {
  .guide-content-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .guide-toc-column {
    display: none;
  }

  .guide-mobile-toc {
    display: block;
  }
}

@media (max-width: 1100px) {
  .guide-search-trigger {
    min-width: 92px;
  }

  .guide-search-trigger kbd {
    display: none;
  }
}

@media (max-width: 820px) {
  .developer-guide-page {
    height: auto;
    overflow: visible;
    scrollbar-gutter: auto;
  }

  .guide-tab-shell {
    position: static;
  }

  .guide-search-popover {
    position: fixed;
    z-index: 60;
    top: calc(12px + env(safe-area-inset-top));
    right: 12px;
    left: 12px;
    width: auto;
  }

  .guide-search-popover input {
    font-size: 16px;
  }
}

@media (max-width: 760px) {
  .developer-guide-page {
    padding-right: 0;
  }

  .guide-document-header {
    flex-direction: column;
    padding: 21px;
  }

  .guide-document-actions {
    width: 100%;
    align-items: flex-start;
  }

  .guide-badges {
    justify-content: flex-start;
  }

  .guide-prose {
    padding: 24px 26px 30px;
  }

  .guide-prose :deep(h2::before) {
    left: -11px;
  }
}

@media (max-width: 560px) {
  .guide-tab-shell {
    padding: 0 0 6px;
  }

  .guide-search-popover {
    top: calc(8px + env(safe-area-inset-top));
    right: 8px;
    left: 8px;
    grid-template-columns: auto minmax(70px, 1fr) auto repeat(3, 30px);
    gap: 3px;
    padding: 6px;
  }

  .guide-search-popover button {
    width: 30px;
    height: 30px;
  }

  .guide-tab {
    justify-content: center;
    gap: 4px;
    padding: 5px;
  }

  .guide-tab-icon {
    width: 26px;
    height: 26px;
  }

  .guide-tab-copy strong {
    font-size: 12px;
  }

  .guide-document-card {
    border-radius: 18px;
  }

  .guide-document-header {
    padding: 18px;
  }

  .guide-document-icon {
    width: 38px;
    height: 38px;
  }

  .guide-document-title {
    font-size: 20px;
  }

  .guide-mobile-toc {
    margin: 15px 14px 0;
  }

  .guide-mobile-toc nav {
    grid-template-columns: minmax(0, 1fr);
  }

  .guide-prose {
    padding: 18px 19px 25px;
    font-size: 15px;
  }

  .guide-prose :deep(h2) {
    margin-top: 32px;
    padding-top: 23px;
    font-size: 22px;
  }

  .guide-prose :deep(h3) {
    font-size: 17px;
  }

  .guide-prose :deep(h2::before) {
    top: 24px;
    left: -9px;
    height: 22px;
  }

  .guide-prose :deep(pre) {
    margin-right: -4px;
    margin-left: -4px;
    padding: 14px;
    border-radius: 12px;
  }

  .guide-prose :deep(table) {
    min-width: 560px;
  }

  .guide-document-footer {
    margin: 0 18px;
    align-items: flex-start;
  }
}

@container guide-tools (max-width: 300px) {
  .guide-tab {
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    padding: 2px 4px;
  }

  .guide-tab-icon {
    width: 20px;
    height: 20px;
    border-radius: 6px;
  }

  .guide-tab-copy strong {
    line-height: 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .guide-tab,
  .guide-mobile-toc summary > svg {
    transition: none;
  }
}
</style>
