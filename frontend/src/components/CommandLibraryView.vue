<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  FolderOpen,
  FolderPlus,
  Plus,
  Search,
  Terminal,
  Trash2,
  X
} from "@lucide/vue";
import {
  createCommandCategory,
  createLibraryCommand,
  deleteCommandCategory,
  deleteLibraryCommand,
  getCommandLibrary,
  reorderCommandCategories,
  reorderLibraryCommands,
  updateCommandCategory,
  updateLibraryCommand
} from "../api/client.js";
import { showAppToast, useAppToastSource } from "../utils/appToast.js";

const props = defineProps({
  sessionToken: {
    type: String,
    required: true
  }
});

const categories = ref([]);
const selectedCategoryId = ref(null);
const searchQuery = ref("");
const isLoading = ref(false);
const isSaving = ref(false);
const errorMessage = ref("");
const copiedCommandId = ref(null);
const categoryModalOpen = ref(false);
const commandModalOpen = ref(false);
const categoryNameInputRef = ref(null);
const commandTitleInputRef = ref(null);
const commandSearchInputRef = ref(null);
const categoryModalRef = ref(null);
const commandModalRef = ref(null);
const deleteModalRef = ref(null);
const deleteCancelButtonRef = ref(null);
const commandLibraryRef = ref(null);
const commandContentRef = ref(null);
const categoryForm = ref(createEmptyCategoryForm());
const commandForm = ref(createEmptyCommandForm());
const deleteTarget = ref(null);
const pageErrorMessage = computed(() =>
  categoryModalOpen.value || commandModalOpen.value || deleteTarget.value ? "" : errorMessage.value
);
useAppToastSource(pageErrorMessage, { type: "error", key: "command-library-error" });

let copiedTimer = null;
let modalTriggerElement = null;
let commandScrollContainer = null;
let commandScrollFrame = 0;
let isComponentMounted = false;

const selectedCategory = computed(() =>
  categories.value.find((category) => category.id === selectedCategoryId.value) || null
);
const totalCommandCount = computed(() =>
  categories.value.reduce((total, category) => total + (category.commands?.length || 0), 0)
);
const normalizedSearchQuery = computed(() => searchQuery.value.trim().toLocaleLowerCase());
function commandMatchesSearch(command, query = normalizedSearchQuery.value) {
  if (!query) return true;
  return [command.title, command.description, command.commandText]
    .some((value) => String(value || "").toLocaleLowerCase().includes(query));
}

const visibleCategories = computed(() => {
  const query = normalizedSearchQuery.value;
  return categories.value
    .map((category) => ({
      ...category,
      visibleCommands: category.commands.filter((command) => commandMatchesSearch(command, query))
    }))
    .filter((category) => !query || category.visibleCommands.length > 0);
});
const visibleCommandCount = computed(() =>
  visibleCategories.value.reduce((total, category) => total + category.visibleCommands.length, 0)
);

watch(visibleCategories, (items) => {
  if (items.length > 0 && !items.some((category) => category.id === selectedCategoryId.value)) {
    selectedCategoryId.value = items[0].id;
  }
});

function createEmptyCategoryForm() {
  return { id: null, name: "", description: "" };
}

function createEmptyCommandForm(categoryId = null) {
  return {
    id: null,
    categoryId,
    originalCategoryId: categoryId,
    title: "",
    description: "",
    commandText: ""
  };
}

function setNotice(text, type = "success") {
  showAppToast(text, { type, key: "command-library-notice" });
}

function setCategories(items, preferredCategoryId = selectedCategoryId.value) {
  categories.value = Array.isArray(items)
    ? items.map((category) => ({ ...category, commands: Array.isArray(category.commands) ? category.commands : [] }))
    : [];
  const preferredExists = categories.value.some((category) => category.id === preferredCategoryId);
  selectedCategoryId.value = preferredExists ? preferredCategoryId : categories.value[0]?.id ?? null;
}

async function loadLibrary() {
  isLoading.value = true;
  errorMessage.value = "";
  try {
    const result = await getCommandLibrary(props.sessionToken);
    setCategories(result.categories);
  } catch (error) {
    errorMessage.value = error.message || "命令库加载失败，请稍后重试。";
  } finally {
    isLoading.value = false;
  }
}

function getCategorySectionId(categoryId) {
  return `command-category-${categoryId}`;
}

function prefersReducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

function getCommandScrollOffset() {
  if (commandScrollContainer === commandContentRef.value) return 10;
  if (commandScrollContainer === window) return 12;
  return 60;
}

function scrollCategorySectionIntoView(section) {
  if (!section || !commandScrollContainer) return;
  const behavior = prefersReducedMotion() ? "auto" : "smooth";
  const offset = getCommandScrollOffset();
  if (commandScrollContainer === window) {
    window.scrollTo({
      top: Math.max(0, window.scrollY + section.getBoundingClientRect().top - offset),
      behavior
    });
    return;
  }
  const containerRect = commandScrollContainer.getBoundingClientRect();
  commandScrollContainer.scrollTo({
    top: Math.max(0, commandScrollContainer.scrollTop + section.getBoundingClientRect().top - containerRect.top - offset),
    behavior
  });
}

async function selectCategory(categoryId) {
  const category = categories.value.find((item) => item.id === categoryId);
  if (!category) return;

  if (normalizedSearchQuery.value && !category.commands.some((command) => commandMatchesSearch(command))) {
    searchQuery.value = "";
  }
  selectedCategoryId.value = categoryId;
  await nextTick();
  scrollCategorySectionIntoView(document.getElementById(getCategorySectionId(categoryId)));
}

function updateActiveCategoryFromScroll() {
  const sections = Array.from(commandLibraryRef.value?.querySelectorAll(".command-category-section") || []);
  if (sections.length === 0) return;

  const atBottom = commandScrollContainer === window
    ? document.documentElement.scrollHeight > window.innerHeight + 2
      && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
    : commandScrollContainer.scrollHeight > commandScrollContainer.clientHeight + 2
      && commandScrollContainer.scrollTop + commandScrollContainer.clientHeight >= commandScrollContainer.scrollHeight - 2;
  if (atBottom) {
    selectedCategoryId.value = Number(sections[sections.length - 1].dataset.categoryId);
    return;
  }

  const containerTop = commandScrollContainer?.getBoundingClientRect?.().top || 0;
  const threshold = containerTop + getCommandScrollOffset() + 16;
  let activeId = Number(sections[0].dataset.categoryId);
  for (const section of sections) {
    if (section.getBoundingClientRect().top <= threshold) {
      activeId = Number(section.dataset.categoryId);
    } else {
      break;
    }
  }
  if (Number.isSafeInteger(activeId) && activeId !== selectedCategoryId.value) {
    selectedCategoryId.value = activeId;
  }
}

function handleCommandDocumentScroll() {
  if (commandScrollFrame) return;
  commandScrollFrame = window.requestAnimationFrame(() => {
    commandScrollFrame = 0;
    updateActiveCategoryFromScroll();
  });
}

function bindCommandScrollContainer() {
  const pageContainer = commandLibraryRef.value?.closest(".developer-guide-page");
  const isNarrowLayout = window.matchMedia?.("(max-width: 900px)").matches;
  const nextContainer = isNarrowLayout
    ? window.matchMedia?.("(max-width: 820px)").matches
      ? window
      : pageContainer || window
    : commandContentRef.value || pageContainer || window;
  if (nextContainer === commandScrollContainer) return;
  commandScrollContainer?.removeEventListener("scroll", handleCommandDocumentScroll);
  commandScrollContainer = nextContainer;
  commandScrollContainer.addEventListener("scroll", handleCommandDocumentScroll, { passive: true });
}

function handleCommandViewportResize() {
  bindCommandScrollContainer();
  handleCommandDocumentScroll();
}

function rememberModalTrigger() {
  modalTriggerElement = document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null;
}

async function focusSearch() {
  if (categoryModalOpen.value || commandModalOpen.value || deleteTarget.value) return;
  await nextTick();
  commandSearchInputRef.value?.focus();
  commandSearchInputRef.value?.select();
}

defineExpose({ focusSearch });

function restoreModalTrigger() {
  void nextTick(() => {
    if (modalTriggerElement?.isConnected) {
      modalTriggerElement.focus();
    } else {
      document.querySelector(".command-library-view .primary-action, .command-library-view .category-panel-header button")?.focus();
    }
    modalTriggerElement = null;
  });
}

function getActiveModal() {
  return categoryModalRef.value || commandModalRef.value || deleteModalRef.value;
}

function keepFocusInActiveModal() {
  void nextTick(() => getActiveModal()?.focus());
}

function handleModalKeydown(event) {
  const modal = getActiveModal();
  if (!modal) return;

  if (event.key === "Escape") {
    event.preventDefault();
    if (categoryModalOpen.value) closeCategoryModal();
    else if (commandModalOpen.value) closeCommandModal();
    else closeDeleteDialog();
    return;
  }

  if (event.key !== "Tab") return;
  const focusable = Array.from(modal.querySelectorAll(
    "button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex='-1'])"
  )).filter((element) => element.offsetParent !== null);
  if (focusable.length === 0) {
    event.preventDefault();
    modal.focus();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (!modal.contains(document.activeElement)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

async function openCreateCategory() {
  if (isLoading.value || isSaving.value) return;
  errorMessage.value = "";
  rememberModalTrigger();
  categoryForm.value = createEmptyCategoryForm();
  categoryModalOpen.value = true;
  await nextTick();
  categoryNameInputRef.value?.focus();
}

async function openEditCategory(category) {
  if (isLoading.value || isSaving.value) return;
  errorMessage.value = "";
  rememberModalTrigger();
  categoryForm.value = {
    id: category.id,
    name: category.name,
    description: category.description || ""
  };
  categoryModalOpen.value = true;
  await nextTick();
  categoryNameInputRef.value?.focus();
  categoryNameInputRef.value?.select();
}

function closeCategoryModal() {
  if (isSaving.value) return;
  categoryModalOpen.value = false;
  restoreModalTrigger();
}

async function saveCategory() {
  if (isSaving.value) return;
  const payload = {
    name: categoryForm.value.name.trim(),
    description: categoryForm.value.description.trim()
  };
  isSaving.value = true;
  keepFocusInActiveModal();
  errorMessage.value = "";
  try {
    if (categoryForm.value.id) {
      const result = await updateCommandCategory(
        props.sessionToken,
        categoryForm.value.id,
        payload
      );
      categories.value = categories.value.map((category) =>
        category.id === result.item.id
          ? { ...category, ...result.item, commands: category.commands }
          : category
      );
      setNotice("分类信息已更新。");
    } else {
      const result = await createCommandCategory(props.sessionToken, payload);
      categories.value.push({ ...result.item, commands: [] });
      selectedCategoryId.value = result.item.id;
      setNotice("新分类已创建。");
      void nextTick(() => selectCategory(result.item.id));
    }
    categoryModalOpen.value = false;
    restoreModalTrigger();
  } catch (error) {
    errorMessage.value = error.message || "分类保存失败。";
  } finally {
    isSaving.value = false;
  }
}

async function openCreateCommand(category = selectedCategory.value) {
  if (isLoading.value || isSaving.value || !category?.id) return;
  errorMessage.value = "";
  rememberModalTrigger();
  selectedCategoryId.value = category.id;
  commandForm.value = createEmptyCommandForm(category.id);
  commandModalOpen.value = true;
  await nextTick();
  commandTitleInputRef.value?.focus();
}

async function openEditCommand(command) {
  if (isLoading.value || isSaving.value) return;
  errorMessage.value = "";
  rememberModalTrigger();
  commandForm.value = {
    id: command.id,
    categoryId: command.categoryId,
    originalCategoryId: command.categoryId,
    title: command.title,
    description: command.description || "",
    commandText: command.commandText
  };
  commandModalOpen.value = true;
  await nextTick();
  commandTitleInputRef.value?.focus();
  commandTitleInputRef.value?.select();
}

function closeCommandModal() {
  if (isSaving.value) return;
  commandModalOpen.value = false;
  restoreModalTrigger();
}

function upsertCommand(item, previousCategoryId = null) {
  categories.value = categories.value.map((category) => ({
    ...category,
    commands: category.commands.filter((command) => command.id !== item.id)
  }));
  const target = categories.value.find((category) => category.id === item.categoryId);
  if (target) {
    target.commands.push(item);
    target.commands.sort((left, right) => left.sortOrder - right.sortOrder || left.id - right.id);
  }
  if (previousCategoryId !== item.categoryId) {
    selectedCategoryId.value = item.categoryId;
    searchQuery.value = "";
    void nextTick(() => selectCategory(item.categoryId));
  }
}

async function saveCommand() {
  if (isSaving.value) return;
  const payload = {
    categoryId: Number(commandForm.value.categoryId),
    title: commandForm.value.title.trim(),
    description: commandForm.value.description.trim(),
    commandText: commandForm.value.commandText
  };
  isSaving.value = true;
  keepFocusInActiveModal();
  errorMessage.value = "";
  try {
    if (commandForm.value.id) {
      const result = await updateLibraryCommand(
        props.sessionToken,
        commandForm.value.id,
        payload
      );
      upsertCommand(result.item, commandForm.value.originalCategoryId);
      setNotice("命令已更新。");
    } else {
      const result = await createLibraryCommand(props.sessionToken, payload);
      upsertCommand(result.item, payload.categoryId);
      setNotice("命令已加入当前分类。");
    }
    commandModalOpen.value = false;
    restoreModalTrigger();
  } catch (error) {
    errorMessage.value = error.message || "命令保存失败。";
  } finally {
    isSaving.value = false;
  }
}

async function moveCategory(category, step) {
  if (isSaving.value) return;
  const currentIndex = categories.value.findIndex((item) => item.id === category.id);
  const targetIndex = currentIndex + step;
  if (currentIndex < 0 || targetIndex < 0 || targetIndex >= categories.value.length) return;

  const reordered = [...categories.value];
  [reordered[currentIndex], reordered[targetIndex]] = [reordered[targetIndex], reordered[currentIndex]];
  isSaving.value = true;
  errorMessage.value = "";
  try {
    const result = await reorderCommandCategories(
      props.sessionToken,
      reordered.map((item) => item.id)
    );
    setCategories(result.categories, selectedCategoryId.value);
  } catch (error) {
    errorMessage.value = error.message || "分类顺序调整失败。";
  } finally {
    isSaving.value = false;
  }
}

function canMoveCommand(command, step) {
  if (normalizedSearchQuery.value) return false;
  const commands = categories.value.find((category) => category.id === command.categoryId)?.commands || [];
  const currentIndex = commands.findIndex((item) => item.id === command.id);
  const targetIndex = currentIndex + step;
  return currentIndex >= 0 && targetIndex >= 0 && targetIndex < commands.length;
}

function getCommandPosition(command) {
  const commands = categories.value.find((category) => category.id === command.categoryId)?.commands || [];
  const index = commands.findIndex((item) => item.id === command.id);
  return index >= 0 ? index + 1 : 0;
}

async function moveCommand(command, step) {
  const category = categories.value.find((item) => item.id === command.categoryId);
  if (isSaving.value || !category || !canMoveCommand(command, step)) return;
  const commands = [...category.commands];
  const currentIndex = commands.findIndex((item) => item.id === command.id);
  const targetIndex = currentIndex + step;
  [commands[currentIndex], commands[targetIndex]] = [commands[targetIndex], commands[currentIndex]];
  isSaving.value = true;
  errorMessage.value = "";
  try {
    const result = await reorderLibraryCommands(
      props.sessionToken,
      category.id,
      commands.map((item) => item.id)
    );
    setCategories(result.categories, category.id);
  } catch (error) {
    errorMessage.value = error.message || "命令顺序调整失败。";
  } finally {
    isSaving.value = false;
  }
}

async function requestDeleteCategory(category) {
  if (isLoading.value || isSaving.value) return;
  errorMessage.value = "";
  rememberModalTrigger();
  deleteTarget.value = { kind: "category", item: category };
  await nextTick();
  deleteCancelButtonRef.value?.focus();
}

async function requestDeleteCommand(command) {
  if (isLoading.value || isSaving.value) return;
  errorMessage.value = "";
  rememberModalTrigger();
  deleteTarget.value = { kind: "command", item: command };
  await nextTick();
  deleteCancelButtonRef.value?.focus();
}

function closeDeleteDialog() {
  if (isSaving.value) return;
  deleteTarget.value = null;
  restoreModalTrigger();
}

async function confirmDelete() {
  if (isSaving.value || !deleteTarget.value) return;
  const target = deleteTarget.value;
  isSaving.value = true;
  keepFocusInActiveModal();
  errorMessage.value = "";
  try {
    if (target.kind === "category") {
      const deletedIndex = categories.value.findIndex((category) => category.id === target.item.id);
      await deleteCommandCategory(props.sessionToken, target.item.id);
      categories.value = categories.value.filter((category) => category.id !== target.item.id);
      if (selectedCategoryId.value === target.item.id) {
        selectedCategoryId.value = categories.value[Math.min(deletedIndex, categories.value.length - 1)]?.id ?? null;
      }
      searchQuery.value = "";
      setNotice("分类及其命令已删除。");
    } else {
      await deleteLibraryCommand(props.sessionToken, target.item.id);
      categories.value = categories.value.map((category) => ({
        ...category,
        commands: category.commands.filter((command) => command.id !== target.item.id)
      }));
      setNotice("命令已删除。");
    }
    deleteTarget.value = null;
    restoreModalTrigger();
  } catch (error) {
    errorMessage.value = error.message || "删除失败。";
  } finally {
    isSaving.value = false;
  }
}

async function copyCommand(command) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(command.commandText);
    } else {
      const textarea = document.createElement("textarea");
      textarea.value = command.commandText;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      textarea.remove();
      if (!copied) throw new Error("copy failed");
    }
    copiedCommandId.value = command.id;
    if (copiedTimer) window.clearTimeout(copiedTimer);
    copiedTimer = window.setTimeout(() => {
      copiedCommandId.value = null;
    }, 1800);
  } catch {
    errorMessage.value = "复制失败，请手动选择命令内容。";
  }
}

onMounted(async () => {
  isComponentMounted = true;
  document.addEventListener("keydown", handleModalKeydown);
  bindCommandScrollContainer();
  window.addEventListener("resize", handleCommandViewportResize);
  await loadLibrary();
  if (!isComponentMounted) return;
  await nextTick();
  if (!isComponentMounted) return;
  updateActiveCategoryFromScroll();
});

onBeforeUnmount(() => {
  isComponentMounted = false;
  document.removeEventListener("keydown", handleModalKeydown);
  commandScrollContainer?.removeEventListener("scroll", handleCommandDocumentScroll);
  window.removeEventListener("resize", handleCommandViewportResize);
  if (commandScrollFrame) window.cancelAnimationFrame(commandScrollFrame);
  if (copiedTimer) window.clearTimeout(copiedTimer);
});
</script>

<template>
  <section ref="commandLibraryRef" class="command-library-view" :aria-busy="isLoading || isSaving">
    <aside class="command-category-panel" aria-label="命令分类">
      <header class="category-panel-header">
        <div>
          <h2><FolderOpen :size="18" stroke-width="2" />分类目录</h2>
        </div>
        <button type="button" :disabled="isLoading || isSaving" aria-label="新增分类" title="新增分类" @click="openCreateCategory">
          <FolderPlus :size="17" stroke-width="2.1" />
        </button>
      </header>

      <div class="category-summary">
        <span>{{ categories.length }} 个分类</span>
        <span>{{ totalCommandCount }} 条命令</span>
      </div>

      <div v-if="isLoading" class="category-loading" aria-label="正在加载分类">
        <span v-for="index in 4" :key="index"></span>
      </div>

      <nav v-else-if="categories.length" class="category-list">
        <div
          v-for="(category, index) in categories"
          :key="category.id"
          class="category-item"
          :class="{ active: selectedCategoryId === category.id }"
        >
          <button
            class="category-select"
            type="button"
            :aria-current="selectedCategoryId === category.id ? 'location' : undefined"
            :title="`定位到 ${category.name}`"
            @click="selectCategory(category.id)"
          >
            <span class="category-marker" aria-hidden="true">{{ String(index + 1).padStart(2, '0') }}</span>
            <span class="category-copy">
              <strong>{{ category.name }}</strong>
              <small>{{ category.commands.length }} 条命令</small>
            </span>
          </button>
          <div class="category-actions">
            <button
              type="button"
              :disabled="isSaving || index === 0"
              :aria-label="`上移分类 ${category.name}`"
              title="上移分类"
              @click="moveCategory(category, -1)"
            ><ChevronUp :size="14" /></button>
            <button
              type="button"
              :disabled="isSaving || index === categories.length - 1"
              :aria-label="`下移分类 ${category.name}`"
              title="下移分类"
              @click="moveCategory(category, 1)"
            ><ChevronDown :size="14" /></button>
            <button type="button" :aria-label="`编辑分类 ${category.name}`" title="编辑分类" @click="openEditCategory(category)">
              <Edit3 :size="13" />
            </button>
            <button class="danger" type="button" :aria-label="`删除分类 ${category.name}`" title="删除分类" @click="requestDeleteCategory(category)">
              <Trash2 :size="13" />
            </button>
          </div>
        </div>
      </nav>

      <div v-else class="category-empty">
        <FolderPlus :size="28" stroke-width="1.6" />
        <p>还没有分类</p>
        <span>先建立一个分类，再收纳常用命令。</span>
        <button type="button" @click="openCreateCategory"><Plus :size="15" />创建分类</button>
      </div>

      <footer class="category-panel-footer">
        分类和命令仅当前账号可见
      </footer>
    </aside>

    <main class="command-workspace">
      <header class="command-workspace-header">
        <div class="workspace-title-block">
          <span class="workspace-terminal"><Terminal :size="17" stroke-width="2" /></span>
          <div>
            <h2>我的命令库</h2>
            <span>{{ categories.length }} 个分类 · {{ totalCommandCount }} 条命令</span>
          </div>
        </div>

        <div class="command-header-actions">
          <div v-if="categories.length" class="command-toolbar">
            <label class="command-search">
              <Search :size="16" stroke-width="2" />
              <input ref="commandSearchInputRef" v-model="searchQuery" type="search" autocomplete="off" placeholder="搜索全部命令" />
              <button v-if="searchQuery" type="button" aria-label="清空筛选" @click="searchQuery = ''"><X :size="14" /></button>
            </label>
            <span>{{ visibleCommandCount }} / {{ totalCommandCount }} 条</span>
          </div>

          <button class="primary-action" type="button" :disabled="!selectedCategory || isSaving" @click="openCreateCommand()">
            <Plus :size="15" stroke-width="2.3" />新增命令
          </button>
        </div>
      </header>

      <div ref="commandContentRef" class="command-content">
        <div v-if="isLoading" class="command-loading" aria-label="正在加载命令">
          <div v-for="index in 4" :key="index" class="command-skeleton">
            <span></span><span></span><span></span>
          </div>
        </div>

        <div v-else-if="categories.length === 0" class="workspace-empty">
          <span class="empty-terminal"><Terminal :size="28" stroke-width="1.5" /></span>
          <h3>从第一个分类开始</h3>
          <p>按工具、项目或使用场景建立分类。</p>
          <button type="button" @click="openCreateCategory"><FolderPlus :size="16" />新建分类</button>
        </div>

        <div v-else-if="normalizedSearchQuery && visibleCommandCount === 0" class="workspace-empty compact">
          <span class="empty-terminal"><Search :size="24" /></span>
          <h3>没有匹配的命令</h3>
          <p>换一个关键词，或清空筛选。</p>
          <button type="button" @click="searchQuery = ''"><X :size="15" />清空筛选</button>
        </div>

        <div v-else class="command-document">
          <section
            v-for="(category, categoryIndex) in visibleCategories"
            :id="getCategorySectionId(category.id)"
            :key="category.id"
            class="command-category-section"
            :data-category-id="category.id"
          >
            <header class="command-section-header">
              <span class="command-section-index" aria-hidden="true">{{ String(categoryIndex + 1).padStart(2, '0') }}</span>
              <div class="command-section-copy">
                <h2>{{ category.name }}</h2>
                <span>{{ category.description || '暂无分类说明' }}</span>
              </div>
              <div class="command-section-actions">
                <span>{{ category.visibleCommands.length }} 条</span>
                <button type="button" :disabled="isSaving" @click="openCreateCommand(category)"><Plus :size="14" />添加</button>
              </div>
            </header>

            <div v-if="category.visibleCommands.length" class="command-list">
              <article v-for="command in category.visibleCommands" :key="command.id" class="command-row">
                <header>
                  <div>
                    <span class="command-prompt" aria-hidden="true">$</span>
                    <h3>{{ command.title }}</h3>
                  </div>
                  <span class="command-order">#{{ String(getCommandPosition(command)).padStart(2, '0') }}</span>
                </header>
                <p v-if="command.description" class="command-description">{{ command.description }}</p>
                <div class="command-code">
                  <pre><code>{{ command.commandText }}</code></pre>
                  <div class="command-inline-actions" aria-label="命令操作">
                    <button
                      class="copy-action"
                      type="button"
                      :class="{ copied: copiedCommandId === command.id }"
                      :aria-label="`复制命令 ${command.title}`"
                      :title="copiedCommandId === command.id ? '已复制' : '复制命令'"
                      @click="copyCommand(command)"
                    >
                      <Check v-if="copiedCommandId === command.id" :size="14" />
                      <Copy v-else :size="14" />
                      <span>{{ copiedCommandId === command.id ? '已复制' : '复制' }}</span>
                    </button>
                  <button
                    type="button"
                    :disabled="isSaving || !canMoveCommand(command, -1)"
                    :title="normalizedSearchQuery ? '清空筛选后可调整顺序' : '上移命令'"
                    :aria-label="`上移命令 ${command.title}`"
                    @click="moveCommand(command, -1)"
                  ><ChevronUp :size="14" /></button>
                  <button
                    type="button"
                    :disabled="isSaving || !canMoveCommand(command, 1)"
                    :title="normalizedSearchQuery ? '清空筛选后可调整顺序' : '下移命令'"
                    :aria-label="`下移命令 ${command.title}`"
                    @click="moveCommand(command, 1)"
                  ><ChevronDown :size="14" /></button>
                    <button type="button" :aria-label="`编辑命令 ${command.title}`" title="编辑命令" @click="openEditCommand(command)"><Edit3 :size="14" /></button>
                    <button class="danger" type="button" :aria-label="`删除命令 ${command.title}`" title="删除命令" @click="requestDeleteCommand(command)"><Trash2 :size="14" /></button>
                  </div>
                </div>
              </article>
            </div>

            <div v-else class="command-section-empty">
              <Terminal :size="18" stroke-width="1.7" />
              <span>暂无命令</span>
              <button type="button" @click="openCreateCommand(category)"><Plus :size="13" />添加</button>
            </div>
          </section>
        </div>
      </div>
    </main>

    <div v-if="categoryModalOpen" class="command-modal-backdrop">
      <form ref="categoryModalRef" class="command-modal category-modal" role="dialog" aria-modal="true" aria-labelledby="category-modal-title" tabindex="-1" @submit.prevent="saveCategory">
        <header>
          <div>
            <p>{{ categoryForm.id ? 'EDIT CATEGORY' : 'NEW CATEGORY' }}</p>
            <h2 id="category-modal-title">{{ categoryForm.id ? '编辑分类' : '创建命令分类' }}</h2>
          </div>
          <button type="button" aria-label="关闭" @click="closeCategoryModal"><X :size="18" /></button>
        </header>
        <div v-if="errorMessage" class="modal-error" role="alert"><AlertCircle :size="15" />{{ errorMessage }}</div>
        <div class="modal-fields">
          <label>
            <span>分类名称</span>
            <input ref="categoryNameInputRef" v-model="categoryForm.name" required maxlength="80" placeholder="例如：Git、Docker、项目部署" />
          </label>
          <label>
            <span>简短说明 <small>可选</small></span>
            <textarea v-model="categoryForm.description" maxlength="255" rows="3" placeholder="说明这个分类收纳什么内容"></textarea>
          </label>
        </div>
        <footer>
          <button class="secondary" type="button" :disabled="isSaving" @click="closeCategoryModal">取消</button>
          <button class="primary" type="submit" :disabled="isSaving">{{ isSaving ? '保存中...' : '保存分类' }}</button>
        </footer>
      </form>
    </div>

    <div v-if="commandModalOpen" class="command-modal-backdrop">
      <form ref="commandModalRef" class="command-modal command-edit-modal" role="dialog" aria-modal="true" aria-labelledby="command-modal-title" tabindex="-1" @submit.prevent="saveCommand">
        <header>
          <div>
            <p>{{ commandForm.id ? 'EDIT COMMAND' : 'NEW COMMAND' }}</p>
            <h2 id="command-modal-title">{{ commandForm.id ? '编辑命令' : '添加常用命令' }}</h2>
          </div>
          <button type="button" aria-label="关闭" @click="closeCommandModal"><X :size="18" /></button>
        </header>
        <div v-if="errorMessage" class="modal-error" role="alert"><AlertCircle :size="15" />{{ errorMessage }}</div>
        <div class="modal-fields command-fields">
          <label>
            <span>所属分类</span>
            <select v-model.number="commandForm.categoryId" required>
              <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
            </select>
          </label>
          <label>
            <span>命令标题</span>
            <input ref="commandTitleInputRef" v-model="commandForm.title" required maxlength="120" placeholder="例如：查看最近提交" />
          </label>
          <label class="full-width">
            <span>使用说明 <small>可选</small></span>
            <input v-model="commandForm.description" maxlength="500" placeholder="补充用途、参数或注意事项" />
          </label>
          <label class="full-width">
            <span>命令内容</span>
            <textarea v-model="commandForm.commandText" required maxlength="16000" rows="7" spellcheck="false" placeholder="git log --oneline -10"></textarea>
          </label>
        </div>
        <footer>
          <button class="secondary" type="button" :disabled="isSaving" @click="closeCommandModal">取消</button>
          <button class="primary" type="submit" :disabled="isSaving">{{ isSaving ? '保存中...' : '保存命令' }}</button>
        </footer>
      </form>
    </div>

    <div v-if="deleteTarget" class="command-modal-backdrop">
      <div ref="deleteModalRef" class="command-modal delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-modal-title" tabindex="-1">
        <span class="delete-icon"><Trash2 :size="22" /></span>
        <h2 id="delete-modal-title">确认删除{{ deleteTarget.kind === 'category' ? '分类' : '命令' }}？</h2>
        <p>
          <template v-if="deleteTarget.kind === 'category'">
            “{{ deleteTarget.item.name }}”中的 {{ deleteTarget.item.commands.length }} 条命令也会一并删除，此操作无法撤销。
          </template>
          <template v-else>
            命令“{{ deleteTarget.item.title }}”将从当前分类中移除，此操作无法撤销。
          </template>
        </p>
        <div v-if="errorMessage" class="modal-error delete-error" role="alert"><AlertCircle :size="15" />{{ errorMessage }}</div>
        <footer>
          <button ref="deleteCancelButtonRef" class="secondary" type="button" :disabled="isSaving" @click="closeDeleteDialog">取消</button>
          <button class="delete-confirm" type="button" :disabled="isSaving" @click="confirmDelete">{{ isSaving ? '删除中...' : '确认删除' }}</button>
        </footer>
      </div>
    </div>
  </section>
</template>

<style scoped>
.command-library-view {
  position: relative;
  display: grid;
  height: 100%;
  min-height: 0;
  grid-template-columns: clamp(235px, 17vw, 270px) minmax(0, 1fr);
  gap: 10px;
  align-items: stretch;
  overflow: hidden;
  color: #172033;
}

button,
input,
textarea,
select {
  font: inherit;
}

button:focus-visible,
input:focus-visible,
textarea:focus-visible,
select:focus-visible {
  outline: 3px solid rgba(245, 158, 11, 0.24);
  outline-offset: 2px;
}

.command-category-panel,
.command-workspace {
  min-width: 0;
  overflow: hidden;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  background: #ffffff;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.045);
}

.command-category-panel {
  display: flex;
  height: 100%;
  min-height: 0;
  flex-direction: column;
}

.category-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 13px 10px;
  border-bottom: 1px solid #eef2f7;
  background: linear-gradient(145deg, #fffdf7, #fff8e8);
}

.command-modal header p {
  margin: 0 0 4px;
  color: #b45309;
  font-size: 10px;
  font-weight: 850;
  letter-spacing: 0.12em;
}

.category-panel-header h2 {
  display: flex;
  gap: 7px;
  align-items: center;
  margin: 0;
  font-size: 14px;
  font-weight: 850;
}

.category-panel-header > button {
  display: grid;
  width: 30px;
  height: 30px;
  padding: 0;
  color: #92400e;
  place-items: center;
  border: 1px solid #fcd34d;
  border-radius: 8px;
  background: #ffffff;
  cursor: pointer;
}

.category-panel-header > button:hover {
  background: #fffbeb;
}

.category-panel-header > button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.category-summary {
  display: flex;
  justify-content: space-between;
  padding: 7px 13px;
  color: #64748b;
  font-size: 11px;
  font-weight: 700;
  border-bottom: 1px solid #f1f5f9;
}

.category-list {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  padding: 6px;
  overflow-y: auto;
  flex-direction: column;
  gap: 3px;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}

.category-item {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  border: 1px solid transparent;
  border-radius: 9px;
  background: transparent;
  transition: background-color 150ms ease, border-color 150ms ease;
}

.category-item:hover {
  border-color: #e2e8f0;
  background: #f8fafc;
}

.category-item.active {
  border-color: #fde68a;
  background: linear-gradient(135deg, #fffbeb, #fffdf8);
  box-shadow: 0 5px 16px rgba(180, 83, 9, 0.08);
}

.category-select {
  display: flex;
  gap: 7px;
  align-items: center;
  min-width: 0;
  padding: 7px 5px 7px 7px;
  color: #334155;
  text-align: left;
  border: 0;
  background: transparent;
  cursor: pointer;
}

.category-marker {
  display: grid;
  flex: 0 0 auto;
  width: 24px;
  height: 24px;
  color: #94a3b8;
  font-family: "Cascadia Code", Consolas, monospace;
  font-size: 10px;
  font-weight: 800;
  place-items: center;
  border: 1px solid #e2e8f0;
  border-radius: 7px;
  background: #ffffff;
}

.category-item.active .category-marker {
  color: #b45309;
  border-color: #fcd34d;
}

.category-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.category-copy strong,
.category-copy small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.category-copy strong {
  font-size: 12px;
  font-weight: 800;
}

.category-copy small {
  color: #94a3b8;
  font-size: 10px;
}

.category-actions {
  display: grid;
  padding-right: 5px;
  grid-template-columns: repeat(2, 22px);
  gap: 2px;
  opacity: 0;
  pointer-events: none;
  transition: opacity 150ms ease;
}

.category-item:hover .category-actions,
.category-item:focus-within .category-actions,
.category-item.active .category-actions {
  opacity: 1;
  pointer-events: auto;
}

.category-actions button {
  display: grid;
  width: 22px;
  height: 21px;
  padding: 0;
  color: #64748b;
  place-items: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
}

.category-actions button:hover:not(:disabled) {
  color: #334155;
  background: #ffffff;
}

.category-actions button.danger:hover:not(:disabled) {
  color: #dc2626;
  background: #fff1f2;
}

.category-actions button:disabled {
  color: #cbd5e1;
  cursor: not-allowed;
}

.category-empty,
.workspace-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 34px 22px;
  color: #94a3b8;
  text-align: center;
  flex-direction: column;
}

.command-category-panel .category-empty {
  flex: 1 1 auto;
}

.category-empty p {
  margin: 12px 0 4px;
  color: #334155;
  font-size: 14px;
  font-weight: 800;
}

.category-empty span {
  max-width: 190px;
  font-size: 11px;
  line-height: 1.6;
}

.category-empty button,
.workspace-empty button {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  margin-top: 15px;
  padding: 8px 11px;
  color: #92400e;
  font-size: 12px;
  font-weight: 800;
  border: 1px solid #fcd34d;
  border-radius: 9px;
  background: #fffbeb;
  cursor: pointer;
}

.category-panel-footer {
  padding: 8px 12px;
  color: #94a3b8;
  font-size: 10px;
  text-align: center;
  border-top: 1px solid #eef2f7;
  background: #fbfcfe;
}

.category-loading {
  display: grid;
  padding: 10px;
  gap: 7px;
}

.category-loading span {
  height: 52px;
  border-radius: 11px;
  background: linear-gradient(90deg, #f1f5f9, #f8fafc, #f1f5f9);
  background-size: 200% 100%;
  animation: command-shimmer 1.4s infinite linear;
}

.command-workspace {
  display: flex;
  height: 100%;
  min-height: 0;
  flex-direction: column;
}

.command-workspace-header {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  padding: 11px 14px;
  border-bottom: 1px solid #e9edf3;
  background: #ffffff;
}

.workspace-title-block {
  display: flex;
  flex: 0 1 230px;
  min-width: 0;
  gap: 8px;
  align-items: center;
}

.workspace-terminal,
.empty-terminal {
  display: grid;
  flex: 0 0 auto;
  width: 32px;
  height: 32px;
  color: #f59e0b;
  place-items: center;
  border: 1px solid #fde68a;
  border-radius: 9px;
  background: #fffbeb;
  box-shadow: none;
}

.workspace-title-block h2 {
  margin: 0;
  overflow: hidden;
  font-size: 17px;
  font-weight: 860;
  letter-spacing: -0.02em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.command-header-actions {
  display: flex;
  flex: 1 1 520px;
  min-width: 0;
  gap: 12px;
  align-items: center;
  justify-content: flex-end;
}

.workspace-title-block > div > span {
  display: block;
  max-width: 690px;
  margin-top: 1px;
  overflow: hidden;
  color: #64748b;
  font-size: 12px;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.primary-action {
  display: inline-flex;
  flex: 0 0 auto;
  gap: 6px;
  align-items: center;
  min-height: 34px;
  padding: 7px 12px;
  color: #ffffff;
  font-size: 12px;
  font-weight: 800;
  border: 1px solid #d97706;
  border-radius: 8px;
  background: linear-gradient(145deg, #f59e0b, #d97706);
  box-shadow: none;
  cursor: pointer;
}

.primary-action:hover:not(:disabled) {
  transform: translateY(-1px);
}

.primary-action:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  box-shadow: none;
}

.command-alert {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 12px 16px 0;
  padding: 10px 12px;
  color: #b91c1c;
  font-size: 13px;
  border: 1px solid #fecaca;
  border-radius: 10px;
  background: #fff1f2;
}

.command-alert span {
  flex: 1;
}

.command-alert button {
  display: grid;
  width: 24px;
  height: 24px;
  padding: 0;
  color: inherit;
  place-items: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
}

.command-toolbar {
  display: flex;
  flex: 1 1 430px;
  min-width: 180px;
  max-width: 580px;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}

.command-search {
  display: flex;
  flex: 1 1 auto;
  width: auto;
  min-width: 0;
  height: 34px;
  gap: 7px;
  align-items: center;
  padding: 0 10px;
  color: #94a3b8;
  border: 1px solid #dbe3ec;
  border-radius: 8px;
  background: #ffffff;
}

.command-search:focus-within {
  color: #d97706;
  border-color: #fcd34d;
  box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.1);
}

.command-search input {
  width: 100%;
  min-width: 0;
  height: 100%;
  padding: 0;
  color: #334155;
  font-size: 13px;
  border: 0;
  outline: 0;
  background: transparent;
}

.command-search button {
  display: grid;
  flex: 0 0 auto;
  width: 22px;
  height: 22px;
  padding: 0;
  color: #94a3b8;
  place-items: center;
  border: 0;
  border-radius: 5px;
  background: transparent;
  cursor: pointer;
}

.command-toolbar > span {
  color: #64748b;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}

.command-content {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}

.command-loading {
  display: grid;
  padding: 10px 12px 14px;
  grid-template-columns: minmax(0, 1fr);
  gap: 0;
}

.command-document {
  display: flex;
  padding: 10px 12px 14px;
  flex-direction: column;
  gap: 10px;
}

.command-category-section {
  position: relative;
  padding: 13px 14px 7px 17px;
  overflow: hidden;
  border: 1px solid #e2e8f0;
  border-radius: 11px;
  background: linear-gradient(145deg, #fffdf8 0, #ffffff 160px);
  box-shadow: none;
  scroll-margin-top: 8px;
}

.command-category-section::before {
  position: absolute;
  top: 12px;
  bottom: 12px;
  left: 0;
  width: 4px;
  content: "";
  border-radius: 0 999px 999px 0;
  background: #f59e0b;
}

.command-category-section:nth-child(3n + 2) {
  background: linear-gradient(145deg, #fafaff 0, #ffffff 160px);
}

.command-category-section:nth-child(3n + 2)::before {
  background: #6366f1;
}

.command-category-section:nth-child(3n) {
  background: linear-gradient(145deg, #f8fcfb 0, #ffffff 160px);
}

.command-category-section:nth-child(3n)::before {
  background: #10b981;
}

.command-category-section:nth-child(3n + 2) .command-section-index {
  color: #4338ca;
  border-color: #c7d2fe;
  background: #eef2ff;
}

.command-category-section:nth-child(3n) .command-section-index {
  color: #047857;
  border-color: #a7f3d0;
  background: #ecfdf5;
}

.command-section-header {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) auto;
  gap: 10px;
  align-items: center;
  padding-bottom: 11px;
}

.command-section-index {
  display: grid;
  width: 29px;
  height: 29px;
  color: #b45309;
  font-family: "Cascadia Code", Consolas, monospace;
  font-size: 10px;
  font-weight: 850;
  place-items: center;
  border: 1px solid #fde68a;
  border-radius: 8px;
  background: #fffbeb;
}

.command-section-copy {
  min-width: 0;
}

.command-section-copy h2 {
  margin: 0;
  color: #172033;
  font-size: 17px;
  font-weight: 860;
  letter-spacing: -0.02em;
}

.command-section-copy > span {
  display: block;
  margin-top: 2px;
  color: #64748b;
  font-size: 12.5px;
  line-height: 1.5;
}

.command-section-actions {
  display: flex;
  gap: 6px;
  align-items: center;
  padding-top: 0;
}

.command-section-actions > span {
  color: #94a3b8;
  font-size: 11.5px;
  font-weight: 750;
  white-space: nowrap;
}

.command-section-actions button,
.command-section-empty button {
  display: inline-flex;
  gap: 5px;
  align-items: center;
  min-height: 30px;
  padding: 5px 9px;
  color: #92400e;
  font-size: 12px;
  font-weight: 800;
  border: 1px solid #fde68a;
  border-radius: 7px;
  background: #fffbeb;
  cursor: pointer;
}

.command-section-actions button:hover:not(:disabled),
.command-section-empty button:hover:not(:disabled) {
  border-color: #fbbf24;
  background: #fef3c7;
}

.command-section-actions button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.command-list {
  border-top: 1px solid #e8edf3;
}

.command-row {
  padding: 13px 0 12px;
  border-bottom: 1px solid #eef2f7;
  transition: background-color 160ms ease;
}

.command-row:last-child {
  border-bottom: 0;
}

.command-row > header {
  display: flex;
  gap: 10px;
  align-items: center;
  justify-content: space-between;
  padding: 0 1px 6px;
}

.command-row > header > div {
  display: flex;
  min-width: 0;
  gap: 8px;
  align-items: center;
}

.command-row h3 {
  margin: 0;
  overflow: hidden;
  font-size: 14px;
  font-weight: 850;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.command-prompt {
  display: grid;
  flex: 0 0 auto;
  width: 22px;
  height: 22px;
  color: #f59e0b;
  font-family: "Cascadia Code", Consolas, monospace;
  font-size: 12px;
  font-weight: 900;
  place-items: center;
  border-radius: 7px;
  background: #fffbeb;
}

.command-order {
  color: #a3adbb;
  font-family: "Cascadia Code", Consolas, monospace;
  font-size: 11px;
}

.command-description {
  margin: 0;
  padding: 0 1px 9px 30px;
  color: #64748b;
  font-size: 13px;
  line-height: 1.6;
}

.command-code {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  margin: 0;
  padding: 8px 8px 8px 12px;
  overflow: hidden;
  border: 1px solid #1e293b;
  border-radius: 8px;
  background: #111827;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
}

.command-code pre {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  max-height: 210px;
  margin: 0;
  padding: 3px 0;
  overflow: auto;
  color: #e5edf9;
  font-family: "Cascadia Code", "SFMono-Regular", Consolas, monospace;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.command-inline-actions {
  display: flex;
  flex: 0 0 auto;
  gap: 3px;
  align-items: center;
}

.command-inline-actions button {
  display: inline-flex;
  width: 30px;
  height: 30px;
  gap: 4px;
  align-items: center;
  justify-content: center;
  padding: 0;
  color: #cbd5e1;
  font-size: 11px;
  font-weight: 750;
  border: 1px solid #334155;
  border-radius: 6px;
  background: rgba(30, 41, 59, 0.9);
  cursor: pointer;
}

.command-inline-actions .copy-action {
  width: auto;
  padding: 0 8px;
}

.command-inline-actions button:hover:not(:disabled),
.command-inline-actions button.copied {
  color: #fef3c7;
  border-color: #a16207;
  background: #422006;
}

.command-inline-actions button.danger:hover:not(:disabled) {
  color: #dc2626;
  border-color: #7f1d1d;
  background: #450a0a;
}

.command-inline-actions button:disabled {
  color: #64748b;
  cursor: not-allowed;
  opacity: 0.5;
}

.command-section-empty {
  display: flex;
  min-height: 46px;
  gap: 9px;
  align-items: center;
  padding: 8px 10px;
  color: #94a3b8;
  font-size: 12.5px;
  border: 1px dashed #dbe3ec;
  border-radius: 8px;
  background: #fbfcfe;
}

.command-section-empty > span {
  flex: 1;
}

.workspace-empty {
  padding-top: 34px;
  padding-bottom: 34px;
}

.workspace-empty.compact {
  padding-top: 30px;
  padding-bottom: 30px;
}

.workspace-empty h3 {
  margin: 10px 0 4px;
  color: #334155;
  font-size: 16px;
  font-weight: 850;
}

.workspace-empty p {
  max-width: 430px;
  margin: 0;
  color: #64748b;
  font-size: 13px;
  line-height: 1.65;
}

.command-skeleton {
  display: grid;
  min-height: 145px;
  padding: 20px 0;
  align-content: start;
  gap: 13px;
  border-bottom: 1px solid #e2e8f0;
}

.command-skeleton span {
  height: 16px;
  border-radius: 6px;
  background: linear-gradient(90deg, #f1f5f9, #f8fafc, #f1f5f9);
  background-size: 200% 100%;
  animation: command-shimmer 1.4s infinite linear;
}

.command-skeleton span:nth-child(2) {
  width: 65%;
}

.command-skeleton span:nth-child(3) {
  height: 100px;
  margin-top: 8px;
}

.command-notice {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 90;
  display: inline-flex;
  gap: 7px;
  align-items: center;
  padding: 10px 14px;
  color: #065f46;
  font-size: 12px;
  font-weight: 750;
  border: 1px solid #a7f3d0;
  border-radius: 11px;
  background: rgba(236, 253, 245, 0.98);
  box-shadow: 0 14px 35px rgba(15, 23, 42, 0.16);
}

.notice-enter-active,
.notice-leave-active {
  transition: opacity 180ms ease, transform 180ms ease;
}

.notice-enter-from,
.notice-leave-to {
  opacity: 0;
  transform: translateY(8px);
}

.command-modal-backdrop {
  position: fixed;
  z-index: 100;
  display: grid;
  padding: 20px;
  background: rgba(15, 23, 42, 0.38);
  inset: 0;
  place-items: center;
  backdrop-filter: blur(4px);
}

.command-modal {
  width: min(520px, 100%);
  max-height: calc(100vh - 40px);
  overflow-y: auto;
  border: 1px solid #e2e8f0;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: 0 28px 80px rgba(15, 23, 42, 0.28);
}

.command-edit-modal {
  width: min(690px, 100%);
}

.command-modal > header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 20px 22px 16px;
  border-bottom: 1px solid #eef2f7;
  background: linear-gradient(145deg, #fffdf8, #ffffff);
}

.command-modal header h2 {
  margin: 0;
  color: #172033;
  font-size: 19px;
  font-weight: 850;
}

.command-modal > header > button {
  display: grid;
  width: 32px;
  height: 32px;
  padding: 0;
  color: #64748b;
  place-items: center;
  border: 1px solid #e2e8f0;
  border-radius: 9px;
  background: #ffffff;
  cursor: pointer;
}

.modal-fields {
  display: grid;
  padding: 19px 22px 22px;
  gap: 15px;
}

.modal-error {
  display: flex;
  gap: 7px;
  align-items: center;
  margin: 14px 22px 0;
  padding: 9px 11px;
  color: #b91c1c;
  font-size: 11px;
  border: 1px solid #fecaca;
  border-radius: 9px;
  background: #fff1f2;
}

.command-fields {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.modal-fields label {
  display: grid;
  min-width: 0;
  gap: 7px;
}

.modal-fields label.full-width {
  grid-column: 1 / -1;
}

.modal-fields label > span {
  color: #334155;
  font-size: 12px;
  font-weight: 800;
}

.modal-fields label small {
  color: #94a3b8;
  font-size: 10px;
  font-weight: 600;
}

.modal-fields input,
.modal-fields textarea,
.modal-fields select {
  width: 100%;
  color: #1e293b;
  font-size: 13px;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  outline: 0;
  background: #ffffff;
}

.modal-fields input,
.modal-fields select {
  height: 40px;
  padding: 0 11px;
}

.modal-fields textarea {
  min-height: 84px;
  padding: 10px 11px;
  line-height: 1.55;
  resize: vertical;
}

.command-fields textarea {
  min-height: 145px;
  color: #dbeafe;
  font-family: "Cascadia Code", Consolas, monospace;
  background: #111827;
}

.modal-fields input:focus,
.modal-fields textarea:focus,
.modal-fields select:focus {
  border-color: #f59e0b;
  box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.1);
}

.command-modal > footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 14px 22px 18px;
  border-top: 1px solid #eef2f7;
  background: #fbfcfe;
}

.command-modal footer button {
  padding: 8px 13px;
  font-size: 12px;
  font-weight: 800;
  border-radius: 9px;
  cursor: pointer;
}

.command-modal footer button.secondary {
  color: #475569;
  border: 1px solid #cbd5e1;
  background: #ffffff;
}

.command-modal footer button.primary {
  color: #ffffff;
  border: 1px solid #d97706;
  background: #d97706;
}

.command-modal footer button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.delete-modal {
  width: min(410px, 100%);
  padding: 24px;
  text-align: center;
}

.delete-icon {
  display: grid;
  width: 48px;
  height: 48px;
  margin: 0 auto 14px;
  color: #dc2626;
  place-items: center;
  border: 1px solid #fecaca;
  border-radius: 14px;
  background: #fff1f2;
}

.delete-modal h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 850;
}

.delete-modal p {
  margin: 8px 0 19px;
  color: #64748b;
  font-size: 12px;
  line-height: 1.65;
}

.delete-modal .delete-error {
  justify-content: center;
  margin: 0 0 15px;
  text-align: left;
}

.delete-modal > footer {
  justify-content: center;
  padding: 0;
  border: 0;
  background: transparent;
}

.delete-modal footer .delete-confirm {
  color: #ffffff;
  border: 1px solid #dc2626;
  background: #dc2626;
}

@keyframes command-shimmer {
  to { background-position: -200% 0; }
}

@media (max-width: 900px) {
  .command-library-view {
    height: auto;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    overflow: visible;
  }

  .command-category-panel {
    height: auto;
    min-height: 0;
    max-height: none;
  }

  .command-workspace {
    height: auto;
  }

  .command-content {
    overflow: visible;
  }

  .category-panel-header {
    padding: 14px 16px 11px;
  }

  .category-list {
    display: grid;
    max-height: 190px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    overflow-y: auto;
  }

  .category-actions {
    padding-right: 4px;
    grid-template-columns: repeat(2, 30px);
    opacity: 1;
    pointer-events: auto;
  }

  .category-actions button {
    width: 30px;
    height: 30px;
  }

  .category-panel-footer {
    display: none;
  }

  .command-document {
    padding-right: 20px;
    padding-left: 20px;
  }
}

@media (max-width: 760px) {
  .command-workspace-header {
    flex-wrap: wrap;
  }

  .workspace-title-block,
  .command-header-actions {
    flex-basis: 100%;
  }

  .command-toolbar {
    min-width: 0;
    max-width: none;
  }
}

@media (max-width: 620px) {
  .command-library-view {
    gap: 10px;
  }

  .command-category-panel,
  .command-workspace {
    border-radius: 16px;
  }

  .category-list {
    display: flex;
    max-height: none;
    overflow-x: auto;
    overflow-y: hidden;
    flex-direction: row;
  }

  .category-item {
    flex: 0 0 210px;
  }

  .category-actions {
    opacity: 1;
  }

  .command-workspace-header {
    align-items: center;
    padding: 9px 11px;
    flex-direction: row;
  }

  .workspace-title-block > div > span {
    white-space: nowrap;
  }

  .primary-action {
    width: auto;
    justify-content: center;
  }

  .command-toolbar {
    align-items: center;
    flex-direction: row;
    gap: 7px;
  }

  .command-search {
    width: 100%;
  }

  .command-document,
  .command-loading {
    padding-right: 14px;
    padding-left: 14px;
  }

  .command-category-section {
    padding: 11px 10px 7px 14px;
    border-radius: 10px;
  }

  .command-section-header {
    grid-template-columns: 30px minmax(0, 1fr);
    gap: 7px;
  }

  .command-section-actions {
    grid-column: 2;
    justify-content: space-between;
    padding-top: 2px;
  }

  .command-section-copy h2 {
    font-size: 16px;
  }

  .command-code pre {
    padding: 3px 0;
  }

  .command-description {
    padding-left: 2px;
  }

  .command-fields {
    grid-template-columns: minmax(0, 1fr);
  }

  .modal-fields label.full-width {
    grid-column: auto;
  }

  .command-modal-backdrop {
    padding: 10px;
  }

  .command-modal {
    max-height: calc(100vh - 20px);
  }

  .command-notice {
    right: 12px;
    bottom: 12px;
    left: 12px;
    justify-content: center;
  }
}

@media (max-width: 480px) {
  .command-inline-actions .copy-action {
    width: 27px;
    padding: 0;
  }

  .command-inline-actions .copy-action span {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .category-item,
  .command-row,
  .primary-action,
  .notice-enter-active,
  .notice-leave-active {
    transition: none;
  }

  .category-loading span,
  .command-skeleton span {
    animation: none;
  }
}
</style>
