export const GAME_PERMISSION_KEY = "games";
export const GAME_LEADERBOARD_PERMISSION_KEY = "games-leaderboard";
export const LEGACY_GAME_PERMISSION_KEYS = Object.freeze([
  "minesweeper",
  "reaction-test",
  "game-2048",
  "sliding-puzzle",
  "memory-match",
  "tetris",
  "lights-out",
  "sudoku"
]);
export const LEGACY_GAME_LEADERBOARD_PERMISSION_KEYS = Object.freeze([
  "minesweeper-leaderboard",
  "reaction-test-leaderboard",
  "game-2048-leaderboard",
  "sliding-puzzle-leaderboard",
  "memory-match-leaderboard",
  "tetris-leaderboard",
  "lights-out-leaderboard",
  "sudoku-leaderboard"
]);
const LEGACY_GAME_MENU_KEY_SET = new Set([
  ...LEGACY_GAME_PERMISSION_KEYS,
  ...LEGACY_GAME_LEADERBOARD_PERMISSION_KEYS
]);

export const MENU_CATALOG = [
  {
    key: "home",
    path: "/",
    label: "主页",
    description: "时钟与日历",
    type: "page",
    iconName: "Home",
    sortOrder: 10
  },
  {
    key: "holiday-override-edit",
    path: "",
    parentKey: "home",
    label: "日历：假期设置操作",
    description: "控制是否可以在日历中新增、修改或删除公司假期与排班",
    type: "action",
    visibleInSidebar: false,
    iconName: "Settings",
    sortOrder: 20
  },
  {
    key: GAME_PERMISSION_KEY,
    path: "",
    label: "小游戏",
    description: "控制是否可以访问全部休闲小游戏",
    type: "page",
    visibleInSidebar: false,
    iconName: "Gamepad2",
    sortOrder: 22
  },
  {
    key: GAME_LEADERBOARD_PERMISSION_KEY,
    path: "",
    parentKey: GAME_PERMISSION_KEY,
    label: "小游戏：查看排行榜",
    description: "控制是否可以查看全部小游戏的用户排行榜",
    type: "action",
    visibleInSidebar: false,
    iconName: "Trophy",
    sortOrder: 24
  },
  {
    key: "daily",
    path: "",
    label: "日常工作",
    description: "日报、天气、饮食和资讯",
    type: "group",
    iconName: "Folder",
    sortOrder: 30
  },
  {
    key: "doc-schedule",
    path: "/doc-schedule",
    parentKey: "daily",
    label: "工作日报",
    description: "直接打字记录和待办",
    type: "page",
    iconName: "Notebook",
    sortOrder: 40
  },
  {
    key: "calendar",
    path: "/calendar",
    parentKey: "daily",
    label: "日历",
    description: "按年、月、周、日查看日期、班休和待办",
    type: "page",
    iconName: "CalendarDays",
    sortOrder: 42
  },
  {
    key: "personal-todo",
    path: "/personal-todo",
    parentKey: "daily",
    label: "个人待办",
    description: "四象限个人待办管理，按天记录",
    type: "page",
    iconName: "ListChecks",
    sortOrder: 45
  },
  {
    key: "notes",
    path: "/notes",
    parentKey: "daily",
    label: "记事本",
    description: "随手记录，自动保存与分级标题",
    type: "page",
    iconName: "NotebookPen",
    sortOrder: 46
  },
  {
    key: "accounting",
    path: "/accounting",
    parentKey: "daily",
    label: "日常记账",
    description: "快捷记录收支，按日期查看账单",
    type: "page",
    iconName: "WalletCards",
    sortOrder: 47
  },
  {
    key: "weather",
    path: "/weather",
    parentKey: "daily",
    label: "天气预报",
    description: "实时天气与未来七天预测",
    type: "page",
    iconName: "CloudSun",
    sortOrder: 50
  },
  {
    key: "menstrual-cycle",
    path: "/menstrual-cycle",
    parentKey: "daily",
    label: "经期记录",
    description: "本人经期、每日感受与历史记录",
    type: "page",
    iconName: "CalendarHeart",
    sortOrder: 49
  },
  {
    key: "pixel-pet",
    path: "/pixel-pet",
    parentKey: "daily",
    label: "宠物小屋",
    description: "从神秘蛋开始，陪伴像素小伙伴成长",
    type: "page",
    iconName: "Egg",
    sortOrder: 61
  },
  {
    key: "food-wheel",
    path: "/food-wheel",
    parentKey: "daily",
    label: "今日吃什么",
    description: "转盘随机决定今天吃什么",
    type: "page",
    iconName: "Sparkles",
    sortOrder: 60
  },
  {
    key: "ai-news",
    path: "/ai-news",
    parentKey: "daily",
    label: "每日资讯",
    description: "今日要闻、平台热榜与 AI 早报",
    type: "page",
    iconName: "Newspaper",
    sortOrder: 70
  },
  {
    key: "dev-guide",
    path: "/dev-guide",
    parentKey: "daily",
    label: "开发指南",
    description: "OpenCode 快捷键与 Git 约定式提交速查",
    type: "page",
    iconName: "BookOpen",
    sortOrder: 75
  },
  {
    key: "tools",
    path: "",
    label: "工具箱",
    description: "AI 对话、格式化和单位转化",
    type: "group",
    iconName: "Wrench",
    sortOrder: 80
  },
  {
    key: "ai-chat",
    path: "/ai-chat",
    parentKey: "tools",
    label: "AI 对话",
    description: "使用 DeepSeek 或智谱 GLM 进行多轮对话",
    type: "page",
    iconName: "MessageSquareText",
    sortOrder: 85
  },
  {
    key: "formatter",
    path: "/formatter",
    parentKey: "tools",
    label: "格式化",
    description: "代码与数据格式化",
    type: "page",
    iconName: "Braces",
    sortOrder: 90
  },
  {
    key: "text-diff",
    path: "/text-diff",
    parentKey: "tools",
    label: "差异对比",
    description: "文件、文本与 JSON 差异比较及定位",
    type: "page",
    iconName: "FileDiff",
    sortOrder: 95
  },
  {
    key: "conversion",
    path: "/conversion",
    parentKey: "tools",
    label: "转化",
    description: "常用单位、时间与数字转化",
    type: "page",
    iconName: "ArrowLeftRight",
    sortOrder: 100
  },
  {
    key: "page-cycle",
    path: "/page-cycle",
    parentKey: "tools",
    label: "页面周期访问",
    description: "在当前页面内按配置打开、停留和关闭文章",
    type: "page",
    iconName: "BookOpen",
    sortOrder: 105
  },
  {
    key: "market",
    path: "",
    label: "行情数据",
    description: "股票与基金行情",
    type: "group",
    iconName: "TrendingUp",
    sortOrder: 110
  },
  {
    key: "stock",
    path: "/stock",
    parentKey: "market",
    label: "股票实时",
    description: "实时查看指定股票行情",
    type: "page",
    visibleInSidebar: false,
    iconName: "TrendingUp",
    sortOrder: 120
  },
  {
    key: "system",
    path: "",
    label: "系统管理",
    description: "用户、角色与权限配置",
    type: "group",
    iconName: "Settings",
    sortOrder: 130
  },
  {
    key: "admin-user-data",
    path: "/admin/user-data",
    parentKey: "system",
    label: "用户数据",
    description: "只读查看全体用户的日报、待办与记账数据",
    type: "page",
    iconName: "Database",
    sortOrder: 140
  },
  {
    key: "users",
    path: "/users",
    parentKey: "system",
    label: "权限管理",
    description: "管理用户、角色和菜单权限",
    type: "page",
    iconName: "Users",
    sortOrder: 150
  }
];

export const MENU_KEYS = [];
export const DEFAULT_USER_MENU_KEYS = [];
export const MENU_KEY_SET = new Set();
export const MENU_BY_KEY = new Map();

export function syncGlobalMenuConstants(dbMenus) {
  const mergedMenus = (Array.isArray(dbMenus) ? dbMenus : [])
    .filter((menu) => !LEGACY_GAME_MENU_KEY_SET.has(menu.key || menu.menu_key));
  const receivedKeys = new Set(mergedMenus.map((menu) => menu.key || menu.menu_key));
  for (const builtInMenu of MENU_CATALOG.filter((menu) => menu.type !== "group")) {
    if (!receivedKeys.has(builtInMenu.key)) {
      mergedMenus.push({
        ...builtInMenu,
        icon: builtInMenu.iconName || ""
      });
    }
  }
  mergedMenus.sort((left, right) => {
    const leftOrder = left.sortOrder ?? left.sort_order ?? 9999;
    const rightOrder = right.sortOrder ?? right.sort_order ?? 9999;
    return leftOrder - rightOrder;
  });

  const dbKeys = mergedMenus.map(m => m.key || m.menu_key);
  
  MENU_KEYS.length = 0;
  MENU_KEYS.push(...dbKeys);
  
  MENU_KEY_SET.clear();
  dbKeys.forEach(k => MENU_KEY_SET.add(k));
  
  DEFAULT_USER_MENU_KEYS.length = 0;
  const defaults = dbKeys.filter(k => ![
    "system",
    "users",
    "holiday-override-edit",
    "ai-chat",
    GAME_PERMISSION_KEY,
    GAME_LEADERBOARD_PERMISSION_KEY
  ].includes(k));
  DEFAULT_USER_MENU_KEYS.push(...defaults);
  
  MENU_BY_KEY.clear();
  mergedMenus.forEach(m => {
    const key = m.key || m.menu_key;
    const parentKey = m.parentKey !== undefined ? m.parentKey : m.parent_key;
    const visibleInSidebar = m.visibleInSidebar !== undefined ? m.visibleInSidebar : m.visible_in_sidebar;
    const sortOrder = m.sortOrder !== undefined ? m.sortOrder : m.sort_order;
    MENU_BY_KEY.set(key, {
      key,
      path: m.path,
      label: m.label,
      description: m.description,
      parentKey: parentKey || undefined,
      type: m.type,
      iconName: m.icon || m.iconName || "",
      visibleInSidebar: visibleInSidebar !== 0 && visibleInSidebar !== false,
      sortOrder: sortOrder || 9999
    });
  });

  return mergedMenus;
}

// 首次加载模块时，用默认预置菜单填充
syncGlobalMenuConstants(MENU_CATALOG);

export const SYSTEM_ROLE_KEYS = ["super_admin", "user"];

export const HOUSE_COMPANION_ID = "house-companion";
export const SIDEBAR_PET_CATALOG = Object.freeze([
  { id: HOUSE_COMPANION_ID, displayName: "我的养成伙伴", description: "展示本人的小屋陪伴对象，仍需宠物小屋访问权限。" },
  { id: "yier-bubu", displayName: "Yier & Bubu" },
  { id: "kabi", displayName: "卡比兽" },
  { id: "pearl-idol", displayName: "萨勒芬妮Q版" },
  { id: "tide-muse", displayName: "萨勒芬妮" },
  { id: "mini-elon", displayName: "Mini Elon" }
]);
export const SIDEBAR_PET_IDS = Object.freeze(SIDEBAR_PET_CATALOG.map((pet) => pet.id));
export const LEGACY_SIDEBAR_PET_IDS = Object.freeze(SIDEBAR_PET_IDS.filter(id => id !== HOUSE_COMPANION_ID));
const SIDEBAR_PET_ID_SET = new Set(SIDEBAR_PET_IDS);
const SIDEBAR_PET_GLOBAL_SETTING_KEY = "sidebar_pet_global_visible";
const CODEX_QUOTA_GLOBAL_SETTING_KEY = "codex_quota_global_visible";
const CODEX_QUOTA_REFRESH_MINUTES_SETTING_KEY = "codex_quota_refresh_minutes";
const THEME_SCHEDULE_SETTING_KEY = "theme_schedule";
export const CODEX_QUOTA_REFRESH_MINUTES_DEFAULT = 3;
export const CODEX_QUOTA_REFRESH_MINUTES_MIN = 1;
export const CODEX_QUOTA_REFRESH_MINUTES_MAX = 60;
export const THEME_SCHEDULE_DEFAULT = Object.freeze({
  enabled: false,
  darkStart: "19:00",
  darkEnd: "07:00",
  timeZone: "Asia/Shanghai"
});

const TIME_TEXT_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function normalizeStoredThemeSchedule(value) {
  let parsed = value;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      parsed = null;
    }
  }

  if (!parsed || typeof parsed !== "object") {
    return { ...THEME_SCHEDULE_DEFAULT };
  }

  const darkStart = TIME_TEXT_PATTERN.test(parsed.darkStart)
    ? parsed.darkStart
    : THEME_SCHEDULE_DEFAULT.darkStart;
  const darkEnd = TIME_TEXT_PATTERN.test(parsed.darkEnd)
    ? parsed.darkEnd
    : THEME_SCHEDULE_DEFAULT.darkEnd;

  if (darkStart === darkEnd) {
    return { ...THEME_SCHEDULE_DEFAULT };
  }

  return {
    enabled: parsed.enabled === true,
    darkStart,
    darkEnd,
    timeZone: THEME_SCHEDULE_DEFAULT.timeZone
  };
}

const ROLE_KEY_PATTERN = /^[A-Za-z0-9_-]{2,32}$/;
const ROLE_STATUSES = ["active", "disabled"];

export function normalizeSidebarPetIds(value, fallback = LEGACY_SIDEBAR_PET_IDS) {
  let input = value;
  if (typeof input === "string") {
    try {
      input = JSON.parse(input);
    } catch {
      input = undefined;
    }
  }

  const source = Array.isArray(input) ? input : fallback;
  return SIDEBAR_PET_IDS.filter((id) => source.includes(id) && SIDEBAR_PET_ID_SET.has(id));
}

function resolveSidebarPetIds(input = {}, current = null) {
  if (Array.isArray(input.sidebarPetIds)) {
    return normalizeSidebarPetIds(input.sidebarPetIds, []);
  }
  if (input.showSidebarPet === false) {
    return [];
  }
  if (input.showSidebarPet === true && normalizeSidebarPetIds(current?.sidebarPetIds, []).length === 0) {
    return [...LEGACY_SIDEBAR_PET_IDS];
  }
  return normalizeSidebarPetIds(current?.sidebarPetIds, LEGACY_SIDEBAR_PET_IDS);
}

function normalizeLegacyMenuKey(menuKey) {
  if (LEGACY_GAME_PERMISSION_KEYS.includes(menuKey)) {
    return GAME_PERMISSION_KEY;
  }
  if (LEGACY_GAME_LEADERBOARD_PERMISSION_KEYS.includes(menuKey)) {
    return GAME_LEADERBOARD_PERMISSION_KEY;
  }
  return menuKey;
}

function buildEffectiveMenuParentMap(menuLayout = []) {
  const requestedParents = new Map();
  (Array.isArray(menuLayout) ? menuLayout : []).forEach((entry) => {
    const key = normalizeLegacyMenuKey(String(entry?.key || ""));
    if (!MENU_KEY_SET.has(key)) return;
    requestedParents.set(key, entry?.parentKey ? String(entry.parentKey) : null);
  });

  const parentMap = new Map();
  for (const menuKey of MENU_KEYS) {
    const item = MENU_BY_KEY.get(menuKey);
    if (!item) continue;

    if (item.type === "group" || menuKey === "home") {
      parentMap.set(menuKey, null);
      continue;
    }

    if (item.type === "action") {
      parentMap.set(menuKey, item.parentKey || null);
      continue;
    }

    const requestedParentKey = requestedParents.get(menuKey);
    const requestedParent = requestedParentKey ? MENU_BY_KEY.get(requestedParentKey) : null;
    parentMap.set(
      menuKey,
      requestedParent?.type === "group" ? requestedParentKey : (item.parentKey || null)
    );
  }
  return parentMap;
}

export function normalizeMenuLayout(menuLayout = []) {
  const inputByKey = new Map(
    (Array.isArray(menuLayout) ? menuLayout : []).map((entry) => [normalizeLegacyMenuKey(String(entry?.key || "")), entry])
  );
  const parentMap = buildEffectiveMenuParentMap(menuLayout);
  return MENU_KEYS.map((key, index) => ({
    key,
    parentKey: parentMap.get(key) || null,
    sortOrder: Number.isFinite(Number(inputByKey.get(key)?.sortOrder))
      ? Number(inputByKey.get(key).sortOrder)
      : index * 10
  }));
}

export function normalizeRoleKey(value, fallback = "user") {
  const roleKey = String(value || "").trim();
  return roleKey || fallback;
}

export function validateRoleKey(value) {
  const roleKey = normalizeRoleKey(value, "");

  if (!ROLE_KEY_PATTERN.test(roleKey)) {
    return "角色标识需要为 2-32 位字母、数字、下划线或短横线。";
  }

  return "";
}

export function normalizeRoleStatus(value) {
  return ROLE_STATUSES.includes(value) ? value : "active";
}

export function normalizeMenuKeys(menuKeys, options = {}) {
  const rawKeys = (Array.isArray(menuKeys) ? menuKeys : []).map(normalizeLegacyMenuKey);
  const parentMap = buildEffectiveMenuParentMap(options.menuLayout);
  const selectedKeys = new Set();

  function addWithAncestors(menuKey) {
    if (!MENU_KEY_SET.has(menuKey) || selectedKeys.has(menuKey)) {
      return;
    }

    const parentKey = parentMap.get(menuKey);
    if (parentKey) {
      addWithAncestors(parentKey);
    }

    selectedKeys.add(menuKey);
  }

  rawKeys.forEach((key) => {
    addWithAncestors(key);
  });

  selectedKeys.add("home");

  if (options.includeAll) {
    for (const mk of MENU_KEYS) {
      selectedKeys.add(mk);
    }
  }

  const rawOrder = new Map(rawKeys.map((key, index) => [key, index]));
  rawOrder.set("home", -1);
  const catalogOrder = new Map(MENU_KEYS.map((key, index) => [key, index]));
  const result = [];
  const visited = new Set();

  function visit(parentKey = null) {
    MENU_KEYS
      .filter((key) => selectedKeys.has(key) && !visited.has(key) && (parentMap.get(key) || null) === parentKey)
      .sort((left, right) => {
        const leftOrder = rawOrder.has(left) ? rawOrder.get(left) : Number.MAX_SAFE_INTEGER;
        const rightOrder = rawOrder.has(right) ? rawOrder.get(right) : Number.MAX_SAFE_INTEGER;
        return leftOrder - rightOrder || catalogOrder.get(left) - catalogOrder.get(right);
      })
      .forEach((key) => {
        visited.add(key);
        result.push(key);
        visit(key);
      });
  }

  visit(null);
  MENU_KEYS.forEach((key) => {
    if (selectedKeys.has(key) && !visited.has(key)) result.push(key);
  });
  return result;
}

export function getDefaultRoleMenuKeys(roleKey) {
  return roleKey === "super_admin" ? [...MENU_KEYS] : [...DEFAULT_USER_MENU_KEYS];
}

export function getDefaultRoleMenuSortOrder(roleKey, menuKey, index) {
  if (menuKey === GAME_PERMISSION_KEY) {
    return 12;
  }
  if (menuKey === GAME_LEADERBOARD_PERMISSION_KEY) {
    return 14;
  }
  if (menuKey === "calendar") {
    return roleKey === "super_admin" ? 32 : 23;
  }
  if (menuKey === "personal-todo") {
    return roleKey === "super_admin" ? 115 : 25;
  }
  if (menuKey === "notes") {
    return roleKey === "super_admin" ? 116 : 26;
  }
  if (menuKey === "accounting") {
    return roleKey === "super_admin" ? 117 : 27;
  }
  if (menuKey === "pixel-pet") {
    return roleKey === "super_admin" ? 121 : 31;
  }
  if (menuKey === "menstrual-cycle") {
    return roleKey === "super_admin" ? 119 : 29;
  }
  if (menuKey === "dev-guide") {
    return roleKey === "super_admin" ? 65 : 55;
  }
  if (menuKey === "page-cycle") {
    return roleKey === "super_admin" ? 105 : 85;
  }
  if (menuKey === "text-diff") {
    return roleKey === "super_admin" ? 95 : 75;
  }
  const defaultKeys = getDefaultRoleMenuKeys(roleKey);
  const guideIndex = defaultKeys.indexOf("dev-guide");
  const hiddenGameItemsBefore = defaultKeys
    .slice(0, index)
    .filter((key) => [GAME_PERMISSION_KEY, GAME_LEADERBOARD_PERMISSION_KEY].includes(key))
    .length;
  const personalTodoItemsBefore = defaultKeys
    .slice(0, index)
    .filter((key) => key === "personal-todo")
    .length;
  const accountingItemsBefore = defaultKeys
    .slice(0, index)
    .filter((key) => key === "accounting")
    .length;
  const originalIndex = index
    - hiddenGameItemsBefore
    - defaultKeys.slice(0, index).filter((key) => key === "calendar").length
    - personalTodoItemsBefore
    - accountingItemsBefore
    - defaultKeys.slice(0, index).filter((key) => key === "notes").length
    - defaultKeys.slice(0, index).filter((key) => key === "menstrual-cycle").length
    - defaultKeys.slice(0, index).filter((key) => key === "page-cycle").length
    - defaultKeys.slice(0, index).filter((key) => key === "text-diff").length
    - defaultKeys.slice(0, index).filter((key) => key === "pixel-pet").length
    - (guideIndex >= 0 && index > guideIndex ? 1 : 0);
  return originalIndex * 10;
}

export function createDefaultRole(roleKey) {
  if (roleKey === "super_admin") {
    return {
      key: "super_admin",
      name: "超级管理员",
      description: "拥有全部菜单和管理权限，默认保留给 MAMA。",
      status: "active",
      isSystem: true,
      showSidebarPet: true,
      sidebarPetIds: [...LEGACY_SIDEBAR_PET_IDS],
      menuKeys: [...MENU_KEYS]
    };
  }

  return {
    key: "user",
    name: "普通用户",
    description: "默认业务用户，可使用基础业务菜单。",
    status: "active",
    isSystem: true,
    showSidebarPet: true,
    sidebarPetIds: [...LEGACY_SIDEBAR_PET_IDS],
    menuKeys: [...DEFAULT_USER_MENU_KEYS]
  };
}

export function getRolePermissions(role, menuKeys = [], menuLayout = []) {
  const roleKey = role?.key || role?.role || "";
  const isSuperAdmin = roleKey === "super_admin";

  let keys = normalizeMenuKeys(menuKeys, { menuLayout });
  if (isSuperAdmin) {
    const result = [...keys];
    for (const mk of MENU_KEYS) {
      if (!result.includes(mk)) {
        result.push(mk);
      }
    }
    keys = result;
  }

  const sidebarPetIds = resolveSidebarPetIds(role);
  return {
    canManageUsers: isSuperAdmin,
    canManageRoles: isSuperAdmin,
    canManageMenuPermissions: isSuperAdmin,
    showSidebarPet: sidebarPetIds.length > 0,
    sidebarPetIds,
    menuKeys: keys,
    menuLayout: normalizeMenuLayout(menuLayout)
  };
}

export class MemoryRoleStore {
  constructor() {
    this.roles = new Map();
    this.menuPermissions = new Map();
    this.menuLayouts = new Map();
    this.globalSidebarPetVisible = true;
    this.globalCodexQuotaVisible = true;
    this.globalCodexQuotaRefreshMinutes = CODEX_QUOTA_REFRESH_MINUTES_DEFAULT;
    this.globalThemeSchedule = { ...THEME_SCHEDULE_DEFAULT };
    for (const roleKey of SYSTEM_ROLE_KEYS) {
      const role = createDefaultRole(roleKey);
      this.roles.set(role.key, {
        ...role,
        createdAt: new Date(),
        updatedAt: new Date()
      });
      this.menuPermissions.set(role.key, new Set(role.menuKeys));
      this.menuLayouts.set(role.key, normalizeMenuLayout());
    }

    this.menus = new Map();
    for (const menu of MENU_CATALOG) {
      this.menus.set(menu.key, {
        key: menu.key,
        label: menu.label,
        description: menu.description,
        parentKey: menu.parentKey || null,
        type: menu.type || "page",
        path: menu.path || "",
        icon: menu.iconName || "",
        visibleInSidebar: menu.visibleInSidebar !== false ? 1 : 0,
        sortOrder: menu.sortOrder || 9999,
        updatedAt: new Date().toISOString()
      });
    }
  }

  async ensureDefaults() {
    for (const roleKey of SYSTEM_ROLE_KEYS) {
      if (!this.roles.has(roleKey)) {
        const role = createDefaultRole(roleKey);
        this.roles.set(role.key, {
          ...role,
          createdAt: new Date(),
          updatedAt: new Date()
        });
      }

      if (!this.menuPermissions.has(roleKey)) {
        this.menuPermissions.set(roleKey, new Set(getDefaultRoleMenuKeys(roleKey)));
      }
      if (!this.menuLayouts.has(roleKey)) {
        this.menuLayouts.set(roleKey, normalizeMenuLayout());
      }
    }
  }

  async list() {
    await this.ensureDefaults();
    return [...this.roles.values()].sort((left, right) => {
      if (left.key === "super_admin") return -1;
      if (right.key === "super_admin") return 1;
      if (left.key === "user") return -1;
      if (right.key === "user") return 1;
      return left.key.localeCompare(right.key);
    });
  }

  async findByKey(roleKey) {
    await this.ensureDefaults();
    return this.roles.get(normalizeRoleKey(roleKey)) ?? null;
  }

  async create(role) {
    await this.ensureDefaults();
    const now = new Date();
    const saved = {
      key: normalizeRoleKey(role.key),
      name: String(role.name || role.key).trim().slice(0, 64),
      description: String(role.description || "").trim().slice(0, 255),
      status: normalizeRoleStatus(role.status),
      isSystem: false,
      sidebarPetIds: resolveSidebarPetIds(role),
      showSidebarPet: resolveSidebarPetIds(role).length > 0,
      createdAt: now,
      updatedAt: now
    };
    this.roles.set(saved.key, saved);
    const menuLayout = normalizeMenuLayout(role.menuLayout);
    this.menuLayouts.set(saved.key, menuLayout);
    this.menuPermissions.set(saved.key, new Set(normalizeMenuKeys(role.menuKeys, { menuLayout })));
    return saved;
  }

  async update(roleKey, updates) {
    await this.ensureDefaults();
    const key = normalizeRoleKey(roleKey);
    const current = this.roles.get(key);
    if (!current) {
      return null;
    }

    const sidebarPetIds = resolveSidebarPetIds(updates, current);
    const next = {
      ...current,
      name: String(updates.name ?? current.name).trim().slice(0, 64),
      description: String(updates.description ?? current.description ?? "").trim().slice(0, 255),
      status: current.isSystem ? "active" : normalizeRoleStatus(updates.status ?? current.status),
      showSidebarPet: sidebarPetIds.length > 0,
      sidebarPetIds,
      updatedAt: new Date()
    };
    this.roles.set(key, next);

    if (Array.isArray(updates.menuKeys)) {
      await this.setMenuKeys(key, updates.menuKeys, updates.menuLayout);
    }

    return next;
  }

  async disable(roleKey) {
    return this.update(roleKey, { status: "disabled" });
  }

  async getMenuKeys(roleKey) {
    await this.ensureDefaults();
    const key = normalizeRoleKey(roleKey);
    const menuLayout = await this.getMenuLayout(key);
    const dbKeys = normalizeMenuKeys([...(this.menuPermissions.get(key) ?? [])], { menuLayout });
    if (key === "super_admin") {
      const result = [...dbKeys];
      for (const mk of MENU_KEYS) {
        if (!result.includes(mk)) {
          result.push(mk);
        }
      }
      return result;
    }
    return dbKeys;
  }

  async getMenuLayout(roleKey) {
    await this.ensureDefaults();
    const key = normalizeRoleKey(roleKey);
    return normalizeMenuLayout(this.menuLayouts.get(key));
  }

  async setMenuKeys(roleKey, menuKeys, menuLayout) {
    await this.ensureDefaults();
    const key = normalizeRoleKey(roleKey);
    const layout = Array.isArray(menuLayout)
      ? normalizeMenuLayout(menuLayout)
      : await this.getMenuLayout(key);
    const normalized = normalizeMenuKeys(menuKeys, {
      includeAll: key === "super_admin",
      menuLayout: layout
    });
    const orderMap = new Map(normalized.map((menuKey, index) => [menuKey, index * 10]));
    this.menuLayouts.set(key, layout.map((entry) => ({
      ...entry,
      sortOrder: orderMap.has(entry.key) ? orderMap.get(entry.key) : entry.sortOrder
    })));
    this.menuPermissions.set(key, new Set(normalized));
    return normalized;
  }

  async getGlobalSidebarPetVisible() {
    return this.globalSidebarPetVisible;
  }

  async setGlobalSidebarPetVisible(visible) {
    this.globalSidebarPetVisible = visible === true;
    return this.globalSidebarPetVisible;
  }

  async getGlobalCodexQuotaVisible() {
    return this.globalCodexQuotaVisible;
  }

  async setGlobalCodexQuotaVisible(visible) {
    this.globalCodexQuotaVisible = visible === true;
    return this.globalCodexQuotaVisible;
  }

  async getGlobalCodexQuotaRefreshMinutes() {
    return this.globalCodexQuotaRefreshMinutes;
  }

  async setGlobalCodexQuotaRefreshMinutes(minutes) {
    this.globalCodexQuotaRefreshMinutes = minutes;
    return this.globalCodexQuotaRefreshMinutes;
  }

  async getGlobalThemeSchedule() {
    return { ...this.globalThemeSchedule };
  }

  async setGlobalThemeSchedule(schedule) {
    this.globalThemeSchedule = normalizeStoredThemeSchedule(schedule);
    return { ...this.globalThemeSchedule };
  }

  async listMenus() {
    await this.ensureDefaults();
    const list = [...this.menus.values()].sort((a, b) => (a.sortOrder || 9999) - (b.sortOrder || 9999));
    return syncGlobalMenuConstants(list);
  }

  async updateMenu(menuKey, updates) {
    await this.ensureDefaults();
    const current = this.menus.get(menuKey);
    if (!current) {
      return null;
    }
    const label = String(updates?.label || "").trim().slice(0, 128);
    const description = String(updates?.description || "").trim().slice(0, 255);
    const fixedParentKey = menuKey === GAME_LEADERBOARD_PERMISSION_KEY
      ? GAME_PERMISSION_KEY
      : menuKey === GAME_PERMISSION_KEY ? null : undefined;
    const parentKey = fixedParentKey !== undefined
      ? fixedParentKey
      : updates?.parentKey !== undefined
        ? (updates.parentKey ? String(updates.parentKey).trim().slice(0, 64) : null)
        : current.parentKey;
    const icon = updates?.icon !== undefined ? String(updates.icon || "").trim().slice(0, 64) : current.icon;
    const isPermanentlyHidden = [GAME_PERMISSION_KEY, GAME_LEADERBOARD_PERMISSION_KEY].includes(menuKey);
    const visibleInSidebar = isPermanentlyHidden
      ? 0
      : updates?.visibleInSidebar !== undefined
        ? (updates.visibleInSidebar ? 1 : 0)
        : current.visibleInSidebar;
    const sortOrder = updates?.sortOrder !== undefined ? Number(updates.sortOrder) : current.sortOrder;

    if (!label) {
      const error = new Error("菜单名称不能为空。");
      error.status = 400;
      throw error;
    }
    const next = {
      ...current,
      label,
      description,
      parentKey,
      icon,
      visibleInSidebar,
      sortOrder,
      updatedAt: new Date().toISOString()
    };
    this.menus.set(menuKey, next);
    await this.listMenus();
    return next;
  }

  async createMenu(menu) {
    await this.ensureDefaults();
    const key = String(menu?.key || "").trim();
    const label = String(menu?.label || "").trim().slice(0, 128);
    const description = String(menu?.description || "").trim().slice(0, 255);
    const parentKey = menu?.parentKey ? String(menu.parentKey).trim().slice(0, 64) : null;
    const type = String(menu?.type || "group").trim();
    const path = String(menu?.path || "").trim().slice(0, 255);
    const icon = String(menu?.icon || "").trim().slice(0, 64);
    const visibleInSidebar = menu?.visibleInSidebar !== false ? 1 : 0;
    const sortOrder = menu?.sortOrder !== undefined ? Number(menu.sortOrder) : 9999;

    if (!key || !/^[A-Za-z0-9_-]{2,64}$/.test(key)) {
      const error = new Error("菜单标识格式不正确，需为 2-64 位字母、数字、下划线或短横线。");
      error.status = 400;
      throw error;
    }
    if (!label) {
      const error = new Error("菜单展示名不能为空。");
      error.status = 400;
      throw error;
    }
    if (this.menus.has(key)) {
      const error = new Error("该菜单标识已存在。");
      error.status = 400;
      throw error;
    }

    const saved = {
      key,
      label,
      description,
      parentKey,
      type,
      path,
      icon,
      visibleInSidebar,
      sortOrder,
      updatedAt: new Date().toISOString()
    };
    this.menus.set(key, saved);
    await this.listMenus();
    return saved;
  }

  async deleteMenu(menuKey) {
    await this.ensureDefaults();
    const key = String(menuKey || "").trim();

    if (!this.menus.has(key)) {
      return null;
    }

    const target = this.menus.get(key);
    const isBuiltIn = MENU_CATALOG.some(m => m.key === key);
    if (isBuiltIn && target.type !== "group") {
      const error = new Error("系统内置的功能页面或操作项不能删除。");
      error.status = 400;
      throw error;
    }

    if (target.type === "group") {
      for (const [mk, item] of this.menus.entries()) {
        if (item.parentKey === key) {
          this.menus.set(mk, { ...item, parentKey: null });
        }
      }
    }

    this.menus.delete(key);
    await this.listMenus();
    return true;
  }
}

export class MySqlRoleStore {
  constructor(pool) {
    this.pool = pool;
    this.readyPromise = null;
  }

  async ensureDefaults() {
    if (!this.readyPromise) {
      this.readyPromise = this.ensureTables();
    }
    return this.readyPromise;
  }

  async ensureTables() {
    await this.pool.execute(`
      CREATE TABLE IF NOT EXISTS roles (
        role_key VARCHAR(32) NOT NULL PRIMARY KEY,
        name VARCHAR(64) NOT NULL,
        description VARCHAR(255) NOT NULL DEFAULT '',
        status ENUM('active', 'disabled') NOT NULL DEFAULT 'active',
        is_system TINYINT(1) NOT NULL DEFAULT 0,
        show_sidebar_pet TINYINT(1) NOT NULL DEFAULT 1,
        sidebar_pet_ids VARCHAR(255) NOT NULL DEFAULT '__legacy__',
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX idx_roles_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await this.pool.execute(`
      CREATE TABLE IF NOT EXISTS role_menu_permissions (
        role_key VARCHAR(32) NOT NULL,
        menu_key VARCHAR(64) NOT NULL,
        parent_key VARCHAR(64) NULL,
        can_access TINYINT(1) NOT NULL DEFAULT 1,
        sort_order INT NOT NULL DEFAULT 9999,
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (role_key, menu_key),
        INDEX idx_role_menu_permissions_menu_key (menu_key)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await this.pool.execute(`
      CREATE TABLE IF NOT EXISTS app_settings (
        setting_key VARCHAR(64) NOT NULL PRIMARY KEY,
        setting_value VARCHAR(255) NOT NULL,
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await this.pool.execute(
      `INSERT INTO app_settings (setting_key, setting_value, updated_at)
       VALUES (:settingKey, 'true', NOW(3))
       ON DUPLICATE KEY UPDATE setting_key = setting_key`,
      { settingKey: SIDEBAR_PET_GLOBAL_SETTING_KEY }
    );

    await this.pool.execute(
      `INSERT INTO app_settings (setting_key, setting_value, updated_at)
       VALUES (:settingKey, 'true', NOW(3))
       ON DUPLICATE KEY UPDATE setting_key = setting_key`,
      { settingKey: CODEX_QUOTA_GLOBAL_SETTING_KEY }
    );

    await this.pool.execute(
      `INSERT INTO app_settings (setting_key, setting_value, updated_at)
       VALUES (:settingKey, :settingValue, NOW(3))
       ON DUPLICATE KEY UPDATE setting_key = setting_key`,
      {
        settingKey: CODEX_QUOTA_REFRESH_MINUTES_SETTING_KEY,
        settingValue: String(CODEX_QUOTA_REFRESH_MINUTES_DEFAULT)
      }
    );

    await this.pool.execute(
      `INSERT INTO app_settings (setting_key, setting_value, updated_at)
       VALUES (:settingKey, :settingValue, NOW(3))
       ON DUPLICATE KEY UPDATE setting_key = setting_key`,
      {
        settingKey: THEME_SCHEDULE_SETTING_KEY,
        settingValue: JSON.stringify(THEME_SCHEDULE_DEFAULT)
      }
    );

    try {
      const [cols] = await this.pool.execute("SHOW COLUMNS FROM role_menu_permissions LIKE 'sort_order'");
      if (cols.length === 0) {
        await this.pool.execute("ALTER TABLE role_menu_permissions ADD COLUMN sort_order INT NOT NULL DEFAULT 9999 AFTER can_access");
      }
    } catch (e) {
      // ignore
    }

    try {
      const [cols] = await this.pool.execute("SHOW COLUMNS FROM role_menu_permissions LIKE 'parent_key'");
      if (cols.length === 0) {
        await this.pool.execute("ALTER TABLE role_menu_permissions ADD COLUMN parent_key VARCHAR(64) NULL AFTER menu_key");
      }
    } catch (e) {
      // ignore
    }

    try {
      const [cols] = await this.pool.execute("SHOW COLUMNS FROM roles LIKE 'show_sidebar_pet'");
      if (cols.length === 0) {
        await this.pool.execute("ALTER TABLE roles ADD COLUMN show_sidebar_pet TINYINT(1) NOT NULL DEFAULT 1 AFTER is_system");
      }
    } catch (e) {
      // ignore
    }

    try {
      const [cols] = await this.pool.execute("SHOW COLUMNS FROM roles LIKE 'sidebar_pet_ids'");
      if (cols.length === 0) {
        await this.pool.execute("ALTER TABLE roles ADD COLUMN sidebar_pet_ids VARCHAR(255) NOT NULL DEFAULT '__legacy__' AFTER show_sidebar_pet");
      }
      await this.pool.execute(
        "UPDATE roles SET sidebar_pet_ids = IF(show_sidebar_pet = 0, '[]', :allPetIds) WHERE sidebar_pet_ids = '__legacy__'",
        { allPetIds: JSON.stringify(LEGACY_SIDEBAR_PET_IDS) }
      );
    } catch (e) {
      // ignore
    }

    for (const roleKey of SYSTEM_ROLE_KEYS) {
      const role = createDefaultRole(roleKey);
      await this.pool.execute(
        `INSERT INTO roles
          (role_key, name, description, status, is_system, show_sidebar_pet, sidebar_pet_ids, created_at, updated_at)
         VALUES
          (:key, :name, :description, 'active', 1, :showSidebarPet, :sidebarPetIdsJson, NOW(3), NOW(3))
         ON DUPLICATE KEY UPDATE
          name = VALUES(name),
          description = VALUES(description),
          status = 'active',
          is_system = 1,
          updated_at = NOW(3)`,
        { ...role, sidebarPetIdsJson: JSON.stringify(role.sidebarPetIds) }
      );

      // Historical databases can have different tool ordering. Insert only the
      // new menu between its existing neighbours without rewriting their order.
      const [toolOrders] = await this.pool.execute(
        `SELECT menu_key, sort_order FROM role_menu_permissions
         WHERE role_key = :roleKey AND menu_key IN ('formatter', 'conversion')`,
        { roleKey }
      );
      const toolOrderByKey = new Map(toolOrders.map(row => [row.menu_key, Number(row.sort_order)]));

      for (let i = 0; i < role.menuKeys.length; i++) {
        const menuKey = role.menuKeys[i];
        const updateSql = roleKey === "super_admin"
          ? "can_access = 1, updated_at = NOW(3)"
          : "updated_at = updated_at";
        let sortOrder = getDefaultRoleMenuSortOrder(roleKey, menuKey, i);
        if (menuKey === "text-diff") {
          const before = toolOrderByKey.get("formatter"), after = toolOrderByKey.get("conversion");
          if (Number.isFinite(before) && Number.isFinite(after) && before < after) {
            sortOrder = Math.floor((before + after) / 2);
          }
        }
        await this.pool.execute(
          `INSERT INTO role_menu_permissions
            (role_key, menu_key, can_access, sort_order, updated_at)
           VALUES
            (:roleKey, :menuKey, 1, :sortOrder, NOW(3))
           ON DUPLICATE KEY UPDATE ${updateSql}`,
          { roleKey, menuKey, sortOrder }
        );
      }
    }

    await this.pool.execute(`
      UPDATE role_menu_permissions
         SET can_access = 1,
             updated_at = NOW(3)
       WHERE role_key = 'super_admin'
    `);
  }

  async list() {
    await this.ensureDefaults();
    const [rows] = await this.pool.execute(
      `SELECT role_key, name, description, status, is_system, show_sidebar_pet, sidebar_pet_ids, created_at, updated_at
         FROM roles
        ORDER BY
          CASE role_key
            WHEN 'super_admin' THEN 0
            WHEN 'user' THEN 1
            ELSE 2
          END,
          role_key ASC`
    );
    return rows.map(mapRoleRow);
  }

  async findByKey(roleKey) {
    await this.ensureDefaults();
    const [rows] = await this.pool.execute(
      `SELECT role_key, name, description, status, is_system, show_sidebar_pet, sidebar_pet_ids, created_at, updated_at
         FROM roles
        WHERE role_key = :roleKey
        LIMIT 1`,
      { roleKey: normalizeRoleKey(roleKey) }
    );
    return rows[0] ? mapRoleRow(rows[0]) : null;
  }

  async create(role) {
    await this.ensureDefaults();
    const sidebarPetIds = resolveSidebarPetIds(role);
    await this.pool.execute(
      `INSERT INTO roles
        (role_key, name, description, status, is_system, show_sidebar_pet, sidebar_pet_ids, created_at, updated_at)
       VALUES
        (:key, :name, :description, :status, 0, :showSidebarPet, :sidebarPetIdsJson, NOW(3), NOW(3))`,
      {
        key: normalizeRoleKey(role.key),
        name: String(role.name || role.key).trim().slice(0, 64),
        description: String(role.description || "").trim().slice(0, 255),
        status: normalizeRoleStatus(role.status),
        showSidebarPet: sidebarPetIds.length > 0 ? 1 : 0,
        sidebarPetIdsJson: JSON.stringify(sidebarPetIds)
      }
    );

    await this.setMenuKeys(role.key, role.menuKeys, role.menuLayout);
    return this.findByKey(role.key);
  }

  async update(roleKey, updates) {
    await this.ensureDefaults();
    const current = await this.findByKey(roleKey);
    if (!current) {
      return null;
    }

    const sidebarPetIds = resolveSidebarPetIds(updates, current);
    await this.pool.execute(
      `UPDATE roles
          SET name = :name,
              description = :description,
              status = :status,
              show_sidebar_pet = :showSidebarPet,
              sidebar_pet_ids = :sidebarPetIdsJson,
              updated_at = NOW(3)
        WHERE role_key = :roleKey`,
      {
        roleKey: current.key,
        name: String(updates.name ?? current.name).trim().slice(0, 64),
        description: String(updates.description ?? current.description ?? "").trim().slice(0, 255),
        status: current.isSystem ? "active" : normalizeRoleStatus(updates.status ?? current.status),
        showSidebarPet: sidebarPetIds.length > 0 ? 1 : 0,
        sidebarPetIdsJson: JSON.stringify(sidebarPetIds)
      }
    );

    if (Array.isArray(updates.menuKeys)) {
      await this.setMenuKeys(current.key, updates.menuKeys, updates.menuLayout);
    }

    return this.findByKey(current.key);
  }

  async disable(roleKey) {
    await this.ensureDefaults();
    const current = await this.findByKey(roleKey);
    if (!current) {
      return null;
    }

    await this.pool.execute(
      `UPDATE roles
          SET status = 'disabled',
              updated_at = NOW(3)
        WHERE role_key = :roleKey
          AND is_system = 0`,
      { roleKey: current.key }
    );
    return this.findByKey(current.key);
  }

  async getMenuKeys(roleKey) {
    await this.ensureDefaults();
    const key = normalizeRoleKey(roleKey);

    const [rows] = await this.pool.execute(
      `SELECT menu_key
         FROM role_menu_permissions
        WHERE role_key = :roleKey
          AND can_access = 1
        ORDER BY sort_order ASC, menu_key ASC`,
      { roleKey: key }
    );

    const menuLayout = await this.getMenuLayout(key);
    const dbKeys = normalizeMenuKeys(rows.map((row) => row.menu_key), { menuLayout });

    if (key === "super_admin") {
      const result = [...dbKeys];
      for (const mk of MENU_KEYS) {
        if (!result.includes(mk)) {
          result.push(mk);
        }
      }
      return result;
    }

    return dbKeys;
  }

  async getMenuLayout(roleKey) {
    await this.ensureDefaults();
    const key = normalizeRoleKey(roleKey);
    const [rows] = await this.pool.execute(
      `SELECT menu_key, parent_key, sort_order
         FROM role_menu_permissions
        WHERE role_key = :roleKey
        ORDER BY sort_order ASC, menu_key ASC`,
      { roleKey: key }
    );
    return normalizeMenuLayout(rows.map((row) => ({
      key: row.menu_key,
      parentKey: row.parent_key,
      sortOrder: row.sort_order
    })));
  }

  async setMenuKeys(roleKey, menuKeys, menuLayout) {
    await this.ensureDefaults();
    const key = normalizeRoleKey(roleKey);
    const shouldUpdateLayout = Array.isArray(menuLayout);
    const layout = shouldUpdateLayout
      ? normalizeMenuLayout(menuLayout)
      : await this.getMenuLayout(key);
    const normalized = normalizeMenuKeys(menuKeys, {
      includeAll: key === "super_admin",
      menuLayout: layout
    });
    const layoutByKey = new Map(layout.map((entry) => [entry.key, entry]));
    const selectedOrder = new Map(normalized.map((menuKey, index) => [menuKey, index * 10]));
    const parentUpdateSql = shouldUpdateLayout
      ? "parent_key = VALUES(parent_key),"
      : "parent_key = parent_key,";

    for (const menuKey of MENU_KEYS) {
      const layoutEntry = layoutByKey.get(menuKey);
      const defaultParentKey = MENU_BY_KEY.get(menuKey)?.parentKey || null;
      const effectiveParentKey = layoutEntry?.parentKey || null;
      const storedParentKey = effectiveParentKey === defaultParentKey ? null : effectiveParentKey;
      const sortOrder = selectedOrder.has(menuKey)
        ? selectedOrder.get(menuKey)
        : (layoutEntry?.sortOrder ?? 9999);
      await this.pool.execute(
        `INSERT INTO role_menu_permissions
          (role_key, menu_key, parent_key, can_access, sort_order, updated_at)
         VALUES
          (:roleKey, :menuKey, :parentKey, :canAccess, :sortOrder, NOW(3))
         ON DUPLICATE KEY UPDATE
          ${parentUpdateSql}
          can_access = VALUES(can_access),
          sort_order = VALUES(sort_order),
          updated_at = NOW(3)`,
        {
          roleKey: key,
          menuKey,
          parentKey: storedParentKey,
          canAccess: normalized.includes(menuKey) ? 1 : 0,
          sortOrder
        }
      );
    }

    return normalized;
  }

  async getGlobalSidebarPetVisible() {
    await this.ensureDefaults();
    const [rows] = await this.pool.execute(
      `SELECT setting_value
         FROM app_settings
        WHERE setting_key = :settingKey
        LIMIT 1`,
      { settingKey: SIDEBAR_PET_GLOBAL_SETTING_KEY }
    );
    return rows[0]?.setting_value !== "false";
  }

  async setGlobalSidebarPetVisible(visible) {
    await this.ensureDefaults();
    const normalized = visible === true;
    await this.pool.execute(
      `INSERT INTO app_settings (setting_key, setting_value, updated_at)
       VALUES (:settingKey, :settingValue, NOW(3))
       ON DUPLICATE KEY UPDATE
         setting_value = VALUES(setting_value),
         updated_at = NOW(3)`,
      {
        settingKey: SIDEBAR_PET_GLOBAL_SETTING_KEY,
        settingValue: normalized ? "true" : "false"
      }
    );
    return normalized;
  }

  async getGlobalCodexQuotaVisible() {
    await this.ensureDefaults();
    const [rows] = await this.pool.execute(
      `SELECT setting_value
         FROM app_settings
        WHERE setting_key = :settingKey
        LIMIT 1`,
      { settingKey: CODEX_QUOTA_GLOBAL_SETTING_KEY }
    );
    return rows[0]?.setting_value !== "false";
  }

  async setGlobalCodexQuotaVisible(visible) {
    await this.ensureDefaults();
    const normalized = visible === true;
    await this.pool.execute(
      `INSERT INTO app_settings (setting_key, setting_value, updated_at)
       VALUES (:settingKey, :settingValue, NOW(3))
       ON DUPLICATE KEY UPDATE
         setting_value = VALUES(setting_value),
         updated_at = NOW(3)`,
      {
        settingKey: CODEX_QUOTA_GLOBAL_SETTING_KEY,
        settingValue: normalized ? "true" : "false"
      }
    );
    return normalized;
  }

  async getGlobalCodexQuotaRefreshMinutes() {
    await this.ensureDefaults();
    const [rows] = await this.pool.execute(
      `SELECT setting_value
         FROM app_settings
        WHERE setting_key = :settingKey
        LIMIT 1`,
      { settingKey: CODEX_QUOTA_REFRESH_MINUTES_SETTING_KEY }
    );
    const minutes = Number(rows[0]?.setting_value);
    return Number.isInteger(minutes) &&
      minutes >= CODEX_QUOTA_REFRESH_MINUTES_MIN &&
      minutes <= CODEX_QUOTA_REFRESH_MINUTES_MAX
      ? minutes
      : CODEX_QUOTA_REFRESH_MINUTES_DEFAULT;
  }

  async setGlobalCodexQuotaRefreshMinutes(minutes) {
    await this.ensureDefaults();
    await this.pool.execute(
      `INSERT INTO app_settings (setting_key, setting_value, updated_at)
       VALUES (:settingKey, :settingValue, NOW(3))
       ON DUPLICATE KEY UPDATE
         setting_value = VALUES(setting_value),
         updated_at = NOW(3)`,
      {
        settingKey: CODEX_QUOTA_REFRESH_MINUTES_SETTING_KEY,
        settingValue: String(minutes)
      }
    );
    return minutes;
  }

  async getGlobalThemeSchedule() {
    await this.ensureDefaults();
    const [rows] = await this.pool.execute(
      `SELECT setting_value
         FROM app_settings
        WHERE setting_key = :settingKey
        LIMIT 1`,
      { settingKey: THEME_SCHEDULE_SETTING_KEY }
    );
    return normalizeStoredThemeSchedule(rows[0]?.setting_value);
  }

  async setGlobalThemeSchedule(schedule) {
    await this.ensureDefaults();
    const normalized = normalizeStoredThemeSchedule(schedule);
    await this.pool.execute(
      `INSERT INTO app_settings (setting_key, setting_value, updated_at)
       VALUES (:settingKey, :settingValue, NOW(3))
       ON DUPLICATE KEY UPDATE
         setting_value = VALUES(setting_value),
         updated_at = NOW(3)`,
      {
        settingKey: THEME_SCHEDULE_SETTING_KEY,
        settingValue: JSON.stringify(normalized)
      }
    );
    return normalized;
  }

  async listMenus() {
    await this.ensureDefaults();
    const [rows] = await this.pool.execute(
      `SELECT menu_key, label, description, parent_key, type, path, icon, visible_in_sidebar, sort_order, updated_at 
         FROM menus
        ORDER BY sort_order ASC, menu_key ASC`
    );
    // 旧库沿用原操作权限，只替换内置文案，保留管理员自定义的名称和角色授权。
    const newsMenu = MENU_CATALOG.find((item) => item.key === "ai-news");
    const holidayMenu = MENU_CATALOG.find((item) => item.key === "holiday-override-edit");
    const menus = rows.map((row) => ({
      key: row.menu_key,
      label: row.menu_key === newsMenu.key && ["AI早报", "AI 早报"].includes(row.label)
        ? newsMenu.label
        : row.menu_key === holidayMenu.key && row.label === "主页：假期设置操作" ? holidayMenu.label : row.label,
      description: row.menu_key === holidayMenu.key && row.description === "控制是否可以修改或删除主页中的假期与工作状态设置"
        ? holidayMenu.description
        : row.menu_key === newsMenu.key && row.description === "每日最新 AI 行业动态与前沿技术资讯"
          ? newsMenu.description : row.description,
      parentKey: row.parent_key || null,
      type: row.type,
      path: row.path,
      icon: row.icon,
      visibleInSidebar: row.visible_in_sidebar,
      sortOrder: row.sort_order,
      updatedAt: toIso(row.updated_at)
    }));
    return syncGlobalMenuConstants(menus);
  }

  async updateMenu(menuKey, updates) {
    await this.ensureDefaults();
    const label = String(updates?.label || "").trim().slice(0, 128);
    const description = String(updates?.description || "").trim().slice(0, 255);
    const fixedParentKey = menuKey === GAME_LEADERBOARD_PERMISSION_KEY
      ? GAME_PERMISSION_KEY
      : menuKey === GAME_PERMISSION_KEY ? null : undefined;
    const parentKey = fixedParentKey !== undefined
      ? fixedParentKey
      : updates?.parentKey !== undefined
        ? (updates.parentKey ? String(updates.parentKey).trim().slice(0, 64) : null)
        : undefined;
    const icon = updates?.icon !== undefined ? String(updates.icon || "").trim().slice(0, 64) : undefined;
    const isPermanentlyHidden = [GAME_PERMISSION_KEY, GAME_LEADERBOARD_PERMISSION_KEY].includes(menuKey);
    const visibleInSidebar = isPermanentlyHidden
      ? 0
      : updates?.visibleInSidebar !== undefined
        ? (updates.visibleInSidebar ? 1 : 0)
        : undefined;
    const sortOrder = updates?.sortOrder !== undefined ? Number(updates.sortOrder) : undefined;

    if (!label) {
      const error = new Error("菜单名称不能为空。");
      error.status = 400;
      throw error;
    }

    const setClauses = ["label = :label", "description = :description", "updated_at = NOW(3)"];
    const params = { menuKey, label, description };

    if (parentKey !== undefined) {
      setClauses.push("parent_key = :parentKey");
      params.parentKey = parentKey;
    }
    if (icon !== undefined) {
      setClauses.push("icon = :icon");
      params.icon = icon;
    }
    if (visibleInSidebar !== undefined) {
      setClauses.push("visible_in_sidebar = :visibleInSidebar");
      params.visibleInSidebar = visibleInSidebar;
    }
    if (sortOrder !== undefined) {
      setClauses.push("sort_order = :sortOrder");
      params.sortOrder = sortOrder;
    }

    await this.pool.execute(
      `UPDATE menus SET ${setClauses.join(", ")} WHERE menu_key = :menuKey`,
      params
    );

    const menus = await this.listMenus();
    return menus.find(m => m.key === menuKey) || null;
  }

  async createMenu(menu) {
    await this.ensureDefaults();
    const key = String(menu?.key || "").trim();
    const label = String(menu?.label || "").trim().slice(0, 128);
    const description = String(menu?.description || "").trim().slice(0, 255);
    const parentKey = menu?.parentKey ? String(menu.parentKey).trim().slice(0, 64) : null;
    const type = String(menu?.type || "group").trim();
    const path = String(menu?.path || "").trim().slice(0, 255);
    const icon = String(menu?.icon || "").trim().slice(0, 64);
    const visibleInSidebar = menu?.visibleInSidebar !== false ? 1 : 0;
    const sortOrder = menu?.sortOrder !== undefined ? Number(menu.sortOrder) : 9999;

    if (!key || !/^[A-Za-z0-9_-]{2,64}$/.test(key)) {
      const error = new Error("菜单标识格式不正确，需为 2-64 位字母、数字、下划线或短横线。");
      error.status = 400;
      throw error;
    }
    if (!label) {
      const error = new Error("菜单展示名不能为空。");
      error.status = 400;
      throw error;
    }

    const [existing] = await this.pool.execute(
      `SELECT menu_key FROM menus WHERE menu_key = :key LIMIT 1`,
      { key }
    );
    if (existing[0]) {
      const error = new Error("该菜单标识已存在。");
      error.status = 400;
      throw error;
    }

    await this.pool.execute(
      `INSERT INTO menus 
        (menu_key, label, description, parent_key, type, path, icon, visible_in_sidebar, sort_order, updated_at)
       VALUES
        (:key, :label, :description, :parentKey, :type, :path, :icon, :visibleInSidebar, :sortOrder, NOW(3))`,
      { key, label, description, parentKey, type, path, icon, visibleInSidebar, sortOrder }
    );

    const menus = await this.listMenus();
    return menus.find(m => m.key === key) || null;
  }

  async deleteMenu(menuKey) {
    await this.ensureDefaults();
    const key = String(menuKey || "").trim();

    const [existing] = await this.pool.execute(
      `SELECT menu_key, type FROM menus WHERE menu_key = :key LIMIT 1`,
      { key }
    );
    if (!existing[0]) {
      return null;
    }

    const isBuiltIn = MENU_CATALOG.some(m => m.key === key);
    if (isBuiltIn && existing[0].type !== "group") {
      const error = new Error("系统内置的功能页面或操作项不能删除。");
      error.status = 400;
      throw error;
    }

    if (existing[0].type === "group") {
      await this.pool.execute(
        `UPDATE menus SET parent_key = NULL WHERE parent_key = :key`,
        { key }
      );
    }

    await this.pool.execute(
      `DELETE FROM menus WHERE menu_key = :key`,
      { key }
    );

    await this.listMenus();
    return true;
  }
}

export function createRoleService({ store }) {
  async function ensureDefaults() {
    await store.ensureDefaults();
  }

  async function listRoles() {
    await ensureDefaults();
    const roles = await store.list();
    const items = await Promise.all(roles.map(toPublicRole));
    const dbMenus = await store.listMenus();
    const menuCatalog = dbMenus.map((m) => ({
      key: m.key,
      path: m.path,
      parentKey: m.parentKey || undefined,
      label: m.label,
      description: m.description,
      type: m.type,
      iconName: m.icon || "",
      visibleInSidebar: m.visibleInSidebar !== 0 && m.visibleInSidebar !== false,
      sortOrder: m.sortOrder || 9999
    }));
    return {
      items,
      menuCatalog,
      petCatalog: SIDEBAR_PET_CATALOG.map((pet) => ({ ...pet })),
      globalSidebarPetVisible: await store.getGlobalSidebarPetVisible(),
      globalCodexQuotaVisible: await store.getGlobalCodexQuotaVisible(),
      globalCodexQuotaRefreshMinutes: await store.getGlobalCodexQuotaRefreshMinutes(),
      globalThemeSchedule: await store.getGlobalThemeSchedule()
    };
  }

  async function getGlobalSidebarPetSettings() {
    await ensureDefaults();
    return {
      showSidebarPet: await store.getGlobalSidebarPetVisible()
    };
  }

  async function updateGlobalSidebarPetSettings(input = {}) {
    if (typeof input.showSidebarPet !== "boolean") {
      const error = new Error("全局宠物显示状态必须为布尔值。");
      error.status = 400;
      throw error;
    }

    return {
      showSidebarPet: await store.setGlobalSidebarPetVisible(input.showSidebarPet)
    };
  }

  async function getGlobalCodexQuotaSettings() {
    await ensureDefaults();
    return {
      showCodexQuota: await store.getGlobalCodexQuotaVisible(),
      refreshMinutes: await store.getGlobalCodexQuotaRefreshMinutes()
    };
  }

  async function updateGlobalCodexQuotaSettings(input = {}) {
    if (typeof input.showCodexQuota !== "boolean") {
      const error = new Error("Codex 剩余额度显示状态必须为布尔值。");
      error.status = 400;
      throw error;
    }

    if (!Number.isInteger(input.refreshMinutes) ||
        input.refreshMinutes < CODEX_QUOTA_REFRESH_MINUTES_MIN ||
        input.refreshMinutes > CODEX_QUOTA_REFRESH_MINUTES_MAX) {
      const error = new Error(
        `Codex 剩余额度刷新频率必须为 ${CODEX_QUOTA_REFRESH_MINUTES_MIN}–${CODEX_QUOTA_REFRESH_MINUTES_MAX} 分钟的整数。`
      );
      error.status = 400;
      throw error;
    }

    return {
      showCodexQuota: await store.setGlobalCodexQuotaVisible(input.showCodexQuota),
      refreshMinutes: await store.setGlobalCodexQuotaRefreshMinutes(input.refreshMinutes)
    };
  }

  async function getGlobalThemeSettings() {
    await ensureDefaults();
    return store.getGlobalThemeSchedule();
  }

  async function updateGlobalThemeSettings(input = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      const error = new Error("主题切换设置格式不正确。");
      error.status = 400;
      throw error;
    }

    if (typeof input.enabled !== "boolean") {
      const error = new Error("自动主题切换状态必须为布尔值。");
      error.status = 400;
      throw error;
    }

    if (!TIME_TEXT_PATTERN.test(input.darkStart) || !TIME_TEXT_PATTERN.test(input.darkEnd)) {
      const error = new Error("主题切换时间必须使用 HH:mm 格式。");
      error.status = 400;
      throw error;
    }

    if (input.darkStart === input.darkEnd) {
      const error = new Error("进入黑暗模式和恢复日间模式的时间不能相同。");
      error.status = 400;
      throw error;
    }

    return store.setGlobalThemeSchedule({
      enabled: input.enabled,
      darkStart: input.darkStart,
      darkEnd: input.darkEnd,
      timeZone: THEME_SCHEDULE_DEFAULT.timeZone
    });
  }

  async function getRole(roleKey) {
    await ensureDefaults();
    return store.findByKey(roleKey);
  }

  async function roleAllowsLogin(roleKey) {
    const role = await getRole(roleKey);
    return Boolean(role && role.status === "active");
  }

  async function createRole(input = {}) {
    const key = normalizeRoleKey(input.key, "");
    const keyError = validateRoleKey(key);
    if (keyError) {
      const error = new Error(keyError);
      error.status = 400;
      throw error;
    }

    if (SYSTEM_ROLE_KEYS.includes(key)) {
      const error = new Error("系统角色已存在，不能重复创建。");
      error.status = 400;
      throw error;
    }

    if (await store.findByKey(key)) {
      const error = new Error("角色标识已存在。");
      error.status = 409;
      throw error;
    }

    const sidebarPetIds = resolveSidebarPetIds(input);
    const saved = await store.create({
      key,
      name: String(input.name || key).trim(),
      description: String(input.description || "").trim(),
      status: normalizeRoleStatus(input.status),
      showSidebarPet: sidebarPetIds.length > 0,
      sidebarPetIds,
      menuKeys: normalizeMenuKeys(input.menuKeys || DEFAULT_USER_MENU_KEYS, { menuLayout: input.menuLayout }),
      menuLayout: Array.isArray(input.menuLayout) ? input.menuLayout : undefined
    });

    return toPublicRole(saved);
  }

  async function updateRole(roleKey, input = {}) {
    const role = await store.findByKey(roleKey);
    if (!role) {
      const error = new Error("角色不存在。");
      error.status = 404;
      throw error;
    }

    const saved = await store.update(role.key, {
      name: input.name,
      description: input.description,
      status: input.status,
      showSidebarPet: input.showSidebarPet,
      sidebarPetIds: Array.isArray(input.sidebarPetIds) ? input.sidebarPetIds : undefined,
      menuKeys: Array.isArray(input.menuKeys) ? input.menuKeys : undefined,
      menuLayout: Array.isArray(input.menuLayout) ? input.menuLayout : undefined
    });

    return toPublicRole(saved);
  }

  async function disableRole(roleKey) {
    const role = await store.findByKey(roleKey);
    if (!role) {
      const error = new Error("角色不存在。");
      error.status = 404;
      throw error;
    }

    if (role.isSystem) {
      const error = new Error("系统角色不能停用。");
      error.status = 400;
      throw error;
    }

    const saved = await store.disable(role.key);
    return toPublicRole(saved);
  }

  async function setRoleMenuPermissions(roleKey, menuKeys, menuLayout) {
    const role = await store.findByKey(roleKey);
    if (!role) {
      const error = new Error("角色不存在。");
      error.status = 404;
      throw error;
    }

    await store.setMenuKeys(role.key, menuKeys, menuLayout);
    return toPublicRole(role);
  }

  async function getMenuKeysForRole(roleKey) {
    return store.getMenuKeys(roleKey);
  }

  async function userCanAccessMenu(user, menuKey) {
    if (!user || user.status !== "active") {
      return false;
    }

    if (user.role === "super_admin") {
      return true;
    }

    if (!MENU_KEYS.includes(menuKey)) {
      return false;
    }

    const role = await store.findByKey(user.role);
    if (!role || role.status !== "active") {
      return false;
    }

    const menuKeys = await store.getMenuKeys(user.role);
    return menuKeys.includes(menuKey);
  }

  async function toPublicRole(role) {
    if (!role) {
      return null;
    }

    const menuKeys = await store.getMenuKeys(role.key);
    const menuLayout = await store.getMenuLayout(role.key);
    const sidebarPetIds = resolveSidebarPetIds(role);
    return {
      key: role.key,
      name: role.name,
      description: role.description || "",
      status: role.status,
      isSystem: Boolean(role.isSystem),
      showSidebarPet: sidebarPetIds.length > 0,
      sidebarPetIds,
      menuKeys,
      menuLayout,
      createdAt: role.createdAt ?? null,
      updatedAt: role.updatedAt ?? null
    };
  }

  async function getPublicUser(user) {
    if (!user) {
      return null;
    }

    const role = await store.findByKey(user.role);
    const menuKeys = await store.getMenuKeys(user.role);
    const menuLayout = await store.getMenuLayout(user.role);
    const rolePermissions = getRolePermissions(role || { key: user.role }, menuKeys, menuLayout);
    const globalSidebarPetVisible = await store.getGlobalSidebarPetVisible();
    const globalCodexQuotaVisible = await store.getGlobalCodexQuotaVisible();
    const globalCodexQuotaRefreshMinutes = await store.getGlobalCodexQuotaRefreshMinutes();
    const permissions = {
      ...rolePermissions,
      showSidebarPet: globalSidebarPetVisible && rolePermissions.showSidebarPet,
      sidebarPetIds: globalSidebarPetVisible ? rolePermissions.sidebarPetIds : [],
      globalSidebarPetVisible,
      showCodexQuota: globalCodexQuotaVisible,
      codexQuotaRefreshMinutes: globalCodexQuotaRefreshMinutes
    };

    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName || user.username,
      role: user.role,
      roleName: role?.name || user.role,
      roleStatus: role?.status || "disabled",
      status: user.status,
      authType: user.authType,
      permissions,
      event1Date: user.event1Date ?? null,
      event1Title: user.event1Title ?? null,
      event2Date: user.event2Date ?? null,
      event2Title: user.event2Title ?? null,
      weatherLat: user.weatherLat ?? null,
      weatherLng: user.weatherLng ?? null,
      weatherCityName: user.weatherCityName ?? null,
      weatherAdmin1: user.weatherAdmin1 ?? null,
      weatherCountry: user.weatherCountry ?? null,
      createdAt: user.createdAt ?? null,
      updatedAt: user.updatedAt ?? null
    };
  }

  async function listMenus() {
    await ensureDefaults();
    return store.listMenus();
  }

  async function updateMenu(menuKey, updates) {
    await ensureDefaults();
    return store.updateMenu(menuKey, updates);
  }

  async function createMenu(menu) {
    await ensureDefaults();
    return store.createMenu(menu);
  }

  async function deleteMenu(menuKey) {
    await ensureDefaults();
    return store.deleteMenu(menuKey);
  }

  return {
    ensureDefaults,
    listRoles,
    getGlobalSidebarPetSettings,
    updateGlobalSidebarPetSettings,
    getGlobalCodexQuotaSettings,
    updateGlobalCodexQuotaSettings,
    getGlobalThemeSettings,
    updateGlobalThemeSettings,
    getRole,
    roleAllowsLogin,
    createRole,
    updateRole,
    disableRole,
    setRoleMenuPermissions,
    getMenuKeysForRole,
    userCanAccessMenu,
    getPublicUser,
    listMenus,
    updateMenu,
    createMenu,
    deleteMenu
  };
}

function mapRoleRow(row) {
  const sidebarPetIds = normalizeSidebarPetIds(
    row.sidebar_pet_ids,
    row.show_sidebar_pet !== 0 && row.show_sidebar_pet !== false ? LEGACY_SIDEBAR_PET_IDS : []
  );
  return {
    key: row.role_key,
    name: row.name,
    description: row.description,
    status: row.status,
    isSystem: Boolean(row.is_system),
    showSidebarPet: sidebarPetIds.length > 0,
    sidebarPetIds,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at)
  };
}

function toIso(value) {
  if (!value) {
    return null;
  }

  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
