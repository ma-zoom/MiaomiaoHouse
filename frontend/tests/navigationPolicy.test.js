import test from "node:test";
import assert from "node:assert/strict";
import { createDefaultMenuCatalog, mergeMenuCatalog, PAGE_PATHS, GAME_KEYS } from "../src/navigation/menuCatalog.js";
import { normalizeMenuKeys, canAccessPage, buildRoleParentMap } from "../src/navigation/accessPolicy.js";

const catalog = createDefaultMenuCatalog();
test("保留所有现有 URL 与空权限回退约定", () => {
  assert.equal(Object.keys(PAGE_PATHS).length, 28);
  assert.equal(PAGE_PATHS.calendar, "/calendar");
  assert.equal(PAGE_PATHS["game-2048"], "/2048");
  assert.equal(PAGE_PATHS["admin-user-data"], "/admin/user-data");
  const keys = normalizeMenuKeys(catalog, []);
  assert.ok(keys.includes("home") && keys.includes("weather"));
  assert.ok(!keys.includes("users") && !keys.includes("games"));
  assert.deepEqual(normalizeMenuKeys(catalog, ["weather"]), ["home", "daily", "weather"]);
});

test("菜单搬移影响祖先与排序，不改变 URL", () => {
  const layout = [{ key: "weather", parentKey: "tools" }];
  assert.equal(buildRoleParentMap(catalog, layout).get("weather"), "tools");
  assert.deepEqual(normalizeMenuKeys(catalog, ["weather"], layout), ["home", "tools", "weather"]);
  assert.equal(PAGE_PATHS.weather, "/weather");
});

test("菜单访问、管理能力和操作权限分别验证", () => {
  const allowed = new Set(["users", "admin-user-data", "games", "weather", "holiday-override-edit"]);
  assert.equal(canAccessPage("users", {}, allowed), false);
  assert.equal(canAccessPage("users", { permissions: { canManageUsers: true } }, allowed), true);
  assert.equal(canAccessPage("admin-user-data", { role: "admin" }, allowed), false);
  assert.equal(canAccessPage("admin-user-data", { role: "super_admin" }, allowed), true);
  assert.equal(canAccessPage("holiday-override-edit", {}, allowed), false);
  for (const game of GAME_KEYS) assert.equal(canAccessPage(game, {}, allowed), true);
  assert.equal(canAccessPage("minesweeper", {}, new Set(["minesweeper"])), false);
});

test("后台保留展示配置，自定义分组可用，未知页面和冲突路径有明确处理", () => {
  const issues = [];
  const merged = mergeMenuCatalog([
    { key: "home", path: "/", type: "page" },
    { key: "custom", type: "group", label: "自定义分组" },
    { key: "weather", path: "/changed", type: "page", label: "我的天气", parentKey: "custom", visibleInSidebar: 0 },
    { key: "remote-only", path: "/unknown", type: "page" },
    { key: "games", path: "", type: "page", visibleInSidebar: true }
  ], undefined, (issue) => issues.push(issue));
  assert.equal(merged.find((item) => item.key === "weather").label, "我的天气");
  assert.equal(merged.find((item) => item.key === "weather").path, "/weather");
  assert.equal(merged.find((item) => item.key === "weather").visibleInSidebar, false);
  assert.ok(merged.some((item) => item.key === "custom"));
  assert.ok(!merged.some((item) => item.key === "remote-only"));
  assert.equal(merged.find((item) => item.key === "games").visibleInSidebar, false);
  assert.equal(merged.filter((item) => GAME_KEYS.includes(item.key)).length, 8);
  assert.ok(merged.some((item) => item.key === "dev-guide"));
  assert.equal(issues.length, 2);
});
