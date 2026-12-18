<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import MarkdownIt from "markdown-it";
import {
  Bot,
  Check,
  Copy,
  Ellipsis,
  ExternalLink,
  Globe2,
  History,
  Loader2,
  Pencil,
  Plus,
  Search,
  Send,
  Square,
  X
} from "@lucide/vue";
import {
  createAiChatConversation,
  getAiChatConversations,
  getAiChatMessages,
  getAiChatModels,
  streamAiChatReply
} from "../api/client.js";
import { useAppToastSource } from "../utils/appToast.js";
import { groupChatHistory } from "../utils/aiChatHistory.js";
import AiChatConversationDialog from "./AiChatConversationDialog.vue";

const props = defineProps({
  sessionToken: { type: String, required: true }
});

const markdown = new MarkdownIt({ html: false, breaks: true, linkify: true, typographer: true });
const defaultLinkOpen = markdown.renderer.rules.link_open
  || ((tokens, index, options, _env, renderer) => renderer.renderToken(tokens, index, options));
markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  tokens[index].attrSet("target", "_blank");
  tokens[index].attrSet("rel", "noopener noreferrer");
  return defaultLinkOpen(tokens, index, options, env, renderer);
};

const providers = ref([]);
const defaultProvider = ref("");
const selectedProviderKey = ref("");
const selectedModelKey = ref("");
const conversations = ref([]);
const activeConversation = ref(null);
const messages = ref([]);
const draft = ref("");
const isBooting = ref(true);
const isLoadingMessages = ref(false);
const isCreatingConversation = ref(false);
const isGenerating = ref(false);
const isThinking = ref(false);
const isSearching = ref(false);
const webSearchEnabled = ref(false);
const isHistoryOpen = ref(false);
const usesHistoryDrawer = ref(false);
const historyLayer = ref(null);
const historyQuery = ref("");
const historyToday = ref(new Date());
const history = computed(() => groupChatHistory(conversations.value, historyQuery.value, historyToday.value));
const historyListRef = ref(null);
const historySearchRef = ref(null);
const historyTriggerRef = ref(null);
const historyCloseRef = ref(null);
const editingConversation = ref(null);
let midnightTimer;
let drawerMediaQuery;
const errorMessage = ref("");
useAppToastSource(errorMessage, { type: "error", key: "ai-chat-error" });
const copiedMessageId = ref(null);
const completionAnnouncement = ref("");
const isMobileInputMode = ref(false);
const isKeyboardOpen = ref(false);
const messageScrollerRef = ref(null);
const composerRef = ref(null);
let streamController = null;
let mobileInputMediaQuery = null;
let loadMessagesSequence = 0;
let followStreamingOutput = true;
let drawerStartX = 0;
let drawerCurrentX = 0;

function handleDrawerTouchStart(e) {
  if (!e.touches?.[0]) return;
  drawerStartX = e.touches[0].clientX;
  drawerCurrentX = drawerStartX;
}

function handleDrawerTouchMove(e) {
  if (!e.touches?.[0]) return;
  drawerCurrentX = e.touches[0].clientX;
}

function handleDrawerTouchEnd() {
  if (drawerStartX - drawerCurrentX > 35) {
    isHistoryOpen.value = false;
    try { navigator?.vibrate?.(10); } catch (_) {}
  }
  drawerStartX = 0;
  drawerCurrentX = 0;
}

function handleDrawerPointerDown(e) {
  drawerStartX = e.clientX;
  drawerCurrentX = drawerStartX;
}

function handleDrawerPointerMove(e) {
  if (drawerStartX === 0) return;
  drawerCurrentX = e.clientX;
}

function handleDrawerPointerUp() {
  if (drawerStartX > 0 && drawerStartX - drawerCurrentX > 35) {
    isHistoryOpen.value = false;
    try { navigator?.vibrate?.(10); } catch (_) {}
  }
  drawerStartX = 0;
  drawerCurrentX = 0;
}

function handleViewportChange() {
  if (!window.visualViewport) return;
  isKeyboardOpen.value = window.innerHeight - window.visualViewport.height > 120;
}

function toggleWebSearch() {
  if (isGenerating.value || !activeConversationSupportsWebSearch.value) return;
  webSearchEnabled.value = !webSearchEnabled.value;
  try { navigator?.vibrate?.(10); } catch (_) {}
}

const activeProvider = computed(() =>
  providers.value.find((provider) => provider.key === selectedProviderKey.value) || providers.value[0] || null
);
const availableModels = computed(() => activeProvider.value?.models || []);
const activeConversationProvider = computed(() =>
  providers.value.find((provider) => provider.key === activeConversation.value?.providerKey) || null
);
const activeConversationModelLabel = computed(() => {
  const provider = activeConversationProvider.value;
  return provider?.models.find((model) => model.key === activeConversation.value?.modelKey)?.label
    || activeConversation.value?.modelKey
    || "";
});
const activeConversationSupportsWebSearch = computed(() => {
  const provider = activeConversationProvider.value;
  const model = provider?.models.find((item) => item.key === activeConversation.value?.modelKey);
  return model?.supportsWebSearch ?? provider?.supportsWebSearch ?? false;
});
const canSend = computed(() => Boolean(activeConversation.value && draft.value.trim() && !isGenerating.value));
const composerPlaceholder = computed(() => isMobileInputMode.value
  ? "输入消息"
  : "输入消息，PC 端按 Enter 发送，Shift + Enter 换行"
);

watch(selectedProviderKey, () => {
  if (!availableModels.value.some((model) => model.key === selectedModelKey.value)) {
    selectedModelKey.value = activeProvider.value?.defaultModel || availableModels.value[0]?.key || "";
  }
});

watch(activeConversationSupportsWebSearch, (supported) => {
  if (!supported) webSearchEnabled.value = false;
});

function renderMessage(content) {
  return markdown.render(String(content || ""));
}

function updateHistoryDay() {
  const now = new Date();
  historyToday.value = now;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  window.clearTimeout(midnightTimer);
  midnightTimer = window.setTimeout(updateHistoryDay, tomorrow - now);
}

function closeHistory() {
  isHistoryOpen.value = false;
}

function syncHistoryLayout(media) {
  usesHistoryDrawer.value = media.matches;
  closeHistory();
}

function trapHistoryTab(event) {
  if (!isHistoryOpen.value) return;
  const controls = [...event.currentTarget.querySelectorAll("button:enabled, input:enabled, select:enabled")]
    .filter(control => control.getClientRects().length);
  const first = controls[0];
  const last = controls.at(-1);
  if (event.target === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

watch(isHistoryOpen, (open) => {
  if (!usesHistoryDrawer.value) return;
  const target = open ? historyCloseRef.value : historyTriggerRef.value;
  target?.focus({ preventScroll: true });
}, { flush: "post" });

watch(historyQuery, () => {
  if (historyListRef.value) historyListRef.value.scrollTop = 0;
});

function clearHistorySearch() {
  historyQuery.value = "";
  historySearchRef.value?.focus({ preventScroll: true });
}

function formatConversationTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  if (date.toDateString() === historyToday.value.toDateString()) {
    return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });
}

function setInitialModelSelection() {
  const preferred = providers.value.find((provider) => provider.key === defaultProvider.value) || providers.value[0];
  selectedProviderKey.value = preferred?.key || "";
  selectedModelKey.value = preferred?.defaultModel || preferred?.models?.[0]?.key || "";
}

async function loadConversations() {
  const result = await getAiChatConversations(props.sessionToken);
  // 按最新对话时间降序展示，同刻时按 id 降序，与服务端排序保持一致。
  conversations.value = [...(result.items || [])].sort((a, b) =>
    String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")) || b.id - a.id
  );
  return conversations.value;
}

async function loadMessages(conversation) {
  if (!conversation || isGenerating.value) return;
  const sequence = ++loadMessagesSequence;
  isLoadingMessages.value = true;
  errorMessage.value = "";
  try {
    const result = await getAiChatMessages(props.sessionToken, conversation.id);
    if (sequence !== loadMessagesSequence) return;
    activeConversation.value = result.conversation;
    messages.value = result.items || [];
    webSearchEnabled.value = false;
    followStreamingOutput = true;
    // 切换会话先结束消息加载态；首次进入还需等待初始化遮罩结束。
    if (sequence === loadMessagesSequence) isLoadingMessages.value = false;
    if (!isBooting.value) await scrollToBottom("auto");
  } catch (error) {
    if (sequence === loadMessagesSequence) errorMessage.value = error.message || "加载对话失败。";
  } finally {
    if (sequence === loadMessagesSequence) isLoadingMessages.value = false;
  }
}

async function initialize() {
  isBooting.value = true;
  errorMessage.value = "";
  try {
    const modelResult = await getAiChatModels(props.sessionToken);
    providers.value = modelResult.providers || [];
    defaultProvider.value = modelResult.defaultProvider || "";
    setInitialModelSelection();
    const items = await loadConversations();
    if (items[0]) await loadMessages(items[0]);
  } catch (error) {
    errorMessage.value = error.message || "AI 对话初始化失败。";
  } finally {
    isBooting.value = false;
  }
  // 初始化期间聊天框被 v-if 移除，结束后再等 DOM 更新并定位最新消息。
  if (activeConversation.value) await scrollToBottom("auto");
}

async function createConversation() {
  if (!selectedProviderKey.value || !selectedModelKey.value || isCreatingConversation.value || isGenerating.value) return;
  try { navigator?.vibrate?.(10); } catch (_) {}
  isCreatingConversation.value = true;
  errorMessage.value = "";
  try {
    const result = await createAiChatConversation(props.sessionToken, {
      providerKey: selectedProviderKey.value,
      modelKey: selectedModelKey.value,
      title: "新对话"
    });
    conversations.value = [result.item, ...conversations.value];
    historyQuery.value = "";
    if (historyListRef.value) historyListRef.value.scrollTop = 0;
    activeConversation.value = result.item;
    messages.value = [];
    draft.value = "";
    webSearchEnabled.value = false;
    isHistoryOpen.value = false;
    await nextTick();
    composerRef.value?.focus();
  } catch (error) {
    errorMessage.value = error.message || "创建对话失败。";
  } finally {
    isCreatingConversation.value = false;
  }
}

async function selectConversation(conversation) {
  try { navigator?.vibrate?.(10); } catch (_) {}
  if (isGenerating.value || conversation.id === activeConversation.value?.id) {
    isHistoryOpen.value = false;
    return;
  }
  isHistoryOpen.value = false;
  await loadMessages(conversation);
}

function onConversationRenamed(item) {
  if (activeConversation.value?.id === item.id) activeConversation.value = item;
  // 重命名会更新 updatedAt，立即与下次加载时的顺序保持一致。
  conversations.value = [item, ...conversations.value.filter((entry) => entry.id !== item.id)];
}

async function onConversationDeleted(id) {
  conversations.value = conversations.value.filter((item) => item.id !== id);
  if (activeConversation.value?.id !== id) return;
  activeConversation.value = null;
  messages.value = [];
  if (conversations.value[0]) await loadMessages(conversations.value[0]);
}

function createClientRequestId() {
  return globalThis.crypto?.randomUUID?.().replaceAll("-", "_")
    || `request_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function sourceSiteName(source) {
  if (source?.siteName) return source.siteName;
  try {
    return new URL(source?.url).hostname.replace(/^www\./, "");
  } catch {
    return "网页来源";
  }
}

function adjustComposerHeight() {
  const element = composerRef.value;
  if (!element) return;
  element.style.height = "auto";
  element.style.height = `${Math.min(element.scrollHeight, 144)}px`;
}

async function scrollToBottom(behavior = "smooth") {
  await nextTick();
  const scroller = messageScrollerRef.value;
  if (!scroller) return;
  scroller.scrollTo({
    top: scroller.scrollHeight,
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : behavior
  });
}

function handleMessageScroll() {
  const scroller = messageScrollerRef.value;
  if (!scroller) return;
  followStreamingOutput = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 100;
}

async function sendMessage() {
  const content = draft.value.trim();
  if (!content || !activeConversation.value || isGenerating.value) return;
  try { navigator?.vibrate?.(10); } catch (_) {}
  errorMessage.value = "";
  completionAnnouncement.value = "";
  isGenerating.value = true;
  isThinking.value = false;
  isSearching.value = false;
  followStreamingOutput = true;
  const useWebSearch = webSearchEnabled.value && activeConversationSupportsWebSearch.value;
  const tempUserId = -Date.now();
  const tempAssistantId = tempUserId - 1;
  let activeAssistantId = tempAssistantId;
  let streamStarted = false;
  messages.value.push(
    { id: tempUserId, role: "user", content, status: "completed", webSearchEnabled: useWebSearch },
    {
      id: tempAssistantId,
      role: "assistant",
      content: "",
      status: "generating",
      providerKey: activeConversation.value.providerKey,
      modelKey: activeConversation.value.modelKey,
      webSearchEnabled: useWebSearch,
      sources: []
    }
  );
  draft.value = "";
  await nextTick();
  adjustComposerHeight();
  await scrollToBottom();

  streamController = new AbortController();
  try {
    await streamAiChatReply(
      props.sessionToken,
      activeConversation.value.id,
      { content, clientRequestId: createClientRequestId(), webSearchEnabled: useWebSearch },
      {
        signal: streamController.signal,
        onEvent(event) {
          const assistant = messages.value.find((message) => message.id === activeAssistantId);
          if (event.type === "start") {
            streamStarted = true;
            const userMessage = messages.value.find((message) => message.id === tempUserId);
            if (userMessage) userMessage.id = event.userMessageId;
            if (assistant) {
              assistant.id = event.assistantMessageId;
              activeAssistantId = event.assistantMessageId;
            }
            activeConversation.value = event.conversation;
            conversations.value = conversations.value.map((item) => item.id === event.conversation.id ? event.conversation : item);
          } else if (event.type === "thinking") {
            isSearching.value = false;
            isThinking.value = true;
          } else if (event.type === "search_status") {
            isSearching.value = event.status !== "completed";
            if (followStreamingOutput) void scrollToBottom("auto");
          } else if (event.type === "sources" && assistant) {
            assistant.sources = event.sources || [];
            isSearching.value = false;
            if (followStreamingOutput) void scrollToBottom("auto");
          } else if (event.type === "text_delta" && assistant) {
            isSearching.value = false;
            isThinking.value = false;
            assistant.content += event.delta || "";
            if (followStreamingOutput) void scrollToBottom("auto");
          } else if (event.type === "completed" && assistant) {
            Object.assign(assistant, event.message || {}, { status: "completed" });
            completionAnnouncement.value = "AI 回答已生成完成";
          }
        }
      }
    );
  } catch (error) {
    const assistant = messages.value.find((message) => message.id === activeAssistantId);
    const canceled = streamController.signal.aborted || error?.name === "AbortError";
    if (!streamStarted) {
      messages.value = messages.value.filter((message) => ![tempUserId, tempAssistantId].includes(message.id));
      draft.value = content;
      await nextTick();
      adjustComposerHeight();
    } else if (assistant) {
      assistant.status = canceled ? "canceled" : "failed";
    }
    if (!canceled) errorMessage.value = error.message || "生成回答失败，请稍后重试。";
  } finally {
    isGenerating.value = false;
    isThinking.value = false;
    isSearching.value = false;
    streamController = null;
    try {
      await loadConversations();
      const refreshedActive = conversations.value.find((item) => item.id === activeConversation.value?.id);
      if (refreshedActive) activeConversation.value = refreshedActive;
    } catch {
      // 对话正文已完成，不用列表刷新错误覆盖主流程。
    }
  }
}

function stopGeneration() {
  try { navigator?.vibrate?.(10); } catch (_) {}
  streamController?.abort();
}

function handleComposerKeydown(event) {
  if (event.isComposing || event.key !== "Enter" || event.shiftKey) return;
  if (isMobileInputMode.value) return;
  event.preventDefault();
  void sendMessage();
}

function syncMobileInputMode(event) {
  isMobileInputMode.value = event.matches;
}

async function copyMessage(message) {
  try {
    await navigator.clipboard.writeText(message.content);
    copiedMessageId.value = message.id;
    try { navigator?.vibrate?.(10); } catch (_) {}
    window.setTimeout(() => {
      if (copiedMessageId.value === message.id) copiedMessageId.value = null;
    }, 1600);
  } catch {
    errorMessage.value = "复制失败，请手动选择文本。";
  }
}

function useSuggestion(text) {
  draft.value = text;
  nextTick(() => {
    adjustComposerHeight();
    composerRef.value?.focus();
  });
}

onMounted(() => {
  updateHistoryDay();
  drawerMediaQuery = window.matchMedia("(max-width: 1100px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 1180px) and (max-height: 500px)");
  syncHistoryLayout(drawerMediaQuery);
  drawerMediaQuery.addEventListener?.("change", syncHistoryLayout);
  mobileInputMediaQuery = window.matchMedia("(max-width: 820px), (hover: none) and (pointer: coarse)");
  syncMobileInputMode(mobileInputMediaQuery);
  mobileInputMediaQuery.addEventListener?.("change", syncMobileInputMode);
  window.visualViewport?.addEventListener("resize", handleViewportChange);
  window.visualViewport?.addEventListener("scroll", handleViewportChange);
  void initialize();
});
onBeforeUnmount(() => {
  window.clearTimeout(midnightTimer);
  drawerMediaQuery?.removeEventListener?.("change", syncHistoryLayout);
  streamController?.abort();
  mobileInputMediaQuery?.removeEventListener?.("change", syncMobileInputMode);
  window.visualViewport?.removeEventListener("resize", handleViewportChange);
  window.visualViewport?.removeEventListener("scroll", handleViewportChange);
});
</script>

<template>
  <section class="ai-chat-view" :aria-busy="isBooting || isLoadingMessages || isGenerating">
    <!-- 平板上的浮层以对话工作区为边界，桌面历史栏保留原来的栅格位置。 -->
    <div ref="historyLayer" class="ai-chat-history-layer"></div>
    <Teleport :to="historyLayer || 'body'" :disabled="!usesHistoryDrawer">
    <button
      v-if="isHistoryOpen"
      type="button"
      class="ai-chat-history-backdrop"
      tabindex="-1"
      aria-hidden="true"
      @click="closeHistory"
    ></button>

    <aside
      id="ai-chat-history"
      class="ai-chat-history"
      aria-label="历史会话与新建对话"
      :role="isHistoryOpen ? 'dialog' : undefined"
      :aria-modal="isHistoryOpen || undefined"
      :inert="usesHistoryDrawer && !isHistoryOpen ? true : undefined"
      :class="{ 'is-open': isHistoryOpen }"
      @keydown.esc.stop="closeHistory"
      @keydown.tab="trapHistoryTab"
      @touchstart.passive="handleDrawerTouchStart"
      @touchmove.passive="handleDrawerTouchMove"
      @touchend.passive="handleDrawerTouchEnd"
      @pointerdown="handleDrawerPointerDown"
      @pointermove="handleDrawerPointerMove"
      @pointerup="handleDrawerPointerUp"
    >
      <div class="ai-chat-history-heading">
        <h1><Bot :size="20" aria-hidden="true" />{{ providers.length ? "新对话设置" : "AI 对话" }}</h1>
        <button ref="historyCloseRef" type="button" class="ai-chat-icon-button ai-chat-history-close" aria-label="关闭对话历史" @click="closeHistory">
          <X :size="19" />
        </button>
      </div>

      <div v-if="providers.length" class="ai-chat-model-picker" role="group" aria-label="新对话使用的服务商和模型">
        <div class="ai-chat-model-fields">
          <label>
            <span>服务商</span>
            <select v-model="selectedProviderKey" :disabled="isGenerating || isCreatingConversation">
              <option v-for="provider in providers" :key="provider.key" :value="provider.key">{{ provider.label }}</option>
            </select>
          </label>
          <label>
            <span>模型</span>
            <select v-model="selectedModelKey" :disabled="isGenerating || isCreatingConversation">
              <option v-for="model in availableModels" :key="model.key" :value="model.key">{{ model.label }}</option>
            </select>
          </label>
        </div>
        <button
          type="button"
          class="ai-chat-new-button"
          :disabled="!selectedModelKey || isCreatingConversation || isGenerating"
          @click="createConversation"
        >
          <Loader2 v-if="isCreatingConversation" :size="17" class="animate-spin" />
          <Plus v-else :size="17" />
          新建对话
        </button>
      </div>

      <div class="ai-chat-history-search" role="search">
        <Search :size="16" aria-hidden="true" />
        <input
          ref="historySearchRef"
          v-model="historyQuery"
          type="text"
          placeholder="搜索历史会话"
          aria-label="搜索历史会话标题"
          @keydown.esc.stop="historyQuery ? clearHistorySearch() : closeHistory()"
        />
        <span aria-live="polite">{{ history.count }}<span class="sr-only"> 条会话</span></span>
        <button v-if="historyQuery" type="button" aria-label="清空搜索" @click="clearHistorySearch">
          <X :size="16" aria-hidden="true" />
        </button>
      </div>
      <div ref="historyListRef" class="ai-chat-conversation-list">
        <p v-if="!history.count && !isBooting" class="ai-chat-history-empty">
          {{ historyQuery.trim() ? "未找到匹配的会话" : "还没有对话记录" }}
        </p>
        <section v-for="group in history.groups" :key="group.label" class="ai-chat-history-group">
          <h2>{{ group.label }}<span>{{ group.items.length }}</span></h2>
          <ul>
            <li v-for="conversation in group.items" :key="conversation.id"
              class="ai-chat-conversation-item" :class="{ active: activeConversation?.id === conversation.id }">
              <button
                type="button"
                class="ai-chat-conversation-open"
                :disabled="isGenerating || isCreatingConversation"
                :aria-current="activeConversation?.id === conversation.id ? 'true' : undefined"
                :title="conversation.title"
                @click="selectConversation(conversation)"
              >
                <strong>{{ conversation.title }}</strong>
                <small>
                  <span>{{ conversation.modelKey }}</span>
                  <time v-if="conversation.updatedAt" :datetime="conversation.updatedAt">{{ formatConversationTime(conversation.updatedAt) }}</time>
                </small>
              </button>
              <button
                type="button"
                class="ai-chat-conversation-action"
                :disabled="isGenerating || isCreatingConversation || isLoadingMessages"
                :aria-label="`管理对话：${conversation.title}`"
                aria-haspopup="dialog"
                title="重命名或删除"
                @click="editingConversation = conversation"
              >
                <Ellipsis :size="18" aria-hidden="true" />
              </button>
            </li>
          </ul>
        </section>
      </div>
    </aside>
    </Teleport>

    <AiChatConversationDialog
      v-if="editingConversation"
      :conversation="editingConversation"
      :session-token="sessionToken"
      @renamed="onConversationRenamed"
      @deleted="onConversationDeleted"
      @close="editingConversation = null"
    />

    <main class="ai-chat-main" :inert="isHistoryOpen || undefined">
      <header class="ai-chat-main-header">
        <button ref="historyTriggerRef" type="button" class="ai-chat-icon-button ai-chat-history-trigger"
          aria-label="打开对话历史" aria-controls="ai-chat-history" :aria-expanded="isHistoryOpen" @click="isHistoryOpen = true">
          <History :size="19" />
        </button>
        <div class="ai-chat-title-block">
          <strong>{{ activeConversation?.title || "开始一段新对话" }}</strong>
          <span v-if="activeConversation" class="ai-chat-model-badge">
            {{ activeConversationProvider?.label || activeConversation.providerKey }} · {{ activeConversationModelLabel }}
          </span>
          <span v-else>对话历史将在手机和 PC 间同步</span>
        </div>
        <button
          v-if="activeConversation"
          type="button"
          class="ai-chat-icon-button"
          :disabled="isGenerating || isCreatingConversation || isLoadingMessages"
          aria-label="修改会话标题"
          aria-haspopup="dialog"
          title="修改标题"
          @click="editingConversation = activeConversation"
        >
          <Pencil :size="17" />
        </button>
      </header>

      <div v-if="isBooting" class="ai-chat-centered-state" role="status">
        <Loader2 :size="28" class="animate-spin" />
        <p>正在加载 AI 工作台...</p>
      </div>

      <div v-else-if="!providers.length" class="ai-chat-centered-state ai-chat-config-state">
        <Bot :size="36" />
        <h2>尚未配置 AI 服务</h2>
        <p>请在后端环境变量中配置 DeepSeek 或智谱 API Key，然后重启服务。</p>
      </div>

      <div v-else-if="!activeConversation" class="ai-chat-empty-state">
        <div class="ai-chat-empty-icon"><Bot :size="34" /></div>
        <p class="ai-chat-eyebrow">MULTI-MODEL CHAT</p>
        <h2>选择模型，开始对话</h2>
        <p>支持 DeepSeek 与智谱 GLM。每个会话固定使用一个模型，历史记录会安全地同步到你的账号。</p>
        <button type="button" class="ai-chat-empty-create" :disabled="isCreatingConversation" @click="createConversation">
          <Plus :size="18" />
          创建第一个对话
        </button>
      </div>

      <template v-else>
        <div
          ref="messageScrollerRef"
          class="ai-chat-messages"
          role="log"
          aria-label="对话消息"
          @scroll.passive="handleMessageScroll"
        >
          <div v-if="isLoadingMessages" class="ai-chat-centered-state" role="status">
            <Loader2 :size="24" class="animate-spin" />
            <p>正在加载消息...</p>
          </div>
          <div v-else-if="!messages.length" class="ai-chat-welcome">
            <div class="ai-chat-empty-icon"><Bot :size="30" /></div>
            <h2>有什么想聊的？</h2>
            <p>你可以直接提问，也可以从下面的例子开始。</p>
            <div class="ai-chat-suggestions">
              <button type="button" @click="useSuggestion('帮我梳理今天最重要的三件事')">梳理今日重点</button>
              <button type="button" @click="useSuggestion('请用通俗的方式解释一个我不熟悉的概念')">解释复杂概念</button>
              <button type="button" @click="useSuggestion('帮我润色下面这段文字：')">润色一段文字</button>
            </div>
          </div>
          <div v-else class="ai-chat-message-stack">
            <article
              v-for="message in messages"
              :key="message.id"
              class="ai-chat-message"
              :class="`is-${message.role}`"
            >
              <div class="ai-chat-message-avatar" aria-hidden="true">
                <Bot v-if="message.role === 'assistant'" :size="17" />
                <span v-else>我</span>
              </div>
              <div class="ai-chat-message-body">
                <div v-if="message.role === 'assistant'" class="ai-chat-markdown">
                  <div class="ai-chat-markdown-inner" v-html="renderMessage(message.content)"></div>
                  <span v-if="message.status === 'generating'" class="ai-chat-typing-cursor" aria-hidden="true"></span>
                </div>
                <p v-else class="ai-chat-user-content">{{ message.content }}</p>
                <section
                  v-if="message.role === 'assistant' && message.sources?.length"
                  class="ai-chat-sources"
                  :aria-label="`联网来源，共 ${message.sources.length} 条`"
                >
                  <div class="ai-chat-sources-heading">
                    <Globe2 :size="14" aria-hidden="true" />
                    <span>联网来源</span>
                    <small>{{ message.sources.length }}</small>
                  </div>
                  <div class="ai-chat-source-list">
                    <a
                      v-for="(source, sourceIndex) in message.sources"
                      :key="source.url"
                      :href="source.url"
                      target="_blank"
                      rel="noopener noreferrer"
                      :title="source.title || sourceSiteName(source)"
                      :aria-label="`打开来源 ${sourceIndex + 1}：${source.title || sourceSiteName(source)}`"
                    >
                      <span>
                        <strong>{{ source.title || sourceSiteName(source) }}</strong>
                        <small>{{ sourceSiteName(source) }}</small>
                      </span>
                      <ExternalLink :size="14" aria-hidden="true" />
                    </a>
                  </div>
                </section>
                <div v-if="message.role === 'assistant'" class="ai-chat-message-meta">
                  <span v-if="message.status === 'generating' && isSearching" class="ai-chat-generating-status">
                    <Globe2 :size="13" /> 正在搜索网页
                  </span>
                  <span v-else-if="message.status === 'generating' && isThinking" class="ai-chat-generating-status">
                    <Loader2 :size="13" class="animate-spin" /> 正在思考
                  </span>
                  <span v-else-if="message.status === 'generating'" class="ai-chat-generating-status">
                    <Loader2 :size="13" class="animate-spin" /> 正在生成
                  </span>
                  <span v-else-if="message.status === 'canceled'">已停止</span>
                  <span v-else-if="message.status === 'failed'" class="text-rose-600">生成失败</span>
                  <button v-if="message.content" type="button" :aria-label="copiedMessageId === message.id ? '已复制回答' : '复制回答'" @click="copyMessage(message)">
                    <Check v-if="copiedMessageId === message.id" :size="14" />
                    <Copy v-else :size="14" />
                    {{ copiedMessageId === message.id ? "已复制" : "复制" }}
                  </button>
                </div>
              </div>
            </article>
          </div>
        </div>

        <footer class="ai-chat-composer-shell" :class="{ 'is-keyboard-open': isKeyboardOpen }">
          <div v-if="draft.length > 10000" class="ai-chat-composer-label">
            <span>输入字数</span>
            <span>{{ draft.length }} / 12000</span>
          </div>
          <div class="ai-chat-composer" :class="{ 'is-generating': isGenerating }">
            <button
              type="button"
              class="ai-chat-web-search-toggle"
              :class="{ active: webSearchEnabled }"
              :disabled="isGenerating || !activeConversationSupportsWebSearch"
              :aria-pressed="webSearchEnabled"
              :aria-label="webSearchEnabled ? '关闭联网搜索' : '开启联网搜索'"
              :title="activeConversationSupportsWebSearch ? (webSearchEnabled ? '关闭联网搜索' : '开启联网搜索') : '当前模型不支持联网搜索'"
              @click="toggleWebSearch"
            >
              <Globe2 :size="16" aria-hidden="true" />
              <span class="ai-chat-web-search-text">联网搜索</span>
            </button>
            <textarea
              ref="composerRef"
              v-model="draft"
              rows="1"
              maxlength="12000"
              :placeholder="composerPlaceholder"
              aria-label="输入发送给 AI 的消息"
              :disabled="isGenerating"
              @input="adjustComposerHeight"
              @keydown="handleComposerKeydown"
            ></textarea>
            <button
              v-if="isGenerating"
              type="button"
              class="ai-chat-send-button is-stop"
              aria-label="停止生成"
              title="停止生成"
              @click="stopGeneration"
            >
              <Square :size="17" fill="currentColor" />
            </button>
            <button
              v-else
              type="button"
              class="ai-chat-send-button"
              :disabled="!canSend"
              aria-label="发送消息"
              title="发送消息"
              @click="sendMessage"
            >
              <Send :size="18" />
            </button>
          </div>
          <p>AI 生成内容可能不准确，请核实重要信息。</p>
        </footer>
      </template>
      <span class="sr-only" aria-live="polite">{{ completionAnnouncement }}</span>
    </main>
  </section>
</template>

<style scoped>
.ai-chat-view {
  --chat-border: rgba(148, 163, 184, 0.28);
  --chat-muted: #64748b;
  --chat-primary: #0f766e;
  --chat-sidebar-width: clamp(232px, 18vw, 300px);
  --chat-content-width: clamp(760px, 66vw, 1040px);
  --chat-composer-width: clamp(720px, 60vw, 920px);
  display: grid;
  grid-template-columns: var(--chat-sidebar-width) minmax(0, 1fr);
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  border: 1px solid var(--chat-border);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 16px 45px rgba(15, 23, 42, 0.08);
}

.ai-chat-history-layer { display: contents; }

.ai-chat-history {
  --history-surface: #fff;
  --history-ink: #243449;
  --history-secondary: #52657a;
  --history-accent: #0f766e;
  --history-tint: #e5f5f1;
  --history-hover: #edf2f6;
  --history-control-height: 36px;
  overflow-anchor: none;
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  border-right: 1px solid var(--chat-border);
  background: rgba(248, 250, 252, 0.92);
  padding: 12px 10px 10px;
}

.ai-chat-history-heading,
.ai-chat-main-header,
.ai-chat-composer-label,
.ai-chat-message-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.ai-chat-history-heading h1 {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  margin: 0 4px;
  color: var(--history-ink);
  font-size: 17px;
  font-weight: 750;
  line-height: 1.2;
}

.ai-chat-history-heading h1 svg {
  color: var(--history-accent);
}

.ai-chat-eyebrow {
  margin: 0;
  color: var(--chat-primary);
  font-size: 10px;
  font-weight: 850;
  letter-spacing: 0.14em;
}

.ai-chat-icon-button {
  display: inline-grid;
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
  place-items: center;
  border: 1px solid var(--chat-border);
  border-radius: 11px;
  background: #fff;
  color: #475569;
  cursor: pointer;
  transition: border-color 160ms ease, background-color 160ms ease, color 160ms ease;
}

.ai-chat-icon-button:hover:not(:disabled),
.ai-chat-icon-button:focus-visible {
  border-color: rgba(15, 118, 110, 0.4);
  background: #f0fdfa;
  color: var(--chat-primary);
}

.ai-chat-icon-button:focus-visible,
.ai-chat-new-button:focus-visible,
.ai-chat-send-button:focus-visible,
.ai-chat-conversation-open:focus-visible,
.ai-chat-conversation-action:focus-visible,
.ai-chat-message-meta button:focus-visible,
.ai-chat-web-search-toggle:focus-visible,
.ai-chat-source-list a:focus-visible,
.ai-chat-error button:focus-visible,
.ai-chat-suggestions button:focus-visible,
.ai-chat-empty-create:focus-visible {
  outline: 2px solid rgba(13, 148, 136, 0.55);
  outline-offset: 2px;
}

.ai-chat-icon-button:disabled,
.ai-chat-new-button:disabled,
.ai-chat-conversation-action:disabled,
.ai-chat-conversation-open:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.ai-chat-history-close,
.ai-chat-history-trigger,
.ai-chat-history-backdrop {
  display: none;
}

.ai-chat-model-picker {
  display: grid;
  gap: 8px;
  margin-top: 8px;
}

.ai-chat-model-fields,
.ai-chat-history-search {
  border: 1px solid var(--chat-border);
  border-radius: 11px;
  background: var(--history-surface);
  color: var(--history-secondary);
}

.ai-chat-model-picker label {
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr);
  align-items: center;
  padding: 0 6px 0 10px;
  font-size: 12px;
  font-weight: 600;
}

.ai-chat-model-picker label + label { border-top: 1px solid var(--chat-border); }

.ai-chat-model-picker select {
  width: 100%;
  min-width: 0;
  min-height: var(--history-control-height);
  border: 0;
  border-radius: 6px;
  background: var(--history-surface);
  color: var(--history-ink);
  padding-inline: 3px;
  text-overflow: ellipsis;
  font-size: 13px;
  cursor: pointer;
}

.ai-chat-composer-label {
  color: var(--chat-muted);
  font-size: 11px;
  font-weight: 750;
}

.ai-chat-new-button,
.ai-chat-empty-create {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  justify-content: center;
  gap: 7px;
  border: 0;
  border-radius: 10px;
  background: var(--chat-primary);
  color: #fff;
  font-size: 13px;
  font-weight: 800;
  cursor: pointer;
  transition: background-color 160ms ease, opacity 160ms ease;
}

.ai-chat-new-button:hover:not(:disabled),
.ai-chat-empty-create:hover:not(:disabled) {
  background: #115e59;
}

.ai-chat-history-search {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: var(--history-control-height);
  padding-inline: 10px 6px;
  margin: 12px 0 8px;
}

.ai-chat-history-search:focus-within,
.ai-chat-model-fields:focus-within {
  border-color: var(--history-accent);
  box-shadow: 0 0 0 2px var(--history-tint);
}

.ai-chat-history-search input {
  min-width: 0;
  flex: 1;
  height: calc(var(--history-control-height) - 2px);
  border: 0;
  padding: 0;
  outline: none;
  color: var(--history-ink);
  background: transparent;
  font-size: 13px;
}

.ai-chat-history-search input::placeholder { color: var(--history-secondary); }
.ai-chat-history-search > span, .ai-chat-history-group h2 span {
  padding-inline: 5px;
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.ai-chat-conversation-list {
  min-height: 0;
  flex: 1 1 auto;
  overflow-y: auto;
  overflow-anchor: none;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--chat-border) transparent;
}

.ai-chat-history-empty {
  margin: 28px 6px;
  color: var(--history-secondary);
  font-size: 13px;
  text-align: center;
}

.ai-chat-history-group + .ai-chat-history-group { margin-top: 6px; }
.ai-chat-history-group h2 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 26px;
  margin: 0;
  padding-inline: 10px 6px;
  border-radius: 7px;
  color: var(--history-secondary);
  background: var(--history-hover);
  font-size: 12px;
  font-weight: 700;
}
.ai-chat-history-group ul { padding: 0; margin: 0; list-style: none; }

.ai-chat-conversation-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) var(--history-control-height);
  align-items: center;
  border-radius: 9px;
  transition: background-color 160ms ease;
}

.ai-chat-conversation-item:hover { background: var(--history-hover); }
.ai-chat-conversation-item.active {
  background: var(--history-tint);
  box-shadow: inset 3px 0 var(--history-accent);
}

.ai-chat-conversation-open {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: center;
  gap: 2px;
  min-width: 0;
  min-height: 46px;
  padding: 4px 2px 4px 10px;
  border: 0;
  border-radius: inherit;
  background: transparent;
  text-align: left;
  color: var(--history-secondary);
  cursor: pointer;
}

.ai-chat-conversation-open strong,
.ai-chat-conversation-open small span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ai-chat-conversation-open strong {
  color: var(--history-ink);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
}

.ai-chat-conversation-item.active .ai-chat-conversation-open strong { color: var(--history-accent); font-weight: 750; }
.ai-chat-conversation-open small {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 5px;
  font-size: 11px;
  line-height: 1.35;
}

.ai-chat-conversation-open time { flex: none; font-variant-numeric: tabular-nums; }

.ai-chat-conversation-action,
.ai-chat-history-search button {
  display: grid;
  place-items: center;
  width: var(--history-control-height);
  height: var(--history-control-height);
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--history-secondary);
  cursor: pointer;
}

.ai-chat-conversation-action { height: 44px; }
.ai-chat-history-search button { margin: -1px -6px -1px 0; }
.ai-chat-conversation-action:hover:not(:disabled),
.ai-chat-history-search button:hover {
  background: var(--history-surface);
  color: var(--history-accent);
}
.ai-chat-conversation-open:focus-visible,
.ai-chat-conversation-action:focus-visible,
.ai-chat-history-search button:focus-visible { outline: 2px solid var(--history-accent); outline-offset: -2px; }

.ai-chat-main {
  display: grid;
  min-width: 0;
  min-height: 0;
  height: 100%;
  grid-template-rows: auto auto minmax(0, 1fr) auto;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.78);
}

.ai-chat-main-header {
  position: relative;
  z-index: 2;
  grid-row: 1;
  min-height: 66px;
  gap: 12px;
  border-bottom: 1px solid var(--chat-border);
  padding: 10px 18px;
}

.ai-chat-title-block {
  min-width: 0;
  flex: 1 1 auto;
}

.ai-chat-title-block strong,
.ai-chat-title-block > span {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ai-chat-title-block strong {
  color: #0f172a;
  font-size: 15px;
}

.ai-chat-title-block > span {
  margin-top: 3px;
  color: var(--chat-muted);
  font-size: 11px;
}

.ai-chat-title-block .ai-chat-model-badge {
  display: inline-flex;
  max-width: 100%;
  border-radius: 999px;
  background: #f0fdfa;
  color: var(--chat-primary);
  padding: 3px 8px;
  font-weight: 750;
}

.ai-chat-error {
  display: flex;
  grid-row: 2;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 10px 16px 0;
  border: 1px solid #fecdd3;
  border-radius: 9px;
  background: #fff1f2;
  color: #9f1239;
  padding: 9px 11px;
  font-size: 12px;
}

.ai-chat-error button {
  display: grid;
  width: 32px;
  height: 32px;
  place-items: center;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.ai-chat-centered-state,
.ai-chat-empty-state,
.ai-chat-welcome {
  display: flex;
  min-height: 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--chat-muted);
  text-align: center;
}

.ai-chat-centered-state {
  grid-row: 3;
  gap: 8px;
}

.ai-chat-centered-state p,
.ai-chat-empty-state p,
.ai-chat-welcome p {
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
}

.ai-chat-config-state h2,
.ai-chat-empty-state h2,
.ai-chat-welcome h2 {
  margin: 12px 0 7px;
  color: #0f172a;
  font-size: 22px;
}

.ai-chat-empty-state {
  grid-row: 3;
  max-width: 520px;
  justify-self: center;
  padding: 32px;
}

.ai-chat-empty-state .ai-chat-eyebrow {
  margin-top: 16px;
}

.ai-chat-empty-icon {
  display: grid;
  width: 66px;
  height: 66px;
  place-items: center;
  border: 1px solid rgba(15, 118, 110, 0.2);
  border-radius: 20px;
  background: #ecfdf5;
  color: var(--chat-primary);
}

.ai-chat-empty-create {
  margin-top: 20px;
  padding: 0 18px;
}

.ai-chat-messages {
  grid-row: 3;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-behavior: smooth;
  scrollbar-gutter: stable;
}

.ai-chat-welcome {
  min-height: 100%;
  padding: 32px 20px;
}

.ai-chat-suggestions {
  display: grid;
  width: min(100%, 620px);
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin-top: 22px;
}

.ai-chat-suggestions button {
  min-height: 64px;
  border: 1px solid var(--chat-border);
  border-radius: 11px;
  background: #fff;
  color: #334155;
  padding: 10px 12px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: border-color 160ms ease, background-color 160ms ease;
}

.ai-chat-suggestions button:hover {
  border-color: rgba(15, 118, 110, 0.36);
  background: #f0fdfa;
}

.ai-chat-message-stack {
  width: min(100%, var(--chat-content-width));
  margin: 0 auto;
  padding: 24px clamp(18px, 4vw, 48px) 30px;
}

.ai-chat-message {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  margin-bottom: 24px;
}

.ai-chat-message.is-user {
  flex-direction: row-reverse;
}

.ai-chat-message-avatar {
  display: grid;
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
  place-items: center;
  border-radius: 9px;
  background: #ecfdf5;
  color: var(--chat-primary);
  font-size: 11px;
  font-weight: 850;
}

.is-user .ai-chat-message-avatar {
  background: #0f766e;
  color: #fff;
}

.ai-chat-message-body {
  min-width: 0;
  max-width: min(760px, calc(100% - 48px));
}

.ai-chat-user-content {
  margin: 0;
  border-radius: 14px 4px 14px 14px;
  background: #0f766e;
  color: #fff;
  padding: 10px 14px;
  font-size: 14px;
  line-height: 1.65;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.ai-chat-markdown {
  color: #1e293b;
  font-size: 14px;
  line-height: 1.75;
  overflow-wrap: anywhere;
}

.ai-chat-markdown :deep(p) { margin: 0 0 12px; }
.ai-chat-markdown :deep(p:last-child) { margin-bottom: 0; }
.ai-chat-markdown :deep(ul),
.ai-chat-markdown :deep(ol) { margin: 9px 0; padding-left: 22px; }
.ai-chat-markdown :deep(a) { color: #0f766e; text-decoration: underline; text-underline-offset: 2px; }
.ai-chat-markdown :deep(code) { border-radius: 5px; background: #f1f5f9; padding: 2px 5px; font-size: 0.9em; }
.ai-chat-markdown :deep(pre) { overflow-x: auto; border: 1px solid #334155; border-radius: 10px; background: #0f172a; color: #e2e8f0; padding: 13px; }
.ai-chat-markdown :deep(pre code) { background: transparent; color: inherit; padding: 0; }
.ai-chat-markdown :deep(blockquote) { margin: 12px 0; border-left: 3px solid #5eead4; color: #475569; padding-left: 12px; }

.ai-chat-sources {
  margin-top: 14px;
  border: 1px solid rgba(15, 118, 110, 0.18);
  border-radius: 11px;
  background: rgba(240, 253, 250, 0.72);
  padding: 10px;
}

.ai-chat-sources-heading {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--chat-primary);
  font-size: 11px;
  font-weight: 800;
}

.ai-chat-sources-heading small {
  display: inline-grid;
  min-width: 19px;
  height: 19px;
  place-items: center;
  border-radius: 999px;
  background: rgba(15, 118, 110, 0.12);
  font-size: 10px;
}

.ai-chat-source-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
  margin-top: 8px;
}

.ai-chat-source-list a {
  display: flex;
  min-width: 0;
  min-height: 44px;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  border: 1px solid var(--chat-border);
  border-radius: 8px;
  background: #fff;
  color: #334155;
  padding: 7px 9px;
  text-decoration: none;
  touch-action: manipulation;
  transition: border-color 160ms ease, background-color 160ms ease;
}

.ai-chat-source-list a:hover {
  border-color: rgba(15, 118, 110, 0.38);
  background: #f8fffe;
}

.ai-chat-source-list a > span { min-width: 0; }
.ai-chat-source-list a strong,
.ai-chat-source-list a small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ai-chat-source-list a strong { font-size: 11px; line-height: 1.35; }
.ai-chat-source-list a small { margin-top: 2px; color: #94a3b8; font-size: 9px; }
.ai-chat-source-list a > svg { flex: 0 0 auto; color: var(--chat-primary); }

.ai-chat-message-meta {
  min-height: 26px;
  justify-content: flex-start;
  gap: 12px;
  margin-top: 5px;
  color: #94a3b8;
  font-size: 11px;
}

.ai-chat-message-meta button,
.ai-chat-generating-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.ai-chat-message-meta button {
  min-height: 30px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #64748b;
  padding: 0 7px;
  cursor: pointer;
}

.ai-chat-message-meta button:hover { background: #f1f5f9; color: #0f766e; }

.ai-chat-composer-shell {
  position: sticky;
  z-index: 5;
  grid-row: 4;
  bottom: 0;
  flex: 0 0 auto;
  border-top: 1px solid var(--chat-border);
  background: rgba(255, 255, 255, 0.96);
  padding: 10px clamp(16px, 4vw, 48px) 9px;
}

.ai-chat-composer-label {
  width: min(100%, var(--chat-composer-width));
  margin: 0 auto 5px;
}

.ai-chat-composer {
  display: flex;
  width: min(100%, var(--chat-composer-width));
  align-items: flex-end;
  gap: 8px;
  margin: 0 auto;
  border: 1px solid rgba(100, 116, 139, 0.35);
  border-radius: 13px;
  background: #fff;
  padding: 7px;
  box-shadow: 0 8px 26px rgba(15, 23, 42, 0.08);
}

.ai-chat-composer:focus-within {
  border-color: rgba(13, 148, 136, 0.64);
  box-shadow: 0 0 0 3px rgba(20, 184, 166, 0.12);
}

.ai-chat-composer textarea {
  min-width: 0;
  min-height: 42px;
  max-height: 144px;
  flex: 1 1 auto;
  resize: none;
  border: 0;
  outline: 0;
  background: transparent;
  color: #0f172a;
  padding: 10px 8px;
  font-size: 14px;
  line-height: 1.55;
}

.ai-chat-composer textarea::placeholder { color: #94a3b8; }

.ai-chat-web-search-toggle {
  display: inline-flex;
  min-width: max-content;
  height: 44px;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px solid var(--chat-border);
  border-radius: 10px;
  background: #f8fafc;
  color: #64748b;
  padding: 0 10px;
  font-size: 11px;
  font-weight: 800;
  cursor: pointer;
  touch-action: manipulation;
  transition: border-color 160ms ease, background-color 160ms ease, color 160ms ease;
}

.ai-chat-web-search-toggle:hover:not(:disabled) {
  border-color: rgba(15, 118, 110, 0.4);
  color: var(--chat-primary);
}

.ai-chat-web-search-toggle.active {
  border-color: rgba(15, 118, 110, 0.42);
  background: #ccfbf1;
  color: #115e59;
}

.ai-chat-web-search-toggle:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.ai-chat-send-button {
  display: grid;
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
  place-items: center;
  border: 0;
  border-radius: 10px;
  background: var(--chat-primary);
  color: #fff;
  cursor: pointer;
  transition: background-color 160ms ease, opacity 160ms ease;
}

.ai-chat-send-button:hover:not(:disabled) { background: #115e59; }
.ai-chat-send-button:disabled { cursor: not-allowed; opacity: 0.35; }
.ai-chat-send-button.is-stop { background: #be123c; }
.ai-chat-send-button.is-stop:hover { background: #9f1239; }

.ai-chat-icon-button:active:not(:disabled),
.ai-chat-new-button:active:not(:disabled),
.ai-chat-send-button:active:not(:disabled),
.ai-chat-conversation-open:active:not(:disabled),
.ai-chat-conversation-action:active:not(:disabled),
.ai-chat-message-meta button:active:not(:disabled),
.ai-chat-web-search-toggle:active:not(:disabled),
.ai-chat-source-list a:active,
.ai-chat-error button:active:not(:disabled),
.ai-chat-suggestions button:active:not(:disabled),
.ai-chat-empty-create:active:not(:disabled) { opacity: 0.72; }

.ai-chat-composer-shell > p {
  margin: 6px 0 0;
  color: #94a3b8;
  font-size: 10px;
  text-align: center;
}

@media (max-width: 1040px) {
  .ai-chat-view { --chat-sidebar-width: 232px; }
  .ai-chat-message-stack { padding-inline: 24px; }
}

@media (min-width: 1600px) {
  .ai-chat-view {
    --chat-sidebar-width: clamp(280px, 17vw, 340px);
    --chat-content-width: min(1120px, 70vw);
    --chat-composer-width: min(980px, 64vw);
  }

  .ai-chat-main-header { padding-inline: clamp(22px, 2vw, 36px); }
  .ai-chat-message-stack { padding-inline: clamp(36px, 5vw, 72px); }
}

@media (min-width: 821px) and (max-height: 720px) {
  .ai-chat-history { padding-block: 12px 8px; }
  .ai-chat-history-heading h1 { font-size: 18px; }
  .ai-chat-main-header { min-height: 56px; padding-block: 6px; }
  .ai-chat-message-stack { padding-block: 16px 20px; }
  .ai-chat-message { margin-bottom: 18px; }
  .ai-chat-composer-shell { padding-block: 7px 6px; }
  .ai-chat-composer-shell > p { margin-top: 4px; }
}

@media (min-width: 821px) and (max-height: 600px) {
  .ai-chat-eyebrow,
  .ai-chat-composer-label,
  .ai-chat-composer-shell > p { display: none; }
  .ai-chat-main-header { min-height: 52px; }
  .ai-chat-composer textarea { max-height: 104px; }
}

@media (max-width: 1100px), (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 1180px) and (max-height: 500px) {
  .ai-chat-view {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    max-height: 100%;
    min-height: 0;
    flex: 1 1 auto;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    overflow: hidden;
    overscroll-behavior-y: contain;
  }

  .ai-chat-main {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    flex: 1 1 auto;
    overflow: hidden;
  }

  .ai-chat-history {
    --history-control-height: 44px;
    position: fixed;
    z-index: 92;
    inset: 0 auto 0 0;
    width: min(88vw, 330px);
    height: 100dvh;
    visibility: hidden;
    transform: translateX(-105%);
    padding: calc(8px + env(safe-area-inset-top)) 12px calc(8px + env(safe-area-inset-bottom));
    border-radius: 0 22px 22px 0;
    -webkit-backdrop-filter: blur(25px) saturate(180%);
    backdrop-filter: blur(25px) saturate(180%);
    background: rgba(255, 255, 255, 0.92);
    border-right: 1px solid rgba(255, 255, 255, 0.6);
    box-shadow: 10px 0 35px rgba(15, 23, 42, 0.15);
    touch-action: pan-y;
    transition: transform 220ms cubic-bezier(0.4, 0, 0.2, 1), visibility 220ms ease;
  }

  /* 先让关闭按钮可聚焦，滑入动画只过渡位移。 */
  .ai-chat-history.is-open {
    visibility: visible;
    transform: translateX(0);
    transition-property: transform;
  }
  .ai-chat-history-heading { transition-property: none; }

  .ai-chat-history-backdrop {
    position: fixed;
    z-index: 91;
    inset: 0;
    display: block;
    border: 0;
    background: rgba(15, 23, 42, 0.48);
    -webkit-backdrop-filter: blur(3px);
    backdrop-filter: blur(3px);
  }

  .ai-chat-history-close,
  .ai-chat-history-trigger { display: inline-grid; }
  .ai-chat-model-picker { margin-top: 6px; }
  .ai-chat-history-search { margin-top: 10px; }
  .ai-chat-history-search input { font-size: 16px; }
  .ai-chat-history-search input::placeholder { font-size: 14px; }
  .ai-chat-conversation-open { min-height: 48px; }
  .ai-chat-conversation-open strong { font-size: 14px; }
  .ai-chat-conversation-open small { font-size: 12px; }
  .ai-chat-new-button { border-radius: 12px; font-weight: 700; min-height: 44px; }
  .ai-chat-new-button:active:not(:disabled) { transform: scale(0.97); }
  .ai-chat-error button,
  .ai-chat-message-meta button { min-width: 44px; min-height: 44px; border-radius: 8px; }

  .ai-chat-main-header {
    min-height: 44px;
    height: 44px;
    padding: 4px max(10px, env(safe-area-inset-right)) 4px max(10px, env(safe-area-inset-left));
    background: rgba(255, 255, 255, 0.82) !important;
    -webkit-backdrop-filter: blur(20px) saturate(180%);
    backdrop-filter: blur(20px) saturate(180%);
    border-bottom: 1px solid rgba(148, 163, 184, 0.18);
    box-shadow: inset 0 -1px 0 rgba(255, 255, 255, 0.6);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
    z-index: 10;
  }
  .ai-chat-main-header > .ai-chat-icon-button {
    width: 36px;
    height: 36px;
    min-width: 36px;
    min-height: 36px;
    border-radius: 50%;
    border: 1px solid rgba(148, 163, 184, 0.2);
    background: rgba(241, 245, 249, 0.85);
    color: #475569;
    display: grid;
    place-items: center;
    transition: transform 0.15s ease, background-color 0.15s ease;
  }
  .ai-chat-main-header > .ai-chat-icon-button:active { transform: scale(0.92); }

  .ai-chat-title-block {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    min-width: 0;
    flex: 1;
  }
  .ai-chat-title-block strong {
    font-size: 13.5px;
    line-height: 1.3;
    max-width: 210px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ai-chat-title-block .ai-chat-model-badge {
    font-size: 9.5px;
    padding: 1px 7px;
    border-radius: 999px;
    line-height: 1.2;
    background: rgba(15, 118, 110, 0.1);
    color: #0f766e;
    border: 1px solid rgba(15, 118, 110, 0.15);
  }

  .ai-chat-messages {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior-y: contain;
    padding-bottom: 8px;
  }
  .ai-chat-message-stack {
    padding: 14px max(12px, env(safe-area-inset-right)) 16px max(12px, env(safe-area-inset-left));
  }
  .ai-chat-message {
    gap: 9px;
    margin-bottom: 16px;
  }
  .ai-chat-message-avatar {
    display: grid !important;
    width: 28px !important;
    height: 28px !important;
    flex: 0 0 28px !important;
    border-radius: 9px;
    font-size: 11px;
  }
  .ai-chat-message.is-user {
    flex-direction: row-reverse;
    justify-content: flex-start;
  }
  .ai-chat-message.is-user .ai-chat-message-body {
    max-width: calc(100% - 38px);
  }
  .ai-chat-message.is-user .ai-chat-user-content {
    margin: 0;
    border-radius: 18px 18px 4px 18px;
    background: linear-gradient(135deg, #0f766e 0%, #115e59 100%);
    color: #ffffff;
    padding: 10px 14px;
    font-size: 15px;
    line-height: 1.5;
    box-shadow: 0 2px 8px rgba(15, 118, 110, 0.2);
  }
  .ai-chat-message:not(.is-user) .ai-chat-message-body {
    max-width: calc(100% - 38px);
    border-radius: 18px 18px 18px 4px;
    background: rgba(255, 255, 255, 0.88);
    border: 1px solid rgba(226, 232, 240, 0.85);
    padding: 12px 14px;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 2px 10px rgba(15, 23, 42, 0.03);
    -webkit-backdrop-filter: blur(12px);
    backdrop-filter: blur(12px);
  }
  .ai-chat-message:not(.is-user) .ai-chat-markdown {
    font-size: 14.5px;
    line-height: 1.65;
    color: #1e293b;
  }

  .ai-chat-typing-cursor {
    display: inline-block;
    width: 6px;
    height: 14px;
    margin-left: 3px;
    vertical-align: -2px;
    background: #0f766e;
    border-radius: 2px;
    animation: typing-blink 0.9s cubic-bezier(0.4, 0, 0.6, 1) infinite;
  }

  .ai-chat-source-list { grid-template-columns: minmax(0, 1fr); }
  .ai-chat-suggestions { grid-template-columns: minmax(0, 1fr); }
  .ai-chat-suggestions button { min-height: 48px; border-radius: 11px; }

  .ai-chat-composer-shell {
    flex-shrink: 0;
    padding: 8px max(12px, env(safe-area-inset-right)) calc(8px + env(safe-area-inset-bottom, 16px)) max(12px, env(safe-area-inset-left));
    background: rgba(255, 255, 255, 0.82) !important;
    -webkit-backdrop-filter: blur(20px) saturate(180%);
    backdrop-filter: blur(20px) saturate(180%);
    border-top: 1px solid rgba(148, 163, 184, 0.16);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.7), 0 -4px 20px rgba(15, 23, 42, 0.03);
    transition: padding-bottom 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  }
  .ai-chat-composer-shell.is-keyboard-open {
    padding-bottom: 8px !important;
  }
  .ai-chat-composer-shell > p { display: none; }
  .ai-chat-composer-label { margin-bottom: 4px; font-size: 10px; color: #94a3b8; }

  .ai-chat-composer {
    display: flex;
    align-items: flex-end;
    gap: 7px;
    padding: 5px 6px;
    border-radius: 22px;
    background: #ffffff;
    border: 1px solid rgba(148, 163, 184, 0.28);
    box-shadow: 0 2px 10px rgba(15, 23, 42, 0.06);
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  .ai-chat-composer:focus-within {
    border-color: #0f766e;
    box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.12), 0 4px 14px rgba(15, 23, 42, 0.08);
  }
  .ai-chat-composer textarea {
    min-height: 36px;
    max-height: 110px;
    padding: 8px 6px;
    font-size: 16px !important;
    line-height: 1.45;
  }

  .ai-chat-web-search-toggle {
    width: 36px !important;
    min-width: 36px !important;
    height: 36px !important;
    padding: 0 !important;
    border-radius: 50% !important;
    display: inline-flex !important;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    border: 1px solid rgba(148, 163, 184, 0.25);
    background: #f8fafc;
    color: #64748b;
    transition: all 0.2s ease;
  }
  .ai-chat-web-search-toggle:active:not(:disabled) {
    transform: scale(0.92);
  }
  .ai-chat-web-search-toggle .ai-chat-web-search-text {
    display: none !important;
  }
  .ai-chat-web-search-toggle.active {
    background: #ccfbf1 !important;
    border-color: #14b8a6 !important;
    color: #0f766e !important;
    box-shadow: 0 0 8px rgba(20, 184, 166, 0.35);
  }

  .ai-chat-send-button {
    width: 36px !important;
    min-width: 36px !important;
    height: 36px !important;
    flex: 0 0 36px !important;
    border-radius: 50% !important;
    display: grid;
    place-items: center;
    background: #0f766e;
    color: #ffffff;
    border: none;
    transition: transform 0.12s ease, background-color 0.15s ease, opacity 0.15s ease;
  }
  .ai-chat-send-button:active:not(:disabled) {
    transform: scale(0.92);
  }
  .ai-chat-send-button.is-stop {
    background: #e11d48;
    animation: stop-pulse 1.8s ease-in-out infinite;
  }

  .ai-chat-empty-state { padding: 24px 20px; }
}

@keyframes typing-blink {
  0%, 100% { opacity: 1; transform: scaleY(1); }
  50% { opacity: 0.15; transform: scaleY(0.85); }
}

@keyframes stop-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(225, 29, 72, 0.4); }
  50% { box-shadow: 0 0 0 5px rgba(225, 29, 72, 0); }
}

@media (min-width: 821px) and (max-width: 1100px) {
  .ai-chat-history,
  .ai-chat-history-backdrop {
    position: absolute;
  }

  .ai-chat-history {
    width: min(100%, clamp(285px, 42%, 330px));
    height: 100%;
  }
}

@media (max-height: 520px) {
  .ai-chat-history { overflow-y: auto; }
  .ai-chat-conversation-list { flex: none; overflow: visible; }
  .ai-chat-history-search, .ai-chat-history-heading { flex-shrink: 0; }
}

:global(html.dark .ai-chat-view),
:global([data-theme="maDark"] .ai-chat-view) {
  --chat-border: rgba(100, 116, 139, 0.34);
  --chat-muted: #94a3b8;
  background: rgba(15, 23, 42, 0.94) !important;
  box-shadow: 0 16px 45px rgba(2, 6, 23, 0.28);
}

:global(html.dark .ai-chat-main-header),
:global([data-theme="maDark"] .ai-chat-main-header) {
  background: rgba(15, 23, 42, 0.82) !important;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  box-shadow: inset 0 -1px 0 rgba(255, 255, 255, 0.05);
}
:global(html.dark .ai-chat-main-header > .ai-chat-icon-button),
:global([data-theme="maDark"] .ai-chat-main-header > .ai-chat-icon-button) {
  background: rgba(30, 41, 59, 0.85);
  border-color: rgba(255, 255, 255, 0.1);
  color: #e2e8f0;
}

:global(html.dark .ai-chat-history),
:global([data-theme="maDark"] .ai-chat-history),
:global(html.dark .ai-chat-main),
:global([data-theme="maDark"] .ai-chat-main),
:global(html.dark .ai-chat-composer-shell),
:global([data-theme="maDark"] .ai-chat-composer-shell) { background: rgba(15, 23, 42, 0.85) !important; }
:global(html.dark .ai-chat-history-heading h1),
:global(html.dark .ai-chat-title-block strong),
:global(html.dark .ai-chat-empty-state h2),
:global(html.dark .ai-chat-welcome h2),
:global(html.dark .ai-chat-config-state h2) { color: #f8fafc; }
:global(html.dark .ai-chat-icon-button),
:global(html.dark .ai-chat-suggestions button),
:global(html.dark .ai-chat-source-list a) { background: #1e293b; color: #e2e8f0; }

:global(html.dark .ai-chat-composer-shell),
:global([data-theme="maDark"] .ai-chat-composer-shell) {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 -4px 20px rgba(0, 0, 0, 0.3);
}
:global(html.dark .ai-chat-composer),
:global([data-theme="maDark"] .ai-chat-composer) {
  background: #1e293b !important;
  border-color: rgba(255, 255, 255, 0.1) !important;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25);
}
:global(html.dark .ai-chat-web-search-toggle),
:global([data-theme="maDark"] .ai-chat-web-search-toggle) {
  background: #334155 !important;
  color: #cbd5e1 !important;
  border-color: rgba(255, 255, 255, 0.08) !important;
}
:global(html.dark .ai-chat-web-search-toggle.active),
:global([data-theme="maDark"] .ai-chat-web-search-toggle.active) {
  background: rgba(13, 148, 136, 0.28) !important;
  border-color: #2dd4bf !important;
  color: #5eead4 !important;
  box-shadow: 0 0 10px rgba(45, 212, 191, 0.4);
}

:global(html.dark .ai-chat-markdown),
:global(html.dark .ai-chat-suggestions button),
:global(html.dark .ai-chat-composer textarea) { color: #e2e8f0 !important; }
:global(html.dark .ai-chat-title-block .ai-chat-model-badge),
:global(html.dark .ai-chat-message-avatar),
:global(html.dark .ai-chat-empty-icon) { background: rgba(13, 148, 136, 0.18); color: #5eead4; }
:global(html.dark .ai-chat-sources) { border-color: rgba(45, 212, 191, 0.2); background: rgba(15, 118, 110, 0.1); }
:global(html.dark .ai-chat-markdown :deep(code)),
:global(html.dark .ai-chat-markdown code) { background: #334155; }
:global(html.dark .ai-chat-message-meta button:hover) { background: #334155; color: #5eead4; }
:global(html.dark .ai-chat-error) { border-color: rgba(244, 63, 94, 0.35); background: rgba(159, 18, 57, 0.18); color: #fda4af; }

:global(html.dark .ai-chat-message:not(.is-user) .ai-chat-message-body),
:global([data-theme="maDark"] .ai-chat-message:not(.is-user) .ai-chat-message-body) {
  background: rgba(30, 41, 59, 0.72) !important;
  border-color: rgba(255, 255, 255, 0.08) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 4px 16px rgba(0, 0, 0, 0.3) !important;
}
:global(html.dark .ai-chat-message:not(.is-user) .ai-chat-markdown),
:global([data-theme="maDark"] .ai-chat-message:not(.is-user) .ai-chat-markdown) {
  color: #f1f5f9 !important;
}
:global(html.dark .ai-chat-history),
:global([data-theme="maDark"] .ai-chat-history) {
  --history-surface: #182638;
  --history-ink: #f1f5f9;
  --history-secondary: #b4c4d6;
  --history-accent: #5eead4;
  --history-tint: #143c3e;
  --history-hover: #213044;
  color-scheme: dark;
  background: rgba(15, 23, 42, 0.9) !important;
  border-right: 1px solid rgba(255, 255, 255, 0.08) !important;
  box-shadow: 10px 0 35px rgba(0, 0, 0, 0.4);
}
:global(html.dark .ai-chat-typing-cursor),
:global([data-theme="maDark"] .ai-chat-typing-cursor) {
  background: #2dd4bf;
}

@supports (-webkit-touch-callout: none) {
  @media (max-width: 1100px) {
    .ai-chat-view {
      -webkit-text-size-adjust: 100%;
      overscroll-behavior-y: contain;
    }
    .ai-chat-messages {
      -webkit-overflow-scrolling: touch;
      overscroll-behavior-y: contain;
    }
    .ai-chat-main-header,
    .ai-chat-composer-shell,
    .ai-chat-history {
      transform: translateZ(0);
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  .ai-chat-history,
  .ai-chat-icon-button,
  .ai-chat-new-button,
  .ai-chat-conversation-item,
  .ai-chat-suggestions button,
  .ai-chat-web-search-toggle,
  .ai-chat-source-list a,
  .ai-chat-send-button { transition: none; }
  .ai-chat-messages { scroll-behavior: auto; }
}
</style>
