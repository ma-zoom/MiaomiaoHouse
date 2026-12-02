import test from "node:test";
import assert from "node:assert/strict";
import { createRouter, createMemoryHistory } from "vue-router";
import { createPageRoutes } from "../src/router/routes.js";
import { installShellNavigation } from "../src/navigation/shellNavigation.js";
import { PAGE_PATHS } from "../src/navigation/menuCatalog.js";

function createTestRouter() {
  return createRouter({ history: createMemoryHistory(), routes: createPageRoutes((key) => ({ name: key, render: () => null })) });
}

async function start(path = "/", options = {}) {
  const router = createTestRouter();
  // 初始 URL 在登录之前解析，已登录外壳挂载后安装权限与离页守卫。
  await router.push(path);
  const navigation = installShellNavigation(router, {
    canAccess: (key) => Object.hasOwn(PAGE_PATHS, key),
    getFallbackKey: () => "home",
    ...options
  });
  return { router, navigation };
}

function pop(router, delta) {
  return new Promise((resolve) => {
    const remove = router.afterEach((to, from, failure) => { remove(); resolve({ to, from, failure }); });
    router.go(delta);
  });
}

test("全部页面保持路径与名称，query/hash 深链接在启动重校验后保留", async () => {
  const { router, navigation } = await start("/dev-guide?doc=opencode#opencode-title");
  for (const [name, path] of Object.entries(PAGE_PATHS)) assert.equal(router.resolve({ name }).path, path);
  await navigation.revalidate();
  assert.equal(router.currentRoute.value.fullPath, "/dev-guide?doc=opencode#opencode-title");
  await navigation.navigate("dev-guide");
  assert.equal(router.currentRoute.value.query.doc, "opencode");
  navigation.dispose();
});

test("未知路径、无权限路径和尾部斜杠统一规范化", async () => {
  const { router, navigation } = await start("/unknown?x=1", { canAccess: (key) => ["home", "weather"].includes(key) });
  await navigation.revalidate();
  assert.equal(router.currentRoute.value.fullPath, "/");
  await router.push("/users");
  assert.equal(router.currentRoute.value.name, "home");
  await router.push("/weather/?city=test#day");
  assert.equal(router.currentRoute.value.fullPath, "/weather?city=test#day");
  navigation.dispose();
});

test("正常前进后退与离页取消不会误提交副作用", async () => {
  let leave = true;
  const commits = [];
  const { router, navigation } = await start("/", {
    canLeave: () => leave,
    onCommitted: (to) => commits.push(to.name)
  });
  await navigation.navigate("notes");
  await navigation.navigate("weather");
  await pop(router, -1);
  assert.equal(router.currentRoute.value.name, "notes");
  leave = false;
  assert.equal(await navigation.navigate("accounting"), false);
  assert.equal(router.currentRoute.value.name, "notes");
  const before = commits.length;
  const result = await pop(router, -1);
  assert.ok(result.failure);
  assert.equal(router.currentRoute.value.name, "notes");
  assert.equal(commits.length, before);
  leave = true;
  await pop(router, 1);
  assert.equal(router.currentRoute.value.name, "weather");
  navigation.dispose();
});

test("同页面参数导航不执行离页检查，通知和记账日期可以更新", async () => {
  let checks = 0;
  const { router, navigation } = await start("/personal-todo?todoId=1&date=2026-11-09", {
    canLeave: () => { checks++; return false; }
  });
  assert.equal(await navigation.navigate("personal-todo", { query: { todoId: "2", date: "2026-11-10", workspaceId: "7" } }), true);
  assert.equal(router.currentRoute.value.query.todoId, "2");
  assert.equal(router.currentRoute.value.query.workspaceId, "7");
  assert.equal(checks, 0);
  navigation.dispose();
});

test("权限撤销强制离开旧页面，守卫销毁后不污染下次登录", async () => {
  const allowed = new Set(["home", "notes"]);
  const { router, navigation } = await start("/notes", {
    canAccess: (key) => allowed.has(key),
    canLeave: () => false
  });
  allowed.delete("notes");
  await navigation.revalidate();
  assert.equal(router.currentRoute.value.name, "home");
  navigation.dispose();
  await router.push("/notes");
  assert.equal(router.currentRoute.value.name, "notes");
});

test("离页确认通过后执行暂停，拒绝离开不暂停", async () => {
  let leave = false;
  const paused = [];
  const { router, navigation } = await start("/minesweeper", {
    canLeave: () => leave,
    beforeCommit: async (key) => paused.push(key)
  });
  await navigation.navigate("home");
  assert.deepEqual(paused, []);
  leave = true;
  await navigation.navigate("home");
  assert.deepEqual(paused, ["minesweeper"]);
  assert.equal(router.currentRoute.value.name, "home");
  navigation.dispose();
});

test("页面加载失败保留当前页并交给错误提示", async () => {
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { name: "home", path: "/", component: { render: () => null } },
    { name: "weather", path: "/weather", component: () => Promise.reject(new Error("offline")) }
  ] });
  await router.push("/");
  const errors = [];
  const navigation = installShellNavigation(router, {
    canAccess: (key) => ["home", "weather"].includes(key), getFallbackKey: () => "home",
    onError: (error) => errors.push(error.message)
  });
  assert.equal(await navigation.navigate("weather"), false);
  assert.equal(router.currentRoute.value.name, "home");
  assert.deepEqual(errors, ["offline"]);
  navigation.dispose();
});

test("懒加载过程中撤权不会提交已经失去权限的页面", async () => {
  let finishLoading;
  const loading = new Promise((resolve) => { finishLoading = resolve; });
  let started;
  const importing = new Promise((resolve) => { started = resolve; });
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { name: "home", path: "/", component: { render: () => null } },
    { name: "weather", path: "/weather", component: () => { started(); return loading; } }
  ] });
  await router.push("/");
  const allowed = new Set(["home", "weather"]);
  const navigation = installShellNavigation(router, {
    canAccess: (key) => allowed.has(key), getFallbackKey: () => "home"
  });
  const pending = navigation.navigate("weather");
  await importing;
  allowed.delete("weather");
  finishLoading({ render: () => null });
  await pending;
  assert.equal(router.currentRoute.value.name, "home");
  navigation.dispose();
});

test("外壳销毁时取消尚未完成的异步离页，旧导航不影响后续会话", async () => {
  let finishLeave;
  let beginLeave;
  const entered = new Promise((resolve) => { beginLeave = resolve; });
  const { router, navigation } = await start("/notes", {
    canLeave: () => { beginLeave(); return new Promise((resolve) => { finishLeave = resolve; }); }
  });
  const pending = navigation.navigate("weather");
  await entered;
  navigation.dispose();
  finishLeave(true);
  assert.equal(await pending, false);
  assert.equal(router.currentRoute.value.name, "notes");
  assert.equal(await navigation.navigate("home"), false);
});

test("权限和路径重定向链仅确认一次离页", async () => {
  let checks = 0;
  const { router, navigation } = await start("/notes", {
    canAccess: (key) => ["home", "notes", "weather"].includes(key),
    canLeave: () => { checks++; return true; }
  });
  await router.push("/users");
  assert.equal(router.currentRoute.value.name, "home");
  assert.equal(checks, 1);
  await router.push("/notes");
  checks = 0;
  await router.push("/weather/");
  assert.equal(router.currentRoute.value.fullPath, "/weather");
  assert.equal(checks, 1);
  navigation.dispose();
});

test("拒绝离页时不会提前加载目标组件", async () => {
  let imports = 0;
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { name: "notes", path: "/notes", component: { render: () => null } },
    { name: "weather", path: "/weather", component: async () => { imports++; return { render: () => null }; } }
  ] });
  await router.push("/notes");
  const navigation = installShellNavigation(router, {
    canAccess: (key) => ["notes", "weather"].includes(key), getFallbackKey: () => "notes", canLeave: () => false
  });
  assert.equal(await navigation.navigate("weather"), false);
  assert.equal(imports, 0);
  assert.equal(router.currentRoute.value.name, "notes");
  navigation.dispose();
});
