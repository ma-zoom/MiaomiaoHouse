import test from "node:test";
import assert from "node:assert/strict";
import { shouldOpenTodoOnLaunch, resolveLaunchPage } from "../src/utils/homeScreenStart.js";

test("account preference opens each selected mobile page in a regular browser too", () => {
  for (const mobileStartPage of ["home", "weather", "personal-todo", "accounting"]) {
    assert.equal(resolveLaunchPage({ location: { pathname: "/" }, navigator: { userAgent: "iPhone" }, mobileStartPage, canAccess: () => true }), mobileStartPage);
  }
});
test("launch preference preserves deep links and desktops, and respects revoked permissions", () => {
  const base = { location: { pathname: "/" }, navigator: { userAgent: "Android" }, mobileStartPage: "weather", canAccess: key => key === "home" };
  assert.equal(resolveLaunchPage(base), "home");
  assert.equal(resolveLaunchPage({ ...base, mobileStartPage: "accounting" }), "home");
  assert.equal(resolveLaunchPage({ ...base, location: { pathname: "/personal-todo", search: "?todoId=5" } }), null);
  assert.equal(resolveLaunchPage({ ...base, location: { pathname: "/", hash: "#target" } }), null);
  assert.equal(resolveLaunchPage({ ...base, navigator: { userAgent: "Windows" } }), null);
  assert.equal(resolveLaunchPage({ ...base, mobileStartPage: undefined, canAccess: () => true }), "personal-todo");
  assert.equal(resolveLaunchPage({ ...base, canAccess: () => false }), null);
});

function launch(overrides = {}) {
  return shouldOpenTodoOnLaunch({
    location: { pathname: "/", search: "", hash: "" },
    navigator: { userAgent: "iPhone", standalone: true },
    matchMedia: () => ({ matches: false }), canAccessTodo: true, ...overrides
  });
}

test("iPhone 主屏幕应用从根路径启动时打开待办", () => {
  assert.equal(launch(), true);
});

test("iPad 桌面身份和 Android 主屏幕应用都识别为移动端", () => {
  assert.equal(launch({ navigator: { userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 5, standalone: true } }), true);
  assert.equal(launch({ navigator: { userAgent: "Android" }, matchMedia: () => ({ matches: true }) }), true);
  assert.equal(launch({ navigator: { userAgentData: { mobile: true } }, matchMedia: () => ({ matches: true }) }), true);
});

test("移动端普通 Safari 标签页不改变默认首页", () => {
  assert.equal(launch({ navigator: { userAgent: "iPhone", standalone: false } }), false);
});

test("PC 安装版、触屏 Windows 与真实 Mac 仍保留原启动页面", () => {
  for (const navigator of [
    { userAgent: "Windows NT 10.0", platform: "Win32", maxTouchPoints: 10 },
    { userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 0 },
    { userAgent: "Linux x86_64", userAgentData: { mobile: false } }
  ]) assert.equal(launch({ navigator, matchMedia: () => ({ matches: true }) }), false);
});

test("通知深链接、直接访问其他页面和根路径参数不被覆盖", () => {
  for (const location of [
    { pathname: "/personal-todo", search: "?todoId=5&date=2026-09-10", hash: "" },
    { pathname: "/accounting", search: "", hash: "" },
    { pathname: "/", search: "?target=custom", hash: "" },
    { pathname: "/", search: "", hash: "#section" }
  ]) assert.equal(launch({ location }), false);
});

test("没有待办权限时不强行进入待办", () => {
  assert.equal(launch({ canAccessTodo: false }), false);
});

test("缺少浏览器能力时安全回退", () => {
  assert.equal(shouldOpenTodoOnLaunch(), false);
  assert.equal(launch({ navigator: undefined, matchMedia: undefined }), false);
  assert.equal(launch({ navigator: { userAgent: "iPhone", standalone: true }, matchMedia: undefined }), true);
});
