<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { Ban, Clock3, ListChecks, LogOut, RefreshCw, Save, Search, ShieldCheck, UserPlus, WalletCards, Egg } from "@lucide/vue";
import {
  createRole,
  createUser,
  disableRole,
  disableUser,
  getLoginLogs,
  getOnlineUsers,
  kickOnlineUser,
  listRoles,
  listUsers,
  updateRole,
  updateRoleMenuPermissions,
  updateSidebarPetSettings,
  updateCodexQuotaSettings,
  updateThemeSettings,
  updateUser,
  listMenus,
  listPetSharing,
  updatePetSharing,
  listPersonalTodoSharing,
  updatePersonalTodoSharing,
  listAccountingSharing,
  updateAccountingSharing,
  updateMenu,
  createMenu,
  deleteMenu
} from "../api/client.js";
import MenuPermissionTree from "./MenuPermissionTree.vue";
import { SIDEBAR_PETS, SIDEBAR_PET_IDS, LEGACY_SIDEBAR_PET_IDS, normalizeSidebarPetIds } from "../constants/sidebarPets.js";
import { DEFAULT_THEME_SCHEDULE, setThemeSchedule } from "../theme.js";
import { useAppToastSource } from "../utils/appToast.js";

const props = defineProps({
  sessionToken: {
    type: String,
    required: true
  },
  currentUser: {
    type: Object,
    default: null
  }
});

const tabs = [
  { key: "users", label: "用户管理" },
  { key: "todo-sharing", label: "待办共享" },
  { key: "pet-sharing", label: "宠物共享" },
  { key: "accounting-sharing", label: "记账共享" },
  { key: "roles", label: "角色身份" },
  { key: "menus", label: "菜单权限" },
  { key: "menu-config", label: "菜单配置" },
  { key: "login-logs", label: "登录日志" },
  { key: "online-users", label: "在线用户" }
];

const canManagePetSharing = computed(() => props.currentUser?.role === "super_admin" && String(props.currentUser?.username || "").toUpperCase() === "MAMA");
const visibleTabs = computed(() => tabs.filter(tab => tab.key !== "pet-sharing" || canManagePetSharing.value));
const petSharingItems = ref([]);
const isLoadingPetSharing = ref(false);
const savingPetSharingUserId = ref(null);
watch(canManagePetSharing, allowed => { if (!allowed && activeTab.value === "pet-sharing") { activeTab.value = "users"; petSharingItems.value = []; } });
const users = ref([]);
const roles = ref([]);
const menuCatalog = ref([]);
const petCatalog = ref([...SIDEBAR_PETS]);
const globalSidebarPetVisible = ref(true);
const globalCodexQuotaVisible = ref(true);
const globalCodexQuotaRefreshMinutes = ref(3);
const globalThemeScheduleEnabled = ref(DEFAULT_THEME_SCHEDULE.enabled);
const globalThemeDarkStart = ref(DEFAULT_THEME_SCHEDULE.darkStart);
const globalThemeDarkEnd = ref(DEFAULT_THEME_SCHEDULE.darkEnd);
const isCodexQuotaEnabled = import.meta.env.DEV;
const activeTab = ref("users");
const selectedRoleKey = ref("user");
const isLoading = ref(false);
const isSaving = ref(false);
const todoSharingItems = ref([]);
const isLoadingTodoSharing = ref(false);
const savingTodoSharingUserId = ref(null);
const migrateIncompleteSelections = ref({});
const accountingSharingItems = ref([]);
const isLoadingAccountingSharing = ref(false);
const savingAccountingSharingUserId = ref(null);
const errorMessage = ref("");
const successMessage = ref("");
useAppToastSource(errorMessage, { type: "error", key: "permission-error" });
useAppToastSource(successMessage, { type: "success", key: "permission-success" });
const editingUsers = ref({});
const editingRoles = ref({});
const newUser = ref(createEmptyUser());
const newRole = ref(createEmptyRole());
const menusList = ref([]);
const editingMenus = ref({});
const isCreatingGroup = ref(false);
const newGroup = ref({ key: "", label: "", description: "", icon: "Folder" });
const availableIcons = ["Folder", "Notebook", "CloudSun", "Sparkles", "Newspaper", "BookOpen", "Bomb", "Trophy", "Wrench", "Braces", "ArrowLeftRight", "TrendingUp", "Settings", "Users", "Clock", "ShieldCheck", "Ban"];

// ===== 登录日志 / 在线用户 =====
const loginLogFilters = ref({ username: "", status: "", startDate: "", endDate: "" });
const loginLogs = ref([]);
const loginLogsTotal = ref(0);
const loginLogPage = ref(1);
const loginLogPageSize = 20;
const isLoadingLoginLogs = ref(false);
const onlineUsers = ref([]);
const onlineStats = ref({ onlineUserCount: 0, totalSessions: 0 });
const isLoadingOnlineUsers = ref(false);
const kickingUserId = ref(null);

const loginLogTotalPages = computed(() =>
  Math.max(1, Math.ceil(loginLogsTotal.value / loginLogPageSize))
);

function loginLogStatusMeta(status) {
  switch (status) {
    case "success":
      return { label: "成功", className: "bg-emerald-50 text-emerald-700" };
    case "locked":
      return { label: "锁定", className: "bg-amber-50 text-amber-700" };
    default:
      return { label: "失败", className: "bg-red-50 text-red-700" };
  }
}

function formatLogDateTime(value) {
  if (!value) {
    return "—";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

async function loadLoginLogs(options = {}) {
  isLoadingLoginLogs.value = true;
  resetMessages();

  try {
    if (options.resetPage) {
      loginLogPage.value = 1;
    }

    const result = await getLoginLogs(props.sessionToken, {
      username: loginLogFilters.value.username,
      status: loginLogFilters.value.status,
      startDate: loginLogFilters.value.startDate,
      endDate: loginLogFilters.value.endDate,
      page: loginLogPage.value,
      pageSize: loginLogPageSize
    });

    loginLogs.value = Array.isArray(result.items) ? result.items : [];
    loginLogsTotal.value = Number(result.total) || 0;
  } catch (error) {
    errorMessage.value = error.message || "登录日志加载失败。";
  } finally {
    isLoadingLoginLogs.value = false;
  }
}

function handleLoginLogReset() {
  loginLogFilters.value = { username: "", status: "", startDate: "", endDate: "" };
  void loadLoginLogs({ resetPage: true });
}

function handleLoginLogPageChange(nextPage) {
  if (nextPage < 1 || nextPage > loginLogTotalPages.value || isLoadingLoginLogs.value) {
    return;
  }

  loginLogPage.value = nextPage;
  void loadLoginLogs();
}

async function loadOnlineUsers() {
  isLoadingOnlineUsers.value = true;
  resetMessages();

  try {
    const result = await getOnlineUsers(props.sessionToken);
    onlineUsers.value = Array.isArray(result.items) ? result.items : [];
    onlineStats.value = {
      onlineUserCount: Number(result.onlineUserCount) || 0,
      totalSessions: Number(result.totalSessions) || 0
    };
  } catch (error) {
    errorMessage.value = error.message || "在线用户加载失败。";
  } finally {
    isLoadingOnlineUsers.value = false;
  }
}

async function handleKickUser(entry) {
  if (entry.userId === props.currentUser?.id) {
    return;
  }

  if (!confirm(`确认将用户 [${entry.displayName || entry.username}] 强制下线吗？其全部在线会话将立即失效。`)) {
    return;
  }

  kickingUserId.value = entry.userId;
  resetMessages();

  try {
    const result = await kickOnlineUser(props.sessionToken, entry.userId);
    successMessage.value = `用户 [${result.username}] 已强制下线，共撤销 ${result.revokedCount} 个会话。`;
    await loadOnlineUsers();
  } catch (error) {
    errorMessage.value = error.message || "强制下线失败。";
  } finally {
    kickingUserId.value = null;
  }
}

watch(activeTab, (tab) => {
  if (tab === "login-logs" && !isLoadingLoginLogs.value) {
    void loadLoginLogs({ resetPage: true });
  } else if (tab === "online-users" && !isLoadingOnlineUsers.value) {
    void loadOnlineUsers();
  } else if (tab === "todo-sharing" && !isLoadingTodoSharing.value) {
    void loadTodoSharing();
  } else if (tab === "pet-sharing" && !isLoadingPetSharing.value) {
    void loadPetSharing();
  } else if (tab === "accounting-sharing" && !isLoadingAccountingSharing.value) {
    void loadAccountingSharing();
  }
});
// ===== 登录日志 / 在线用户 END =====

const emit = defineEmits(["refresh-menus", "refresh-user"]);

const groupMenus = computed(() => {
  return menusList.value.filter(m => m.type === 'group');
});

function getMenuType(key) {
  const item = menusList.value.find(item => item.key === key);
  return item?.type || 'page';
}

function getMenuTypeLabel(key) {
  const type = getMenuType(key);
  switch (type) {
    case 'group': return '侧边栏分组';
    case 'action': return '操作/按钮';
    default: return '功能页面';
  }
}

function isSystemMenu(key) {
  const systemKeys = ["home", "holiday-override-edit", "games", "games-leaderboard", "daily", "doc-schedule", "weather", "food-wheel", "ai-news", "dev-guide", "tools", "formatter", "conversion", "market", "stock", "system", "users"];
  return systemKeys.includes(key);
}

async function handleCreateGroup() {
  isSaving.value = true;
  resetMessages();
  try {
    const key = newGroup.value.key.trim();
    const label = newGroup.value.label.trim();
    const description = newGroup.value.description.trim();
    const icon = newGroup.value.icon;

    if (!key || !/^[A-Za-z0-9_-]{2,64}$/.test(key)) {
      throw new Error("分组标识格式不正确，需为 2-64 位字母、数字、下划线或短横线。");
    }
    if (!label) {
      throw new Error("分组显示名称不能为空。");
    }

    const res = await createMenu(props.sessionToken, {
      key,
      label,
      description,
      type: "group",
      icon,
      visibleInSidebar: true,
      sortOrder: (menusList.value.length + 1) * 10
    });

    menusList.value.push(res.item);
    editingMenus.value[res.item.key] = {
      label: res.item.label,
      description: res.item.description,
      parentKey: res.item.parentKey || "",
      icon: res.item.icon || "",
      visibleInSidebar: res.item.visibleInSidebar !== 0 && res.item.visibleInSidebar !== false
    };

    newGroup.value = { key: "", label: "", description: "", icon: "Folder" };
    isCreatingGroup.value = false;
    successMessage.value = `侧边栏分组 [${label}] 新建成功。`;
    emit("refresh-menus");
    await loadAll();
  } catch (error) {
    errorMessage.value = error.message || "新建分组失败。";
  } finally {
    isSaving.value = false;
  }
}

async function handleSaveMenu(menu) {
  isSaving.value = true;
  resetMessages();
  try {
    const updates = editingMenus.value[menu.key];
    const res = await updateMenu(props.sessionToken, menu.key, {
      label: updates.label,
      description: updates.description,
      parentKey: updates.parentKey || null,
      icon: updates.icon,
      visibleInSidebar: updates.visibleInSidebar
    });
    const index = menusList.value.findIndex(item => item.key === menu.key);
    if (index >= 0) {
      menusList.value.splice(index, 1, res.item);
    }
    successMessage.value = `菜单 [${menu.key}] 保存成功。`;
    emit("refresh-menus");
    await loadAll();
  } catch (error) {
    errorMessage.value = error.message || "保存菜单失败。";
  } finally {
    isSaving.value = false;
  }
}

function isFixedMenuStructure(key) {
  return ["games", "games-leaderboard"].includes(key);
}

async function handleDeleteMenu(menu) {
  if (!confirm(`确认删除自定义分组 [${menu.label}] 吗？删除后，该分组下的所有菜单项将自动移至一级菜单。`)) {
    return;
  }
  isSaving.value = true;
  resetMessages();
  try {
    await deleteMenu(props.sessionToken, menu.key);
    menusList.value = menusList.value.filter(item => item.key !== menu.key);
    
    menusList.value.forEach(item => {
      if (item.parentKey === menu.key) {
        item.parentKey = null;
        if (editingMenus.value[item.key]) {
          editingMenus.value[item.key].parentKey = "";
        }
      }
    });

    successMessage.value = `分组 [${menu.label}] 已成功删除。`;
    emit("refresh-menus");
    await loadAll();
  } catch (error) {
    errorMessage.value = error.message || "删除分组失败。";
  } finally {
    isSaving.value = false;
  }
}
const expandedPermissionKeys = ref(new Set());
const draggingPermissionKey = ref("");
const dragOverPermissionKey = ref("");

const activeUsers = computed(() => users.value.filter((user) => user.status === "active").length);
const activeRoles = computed(() => roles.value.filter((role) => role.status === "active").length);
const assignableRoles = computed(() => roles.value.filter((role) => role.key !== "super_admin" && role.status === "active"));
const selectedRole = computed(() => roles.value.find((role) => role.key === selectedRoleKey.value) ?? null);
const selectedRoleForm = computed(() => editingRoles.value[selectedRoleKey.value] ?? null);
const normalizedMenuCatalog = computed(() => {
  return menuCatalog.value.map((item) => ({
    ...item,
    parentKey: item.parentKey || undefined,
    type: item.type || (item.path ? "page" : "group"),
    visibleInSidebar: item.visibleInSidebar !== 0 && item.visibleInSidebar !== false
  }));
});
const menuByKey = computed(() => {
  return new Map(normalizedMenuCatalog.value.map((item) => [item.key, item]));
});
const menuCatalogOrder = computed(() => {
  return new Map(normalizedMenuCatalog.value.map((item, index) => [item.key, index]));
});
const selectedMenuKeySet = computed(() => {
  const keys = selectedRoleForm.value?.menuKeys;
  return new Set(Array.isArray(keys) ? keys : []);
});

function isMovableMenuPage(item) {
  return item && item.type === "page" && !["home", "games"].includes(item.key);
}

function normalizeRoleMenuLayout(menuLayout = []) {
  const inputByKey = new Map(
    (Array.isArray(menuLayout) ? menuLayout : []).map((entry) => [entry?.key, entry])
  );
  return normalizedMenuCatalog.value.map((item, index) => {
    const input = inputByKey.get(item.key);
    const requestedParent = input?.parentKey ? menuByKey.value.get(input.parentKey) : null;
    let parentKey = item.parentKey || null;
    if (item.type === "group" || item.key === "home") {
      parentKey = null;
    } else if (item.type === "action") {
      parentKey = item.parentKey || null;
    } else if (requestedParent?.type === "group") {
      parentKey = requestedParent.key;
    }
    return {
      key: item.key,
      parentKey,
      sortOrder: Number.isFinite(Number(input?.sortOrder)) ? Number(input.sortOrder) : index * 10
    };
  });
}

function buildRoleParentMap(menuLayout = selectedRoleForm.value?.menuLayout || []) {
  const parentMap = new Map();
  normalizeRoleMenuLayout(menuLayout).forEach((entry) => {
    parentMap.set(entry.key, entry.parentKey || undefined);
  });
  return parentMap;
}

function getParentKeyForMenu(item, parentMap) {
  return parentMap.has(item.key) ? parentMap.get(item.key) : (item.parentKey || undefined);
}

function getMenuChildren(parentKey = undefined, orderKeys = selectedRoleForm.value?.menuKeys || [], menuLayout = selectedRoleForm.value?.menuLayout || []) {
  const parentMap = buildRoleParentMap(menuLayout);
  return normalizedMenuCatalog.value.filter((item) => getParentKeyForMenu(item, parentMap) === parentKey);
}

function getOrderedMenuChildren(parentKey = undefined, orderKeys = selectedRoleForm.value?.menuKeys || [], menuLayout = selectedRoleForm.value?.menuLayout || []) {
  const orderMap = new Map(orderKeys.map((key, index) => [key, index]));
  const layoutOrderMap = new Map(
    normalizeRoleMenuLayout(menuLayout).map((entry) => [entry.key, entry.sortOrder])
  );
  return getMenuChildren(parentKey, orderKeys, menuLayout).sort((left, right) => {
    const leftOrder = orderMap.has(left.key) ? orderMap.get(left.key) : (layoutOrderMap.get(left.key) ?? Number.MAX_SAFE_INTEGER);
    const rightOrder = orderMap.has(right.key) ? orderMap.get(right.key) : (layoutOrderMap.get(right.key) ?? Number.MAX_SAFE_INTEGER);
    if (leftOrder !== rightOrder) {
      return leftOrder - rightOrder;
    }
    return menuCatalogOrder.value.get(left.key) - menuCatalogOrder.value.get(right.key);
  });
}

function getMenuAncestorKeys(menuKey, orderKeys = selectedRoleForm.value?.menuKeys || [], menuLayout = selectedRoleForm.value?.menuLayout || []) {
  const ancestors = [];
  const parentMap = buildRoleParentMap(menuLayout);
  let current = menuByKey.value.get(menuKey);
  let parentKey = current ? getParentKeyForMenu(current, parentMap) : "";

  while (parentKey) {
    ancestors.unshift(parentKey);
    current = menuByKey.value.get(parentKey);
    parentKey = current ? getParentKeyForMenu(current, parentMap) : "";
  }

  return ancestors;
}

function getMenuDescendantKeys(menuKey, includeSelf = false, orderKeys = selectedRoleForm.value?.menuKeys || [], menuLayout = selectedRoleForm.value?.menuLayout || []) {
  const result = includeSelf ? [menuKey] : [];
  const children = getMenuChildren(menuKey, orderKeys, menuLayout);

  children.forEach((child) => {
    result.push(child.key);
    result.push(...getMenuDescendantKeys(child.key, false, orderKeys, menuLayout));
  });

  return result;
}

function hasSelectedDescendant(menuKey, selectedSet, orderKeys = selectedRoleForm.value?.menuKeys || [], menuLayout = selectedRoleForm.value?.menuLayout || []) {
  return getMenuDescendantKeys(menuKey, false, orderKeys, menuLayout).some((key) => selectedSet.has(key));
}

function buildCompleteMenuKeySet(keys, menuLayout = selectedRoleForm.value?.menuLayout || []) {
  const orderKeys = Array.isArray(keys) ? keys : [];
  const selectedSet = new Set();

  orderKeys.forEach((key) => {
    if (!menuByKey.value.has(key)) {
      return;
    }

    getMenuAncestorKeys(key, orderKeys, menuLayout).forEach((ancestorKey) => selectedSet.add(ancestorKey));
    selectedSet.add(key);
  });

  selectedSet.add("home");

  normalizedMenuCatalog.value.forEach((item) => {
    if (item.type === "group" && selectedSet.has(item.key)) {
      const descendants = getMenuDescendantKeys(item.key, false, orderKeys, menuLayout);
      if (descendants.length > 0 && !descendants.some((key) => selectedSet.has(key))) {
        selectedSet.delete(item.key);
      }
    }
  });

  return selectedSet;
}

function flattenMenuKeysFromTree(selectedSet, orderKeys = [], menuLayout = selectedRoleForm.value?.menuLayout || []) {
  const result = [];

  function visit(parentKey = undefined) {
    getOrderedMenuChildren(parentKey, orderKeys, menuLayout).forEach((item) => {
      if (!selectedSet.has(item.key)) {
        return;
      }

      result.push(item.key);
      visit(item.key);
    });
  }

  visit();
  return result;
}

function normalizeRoleMenuKeys(menuKeys, menuLayout = selectedRoleForm.value?.menuLayout || []) {
  const selectedSet = buildCompleteMenuKeySet(menuKeys, menuLayout);
  return flattenMenuKeysFromTree(selectedSet, menuKeys, menuLayout);
}

function expandAllPermissionGroups() {
  const expandableKeys = normalizedMenuCatalog.value
    .filter((item) => getMenuChildren(item.key, selectedRoleForm.value?.menuKeys || [], selectedRoleForm.value?.menuLayout || []).length > 0)
    .map((item) => item.key);
  expandedPermissionKeys.value = new Set(expandableKeys);
}

function createEmptyUser() {
  return {
    username: "",
    displayName: "",
    password: "",
    role: "user",
    status: "active"
  };
}

function createEmptyRole() {
  return {
    key: "",
    name: "",
    description: "",
    status: "active",
    showSidebarPet: true,
    sidebarPetIds: [...SIDEBAR_PET_IDS]
  };
}

function toEditUserForm(user) {
  return {
    displayName: user.displayName || user.username,
    role: user.role,
    status: user.status,
    password: ""
  };
}

function toEditRoleForm(role) {
  const sidebarPetIds = normalizeSidebarPetIds(
    role.sidebarPetIds,
    role.showSidebarPet === false ? [] : LEGACY_SIDEBAR_PET_IDS
  );
  const menuLayout = normalizeRoleMenuLayout(role.menuLayout);
  return {
    name: role.name || role.key,
    description: role.description || "",
    status: role.status,
    showSidebarPet: sidebarPetIds.length > 0,
    sidebarPetIds,
    menuKeys: normalizeRoleMenuKeys(Array.isArray(role.menuKeys) ? [...role.menuKeys] : ["home"], menuLayout),
    menuLayout
  };
}

function roleName(roleKey) {
  return roles.value.find((role) => role.key === roleKey)?.name || roleKey;
}

function userRoleOptions(user) {
  if (user.username === "MAMA") {
    return roles.value.filter((role) => role.key === "super_admin");
  }

  return roles.value.filter((role) => {
    return role.key !== "super_admin" && (role.status === "active" || role.key === user.role);
  });
}

function resetMessages() {
  errorMessage.value = "";
  successMessage.value = "";
}

async function loadPetSharing() {
  if (!canManagePetSharing.value) return;
  isLoadingPetSharing.value = true;
  resetMessages();
  try { const result = await listPetSharing(props.sessionToken); petSharingItems.value = Array.isArray(result.items) ? result.items : []; }
  catch (error) { errorMessage.value = error.message || "宠物共享配置加载失败。"; }
  finally { isLoadingPetSharing.value = false; }
}
async function handlePetSharingChange(item) {
  if (savingPetSharingUserId.value !== null || !canManagePetSharing.value) return;
  if (item.shared && !confirm(`确认取消 ${item.displayName || item.username} 的共同宠物照料权限吗？共同宠物和照料记录会保留，成员将回到原个人小屋。`)) return;
  savingPetSharingUserId.value = item.userId;
  resetMessages();
  try {
    const result = await updatePetSharing(props.sessionToken, item.userId, { enabled: !item.shared, expectedMembershipVersion: item.membershipVersion });
    Object.assign(item, result.item);
    successMessage.value = item.shared ? `${item.displayName || item.username} 已加入共同小屋，原个人宠物仍保留。` : `${item.displayName || item.username} 已退出共享，共同宠物和照料记录仍保留。`;
  } catch (error) {
    if (error.data?.code === "sharing_version_conflict") await loadPetSharing();
    errorMessage.value = error.message || "宠物共享配置保存失败。";
  } finally { savingPetSharingUserId.value = null; }
}
async function loadTodoSharing() {
  isLoadingTodoSharing.value = true;
  resetMessages();
  try {
    const result = await listPersonalTodoSharing(props.sessionToken);
    todoSharingItems.value = Array.isArray(result.items) ? result.items : [];
    migrateIncompleteSelections.value = Object.fromEntries(
      todoSharingItems.value.map((item) => [item.userId, false])
    );
  } catch (error) {
    errorMessage.value = error.message || "待办共享配置加载失败。";
  } finally {
    isLoadingTodoSharing.value = false;
  }
}

async function handleTodoSharingChange(item, enabled) {
  if (savingTodoSharingUserId.value !== null) return;
  if (!enabled && !confirm(`确认取消 ${item.displayName || item.username} 的共同待办权限吗？共享板中的记录会继续保留。`)) {
    return;
  }
  savingTodoSharingUserId.value = item.userId;
  resetMessages();
  try {
    const migrateIncomplete = enabled && migrateIncompleteSelections.value[item.userId] === true;
    const result = await updatePersonalTodoSharing(props.sessionToken, item.userId, {
      enabled,
      migrateIncomplete
    });
    item.shared = result.item.shared;
    if (result.item.migratedCount > 0) {
      item.incompletePersonalTodoCount = Math.max(0, item.incompletePersonalTodoCount - result.item.migratedCount);
    }
    migrateIncompleteSelections.value[item.userId] = false;
    successMessage.value = enabled
      ? `${item.displayName || item.username} 已加入共同待办${result.item.migratedCount ? `，并迁入 ${result.item.migratedCount} 项未完成待办` : ""}。`
      : `${item.displayName || item.username} 已退出共同待办，共享数据未删除。`;
  } catch (error) {
    errorMessage.value = error.message || "待办共享配置保存失败。";
  } finally {
    savingTodoSharingUserId.value = null;
  }
}

async function loadAccountingSharing() {
  isLoadingAccountingSharing.value = true;
  resetMessages();
  try {
    const result = await listAccountingSharing(props.sessionToken);
    accountingSharingItems.value = Array.isArray(result.items) ? result.items : [];
  } catch (error) {
    errorMessage.value = error.message || "记账共享配置加载失败。";
  } finally {
    isLoadingAccountingSharing.value = false;
  }
}

async function handleAccountingSharingChange(item, enabled) {
  if (savingAccountingSharingUserId.value !== null) return;
  if (!enabled && !confirm(`确认取消 ${item.displayName || item.username} 的共同账本权限吗？共同账本中的记录会继续保留。`)) {
    return;
  }
  savingAccountingSharingUserId.value = item.userId;
  resetMessages();
  try {
    const result = await updateAccountingSharing(props.sessionToken, item.userId, { enabled });
    item.shared = result.item.shared;
    successMessage.value = enabled
      ? `${item.displayName || item.username} 已加入共同账本，其原个人账本保持不变。`
      : `${item.displayName || item.username} 已退出共同账本，共同数据未删除。`;
  } catch (error) {
    errorMessage.value = error.message || "记账共享配置保存失败。";
  } finally {
    savingAccountingSharingUserId.value = null;
  }
}

function syncRoleItem(role) {
  const index = roles.value.findIndex((item) => item.key === role.key);
  if (index >= 0) {
    roles.value.splice(index, 1, role);
  } else {
    roles.value.push(role);
  }
  editingRoles.value[role.key] = toEditRoleForm(role);
}

async function loadAll() {
  isLoading.value = true;
  resetMessages();

  try {
    const [usersResult, rolesResult, menusResult] = await Promise.all([
      listUsers(props.sessionToken),
      listRoles(props.sessionToken),
      listMenus(props.sessionToken)
    ]);
    users.value = Array.isArray(usersResult.items) ? usersResult.items : [];
    roles.value = Array.isArray(rolesResult.items) ? rolesResult.items : [];
    menuCatalog.value = Array.isArray(rolesResult.menuCatalog) ? rolesResult.menuCatalog : [];
    petCatalog.value = Array.isArray(rolesResult.petCatalog) && rolesResult.petCatalog.length > 0
      ? rolesResult.petCatalog
      : [...SIDEBAR_PETS];
    globalSidebarPetVisible.value = rolesResult.globalSidebarPetVisible !== false;
    globalCodexQuotaVisible.value = rolesResult.globalCodexQuotaVisible !== false;
    globalCodexQuotaRefreshMinutes.value = Number.isInteger(rolesResult.globalCodexQuotaRefreshMinutes)
      ? rolesResult.globalCodexQuotaRefreshMinutes
      : 3;
    const loadedThemeSchedule = rolesResult.globalThemeSchedule || DEFAULT_THEME_SCHEDULE;
    globalThemeScheduleEnabled.value = loadedThemeSchedule.enabled === true;
    globalThemeDarkStart.value = loadedThemeSchedule.darkStart || DEFAULT_THEME_SCHEDULE.darkStart;
    globalThemeDarkEnd.value = loadedThemeSchedule.darkEnd || DEFAULT_THEME_SCHEDULE.darkEnd;
    menusList.value = Array.isArray(menusResult) ? menusResult : [];

    editingUsers.value = Object.fromEntries(users.value.map((user) => [user.id, toEditUserForm(user)]));
    editingRoles.value = Object.fromEntries(roles.value.map((role) => [role.key, toEditRoleForm(role)]));
    editingMenus.value = Object.fromEntries(menusList.value.map((menu) => [menu.key, { label: menu.label, description: menu.description, parentKey: menu.parentKey || "", icon: menu.icon || "", visibleInSidebar: menu.visibleInSidebar !== 0 && menu.visibleInSidebar !== false }]));

    if (!roles.value.some((role) => role.key === selectedRoleKey.value)) {
      selectedRoleKey.value = roles.value.find((role) => role.key === "user")?.key || roles.value[0]?.key || "";
    }
    expandAllPermissionGroups();
  } catch (error) {
    errorMessage.value = error.message || "权限数据加载失败。";
  } finally {
    isLoading.value = false;
  }
}

async function refreshCurrentData() {
  await loadAll();
  if (activeTab.value === "todo-sharing") await loadTodoSharing();
  if (activeTab.value === "pet-sharing") await loadPetSharing();
  if (activeTab.value === "accounting-sharing") await loadAccountingSharing();
}

async function handleSaveGlobalSidebarPetSetting() {
  isSaving.value = true;
  resetMessages();

  try {
    const result = await updateSidebarPetSettings(
      props.sessionToken,
      globalSidebarPetVisible.value
    );
    globalSidebarPetVisible.value = result.showSidebarPet === true;
    emit("refresh-user");
    successMessage.value = globalSidebarPetVisible.value
      ? "左下角宠物已全局显示，各角色仍按各自宠物权限展示。"
      : "左下角宠物已全局隐藏，所有用户当前都不会看到宠物。";
  } catch (error) {
    errorMessage.value = error.message || "全局宠物显示设置保存失败。";
  } finally {
    isSaving.value = false;
  }
}

async function handleSaveGlobalCodexQuotaSetting() {
  isSaving.value = true;
  resetMessages();

  try {
    const refreshMinutes = Number(globalCodexQuotaRefreshMinutes.value);
    if (!Number.isInteger(refreshMinutes) || refreshMinutes < 1 || refreshMinutes > 60) {
      throw new Error("自动刷新频率必须为 1–60 分钟的整数。");
    }

    const result = await updateCodexQuotaSettings(
      props.sessionToken,
      globalCodexQuotaVisible.value,
      refreshMinutes
    );
    globalCodexQuotaVisible.value = result.showCodexQuota === true;
    globalCodexQuotaRefreshMinutes.value = result.refreshMinutes;
    emit("refresh-user");
    successMessage.value = `Codex 剩余额度设置已保存：${globalCodexQuotaVisible.value ? "全局显示" : "全局隐藏"}，每 ${result.refreshMinutes} 分钟自动刷新。`;
  } catch (error) {
    errorMessage.value = error.message || "Codex 剩余额度设置保存失败。";
  } finally {
    isSaving.value = false;
  }
}

async function handleSaveGlobalThemeSetting() {
  isSaving.value = true;
  resetMessages();

  try {
    if (!globalThemeDarkStart.value || !globalThemeDarkEnd.value) {
      throw new Error("请完整设置进入黑暗模式和恢复日间模式的时间。");
    }
    if (globalThemeDarkStart.value === globalThemeDarkEnd.value) {
      throw new Error("进入黑暗模式和恢复日间模式的时间不能相同。");
    }

    const result = await updateThemeSettings(props.sessionToken, {
      enabled: globalThemeScheduleEnabled.value,
      darkStart: globalThemeDarkStart.value,
      darkEnd: globalThemeDarkEnd.value
    });
    globalThemeScheduleEnabled.value = result.enabled === true;
    globalThemeDarkStart.value = result.darkStart;
    globalThemeDarkEnd.value = result.darkEnd;
    setThemeSchedule(result);
    successMessage.value = result.enabled
      ? `自动主题切换已启用：${result.darkStart} 进入黑暗模式，${result.darkEnd} 恢复日间模式。`
      : "自动主题切换已关闭，用户的自动模式将使用日间主题。";
  } catch (error) {
    errorMessage.value = error.message || "全局自动主题设置保存失败。";
  } finally {
    isSaving.value = false;
  }
}

async function handleCreateUser() {
  isSaving.value = true;
  resetMessages();

  try {
    const result = await createUser(props.sessionToken, newUser.value);
    users.value.push(result.item);
    editingUsers.value[result.item.id] = toEditUserForm(result.item);
    newUser.value = createEmptyUser();
    successMessage.value = "用户已创建。";
  } catch (error) {
    errorMessage.value = error.message || "用户创建失败。";
  } finally {
    isSaving.value = false;
  }
}

async function handleSaveUser(user) {
  isSaving.value = true;
  resetMessages();

  try {
    const form = editingUsers.value[user.id];
    const payload = {
      displayName: form.displayName,
      role: form.role,
      status: form.status
    };

    if (form.password) {
      payload.password = form.password;
    }

    const result = await updateUser(props.sessionToken, user.id, payload);
    const index = users.value.findIndex((item) => item.id === user.id);
    if (index >= 0) {
      users.value.splice(index, 1, result.item);
    }
    editingUsers.value[result.item.id] = toEditUserForm(result.item);
    successMessage.value = "用户信息已更新。";
  } catch (error) {
    errorMessage.value = error.message || "用户更新失败。";
  } finally {
    isSaving.value = false;
  }
}

async function handleDisableUser(user) {
  if (user.username === "MAMA") {
    return;
  }

  isSaving.value = true;
  resetMessages();

  try {
    const result = await disableUser(props.sessionToken, user.id);
    const index = users.value.findIndex((item) => item.id === user.id);
    if (index >= 0) {
      users.value.splice(index, 1, result.item);
    }
    editingUsers.value[result.item.id] = toEditUserForm(result.item);
    successMessage.value = "用户已停用。";
  } catch (error) {
    errorMessage.value = error.message || "用户停用失败。";
  } finally {
    isSaving.value = false;
  }
}

async function handleCreateRole() {
  isSaving.value = true;
  resetMessages();

  try {
    const result = await createRole(props.sessionToken, newRole.value);
    syncRoleItem(result.item);
    selectedRoleKey.value = result.item.key;
    activeTab.value = "menus";
    newRole.value = createEmptyRole();
    successMessage.value = "角色已创建，可继续配置菜单权限。";
  } catch (error) {
    errorMessage.value = error.message || "角色创建失败。";
  } finally {
    isSaving.value = false;
  }
}

async function handleSaveRole(role) {
  isSaving.value = true;
  resetMessages();

  try {
    const form = editingRoles.value[role.key];
    const result = await updateRole(props.sessionToken, role.key, {
      name: form.name,
      description: form.description,
      status: form.status,
      showSidebarPet: form.sidebarPetIds.length > 0,
      sidebarPetIds: normalizeSidebarPetIds(form.sidebarPetIds, []),
      menuKeys: normalizeRoleMenuKeys(form.menuKeys, form.menuLayout),
      menuLayout: form.menuLayout
    });
    syncRoleItem(result.item);
    emit("refresh-user");
    successMessage.value = "角色信息已更新。";
  } catch (error) {
    errorMessage.value = error.message || "角色更新失败。";
  } finally {
    isSaving.value = false;
  }
}

async function handleDisableRole(role) {
  if (role.isSystem) {
    return;
  }

  isSaving.value = true;
  resetMessages();

  try {
    const result = await disableRole(props.sessionToken, role.key);
    syncRoleItem(result.item);
    successMessage.value = "角色已停用。";
  } catch (error) {
    errorMessage.value = error.message || "角色停用失败。";
  } finally {
    isSaving.value = false;
  }
}

async function handleSaveMenuPermissions() {
  if (!selectedRole.value || !selectedRoleForm.value) {
    return;
  }

  isSaving.value = true;
  resetMessages();

  try {
    const result = await updateRoleMenuPermissions(
      props.sessionToken,
      selectedRole.value.key,
      normalizeRoleMenuKeys(selectedRoleForm.value.menuKeys, selectedRoleForm.value.menuLayout),
      selectedRoleForm.value.menuLayout
    );
    syncRoleItem(result.item);
    emit("refresh-user");
    successMessage.value = "菜单权限已更新，当前会话正在同步刷新。";
  } catch (error) {
    errorMessage.value = error.message || "菜单权限保存失败。";
  } finally {
    isSaving.value = false;
  }
}

function isMenuMixed(menuKey, selectedSet) {
  const descendantKeys = getMenuDescendantKeys(
    menuKey,
    false,
    selectedRoleForm.value?.menuKeys || [],
    selectedRoleForm.value?.menuLayout || []
  );
  if (descendantKeys.length === 0) {
    return false;
  }

  const selectedCount = descendantKeys.filter((key) => selectedSet.has(key)).length;
  return selectedCount > 0 && selectedCount < descendantKeys.length;
}

function selectedSubtreeKeys(menuKey, selectedSet, orderKeys = selectedRoleForm.value?.menuKeys || [], menuLayout = selectedRoleForm.value?.menuLayout || []) {
  const subtreeSet = new Set(getMenuDescendantKeys(menuKey, true, orderKeys, menuLayout));
  return orderKeys.filter((key) => subtreeSet.has(key) && selectedSet.has(key));
}

function getMoveSiblings(menuKey, selectedSet, orderKeys, menuLayout) {
  const item = menuByKey.value.get(menuKey);
  if (!item) return [];

  const parentKey = getParentKeyForMenu(item, buildRoleParentMap(menuLayout));
  return getOrderedMenuChildren(parentKey, orderKeys, menuLayout).filter((child) => selectedSet.has(child.key));
}

function canDropPermissionNode(sourceKey, targetKey) {
  const form = selectedRoleForm.value;
  const source = menuByKey.value.get(sourceKey);
  const target = menuByKey.value.get(targetKey);
  if (!form || !source || !target || sourceKey === targetKey || sourceKey === "home" || targetKey === "home") {
    return false;
  }

  const rawKeysSet = new Set(form.menuKeys);
  if (!rawKeysSet.has(sourceKey) || (target.type !== "group" && !rawKeysSet.has(targetKey))) {
    return false;
  }

  if (source.parentKey === "home" || target.parentKey === "home") {
    return false;
  }

  const sourceDescendantKeys = new Set(getMenuDescendantKeys(sourceKey, false, form.menuKeys, form.menuLayout));
  if (sourceDescendantKeys.has(targetKey)) {
    return false;
  }

  if (source.type === "group") {
    return target.type === "group";
  }

  return isMovableMenuPage(source) && (target.type === "group" || isMovableMenuPage(target));
}

function buildPermissionTree(parentKey = undefined) {
  const form = selectedRoleForm.value;
  const orderKeys = form?.menuKeys || [];
  const selectedSet = selectedMenuKeySet.value;

  return getOrderedMenuChildren(parentKey, orderKeys, form?.menuLayout || []).map((item) => {
    const children = buildPermissionTree(item.key);
    const siblings = getMoveSiblings(item.key, selectedSet, orderKeys, form?.menuLayout || []);
    const siblingIndex = siblings.findIndex((sibling) => sibling.key === item.key);
    const canMove = selectedSet.has(item.key) && item.key !== "home";

    return {
      ...item,
      children,
      checked: selectedSet.has(item.key),
      mixed: isMenuMixed(item.key, selectedSet),
      expanded: expandedPermissionKeys.value.has(item.key),
      disabled: selectedRole.value?.key === "super_admin" || item.key === "home",
      canMoveUp: canMove && siblingIndex > 0,
      canMoveDown: canMove && siblingIndex >= 0 && siblingIndex < siblings.length - 1,
      draggable: canMove && (item.type === "group" || isMovableMenuPage(item)),
      canDrop: canDropPermissionNode(draggingPermissionKey.value, item.key),
      isDragging: draggingPermissionKey.value === item.key,
      isDragTarget: dragOverPermissionKey.value === item.key && canDropPermissionNode(draggingPermissionKey.value, item.key)
    };
  });
}

const permissionTree = computed(() => buildPermissionTree());

function togglePermissionExpanded(menuKey) {
  const next = new Set(expandedPermissionKeys.value);
  if (next.has(menuKey)) {
    next.delete(menuKey);
  } else {
    next.add(menuKey);
  }
  expandedPermissionKeys.value = next;
}

function togglePermissionNode(menuKey) {
  if (!selectedRoleForm.value || selectedRole.value?.key === "super_admin" || menuKey === "home") {
    return;
  }

  const orderKeys = selectedRoleForm.value.menuKeys;
  const currentSet = buildCompleteMenuKeySet(selectedRoleForm.value.menuKeys, selectedRoleForm.value.menuLayout);
  const shouldSelect = !currentSet.has(menuKey) || isMenuMixed(menuKey, currentSet);

  if (shouldSelect) {
    const ancestorKeys = getMenuAncestorKeys(menuKey, orderKeys, selectedRoleForm.value.menuLayout);
    ancestorKeys.forEach((key) => currentSet.add(key));
    currentSet.add(menuKey);
    if (menuByKey.value.get(menuKey)?.type === "group") {
      getMenuDescendantKeys(menuKey, false, orderKeys, selectedRoleForm.value.menuLayout).forEach((key) => currentSet.add(key));
    }
    expandedPermissionKeys.value = new Set([...expandedPermissionKeys.value, ...ancestorKeys, menuKey]);
  } else {
    getMenuDescendantKeys(menuKey, true, orderKeys, selectedRoleForm.value.menuLayout).forEach((key) => {
      if (key !== "home") {
        currentSet.delete(key);
      }
    });

    [...currentSet].forEach((key) => {
      const item = menuByKey.value.get(key);
      if (item?.type === "group" && key !== "home" && !hasSelectedDescendant(key, currentSet, orderKeys, selectedRoleForm.value.menuLayout)) {
        currentSet.delete(key);
      }
    });
  }

  selectedRoleForm.value.menuKeys = flattenMenuKeysFromTree(currentSet, selectedRoleForm.value.menuKeys, selectedRoleForm.value.menuLayout);
}

function movePermissionNode(menuKey, direction) {
  const form = selectedRoleForm.value;
  if (!form || menuKey === "home") {
    return;
  }

  const selectedSet = buildCompleteMenuKeySet(form.menuKeys, form.menuLayout);
  if (!selectedSet.has(menuKey)) {
    return;
  }

  const siblings = getMoveSiblings(menuKey, selectedSet, form.menuKeys, form.menuLayout);
  const currentIndex = siblings.findIndex((item) => item.key === menuKey);
  const target = siblings[currentIndex + direction];
  if (!target) {
    return;
  }

  const movingBlock = selectedSubtreeKeys(menuKey, selectedSet, form.menuKeys, form.menuLayout);
  const targetBlock = selectedSubtreeKeys(target.key, selectedSet, form.menuKeys, form.menuLayout);
  const movingSet = new Set(movingBlock);
  const nextKeys = form.menuKeys.filter((key) => !movingSet.has(key));
  const targetIndex = nextKeys.findIndex((key) => key === target.key);
  if (targetIndex < 0) {
    return;
  }

  const insertIndex = direction < 0
    ? targetIndex
    : targetIndex + targetBlock.filter((key) => nextKeys.includes(key)).length;

  nextKeys.splice(insertIndex, 0, ...movingBlock);
  form.menuKeys = normalizeRoleMenuKeys(nextKeys, form.menuLayout);
}

function movePermissionNodeToTarget(sourceKey, targetKey) {
  const form = selectedRoleForm.value;
  if (!form || !canDropPermissionNode(sourceKey, targetKey)) {
    return;
  }

  const source = menuByKey.value.get(sourceKey);
  const target = menuByKey.value.get(targetKey);
  const selectedSet = buildCompleteMenuKeySet(form.menuKeys, form.menuLayout);
  if (target.type === "group" && !selectedSet.has(targetKey)) {
    selectedSet.add(targetKey);
    form.menuKeys = flattenMenuKeysFromTree(selectedSet, form.menuKeys, form.menuLayout);
  }
  const movingBlock = selectedSubtreeKeys(sourceKey, selectedSet, form.menuKeys, form.menuLayout);
  if (movingBlock.length === 0) {
    return;
  }

  if (source.type !== "group") {
    const parentMap = buildRoleParentMap(form.menuLayout);
    const nextParentKey = target.type === "group"
      ? target.key
      : getParentKeyForMenu(target, parentMap);
    const layoutEntry = form.menuLayout.find((entry) => entry.key === sourceKey);
    if (layoutEntry) {
      layoutEntry.parentKey = nextParentKey || null;
    } else {
      form.menuLayout.push({ key: sourceKey, parentKey: nextParentKey || null, sortOrder: 9999 });
    }
  }

  const movingSet = new Set(movingBlock);
  const nextKeys = form.menuKeys.filter((key) => !movingSet.has(key));
  const targetIndex = nextKeys.findIndex((key) => key === targetKey);
  if (targetIndex < 0) {
    return;
  }

  let insertIndex = targetIndex;
  if (target.type === "group" && source.type !== "group") {
    const targetBlock = selectedSubtreeKeys(targetKey, selectedSet, nextKeys, form.menuLayout);
    insertIndex = targetIndex + Math.max(targetBlock.filter((key) => nextKeys.includes(key)).length, 1);
  } else {
    const sourceFlatIndex = form.menuKeys.findIndex((key) => key === sourceKey);
    const targetFlatIndex = form.menuKeys.findIndex((key) => key === targetKey);
    const targetBlock = selectedSubtreeKeys(targetKey, selectedSet, form.menuKeys, form.menuLayout);
    insertIndex = sourceFlatIndex < targetFlatIndex
      ? targetIndex + targetBlock.filter((key) => nextKeys.includes(key)).length
      : targetIndex;
  }

  nextKeys.splice(insertIndex, 0, ...movingBlock);
  form.menuKeys = normalizeRoleMenuKeys(nextKeys, form.menuLayout);
  const selectedOrder = new Map(form.menuKeys.map((key, index) => [key, index * 10]));
  form.menuLayout.forEach((entry) => {
    if (selectedOrder.has(entry.key)) entry.sortOrder = selectedOrder.get(entry.key);
  });
}

function handlePermissionDragStart(menuKey) {
  draggingPermissionKey.value = menuKey;
  dragOverPermissionKey.value = "";
}

function handlePermissionDragOver(menuKey) {
  if (!draggingPermissionKey.value || draggingPermissionKey.value === menuKey) {
    dragOverPermissionKey.value = "";
    return;
  }

  dragOverPermissionKey.value = canDropPermissionNode(draggingPermissionKey.value, menuKey) ? menuKey : "";
}

function handlePermissionDrop(targetKey) {
  if (draggingPermissionKey.value) {
    movePermissionNodeToTarget(draggingPermissionKey.value, targetKey);
  }
  handlePermissionDragEnd();
}

function handlePermissionDragEnd() {
  draggingPermissionKey.value = "";
  dragOverPermissionKey.value = "";
}

onMounted(() => {
  void loadAll();
});
</script>

<template>
  <section class="permission-management-view h-full overflow-y-auto bg-slate-50 px-4 pb-4 lg:px-6 lg:pb-6">
    <div class="permission-page-content mx-auto flex max-w-6xl flex-col gap-4">
      <!-- 固定的头部区域，包含统计、刷新和Tab栏 -->
      <div class="permission-mobile-header sticky top-0 z-20 bg-slate-50 -mx-4 px-4 pb-3 pt-4 lg:-mx-6 lg:px-6 lg:pt-6 border-b border-slate-200/80 flex flex-col gap-3">
        <div class="permission-header-row flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p class="text-xs font-medium text-slate-500">
              当前统计：{{ users.length }} 个用户（{{ activeUsers }} 个启用）；{{ roles.length }} 个角色（{{ activeRoles }} 个启用）。
            </p>
          </div>
          <button class="permission-refresh btn btn-xs bg-white text-slate-600 border border-slate-200 shadow-sm hover:bg-slate-50" type="button" :disabled="isLoading || isLoadingTodoSharing || isLoadingPetSharing || savingPetSharingUserId !== null" @click="refreshCurrentData">
            <RefreshCw :size="12" :class="{ 'animate-spin': isLoading }" />
            刷新数据
          </button>
        </div>

        <nav class="permission-tabs inline-flex max-w-full w-fit overflow-x-auto rounded border border-slate-200 bg-white p-1 shadow-sm" aria-label="权限管理功能">
          <button
            v-for="tab in visibleTabs"
            :key="tab.key"
            class="shrink-0 whitespace-nowrap rounded px-4 py-1.5 text-xs font-semibold transition"
            :class="activeTab === tab.key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'"
            type="button"
            :aria-pressed="activeTab === tab.key"
            @click="activeTab = tab.key"
          >
            {{ tab.label }}
          </button>
        </nav>
      </div>

      <div v-if="activeTab === 'users'" class="permission-tab-panel permission-users-panel flex flex-col gap-4">
        <form class="permission-create-user-form grid gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm lg:grid-cols-[1fr_1fr_1fr_170px_130px]" @submit.prevent="handleCreateUser">
          <input v-model.trim="newUser.username" class="input input-bordered input-sm" autocomplete="off" placeholder="账号" type="text" aria-label="新用户账号" />
          <input v-model.trim="newUser.displayName" class="input input-bordered input-sm" autocomplete="off" placeholder="显示名" type="text" aria-label="新用户显示名" />
          <input v-model="newUser.password" class="input input-bordered input-sm" autocomplete="new-password" placeholder="初始密码" type="password" aria-label="新用户初始密码" />
          <select v-model="newUser.role" class="select select-bordered select-sm" aria-label="新用户角色">
            <option v-for="role in assignableRoles" :key="role.key" :value="role.key">{{ role.name }}</option>
          </select>
          <button class="btn btn-sm btn-primary" type="submit" :disabled="isSaving">
            <UserPlus :size="16" />
            新增
          </button>
        </form>

        <p class="permission-mobile-table-hint">左右滑动查看完整用户字段与操作</p>
        <div class="permission-data-scroll overflow-x-auto rounded border border-slate-200 bg-white shadow-sm" tabindex="0" aria-label="用户列表，可横向滚动">
          <div class="min-w-[980px]">
            <div class="grid grid-cols-[1fr_1fr_160px_120px_1.2fr_170px] gap-3 border-b border-slate-100 bg-slate-100/70 px-4 py-3 text-xs font-semibold text-slate-500">
              <span>账号</span>
              <span>显示名</span>
              <span>角色身份</span>
              <span>状态</span>
              <span>重置密码</span>
              <span>操作</span>
            </div>

            <div v-if="isLoading" class="flex items-center justify-center py-10">
              <span class="loading loading-spinner text-primary"></span>
            </div>

            <div v-else-if="users.length === 0" class="px-4 py-10 text-center text-sm text-slate-500">
              暂无用户。
            </div>

            <template v-else>
              <div
                v-for="user in users"
                :key="user.id"
                class="grid grid-cols-[1fr_1fr_160px_120px_1.2fr_170px] items-center gap-3 border-b border-slate-100 px-4 py-3 text-sm last:border-b-0"
              >
                <div>
                  <p class="font-semibold text-slate-800">{{ user.username }}</p>
                  <p class="text-xs text-slate-400">{{ user.authType === 'dynamic' ? '动态令牌' : '账号密码' }}</p>
                </div>
                <input v-model.trim="editingUsers[user.id].displayName" class="input input-bordered input-sm" type="text" :aria-label="`${user.username} 的显示名`" />
                <select v-model="editingUsers[user.id].role" class="select select-bordered select-sm" :disabled="user.username === 'MAMA'" :aria-label="`${user.username} 的角色`">
                  <option v-for="role in userRoleOptions(user)" :key="role.key" :value="role.key">{{ role.name }}</option>
                </select>
                <select v-model="editingUsers[user.id].status" class="select select-bordered select-sm" :disabled="user.username === 'MAMA'" :aria-label="`${user.username} 的状态`">
                  <option value="active">启用</option>
                  <option value="disabled">停用</option>
                </select>
                <input v-model="editingUsers[user.id].password" class="input input-bordered input-sm" autocomplete="new-password" placeholder="留空则不修改" type="password" :aria-label="`重置 ${user.username} 的密码`" />
                <div class="flex gap-2">
                  <button class="btn btn-sm bg-slate-900 text-white" type="button" :disabled="isSaving" @click="handleSaveUser(user)">
                    <Save :size="15" />
                    保存
                  </button>
                  <button class="btn btn-sm border-red-200 bg-red-50 text-red-700" type="button" :disabled="isSaving || user.username === 'MAMA'" @click="handleDisableUser(user)">
                    <Ban :size="15" />
                    停用
                  </button>
                </div>
              </div>
            </template>
          </div>
        </div>
      </div>

      <div v-else-if="activeTab === 'todo-sharing'" class="permission-tab-panel permission-todo-sharing-panel flex flex-col gap-4">
        <section class="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-4 shadow-sm sm:p-5">
          <div class="flex items-start gap-3">
            <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-sm">
              <ListChecks :size="21" />
            </span>
            <div>
              <h3 class="text-base font-bold text-slate-900">MAMA 共同待办成员</h3>
              <p class="mt-1 text-sm leading-6 text-slate-600">
                加入后的成员与 MAMA 使用同一个待办板。只有 MAMA 可以增删成员；取消成员不会删除共同待办中的任何记录。
              </p>
            </div>
          </div>
        </section>

        <div v-if="isLoadingTodoSharing" class="flex min-h-40 items-center justify-center rounded-2xl border border-slate-200 bg-white">
          <span class="loading loading-spinner text-indigo-600"></span>
        </div>
        <div v-else-if="todoSharingItems.length === 0" class="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center text-sm text-slate-500">
          暂无可配置用户。
        </div>
        <div v-else class="grid gap-3">
          <article
            v-for="item in todoSharingItems"
            :key="item.userId"
            class="rounded-2xl border bg-white p-4 shadow-sm transition-colors"
            :class="item.shared ? 'border-indigo-300 ring-1 ring-indigo-100' : 'border-slate-200'"
          >
            <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <h4 class="truncate text-sm font-bold text-slate-900">{{ item.displayName || item.username }}</h4>
                  <span class="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600">{{ item.username }}</span>
                  <span v-if="item.shared" class="rounded-full bg-indigo-100 px-2 py-1 text-[11px] font-semibold text-indigo-700">共同编辑中</span>
                </div>
                <p class="mt-1.5 text-xs text-slate-500">
                  {{ item.roleName }} · {{ item.status === 'active' ? '账号启用' : '账号已停用' }} ·
                  {{ item.hasTodoAccess ? '已开通个人待办' : '未开通个人待办菜单' }}
                </p>
                <p v-if="!item.shared && item.incompletePersonalTodoCount > 0" class="mt-2 text-xs font-medium text-amber-700">
                  其原个人待办板还有 {{ item.incompletePersonalTodoCount }} 项未完成，可在加入时选择一次性迁入。
                </p>
              </div>

              <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
                <label
                  v-if="!item.shared && item.incompletePersonalTodoCount > 0"
                  class="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-800"
                >
                  <input
                    v-model="migrateIncompleteSelections[item.userId]"
                    type="checkbox"
                    class="checkbox checkbox-warning checkbox-sm"
                    :disabled="savingTodoSharingUserId !== null"
                  />
                  迁入未完成项
                </label>
                <button
                  type="button"
                  class="inline-flex min-h-11 items-center justify-center rounded-xl px-4 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                  :class="item.shared
                    ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                    : 'bg-indigo-600 text-white hover:bg-indigo-700'"
                  :disabled="savingTodoSharingUserId !== null || (!item.shared && (item.status !== 'active' || !item.hasTodoAccess))"
                  @click="handleTodoSharingChange(item, !item.shared)"
                >
                  <span v-if="savingTodoSharingUserId === item.userId" class="loading loading-spinner loading-xs mr-2"></span>
                  {{ item.shared ? '取消共同待办' : '加入共同待办' }}
                </button>
              </div>
            </div>
          </article>
        </div>
      </div>

      <div v-else-if="activeTab === 'pet-sharing' && canManagePetSharing" class="permission-tab-panel permission-todo-sharing-panel permission-pet-sharing-panel flex flex-col gap-4">
        <section class="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-4 shadow-sm sm:p-5"><div class="flex items-start gap-3"><span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-white"><Egg :size="21" aria-hidden="true" /></span><div><h3 class="text-base font-bold text-slate-900">MAMA 共同宠物成员</h3><p class="mt-1 text-sm leading-6 text-slate-600">加入后共同照料 MAMA 小屋里的所有宠物。成员可喂食、洗澡、治疗和摸头；领取与改名由 MAMA 负责。原个人宠物会保留，退出后恢复使用。</p></div></div></section>
        <div v-if="isLoadingPetSharing" class="flex min-h-40 items-center justify-center rounded-2xl border border-slate-200 bg-white" role="status"><span class="loading loading-spinner text-indigo-600"></span><span class="ml-2 text-sm">正在读取共享配置…</span></div>
        <div v-else-if="!petSharingItems.length" class="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center text-sm text-slate-500">暂无可配置用户。</div>
        <div v-else class="grid gap-3"><article v-for="item in petSharingItems" :key="item.userId" class="rounded-2xl border bg-white p-4 shadow-sm" :class="item.shared ? 'border-indigo-300 ring-1 ring-indigo-100' : 'border-slate-200'">
          <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"><div class="min-w-0"><div class="flex flex-wrap items-center gap-2"><h4 class="text-sm font-bold text-slate-900">{{ item.displayName || item.username }}</h4><span class="rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-600">{{ item.username }}</span><span v-if="item.shared" class="rounded-full bg-indigo-100 px-2 py-1 text-xs text-indigo-700">共同照料中</span></div><p class="mt-1.5 text-xs text-slate-500">{{ item.role }} · {{ item.status === 'active' ? '账号启用' : '账号已停用' }} · {{ item.hasPetAccess ? '已开通宠物小屋' : '未开通宠物菜单权限' }}</p><p v-if="item.personalPetCount" class="mt-2 text-xs text-slate-600">原个人小屋的 {{ item.personalPetCount }} 只宠物会保留，退出共享后恢复使用。</p></div>
            <button type="button" class="inline-flex min-h-11 items-center justify-center rounded-xl px-4 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50" :class="item.shared ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100' : 'bg-indigo-600 text-white hover:bg-indigo-700'" :disabled="savingPetSharingUserId !== null || (!item.shared && (item.status !== 'active' || !item.hasPetAccess))" @click="handlePetSharingChange(item)"><span v-if="savingPetSharingUserId === item.userId" class="loading loading-spinner loading-xs mr-2"></span>{{ item.shared ? '取消共享' : '加入共享' }}</button>
          </div></article></div>
      </div>
      <div v-else-if="activeTab === 'accounting-sharing'" class="permission-tab-panel permission-accounting-sharing-panel flex flex-col gap-4">
        <section class="rounded-2xl border border-teal-200 bg-gradient-to-br from-teal-50 to-white p-4 shadow-sm sm:p-5">
          <div class="flex items-start gap-3">
            <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-teal-600 text-white shadow-sm">
              <WalletCards :size="21" />
            </span>
            <div>
              <h3 class="text-base font-bold text-slate-900">MAMA 共同账本成员</h3>
              <p class="mt-1 text-sm leading-6 text-slate-600">
                加入后的成员与 MAMA 使用同一个日常账本并可共同编辑。成员原个人账本不会迁移或删除；退出后会重新看到自己的个人账本。
              </p>
            </div>
          </div>
        </section>

        <div v-if="isLoadingAccountingSharing" class="flex min-h-40 items-center justify-center rounded-2xl border border-slate-200 bg-white">
          <span class="loading loading-spinner text-teal-600"></span>
        </div>
        <div v-else-if="accountingSharingItems.length === 0" class="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center text-sm text-slate-500">
          暂无可配置用户。
        </div>
        <div v-else class="grid gap-3">
          <article
            v-for="item in accountingSharingItems"
            :key="item.userId"
            class="rounded-2xl border bg-white p-4 shadow-sm transition-colors"
            :class="item.shared ? 'border-teal-300 ring-1 ring-teal-100' : 'border-slate-200'"
          >
            <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <h4 class="truncate text-sm font-bold text-slate-900">{{ item.displayName || item.username }}</h4>
                  <span class="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600">{{ item.username }}</span>
                  <span v-if="item.shared" class="rounded-full bg-teal-100 px-2 py-1 text-[11px] font-semibold text-teal-700">共同记账中</span>
                </div>
                <p class="mt-1.5 text-xs text-slate-500">
                  {{ item.roleName }} · {{ item.status === 'active' ? '账号启用' : '账号已停用' }} ·
                  {{ item.hasAccountingAccess ? '已开通日常记账' : '未开通日常记账菜单' }}
                </p>
              </div>

              <button
                type="button"
                class="inline-flex min-h-11 items-center justify-center rounded-xl px-4 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                :class="item.shared
                  ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                  : 'bg-teal-600 text-white hover:bg-teal-700'"
                :disabled="savingAccountingSharingUserId !== null || (!item.shared && (item.status !== 'active' || !item.hasAccountingAccess))"
                @click="handleAccountingSharingChange(item, !item.shared)"
              >
                <span v-if="savingAccountingSharingUserId === item.userId" class="loading loading-spinner loading-xs mr-2"></span>
                {{ item.shared ? '退出共同账本' : '加入共同账本' }}
              </button>
            </div>
          </article>
        </div>
      </div>

      <div v-else-if="activeTab === 'roles'" class="permission-tab-panel permission-roles-panel flex flex-col gap-4">
        <section class="permission-setting-card flex flex-col gap-4 rounded border border-teal-200 bg-gradient-to-r from-teal-50/90 to-sky-50/70 p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
          <div class="min-w-0">
            <h3 class="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Clock3 :size="17" class="text-teal-600" />
              日间 / 黑暗主题自动切换
            </h3>
            <p class="mt-1 text-xs leading-5 text-slate-600">
              统一设置所有用户“自动”主题的切换时段，按 Asia/Shanghai 时区执行。用户手动选择日间或黑暗主题时不受此时段影响。
            </p>
          </div>
          <div class="permission-setting-actions flex shrink-0 flex-wrap items-end gap-3">
            <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              <span>进入黑暗模式</span>
              <input
                v-model="globalThemeDarkStart"
                class="input input-bordered input-sm w-28 bg-white text-center font-bold text-slate-800"
                type="time"
                :disabled="isLoading || isSaving"
                aria-label="进入黑暗模式时间"
              />
            </label>
            <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              <span>恢复日间模式</span>
              <input
                v-model="globalThemeDarkEnd"
                class="input input-bordered input-sm w-28 bg-white text-center font-bold text-slate-800"
                type="time"
                :disabled="isLoading || isSaving"
                aria-label="恢复日间模式时间"
              />
            </label>
            <label class="flex h-8 cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
              <input
                v-model="globalThemeScheduleEnabled"
                class="toggle toggle-primary toggle-sm"
                type="checkbox"
                :disabled="isLoading || isSaving"
              />
              <span>{{ globalThemeScheduleEnabled ? '已启用' : '已关闭' }}</span>
            </label>
            <button
              class="btn btn-sm bg-slate-900 text-white"
              type="button"
              :disabled="isLoading || isSaving"
              @click="handleSaveGlobalThemeSetting"
            >
              <Save :size="15" />
              保存设置
            </button>
          </div>
        </section>

        <section class="permission-setting-card flex flex-col gap-4 rounded border border-violet-200 bg-violet-50/70 p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 class="text-sm font-bold text-slate-900">左下角宠物全局显示</h3>
            <p class="mt-1 text-xs leading-5 text-slate-600">
              关闭后所有用户（包括超级管理员）的左下角宠物都会隐藏；各角色已选择的宠物配置会保留，重新开启后自动恢复。
            </p>
          </div>
          <div class="permission-setting-actions flex shrink-0 items-center gap-3">
            <label class="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
              <input
                v-model="globalSidebarPetVisible"
                class="toggle toggle-primary toggle-sm"
                type="checkbox"
                :disabled="isLoading || isSaving"
              />
              <span>{{ globalSidebarPetVisible ? '全局显示' : '全局隐藏' }}</span>
            </label>
            <button
              class="btn btn-sm bg-slate-900 text-white"
              type="button"
              :disabled="isLoading || isSaving"
              @click="handleSaveGlobalSidebarPetSetting"
            >
              <Save :size="15" />
              保存设置
            </button>
          </div>
        </section>

        <section
          v-if="isCodexQuotaEnabled"
          class="permission-setting-card flex flex-col gap-4 rounded border border-indigo-200 bg-gradient-to-r from-indigo-50/90 to-cyan-50/70 p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between"
        >
          <div class="min-w-0">
            <h3 class="text-sm font-bold text-slate-900">Codex 剩余额度全局显示</h3>
            <p class="mt-1 text-xs leading-5 text-slate-600">
              仅在 npm run dev 开发模式下生效。可统一控制所有用户是否显示额度卡片，以及卡片自动读取本地会话日志的频率。
            </p>
          </div>
          <div class="permission-setting-actions flex shrink-0 flex-wrap items-end gap-3">
            <label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              <span>自动刷新频率</span>
              <span class="flex items-center gap-2">
                <input
                  v-model.number="globalCodexQuotaRefreshMinutes"
                  class="input input-bordered input-sm w-20 bg-white text-center font-bold text-slate-800"
                  type="number"
                  min="1"
                  max="60"
                  step="1"
                  inputmode="numeric"
                  :disabled="isLoading || isSaving"
                  aria-label="Codex 剩余额度自动刷新频率"
                />
                <span class="font-medium text-slate-500">分钟</span>
              </span>
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
              <input
                v-model="globalCodexQuotaVisible"
                class="toggle toggle-primary toggle-sm"
                type="checkbox"
                :disabled="isLoading || isSaving"
              />
              <span>{{ globalCodexQuotaVisible ? '全局显示' : '全局隐藏' }}</span>
            </label>
            <button
              class="btn btn-sm bg-slate-900 text-white"
              type="button"
              :disabled="isLoading || isSaving"
              @click="handleSaveGlobalCodexQuotaSetting"
            >
              <Save :size="15" />
              保存设置
            </button>
          </div>
        </section>

        <form class="permission-create-role-form grid gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm lg:grid-cols-[150px_1fr_2fr_140px_130px]" @submit.prevent="handleCreateRole">
          <input v-model.trim="newRole.key" class="input input-bordered input-sm" autocomplete="off" placeholder="角色标识" type="text" aria-label="新角色标识" />
          <input v-model.trim="newRole.name" class="input input-bordered input-sm" autocomplete="off" placeholder="角色名称" type="text" aria-label="新角色名称" />
          <input v-model.trim="newRole.description" class="input input-bordered input-sm" autocomplete="off" placeholder="角色说明" type="text" aria-label="新角色说明" />
          <select v-model="newRole.status" class="select select-bordered select-sm" aria-label="新角色状态">
            <option value="active">启用</option>
            <option value="disabled">停用</option>
          </select>
          <button class="btn btn-sm btn-primary" type="submit" :disabled="isSaving">
            <ShieldCheck :size="16" />
            新增角色
          </button>
          <fieldset class="lg:col-span-full">
            <legend class="mb-2 text-xs font-semibold text-slate-500">允许显示的侧边栏宠物（不勾选即全部隐藏）</legend>
            <div class="flex flex-wrap gap-x-5 gap-y-2">
              <label v-for="pet in petCatalog" :key="pet.id" class="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input v-model="newRole.sidebarPetIds" class="checkbox checkbox-sm checkbox-primary" type="checkbox" :value="pet.id" />
                <span :title="pet.description">{{ pet.displayName }}</span>
              </label>
            </div>
          </fieldset>
        </form>

        <p class="permission-mobile-table-hint">左右滑动查看完整角色字段，操作列固定在右侧</p>
        <div class="permission-roles-table grid grid-cols-[minmax(0,1fr)_180px] overflow-hidden rounded border border-slate-200 bg-white shadow-sm">
          <div class="permission-data-scroll overflow-x-auto" tabindex="0" aria-label="角色列表，可横向滚动">
            <div class="min-w-[1150px]">
              <div class="grid h-10 grid-cols-[170px_1fr_2fr_120px_300px_120px] items-center gap-3 border-b border-slate-100 bg-slate-100/70 px-4 text-xs font-semibold text-slate-500">
                <span>角色标识</span>
                <span>角色名称</span>
                <span>说明</span>
                <span>状态</span>
                <span>允许显示的宠物</span>
                <span>菜单数</span>
              </div>

              <div v-if="isLoading" class="flex items-center justify-center py-10">
                <span class="loading loading-spinner text-primary"></span>
              </div>

              <template v-else>
                <div
                  v-for="role in roles"
                  :key="role.key"
                  class="grid h-[76px] grid-cols-[170px_1fr_2fr_120px_300px_120px] items-center gap-3 border-b border-slate-100 px-4 text-sm last:border-b-0"
                >
                  <div>
                    <p class="font-semibold text-slate-800">{{ role.key }}</p>
                    <p class="text-xs" :class="role.isSystem ? 'text-emerald-600' : 'text-slate-400'">
                      {{ role.isSystem ? '系统角色' : '自定义角色' }}
                    </p>
                  </div>
                  <input v-model.trim="editingRoles[role.key].name" class="input input-bordered input-sm" type="text" :aria-label="`${role.key} 的角色名称`" />
                  <input v-model.trim="editingRoles[role.key].description" class="input input-bordered input-sm" type="text" :aria-label="`${role.key} 的角色说明`" />
                  <select v-model="editingRoles[role.key].status" class="select select-bordered select-sm" :disabled="role.isSystem" :aria-label="`${role.key} 的状态`">
                    <option value="active">启用</option>
                    <option value="disabled">停用</option>
                  </select>
                  <div class="flex flex-wrap gap-x-3 gap-y-2" :aria-label="`${role.name} 允许显示的侧边栏宠物`">
                    <label v-for="pet in petCatalog" :key="pet.id" class="flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
                      <input v-model="editingRoles[role.key].sidebarPetIds" class="checkbox checkbox-xs checkbox-primary" type="checkbox" :value="pet.id" />
                      <span>{{ pet.displayName }}</span>
                    </label>
                    <span v-if="editingRoles[role.key].sidebarPetIds.length === 0" class="w-full text-xs text-amber-600">全部隐藏</span>
                  </div>
                  <span class="text-slate-600">{{ editingRoles[role.key].menuKeys.length }} 个</span>
                </div>
              </template>
            </div>
          </div>

          <div class="relative z-20 border-l border-slate-200 bg-white shadow-[-10px_0_16px_-12px_rgba(15,23,42,0.5)]">
            <div class="flex h-10 items-center border-b border-slate-100 bg-slate-100 px-4 text-xs font-semibold text-slate-500">
              操作
            </div>
            <template v-if="!isLoading">
              <div
                v-for="role in roles"
                :key="`role-actions-${role.key}`"
                class="flex h-[76px] items-center justify-center gap-1 border-b border-slate-100 bg-white px-2 last:border-b-0"
              >
                <button class="btn btn-sm bg-slate-900 text-white" type="button" :disabled="isSaving" @click="handleSaveRole(role)">
                  <Save :size="15" />
                  保存
                </button>
                <button class="btn btn-sm border-red-200 bg-red-50 text-red-700" type="button" :disabled="isSaving || role.isSystem" @click="handleDisableRole(role)">
                  <Ban :size="15" />
                  停用
                </button>
              </div>
            </template>
          </div>
        </div>
      </div>

      <div v-else-if="activeTab === 'menus'" class="permission-tab-panel permission-menu-permissions-panel grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <div class="permission-role-picker rounded border border-slate-200 bg-white p-3 shadow-sm">
          <p class="px-2 pb-2 text-xs font-semibold text-slate-500">选择角色</p>
          <div class="flex flex-col gap-1">
            <button
              v-for="role in roles"
              :key="role.key"
              class="rounded px-3 py-2 text-left text-sm transition"
              :class="selectedRoleKey === role.key ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'"
              type="button"
              @click="selectedRoleKey = role.key"
            >
              <span class="block font-semibold">{{ role.name }}</span>
              <span class="block text-xs opacity-70">{{ role.key }}</span>
            </button>
          </div>
        </div>

        <div class="permission-menu-permission-card rounded border border-slate-200 bg-white p-4 shadow-sm">
          <div class="permission-menu-permission-header flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 class="text-lg font-bold text-slate-900">{{ selectedRole?.name || '菜单权限' }}</h3>
              <p class="mt-1 text-sm text-slate-500">
                {{ selectedRole?.key === 'super_admin' ? '超级管理员固定拥有全部菜单权限，可拖拽或使用上下移动调整菜单显示顺序。' : '分配该角色可以访问的多级菜单及展示顺序；页面菜单可拖拽到其他目录。' }}
              </p>
            </div>
            <button class="btn btn-sm bg-slate-900 text-white" type="button" :disabled="isSaving || !selectedRole" @click="handleSaveMenuPermissions">
              <Save :size="15" />
              保存菜单权限
            </button>
          </div>

          <div v-if="!selectedRoleForm" class="py-10 text-center text-sm text-slate-500">
            暂无可配置角色。
          </div>

          <div v-else class="mt-4 flex flex-col gap-6">
            <div class="permission-tree-panel rounded border border-slate-200 bg-slate-50/70 p-3">
              <div class="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p class="text-xs font-semibold text-slate-500">多级菜单权限与展示顺序，拖拽手柄可调整顺序或移动页面菜单所属目录</p>
                <button class="btn btn-xs bg-white text-slate-600" type="button" @click="expandAllPermissionGroups">
                  全部展开
                </button>
              </div>

              <MenuPermissionTree
                :nodes="permissionTree"
                :is-saving="isSaving"
                @toggle-node="togglePermissionNode"
                @toggle-expanded="togglePermissionExpanded"
                @move-node="movePermissionNode"
                @drag-start="handlePermissionDragStart"
                @drag-over="handlePermissionDragOver"
                @drop-node="handlePermissionDrop"
                @drag-end="handlePermissionDragEnd"
              />
            </div>

            <div class="rounded border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">
              当前保存顺序会按树形层级展开为 {{ selectedRoleForm.menuKeys.length }} 个权限节点；目录节点用于控制侧边栏分组，操作节点用于细粒度按钮权限。
            </div>
          </div>
        </div>
      </div>

      <div v-else-if="activeTab === 'menu-config'" class="permission-tab-panel permission-menu-config-panel flex flex-col gap-4">
        <!-- 新建分组表单 -->
        <div class="rounded border border-slate-200 bg-white p-4 shadow-sm">
          <div class="permission-new-group-header flex items-center justify-between">
            <h4 class="text-sm font-bold text-slate-800">新建自定义侧边栏分组</h4>
            <button
              class="btn btn-xs bg-slate-100 hover:bg-slate-200 text-slate-600 border-none"
              type="button"
              @click="isCreatingGroup = !isCreatingGroup"
            >
              {{ isCreatingGroup ? '折叠面板' : '展开新建面板' }}
            </button>
          </div>

          <div v-if="isCreatingGroup" class="permission-new-group-form mt-3 grid gap-3 border-t border-slate-100 pt-3 md:grid-cols-[160px_160px_130px_1fr_120px] items-end">
            <div>
              <label class="block text-xs font-semibold text-slate-500 mb-1">分组标识 (英文)</label>
              <input
                v-model.trim="newGroup.key"
                class="input input-bordered input-sm w-full"
                type="text"
                placeholder="例如: study"
                autocomplete="off"
              />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-500 mb-1">显示名称</label>
              <input
                v-model.trim="newGroup.label"
                class="input input-bordered input-sm w-full"
                type="text"
                placeholder="例如: 学习区"
                autocomplete="off"
              />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-500 mb-1">选择图标</label>
              <select v-model="newGroup.icon" class="select select-bordered select-sm w-full">
                <option v-for="ico in availableIcons" :key="ico" :value="ico">{{ ico }}</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-500 mb-1">分组描述</label>
              <input
                v-model.trim="newGroup.description"
                class="input input-bordered input-sm w-full"
                type="text"
                placeholder="选填，关于该分组的描述"
                autocomplete="off"
              />
            </div>
            <div>
              <button
                class="btn btn-sm btn-primary w-full"
                type="button"
                :disabled="isSaving"
                @click="handleCreateGroup"
              >
                <UserPlus :size="15" />
                新增分组
              </button>
            </div>
          </div>
        </div>

        <!-- 菜单配置主表格 -->
        <div class="rounded border border-slate-200 bg-white p-4 shadow-sm">
          <div class="border-b border-slate-100 pb-3">
            <h3 class="text-lg font-bold text-slate-900">菜单配置与结构调整</h3>
            <p class="mt-1 text-sm text-slate-500">
              管理全系统菜单的展示名称、所属分组目录以及图标设置，修改后实时应用于侧边栏与权限分配树。
            </p>
          </div>

          <p class="permission-mobile-table-hint mt-4">左右滑动查看完整菜单字段与操作</p>
          <div class="permission-data-scroll mt-4 overflow-x-auto" tabindex="0" aria-label="菜单配置列表，可横向滚动">
            <div class="w-full min-w-[960px] border border-slate-200 rounded">
              <div class="grid grid-cols-[160px_100px_150px_120px_160px_1fr_140px] items-center gap-3 bg-slate-50 border-b border-slate-200 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <span>标识 (Key)</span>
                <span>类型</span>
                <span>所属分组</span>
                <span>图标</span>
                <span>显示名称</span>
                <span>功能描述</span>
                <span>操作</span>
              </div>

              <div v-if="isLoading" class="flex items-center justify-center py-10">
                <span class="loading loading-spinner text-primary"></span>
              </div>

              <template v-else>
                <div
                  v-for="menu in menusList"
                  :key="menu.key"
                  class="grid grid-cols-[160px_100px_150px_120px_160px_1fr_140px] items-center gap-3 border-b border-slate-100 px-4 py-3 text-sm last:border-b-0"
                >
                  <div class="font-semibold text-slate-700 truncate" :title="menu.key">{{ menu.key }}</div>
                  <div>
                    <span
                      class="px-2 py-0.5 rounded text-xs font-medium"
                      :class="{
                        'bg-blue-50 text-blue-700': getMenuType(menu.key) === 'page',
                        'bg-amber-50 text-amber-700': getMenuType(menu.key) === 'group',
                        'bg-purple-50 text-purple-700': getMenuType(menu.key) === 'action'
                      }"
                    >
                      {{ getMenuTypeLabel(menu.key) }}
                    </span>
                  </div>
                  <div>
                    <select
                      v-if="menu.type !== 'group'"
                      v-model="editingMenus[menu.key].parentKey"
                      class="select select-bordered select-xs w-full"
                      :disabled="isFixedMenuStructure(menu.key)"
                      :aria-label="`${menu.key} 的所属分组`"
                    >
                      <option value="">- 无 (一级菜单) -</option>
                      <option
                        v-if="menu.key === 'games-leaderboard'"
                        value="games"
                      >
                        小游戏
                      </option>
                      <option
                        v-for="g in groupMenus"
                        :key="g.key"
                        :value="g.key"
                      >
                        {{ g.label }}
                      </option>
                    </select>
                    <span v-else class="text-slate-400 text-xs">- 顶级目录 -</span>
                  </div>
                  <div>
                    <select
                      v-model="editingMenus[menu.key].icon"
                      class="select select-bordered select-xs w-full"
                      :aria-label="`${menu.key} 的图标`"
                    >
                      <option value="">- 无图标 -</option>
                      <option v-for="ico in availableIcons" :key="ico" :value="ico">{{ ico }}</option>
                    </select>
                  </div>
                  <div>
                    <input
                      v-model.trim="editingMenus[menu.key].label"
                      class="input input-bordered input-xs w-full"
                      type="text"
                      placeholder="自定义展示名"
                      :aria-label="`${menu.key} 的显示名称`"
                    />
                  </div>
                  <div>
                    <input
                      v-model.trim="editingMenus[menu.key].description"
                      class="input input-bordered input-xs w-full"
                      type="text"
                      placeholder="功能描述"
                      :aria-label="`${menu.key} 的功能描述`"
                    />
                  </div>
                  <div class="flex gap-1">
                    <button
                      class="btn btn-xs bg-slate-900 hover:bg-slate-800 text-white flex-1"
                      type="button"
                      :disabled="isSaving"
                      @click="handleSaveMenu(menu)"
                    >
                      <Save :size="12" />
                      保存
                    </button>
                    <button
                      v-if="menu.type === 'group' || !isSystemMenu(menu.key)"
                      class="btn btn-xs border-red-200 bg-red-50 hover:bg-red-100 text-red-700"
                      type="button"
                      :disabled="isSaving"
                      @click="handleDeleteMenu(menu)"
                    >
                        删除
                      </button>
                  </div>
                </div>
              </template>
            </div>
          </div>
        </div>
      </div>

      <div v-else-if="activeTab === 'login-logs'" class="permission-tab-panel permission-login-panel flex flex-col gap-4">
        <form
          class="permission-login-filter-form grid gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-[1fr_150px_150px_150px_auto_auto]"
          @submit.prevent="loadLoginLogs({ resetPage: true })"
        >
          <input
            v-model.trim="loginLogFilters.username"
            class="input input-bordered input-sm"
            autocomplete="off"
            placeholder="用户名（模糊匹配）"
            type="text"
            aria-label="登录日志用户名"
          />
          <select v-model="loginLogFilters.status" class="select select-bordered select-sm" aria-label="登录日志状态">
            <option value="">全部状态</option>
            <option value="success">成功</option>
            <option value="failed">失败</option>
            <option value="locked">锁定</option>
          </select>
          <input v-model="loginLogFilters.startDate" class="input input-bordered input-sm" type="date" aria-label="开始日期" />
          <input v-model="loginLogFilters.endDate" class="input input-bordered input-sm" type="date" aria-label="结束日期" />
          <button class="btn btn-sm btn-primary" type="submit" :disabled="isLoadingLoginLogs">
            <Search :size="15" />
            查询
          </button>
          <button
            class="btn btn-sm bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
            type="button"
            :disabled="isLoadingLoginLogs"
            @click="handleLoginLogReset"
          >
            重置
          </button>
        </form>

        <p class="permission-mobile-table-hint">左右滑动查看完整登录日志</p>
        <div class="permission-data-scroll overflow-x-auto rounded border border-slate-200 bg-white shadow-sm" tabindex="0" aria-label="登录日志列表，可横向滚动">
          <div class="min-w-[920px]">
            <div class="grid grid-cols-[170px_140px_130px_90px_1fr_220px] gap-3 border-b border-slate-100 bg-slate-100/70 px-4 py-3 text-xs font-semibold text-slate-500">
              <span>时间</span>
              <span>用户</span>
              <span>IP 地址</span>
              <span>状态</span>
              <span>说明</span>
              <span>User-Agent</span>
            </div>

            <div v-if="isLoadingLoginLogs" class="flex items-center justify-center py-10">
              <span class="loading loading-spinner text-primary"></span>
            </div>

            <div v-else-if="loginLogs.length === 0" class="px-4 py-10 text-center text-sm text-slate-500">
              暂无登录日志。
            </div>

            <template v-else>
              <div
                v-for="log in loginLogs"
                :key="log.id"
                class="grid grid-cols-[170px_140px_130px_90px_1fr_220px] items-center gap-3 border-b border-slate-100 px-4 py-2.5 text-sm last:border-b-0"
              >
                <span class="text-xs text-slate-600">{{ formatLogDateTime(log.createdAt) }}</span>
                <div>
                  <p class="font-semibold text-slate-800">{{ log.username || '—' }}</p>
                  <p v-if="log.userId" class="text-xs text-slate-400">ID: {{ log.userId }}</p>
                </div>
                <span class="text-xs text-slate-600">{{ log.ipAddress || '—' }}</span>
                <span
                  class="inline-flex w-fit items-center rounded-full px-2 py-0.5 text-xs font-semibold"
                  :class="loginLogStatusMeta(log.status).className"
                >
                  {{ loginLogStatusMeta(log.status).label }}
                </span>
                <span class="truncate text-xs text-slate-600" :title="log.message">{{ log.message || '—' }}</span>
                <span class="truncate text-xs text-slate-400" :title="log.userAgent">{{ log.userAgent || '—' }}</span>
              </div>
            </template>
          </div>
        </div>

        <div class="permission-login-pagination flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600 shadow-sm">
          <span>共 {{ loginLogsTotal }} 条记录，每页 {{ loginLogPageSize }} 条，保留最近 90 天。</span>
          <div class="flex items-center gap-2">
            <button
              class="btn btn-xs bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              type="button"
              :disabled="isLoadingLoginLogs || loginLogPage <= 1"
              @click="handleLoginLogPageChange(loginLogPage - 1)"
            >
              上一页
            </button>
            <span>第 {{ loginLogPage }} / {{ loginLogTotalPages }} 页</span>
            <button
              class="btn btn-xs bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              type="button"
              :disabled="isLoadingLoginLogs || loginLogPage >= loginLogTotalPages"
              @click="handleLoginLogPageChange(loginLogPage + 1)"
            >
              下一页
            </button>
          </div>
        </div>
      </div>

      <div v-else-if="activeTab === 'online-users'" class="permission-tab-panel permission-online-panel flex flex-col gap-4">
        <div class="permission-online-header flex flex-col gap-2 rounded border border-teal-200 bg-gradient-to-r from-teal-50/90 to-sky-50/70 p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 class="text-sm font-bold text-slate-900">
              当前在线 {{ onlineStats.onlineUserCount }} 位用户 / {{ onlineStats.totalSessions }} 个活跃会话
            </h3>
            <p class="mt-1 text-xs leading-5 text-slate-600">
              仅展示未过期且未注销的会话，会话按系统空闲时长滚动续期；强制下线后该用户的下次请求会立即失效并需重新登录。
            </p>
          </div>
          <button
            class="btn btn-xs bg-white text-slate-600 border border-slate-200 shadow-sm hover:bg-slate-50"
            type="button"
            :disabled="isLoadingOnlineUsers"
            @click="loadOnlineUsers"
          >
            <RefreshCw :size="12" :class="{ 'animate-spin': isLoadingOnlineUsers }" />
            刷新
          </button>
        </div>

        <p class="permission-mobile-table-hint">左右滑动查看完整在线会话与操作</p>
        <div class="permission-data-scroll overflow-x-auto rounded border border-slate-200 bg-white shadow-sm" tabindex="0" aria-label="在线用户列表，可横向滚动">
          <div class="min-w-[920px]">
            <div class="grid grid-cols-[130px_1fr_120px_80px_165px_165px_130px_110px] gap-3 border-b border-slate-100 bg-slate-100/70 px-4 py-3 text-xs font-semibold text-slate-500">
              <span>账号</span>
              <span>显示名</span>
              <span>角色</span>
              <span>会话数</span>
              <span>本次登录</span>
              <span>最后活跃</span>
              <span>IP 地址</span>
              <span>操作</span>
            </div>

            <div v-if="isLoadingOnlineUsers" class="flex items-center justify-center py-10">
              <span class="loading loading-spinner text-primary"></span>
            </div>

            <div v-else-if="onlineUsers.length === 0" class="px-4 py-10 text-center text-sm text-slate-500">
              当前没有在线用户。
            </div>

            <template v-else>
              <div
                v-for="entry in onlineUsers"
                :key="entry.userId"
                class="grid grid-cols-[130px_1fr_120px_80px_165px_165px_130px_110px] items-center gap-3 border-b border-slate-100 px-4 py-3 text-sm last:border-b-0"
              >
                <span class="font-semibold text-slate-800">{{ entry.username }}</span>
                <span class="truncate text-slate-600" :title="entry.displayName">{{ entry.displayName }}</span>
                <span class="text-xs text-slate-600">{{ entry.role === 'super_admin' ? '超级管理员' : entry.role }}</span>
                <span class="inline-flex w-fit items-center rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                  {{ entry.sessionCount }}
                </span>
                <span class="text-xs text-slate-600">{{ formatLogDateTime(entry.loginAt) }}</span>
                <span class="text-xs text-slate-600">{{ formatLogDateTime(entry.lastActiveAt) }}</span>
                <span class="text-xs text-slate-600">{{ entry.ipAddress || '—' }}</span>
                <div>
                  <span
                    v-if="entry.userId === currentUser?.id"
                    class="inline-flex items-center text-xs text-slate-400"
                    title="不能强制下线当前登录的自己的会话"
                  >
                    当前账号
                  </span>
                  <button
                    v-else
                    class="btn btn-xs border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                    type="button"
                    :disabled="kickingUserId !== null"
                    @click="handleKickUser(entry)"
                  >
                    <LogOut :size="12" />
                    {{ kickingUserId === entry.userId ? '下线中…' : '强制下线' }}
                  </button>
                </div>
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.permission-mobile-table-hint {
  display: none;
}

@media (max-width: 820px),
  (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-width: 960px) and (max-height: 500px) {
  .permission-management-view {
    width: 100%;
    max-width: 100%;
    height: auto !important;
    overflow: visible !important;
    padding: 0 0 12px !important;
    overscroll-behavior-y: contain;
  }

  .permission-page-content {
    width: 100%;
    max-width: 100%;
    gap: 12px;
  }

  .permission-mobile-header {
    position: static !important;
    z-index: auto;
    margin: 0 !important;
    padding: 0 0 12px !important;
    gap: 10px;
    background: transparent;
  }

  .permission-header-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 10px;
  }

  .permission-header-row p {
    line-height: 1.55;
  }

  .permission-tabs {
    display: flex;
    width: 100%;
    max-width: 100%;
    padding: 4px;
    gap: 4px;
    overflow-x: auto;
    overscroll-behavior-inline: contain;
    scroll-snap-type: inline proximity;
    scrollbar-width: thin;
    -webkit-overflow-scrolling: touch;
  }

  .permission-tabs > button {
    min-height: 44px;
    padding: 0 14px;
    scroll-snap-align: start;
    touch-action: manipulation;
  }

  .permission-management-view button,
  .permission-management-view [role="button"] {
    min-height: 44px;
    touch-action: manipulation;
  }

  .permission-management-view input:not([type="checkbox"]):not([type="radio"]):not([type="range"]),
  .permission-management-view select,
  .permission-management-view textarea {
    min-height: 44px !important;
    font-size: 16px !important;
  }

  .permission-feedback {
    padding: 12px 14px;
    line-height: 1.55;
    overflow-wrap: anywhere;
  }

  .permission-tab-panel {
    min-width: 0;
    gap: 12px;
  }

  .permission-create-user-form,
  .permission-create-role-form,
  .permission-login-filter-form,
  .permission-new-group-form {
    grid-template-columns: minmax(0, 1fr) !important;
    padding: 14px;
  }

  .permission-create-user-form > *,
  .permission-create-role-form > *,
  .permission-login-filter-form > *,
  .permission-new-group-form > * {
    width: 100%;
    min-width: 0;
  }

  .permission-create-role-form fieldset {
    grid-column: auto !important;
  }

  .permission-create-role-form fieldset label,
  .permission-setting-actions > label,
  .permission-todo-sharing-panel article label {
    min-height: 44px;
  }

  .permission-setting-card {
    flex-direction: column !important;
    align-items: stretch !important;
    padding: 14px;
  }

  .permission-setting-actions {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    width: 100%;
    align-items: stretch;
    gap: 10px;
  }

  .permission-setting-actions > label,
  .permission-setting-actions > button {
    width: 100%;
  }

  .permission-setting-actions input[type="time"],
  .permission-setting-actions input[type="number"] {
    width: 100%;
  }

  .permission-setting-actions label:has(.toggle) {
    justify-content: space-between;
  }

  .permission-todo-sharing-panel article > div,
  .permission-todo-sharing-panel article > div > div:last-child,
  .permission-accounting-sharing-panel article > div {
    align-items: stretch;
  }

  .permission-todo-sharing-panel article button,
  .permission-accounting-sharing-panel article button {
    width: 100%;
  }

  .permission-mobile-table-hint {
    display: flex;
    align-items: center;
    min-height: 32px;
    margin: -2px 2px -4px;
    color: rgb(71 85 105);
    font-size: 12px;
    font-weight: 600;
    line-height: 1.4;
  }

  .permission-mobile-table-hint::before {
    content: "↔";
    margin-right: 6px;
    color: rgb(13 148 136);
    font-size: 16px;
  }

  .permission-data-scroll {
    width: 100%;
    max-width: 100%;
    overflow-x: auto;
    overscroll-behavior-inline: contain;
    scroll-behavior: smooth;
    scrollbar-width: thin;
    touch-action: pan-x pan-y;
    -webkit-overflow-scrolling: touch;
  }

  .permission-data-scroll:focus-visible {
    outline: 3px solid rgb(20 184 166 / 0.4);
    outline-offset: 2px;
  }

  .permission-roles-table {
    width: 100%;
    max-width: 100%;
    grid-template-columns: minmax(0, 1fr) 148px !important;
  }

  .permission-roles-table > div:last-child > div {
    padding-inline: 6px;
    gap: 4px;
  }

  .permission-roles-table > div:last-child button {
    min-width: 0;
    padding-inline: 7px;
    font-size: 12px;
  }

  .permission-menu-permissions-panel {
    grid-template-columns: minmax(0, 1fr) !important;
  }

  .permission-role-picker button {
    min-height: 52px;
  }

  .permission-menu-permission-card,
  .permission-tree-panel {
    min-width: 0;
    padding: 14px;
  }

  .permission-menu-permission-header,
  .permission-tree-panel > div:first-child,
  .permission-online-header {
    flex-direction: column !important;
    align-items: stretch !important;
  }

  .permission-menu-permission-header > button,
  .permission-tree-panel > div:first-child > button,
  .permission-online-header > button {
    width: 100%;
  }

  .permission-new-group-header {
    flex-wrap: wrap;
    gap: 10px;
  }

  .permission-new-group-header > button {
    flex: 1 0 auto;
  }

  .permission-menu-config-panel > div,
  .permission-menu-config-panel > div > div {
    min-width: 0;
  }

  .permission-login-pagination {
    align-items: stretch;
    padding: 12px 14px;
  }

  .permission-login-pagination > span {
    width: 100%;
    line-height: 1.5;
  }

  .permission-login-pagination > div {
    display: grid;
    grid-template-columns: minmax(88px, 1fr) auto minmax(88px, 1fr);
    width: 100%;
    align-items: center;
    text-align: center;
  }

  .permission-management-view button:hover {
    transform: none;
  }

  :global(html.dark .permission-mobile-table-hint) {
    color: #b6c2d2;
  }
}

@media (max-width: 390px) {
  .permission-management-view .permission-setting-card,
  .permission-management-view .permission-create-user-form,
  .permission-management-view .permission-create-role-form,
  .permission-management-view .permission-login-filter-form,
  .permission-management-view .permission-menu-permission-card,
  .permission-management-view .permission-tree-panel {
    padding-inline: 12px;
  }

  .permission-header-row {
    grid-template-columns: minmax(0, 1fr);
  }

  .permission-refresh {
    width: 100%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .permission-management-view *,
  .permission-management-view *::before,
  .permission-management-view *::after {
    scroll-behavior: auto !important;
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
  }
}
</style>
