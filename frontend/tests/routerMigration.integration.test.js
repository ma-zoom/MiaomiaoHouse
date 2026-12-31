import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, onMounted, onUnmounted, ref } from "vue";
import { createMemoryHistory, createWebHistory, createRouter, RouterView } from "vue-router";
import { createPageRoutes } from "../src/router/routes.js";
import * as routeDefinitions from "../src/router/routes.js";
import { createDefaultMenuCatalog, DEFAULT_MENU_CATALOG, PAGE_PATHS } from "../src/navigation/menuCatalog.js";
import AppShell from "../src/components/AppShell.vue";
import AccountingView from "../src/components/AccountingView.vue";
import DocScheduleView from "../src/components/DocScheduleView.vue";
import DeveloperGuideView from "../src/components/DeveloperGuideView.vue";
import App from "../src/App.vue";
import { clearAppToasts, useAppToasts } from "../src/utils/appToast.js";

const fixture = vi.hoisted(() => ({
  menus: [], leave: true, pauses: 0, pets: [], weather: [], notification: null,
  listMenus: vi.fn(), transactions: vi.fn(), login: vi.fn(), currentUser: vi.fn(),
  getHomePreferences: vi.fn(async () => ({ preferences: { fluidBackgroundEnabled: true } })),
  saveHomePreferences: vi.fn(async (_, preferences) => ({ preferences })),
  forceRefreshCurrentPage: vi.fn(async () => {}),
  getCalendarEvents: vi.fn(), getAgenda: vi.fn(), getAgendaEntry: vi.fn(), saveAgenda: vi.fn(),
  getPersonalTodos: vi.fn(), getPersonalTodo: vi.fn(), updatePersonalTodo: vi.fn(),
  getDocScheduleBlocks: vi.fn(),
  getDocScheduleCalendar: vi.fn(),
  getDocScheduleCategoryMeta: vi.fn(),
  saveDocScheduleCategoryMeta: vi.fn(),
  createDocScheduleBlock: vi.fn(),
  saveDocScheduleBlock: vi.fn(),
  deleteDocScheduleBlock: vi.fn(),
  changeDocScheduleCategory: vi.fn()
}));

vi.mock("../src/api/client.js", () => ({
  ACTIVE_USERNAME_STORAGE_KEY: "ma_light_app_active_user", AUTH_EXPIRED_EVENT: "ma-light-app:auth-expired",
  TOKEN_STORAGE_KEY: "ma_light_app_token", getTokenStorageKey: (username) => `ma_light_app_token:${username}`,
  checkHealth: vi.fn(async () => true), getCurrentUser: fixture.currentUser, login: fixture.login, logout: vi.fn(),
  listMenus: fixture.listMenus,
  getHomePreferences: fixture.getHomePreferences,
  saveHomePreferences: fixture.saveHomePreferences,
  pixelPetRequest: vi.fn(), getWeatherForecast: vi.fn(),
  createAccountingTransaction: vi.fn(), deleteAccountingTransaction: vi.fn(), updateAccountingTransaction: vi.fn(),
  getAccountingBootstrap: vi.fn(async () => ({ book: { name: "测试账本" }, categories: [], accounts: [] })),
  getAccountingCalendar: vi.fn(async () => ({ days: [], summary: {} })),
  getAccountingTransactions: fixture.transactions,
  getHolidayOverrides: vi.fn(async () => ({ items: [] })),
  getCalendarEvents: fixture.getCalendarEvents,
  getAgenda: fixture.getAgenda, getAgendaEntry: fixture.getAgendaEntry, saveAgenda: fixture.saveAgenda,
  savePersistentTodoOrder: vi.fn(),
  getPickupCodes: vi.fn(async () => ({ workspaceId: 7, items: [
    { id: "pickup-1", code: "001234", name: "猫粮", done: false, revision: 1 }
  ] })),
  getPersistentTodos: vi.fn(async () => ({ workspaceId: 7, items: [{ id: "long-1", content: "长期留意" }] })),
  getPersonalTodoWorkspace: vi.fn(async () => ({ workspace: { id: 7, name: "个人待办", members: [] } })),
  listNotes: vi.fn(), getNote: vi.fn(), updateNote: vi.fn(),
  getTodoPreferences: vi.fn(async () => ({ preferences: { mode: "quadrant", quadrantLayout: "grid" } })),
  getPersonalTodos: fixture.getPersonalTodos,
  savePersonalTodoOrder: vi.fn(async (_, payload) => ({ ...payload, workspaceId: payload.expectedWorkspaceId, revision: payload.revision+1 })),
  getPersonalTodo: fixture.getPersonalTodo,
  updatePersonalTodo: fixture.updatePersonalTodo,
  getDocScheduleBlocks: fixture.getDocScheduleBlocks,
  createDocScheduleBlock: fixture.createDocScheduleBlock,
  saveDocScheduleBlock: fixture.saveDocScheduleBlock,
  deleteDocScheduleBlock: fixture.deleteDocScheduleBlock,
  changeDocScheduleCategory: fixture.changeDocScheduleCategory,
  getDocScheduleCalendar: fixture.getDocScheduleCalendar,
  getDocScheduleCategoryMeta: fixture.getDocScheduleCategoryMeta,
  saveDocScheduleCategoryMeta: fixture.saveDocScheduleCategoryMeta,
  getDocScheduleDateRange: vi.fn(async () => ({})),
  getDocScheduleWeeklyReports: vi.fn(async () => ({ items: [] })),
  getDocScheduleDocumentLinks: vi.fn(async () => ({ links: [] }))
}));
vi.mock("../src/theme.js", () => ({ setThemeScope: vi.fn(), startThemeController: vi.fn(), stopThemeController: vi.fn() }));
vi.mock("../src/utils/forceRefreshPage.js", () => ({ forceRefreshCurrentPage: fixture.forceRefreshCurrentPage }));
vi.mock("../src/utils/deviceNotifications.js", () => ({ cancelDevicePushOperations: vi.fn(), disableDevicePush: vi.fn() }));
vi.mock("../src/utils/devAutoLogin.js", () => ({ getDevAutoLoginCredentials: () => null }));
vi.mock("../src/components/LoginParticleBackground.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/components/LoginView.vue", async () => {
  const { h } = await import("vue");
  return { default: { emits: ["submit"], setup(_, { emit }) {
    return () => h("button", { "data-login": "", onClick: () => emit("submit", { username: "test", password: "test" }) }, "登录");
  } } };
});
vi.mock("../src/utils/petSession.js", () => ({ createPetSession: () => {
  const session = { state: { roster: [], context: null }, configure: vi.fn(), refresh: vi.fn(),
    setVisible: vi.fn(), reject: vi.fn(), dispose: vi.fn() };
  fixture.pets.push(session);
  return session;
} }));
vi.mock("../src/utils/homeWeather.js", () => ({ createHomeWeatherSession: () => {
  const session = { configure: vi.fn(), refresh: vi.fn(), dispose: vi.fn() };
  fixture.weather.push(session);
  return session;
} }));
vi.mock("../src/utils/useMobileVisualViewport.js", async () => {
  const { ref } = await import("vue");
  return { useMobileVisualViewport: () => ({ active: ref(false), compact: ref(false), style: ref({}) }) };
});
vi.mock("../src/components/SidebarPetHost.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/components/PetGlobalFeedback.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/components/CodexQuotaCard.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/components/ThemeSwitcher.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/components/LaunchPageSettings.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/components/MenstrualDataClear.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/components/CommandLibraryView.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/components/NotificationCenter.vue", async () => {
  const { h } = await import("vue");
  return { default: { emits: ["open-todo"], setup(_, { emit }) {
    return () => h("button", { class: "notification-probe", onClick: () => emit("open-todo", fixture.notification) }, "通知");
  } } };
});

const apps = [];
const probes = new Map();
const mounted = [];
const removed = [];
const pageProps = ["sessionToken", "storageScope", "currentUser", "sessionIdleMinutes", "canManageHolidays", "petSession",
  "weatherSession", "petActive", "userId", "notificationTarget", "calendarOrigin", "canOpenCalendar", "canSwitchToAccounting", "canSwitchToWeather",
  "canSwitchToTodo", "focusRequest", "canViewLeaderboard", "agendaKey", "unifiedAgenda"];

function probePage(key) {
  return defineComponent({
    name: `Probe_${key.replaceAll("-", "_")}`,
    props: pageProps,
    emits: ["navigate", "refresh-user", "refresh-menus", "clear-data", "switch-to-todo", "switch-to-weather", "switch-to-accounting"],
    setup(props, { expose, emit }) {
      const instance = { props, emit };
      probes.set(key, instance);
      expose({ canLeave: () => fixture.leave, pause: async () => fixture.pauses++ });
      onMounted(() => mounted.push(key));
      onUnmounted(() => removed.push(key));
      return () => h("div", { "data-page": key }, key);
    }
  });
}

async function flush() {
  for (let index = 0; index < 4; index++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await nextTick();
  }
}

function user(overrides = {}) {
  return { id: 1, username: "router-test", role: "super_admin",
    permissions: { menuKeys: DEFAULT_MENU_CATALOG.map((item) => item.key), canManageUsers: true, showSidebarPet: false },
    ...overrides };
}

async function mountShell(path = "/", initialUser = user(), history = createMemoryHistory(), resolvePage = probePage, { waitReady = true } = {}) {
  const router = createRouter({ history, routes: createPageRoutes(resolvePage) });
  await router.push(path);
  const currentUser = ref(initialUser);
  const token = ref("test-token");
  const app = createApp({ setup: () => () => h(AppShell, {
    key: `${token.value}:${currentUser.value.id}`, currentUser: currentUser.value, sessionToken: token.value
  }) });
  const container = document.createElement("div");
  document.body.append(container);
  app.use(router).mount(container);
  apps.push(app);
  if (waitReady) {
    await vi.waitFor(() => expect(container.querySelector(".app-shell")).not.toBeNull());
    await flush();
  }
  return { router, currentUser, token, container, app };
}

async function mountPage(component, path, name) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ name, path: `/${name}`, component }] });
  await router.push(path);
  const app = createApp({ render: () => h(RouterView, {}, { default: ({ Component }) => h(Component, { sessionToken: "test-token" }) }) });
  const container = document.createElement("div");
  document.body.append(container);
  app.use(router).mount(container);
  apps.push(app);
  await flush();
  return { router, container };
}

beforeEach(() => {
  fixture.menus = createDefaultMenuCatalog();
  fixture.leave = true;
  fixture.pauses = 0;
  fixture.pets.length = 0;
  fixture.weather.length = 0;
  fixture.listMenus.mockReset().mockImplementation(async () => fixture.menus);
  fixture.transactions.mockReset().mockResolvedValue({ items: [], summary: {} });
  fixture.login.mockReset().mockResolvedValue({ token: "test-token", user: user(), expiresInSeconds: 600 });
  fixture.currentUser.mockReset().mockResolvedValue({ user: user(), expiresInSeconds: 600 });
  fixture.getHomePreferences.mockReset().mockResolvedValue({ preferences: { fluidBackgroundEnabled: true } });
  fixture.saveHomePreferences.mockReset().mockImplementation(async (_, preferences) => ({ preferences }));
  fixture.forceRefreshCurrentPage.mockReset().mockResolvedValue();
  fixture.getAgenda.mockReset();
  fixture.getAgendaEntry.mockReset();
  fixture.saveAgenda.mockReset();
  fixture.getCalendarEvents.mockReset().mockResolvedValue({ items: [], days: [] });
  fixture.getPersonalTodos.mockReset().mockResolvedValue({ workspaceId: 7, items: [] });
  fixture.getPersonalTodo.mockReset();
  fixture.updatePersonalTodo.mockReset();
  fixture.getDocScheduleBlocks.mockReset().mockResolvedValue({ items: [] });
  fixture.getDocScheduleCategoryMeta.mockReset().mockResolvedValue({ items: [] });
  fixture.saveDocScheduleCategoryMeta.mockReset();
  fixture.createDocScheduleBlock.mockReset().mockImplementation(async (_token, item) => ({ item }));
  fixture.saveDocScheduleBlock.mockReset();
  fixture.deleteDocScheduleBlock.mockReset();
  fixture.changeDocScheduleCategory.mockReset();
  fixture.getDocScheduleCalendar.mockReset().mockImplementation(async (_token, month, pageSize) => ({ month, pageSize, days: [] }));
  probes.clear(); mounted.length = 0; removed.length = 0;
  localStorage.clear();
});
afterEach(() => {
  for (const app of apps.splice(0)) app.unmount();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("真实 AppShell 与 RouterView 集成", () => {
  it("管理能力变化触发撤权，菜单隐藏不等于禁止直达", async () => {
    const managed = await mountShell("/users", user({ role: "admin", permissions: { menuKeys: ["home", "users"], canManageUsers: true } }));
    expect(managed.container.querySelector('[data-page="users"]')).not.toBeNull();
    managed.currentUser.value.permissions.canManageUsers = false;
    await vi.waitFor(() => expect(managed.router.currentRoute.value.name).toBe("home"));
    expect(managed.container.querySelector('[data-page="users"]')).toBeNull();
    await managed.router.push("/users");
    expect(managed.router.currentRoute.value.name).toBe("home");

    fixture.menus = fixture.menus.map((item) => item.key === "weather" ? { ...item, visibleInSidebar: false } : item);
    const hidden = await mountShell("/weather", user({ role: "user", permissions: { menuKeys: ["home", "weather"] } }));
    expect(hidden.container.querySelector('[data-page="weather"]')).not.toBeNull();
    expect([...hidden.container.querySelectorAll(".sidebar-menu button")].some((button) => button.textContent.includes("天气预报"))).toBe(false);
    hidden.currentUser.value.permissions.menuKeys = ["home"];
    await vi.waitFor(() => expect(hidden.router.currentRoute.value.name).toBe("home"));
  });

  it("隐藏小游戏直达使用 games 权限，排行榜权限单独刷新且不重建游戏", async () => {
    const { router, container, currentUser } = await mountShell("/2048", user({ role: "user", permissions: { menuKeys: ["home", "games"] } }));
    const game = container.querySelector('[data-page="game-2048"]');
    expect(game).not.toBeNull();
    expect(probes.get("game-2048").props.canViewLeaderboard).toBe(false);
    currentUser.value.permissions.menuKeys = ["home", "games", "games-leaderboard"];
    await flush();
    expect(probes.get("game-2048").props.canViewLeaderboard).toBe(true);
    expect(container.querySelector('[data-page="game-2048"]')).toBe(game);
    currentUser.value.permissions.menuKeys = ["home"];
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe("home"));
    await router.push("/2048");
    expect(router.currentRoute.value.name).toBe("home");
  });

  it("浏览器多步后退与前进取消后保持历史位置，允许离开后仍能正常遍历", async () => {
    window.history.replaceState(null, "", "/");
    const history = createWebHistory();
    const { router } = await mountShell("/", user(), history);
    const move = (delta) => new Promise((resolve) => {
      const remove = router.afterEach((to, from, failure) => { remove(); resolve({ to, from, failure }); });
      router.go(delta);
    });
    try {
      await router.push("/notes"); await flush();
      await router.push("/weather"); await router.push("/stock"); await flush();
      await move(-2); await flush();
      expect(router.currentRoute.value.name).toBe("notes");
      fixture.leave = false;
      expect((await move(1)).failure).toBeTruthy();
      await vi.waitFor(() => expect(window.location.pathname).toBe("/notes"));
      expect((await move(-1)).failure).toBeTruthy();
      await vi.waitFor(() => expect(window.location.pathname).toBe("/notes"));
      fixture.leave = true;
      await move(-1); await flush();
      expect(router.currentRoute.value.name).toBe("home");
      await move(2); await flush();
      expect(router.currentRoute.value.name).toBe("weather");
      expect(window.location.pathname).toBe("/weather");
    } finally { history.destroy(); }
  });

  it("返回到已撤权历史页且拒绝离开时，地址栏不能停在被拒绝的地址", async () => {
    window.history.replaceState(null, "", "/");
    const history = createWebHistory();
    const { router, container, currentUser } = await mountShell("/", user(), history);
    try {
      await router.push("/admin/user-data"); await flush();
      await router.push("/notes"); await flush();
      currentUser.value = user({ role: "user", permissions: { menuKeys: ["home", "notes"] } });
      await flush();
      fixture.leave = false;
      const rejected = new Promise((resolve) => {
        const remove = router.afterEach((_to, _from, failure) => { if (failure) { remove(); resolve(); } });
      });
      router.back();
      await rejected;
      await vi.waitFor(() => expect(window.location.pathname).toBe("/notes"));
      expect(router.currentRoute.value.name).toBe("notes");
      expect(container.querySelector('[data-page="notes"]')).not.toBeNull();
    } finally { history.destroy(); }
  });

  it("菜单请求超时回退展示目录，卸载时取消旧外壳请求", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const signals = [];
    fixture.listMenus.mockImplementation((_token, { signal }) => {
      signals.push(signal);
      return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true }));
    });
    const { router, container } = await mountShell("/notes", user(), createMemoryHistory(), probePage, { waitReady: false });
    expect(container.querySelector(".app-shell")).toBeNull();
    await vi.advanceTimersByTimeAsync(10001);
    expect(signals[0].aborted).toBe(true);
    expect(router.currentRoute.value.name).toBe("notes");
    expect(container.querySelector('[data-page="notes"]')).not.toBeNull();
    const second = await mountShell("/weather", user({ id: 2 }), createMemoryHistory(), probePage, { waitReady: false });
    expect(signals[1].aborted).toBe(false);
    second.app.unmount();
    apps.splice(apps.indexOf(second.app), 1);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals[1].aborted).toBe(true);
  });

  it("差异对比分块加载失败可重试，恢复后仍保留唯一常驻实例", async () => {
    vi.spyOn(routeDefinitions, "loadTextDiffPage").mockRejectedValueOnce(new Error("diff chunk offline"));
    const { router, container } = await mountShell("/text-diff");
    const retry = container.querySelector('[aria-label="重新加载差异对比"]');
    expect(retry).not.toBeNull();
    retry.click();
    await vi.waitFor(() => expect(container.querySelector("#diff-source-a")).not.toBeNull());
    const editor = container.querySelector("#diff-source-a");
    editor.value = "恢复后保留";
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    await router.push("/weather"); await flush();
    expect(container.querySelector(".text-diff-page").style.display).toBe("none");
    await router.push("/text-diff"); await flush();
    expect(container.querySelector("#diff-source-a")).toBe(editor);
    expect(editor.value).toBe("恢复后保留");
    expect(container.querySelectorAll(".text-diff-page")).toHaveLength(1);
  });

  it("差异对比加载中被撤权，迟到模块不能重新挂载页面", async () => {
    let release;
    vi.spyOn(routeDefinitions, "loadTextDiffPage").mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const { router, container, currentUser } = await mountShell("/text-diff");
    currentUser.value = { ...currentUser.value, permissions: { menuKeys: ["home"] } };
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe("home"));
    release({ default: probePage("late-text-diff") }); await flush();
    expect(container.querySelector('[data-page="late-text-diff"]')).toBeNull();
    expect(mounted).not.toContain("late-text-diff");
  });

  it("撤权后的兜底页加载失败可重试，同时保留仍有权限的后台 iframe", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let homeAttempts = 0;
    const homePage = probePage("home");
    const { router, container, currentUser } = await mountShell("/page-cycle", user(), createMemoryHistory(), (key) => key === "home"
      ? () => ++homeAttempts === 1 ? Promise.reject(new Error("fallback offline")) : Promise.resolve(homePage)
      : probePage(key));
    container.querySelector('[aria-label="单次预览"]').click(); await flush();
    const frame = container.querySelector(".page-cycle iframe");
    await router.push("/notes"); await flush();
    currentUser.value = { ...currentUser.value, permissions: { menuKeys: ["home", "page-cycle"] } };
    await vi.waitFor(() => expect(homeAttempts).toBe(1));
    await flush();
    expect(container.querySelector('[data-page="notes"]')).toBeNull();
    expect(container.querySelector(".page-cycle iframe")).toBe(frame);
    const retry = container.querySelector('[aria-label="重新加载可访问页面"]');
    expect(retry).not.toBeNull();
    retry.click();
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe("home"));
    expect(container.querySelector(".page-cycle iframe")).toBe(frame);
    expect(container.querySelector(".page-cycle-background")).not.toBeNull();
  });

  it("浏览器 History 返回被离页保护取消后，地址栏与页面一起恢复", async () => {
    window.history.replaceState(null, "", "/");
    const history = createWebHistory();
    const { router, container } = await mountShell("/", user(), history);
    await router.push("/notes"); await flush();
    fixture.leave = false;
    router.back();
    await flush();
    await vi.waitFor(() => expect(window.location.pathname).toBe("/notes"));
    expect(router.currentRoute.value.name).toBe("notes");
    expect(container.querySelector('[data-page="notes"]')).not.toBeNull();
    fixture.leave = true;
    router.back();
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe("home"));
    history.destroy();
  });

  it("手机首次根路径按偏好进入，已有深链接优先并且返回主页不再跳转", async () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("iPhone");
    const { router } = await mountShell("/", user({ launchPreferences: { mobileStartPage: "weather" } }));
    expect(router.currentRoute.value.name).toBe("weather");
    await router.push("/"); await flush();
    expect(router.currentRoute.value.name).toBe("home");
    const accountingStart = await mountShell("/", user({ launchPreferences: { mobileStartPage: "accounting" } }));
    expect(accountingStart.router.currentRoute.value.name).toBe("accounting");
    const deniedAccountingStart = await mountShell("/", user({
      permissions: { menuKeys: ["home"], canManageUsers: false, showSidebarPet: false },
      launchPreferences: { mobileStartPage: "accounting" }
    }));
    expect(deniedAccountingStart.router.currentRoute.value.name).toBe("home");
    const linked = await mountShell("/personal-todo?todoId=3&date=2026-11-09", user({ launchPreferences: { mobileStartPage: "weather" } }));
    expect(linked.router.currentRoute.value.name).toBe("personal-todo");
    expect(linked.router.currentRoute.value.query.todoId).toBe("3");
  });

  it("侧栏拒绝导航时保持展开，允许导航后关闭并恢复按钮焦点", async () => {
    const { router, container } = await mountShell("/notes");
    const menuButton = container.querySelector('[aria-label="打开主菜单"]');
    menuButton.click(); await flush();
    expect(menuButton.getAttribute("aria-expanded")).toBe("true");
    fixture.leave = false;
    const weatherButton = [...container.querySelectorAll(".sidebar-menu button")].find((button) => button.textContent.includes("天气预报"));
    weatherButton.click(); await flush();
    expect(router.currentRoute.value.name).toBe("notes");
    expect(menuButton.getAttribute("aria-expanded")).toBe("true");
    fixture.leave = true;
    weatherButton.click(); await flush();
    expect(router.currentRoute.value.name).toBe("weather");
    expect(menuButton.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(menuButton);
  });

  it("所有已注册 URL 可进入，普通页只挂载一次并共享原上下文", async () => {
    const { router, container } = await mountShell();
    for (const [key, path] of Object.entries(PAGE_PATHS)) {
      await router.push(path);
      await flush();
      expect(router.currentRoute.value.name).toBe(key);
      if (["text-diff", "page-cycle"].includes(key)) continue;
      expect(container.querySelector(`[data-page="${key}"]`)).not.toBeNull();
      expect(container.querySelectorAll(`[data-page="${key}"]`)).toHaveLength(1);
      if (key !== "formatter") expect(probes.get(key).props.sessionToken).toBe("test-token");
    }
    expect(probes.get("home").props.petSession).toBe(probes.get("pixel-pet").props.petSession);
    expect(probes.get("home").props.weatherSession).toBe(probes.get("weather").props.weatherSession);
    expect(fixture.pets).toHaveLength(1);
    expect(fixture.weather).toHaveLength(1);
  });

  it("记事本保留页内顺序与全量计数，回收站不重复分组", async () => {
    const { default: NotesView } = await import("../src/components/NotesView.vue");
    const { listNotes } = await import("../src/api/client.js");
    const items = [
      { id: "p1", title: "置顶甲", isPinned: true }, { id: "p2", title: "置顶乙", isPinned: true },
      { id: "r1", title: "未置顶", isPinned: false }
    ];
    listNotes.mockResolvedValueOnce({ page: 1, total: 31, items })
      .mockResolvedValueOnce({ page: 1, total: 1, items: [items[0]] });
    const { container } = await mountShell("/notes", user(), createMemoryHistory(), key => key === "notes" ? NotesView : probePage(key));
    const headings = () => [...container.querySelectorAll(".notes-group-heading")].map(h => h.getAttribute("aria-label"));
    expect(container.querySelector(".notes-total").textContent).toContain("31 篇");
    expect(headings()).toEqual(["已置顶，本页2 篇", "笔记，本页1 篇"]);
    expect([...container.querySelectorAll(".notes-list-item strong span")].map(el => el.textContent)).toEqual(items.map(n => n.title));
    container.querySelector(".notes-trash-tab").click();
    await flush();
    expect(headings()).toEqual(["已删除，1 篇"]);
    expect(container.querySelectorAll(".notes-list-item")).toHaveLength(1);
  });

  it("记事本保存失败保留草稿，处理对话框重试后复用原状态位", async () => {
    const { default: NotesView } = await import("../src/components/NotesView.vue");
    const { listNotes, getNote, updateNote } = await import("../src/api/client.js");
    const record = { id: "test-note", title: "读书会", content: { type: "doc", content: [{ type: "paragraph" }] },
      plainText: "", isPinned: false, revision: 1 };
    listNotes.mockResolvedValueOnce({ page: 1, total: 1, items: [record] });
    getNote.mockResolvedValueOnce(record);
    updateNote.mockRejectedValueOnce(new Error("保存失败")).mockResolvedValueOnce({ ...record, title: "周六读书会", revision: 2 });
    const { container } = await mountShell("/notes", user(), createMemoryHistory(), key => key === "notes" ? NotesView : probePage(key));
    const get = selector => container.querySelector(selector);
    get(".notes-list-item").click();
    await flush();
    const state = get(".notes-save-state");
    const title = get('[aria-label="笔记名称"]');
    title.value = "周六读书会";
    title.dispatchEvent(new Event("input", { bubbles: true }));
    get('[aria-label="立即保存"]').click();
    await flush();
    expect(state.textContent).toContain("未同步");
    expect(get(".notes-drafts-trigger").textContent).toContain("1");
    expect(get(".notes-notice")).toBeNull();
    state.querySelector("button").click();
    await nextTick();
    get("dialog.notes-notice[open] > button").click();
    await flush();
    expect(get(".notes-notice")).toBeNull();
    expect(get(".notes-save-state")).toBe(state);
    expect(state.textContent).toContain("已同步");
    expect(get(".notes-list-item").textContent).toContain("周六读书会");
    expect(get(".notes-drafts-trigger").textContent).toContain("0");
  });

  it("记事本与经期拒绝离开时保留页面，扫雷离开时暂停", async () => {
    const { router, container } = await mountShell("/notes");
    fixture.leave = false;
    await router.push("/weather");
    expect(router.currentRoute.value.name).toBe("notes");
    expect(container.querySelector('[data-page="notes"]')).not.toBeNull();
    fixture.leave = true;
    await router.push("/menstrual-cycle"); await flush();
    fixture.leave = false;
    await router.push("/weather");
    expect(router.currentRoute.value.name).toBe("menstrual-cycle");
    fixture.leave = true;
    await router.push("/minesweeper"); await flush();
    await router.push("/weather"); await flush();
    expect(fixture.pauses).toBe(1);
  });

  it("改期快捷日期跟随跨年和排班变化，已提交的批次与手动日期保持不变", async () => {
    const { default: TodoPlanner } = await import("../src/components/TodoPlanner.vue");
    const today = ref("2026-12-31");
    const overrides = ref(new Map());
    const rows = [1, 2].map(id => ({ id, content: "待办" + id, todo_date: "2026-12-28", quadrant: 2 }));
    const move = vi.fn(async () => {
      // 第一项保存时收到别处更新的排班，余下事项仍使用提交时确认的日期。
      overrides.value.set("2027-01-05", { type: "holiday" });
      await nextTick();
    });
    const app = createApp({
      render: () => h(TodoPlanner, {
        rows, filter: "backlog", today: today.value, date: "2026-12-30", label: "遗留待办",
        overrides: overrides.value, ready: true, quadrants: [{ key: 2, title: "重要且紧急" }],
        move, reload: async () => true,
      }),
    });
    apps.push(app);
    const host = document.createElement("div");
    document.body.append(host);
    app.mount(host);
    await flush();
    const box = document.querySelector("body > dialog.tp[open]");
    const field = box.querySelector('input[type="date"]');
    expect(field.value).toBe("2026-12-31");
    today.value = "2027-01-01";
    await nextTick();
    expect(field.value).toBe("2027-01-01");
    const workday = [...box.querySelectorAll(".tp-dates button")].find(b => b.textContent.trim() === "下一工作日");
    workday.click();
    await nextTick();
    expect(field.value).toBe("2027-01-04");
    overrides.value.set("2027-01-04", { type: "holiday" });
    await nextTick();
    expect(field.value).toBe("2027-01-05");
    box.querySelector(".tp-title button").click();
    await nextTick();
    box.querySelector(".tp-apply").click();
    await flush();
    expect(move.mock.calls.map(call => call[1])).toEqual(["2027-01-05", "2027-01-05"]);
    expect(box.querySelector('[role="status"]').textContent).toContain("2027-01-05");
    expect(field.value).toBe("2027-01-06");
    field.value = "2027-02-08";
    field.dispatchEvent(new Event("input"));
    today.value = "2027-01-02";
    overrides.value.clear();
    await nextTick();
    expect(field.value).toBe("2027-02-08");
    expect(workday.getAttribute("aria-pressed")).toBe("false");
  });

  it("四象限改期在独立浮层逐项保存，部分失败时保留反馈，重复和提醒不被批量改写", async () => {
    const { default: TodoPlanner } = await import("../src/components/TodoPlanner.vue");
    const rows = ref([{ id: 1, content:"买花", quadrant:2 }, { id:2, content:"买菜", quadrant:2 },
      { id:3, content:"还款", quadrant:2, remind_at:"2026-12-16 08:30" }]);
    const move = vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("保存失败"));
    const reload = vi.fn(async () => { rows.value=rows.value.slice(1); return true; });
    const app = createApp({ render: () => h(TodoPlanner, { rows:rows.value, today:"2026-12-15", date:"2026-12-15",
      label:"今天", quadrants:[{key:2,title:"重要且紧急"}], filter:"day", move, reload }) });
    apps.push(app);
    const host = document.createElement("div");
    document.body.append(host);
    app.mount(host);
    await flush();
    const box = document.querySelector("body > dialog.tp[open]");
    expect(host.querySelector("dialog")).toBeNull();
    expect(box.querySelectorAll("input[type=checkbox]")).toHaveLength(2);
    box.querySelector(".tp-title button").click();
    await nextTick();
    box.querySelector(".tp-apply").click();
    await flush();
    expect(move).toHaveBeenCalledTimes(2);
    expect(reload).toHaveBeenCalledOnce();
    expect(box.querySelector('[role="status"]').textContent).toContain("已改期 1 项。保存失败");
    expect(box.querySelectorAll("input[type=checkbox]")).toHaveLength(1);
    box.querySelector("input[type=checkbox]").click();
    await nextTick();
    box.querySelector(".tp-apply").click();
    await flush();
    expect(move.mock.lastCall[0].id).toBe(2);
    expect(box.querySelector('[role="status"]').textContent).toContain("2026-12-16");
  });

  it("普通清单保留共享信息与日期，两端使用相同分组，顶栏不重复显示进度", async () => {
    const { default: TodoQuadrantView } = await import("../src/components/TodoQuadrantView.vue");
    const { getTodoPreferences, getPersonalTodoWorkspace } = await import("../src/api/client.js");
    getTodoPreferences.mockResolvedValueOnce({ preferences: { mode: "simple", quadrantLayout: "grid" } });
    getPersonalTodoWorkspace.mockResolvedValueOnce({
      workspace: { id: 7, name: "一起读书", isShared: true, memberCount: 3, members: [] }
    });
    const date = "2026-10-09";
    fixture.getPersonalTodos.mockResolvedValue({ workspaceId: 7, items: [
      { id: 1, workspace_id: 7, todo_date: date, revision: 1, content: "归还书籍", completed: true }
    ] });
    const { container } = await mountShell(`/personal-todo?fromCalendar=month&date=${date}&originDate=${date}`,
      user(), createMemoryHistory(), key => key === "personal-todo" ? TodoQuadrantView : probePage(key));
    const get = selector => container.querySelector(selector);
    await vi.waitFor(() => expect(get(".todo-page.is-simple .todo-desktop-board")?.textContent).toContain("归还书籍"));
    expect(get(".todo-desktop-overview").textContent).toContain("一起读书");
    expect(get(".todo-desktop-summary").textContent).toContain("2026年10月9日");
    expect(get(".todo-desktop-summary").children).toHaveLength(1);
    expect(get(".todo-view-options")).toBeNull();
    for (const root of [".todo-mobile", ".todo-desktop-board"]) {
      expect(get(root + " .persistent-section").textContent).toContain("长期留意");
      expect(get(root + " .persistent-section .task-check")).toBeNull();
      expect(get(root + " [data-task-group=current] h3 span").textContent).toBe("1");
      expect(get(root + " [data-task-group=completed]")).toBeNull();
      expect(get(root + " [data-todo-id='1'].is-done")).not.toBeNull();
    }
  }, 15000);

  it("长期待办复用排序弹窗且独立于当日顺序和日期", async () => {
    const { default: TodoQuadrantView } = await import("../src/components/TodoQuadrantView.vue");
    const { getTodoPreferences, getPersistentTodos, savePersistentTodoOrder, savePersonalTodoOrder } =
      await import("../src/api/client.js");
    getTodoPreferences.mockResolvedValueOnce({ preferences: { mode: "simple", quadrantLayout: "grid" } });
    const items = [1, 2, 3].map(key => ({ id: "long-" + key, content: "长期事项" + key }));
    getPersistentTodos.mockResolvedValueOnce({ workspaceId: 7, items });
    savePersistentTodoOrder.mockResolvedValueOnce({ workspaceId: 7, items: [items[1], items[0], items[2]] });
    const { container } = await mountShell("/personal-todo", user(), createMemoryHistory(),
      key => key === "personal-todo" ? TodoQuadrantView : probePage(key));
    const sort = () => container.querySelector('.todo-mobile [aria-label="调整长期待办顺序"]');
    await vi.waitFor(() => expect(sort()).toBeTruthy());
    sort().click();
    await flush();
    const dialog = document.querySelector(".todo-order[open]");
    expect(dialog.querySelector("h2").textContent).toBe("长期待办排序");
    dialog.querySelector('[aria-label="上移 长期事项2"]').click();
    await flush();
    dialog.querySelector(".primary").click();
    await vi.waitFor(() => expect(dialog.open).toBe(false));
    expect(savePersistentTodoOrder.mock.lastCall[1]).toEqual({
      expectedWorkspaceId: 7, originalIds: ["long-1", "long-2", "long-3"], ids: ["long-2", "long-1", "long-3"]
    });
    expect(savePersonalTodoOrder).not.toHaveBeenCalled();
    container.querySelector('.todo-mobile-header [aria-label="后一天"]').click();
    await flush();
    for (const root of [".todo-mobile", ".todo-desktop-board"]) {
      const labels = [...container.querySelectorAll(root + " .persistent-section .text")].map(e => e.textContent);
      expect(labels).toEqual(["长期事项2", "长期事项1", "长期事项3"]);
    }
  }, 15000);

  it("电脑和手机共用每日顺序，完成原位更新，保存排序携带工作区和版本", async () => {
    const { default: TodoQuadrantView } = await import("../src/components/TodoQuadrantView.vue");
    const { getTodoPreferences, savePersonalTodoOrder } = await import("../src/api/client.js");
    getTodoPreferences.mockResolvedValueOnce({ preferences: { mode: "simple", quadrantLayout: "grid" } });
    const date = "2026-10-09";
    const items = [1,2,3].map(id => ({ id, workspace_id:7, todo_date:date, quadrant:2, revision:1,
      content:"书籍"+id, completed:id === 2, sort_order:0 }));
    fixture.getPersonalTodos.mockResolvedValue({ workspaceId:7, items, orders:{ [date]: { revision:2, ids:["3","2","1"] } } });
    fixture.updatePersonalTodo.mockResolvedValueOnce({ item:{ ...items[2], completed:true, revision:2 } });
    const { container } = await mountShell("/personal-todo?fromCalendar=month&date="+date+"&originDate="+date,
      user(), createMemoryHistory(), key => key === "personal-todo" ? TodoQuadrantView : probePage(key));
    const all = root => [...container.querySelectorAll(root+" .is-continuous [data-todo-id]")];
    const checkOrder = ids => {
      for (const root of [".todo-mobile",".todo-desktop-board"]) {
        expect(all(root).map(el => el.dataset.todoId)).toEqual(ids);
      }
    };
    await vi.waitFor(() => checkOrder(["3","2","1"]));
    const first = all(".todo-mobile")[0];
    first.querySelector(".task-check").click();
    await vi.waitFor(() => expect(first.classList.contains("is-done")).toBe(true));
    expect(all(".todo-mobile")[0]).toBe(first);
    checkOrder(["3","2","1"]);
    container.querySelector(".todo-desktop-board .task-order").click();
    await flush();
    const modal = document.querySelector(".todo-order[open]");
    modal.querySelector('[aria-label="上移 书籍2"]').click();
    await flush();
    modal.querySelector(".primary").click();
    await vi.waitFor(() => checkOrder(["2","3","1"]));
    expect(savePersonalTodoOrder.mock.lastCall[1]).toEqual({ date, expectedWorkspaceId:7, revision:2, ids:["2","3","1"] });
    expect(modal.open).toBe(false);
  }, 15000);

  it.each(["grid", "list"])("电脑四象限 %s 通过标签查看长期待办，切回后保持原布局和滚动位置", async layout => {
    const { default: TodoQuadrantView } = await import("../src/components/TodoQuadrantView.vue");
    const { getTodoPreferences, getPersistentTodos } = await import("../src/api/client.js");
    getTodoPreferences.mockResolvedValueOnce({ preferences: { mode: "quadrant", quadrantLayout: layout } });
    getPersistentTodos.mockResolvedValueOnce({ workspaceId: 7, items: [
      { id: "long-1", content: "长期关注一" }, { id: "long-2", content: "长期关注二" }
    ] });
    const { container } = await mountShell("/personal-todo", user(), createMemoryHistory(),
      key => key === "personal-todo" ? TodoQuadrantView : probePage(key));
    const get = selector => container.querySelector(".todo-desktop-board " + selector);
    await vi.waitFor(() => expect(get("#todo-desktop-persistent-tab")?.textContent).toContain("共 2 项"));
    const day = get("#todo-desktop-day-tab"), long = get("#todo-desktop-persistent-tab");
    const panel = tab => get("#" + tab.getAttribute("aria-controls"));
    const actions = get(".todo-desktop-board-actions");
    const tools = get(".todo-persistent-actions");
    const card = panel(day).querySelector(".todo-q-body");
    expect(day.getAttribute("aria-selected")).toBe("true");
    expect(panel(day).querySelectorAll(".todo-q-add")).toHaveLength(4);
    expect(panel(day).querySelector(".persistent-section")).toBeNull();
    expect(panel(long).style.display).toBe("none");
    expect(tools.style.display).toBe("none");
    card.scrollTop = 50;
    long.click();
    await flush();
    expect(panel(day).style.display).toBe("none");
    expect(actions.style.display).toBe("none");
    expect(panel(long).style.display).not.toBe("none");
    expect(panel(long).querySelectorAll(".persistent-section li")).toHaveLength(2);
    expect(tools.querySelector('[aria-label="新增长期待办"]')).not.toBeNull();
    expect(tools.querySelector('[aria-label="调整长期待办顺序"]')).not.toBeNull();
    const list = panel(long).querySelector("ul");
    list.scrollTop = 87;
    long.dispatchEvent(new KeyboardEvent("keydown", { key:"Home", bubbles:true }));
    await flush();
    expect(day.getAttribute("aria-selected")).toBe("true");
    expect(panel(day).querySelector(".todo-q-body")).toBe(card);
    expect(card.scrollTop).toBe(50);
    expect(actions.querySelector(".todo-view-options [aria-pressed=true]").textContent.trim())
      .toBe(layout === "grid" ? "网格" : "列表");
    day.dispatchEvent(new KeyboardEvent("keydown", { key:"End", bubbles:true }));
    await flush();
    const pickup = get("#todo-desktop-pickup-tab");
    expect(pickup.getAttribute("aria-selected")).toBe("true");
    expect(panel(pickup).querySelector(".description").textContent).toContain("001234");
    expect(container.querySelector("#todo-pickup-tab").getAttribute("aria-selected")).toBe("true");
    pickup.dispatchEvent(new KeyboardEvent("keydown", { key:"ArrowLeft", bubbles:true }));
    await flush();
    expect(panel(long).querySelector("ul").scrollTop).toBe(87);
    expect(container.querySelector("#todo-persistent-tab").getAttribute("aria-selected")).toBe("true");
  }, 15000);

  it("手机四象限切换长期清单时移除中央加号，返回时按当前网格重测并保留滚动位置", async () => {
    const { default: TodoQuadrantView } = await import("../src/components/TodoQuadrantView.vue");
    const { container } = await mountShell("/personal-todo", user(), createMemoryHistory(),
      key => key === "personal-todo" ? TodoQuadrantView : probePage(key));
    const get = selector => container.querySelector(selector);
    await vi.waitFor(() => expect(get("#todo-persistent-panel")?.textContent).toContain("长期留意"));
    const grid = get(".todo-mobile-quadrants");
    const topLeft = grid.querySelector(".todo-mobile-quadrant-body");
    const day = get("#todo-day-tab"), persistent = get("#todo-persistent-tab");
    const panel = tab => get("#" + tab.getAttribute("aria-controls"));
    get(".todo-page").getBoundingClientRect = () => ({ left:0, top:50 });
    get(".todo-mobile").getBoundingClientRect = () => ({ top:100, bottom:800 });
    let height = 640;
    grid.getBoundingClientRect = () => ({ left:12, top:160, width:366, height });
    window.dispatchEvent(new Event("resize"));
    await flush();
    expect(day.getAttribute("aria-selected")).toBe("true");
    expect(panel(persistent).style.display).toBe("none");
    expect(panel(day).querySelector(".persistent-section")).toBeNull();
    expect(get(".todo-radial-host").style.getPropertyValue("--todo-radial-top")).toBe("430px");
    topLeft.scrollTop = 37;
    persistent.click();
    await flush();
    expect(panel(day).style.display).toBe("none");
    expect(panel(persistent).style.display).not.toBe("none");
    expect(get(".todo-radial-add")).toBeNull();
    expect(get(".todo-persistent-actions [aria-label='新增长期待办']")).not.toBeNull();
    expect(get("#todo-desktop-persistent-tab").getAttribute("aria-selected")).toBe("true");
    expect(get("#todo-desktop-day-panel").style.display).toBe("none");
    height = 600;
    persistent.dispatchEvent(new KeyboardEvent("keydown", { key:"ArrowLeft", bubbles:true }));
    await flush();
    expect(day.getAttribute("aria-selected")).toBe("true");
    expect(get(".todo-radial-host").style.left).toBe("195px");
    expect(get(".todo-radial-host").style.getPropertyValue("--todo-radial-top")).toBe("410px");
    expect(get(".todo-mobile-quadrant-body")).toBe(topLeft);
    expect(topLeft.scrollTop).toBe(37);
    expect(panel(persistent).style.display).toBe("none");
  }, 15000);

  it("电脑与手机四象限共享未完成筛选，切换时保留整天进度和日期", async () => {
    const { default: TodoQuadrantView } = await import("../src/components/TodoQuadrantView.vue");
    const date = "2026-10-09";
    const item = { workspace_id: 7, todo_date: date, quadrant: 2, revision: 1, sort_order: 1 };
    fixture.getPersonalTodos.mockResolvedValue({ workspaceId: 7, items: [
      { ...item, id: 1, content: "归还书籍", completed: true },
      { ...item, id: 2, content: "整理书桌", completed: false, quadrant: null }
    ] });
    const { container } = await mountShell("/personal-todo?fromCalendar=month&date=" + date + "&originDate=" + date,
      user(), createMemoryHistory(), key => key === "personal-todo" ? TodoQuadrantView : probePage(key));
    const get = selector => container.querySelector(selector);
    await vi.waitFor(() => expect(get(".todo-desktop-board")?.textContent).toContain("归还书籍"));
    expect(get(".todo-unclassified, .todo-unclassified-trigger, .todo-unclassified-dialog")).toBeNull();
    for (const root of [".todo-desktop-board", ".todo-mobile-quadrants"]) {
      expect(get(root + ' .is-emerald [data-todo-id="2"]')).not.toBeNull();
      expect(get(root + ' .is-red [data-todo-id="1"]')).not.toBeNull();
      expect(get(root).querySelectorAll('[data-todo-id="2"]')).toHaveLength(1);
    }
    const desktop = get(".todo-bridge .todo-focus-open");
    const mobile = get(".todo-mobile-board-actions .todo-focus-open");
    desktop.click();
    await flush();
    for (const selector of [".todo-desktop-board", ".todo-mobile-quadrants"]) {
      expect(get(selector).textContent).toContain("整理书桌");
      expect(get(selector).textContent).not.toContain("归还书籍");
    }
    for (const root of [".todo-mobile", ".todo-desktop-board"]) {
      expect(container.querySelectorAll(root + " .persistent-section")).toHaveLength(1);
      expect(get(root + " .persistent-section").textContent).toContain("长期留意");
    }
    expect(mobile.getAttribute("aria-pressed")).toBe("true");
    expect(get(".todo-mobile-board-progress").textContent).toContain("1/2");
    expect(get(".todo-side-progress").getAttribute("aria-valuenow")).toBe("50");
    mobile.click();
    await flush();
    expect(get(".todo-desktop-board").textContent).toContain("归还书籍");
    expect(get(".todo-desktop-summary").textContent).toContain("2026年10月9日");
    expect(desktop.getAttribute("aria-pressed")).toBe("false");
  }, 15000);

  it("默认万年历不读日程，日期推算和班休统计共用排班，模式切换按账号保存", async () => {
    const { default: CalendarView } = await import("../src/components/CalendarView.vue");
    localStorage.setItem("calendar:router-test:workspace", "7");
    const { router, container } = await mountShell("/calendar?view=month&date=2026-10-09", user(),
      createMemoryHistory(), key => key === "calendar" ? CalendarView : probePage(key));
    const get = selector => container.querySelector(selector);
    expect(get(".alm-detail").textContent).toContain("丙午马年");
    expect(get(".alm-season h3 span").textContent).toContain("共 2 个");
    expect(get(".alm-month-stats h3 span").textContent).toContain("共 31 天");
    expect(get(".alm-break h3 span").textContent).toContain("距所选日 84 天");
    expect(get(".alm-next").textContent).toContain("01/01 – 01/03");
    get(".alm-next").click();
    await flush();
    expect(router.currentRoute.value.query.date).toBe("2027-01-01");
    expect(get(".alm-break h3 span").textContent).toContain("还剩 3 天");
    expect(get(".alm-return").textContent).toContain("01/04 周一");
    get(".alm-return").click();
    await flush();
    expect(router.currentRoute.value.query.date).toBe("2027-01-04");
    await router.push({ name: "calendar", query: { view: "month", date: "2026-10-09" } });
    await flush();
    expect(fixture.getCalendarEvents).not.toHaveBeenCalled();
    expect(fixture.getPersonalTodos).not.toHaveBeenCalled();
    get(".date-calc").click();
    await flush();
    const unit = get('[aria-label="推算单位"]');
    unit.value = "workday";
    unit.dispatchEvent(new Event("change"));
    const amount = get("#cal-date-amount");
    amount.value = "1";
    amount.dispatchEvent(new Event("input"));
    await nextTick();
    get(".date-tools .primary").click();
    await flush();
    expect(router.currentRoute.value.query.date).toBe("2026-10-10");
    get(".holiday-open").click();
    await nextTick();
    const sheet = document.querySelector(".ch-sheet[open]");
    sheet.querySelector("nav button:nth-child(2)").click();
    await nextTick();
    expect(sheet.querySelectorAll(".ch-stats tbody tr")).toHaveLength(12);
    sheet.querySelector("header button").click();
    await nextTick();
    get(".cal-mode").click();
    await flush();
    expect(get(".summary-content")).not.toBeNull();
    expect(localStorage.getItem("calendar:mode:router-test")).toBe("schedule");
    expect(fixture.getCalendarEvents).toHaveBeenCalled();
    get(".cal-mode").click();
    await flush();
    expect(get(".alm-detail")).not.toBeNull();
    expect(localStorage.getItem("calendar:mode:router-test")).toBe("almanac");
    await router.push({ name:"calendar", query:{view:"day", date:"2026-10-10", schedule:"1"} });
    await flush();
    expect(get(".schedule-add")).not.toBeNull();
    expect(router.currentRoute.value.query).toEqual({view:"day",date:"2026-10-10"});
    expect(localStorage.getItem("calendar:mode:router-test")).toBe("almanac");
  }, 15000);

  it("统一月历只读取事项接口，完成与撤销使用同一重复实例，清单跳转保留定位", async () => {
    const { default: CalendarView } = await import("../src/components/CalendarView.vue");
    const date = "2028-02-29", occurrenceKey = "weekly/" + date;
    const item = { itemId: "weekly", occurrenceKey, date, title: "整理票据", kind: "date", originalDate: date,
      repeat: "weekly", status: "open", workspaceId: null, visibility: "private", version: 3, instanceVersion: 1 };
    fixture.getAgenda.mockImplementation(async () => ({ workspaceId: null, items: [{ ...item }] }));
    fixture.saveAgenda.mockImplementation(async (_token, action, id, body) => {
      expect([action, id]).toEqual(["completion", item.itemId]);
      item.status = body.status;
      item.instanceVersion++;
      return { version: 3 };
    });
    localStorage.setItem("calendar:mode:router-test", "schedule");
    const { router, container } = await mountShell("/calendar?view=month&date=" + date,
      user({ unifiedAgenda: true }), createMemoryHistory(), key => key === "calendar" ? CalendarView : probePage(key));
    expect(fixture.getCalendarEvents).not.toHaveBeenCalled();
    expect(fixture.getPersonalTodos).not.toHaveBeenCalled();
    expect(container.querySelectorAll(".ag-row")).toHaveLength(1);
    for (const [status, instanceVersion] of [["done", 1], ["open", 2]]) {
      container.querySelector(".ag-check").click();
      await flush();
      expect(fixture.saveAgenda.mock.lastCall[3]).toMatchObject({ view: "calendar", occurrenceKey, status, instanceVersion });
      expect(container.querySelector(".ag-check").getAttribute("aria-pressed")).toBe(String(status === "done"));
    }
    container.querySelector(".ag-content").click();
    await nextTick();
    document.querySelector("body > dialog.ae .ae-top .ae-text").click();
    await flush();
    expect(router.currentRoute.value.query).toMatchObject({ date, agendaKey: occurrenceKey, fromCalendar: "month" });
    expect(probes.get("personal-todo").props.agendaKey).toBe(occurrenceKey);
    expect(probes.get("personal-todo").props.unifiedAgenda).toBe(true);
  }, 15000);

  it("新建事项浮层默认仅自己，失败保留草稿，重试使用原编号并清理草稿", async () => {
    const { default: CalendarView } = await import("../src/components/CalendarView.vue");
    localStorage.setItem("calendar:router-test:workspace", "7");
    fixture.getAgenda.mockImplementation(async (_, query) => ({ workspaceId: query.calendarWorkspaceId ?? null, items: [] }));
    fixture.saveAgenda.mockRejectedValueOnce(Object.assign(new Error("保存失败"), { status: 503 }))
      .mockResolvedValueOnce({ version: 1 });
    localStorage.setItem("calendar:mode:router-test", "schedule");
    const { container } = await mountShell("/calendar?view=month&date=2028-02-29",
      user({ unifiedAgenda: true }), createMemoryHistory(), key => key === "calendar" ? CalendarView : probePage(key));
    container.querySelector('[aria-label="添加当天事项"]').click();
    await nextTick();
    const dialog = document.querySelector("body > dialog.ae[open]");
    expect(container.querySelector(".ae")).toBeNull();
    expect(dialog.querySelector("select").value).toBe("private");
    const title = dialog.querySelector(".ae-title input");
    title.value = "设计复核";
    title.dispatchEvent(new Event("input"));
    await nextTick();
    dialog.querySelector(".primary").click();
    await flush();
    expect(dialog.querySelector(".ae-feedback").textContent).toContain("保存失败");
    expect(title.value).toBe("设计复核");
    const draftKey = Object.keys(sessionStorage).find(k => k.startsWith("agenda:draft:"));
    expect(JSON.parse(sessionStorage.getItem(draftKey)).form.title).toBe(title.value);
    dialog.querySelector(".primary").click();
    await flush();
    const writes = fixture.saveAgenda.mock.calls.map(args => args[3]);
    expect(writes).toHaveLength(2);
    expect(writes[0]).toEqual(writes[1]);
    expect(writes[1]).toMatchObject({ visibility: "private", changes: { date: "2028-02-29", title: "设计复核" } });
    expect(sessionStorage.getItem(draftKey)).toBeNull();
    expect(document.querySelector("dialog.ae")).toBeNull();
  }, 15000);

  it("修改重复事项先预览再提交，冲突后保留草稿并主动载入新版本", async () => {
    const { default: CalendarView } = await import("../src/components/CalendarView.vue");
    const date = "2028-02-29";
    const item = { itemId: "team", occurrenceKey: "team/" + date, date, originalDate: date, title: "每周讨论",
      kind: "date", repeat: "weekly", status: "open", workspaceId: null, visibility: "private", version: 5, instanceVersion: 1 };
    fixture.getAgenda.mockResolvedValue({ workspaceId: null, items: [item] });
    fixture.getAgendaEntry.mockResolvedValueOnce({ version: 5, fields: item, entry: item })
      .mockResolvedValueOnce({ version: 6, entry: { ...item, title: "其他端的修改", version: 6 } });
    fixture.saveAgenda.mockResolvedValueOnce({ previewToken: "checked", affected: [], conflicts: [], boundary: date })
      .mockRejectedValueOnce(Object.assign(new Error("版本冲突"), { status: 409 }));
    localStorage.setItem("calendar:mode:router-test", "schedule");
    const { container } = await mountShell("/calendar?view=month&date=" + date,
      user({ unifiedAgenda: true }), createMemoryHistory(), key => key === "calendar" ? CalendarView : probePage(key));
    container.querySelector(".ag-content").click();
    await flush();
    const dialog = document.querySelector("body > dialog.ae[open]");
    dialog.querySelector(".ae-scope button:nth-child(2)").click();
    await flush();
    const title = dialog.querySelector(".ae-title input");
    title.value = "新的议题";
    title.dispatchEvent(new Event("input"));
    await nextTick();
    dialog.querySelector(".primary").click();
    await flush();
    expect(fixture.saveAgenda.mock.lastCall[3]).toMatchObject({ scope: "future", preview: true });
    expect(dialog.querySelector("h2").textContent).toBe("确认修改范围");
    dialog.querySelector(".primary").click();
    await flush();
    expect(fixture.saveAgenda.mock.lastCall[3]).toMatchObject({ scope: "future", previewToken: "checked" });
    expect(dialog.querySelector(".ae-title input").value).toBe("新的议题");
    expect(dialog.querySelector(".primary").disabled).toBe(true);
    dialog.querySelector(".ae-feedback button").click();
    await flush();
    expect(document.querySelector(".ae-title input").value).toBe("其他端的修改");
    expect(fixture.saveAgenda).toHaveBeenCalledTimes(2);
  }, 15000);

  it("桌面月历只汇总本月，跨日安排计一次，周视图可以打开相同日程的列表", async () => {
    const { default: CalendarView } = await import("../src/components/CalendarView.vue");
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1100);
    localStorage.setItem("calendar:router-test:workspace", "7");
    const event = { id: 1, originalDate: "2026-10-09", title: "跨日活动", allDay: true,
      start: "2026-10-09T00:00", end: "2026-10-11T00:00" };
    fixture.getCalendarEvents.mockResolvedValueOnce({ items: [event, {
      ...event, id: 2, originalDate: "2026-11-01", start: "2026-11-01T00:00", end: "2026-11-02T00:00"
    }] }).mockResolvedValueOnce({ items: [event] });
    const task = { id: 5, workspace_id: 7, content: "取票", todo_date: "2026-10-09", revision: 1 };
    fixture.getPersonalTodos.mockResolvedValue({ workspaceId: 7, items: [
      task, { ...task, id: 6, completed: true }, { ...task, id: 7, todo_date: "2026-11-01" }
    ] });
    localStorage.setItem("calendar:mode:router-test", "schedule");
    const { container } = await mountShell("/calendar?view=month&date=2026-10-10", user(),
      createMemoryHistory(), key => key === "calendar" ? CalendarView : probePage(key));
    expect(container.querySelectorAll(".desktop .month-board .dt")).toHaveLength(42);
    expect([...container.querySelectorAll(".month-overview b")].map(e => e.textContent)).toEqual(["1", "1"]);
    container.querySelectorAll(".segments button")[2].click();
    await flush();
    container.querySelector(".weekly .schedule-heading button").click();
    await flush();
    expect(container.querySelectorAll(".schedule-modal .event-choice")).toHaveLength(1);
    expect(container.querySelector(".event-choice").textContent).toContain("跨日活动");
  }, 15000);

  it("主页顶栏仅保留日历，其他页面仍按目标权限排列快捷入口", async () => {
    const { router, container, currentUser } = await mountShell();
    const buttons = () => [...container.querySelectorAll(".mobile-app-bar .mobile-page-quick-switch")];
    const labels = () => buttons().map((button) => button.textContent.trim());

    expect(labels()).toEqual(["日历"]);
    buttons()[0].click();
    await flush();
    expect(router.currentRoute.value.fullPath).toBe("/calendar");
    for (const key of ["calendar", "notes", "accounting"]) {
      await router.push({ name: key });
      expect(labels(), key).toEqual(["主页", "待办"]);
    }
    await router.push("/weather");
    expect(labels()).toEqual(["主页", "日历", "待办"]);
    buttons()[1].click();
    await flush();
    expect(router.currentRoute.value.fullPath).toBe("/calendar");

    await router.push("/personal-todo");
    expect(labels()).toEqual(["主页", "日历", "天气"]);
    currentUser.value.permissions.menuKeys = ["home", "personal-todo", "weather"];
    await flush();
    expect(labels()).toEqual(["主页", "天气"]);
    await router.push("/weather");
    expect(labels()).toEqual(["主页", "待办"]);
    buttons()[0].click();
    await flush();
    expect(labels()).toEqual([]);
    currentUser.value.permissions.menuKeys = ["home", "calendar"];
    await flush();
    expect(labels()).toEqual(["日历"]);
    currentUser.value.permissions.menuKeys = ["home"];
    await flush();
    expect(labels()).toEqual([]);
  });

  it("个人待办顶栏的日历按钮在月视图中打开所选日期", async () => {
    const { default: TodoQuadrantView } = await import("../src/components/TodoQuadrantView.vue");
    const date = "2028-02-29";
    const { router, container } = await mountShell(`/personal-todo?fromCalendar=day&date=${date}&originDate=${date}`,
      user(), createMemoryHistory(), key => key === "personal-todo" ? TodoQuadrantView : probePage(key));
    container.querySelector('.mobile-app-bar [aria-label="打开日历"]').click();
    await flush();
    expect(router.currentRoute.value.name).toBe("calendar");
    expect(router.currentRoute.value.query).toEqual({ view: "month", date });
  });

  it("移动日历快捷入口按选中日期打开个人待办，返回后仍可直接回主页", async () => {
    vi.stubGlobal("innerWidth", 375);
    const { default: CalendarView } = await import("../src/components/CalendarView.vue");
    const { router, container, currentUser } = await mountShell("/calendar?view=day&date=2028-02-28",
      user(), createMemoryHistory(), key => key === "calendar" ? CalendarView : probePage(key));
    const bar = container.querySelector(".mobile-app-bar");
    const todos = () => bar.querySelector('[aria-label="切换到个人待办"]');
    container.querySelector('.period [aria-label="下一日"]').click();
    await flush();
    todos().click();
    await flush();
    expect(router.currentRoute.value.name).toBe("personal-todo");
    const target = probes.get("personal-todo").props;
    expect(target.calendarOrigin).toEqual({ view: "day", date: "2028-02-29", targetDate: "2028-02-29" });
    expect(target.notificationTarget).toBeNull();
    router.back();
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe("calendar"));
    expect(router.currentRoute.value.query).toEqual({ view: "day", date: "2028-02-29" });
    currentUser.value = user({ role: "user", permissions: { menuKeys: ["home", "calendar"] } });
    await flush();
    expect(todos()).toBeNull();
    bar.querySelector('[aria-label="返回主页"]').click();
    await flush();
    expect(router.currentRoute.value.name).toBe("home");
    expect(router.currentRoute.value.query).toEqual({});
  }, 15000);

  it("从周视图进入另一日期的整日待办，保留原选中日，日期入口不附带通知目标", async () => {
    const { default: CalendarView } = await import("../src/components/CalendarView.vue");
    localStorage.setItem("calendar:router-test:workspace", "7");
    localStorage.setItem("calendar:mode:router-test", "schedule");
    const { router, container } = await mountShell("/calendar?view=week&date=2028-02-27", user(),
      createMemoryHistory(), key => key === "calendar" ? CalendarView : probePage(key));
    const day = container.querySelector('[aria-label="2028-02-26 管理待办"]');
    expect(day).not.toBeNull();
    day.click();
    await nextTick();
    container.querySelector(".cal-todo-dialog .ct-open-day").click();
    await flush();
    expect(router.currentRoute.value.name).toBe("personal-todo");
    const target = probes.get("personal-todo").props;
    expect(target.calendarOrigin).toEqual({ view: "week", date: "2028-02-27", targetDate: "2028-02-26" });
    expect(target.notificationTarget).toBeNull();
    expect(target.canOpenCalendar).toBe(true);
  }, 15000);

  it("从待办定位日历前先明确开启，冲突重试使用新版本并保留用户选择的跨日提醒", async () => {
    const { default: CalendarView } = await import("../src/components/CalendarView.vue");
    const item = { id: 5, workspace_id: 7, content: "核对账目", todo_date: "2096-02-28", revision: 3 };
    fixture.getPersonalTodos.mockResolvedValue({ workspaceId: 7, items: [item] });
    fixture.updatePersonalTodo.mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }))
      .mockResolvedValueOnce({ item: { ...item, todo_date: "2096-02-29", revision: 5 } });
    fixture.getPersonalTodo.mockResolvedValueOnce({ item: { ...item, revision: 4, content: "核对账目和发票" } });
    const { router, container } = await mountShell("/calendar?view=day&date=2096-02-28&todoId=5&workspaceId=7",
      user(), createMemoryHistory(), key => key === "calendar" ? CalendarView : probePage(key));
    expect(fixture.getPersonalTodos).not.toHaveBeenCalled();
    const enable = [...container.querySelectorAll(".cal-switch")].find(button => button.textContent.includes("显示待办"));
    enable.click();
    await flush();
    container.querySelector("dialog").dispatchEvent(new Event("cancel", { cancelable: true }));
    await flush();
    expect(router.currentRoute.value.query).toEqual({ view: "day", date: "2096-02-28" });
    container.querySelector(".ct-located .ct-move").click();
    await nextTick();
    const reminder = container.querySelector('[name="reminder"]');
    reminder.value = "2096-02-28T16:30";
    reminder.dispatchEvent(new Event("input"));
    await nextTick();
    container.querySelector(".ct-save").click();
    await flush();
    expect(container.querySelector(".ct-original .ct-link").parentElement.textContent).toContain("核对账目和发票");
    container.querySelector(".ct-original .ct-link").click();
    await nextTick();
    container.querySelector(".ct-save").click();
    await flush();
    expect(fixture.updatePersonalTodo.mock.lastCall[2]).toEqual({
      expectedWorkspaceId: 7, revision: 4, todo_date: "2096-02-29", remind_at: "2096-02-28 16:30:00"
    });
    expect(container.querySelector(".ct-row")).toBeNull();
    expect(container.querySelector("dialog[open]")).toBeNull();
  }, 15000);

  it("通知同页跳转更新定位目标，保留 workspaceId，页面不重建", async () => {
    const { router, container } = await mountShell("/personal-todo?todoId=1&todoId=999&date=2026-11-09");
    const original = container.querySelector('[data-page="personal-todo"]');
    expect(probes.get("personal-todo").props.notificationTarget.todoId).toBe(1);
    fixture.notification = { todoId: 2, todoDate: "2026-11-10", workspaceId: 7 };
    container.querySelector(".notification-probe").click();
    await flush();
    expect(router.currentRoute.value.query.workspaceId).toBe("7");
    expect(probes.get("personal-todo").props.notificationTarget).toEqual({ todoId: 2, todoDate: "2026-11-10", workspaceId: 7 });
    expect(container.querySelector('[data-page="personal-todo"]')).toBe(original);
  });

  it("差异对比切走后保留输入，撤权后销毁旧实例", async () => {
    const { router, currentUser, container } = await mountShell("/text-diff");
    await vi.waitFor(() => expect(container.querySelector("#diff-source-a")).not.toBeNull());
    const editor = container.querySelector("#diff-source-a");
    editor.value = "保留我的输入";
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    await router.push("/weather"); await flush();
    expect(container.querySelector("#diff-source-a")).toBe(editor);
    expect(container.querySelector(".text-diff-page").style.display).toBe("none");
    await router.push("/text-diff"); await flush();
    expect(container.querySelector("#diff-source-a").value).toBe("保留我的输入");
    currentUser.value = { ...currentUser.value, permissions: { ...currentUser.value.permissions, menuKeys: ["home"] } };
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe("home"));
    expect(container.querySelector("#diff-source-a")).toBeNull();
  });

  it("周期访问按账号记住拖动后的栏宽，窄屏临时收窄，取消拖动不覆盖保存值", async () => {
    let resize;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback) { this.callback = callback; }
      observe(target) {
        if (!target.matches(".cycle-layout")) return;
        resize = width => this.callback([{ target, contentRect: { width } }]);
        resize(1100);
      }
      disconnect() {}
    });
    const { container, currentUser } = await mountShell("/page-cycle");
    // AppShell 在账号切换时会重新挂载周期访问页面。
    const divider = () => container.querySelector('.cycle-layout [role="separator"]');
    const width = () => Number(divider().getAttribute("aria-valuenow"));
    const original = width();
    divider().setPointerCapture = vi.fn();
    const pointer = async (type, clientX) => {
      const event = new MouseEvent(type, { clientX, button: 0 });
      Object.assign(event, { pointerId: 1, isPrimary: true });
      divider().dispatchEvent(event);
      await nextTick();
    };
    await pointer("pointerdown", 400);
    await pointer("pointermove", 485);
    await pointer("pointerup", 485);
    expect(width()).toBe(original + 85);
    resize(565);
    await nextTick();
    expect(width()).toBeLessThan(original + 85);
    resize(1100);
    await nextTick();
    expect(width()).toBe(original + 85);
    await pointer("pointerdown", 485);
    await pointer("pointermove", 400);
    await pointer("pointercancel", 400);
    expect(width()).toBe(original + 85);
    currentUser.value = user({ username: "other-user" });
    await flush();
    expect(width()).toBe(original);
    currentUser.value = user();
    await flush();
    expect(width()).toBe(original + 85);
    divider().dispatchEvent(new MouseEvent("dblclick"));
    await nextTick();
    expect(width()).toBe(original);
  });

  it("周期访问切走后保留同一 iframe 和后台进度，可在侧栏停止", async () => {
    const { router, container } = await mountShell("/page-cycle");
    container.querySelector('[aria-label="单次预览"]').click();
    await flush();
    const frame = container.querySelector(".page-cycle iframe");
    expect(frame).not.toBeNull();
    await router.push("/weather"); await flush();
    expect(container.querySelector(".page-cycle iframe")).toBe(frame);
    expect(container.querySelector(".page-cycle").style.display).toBe("none");
    expect(container.querySelector(".page-cycle-background")).not.toBeNull();
    container.querySelector(".page-cycle-background-stop").click();
    await flush();
    expect(container.querySelector(".page-cycle iframe")).toBeNull();
    expect(container.querySelector(".page-cycle-background")).toBeNull();
  });

  it("权限撤销不被草稿保护阻止，换用户重建并清理共享会话", async () => {
    const { router, currentUser, token, container } = await mountShell("/notes");
    fixture.leave = false;
    currentUser.value = { ...currentUser.value, permissions: { menuKeys: ["home"], showSidebarPet: false } };
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe("home"));
    const pet = fixture.pets[0], weather = fixture.weather[0];
    currentUser.value = user({ id: 2, username: "second-user" });
    token.value = "second-token";
    await flush();
    expect(pet.dispose).toHaveBeenCalledOnce();
    expect(weather.dispose).toHaveBeenCalledOnce();
    expect(container.querySelector('[data-page="home"]')).not.toBeNull();
    expect(probes.get("home").props.sessionToken).toBe("second-token");
    expect(probes.get("home").props.storageScope).toBe("second-user");
  });

  it("未授权的初始深链接不会先挂载受限页面", async () => {
    const { router, container } = await mountShell("/admin/user-data", user({ role: "user", permissions: { menuKeys: ["home"] } }));
    expect(router.currentRoute.value.name).toBe("home");
    expect(mounted).not.toContain("admin-user-data");
    expect(container.querySelector('[data-page="admin-user-data"]')).toBeNull();
  });

  it("主页流体动态背景开关按用户隔离存储并在接口失败时回滚", async () => {
    const storedByToken = new Map([
      ["token-alice", { fluidBackgroundEnabled: true }],
      ["token-bob", { fluidBackgroundEnabled: true }]
    ]);
    fixture.getHomePreferences.mockImplementation(async (tok) => ({
      preferences: { ...(storedByToken.get(tok) || { fluidBackgroundEnabled: true }) }
    }));
    fixture.saveHomePreferences.mockImplementation(async (tok, preferences) => {
      storedByToken.set(tok, { ...preferences });
      return { preferences };
    });

    const { container, currentUser, token } = await mountShell("/", user({ id: 1, username: "Alice" }));
    token.value = "token-alice";
    await flush();

    const toggle = container.querySelector(".fluid-bg-toggle");
    expect(toggle).not.toBeNull();
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(container.querySelector(".ambient-mesh-backdrop")).not.toBeNull();

    // 1. Alice 关闭流体动态背景 -> 持久化并隔离存储，正常切换不弹出提示
    clearAppToasts();
    const { toasts } = useAppToasts();
    toggle.click();
    await flush();
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(container.querySelector(".app-shell.is-fluid-bg-disabled")).not.toBeNull();
    expect(container.querySelector(".ambient-mesh-backdrop")).toBeNull();
    expect(localStorage.getItem("ma_home_fluid_background:alice")).toBe("false");
    expect(fixture.saveHomePreferences).toHaveBeenCalledWith("token-alice", { fluidBackgroundEnabled: false });
    expect(toasts.length).toBe(0);

    // 2. 切换至 Bob 账号 -> 不受 Alice 关闭状态影响
    currentUser.value = user({ id: 2, username: "Bob" });
    token.value = "token-bob";
    await flush();
    const bobToggle = container.querySelector(".fluid-bg-toggle");
    expect(bobToggle.getAttribute("aria-checked")).toBe("true");
    expect(container.querySelector(".ambient-mesh-backdrop")).not.toBeNull();
    expect(localStorage.getItem("ma_home_fluid_background:bob")).toBe("true");

    // 3. 保存失败时回滚状态与本地缓存，并提示错误
    fixture.saveHomePreferences.mockRejectedValueOnce(new Error("保存超时"));
    bobToggle.click();
    await flush();
    expect(bobToggle.getAttribute("aria-checked")).toBe("true");
    expect(container.querySelector(".ambient-mesh-backdrop")).not.toBeNull();
    expect(localStorage.getItem("ma_home_fluid_background:bob")).toBe("true");
    expect(toasts.length).toBe(1);
    expect(toasts[0].type).toBe("error");
    clearAppToasts();
  });

  it("工作日报可独立切换流体背景，重新打开时恢复当前账号的设置", async () => {
    const resolvePage = (key) => key === "doc-schedule" ? DocScheduleView : probePage(key);
    const alice = user({ id: 1, username: "Alice" });
    const { app, container, router } = await mountShell("/doc-schedule", alice, createMemoryHistory(), resolvePage);
    const toggle = container.querySelector(".doc-fluid-background-toggle");
    const workspace = container.querySelector(".doc-schedule-workspace");
    const background = () => container.querySelector(".ambient-mesh-backdrop");

    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(background()?.classList.contains("doc-schedule-mesh")).toBe(true);
    toggle.focus();
    toggle.click();
    await nextTick();
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(background()).toBeNull();
    expect(container.querySelector(".doc-schedule-workspace")).toBe(workspace);
    expect(workspace.classList.contains("has-fluid-background")).toBe(false);
    expect(document.activeElement).toBe(toggle);
    expect(localStorage.getItem("ma_doc_schedule_fluid_background:alice")).toBe("false");
    expect(fixture.saveHomePreferences).not.toHaveBeenCalled();

    await router.push("/");
    await flush();
    expect(container.querySelector(".fluid-bg-toggle").getAttribute("aria-checked")).toBe("true");
    expect(background()?.classList.contains("doc-schedule-mesh")).toBe(false);
    apps.splice(apps.indexOf(app), 1);
    app.unmount();

    const restored = await mountShell("/doc-schedule", alice, createMemoryHistory(), resolvePage);
    const restoredToggle = restored.container.querySelector(".doc-fluid-background-toggle");
    expect(restoredToggle.getAttribute("aria-checked")).toBe("false");
    restoredToggle.click();
    await nextTick();
    expect(restoredToggle.getAttribute("aria-checked")).toBe("true");
    expect(restored.container.querySelector(".doc-schedule-mesh")).not.toBeNull();

    restoredToggle.click();
    await nextTick();
    restored.currentUser.value = user({ id: 2, username: "Bob" });
    await flush();
    expect(restored.container.querySelector(".doc-fluid-background-toggle").getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem("ma_doc_schedule_fluid_background:bob")).toBeNull();
  });

  it("celebrates the last saved daily todo with a blank placeholder still present", async () => {
    const now = new Date();
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    const rows = [
      { id: "finished", completed: true, content: "Checked export" },
      { id: "last", content: "Confirm the report" },
      { id: "blank", content: "  ", category: "Draft category" },
      { id: "note", block_type: "text", content: "Report notes" }
    ].map((row, index) => ({
      schedule_date: today, record_type: "daily", parent_category: "Project", category: "Tasks",
      block_type: "todo", completed: false, sequence: (index + 1) * 1000, ...row
    }));
    fixture.getDocScheduleBlocks.mockImplementation(async (_token, _start, _end, { recordType }) => ({
      items: recordType === "daily" ? rows.map((row) => ({ ...row })) : []
    }));
    let acknowledge;
    fixture.saveDocScheduleBlock.mockImplementation((_token, id, changes) => new Promise((resolve) => {
      acknowledge = () => resolve({ item: { ...Object.assign(rows.find((row) => row.id === id), changes) } });
    }));

    const resolvePage = (name) => name === "doc-schedule" ? DocScheduleView : probePage(name);
    const { container } = await mountShell("/doc-schedule", user(), createMemoryHistory(), resolvePage);
    const lastTodo = () => container.querySelector("#daily-report-more-last")?.closest(".daily-report-row")
      .querySelector(".daily-report-todo-toggle");
    const celebration = () => document.body.querySelector(".daily-completion-celebration");
    await vi.waitFor(() => expect(lastTodo()).toBeTruthy());
    lastTodo().click();
    await vi.waitFor(() => expect(fixture.saveDocScheduleBlock).toHaveBeenCalledWith(
      "test-token", "last", { completed: true }, { completed: false }
    ));
    expect(celebration()).toBeNull();
    acknowledge();
    await vi.waitFor(() => expect(celebration()?.querySelector('[role="status"] strong')).toBeTruthy());
    expect(celebration().parentElement).toBe(document.body);
    expect(celebration().querySelector('[role="status"] p').textContent).toMatch(/^2 /);
    expect([...container.querySelector(".doc-progress-counts").children].map((item) => item.lastElementChild.textContent))
      .toEqual(["2", "2"]);
  });

  it("日报记录直接清理空行和空子分类，有内容或状态时仍确认", async () => {
    const now = new Date();
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    let rows = [
      { id: "empty-text", block_type: "text", content: "  " },
      { id: "empty-todo", block_type: "todo", content: "" },
      { id: "empty-group-text", block_type: "text", content: "", category: "空子分类" },
      { id: "empty-group-todo", block_type: "todo", content: "", category: "空子分类" },
      { id: "timed-todo", block_type: "todo", content: "", todo_time: "09:30" },
      { id: "completed-todo", block_type: "todo", content: "", completed: true },
      { id: "nonempty-text", block_type: "text", content: "日报内容", category: "有内容" },
      { id: "labeled-empty", block_type: "todo", content: "", category: "已有标签" }
    ].map((row, index) => ({
      schedule_date: today, record_type: "daily", parent_category: "项目", category: "常规", sequence: (index + 1) * 1000,
      completed: false, ...row
    }));
    fixture.getDocScheduleBlocks.mockImplementation(async (_token, _start, _end, { recordType }) => ({
      items: recordType === "daily" ? rows : []
    }));
    const metaItems = [{ schedule_date: today, parent_category: "项目", category: "已有标签", stage: "development", development_progress: 20, revision: 1 }];
    fixture.getDocScheduleCategoryMeta.mockResolvedValue({ items: metaItems });
    fixture.deleteDocScheduleBlock.mockImplementation(async (_token, id) => {
      rows = rows.filter((row) => row.id !== id);
      return { ok: true };
    }).mockRejectedValueOnce(new Error("模拟连接失败"));
    fixture.changeDocScheduleCategory.mockImplementation(async (_token, value) => {
      rows = rows.filter((row) => row.category !== value.category);
      return { items: rows, metaItems };
    });

    const page = (name) => name === "doc-schedule" ? DocScheduleView : probePage(name);
    const { container, router } = await mountShell("/doc-schedule", user(), createMemoryHistory(), page);
    const entryButton = (id) => container.querySelector(`#daily-report-more-${id}`);
    const categoryButton = (name) => [...container.querySelectorAll(".category-header")]
      .find((header) => header.querySelector(".category-title-text")?.textContent === name)
      ?.querySelector('[aria-label="子分类更多操作"]');
    const confirm = () => document.body.querySelector(".doc-confirm-dialog");
    async function chooseDelete(button, title) {
      expect(button).toBeTruthy();
      button.click();
      await nextTick();
      const action = document.getElementById(button.getAttribute("aria-controls")).querySelector(`[title="${title}"]`);
      action.click();
      await nextTick();
    }
    await vi.waitFor(() => expect(entryButton("empty-text")).toBeTruthy());
    vi.spyOn(console, "error").mockImplementation(() => {});
    await chooseDelete(entryButton("empty-text"), "删除此行");
    await vi.waitFor(() => expect(document.body.querySelector(".doc-schedule-toast")?.textContent).toContain("删除失败"));
    expect(confirm()).toBeNull();
    expect(entryButton("empty-text")).toBeTruthy();
    document.body.querySelector('.doc-toast-close').click();
    await chooseDelete(entryButton("empty-text"), "删除此行");
    await chooseDelete(entryButton("empty-todo"), "删除此行");
    await chooseDelete(categoryButton("空子分类"), "删除子分类");
    expect(confirm()).toBeNull();
    await vi.waitFor(() => {
      expect(entryButton("empty-text")).toBeNull();
      expect(entryButton("empty-todo")).toBeNull();
      expect(categoryButton("空子分类")).toBeUndefined();
    });
    expect(fixture.changeDocScheduleCategory).toHaveBeenCalledWith("test-token", {
      schedule_date: today, parent_category: "项目", category: "空子分类", action: "remove"
    });

    for (const [button, title] of [
      [entryButton("nonempty-text"), "删除此行"],
      [entryButton("timed-todo"), "删除此行"],
      [entryButton("completed-todo"), "删除此行"],
      [categoryButton("有内容"), "删除子分类"],
      [categoryButton("已有标签"), "删除子分类"]
    ]) {
      await chooseDelete(button, title);
      expect(confirm()).toBeTruthy();
      const cancel = [...confirm().querySelectorAll("button")].find((item) => item.textContent.trim() === "取消");
      cancel.click();
      await vi.waitFor(() => expect(confirm()).toBeNull());
    }
    expect(fixture.deleteDocScheduleBlock).toHaveBeenCalledTimes(3);
    expect(fixture.changeDocScheduleCategory).toHaveBeenCalledTimes(1);

    await router.push("/");
    await router.push("/doc-schedule");
    await vi.waitFor(() => expect(entryButton("nonempty-text")).toBeTruthy());
    expect(entryButton("empty-text")).toBeNull();
    expect(categoryButton("空子分类")).toBeUndefined();
  });

  it("从月度总览按组或按条引入今日日报，失败后可重试并去重", async () => {
    const dateKey = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((part) => String(part).padStart(2, "0")).join("-");
    const today = dateKey(new Date());
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const historyDate = dateKey(yesterday);
    const category = { parent_category: "项目", category: "需求" };
    const historyRows = [
      { id: "note", block_type: "text", content: "需求说明", completed: false, sequence: 1000 },
      { id: "done", block_type: "todo", content: "复核需求", completed: true, todo_time: "09:15", sequence: 2000 },
      { id: "later", block_type: "todo", content: "发布准备", completed: false, sequence: 3000 }
    ].map((block) => ({ ...category, ...block, record_type: "daily", schedule_date: historyDate }));
    const activeRow = { ...historyRows[0], id: "today-note", schedule_date: today };
    const directRows = [
      { id: "direct-text", block_type: "text", content: "随手记录", sequence: 4000 },
      { id: "direct-todo", block_type: "todo", content: "联系测试", completed: true, todo_time: "11:15", sequence: 5000 },
      { id: "direct-blank", block_type: "text", content: "", sequence: 6000 }
    ].map((block) => ({ ...block, category: "常规", record_type: "daily", schedule_date: historyDate }));
    const rows = [...historyRows, ...directRows, activeRow];
    const metas = [{ ...category, schedule_date: historyDate, stage: "development", development_progress: 40, revision: 1 }];
    fixture.getDocScheduleBlocks.mockImplementation(async (_token, start, end, { recordType }) => ({
      items: recordType === "daily"
        ? rows.filter((row) => (!start || row.schedule_date >= start) && (!end || row.schedule_date <= end))
        : []
    }));
    fixture.getDocScheduleCategoryMeta.mockImplementation(async (_token, start, end) => ({
      items: metas.filter((meta) => (!start || meta.schedule_date >= start) && (!end || meta.schedule_date <= end))
    }));
    fixture.saveDocScheduleCategoryMeta.mockImplementation(async (_token, value) => {
      const item = { ...value, revision: 1 };
      metas.push(item);
      return { item };
    });
    let failOnce = true;
    fixture.createDocScheduleBlock.mockImplementation(async (_token, item) => {
      if (item.content === "发布准备" && failOnce) {
        failOnce = false;
        throw new Error("连接中断");
      }
      if (item.record_type === "daily") rows.push(item);
      return { item };
    });
    const resolvePage = (name) => name === "doc-schedule" ? DocScheduleView : probePage(name);
    const { container, router } = await mountShell("/doc-schedule", user(), createMemoryHistory(), resolvePage);
    const tab = (title) => [...container.querySelectorAll('[role="tab"]')].find((node) => node.textContent.trim() === title);
    await vi.waitFor(() => expect(tab("月度总览").disabled).toBe(false));
    tab("月度总览").click();
    if (historyDate.slice(0, 7) !== today.slice(0, 7)) {
      const selector = () => container.querySelector('select[aria-label="查看月份"]');
      await vi.waitFor(() => expect(selector()).not.toBeNull());
      selector().value = historyDate.slice(0, 7);
      selector().dispatchEvent(new Event("change", { bubbles: true }));
    }
    const button = () => container.querySelector(".monthly-import-category");
    const target = () => rows.filter((row) => row.schedule_date === today);
    const notice = () => document.body.querySelector(".doc-schedule-toast");
    await vi.waitFor(() => expect(button()).not.toBeNull());
    const reader = container.querySelector(".monthly-reader");
    reader.scrollTop = 120;
    expect(container.querySelectorAll(".monthly-import-category")).toHaveLength(1);
    expect(button().textContent).toContain("引入整组");
    const entryButtons = [...container.querySelectorAll(".monthly-import-entry")];
    expect(entryButtons).toHaveLength(5);
    expect(entryButtons.every((entry) => entry.textContent.includes("引入这条"))).toBe(true);
    const entryButton = (content) => entryButtons.find((entry) => entry.getAttribute("aria-label").endsWith(content));

    vi.spyOn(console, "error").mockImplementation(() => {});
    button().click();
    await vi.waitFor(() => expect(notice()?.getAttribute("role")).toBe("alert"));
    expect(notice().textContent).toContain("已引入 1 条");
    expect(reader.scrollTop).toBe(120);
    expect(target()).toHaveLength(2);
    notice().querySelector('[aria-label="关闭提示"]').click();
    await vi.waitFor(() => expect(notice()).toBeNull());
    expect(reader.scrollTop).toBe(120);

    button().click();
    await vi.waitFor(() => expect(notice()?.textContent).toContain("引入今日日报"));
    expect(reader.scrollTop).toBe(120);
    expect(target().map((row) => row.content)).toEqual(["需求说明", "复核需求", "发布准备"]);
    expect(target()[1]).toMatchObject({ ...category, block_type: "todo", completed: true, todo_time: "09:15", sequence: 2000 });
    expect(metas.find((meta) => meta.schedule_date === today)).toMatchObject({ ...category, stage: "development", development_progress: 40 });

    button().click();
    await vi.waitFor(() => expect(notice()?.textContent).toContain("已在今日日报中"));
    expect(target()).toHaveLength(3);
    expect(fixture.saveDocScheduleCategoryMeta).toHaveBeenCalledTimes(1);

    const textButton = entryButton("随手记录");
    textButton.focus();
    textButton.click();
    await vi.waitFor(() => expect(notice()?.textContent).toContain("已将这条文本引入今日日报"));
    expect(document.activeElement).toBe(textButton);
    expect(reader.scrollTop).toBe(120);
    expect(target()).toHaveLength(4);
    expect(target().at(-1)).toMatchObject({ block_type: "text", content: "随手记录", parent_category: "默认", category: "常规" });

    entryButton("联系测试").click();
    await vi.waitFor(() => expect(notice()?.textContent).toContain("已将这条待办引入今日日报"));
    expect(target().at(-1)).toMatchObject({ block_type: "todo", content: "联系测试", completed: true, todo_time: "11:15" });

    entryButton("复核需求").click();
    await vi.waitFor(() => expect(notice()?.textContent).toContain("这条待办已在今日日报中"));
    expect(target()).toHaveLength(5);
    expect(rows.filter((row) => row.schedule_date === historyDate)).toEqual([...historyRows, ...directRows]);

    tab("日报记录").click();
    const readToday = () => [...container.querySelectorAll(`#date-section-${today} textarea`)].map((field) => field.value);
    await vi.waitFor(() => expect(readToday()).toContain("发布准备"));
    await router.push("/");
    await router.push("/doc-schedule");
    await vi.waitFor(() => expect(readToday()).toEqual(expect.arrayContaining(["发布准备", "随手记录", "联系测试"])));
  });

  it("快速日期导航记住每页天数并按相同页大小翻页和跳转日历", async () => {
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const rows = [20, 19, 18, 17, 16, 15, 14].map((day) => ({
      id: `daily-${day}`, schedule_date: `${month}-${day}`, record_type: "daily",
      block_type: "text", content: `${day} 日的记录`, sequence: 1000
    }));
    fixture.getDocScheduleBlocks.mockImplementation(async (_token, _start, _end, { recordType, page, pageSize }) => {
      if (recordType !== "daily") return { items: [] };
      const totalDates = rows.length;
      const totalPages = Math.ceil(totalDates / pageSize);
      return {
        items: rows.slice((page - 1) * pageSize, page * pageSize),
        pagination: { page, pageSize, totalDates, totalPages, hasPrevPage: page > 1, hasNextPage: page < totalPages }
      };
    });
    fixture.getDocScheduleCalendar.mockImplementation(async (_token, requestedMonth, pageSize) => ({
      month: requestedMonth, pageSize, days: requestedMonth === month
        ? rows.map((row, index) => ({ date: row.schedule_date, count: 1, page: Math.floor(index / pageSize) + 1 }))
        : []
    }));
    const key = "ma_doc_schedule_page_size:alice";
    localStorage.setItem(key, "99");
    const alice = user({ username: "Alice" });
    const resolvePage = (name) => name === "doc-schedule" ? DocScheduleView : probePage(name);
    const { router, container, currentUser } = await mountShell("/doc-schedule", alice, createMemoryHistory(), resolvePage);
    const picker = () => container.querySelector('select[title="每页日期数量"]');
    const dates = () => container.querySelectorAll(".doc-date-nav-list > button");
    const dailyRequests = () => fixture.getDocScheduleBlocks.mock.calls
      .map((call) => call[3]).filter((query) => query.recordType === "daily");
    async function choose(size) {
      picker().value = String(size);
      picker().dispatchEvent(new Event("change", { bubbles: true }));
      await vi.waitFor(() => {
        expect(picker().value).toBe(String(size));
        expect(dates()).toHaveLength(size);
        expect(picker().disabled).toBe(false);
      });
    }
    await vi.waitFor(() => expect(dates()).toHaveLength(6));
    expect(dailyRequests()[0]).toMatchObject({ page: 1, pageSize: 6 });
    expect([...picker().options].map((item) => item.textContent)).toEqual(["2天/页", "3天/页", "6天/页", "7天/页", "10天/页", "15天/页"]);

    await choose(2);
    expect(localStorage.getItem(key)).toBe("2");
    expect(dailyRequests().at(-1)).toMatchObject({ page: 1, pageSize: 2 });
    container.querySelector('button[aria-label="下一页"]').click();
    await vi.waitFor(() => {
      expect(dailyRequests().at(-1)).toMatchObject({ page: 2, pageSize: 2 });
      expect(container.querySelector(`#date-section-${month}-18`)).not.toBeNull();
    });

    const dateButton = () => container.querySelector(`[data-calendar-date="${month}-16"]`);
    await vi.waitFor(() => expect(dateButton().disabled).toBe(false));
    dateButton().click();
    await vi.waitFor(() => {
      expect(dailyRequests().at(-1)).toMatchObject({ page: 3, pageSize: 2 });
      expect(dateButton().parentElement.getAttribute("aria-selected")).toBe("true");
    });

    await choose(3);
    expect(localStorage.getItem(key)).toBe("3");
    expect(dailyRequests().at(-1)).toMatchObject({ page: 1, pageSize: 3 });
    await router.push("/");
    await flush();
    fixture.getDocScheduleBlocks.mockClear();
    fixture.getDocScheduleCalendar.mockClear();
    await router.push("/doc-schedule");
    await vi.waitFor(() => {
      expect(picker().value).toBe("3");
      expect(dates()).toHaveLength(3);
      expect(fixture.getDocScheduleCalendar).toHaveBeenCalledWith("test-token", month, 3, expect.anything());
    });
    expect(dailyRequests()[0]).toMatchObject({ page: 1, pageSize: 3 });

    fixture.getDocScheduleBlocks.mockClear();
    currentUser.value = user({ id: 2, username: "Bob" });
    await vi.waitFor(() => expect(dates()).toHaveLength(6));
    expect(picker().value).toBe("6");
    expect(dailyRequests()[0]).toMatchObject({ page: 1, pageSize: 6 });
    expect(localStorage.getItem("ma_doc_schedule_page_size:bob")).toBeNull();
  });

  it("左下角用户卡片在退出按钮左侧提供强制刷新按钮并在失败时恢复", async () => {
    fixture.forceRefreshCurrentPage.mockReset().mockImplementation(async () => {});
    const { container } = await mountShell("/");

    const userCard = container.querySelector(".sidebar-user-card");
    const refreshBtn = userCard?.querySelector(".sidebar-refresh-button");
    const logoutBtn = userCard?.querySelector(".sidebar-logout-button");
    expect(refreshBtn).not.toBeNull();
    expect(logoutBtn).not.toBeNull();
    expect(refreshBtn.nextElementSibling).toBe(logoutBtn);

    let releaseRefresh;
    fixture.forceRefreshCurrentPage.mockImplementationOnce(() => new Promise((resolve, reject) => {
      releaseRefresh = reject;
    }));
    refreshBtn.click();
    await flush();
    expect(fixture.forceRefreshCurrentPage).toHaveBeenCalledOnce();
    expect(refreshBtn.disabled).toBe(true);
    expect(refreshBtn.getAttribute("aria-busy")).toBe("true");

    releaseRefresh(new Error("网络异常"));
    await flush();
    expect(refreshBtn.disabled).toBe(false);
    expect(refreshBtn.getAttribute("aria-busy")).toBe("false");

    fixture.forceRefreshCurrentPage.mockResolvedValueOnce();
    refreshBtn.click();
    await flush();
    expect(fixture.forceRefreshCurrentPage).toHaveBeenCalledTimes(2);
  });
});

describe("真实 App 登录与会话生命周期", () => {
  it("未登录刷新深链接时，慢页面分块不能阻止登录页显示", async () => {
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    const history = createMemoryHistory();
    history.replace("/weather?city=test");
    const weather = probePage("weather");
    const router = createRouter({ history, routes: createPageRoutes((key) => key === "weather" ? () => pending : probePage(key)) });
    const container = document.createElement("div");
    document.body.append(container);
    const app = createApp(App);
    app.use(router).mount(container);
    apps.push(app);
    try {
      await vi.waitFor(() => expect(container.querySelector("[data-login]")).not.toBeNull());
      expect(container.querySelector(".app-shell")).toBeNull();
    } finally {
      release(weather);
      await router.isReady();
      await flush();
    }
  });

  async function mountApp(path) {
    const router = createRouter({ history: createMemoryHistory(), routes: createPageRoutes(probePage) });
    await router.push(path);
    const app = createApp(App);
    const container = document.createElement("div");
    document.body.append(container);
    app.use(router).mount(container);
    apps.push(app);
    await flush();
    return { router, container };
  }

  it("刷新深链接遇到 401 时清理旧令牌，重新登录后保留完整目标", async () => {
    localStorage.setItem("ma_light_app_active_user", "router-test");
    localStorage.setItem("ma_light_app_token:router-test", "old-token");
    fixture.currentUser.mockRejectedValueOnce(Object.assign(new Error("expired"), { status: 401 }));
    const path = "/personal-todo?todoId=9&date=2026-11-09&workspaceId=7#detail";
    const { router, container } = await mountApp(path);
    expect(container.querySelector("[data-login]")).not.toBeNull();
    expect(container.querySelector(".app-shell")).toBeNull();
    expect(localStorage.getItem("ma_light_app_token:router-test")).toBeNull();
    expect(router.currentRoute.value.fullPath).toBe(path);
    container.querySelector("[data-login]").click();
    await vi.waitFor(() => expect(container.querySelector('[data-page="personal-todo"]')).not.toBeNull());
    expect(router.currentRoute.value.fullPath).toBe(path);
    expect(probes.get("personal-todo").props.sessionToken).toBe("test-token");
    expect(probes.get("personal-todo").props.notificationTarget.todoId).toBe(9);
  });

  it("未登录深链接保持原地址，登录后进入同一待办目标", async () => {
    const path = "/personal-todo?todoId=8&date=2026-11-09&workspaceId=7";
    const { router, container } = await mountApp(path);
    expect(container.querySelector(".app-shell")).toBeNull();
    expect(router.currentRoute.value.fullPath).toBe(path);
    container.querySelector("[data-login]").click();
    await vi.waitFor(() => expect(container.querySelector('[data-page="personal-todo"]')).not.toBeNull());
    expect(router.currentRoute.value.fullPath).toBe(path);
    expect(probes.get("personal-todo").props.notificationTarget.todoId).toBe(8);
  });

  it("首次懒加载失败不困在启动页，登录后能重试原始地址", async () => {
    window.history.replaceState(null, "", "/weather?city=test");
    let attempts = 0;
    const history = createMemoryHistory();
    history.replace("/weather?city=test");
    const weather = probePage("weather");
    const router = createRouter({ history, routes: createPageRoutes((key) => key === "weather"
      ? () => ++attempts === 1 ? Promise.reject(new Error("initial chunk failed")) : Promise.resolve(weather)
      : probePage(key)) });
    router.onError(() => {});
    const container = document.createElement("div");
    document.body.append(container);
    const app = createApp(App);
    app.use(router).mount(container);
    apps.push(app);
    await vi.waitFor(() => expect(container.querySelector("[data-login]")).not.toBeNull());
    container.querySelector("[data-login]").click();
    await vi.waitFor(() => expect(container.querySelector('[data-page="weather"]')).not.toBeNull());
    expect(router.currentRoute.value.fullPath).toBe("/weather?city=test");
    expect(attempts).toBe(2);
    window.history.replaceState(null, "", "/");
  });

  it("恢复登录不互相等待，强制失效销毁常驻任务后可重新登录", async () => {
    localStorage.setItem("ma_light_app_active_user", "router-test");
    localStorage.setItem("ma_light_app_token:router-test", "test-token");
    const { router, container } = await mountApp("/page-cycle");
    await vi.waitFor(() => expect(container.querySelector('[aria-label="单次预览"]')).not.toBeNull());
    container.querySelector('[aria-label="单次预览"]').click(); await flush();
    expect(container.querySelector("iframe")).not.toBeNull();
    const oldPet = fixture.pets[0];
    window.dispatchEvent(new CustomEvent("ma-light-app:auth-expired", { detail: { token: "test-token", message: "登录已失效" } }));
    await flush();
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector(".app-shell")).toBeNull();
    expect(oldPet.dispose).toHaveBeenCalledOnce();
    expect(router.currentRoute.value.name).toBe("page-cycle");
    container.querySelector("[data-login]").click();
    await vi.waitFor(() => expect(container.querySelector(".page-cycle")).not.toBeNull());
    expect(container.querySelector("iframe")).toBeNull();
  });
});

describe("实际页面的 query/hash 同步", () => {
  it("真实菜单 API 透传取消信号，并使用当前会话令牌", async () => {
    const api = await vi.importActual("../src/api/client.js");
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200,
      headers: { get: () => "application/json" }, json: async () => [{ key: "home" }] }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    expect(await api.listMenus("current-token", { signal: controller.signal, token: "ignored-token" })).toEqual([{ key: "home" }]);
    expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer current-token");
  });
  it("记账同页日期变化更新数据请求并保留组件", async () => {
    const { router, container } = await mountPage(AccountingView, "/accounting?date=2026-11-09&date=2026-11-10", "accounting");
    const page = container.firstElementChild;
    expect(fixture.transactions).toHaveBeenLastCalledWith("test-token", "2026-11-09");
    await router.push("/accounting?date=2026-11-10"); await flush();
    expect(fixture.transactions).toHaveBeenLastCalledWith("test-token", "2026-11-10");
    expect(container.firstElementChild).toBe(page);
  });

  it("开发指南切换文档与标题后可通过历史恢复", async () => {
    const { router, container } = await mountPage(DeveloperGuideView, "/dev-guide?doc=opencode&doc=conventional-commits", "dev-guide");
    const page = container.firstElementChild;
    expect(container.querySelector("#guide-tab-opencode").getAttribute("aria-selected")).toBe("true");
    container.querySelector("#guide-tab-conventional-commits").click();
    await flush();
    expect(router.currentRoute.value.query.doc).toBe("conventional-commits");
    expect(container.querySelector("#guide-tab-conventional-commits").getAttribute("aria-selected")).toBe("true");
    const heading = container.querySelector(".developer-guide-page h2[id]");
    await router.replace({ query: { doc: "conventional-commits" }, hash: `#${heading.id}` });
    await flush();
    expect(container.firstElementChild).toBe(page);
    router.back();
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe("/dev-guide?doc=opencode&doc=conventional-commits"));
    await flush();
    expect(container.querySelector("#guide-tab-opencode").getAttribute("aria-selected")).toBe("true");
  });
});
