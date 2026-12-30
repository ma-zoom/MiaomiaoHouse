import { describe, expect, it } from "vitest";
import {
  createDefaultRole,
  createRoleService,
  GAME_LEADERBOARD_PERMISSION_KEY,
  GAME_PERMISSION_KEY,
  getDefaultRoleMenuSortOrder,
  getRolePermissions,
  MemoryRoleStore,
  MENU_CATALOG,
  MySqlRoleStore,
  normalizeMenuKeys,
  syncGlobalMenuConstants
} from "../src/roleService.js";

class RestartableRolePool {
  constructor() {
    this.roles = new Map();
  }

  async execute(sql, params = {}) {
    const normalizedSql = String(sql).replace(/\s+/g, " ").trim();

    if (normalizedSql.startsWith("SHOW COLUMNS")) {
      return [[{ Field: "existing" }], []];
    }

    if (normalizedSql.startsWith("INSERT INTO roles")) {
      const current = this.roles.get(params.key);
      if (!current) {
        this.roles.set(params.key, {
          role_key: params.key,
          name: params.name,
          description: params.description,
          status: "active",
          is_system: 1,
          show_sidebar_pet: params.showSidebarPet ? 1 : 0,
          sidebar_pet_ids: params.sidebarPetIdsJson,
          created_at: new Date(),
          updated_at: new Date()
        });
      } else {
        current.name = params.name;
        current.description = params.description;
        current.status = "active";
        current.is_system = 1;
        current.updated_at = new Date();

        if (normalizedSql.includes("show_sidebar_pet = VALUES(show_sidebar_pet)")) {
          current.show_sidebar_pet = params.showSidebarPet ? 1 : 0;
        }
        if (normalizedSql.includes("sidebar_pet_ids = VALUES(sidebar_pet_ids)")) {
          current.sidebar_pet_ids = params.sidebarPetIdsJson;
        }
      }
      return [{ affectedRows: 1 }, []];
    }

    if (normalizedSql.startsWith("SELECT role_key") && normalizedSql.includes("WHERE role_key = :roleKey")) {
      const row = this.roles.get(params.roleKey);
      return [row ? [{ ...row }] : [], []];
    }

    if (normalizedSql.startsWith("UPDATE roles") && normalizedSql.includes("SET name = :name")) {
      const row = this.roles.get(params.roleKey);
      if (row) {
        row.name = params.name;
        row.description = params.description;
        row.status = params.status;
        row.show_sidebar_pet = params.showSidebarPet;
        row.sidebar_pet_ids = params.sidebarPetIdsJson;
        row.updated_at = new Date();
      }
      return [{ affectedRows: row ? 1 : 0 }, []];
    }

    return [[], []];
  }
}

class RestartableMenuPermissionPool extends RestartableRolePool {
  constructor() {
    super();
    this.permissions = new Map();
  }

  async execute(sql, params = {}) {
    const normalizedSql = String(sql).replace(/\s+/g, " ").trim();
    if (normalizedSql.startsWith("INSERT INTO role_menu_permissions")) {
      const key = `${params.roleKey}:${params.menuKey}`;
      const current = this.permissions.get(key);
      if (!current) {
        this.permissions.set(key, {
          role_key: params.roleKey, menu_key: params.menuKey,
          can_access: 1, parent_key: null, sort_order: params.sortOrder
        });
      } else if (normalizedSql.includes("can_access = 1")) {
        current.can_access = 1;
      }
      return [{ affectedRows: 1 }, []];
    }
    if (normalizedSql.startsWith("SELECT menu_key") && normalizedSql.includes("FROM role_menu_permissions")) {
      const rows = [...this.permissions.values()]
        .filter(row => row.role_key === params.roleKey
          && (!normalizedSql.includes("AND can_access = 1") || row.can_access === 1)
          && (!normalizedSql.includes("menu_key IN ('formatter', 'conversion')") || ["formatter", "conversion"].includes(row.menu_key)))
        .sort((a, b) => a.sort_order - b.sort_order || a.menu_key.localeCompare(b.menu_key));
      return [rows.map(row => ({ ...row })), []];
    }
    return super.execute(sql, params);
  }
}

describe("差异对比菜单权限", () => {
  it("默认允许普通用户和超级管理员使用，并保留相邻菜单的排序", () => {
    expect(MENU_CATALOG.find(item => item.key === "text-diff")).toMatchObject({
      path: "/text-diff", parentKey: "tools", type: "page", iconName: "FileDiff", sortOrder: 95
    });
    for (const [roleKey, order] of [["user", 75], ["super_admin", 95]]) {
      const keys = createDefaultRole(roleKey).menuKeys;
      expect(keys).toContain("text-diff");
      expect(getDefaultRoleMenuSortOrder(roleKey, "text-diff", keys.indexOf("text-diff"))).toBe(order);
      expect(getDefaultRoleMenuSortOrder(roleKey, "formatter", keys.indexOf("formatter"))).toBe(order - 5);
      expect(getDefaultRoleMenuSortOrder(roleKey, "conversion", keys.indexOf("conversion"))).toBe(order + 5);
      expect(getDefaultRoleMenuSortOrder(roleKey, "market", keys.indexOf("market"))).toBe(roleKey === "user" ? 90 : 110);
    }
    expect(normalizeMenuKeys(["text-diff"])).toEqual(["home", "tools", "text-diff"]);
  });

  it.each([
    ["AI早报", "每日最新 AI 行业动态与前沿技术资讯", "每日资讯", "今日要闻、平台热榜与 AI 早报"],
    ["我的阅读", "我的订阅", "我的阅读", "我的订阅"]
  ])("每日资讯兼容旧库并保留自定义菜单 %s", async (label, description, name, detail) => {
    const store = new MySqlRoleStore({
      execute: async () => [[{ menu_key: "ai-news", label, description, path: "/ai-news", type: "page" }]]
    });
    store.ensureDefaults = async () => {};
    try {
      const menus = await store.listMenus();
      expect(menus.find((menu) => menu.key === "ai-news")).toMatchObject({
        label: name, description: detail, path: "/ai-news"
      });
    } finally {
      syncGlobalMenuConstants(MENU_CATALOG);
    }
  });

  it("旧菜单目录缺少差异对比时仍补齐新路径及默认权限", () => {
    try {
      const merged = syncGlobalMenuConstants(MENU_CATALOG.filter(item => item.key !== "text-diff"));
      expect(merged.find(item => item.key === "text-diff")).toMatchObject({ path: "/text-diff", parentKey: "tools" });
      expect(createDefaultRole("user").menuKeys).toContain("text-diff");
      expect(normalizeMenuKeys(["text-diff"])).toEqual(["home", "tools", "text-diff"]);
    } finally {
      syncGlobalMenuConstants(MENU_CATALOG);
    }
  });

  it("普通角色可授予或撤销新菜单，不附带管理权限", async () => {
    const store = new MemoryRoleStore();
    const role = await store.findByKey("user");
    let permissions = getRolePermissions(role, await store.getMenuKeys("user"));
    expect(permissions.menuKeys).toContain("text-diff");
    expect(permissions.canManageMenuPermissions).toBe(false);
    await store.setMenuKeys("user", ["formatter"]);
    await store.ensureDefaults();
    expect(await store.getMenuKeys("user")).not.toContain("text-diff");
    await store.setMenuKeys("user", ["text-diff"]);
    permissions = getRolePermissions(role, await store.getMenuKeys("user"));
    expect(permissions.menuKeys).toEqual(["home", "tools", "text-diff"]);
    expect(permissions.canManageUsers).toBe(false);
  });

  it("模拟旧数据库启动补齐新权限，后续启动保留普通用户的手动关闭", async () => {
    const pool = new RestartableMenuPermissionPool();
    const first = new MySqlRoleStore(pool);
    await first.ensureDefaults();
    expect(await first.getMenuKeys("user")).toContain("text-diff");
    expect(await first.getMenuKeys("super_admin")).toContain("text-diff");
    expect(pool.permissions.get("user:text-diff").sort_order).toBe(75);
    expect(pool.permissions.get("super_admin:text-diff").sort_order).toBe(95);
    pool.permissions.get("user:text-diff").can_access = 0;
    const restarted = new MySqlRoleStore(pool);
    await restarted.ensureDefaults();
    expect(await restarted.getMenuKeys("user")).not.toContain("text-diff");
    expect(await restarted.getMenuKeys("super_admin")).toContain("text-diff");
    expect(pool.permissions.get("user:conversion").sort_order).toBe(80);
  });

  it("按历史数据库已有的相邻工具顺序插入，不重排其他菜单", async () => {
    const pool = new RestartableMenuPermissionPool();
    for (const [key, order] of [["formatter", 80], ["conversion", 90]]) {
      pool.permissions.set(`super_admin:${key}`, {
        role_key: "super_admin", menu_key: key, can_access: 1, parent_key: null, sort_order: order
      });
    }
    const store = new MySqlRoleStore(pool);
    await store.ensureDefaults();
    expect(pool.permissions.get("super_admin:text-diff").sort_order).toBe(85);
    expect(pool.permissions.get("super_admin:formatter").sort_order).toBe(80);
    expect(pool.permissions.get("super_admin:conversion").sort_order).toBe(90);
    const keys = await store.getMenuKeys("super_admin");
    expect(keys.indexOf("text-diff")).toBeGreaterThan(keys.indexOf("formatter"));
    expect(keys.indexOf("text-diff")).toBeLessThan(keys.indexOf("conversion"));
  });
});

describe("系统角色默认菜单排序", () => {
  it("日历有独立的权限键，不自动授予个人待办和班休编辑权限", () => {
    expect(MENU_CATALOG.find((item) => item.key === "calendar")).toMatchObject({
      path: "/calendar", parentKey: "daily", type: "page", sortOrder: 42
    });
    expect(normalizeMenuKeys(["calendar"])).toEqual(["home", "daily", "calendar"]);
    for (const role of ["user", "super_admin"]) {
      const keys = createDefaultRole(role).menuKeys;
      expect(keys).toContain("calendar");
      expect(getDefaultRoleMenuSortOrder(role, "calendar", keys.indexOf("calendar")))
        .toBeLessThan(getDefaultRoleMenuSortOrder(role, "personal-todo", keys.indexOf("personal-todo")));
    }
  });

  it("始终把个人待办保留在内置目录和系统角色默认权限中", () => {
    const personalTodo = MENU_CATALOG.find((item) => item.key === "personal-todo");
    expect(personalTodo).toMatchObject({
      path: "/personal-todo",
      parentKey: "daily",
      type: "page"
    });
    expect(personalTodo.visibleInSidebar).not.toBe(false);
    expect(createDefaultRole("user").menuKeys).toContain("personal-todo");
    expect(createDefaultRole("super_admin").menuKeys).toContain("personal-todo");
  });

  it("把日常记账加入日常工作分组和系统角色默认权限", () => {
    const accounting = MENU_CATALOG.find((item) => item.key === "accounting");
    expect(accounting).toMatchObject({
      path: "/accounting",
      parentKey: "daily",
      type: "page"
    });
    expect(accounting.visibleInSidebar).not.toBe(false);
    expect(createDefaultRole("user").menuKeys).toContain("accounting");
    expect(createDefaultRole("super_admin").menuKeys).toContain("accounting");
    expect(normalizeMenuKeys(["accounting"])).toEqual(["home", "daily", "accounting"]);
    expect(getDefaultRoleMenuSortOrder("user", "accounting", createDefaultRole("user").menuKeys.indexOf("accounting"))).toBe(27);
  });

  it("数据库菜单响应不完整时不会从全局目录删除个人待办", () => {
    const incompleteMenus = MENU_CATALOG
      .filter((item) => item.key !== "personal-todo")
      .map((item) => ({ ...item, icon: item.iconName }));
    const merged = syncGlobalMenuConstants(incompleteMenus);

    expect(merged.some((item) => item.key === "personal-todo")).toBe(true);
    expect(normalizeMenuKeys(["personal-todo"])).toEqual(["home", "daily", "personal-todo"]);

    // 恢复完整目录，避免影响本文件后续断言。
    syncGlobalMenuConstants(MENU_CATALOG);
  });

  it("将开发指南插入每日资讯与工具箱之间", () => {
    const adminKeys = createDefaultRole("super_admin").menuKeys;
    const userKeys = createDefaultRole("user").menuKeys;
    const sortOf = (roleKey, keys, menuKey) => getDefaultRoleMenuSortOrder(
      roleKey,
      menuKey,
      keys.indexOf(menuKey)
    );

    expect(sortOf("super_admin", adminKeys, "dev-guide")).toBe(65);
    expect(sortOf("user", userKeys, "dev-guide")).toBe(55);
    expect(sortOf("user", userKeys, "tools")).toBe(60);
    expect(sortOf("user", userKeys, "formatter")).toBe(70);
    expect(sortOf("user", userKeys, "personal-todo")).toBe(25);
    expect(sortOf("user", userKeys, "menstrual-cycle")).toBe(29);
    expect(normalizeMenuKeys(["menstrual-cycle"])).toEqual(["home", "daily", "menstrual-cycle"]);
  });

  it("将统一游戏权限保留在主页与业务目录之间", () => {
    expect(getDefaultRoleMenuSortOrder("super_admin", GAME_PERMISSION_KEY, 2)).toBe(12);
    expect(getDefaultRoleMenuSortOrder("super_admin", GAME_LEADERBOARD_PERMISSION_KEY, 3)).toBe(14);
  });
});

describe("统一小游戏菜单权限", () => {
  it("默认不给普通用户授予小游戏权限", () => {
    const normalRole = createDefaultRole("user");
    const adminRole = createDefaultRole("super_admin");
    const gameMenu = MENU_CATALOG.find((item) => item.key === GAME_PERMISSION_KEY);
    const leaderboardMenu = MENU_CATALOG.find((item) => item.key === GAME_LEADERBOARD_PERMISSION_KEY);

    expect(normalRole.menuKeys).not.toContain(GAME_PERMISSION_KEY);
    expect(normalRole.menuKeys).not.toContain(GAME_LEADERBOARD_PERMISSION_KEY);
    expect(adminRole.menuKeys).toContain(GAME_PERMISSION_KEY);
    expect(adminRole.menuKeys).toContain(GAME_LEADERBOARD_PERMISSION_KEY);
    expect(gameMenu).toMatchObject({ path: "", type: "page", visibleInSidebar: false });
    expect(leaderboardMenu).toMatchObject({
      parentKey: GAME_PERMISSION_KEY,
      type: "action",
      visibleInSidebar: false
    });
  });

  it("排行榜权限独立配置，并自动补齐统一游戏父权限", () => {
    expect(normalizeMenuKeys([GAME_PERMISSION_KEY])).toEqual(["home", GAME_PERMISSION_KEY]);
    expect(normalizeMenuKeys([GAME_LEADERBOARD_PERMISSION_KEY])).toEqual([
      "home",
      GAME_PERMISSION_KEY,
      GAME_LEADERBOARD_PERMISSION_KEY
    ]);
  });

  it("兼容旧游戏权限标识并折叠为统一权限", () => {
    expect(normalizeMenuKeys(["minesweeper", "sudoku-leaderboard"])).toEqual([
      "home",
      GAME_PERMISSION_KEY,
      GAME_LEADERBOARD_PERMISSION_KEY
    ]);
  });

  it("禁止统一游戏权限出现在侧边栏", async () => {
    const service = createRoleService({ store: new MemoryRoleStore() });
    const updated = await service.updateMenu(GAME_PERMISSION_KEY, {
      label: "小游戏",
      description: "控制全部小游戏访问",
      visibleInSidebar: true
    });
    expect(updated.visibleInSidebar).toBe(0);
    expect(updated.parentKey).toBeNull();

    const leaderboard = await service.updateMenu(GAME_LEADERBOARD_PERMISSION_KEY, {
      label: "小游戏：查看排行榜",
      description: "查看全部小游戏的用户排行榜",
      parentKey: "tools",
      visibleInSidebar: true
    });
    expect(leaderboard).toMatchObject({ parentKey: GAME_PERMISSION_KEY, visibleInSidebar: 0 });
  });
});

describe("角色级菜单布局", () => {
  it("默认父目录不再被平铺顺序覆盖", () => {
    expect(normalizeMenuKeys(["home", "daily", "tools", "food-wheel"])).toEqual([
      "home",
      "daily",
      "food-wheel",
      "tools"
    ]);
  });

  it("跨目录布局在取消权限后仍保留，重新授权时恢复", async () => {
    const store = new MemoryRoleStore();
    const layout = [{ key: "food-wheel", parentKey: "tools", sortOrder: 30 }];
    await store.setMenuKeys("user", ["home", "food-wheel"], layout);
    expect(await store.getMenuKeys("user")).toEqual(["home", "tools", "food-wheel"]);

    await store.setMenuKeys("user", ["home"], layout);
    expect((await store.getMenuLayout("user")).find((item) => item.key === "food-wheel")).toMatchObject({
      parentKey: "tools"
    });

    await store.setMenuKeys("user", ["home", "food-wheel"]);
    expect(await store.getMenuKeys("user")).toEqual(["home", "tools", "food-wheel"]);
  });
});

describe("MySqlRoleStore 宠物权限持久化", () => {
  it("项目重启初始化不会覆盖系统角色已保存的空宠物列表", async () => {
    const pool = new RestartableRolePool();
    const firstProcessStore = new MySqlRoleStore(pool);

    await firstProcessStore.ensureDefaults();
    const hidden = await firstProcessStore.update("super_admin", { sidebarPetIds: [] });
    expect(hidden.showSidebarPet).toBe(false);
    expect(hidden.sidebarPetIds).toEqual([]);

    const restartedProcessStore = new MySqlRoleStore(pool);
    await restartedProcessStore.ensureDefaults();
    const afterRestart = await restartedProcessStore.findByKey("super_admin");

    expect(afterRestart.showSidebarPet).toBe(false);
    expect(afterRestart.sidebarPetIds).toEqual([]);
  });
});
