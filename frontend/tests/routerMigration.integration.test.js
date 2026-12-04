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
  getDocScheduleBlocks: vi.fn(),
  getDocScheduleCalendar: vi.fn()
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
  getDocScheduleBlocks: fixture.getDocScheduleBlocks,
  createDocScheduleBlock: vi.fn(async (_token, item) => ({ item })),
  getDocScheduleCalendar: fixture.getDocScheduleCalendar,
  getDocScheduleCategoryMeta: vi.fn(async () => ({ items: [] })),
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
  "weatherSession", "petActive", "userId", "notificationTarget", "canSwitchToAccounting", "canSwitchToWeather",
  "canSwitchToTodo", "focusRequest", "canViewLeaderboard"];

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
  fixture.getDocScheduleBlocks.mockReset().mockResolvedValue({ items: [] });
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

  it("全部 27 个 URL 可进入，普通页只挂载一次并共享原上下文", async () => {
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
