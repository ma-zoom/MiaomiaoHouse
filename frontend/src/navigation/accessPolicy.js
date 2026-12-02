import { GAME_KEYS, GAME_PERMISSION_KEY, GAME_LEADERBOARD_PERMISSION_KEY, PAGE_PATHS } from "./menuCatalog.js";

export function getParentKeyForMenu(item, parentMap) {
  return parentMap.has(item.key) ? parentMap.get(item.key) : (item.parentKey || undefined);
}

export function buildRoleParentMap(catalog, menuLayout) {
  const byKey = new Map(catalog.map((item) => [item.key, item]));
  const result = new Map();
  for (const entry of Array.isArray(menuLayout) ? menuLayout : []) {
    const item = byKey.get(entry?.key);
    const parent = byKey.get(entry?.parentKey);
    if (!item) continue;
    if (item.type === "group" || item.key === "home") result.set(item.key, undefined);
    else if (item.type === "action") result.set(item.key, item.parentKey || undefined);
    else if (parent?.type === "group") result.set(item.key, parent.key);
  }
  return result;
}

export function normalizeMenuKeys(catalog, menuKeys, menuLayout) {
  // 保留旧系统约定：空数组代表使用默认目录，home 始终补齐。
  const excluded = new Set(["system", "users", "holiday-override-edit", GAME_PERMISSION_KEY, GAME_LEADERBOARD_PERMISSION_KEY, ...GAME_KEYS]);
  const raw = Array.isArray(menuKeys) && menuKeys.length > 0
    ? menuKeys : catalog.filter((item) => !excluded.has(item.key)).map((item) => item.key);
  const byKey = new Map(catalog.map((item) => [item.key, item]));
  const parents = buildRoleParentMap(catalog, menuLayout);
  const ordered = [];
  const visiting = new Set();
  function add(key) {
    const item = byKey.get(key);
    if (!item || ordered.includes(key) || visiting.has(key)) return;
    visiting.add(key);
    const parent = getParentKeyForMenu(item, parents);
    if (parent) add(parent);
    ordered.push(key);
    visiting.delete(key);
  }
  raw.forEach(add);
  if (!ordered.includes("home")) ordered.unshift("home");
  return ordered;
}

export function canAccessPage(key, user, allowedKeys) {
  if (!Object.hasOwn(PAGE_PATHS, key)) return false;
  if (GAME_KEYS.includes(key)) return allowedKeys.has(GAME_PERMISSION_KEY);
  if (!allowedKeys.has(key)) return false;
  if (key === "users") return user?.permissions?.canManageUsers === true;
  if (key === "admin-user-data") return user?.role === "super_admin";
  return true;
}
