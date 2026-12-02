<script setup>
import { computed, onMounted, ref } from "vue";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookOpenText,
  CalendarDays,
  CheckCircle2,
  CircleDot,
  Clock3,
  ClipboardList,
  Database,
  Eye,
  FolderKanban,
  RefreshCw,
  Search,
  UserRound,
  Users,
  WalletCards
} from "@lucide/vue";
import { getAdminUserData, listUsers } from "../api/client.js";

const props = defineProps({
  sessionToken: { type: String, required: true }
});

const dataTabs = [
  { key: "overview", label: "全员概览", icon: Users },
  { key: "daily", label: "工作日报", icon: BookOpenText },
  { key: "todo", label: "个人待办", icon: ClipboardList },
  { key: "accounting", label: "日常记账", icon: WalletCards }
];

function localDateKey(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const today = new Date();
const monthAgo = new Date(today);
monthAgo.setDate(monthAgo.getDate() - 29);

const activeType = ref("overview");
const filters = ref({ userId: "", startDate: localDateKey(monthAgo), endDate: localDateKey(today) });
const users = ref([]);
const items = ref([]);
const totals = ref({});
const page = ref(1);
const pageSize = 30;
const pagination = ref({ page: 1, pageSize, total: 0, totalPages: 1, hasPrevious: false, hasNext: false });
const isLoading = ref(false);
const errorMessage = ref("");
let requestSequence = 0;

const activeTab = computed(() => dataTabs.find((tab) => tab.key === activeType.value) || dataTabs[0]);
const selectedUser = computed(() => users.value.find((user) => String(user.id) === String(filters.value.userId)) || null);
const requiresUserSelection = computed(() => activeType.value !== "overview");
const canQuery = computed(() => !requiresUserSelection.value || Boolean(selectedUser.value));
const rangeLabel = computed(() => `${filters.value.startDate} 至 ${filters.value.endDate}`);
const userDataGroups = computed(() => {
  const groups = [];
  const groupByUser = new Map();
  for (const item of items.value) {
    const key = String(item.userId || item.username || "unknown");
    if (!groupByUser.has(key)) {
      const group = {
        key,
        userId: item.userId,
        username: item.username,
        displayName: item.displayName,
        role: item.role,
        status: item.status,
        items: []
      };
      groupByUser.set(key, group);
      groups.push(group);
    }
    groupByUser.get(key).items.push(item);
  }
  return groups.map((group) => ({
    ...group,
    dateGroups: groupRecordsByDate(group.items, activeType.value === "daily")
  }));
});

function groupRecordsByDate(records, includeDailyCategories = false) {
  const groups = [];
  const groupByDate = new Map();
  for (const item of records) {
    const key = item.recordDate || "未标注日期";
    if (!groupByDate.has(key)) {
      const group = { date: key, items: [] };
      groupByDate.set(key, group);
      groups.push(group);
    }
    groupByDate.get(key).items.push(item);
  }
  if (!includeDailyCategories) return groups;
  return groups.map((group) => ({ ...group, parentCategoryGroups: groupDailyCategories(group.items) }));
}

function groupDailyCategories(records) {
  const parentGroups = [];
  const parentGroupMap = new Map();
  for (const item of records) {
    const parentCategory = String(item.parentCategory || "默认").trim() || "默认";
    const category = String(item.category || "常规").trim() || "常规";
    if (!parentGroupMap.has(parentCategory)) {
      const parentGroup = { key: parentCategory, name: parentCategory, items: [], categoryGroups: [], categoryMap: new Map() };
      parentGroupMap.set(parentCategory, parentGroup);
      parentGroups.push(parentGroup);
    }
    const parentGroup = parentGroupMap.get(parentCategory);
    parentGroup.items.push(item);
    if (!parentGroup.categoryMap.has(category)) {
      const categoryGroup = { key: `${parentCategory}\u0000${category}`, name: category, items: [] };
      parentGroup.categoryMap.set(category, categoryGroup);
      parentGroup.categoryGroups.push(categoryGroup);
    }
    parentGroup.categoryMap.get(category).items.push(item);
  }
  return parentGroups.map(({ categoryMap, ...group }) => group);
}

function statusLabel(status) {
  return status === "active" ? "正常" : "已停用";
}

function roleLabel(role) {
  return role === "super_admin" ? "超级管理员" : "普通用户";
}

function blockTypeLabel(type) {
  return type === "todo" ? "待办" : "记录";
}

function quadrantLabel(quadrant) {
  return ({ 2: "重要且紧急", 4: "重要不紧急", 1: "紧急不重要", 3: "不重要不紧急" })[quadrant] || "未分类";
}

function formatMoney(value, currency = "CNY") {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value ?? "0"));
  if (!match) return String(value ?? "—");
  const integer = match[2].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const decimal = (match[3] || "").padEnd(2, "0");
  const symbol = currency === "CNY" ? "¥" : `${currency} `;
  return `${match[1]}${symbol}${integer}.${decimal}`;
}

function completionText(completed, total) {
  if (!total) return "0%";
  return `${Math.round((completed / total) * 100)}%`;
}

function completionPercent(completed, total) {
  if (!total) return 0;
  return Math.min(100, Math.max(0, Math.round((completed / total) * 100)));
}

function userInitial(item) {
  const text = String(item?.displayName || item?.username || "用").trim();
  return text.slice(0, 1).toUpperCase();
}

function formatDateHeading(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!match) return value || "未标注日期";
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const weekday = new Intl.DateTimeFormat("zh-CN", { weekday: "short" }).format(date);
  return `${Number(match[2])}月${Number(match[3])}日 · ${weekday}`;
}

async function loadUsers() {
  const response = await listUsers(props.sessionToken);
  users.value = Array.isArray(response.items) ? response.items : [];
}

function resetDataState() {
  items.value = [];
  totals.value = {};
  pagination.value = { page: 1, pageSize, total: 0, totalPages: 1, hasPrevious: false, hasNext: false };
}

async function loadData() {
  if (!canQuery.value) {
    requestSequence += 1;
    isLoading.value = false;
    errorMessage.value = "";
    resetDataState();
    return;
  }

  const sequence = ++requestSequence;
  isLoading.value = true;
  errorMessage.value = "";
  try {
    const response = await getAdminUserData(props.sessionToken, {
      type: activeType.value,
      userId: filters.value.userId,
      startDate: filters.value.startDate,
      endDate: filters.value.endDate,
      page: page.value,
      pageSize
    });
    if (sequence !== requestSequence) return;
    items.value = Array.isArray(response.items) ? response.items : [];
    totals.value = response.totals || {};
    pagination.value = response.pagination || {
      page: 1, pageSize, total: items.value.length, totalPages: 1, hasPrevious: false, hasNext: false
    };
  } catch (error) {
    if (sequence !== requestSequence) return;
    resetDataState();
    errorMessage.value = error.message || "读取用户数据失败，请稍后重试。";
  } finally {
    if (sequence === requestSequence) isLoading.value = false;
  }
}

function applyFilters() {
  page.value = 1;
  void loadData();
}

function handleUserSelection() {
  page.value = 1;
  resetDataState();
  void loadData();
}

function switchType(type) {
  if (activeType.value === type) return;
  activeType.value = type;
  page.value = 1;
  resetDataState();
  void loadData();
}

function changePage(nextPage) {
  if (nextPage < 1 || nextPage > pagination.value.totalPages || nextPage === page.value) return;
  page.value = nextPage;
  void loadData();
}

onMounted(async () => {
  try {
    await loadUsers();
  } catch (error) {
    errorMessage.value = error.message || "用户列表读取失败。";
  }
  await loadData();
});
</script>

<template>
  <section class="admin-user-data-view" aria-labelledby="admin-user-data-title">
    <div class="page-heading">
      <div class="heading-copy">
        <span class="heading-icon" aria-hidden="true"><Database :size="22" /></span>
        <div>
          <div class="heading-title-row">
            <h2 id="admin-user-data-title">全员用户数据</h2>
            <span class="readonly-badge"><Eye :size="14" />只读</span>
          </div>
          <p>查看系统用户的工作日报、个人待办与日常记账。此页面不提供任何修改操作。</p>
        </div>
      </div>
      <button class="refresh-button" type="button" :disabled="isLoading || !canQuery" @click="loadData">
        <RefreshCw :size="16" :class="{ spinning: isLoading }" />
        刷新
      </button>
    </div>

    <div class="data-tabs" role="tablist" aria-label="用户数据类型">
      <button
        v-for="tab in dataTabs"
        :key="tab.key"
        type="button"
        role="tab"
        :aria-selected="activeType === tab.key"
        :class="{ active: activeType === tab.key }"
        @click="switchType(tab.key)"
      >
        <component :is="tab.icon" :size="17" />
        {{ tab.label }}
      </button>
    </div>

    <div class="data-workspace">
      <form class="filter-panel" aria-label="数据筛选" @submit.prevent="applyFilters">
        <label>
          <span>用户 <em v-if="requiresUserSelection" class="required-mark">必选</em></span>
          <select
            v-model="filters.userId"
            :required="requiresUserSelection"
            :aria-required="requiresUserSelection"
            @change="handleUserSelection"
          >
            <option value="">{{ requiresUserSelection ? "请选择用户" : "全部用户" }}</option>
            <option v-for="user in users" :key="user.id" :value="String(user.id)">
              {{ user.displayName || user.username }}（{{ user.username }}）
            </option>
          </select>
        </label>
        <label>
          <span>开始日期</span>
          <input v-model="filters.startDate" type="date" :max="filters.endDate" required />
        </label>
        <label>
          <span>结束日期</span>
          <input v-model="filters.endDate" type="date" :min="filters.startDate" required />
        </label>
        <button class="query-button" type="submit" :disabled="isLoading || !canQuery">
          <Search :size="16" />查询
        </button>
      </form>

      <div class="data-content">
        <div class="scope-line" aria-live="polite">
          <span>当前范围：{{ selectedUser?.displayName || (requiresUserSelection ? "尚未选择用户" : "全部用户") }}</span>
          <span>{{ rangeLabel }}</span>
          <span>{{ activeTab.label }}</span>
        </div>

    <div v-if="isLoading" class="loading-state" role="status" aria-live="polite">
      <span class="loading-dot" aria-hidden="true"></span>正在读取只读数据…
    </div>

    <div v-else-if="errorMessage" class="empty-state" role="alert">
      <Database :size="32" />
      <strong>数据读取失败</strong>
      <span>{{ errorMessage }}</span>
      <button class="query-button" type="button" @click="loadData">重新加载</button>
    </div>

    <div v-else-if="requiresUserSelection && !selectedUser" class="empty-state selection-required" role="status">
      <UserRound :size="32" />
      <strong>请先选择用户</strong>
      <span>选择具体用户后，才会读取并展示该用户的{{ activeTab.label }}。</span>
    </div>

    <template v-else-if="activeType === 'overview'">
      <div class="summary-grid">
        <article>
          <span><Users :size="17" />用户</span>
          <strong>{{ totals.userCount || 0 }}</strong>
          <small>筛选范围内账号</small>
        </article>
        <article>
          <span><BookOpenText :size="17" />日报</span>
          <strong>{{ totals.dailyRecordCount || 0 }}</strong>
          <small>分布于 {{ totals.dailyDayCount || 0 }} 个用户工作日</small>
        </article>
        <article>
          <span><CheckCircle2 :size="17" />待办</span>
          <strong>{{ totals.todoCount || 0 }}</strong>
          <small>已完成 {{ totals.completedTodoCount || 0 }} 项</small>
        </article>
        <article>
          <span><WalletCards :size="17" />账单</span>
          <strong>{{ totals.accountingCount || 0 }}</strong>
          <small>收入 {{ formatMoney(totals.income) }} · 支出 {{ formatMoney(totals.expense) }}</small>
        </article>
      </div>

      <div v-if="items.length" class="user-card-grid" aria-label="全员用户数据概览">
        <article v-for="item in items" :key="item.userId" class="user-overview-card">
          <header class="user-card-header">
            <span class="user-avatar" aria-hidden="true">{{ userInitial(item) }}</span>
            <div class="user-identity">
              <strong>{{ item.displayName }}</strong>
              <span>@{{ item.username }}</span>
            </div>
            <div class="user-card-badges">
              <span class="role-badge">{{ roleLabel(item.role) }}</span>
              <span class="status-badge" :class="item.status">{{ statusLabel(item.status) }}</span>
            </div>
          </header>

          <div class="user-metric-grid">
            <section class="user-metric report-metric" aria-label="日报统计">
              <span class="metric-icon"><BookOpenText :size="17" /></span>
              <div><strong>{{ item.dailyRecordCount }}</strong><span>条日报记录</span></div>
              <small>{{ item.dailyDayCount }} 个工作日</small>
            </section>
            <section class="user-metric todo-metric" aria-label="待办统计">
              <span class="metric-icon"><CheckCircle2 :size="17" /></span>
              <div><strong>{{ item.completedTodoCount }} / {{ item.todoCount }}</strong><span>待办完成</span></div>
              <small>{{ completionText(item.completedTodoCount, item.todoCount) }}</small>
            </section>
            <section class="user-metric accounting-metric" aria-label="记账统计">
              <span class="metric-icon"><WalletCards :size="17" /></span>
              <div><strong>{{ item.accountingCount }}</strong><span>笔账单</span></div>
              <small><span class="income-text">+{{ formatMoney(item.income) }}</span> / <span class="expense-text">-{{ formatMoney(item.expense) }}</span></small>
            </section>
          </div>

          <div class="todo-progress-row">
            <span>待办进度</span>
            <div
              class="todo-progress-track"
              role="progressbar"
              :aria-valuenow="completionPercent(item.completedTodoCount, item.todoCount)"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-label="`${item.displayName} 待办完成度 ${completionText(item.completedTodoCount, item.todoCount)}`"
            >
              <span :style="{ width: `${completionPercent(item.completedTodoCount, item.todoCount)}%` }"></span>
            </div>
            <strong>{{ completionText(item.completedTodoCount, item.todoCount) }}</strong>
          </div>
        </article>
      </div>
      <div v-else class="empty-state"><Users :size="28" /><strong>暂无用户数据</strong><span>请调整用户或日期范围后重新查询。</span></div>
    </template>

    <template v-else>
      <div class="detail-heading">
        <div>
          <h3>{{ activeTab.label }}明细</h3>
          <p>共 {{ pagination.total }} 条，只读展示</p>
        </div>
        <span class="readonly-note"><Eye :size="14" />无编辑入口</span>
      </div>

      <div v-if="activeType === 'daily' && userDataGroups.length" class="user-section-list" aria-label="工作日报按用户、日期和分类聚合">
        <section v-for="userGroup in userDataGroups" :key="userGroup.key" class="user-data-section daily-user-section">
          <header class="user-group-header">
            <span class="user-avatar" aria-hidden="true">{{ userInitial(userGroup) }}</span>
            <div class="user-identity">
              <strong>{{ userGroup.displayName }}</strong>
              <span>@{{ userGroup.username }} · {{ roleLabel(userGroup.role) }}</span>
            </div>
            <span class="status-badge" :class="userGroup.status">{{ statusLabel(userGroup.status) }}</span>
            <strong class="user-record-count">{{ userGroup.items.length }} 条日报</strong>
          </header>

          <div class="user-date-groups">
            <section v-for="dateGroup in userGroup.dateGroups" :key="dateGroup.date" class="user-date-group daily-date-group">
              <header class="date-group-header">
                <span class="date-icon"><CalendarDays :size="16" /></span>
                <div><strong>{{ formatDateHeading(dateGroup.date) }}</strong><small>{{ dateGroup.date }}</small></div>
                <span>{{ dateGroup.items.length }} 条</span>
              </header>

              <div class="daily-category-tree">
                <section v-for="parentGroup in dateGroup.parentCategoryGroups" :key="parentGroup.key" class="parent-category-group">
                  <header class="parent-category-header">
                    <span class="category-icon"><FolderKanban :size="18" /></span>
                    <div><small>一级分类</small><strong>{{ parentGroup.name }}</strong></div>
                    <span class="category-count">{{ parentGroup.items.length }} 条</span>
                  </header>

                  <div class="child-category-list">
                    <section v-for="categoryGroup in parentGroup.categoryGroups" :key="categoryGroup.key" class="category-group child-category-group">
                      <header class="category-group-header">
                        <div><small>二级分类</small><strong>{{ categoryGroup.name }}</strong></div>
                        <div class="category-stats"><span>{{ categoryGroup.items.length }} 条记录</span></div>
                      </header>
                      <div class="record-card-list category-record-list">
                        <article
                          v-for="item in categoryGroup.items"
                          :key="item.id"
                          class="record-card daily-record-card"
                          :class="{ 'is-todo': item.blockType === 'todo', completed: item.completed }"
                        >
                          <span class="record-type-icon" aria-hidden="true">
                            <CheckCircle2 v-if="item.blockType === 'todo'" :size="18" />
                            <BookOpenText v-else :size="18" />
                          </span>
                          <div class="record-card-body">
                            <header class="record-card-meta">
                              <span class="type-chip">{{ blockTypeLabel(item.blockType) }}</span>
                              <span v-if="item.blockType === 'todo'" class="status-badge" :class="item.completed ? 'completed' : 'pending'">{{ item.completed ? '已完成' : '待处理' }}</span>
                            </header>
                            <p class="record-content">{{ item.content || "—" }}</p>
                            <footer v-if="item.todoTime" class="record-card-footer">
                              <span><Clock3 :size="13" />{{ item.todoTime }}</span>
                            </footer>
                          </div>
                        </article>
                      </div>
                    </section>
                  </div>
                </section>
              </div>
            </section>
          </div>
        </section>
      </div>

      <div v-else-if="activeType !== 'daily' && userDataGroups.length" class="user-section-list" :aria-label="`${activeTab.label}按用户分组`">
        <section v-for="userGroup in userDataGroups" :key="userGroup.key" class="user-data-section">
          <header class="user-group-header">
            <span class="user-avatar" aria-hidden="true">{{ userInitial(userGroup) }}</span>
            <div class="user-identity">
              <strong>{{ userGroup.displayName }}</strong>
              <span>@{{ userGroup.username }} · {{ roleLabel(userGroup.role) }}</span>
            </div>
            <span class="status-badge" :class="userGroup.status">{{ statusLabel(userGroup.status) }}</span>
            <strong class="user-record-count">{{ userGroup.items.length }} 条</strong>
          </header>

          <div class="user-date-groups">
            <section v-for="dateGroup in userGroup.dateGroups" :key="dateGroup.date" class="user-date-group">
              <header class="date-group-header compact-date-header">
                <span class="date-icon"><CalendarDays :size="16" /></span>
                <div><strong>{{ formatDateHeading(dateGroup.date) }}</strong><small>{{ dateGroup.date }}</small></div>
                <span>{{ dateGroup.items.length }} 条</span>
              </header>

              <div v-if="activeType === 'todo'" class="record-grid todo-card-grid">
                <article
                  v-for="item in dateGroup.items"
                  :key="item.id"
                  class="record-card todo-record-card"
                  :class="[`quadrant-${item.quadrant}`, { completed: item.completed }]"
                >
                  <header class="record-card-meta">
                    <span class="quadrant-chip">{{ quadrantLabel(item.quadrant) }}</span>
                    <span class="status-badge" :class="item.completed ? 'completed' : 'pending'">{{ item.completed ? '已完成' : '待处理' }}</span>
                  </header>
                  <p class="record-content">{{ item.content }}</p>
                  <footer class="record-card-footer stacked-footer">
                    <span><FolderKanban :size="13" />{{ item.workspaceName }}</span>
                    <span><UserRound :size="13" />创建：{{ item.creatorDisplayName || item.creatorUsername || "—" }}</span>
                  </footer>
                </article>
              </div>

              <div v-else class="record-grid accounting-card-grid">
                <article
                  v-for="item in dateGroup.items"
                  :key="item.id"
                  class="record-card accounting-record-card"
                  :class="item.kind"
                >
                  <header class="accounting-card-header">
                    <span class="transaction-icon" :class="item.kind" aria-hidden="true">
                      <ArrowDownLeft v-if="item.kind === 'income'" :size="18" />
                      <ArrowUpRight v-else :size="18" />
                    </span>
                    <div><strong>{{ item.categoryName }}</strong><small>{{ item.recordTime }} · {{ item.accountName || "未指定账户" }}</small></div>
                    <strong class="transaction-amount" :class="item.kind === 'income' ? 'income-text' : 'expense-text'">
                      {{ item.kind === 'income' ? '+' : '-' }}{{ formatMoney(item.amount, item.currency) }}
                    </strong>
                  </header>
                  <p class="transaction-note">{{ item.note || "无备注" }}</p>
                  <footer class="accounting-card-footer">
                    <span><CircleDot :size="13" />创建：{{ item.creatorDisplayName || item.creatorUsername || "—" }}</span>
                  </footer>
                </article>
              </div>
            </section>
          </div>
        </section>
      </div>
      <div v-else class="empty-state"><component :is="activeTab.icon" :size="28" /><strong>暂无{{ activeTab.label }}</strong><span>请调整用户或日期范围后重新查询。</span></div>

      <nav v-if="pagination.totalPages > 1" class="pagination" aria-label="数据分页">
        <button type="button" :disabled="isLoading || !pagination.hasPrevious" @click="changePage(page - 1)">上一页</button>
        <span>第 {{ pagination.page }} / {{ pagination.totalPages }} 页</span>
        <button type="button" :disabled="isLoading || !pagination.hasNext" @click="changePage(page + 1)">下一页</button>
      </nav>
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped>
.admin-user-data-view {
  --panel: #ffffff;
  --panel-soft: #f8fafc;
  --border: #dbe4ee;
  --text: #172033;
  --muted: #64748b;
  --accent: #0f766e;
  --accent-soft: #e7f8f5;
  display: flex;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  gap: 16px;
  overflow-y: auto;
  overscroll-behavior-y: contain;
  padding-right: 2px;
  padding-bottom: 24px;
  color: var(--text);
  scrollbar-width: thin;
}

.admin-user-data-view > * {
  flex: 0 0 auto;
}

.data-workspace, .data-content { min-width: 0; }
.data-workspace { display: grid; align-items: start; gap: 16px; }
.data-content { display: grid; gap: 16px; }

.page-heading, .filter-panel, .detail-heading, .pagination, .scope-line {
  border: 1px solid var(--border);
  background: var(--panel);
  box-shadow: 0 8px 24px rgb(15 23 42 / 0.05);
}

.page-heading { display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 18px 20px; border-radius: 16px; }
.heading-copy { display: flex; min-width: 0; align-items: center; gap: 14px; }
.heading-icon { display: grid; width: 44px; height: 44px; flex: 0 0 44px; place-items: center; border-radius: 13px; color: var(--accent); background: var(--accent-soft); }
.heading-title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.heading-title-row h2 { margin: 0; font-size: 20px; line-height: 1.35; }
.heading-copy p, .detail-heading p { margin: 4px 0 0; color: var(--muted); font-size: 13px; line-height: 1.55; }
.readonly-badge, .readonly-note { display: inline-flex; align-items: center; gap: 5px; border: 1px solid #99ddd3; border-radius: 999px; padding: 4px 9px; color: #0f766e; background: #effcf9; font-size: 12px; font-weight: 700; }
.refresh-button, .query-button, .pagination button { display: inline-flex; min-height: 42px; align-items: center; justify-content: center; gap: 7px; border: 1px solid var(--border); border-radius: 10px; padding: 0 14px; color: var(--text); background: var(--panel); font-weight: 700; cursor: pointer; }
.refresh-button:hover, .pagination button:hover:not(:disabled) { border-color: #94a3b8; background: var(--panel-soft); }
button:focus-visible, select:focus-visible, input:focus-visible { outline: 3px solid rgb(20 184 166 / 0.34); outline-offset: 2px; }
button:disabled { cursor: not-allowed; opacity: .55; }
.spinning { animation: spin .8s linear infinite; }

.data-tabs { display: flex; min-height: 50px; gap: 6px; overflow-x: auto; overflow-y: hidden; overscroll-behavior-inline: contain; padding: 4px; border-radius: 12px; background: #e9eef5; scrollbar-width: thin; }
.data-tabs button { display: inline-flex; min-width: 150px; min-height: 42px; flex: 1 0 150px; align-items: center; justify-content: center; gap: 7px; border: 0; border-radius: 9px; padding: 0 16px; color: #526174; background: transparent; font-weight: 700; cursor: pointer; }
.data-tabs button.active { color: #0f766e; background: #fff; box-shadow: 0 2px 9px rgb(15 23 42 / .09); }

.filter-panel { display: grid; grid-template-columns: minmax(220px, 1.4fr) minmax(155px, .8fr) minmax(155px, .8fr) auto; align-items: end; gap: 12px; padding: 16px; border-radius: 14px; }
.filter-panel label { display: grid; gap: 6px; color: var(--muted); font-size: 12px; font-weight: 700; }
.required-mark { margin-left: 4px; color: #b42318; font-size: 11px; font-style: normal; }
.filter-panel select, .filter-panel input { width: 100%; min-height: 42px; border: 1px solid var(--border); border-radius: 9px; padding: 0 11px; color: var(--text); background: var(--panel); font: inherit; font-size: 14px; }
.query-button { border-color: #0f766e; color: #fff; background: #0f766e; }
.query-button:hover:not(:disabled) { background: #115e59; }
.scope-line { display: flex; flex-wrap: wrap; gap: 7px 16px; padding: 10px 14px; border-radius: 10px; color: var(--muted); font-size: 12px; }
.scope-line span:not(:last-child)::after { content: "·"; margin-left: 16px; color: #a8b3c2; }

.summary-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.summary-grid article { min-width: 0; border: 1px solid var(--border); border-radius: 14px; padding: 15px 16px; background: linear-gradient(145deg, var(--panel) 45%, var(--panel-soft)); box-shadow: 0 8px 22px rgb(15 23 42 / .045); }
.summary-grid article > span { display: flex; align-items: center; gap: 7px; color: var(--muted); font-size: 13px; font-weight: 700; }
.summary-grid strong { display: block; margin-top: 8px; font-size: 27px; line-height: 1.2; }
.summary-grid small { display: block; margin-top: 5px; overflow: hidden; color: var(--muted); font-size: 11px; line-height: 1.5; text-overflow: ellipsis; white-space: nowrap; }

.user-card-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 14px; }
.user-overview-card { min-width: 0; overflow: hidden; border: 1px solid var(--border); border-radius: 16px; background: var(--panel); box-shadow: 0 10px 28px rgb(15 23 42 / .055); }
.user-card-header { display: flex; min-width: 0; align-items: center; gap: 12px; padding: 16px; border-bottom: 1px solid var(--border); background: linear-gradient(135deg, var(--panel), var(--panel-soft)); }
.user-avatar, .mini-avatar { display: grid; flex: 0 0 auto; place-items: center; color: #fff; background: linear-gradient(145deg, #0f766e, #14b8a6); font-weight: 800; }
.user-avatar { width: 44px; height: 44px; border-radius: 13px; font-size: 17px; box-shadow: 0 6px 15px rgb(15 118 110 / .2); }
.mini-avatar { width: 32px; height: 32px; border-radius: 10px; font-size: 13px; }
.user-identity { min-width: 0; flex: 1; }
.user-identity strong { display: block; overflow: hidden; font-size: 15px; text-overflow: ellipsis; white-space: nowrap; }
.user-identity span { display: block; margin-top: 2px; overflow: hidden; color: var(--muted); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.user-card-badges { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
.role-badge, .type-chip, .quadrant-chip { display: inline-flex; width: fit-content; align-items: center; gap: 5px; border-radius: 999px; padding: 3px 8px; font-size: 11px; font-weight: 700; }
.role-badge { color: #475569; background: #e9eef5; }
.user-metric-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1px; background: var(--border); }
.user-metric { display: grid; min-width: 0; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 8px; padding: 14px; background: var(--panel); }
.metric-icon, .date-icon, .record-type-icon, .transaction-icon { display: grid; flex: 0 0 auto; place-items: center; border-radius: 10px; }
.metric-icon { width: 34px; height: 34px; color: var(--accent); background: var(--accent-soft); }
.user-metric div { min-width: 0; }
.user-metric div strong { display: block; font-size: 17px; line-height: 1.2; }
.user-metric div span { display: block; margin-top: 2px; color: var(--muted); font-size: 10px; white-space: nowrap; }
.user-metric > small { grid-column: 1 / -1; overflow: hidden; color: var(--muted); font-size: 10px; line-height: 1.45; text-overflow: ellipsis; white-space: nowrap; }
.todo-progress-row { display: grid; grid-template-columns: auto minmax(80px, 1fr) auto; align-items: center; gap: 10px; padding: 11px 16px 13px; color: var(--muted); font-size: 11px; }
.todo-progress-row > strong { color: var(--text); font-variant-numeric: tabular-nums; }
.todo-progress-track { height: 7px; overflow: hidden; border-radius: 999px; background: #e6edf4; }
.todo-progress-track > span { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #14b8a6, #2dd4bf); transition: width 220ms ease; }

.detail-heading { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 16px; border-radius: 12px; }
.detail-heading h3 { margin: 0; font-size: 16px; }
.user-section-list { display: grid; gap: 16px; }
.category-group, .user-data-section { min-width: 0; overflow: hidden; border: 1px solid var(--border); border-radius: 16px; background: color-mix(in srgb, var(--panel) 96%, var(--accent-soft)); box-shadow: 0 9px 26px rgb(15 23 42 / .05); }
.category-group-header { display: flex; align-items: center; gap: 11px; padding: 11px 13px; border-bottom: 1px solid var(--border); background: linear-gradient(135deg, var(--panel), var(--panel-soft)); }
.category-icon { display: grid; width: 38px; height: 38px; flex: 0 0 38px; place-items: center; border-radius: 11px; color: var(--accent); background: var(--accent-soft); }
.category-group-header > div:first-child { min-width: 0; flex: 1; }
.category-group-header > div:first-child small, .category-group-header > div:first-child strong { display: block; }
.category-group-header > div:first-child small { color: var(--muted); font-size: 10px; font-weight: 700; }
.category-group-header > div:first-child strong { margin-top: 2px; overflow: hidden; font-size: 14px; text-overflow: ellipsis; white-space: nowrap; }
.category-stats { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
.category-stats span, .category-count, .user-record-count { border-radius: 999px; padding: 4px 9px; color: var(--muted); background: #e9eef5; font-size: 10px; font-weight: 700; white-space: nowrap; }
.category-record-list { gap: 8px; padding: 12px; }
.user-data-section { background: var(--panel-soft); }
.user-group-header { display: flex; min-width: 0; align-items: center; gap: 12px; padding: 15px 16px; border-bottom: 1px solid var(--border); background: var(--panel); }
.user-record-count { margin-left: 2px; font-size: 11px; }
.user-date-groups { display: grid; gap: 16px; padding: 14px; }
.user-date-group { display: grid; min-width: 0; gap: 9px; }
.daily-date-group { gap: 12px; }
.daily-category-tree { display: grid; gap: 12px; padding-left: 18px; border-left: 2px solid color-mix(in srgb, var(--accent) 28%, var(--border)); }
.parent-category-group { min-width: 0; overflow: hidden; border: 1px solid var(--border); border-radius: 14px; background: var(--panel); }
.parent-category-header { display: flex; min-width: 0; align-items: center; gap: 11px; padding: 12px 14px; border-bottom: 1px solid var(--border); background: var(--panel-soft); }
.parent-category-header > div { min-width: 0; flex: 1; }
.parent-category-header small, .parent-category-header strong { display: block; }
.parent-category-header small { color: var(--muted); font-size: 10px; font-weight: 700; }
.parent-category-header strong { margin-top: 2px; overflow: hidden; font-size: 15px; text-overflow: ellipsis; white-space: nowrap; }
.child-category-list { display: grid; gap: 10px; padding: 10px; }
.child-category-group { border-radius: 12px; box-shadow: none; }
.date-group { display: grid; min-width: 0; gap: 10px; }
.date-group-header { display: flex; align-items: center; gap: 10px; padding: 0 4px; }
.compact-date-header { padding-inline: 2px; }
.date-icon { width: 34px; height: 34px; color: var(--accent); background: var(--accent-soft); }
.date-group-header > div { min-width: 0; flex: 1; }
.date-group-header > div strong { display: block; font-size: 14px; }
.date-group-header > div small { display: block; margin-top: 1px; color: var(--muted); font-size: 10px; }
.date-group-header > span:last-child { border-radius: 999px; padding: 4px 9px; color: var(--muted); background: #e9eef5; font-size: 10px; font-weight: 700; }
.record-card-list, .record-grid { display: grid; min-width: 0; gap: 10px; }
.todo-card-grid, .accounting-card-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.record-card { min-width: 0; border: 1px solid var(--border); border-radius: 14px; background: var(--panel); box-shadow: 0 7px 20px rgb(15 23 42 / .045); }
.daily-record-card { display: flex; gap: 12px; padding: 14px 16px; }
.daily-record-card.is-todo { border-left: 4px solid #f59e0b; }
.daily-record-card.is-todo.completed { border-left-color: #10b981; }
.record-type-icon { width: 36px; height: 36px; color: #0f766e; background: #e7f8f5; }
.daily-record-card.is-todo .record-type-icon { color: #b45309; background: #fff4dd; }
.daily-record-card.is-todo.completed .record-type-icon { color: #047857; background: #e8f8f1; }
.record-card-body { min-width: 0; flex: 1; }
.record-card-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.type-chip { color: #0f766e; background: #e7f8f5; }
.record-content { margin: 10px 0; color: var(--text); font-size: 14px; font-weight: 600; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; }
.record-card-footer, .accounting-card-footer { display: flex; flex-wrap: wrap; align-items: center; gap: 7px 14px; color: var(--muted); font-size: 11px; }
.record-card-footer span, .accounting-card-footer span { display: inline-flex; min-width: 0; align-items: center; gap: 5px; overflow-wrap: anywhere; }
.todo-record-card { position: relative; overflow: hidden; border-left: 4px solid #ef4444; padding: 14px 16px; }
.todo-record-card.quadrant-1 { border-left-color: #f59e0b; }
.todo-record-card.quadrant-4 { border-left-color: #3b82f6; }
.todo-record-card.quadrant-3 { border-left-color: #94a3b8; }
.todo-record-card.quadrant-null { border-left-color: #94a3b8; }
.todo-record-card.completed .record-content { color: var(--muted); text-decoration: line-through; }
.quadrant-chip { color: #9f1239; background: #fff1f2; }
.quadrant-1 .quadrant-chip { color: #9a5b04; background: #fff7e3; }
.quadrant-4 .quadrant-chip { color: #1d4ed8; background: #eff6ff; }
.quadrant-3 .quadrant-chip { color: #475569; background: #eef2f7; }
.quadrant-null .quadrant-chip { color: #475569; background: #eef2f7; }
.todo-owner { display: flex; align-items: center; gap: 9px; margin: 13px 0; }
.todo-owner > span:last-child { min-width: 0; }
.todo-owner strong, .todo-owner small { display: block; }
.todo-owner strong { overflow: hidden; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.todo-owner small { margin-top: 1px; color: var(--muted); font-size: 10px; }
.stacked-footer { display: grid; gap: 5px; border-top: 1px dashed var(--border); padding-top: 10px; }
.accounting-record-card { overflow: hidden; padding: 14px 16px; border-top: 3px solid #ef4444; }
.accounting-record-card.income { border-top-color: #10b981; }
.accounting-card-header { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 10px; }
.transaction-icon { width: 38px; height: 38px; color: #c2413b; background: #fff1f0; }
.transaction-icon.income { color: #047857; background: #e8f8f1; }
.accounting-card-header > div { min-width: 0; }
.accounting-card-header > div strong, .accounting-card-header > div small { display: block; }
.accounting-card-header > div strong { overflow: hidden; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.accounting-card-header > div small { margin-top: 2px; overflow: hidden; color: var(--muted); font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
.transaction-amount { font-size: 18px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.transaction-note { min-height: 38px; margin: 12px 0; border-radius: 9px; padding: 9px 10px; color: var(--muted); background: var(--panel-soft); font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; }
.accounting-card-footer { justify-content: space-between; border-top: 1px dashed var(--border); padding-top: 10px; }
.status-badge { display: inline-flex; width: fit-content; border-radius: 999px; padding: 3px 8px; color: #475569; background: #eef2f7; font-size: 11px; font-weight: 700; white-space: nowrap; }
.status-badge.active, .status-badge.completed, .status-badge.income { color: #047857; background: #e8f8f1; }
.status-badge.disabled, .status-badge.pending, .status-badge.expense { color: #b45309; background: #fff4dd; }
.income-text { color: #047857; font-weight: 700; white-space: nowrap; }
.expense-text { color: #c2413b; font-weight: 700; white-space: nowrap; }
.empty-state { display: grid; min-height: 180px; place-items: center; align-content: center; gap: 7px; border: 1px dashed var(--border); border-radius: 16px; color: var(--muted); background: var(--panel-soft); text-align: center; }
.empty-state strong { color: var(--text); font-size: 14px; }
.empty-state span { font-size: 12px; }
.selection-required { min-height: 220px; border-color: color-mix(in srgb, var(--accent) 42%, var(--border)); background: linear-gradient(145deg, var(--panel), var(--accent-soft)); }
.selection-required > svg { color: var(--accent); }
.selection-required span { max-width: 420px; padding-inline: 16px; line-height: 1.6; }
.pagination { display: flex; align-items: center; justify-content: flex-end; gap: 12px; padding: 10px 12px; border-radius: 12px; color: var(--muted); font-size: 12px; }
.pagination button { min-height: 38px; }
.feedback, .loading-state { border-radius: 12px; padding: 14px 16px; font-size: 13px; }
.feedback.error { border: 1px solid #fecaca; color: #b42318; background: #fff1f0; }
.loading-state { display: flex; min-height: 120px; align-items: center; justify-content: center; gap: 10px; border: 1px dashed var(--border); color: var(--muted); background: var(--panel-soft); }
.loading-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--accent); animation: pulse 1s ease-in-out infinite; }

:global(html.dark .admin-user-data-view) { --panel: #172033; --panel-soft: #111827; --border: #334155; --text: #e6edf6; --muted: #a8b4c5; --accent: #5eead4; --accent-soft: #143b3a; }
:global(html.dark .admin-user-data-view .data-tabs) { background: #101827; }
:global(html.dark .admin-user-data-view .data-tabs button) { color: #a8b4c5; }
:global(html.dark .admin-user-data-view .data-tabs button.active) { color: #5eead4; background: #243146; }
:global(html.dark .admin-user-data-view .readonly-badge),
:global(html.dark .admin-user-data-view .readonly-note) { border-color: #276c65; color: #76ead8; background: #143b3a; }
:global(html.dark .admin-user-data-view .query-button) { border-color: #14b8a6; color: #071d1b; background: #5eead4; }
:global(html.dark .admin-user-data-view .feedback.error) { border-color: #7f1d1d; color: #fecaca; background: #3b1518; }
:global(html.dark .admin-user-data-view .required-mark) { color: #fda4af; }
:global(html.dark .admin-user-data-view .role-badge),
:global(html.dark .admin-user-data-view .date-group-header > span:last-child),
:global(html.dark .admin-user-data-view .category-stats span),
:global(html.dark .admin-user-data-view .category-count),
:global(html.dark .admin-user-data-view .user-record-count),
:global(html.dark .admin-user-data-view .quadrant-3 .quadrant-chip) { color: #cbd5e1; background: #263247; }
:global(html.dark .admin-user-data-view .metric-icon),
:global(html.dark .admin-user-data-view .type-chip),
:global(html.dark .admin-user-data-view .record-type-icon) { color: #5eead4; background: #143b3a; }
:global(html.dark .admin-user-data-view .todo-progress-track) { background: #334155; }
:global(html.dark .admin-user-data-view .status-badge.active),
:global(html.dark .admin-user-data-view .status-badge.completed),
:global(html.dark .admin-user-data-view .status-badge.income),
:global(html.dark .admin-user-data-view .transaction-icon.income),
:global(html.dark .admin-user-data-view .daily-record-card.is-todo.completed .record-type-icon) { color: #6ee7b7; background: #143b2f; }
:global(html.dark .admin-user-data-view .status-badge.disabled),
:global(html.dark .admin-user-data-view .status-badge.pending),
:global(html.dark .admin-user-data-view .status-badge.expense),
:global(html.dark .admin-user-data-view .daily-record-card.is-todo .record-type-icon) { color: #fbbf24; background: #422f16; }
:global(html.dark .admin-user-data-view .quadrant-chip) { color: #fda4af; background: #461c2a; }
:global(html.dark .admin-user-data-view .quadrant-1 .quadrant-chip) { color: #fcd34d; background: #422f16; }
:global(html.dark .admin-user-data-view .quadrant-4 .quadrant-chip) { color: #93c5fd; background: #172f55; }
:global(html.dark .admin-user-data-view .quadrant-null .quadrant-chip) { color: #cbd5e1; background: #263247; }
:global(html.dark .admin-user-data-view .transaction-icon) { color: #fca5a5; background: #451f24; }
:global(html.dark .admin-user-data-view .income-text) { color: #6ee7b7; }
:global(html.dark .admin-user-data-view .expense-text) { color: #fca5a5; }

@media (min-width: 901px) {
  .page-heading { gap: 14px; padding: 10px 16px; border-radius: 12px; }
  .heading-copy { gap: 10px; }
  .heading-icon { width: 36px; height: 36px; flex-basis: 36px; border-radius: 10px; }
  .heading-title-row { gap: 7px; }
  .heading-title-row h2 { font-size: 18px; }
  .heading-copy p { margin-top: 1px; font-size: 12px; line-height: 1.4; }
  .page-heading .readonly-badge { padding: 2px 7px; font-size: 11px; }
  .page-heading .refresh-button { min-height: 36px; padding-inline: 11px; font-size: 12px; }
  .data-workspace { grid-template-columns: minmax(210px, 232px) minmax(0, 1fr); }
  .data-workspace > .filter-panel { position: sticky; top: 0; grid-template-columns: minmax(0, 1fr); align-items: stretch; gap: 12px; padding: 14px; }
  .data-workspace > .filter-panel .query-button { width: 100%; }
  .data-content .user-card-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 330px), 1fr)); }
}

@media (min-width: 1101px) {
  .heading-copy > div { display: flex; min-width: 0; align-items: center; gap: 12px; }
  .heading-title-row { flex: 0 0 auto; }
  .heading-copy p { min-width: 0; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
}

@media (min-width: 901px) and (max-width: 1199px) {
  .summary-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (max-width: 900px) {
  .summary-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .filter-panel { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .query-button { width: 100%; }
  .todo-card-grid, .accounting-card-grid { grid-template-columns: minmax(0, 1fr); }
}

@media (max-width: 560px) {
  .admin-user-data-view { height: auto; gap: 12px; overflow-y: visible; padding-right: 0; }
  .data-tabs { display: grid; min-height: 0; grid-template-columns: repeat(2, minmax(0, 1fr)); overflow: visible; }
  .data-tabs button { width: 100%; min-width: 0; flex: none; padding-inline: 8px; }
  .data-tabs button, .refresh-button, .query-button, .pagination button { min-height: 44px; }
  .page-heading { display: grid; grid-template-columns: minmax(0, 1fr) 44px; align-items: start; gap: 10px; padding: 12px; }
  .heading-copy { align-items: flex-start; gap: 10px; }
  .heading-icon { width: 36px; height: 36px; flex-basis: 36px; border-radius: 10px; }
  .heading-title-row { gap: 6px; }
  .heading-title-row h2 { font-size: 16px; }
  .page-heading .readonly-badge { padding: 2px 7px; font-size: 11px; }
  .heading-copy p { display: -webkit-box; margin-top: 2px; overflow: hidden; font-size: 12px; line-height: 1.45; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
  .refresh-button { width: 44px; padding: 0; font-size: 0; }
  .filter-panel { grid-template-columns: minmax(0, 1fr); padding: 14px; }
  .filter-panel select, .filter-panel input { min-height: 44px; font-size: 16px; }
  .summary-grid { grid-template-columns: minmax(0, 1fr); }
  .user-card-header { align-items: flex-start; flex-wrap: wrap; }
  .user-card-badges { width: 100%; justify-content: flex-start; padding-left: 56px; }
  .category-group-header, .parent-category-header, .user-group-header { align-items: flex-start; flex-wrap: wrap; }
  .category-stats { width: 100%; justify-content: flex-start; padding-left: 49px; }
  .child-category-group .category-stats { padding-left: 0; }
  .daily-category-tree { padding-left: 10px; }
  .parent-category-header .category-count { margin-left: 49px; }
  .user-group-header .status-badge { margin-left: 56px; }
  .user-record-count { margin-left: 0; }
  .user-metric-grid { grid-template-columns: minmax(0, 1fr); }
  .user-metric { grid-template-columns: auto minmax(0, 1fr) auto; }
  .user-metric > small { grid-column: auto; text-align: right; }
  .daily-record-card { padding: 13px; }
  .accounting-card-header { grid-template-columns: auto minmax(0, 1fr); }
  .transaction-amount { grid-column: 2; font-size: 17px; }
  .accounting-card-footer { align-items: flex-start; flex-direction: column; }
  .detail-heading { align-items: flex-start; }
  .scope-line span { width: 100%; }
  .scope-line span::after { display: none; }
  .pagination { display: grid; grid-template-columns: 1fr auto 1fr; text-align: center; }
}

@media (prefers-reduced-motion: reduce) {
  .admin-user-data-view *, .admin-user-data-view *::before, .admin-user-data-view *::after { scroll-behavior: auto !important; animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; }
}

@keyframes spin { to { transform: rotate(360deg); } }
@keyframes pulse { 50% { transform: scale(1.45); opacity: .45; } }
</style>
