import { streamWorkReport } from "./workReportStream.js";
import { normalizeDocScheduleResponse } from "../../../shared/docScheduleDate.mjs";
export const TOKEN_STORAGE_KEY = "ma_light_app_token";
export const ACTIVE_USERNAME_STORAGE_KEY = "ma_light_app_active_user";
export const AUTH_EXPIRED_EVENT = "ma-light-app:auth-expired";

export function getTokenStorageKey(username) {
  const normalized = String(username || "").trim().toLowerCase();
  return normalized ? `${TOKEN_STORAGE_KEY}:${normalized}` : TOKEN_STORAGE_KEY;
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";

function notifyAuthExpired({ token, message }) {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT, {
    detail: { token, message }
  }));
}

async function hashPasswordSHA256(password) {
  if (!password) return "";
  
  if (typeof window !== "undefined" && window.crypto && window.crypto.subtle) {
    try {
      const msgBuffer = new TextEncoder().encode(password);
      const hashBuffer = await window.crypto.subtle.digest("SHA-256", msgBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
    } catch (e) {
      // Fallback to pure JS implementation on error
    }
  }

  const utf8 = [];
  for (let i = 0; i < password.length; i++) {
    let charcode = password.charCodeAt(i);
    if (charcode < 0x80) utf8.push(charcode);
    else if (charcode < 0x800) {
      utf8.push(0xc0 | (charcode >> 6), 0x80 | (charcode & 0x3f));
    } else if (charcode < 0xd800 || charcode >= 0xe000) {
      utf8.push(0xe0 | (charcode >> 12), 0x80 | ((charcode >> 6) & 0x3f), 0x80 | (charcode & 0x3f));
    } else {
      i++;
      charcode = 0x10000 + (((charcode & 0x3ff) << 10) | (password.charCodeAt(i) & 0x3ff));
      utf8.push(0xf0 | (charcode >> 18), 0x80 | ((charcode >> 12) & 0x3f), 0x80 | ((charcode >> 6) & 0x3f), 0x80 | (charcode & 0x3f));
    }
  }

  const k = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  const hash = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ];

  const words = [];
  const len = utf8.length;
  for (let i = 0; i < len; i++) {
    words[i >> 2] |= utf8[i] << ((3 - (i & 3)) * 8);
  }

  words[len >> 2] |= 0x80 << ((3 - (len & 3)) * 8);
  const wordsLen = ((len + 8) >> 6) + 1 << 4;
  while (words.length < wordsLen) words.push(0);
  words[wordsLen - 1] = len * 8;
  words[wordsLen - 2] = 0;

  for (let i = 0; i < wordsLen; i += 16) {
    const w = words.slice(i, i + 16);
    const h = hash.slice(0);

    for (let j = 0; j < 64; j++) {
      if (j >= 16) {
        const s0 = rightRotate(w[j - 15], 7) ^ rightRotate(w[j - 15], 18) ^ (w[j - 15] >>> 3);
        const s1 = rightRotate(w[j - 2], 17) ^ rightRotate(w[j - 2], 19) ^ (w[j - 2] >>> 10);
        w.push((w[j - 16] + s0 + w[j - 7] + s1) | 0);
      }

      const S1 = rightRotate(h[4], 6) ^ rightRotate(h[4], 11) ^ rightRotate(h[4], 25);
      const ch = (h[4] & h[5]) ^ (~h[4] & h[6]);
      const temp1 = (h[7] + S1 + ch + k[j] + w[j]) | 0;
      const S0 = rightRotate(h[0], 2) ^ rightRotate(h[0], 13) ^ rightRotate(h[0], 22);
      const maj = (h[0] & h[1]) ^ (h[0] & h[2]) ^ (h[1] & h[2]);
      const temp2 = (S0 + maj) | 0;

      h.unshift((temp1 + temp2) | 0);
      h[4] = (h[4] + temp1) | 0;
      h.length = 8;
    }

    for (let j = 0; j < 8; j++) {
      hash[j] = (hash[j] + h[j]) | 0;
    }
  }

  function rightRotate(value, amount) {
    return (value >>> amount) | (value << (32 - amount));
  }

  return hash.map(x => {
    const hex = (x >>> 0).toString(16);
    return hex.padStart(8, '0');
  }).join('');
}

async function request(path, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers ?? {})
  };

  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method || "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
      cache: options.cache,
      keepalive: options.keepalive === true
    });
  } catch (e) {
    // 网络层失败（后端未启动/连接被拒/DNS 等）：fetch 抛原生 TypeError，统一包装供上层区分
    const error = new Error("无法连接到服务器，请稍后重试。");
    error.status = 0;
    error.isNetworkError = true;
    throw error;
  }

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await response.json() : null;

  if (!response.ok) {
    const error = new Error(data?.message || `请求失败 (${response.status})`);
    error.status = response.status;
    error.data = data;

    // 仅处理带会话 token 的业务请求，避免登录失败时误清理界面状态。
    if (response.status === 401 && options.token) {
      notifyAuthExpired({ token: options.token, message: error.message });
    }

    throw error;
  }

  return data;
}

export async function login(credentials) {
  const body = typeof credentials === "string"
    ? { username: "MAMA", dynamicToken: credentials }
    : { ...credentials };

  if (body.password) {
    body.password = await hashPasswordSHA256(body.password);
  }

  return request("/api/auth/login", {
    method: "POST",
    body
  });
}

export function getCurrentUser(token) {
  return request("/api/auth/me", { token });
}

// Only this feature opts into a timeout. Aborting does not imply a server write was cancelled.
export async function menstrualRequest(token, path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    return await request(`/api/menstrual-cycle${path}`, { ...options, token, signal: controller.signal });
  } finally { clearTimeout(timer); }
}

export async function verifyMenstrualClear(token, { password, dynamicToken }) {
  return menstrualRequest(token, "/clear-proof", { method: "POST", body: {
    password: await hashPasswordSHA256(password), dynamicToken: dynamicToken || ""
  } });
}

export function logout(token) {
  return request("/api/auth/logout", {
    method: "POST",
    token
  });
}

export function getLoginLogs(token, options = {}) {
  const params = new URLSearchParams();
  if (options.username) params.set("username", options.username);
  if (options.status) params.set("status", options.status);
  if (options.startDate) params.set("startDate", options.startDate);
  if (options.endDate) params.set("endDate", options.endDate);
  if (options.page) params.set("page", String(options.page));
  if (options.pageSize) params.set("pageSize", String(options.pageSize));
  const query = params.toString();
  return request(`/api/auth/login-logs${query ? `?${query}` : ""}`, { token });
}

export function getOnlineUsers(token) {
  return request("/api/auth/online-users", { token });
}

export function kickOnlineUser(token, userId) {
  return request(`/api/auth/online-users/${userId}/kick`, {
    method: "POST",
    token
  });
}

export function listUsers(token) {
  return request("/api/users", { token });
}

export function getAdminUserData(token, options = {}) {
  const params = new URLSearchParams();
  if (options.type) params.set("type", options.type);
  if (options.userId) params.set("userId", String(options.userId));
  if (options.startDate) params.set("startDate", options.startDate);
  if (options.endDate) params.set("endDate", options.endDate);
  if (options.page) params.set("page", String(options.page));
  if (options.pageSize) params.set("pageSize", String(options.pageSize));
  const query = params.toString();
  return request(`/api/admin/user-data${query ? `?${query}` : ""}`, { token });
}

export async function createUser(token, user) {
  const cloned = { ...user };
  if (cloned.password) {
    cloned.password = await hashPasswordSHA256(cloned.password);
  }
  return request("/api/users", {
    method: "POST",
    token,
    body: cloned
  });
}

export async function updateUser(token, id, user) {
  const cloned = { ...user };
  if (cloned.password) {
    cloned.password = await hashPasswordSHA256(cloned.password);
  }
  return request(`/api/users/${id}`, {
    method: "PUT",
    token,
    body: cloned
  });
}

export function disableUser(token, id) {
  return request(`/api/users/${id}`, {
    method: "DELETE",
    token
  });
}

export function listRoles(token) {
  return request("/api/roles", { token });
}

export function updateSidebarPetSettings(token, showSidebarPet) {
  return request("/api/settings/sidebar-pet", {
    method: "PUT",
    token,
    body: { showSidebarPet }
  });
}

export function updateCodexQuotaSettings(token, showCodexQuota, refreshMinutes) {
  return request("/api/settings/codex-quota", {
    method: "PUT",
    token,
    body: { showCodexQuota, refreshMinutes }
  });
}

export function getThemeSettings() {
  return request("/api/settings/theme");
}

export function updateThemeSettings(token, settings) {
  return request("/api/settings/theme", {
    method: "PUT",
    token,
    body: settings
  });
}

export function getCodexQuota(token) {
  return request("/api/codex-quota", { token });
}

export function createRole(token, role) {
  return request("/api/roles", {
    method: "POST",
    token,
    body: role
  });
}

export function updateRole(token, key, role) {
  return request(`/api/roles/${encodeURIComponent(key)}`, {
    method: "PUT",
    token,
    body: role
  });
}

export function updateRoleMenuPermissions(token, key, menuKeys, menuLayout) {
  return request(`/api/roles/${encodeURIComponent(key)}/menu-permissions`, {
    method: "PUT",
    token,
    body: { menuKeys, menuLayout }
  });
}

export function disableRole(token, key) {
  return request(`/api/roles/${encodeURIComponent(key)}`, {
    method: "DELETE",
    token
  });
}

export function getCalendarEvents(token, from, to, summary, signal) {
  const params = new URLSearchParams({ from, to, summary: summary ? "1" : "0" });
  return request(`/api/calendar/events?${params}`, { token, signal, cache: "no-store" });
}

export function getCalendarSeries(token, id, signal) {
  return request(`/api/calendar/events/${encodeURIComponent(id)}`, { token, signal, cache: "no-store" });
}

export async function saveCalendarEvent(token, method, body, signal) {
  const url = method === "POST" ? "/api/calendar/events" : `/api/calendar/events/${body.id}`;
  const result = await request(url, { token, method, body, signal });
  try { localStorage.setItem("calendar-events:changed", Date.now() + "-" + Math.random()); }
  catch { /* 禁用本地存储时仍可手动刷新。 */ }
  return result;
}

export function getHolidayOverrides(token, signal) {
  return request("/api/holiday-overrides", {
    token, signal,
    cache: "no-store",
    headers: {
      "Cache-Control": "no-cache",
      Pragma: "no-cache"
    }
  });
}

export function saveHolidayOverride(token, item) {
  return request(`/api/holiday-overrides/${encodeURIComponent(item.date)}`, {
    method: "PUT",
    token,
    body: {
      type: item.type,
      name: item.name
    }
  });
}

export function deleteHolidayOverride(token, date) {
  return request(`/api/holiday-overrides/${encodeURIComponent(date)}`, {
    method: "DELETE",
    token
  });
}

export function getExchangeRates(token, options = {}) {
  const query = options.refresh ? "?refresh=1" : "";
  return request(`/api/exchange-rates${query}`, { token });
}

export function searchCities(token, name) {
  return request(`/api/weather/search?name=${encodeURIComponent(name)}`, { token });
}

export function getWeatherForecast(token, lat, lon, refresh = false) {
  const query = refresh ? "&refresh=1" : "";
  return request(`/api/weather/forecast?lat=${lat}&lon=${lon}${query}`, { token });
}

export function getWeatherComparison(token, lat, lon, signal) {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
  return request(`/api/weather/comparison?${params}`, { token, signal });
}

export function getWeatherInsights(token, lat, lon, options = {}, signal) {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
  if (options?.refresh) params.set("refresh", "1");
  return request(`/api/weather/insights?${params}`, { token, signal });
}

export function getWeatherLocation(token, lat, lon, signal) {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
  return request(`/api/weather/location?${params}`, { token, signal });
}

export function getWeatherAddress(token, lat, lon, options, signal) {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lon), coordinateSystem: options.coordinateSystem });
  if (Number.isFinite(options.accuracy)) params.set("accuracy", String(options.accuracy));
  return request(`/api/weather/address?${params}`, { token, signal });
}

export function getDocScheduleBlocks(token, startDate, endDate, options = {}) {
  const params = new URLSearchParams();
  if (startDate && endDate) {
    params.set("startDate", startDate);
    params.set("endDate", endDate);
  }
  if (options.page) {
    params.set("page", String(options.page));
  }
  if (options.pageSize) {
    params.set("pageSize", String(options.pageSize));
  }
  if (options.recordType) {
    params.set("recordType", options.recordType);
  }
  if (options.periodStart) {
    params.set("periodStart", options.periodStart);
  }

  const query = params.toString() ? `?${params.toString()}` : "";
  return request(`/api/doc-schedule/blocks${query}`, { token }).then(normalizeDocScheduleResponse);
}

export function getDocScheduleCalendar(token, month, pageSize, signal) {
  const params = new URLSearchParams({ month, pageSize: String(pageSize) });
  return request(`/api/doc-schedule/calendar?${params}`, { token, signal });
}

export function getDocScheduleDateRange(token) {
  return request("/api/doc-schedule/date-range", { token });
}

function noteRequest(token, path = "", options = {}) {
  return request(`/api/notes${path}`, { token, signal: AbortSignal.timeout(15000), ...options });
}
export function listNotes(token, params = {}) {
  return noteRequest(token, `?${new URLSearchParams(params)}`);
}
export function getNote(token, id) { return noteRequest(token, `/${encodeURIComponent(id)}`); }
export function createNote(token, body) { return noteRequest(token, "", { method: "POST", body }); }
export function updateNote(token, id, body) { return noteRequest(token, `/${encodeURIComponent(id)}`, { method: "PUT", body }); }
export function deleteNote(token, id, revision) { return noteRequest(token, `/${encodeURIComponent(id)}`, { method: "DELETE", body: { revision } }); }
export function restoreNote(token, id, revision) { return noteRequest(token, `/${encodeURIComponent(id)}/restore`, { method: "POST", body: { revision } }); }
export function purgeNote(token, id, revision) { return noteRequest(token, `/${encodeURIComponent(id)}/purge`, { method: "POST", body: { revision, confirm: true } }); }

export function getDocScheduleWeeklyReports(token) {
  return request("/api/doc-schedule/weekly-reports", { token }).then(normalizeDocScheduleResponse);
}

export function getDocScheduleDocumentLinks(token) {
  return request("/api/doc-schedule/document-links", { token });
}

export function saveDocScheduleDocumentLinks(token, items) {
  return request("/api/doc-schedule/document-links", {
    method: "PUT",
    token,
    body: { items }
  });
}

export function createDocScheduleBlock(token, block) {
  return request("/api/doc-schedule/blocks", {
    method: "POST",
    token,
    body: block
  }).then(normalizeDocScheduleResponse);
}

export function getDocScheduleCategoryMeta(token, startDate, endDate) {
  const query = new URLSearchParams();
  if (startDate) query.set("startDate", startDate);
  if (endDate) query.set("endDate", endDate);
  return request(`/api/doc-schedule/category-meta?${query}`, { token });
}

export function saveDocScheduleCategoryMeta(token, value) {
  return request("/api/doc-schedule/category-meta", { method: "PUT", token, body: value });
}

export function changeDocScheduleCategory(token, value) {
  return request("/api/doc-schedule/categories/change", { method: "POST", token, body: value }).then(normalizeDocScheduleResponse);
}

export function transferWeeklyDocScheduleCategory(token, value) {
  return request("/api/doc-schedule/categories/transfer-weekly", { method: "POST", token, body: value, signal: AbortSignal.timeout(30000) }).then(normalizeDocScheduleResponse);
}

export function transferDailyDocScheduleCategory(token, value) {
  return request("/api/doc-schedule/categories/transfer-daily", { method: "POST", token, body: value, signal: AbortSignal.timeout(30000) }).then(normalizeDocScheduleResponse);
}

export function updateDocScheduleBlock(token, id, block) {
  return request(`/api/doc-schedule/blocks/${id}`, {
    method: "PUT",
    token,
    body: block
  }).then(normalizeDocScheduleResponse);
}

export function saveDocScheduleBlock(token, id, changes, expected) {
  return request(`/api/doc-schedule/blocks/${encodeURIComponent(id)}/save`, {
    method: "PUT", token, body: { changes, expected }, signal: AbortSignal.timeout(15000)
  }).then(normalizeDocScheduleResponse);
}

export function deleteDocScheduleBlock(token, id) {
  return request(`/api/doc-schedule/blocks/${id}`, {
    method: "DELETE",
    token
  });
}

export function reorderDocScheduleBlocks(token, blocks) {
  return request("/api/doc-schedule/blocks/reorder", {
    method: "PUT",
    token,
    body: { blocks }
  });
}

export function getAccountingBootstrap(token) {
  return request("/api/accounting/bootstrap", { token });
}

export function getAccountingTransactions(token, date) {
  const params = new URLSearchParams({ date });
  return request(`/api/accounting/transactions?${params.toString()}`, { token });
}

export function getAccountingCalendar(token, month) {
  const params = new URLSearchParams({ month });
  return request(`/api/accounting/calendar?${params.toString()}`, { token });
}

export function createAccountingTransaction(token, transaction) {
  return request("/api/accounting/transactions", {
    method: "POST",
    token,
    body: transaction
  });
}

export function updateAccountingTransaction(token, id, transaction) {
  return request(`/api/accounting/transactions/${id}`, {
    method: "PUT",
    token,
    body: transaction
  });
}

export function deleteAccountingTransaction(token, id, revision) {
  const params = new URLSearchParams({ revision: String(revision) });
  return request(`/api/accounting/transactions/${id}?${params.toString()}`, {
    method: "DELETE",
    token
  });
}

export function listAccountingSharing(token) {
  return request("/api/accounting-sharing", { token });
}

export function updateAccountingSharing(token, userId, settings) {
  return request(`/api/accounting-sharing/${userId}`, {
    method: "PUT",
    token,
    body: settings
  });
}

export function getPersonalTodos(token, startDate, endDate, signal) {
  const params = new URLSearchParams();
  if (startDate && endDate) {
    params.set("startDate", startDate);
    params.set("endDate", endDate);
  }
  const query = params.toString() ? `?${params.toString()}` : "";
  return request(`/api/personal-todos${query}`, { token, signal });
}

const watchLinkPath = "/api/watch/link";

export function getWatchLink(token) {
  return request(watchLinkPath, { token, cache: "no-store" });
}

function watchUrl(credential) {
  const url = new URL("/api/watch/", window.location.origin);
  url.hash = "t=" + credential;
  return url.href;
}

export async function issueWatchLink(token, options) {
  const { token: credential, ...settings } = await request(watchLinkPath, { token, method: "POST", body: options });
  return { ...settings, url: watchUrl(credential) };
}

export async function revealWatchLink(token, { workspaceId, expiresAt }) {
  const result = await request(watchLinkPath + "/reveal", {
    token, method: "POST", cache: "no-store", body: { workspaceId, expiresAt }
  });
  return watchUrl(result.token);
}

export function setWatchPickups(token, { workspaceId, expiresAt }, enabled) {
  return request(watchLinkPath + "/pickups", { token, method: "POST", body: { workspaceId, expiresAt, enabled } });
}

export function restrictWatchLink(token) {
  return request(watchLinkPath + "/read-only", { token, method: "POST" });
}

export function revokeWatchLink(token) {
  return request(watchLinkPath, { token, method: "DELETE" });
}

export function getPersonalTodoWorkspace(token, signal) {
  return request("/api/personal-todo-workspace", { token, signal });
}

export function listPersonalTodoSharing(token) {
  return request("/api/personal-todo-sharing", { token });
}

export function updatePersonalTodoSharing(token, userId, settings) {
  return request(`/api/personal-todo-sharing/${userId}`, {
    method: "PUT",
    token,
    body: settings
  });
}

export function getPersonalTodo(token, id, expectedWorkspaceId, signal) {
  const query = new URLSearchParams({ expectedWorkspaceId: String(expectedWorkspaceId) });
  return request(`/api/personal-todos/${id}?${query}`, { token, signal, cache: "no-store" });
}

async function changeTodo(path, options) {
  const result = await request(path, options);
  try {
    localStorage.setItem("personal-todos:changed", Date.now() + "-" + Math.random());
  } catch { /* 禁用本地存储时仍可通过页面重新激活刷新 */ }
  return result;
}

export function savePersonalTodoOrder(token, body) {
  return changeTodo("/api/personal-todo-order", { method: "PUT", token, body });
}

export function getPickupCodes(token, expectedWorkspaceId) {
  const query = new URLSearchParams({ expectedWorkspaceId: String(expectedWorkspaceId) });
  return request(`/api/pickup-codes?${query}`, { token, cache: "no-store" });
}

export function changePickupCodes(token, body) {
  return changeTodo("/api/pickup-codes", { method: "POST", token, body });
}

export function getPersistentTodos(token, expectedWorkspaceId) {
  const query = new URLSearchParams({ expectedWorkspaceId: String(expectedWorkspaceId) });
  return request(`/api/persistent-todos?${query}`, { token, cache: "no-store" });
}

export function savePersistentTodoOrder(token, body) {
  return changeTodo("/api/persistent-todos/order", { method: "PUT", token, body });
}

export function createPersistentTodo(token, todo) {
  return changeTodo("/api/persistent-todos", { method: "POST", token, body: todo });
}

export function deletePersistentTodo(token, id, expectedWorkspaceId) {
  const query = new URLSearchParams({ expectedWorkspaceId: String(expectedWorkspaceId) });
  return changeTodo(`/api/persistent-todos/${encodeURIComponent(id)}?${query}`, { method: "DELETE", token });
}

export function createPersonalTodo(token, todo, signal) {
  return changeTodo("/api/personal-todos", {
    method: "POST",
    token,
    signal,
    body: todo
  });
}

export function carryoverPreviousPersonalTodos(token, targetDate, expectedWorkspaceId) {
  return changeTodo("/api/personal-todos/carryover", {
    method: "POST",
    token,
    body: { targetDate, expectedWorkspaceId }
  });
}

export function updatePersonalTodo(token, id, todo, signal) {
  return changeTodo(`/api/personal-todos/${id}`, {
    method: "PUT",
    token,
    signal,
    body: todo
  });
}

export function deletePersonalTodo(token, id, revision, expectedWorkspaceId) {
  const params = new URLSearchParams();
  if (Number.isSafeInteger(Number(revision))) params.set("revision", revision);
  if (expectedWorkspaceId) params.set("expectedWorkspaceId", expectedWorkspaceId);
  const query = params.size ? "?" + params : "";
  return changeTodo(`/api/personal-todos/${id}${query}`, {
    method: "DELETE",
    token
  });
}

export function getAgenda(token, params, signal) {
  return request("/api/agenda?" + new URLSearchParams(params), { token, signal, cache: "no-store" });
}

export function getAgendaEntry(token, itemId, params, signal) {
  return request("/api/agenda/" + encodeURIComponent(itemId) + "?" + new URLSearchParams(params),
    { token, signal, cache: "no-store" });
}

export function getLegacyAgendaEntry(token, kind, id, params, signal) {
  return request("/api/agenda/legacy/" + kind + "/" + encodeURIComponent(id) + "?" + new URLSearchParams(params),
    { token, signal, cache: "no-store" });
}

export async function saveAgenda(token, action, id, body, signal) {
  const path = id ? "/" + encodeURIComponent(id) : "";
  const [method, suffix] = {
    create: ["POST", ""], update: ["PATCH", path], delete: ["DELETE", path],
    completion: ["PUT", path + "/completion"], carryover: ["POST", "/carryover"]
  }[action];
  const result = await request("/api/agenda" + suffix, { method, token, body, signal });
  if (!body.preview) {
    try { localStorage.setItem("personal-todos:changed", Date.now() + "-" + Math.random()); }
    catch { /* 禁用本地存储时，返回前台会重新读取 */ }
  }
  return result;
}

export function getAgendaNotice(token, id, signal) {
  return request("/api/agenda/notice/" + encodeURIComponent(id), { token, signal, cache: "no-store" });
}

export function getNotifications(token, limit = 50) {
  const query = `?limit=${encodeURIComponent(Number(limit) || 50)}`;
  return request(`/api/notifications${query}`, { token });
}

export function clearNotifications(token, throughId) {
  return request("/api/notifications", { method: "DELETE", token, body: { throughId } });
}

export function getPushSettings(token) {
  return request("/api/notification-push", { token });
}

export function getCurrentPushSubscription(token, endpoint) {
  return request("/api/notification-push/current", { token, method: "POST", body: { endpoint } });
}

export function savePushSubscription(token, subscription) {
  return request("/api/notification-push/current", { token, method: "PUT", body: { subscription } });
}

export function deletePushSubscription(token, endpoint) {
  return request("/api/notification-push/current", { token, method: "DELETE", body: { endpoint }, keepalive: true });
}

export function sendPushTest(token, endpoint) {
  return request("/api/notification-push/test", { token, method: "POST", body: { endpoint } });
}

export function markNotificationRead(token, id) {
  return request(`/api/notifications/${id}/read`, {
    method: "PUT",
    token
  });
}

export function markAllNotificationsRead(token) {
  return request("/api/notifications/read-all", {
    method: "PUT",
    token
  });
}

export function getCommandLibrary(token) {
  return request("/api/dev-guide/command-library", { token });
}

export function createCommandCategory(token, category) {
  return request("/api/dev-guide/command-categories", {
    method: "POST",
    token,
    body: category
  });
}

export function updateCommandCategory(token, id, category) {
  return request(`/api/dev-guide/command-categories/${id}`, {
    method: "PUT",
    token,
    body: category
  });
}

export function deleteCommandCategory(token, id) {
  return request(`/api/dev-guide/command-categories/${id}`, {
    method: "DELETE",
    token
  });
}

export function reorderCommandCategories(token, categoryIds) {
  return request("/api/dev-guide/command-categories/reorder", {
    method: "PUT",
    token,
    body: { categoryIds }
  });
}

export function createLibraryCommand(token, command) {
  return request("/api/dev-guide/commands", {
    method: "POST",
    token,
    body: command
  });
}

export function updateLibraryCommand(token, id, command) {
  return request(`/api/dev-guide/commands/${id}`, {
    method: "PUT",
    token,
    body: command
  });
}

export function deleteLibraryCommand(token, id) {
  return request(`/api/dev-guide/commands/${id}`, {
    method: "DELETE",
    token
  });
}

export function reorderLibraryCommands(token, categoryId, commandIds) {
  return request("/api/dev-guide/commands/reorder", {
    method: "PUT",
    token,
    body: { categoryId, commandIds }
  });
}

export function getFoodRecipes(token) {
  return request("/api/food-recipes", { token });
}

export function syncFoodRecipes(token, recipes) {
  return request("/api/food-recipes/sync", {
    method: "POST",
    token,
    body: { recipes }
  });
}

export function getFoodRecipesNearby(token, lng, lat) {
  return request(`/api/food-recipes/nearby?lng=${encodeURIComponent(lng)}&lat=${encodeURIComponent(lat)}`, { token });
}

export function getStockWatchlist(token) {
  return request("/api/stock/watchlist", { token });
}

export function syncStockWatchlist(token, data) {
  return request("/api/stock/watchlist/sync", {
    method: "POST",
    token,
    body: data
  });
}

export function getStockHoldings(token) {
  return request("/api/stock/holdings", { token });
}

export function syncStockHoldings(token, data) {
  return request("/api/stock/holdings", {
    method: "PUT",
    token,
    body: data
  });
}

export function getStockRealtime(token, codes) {
  return request(`/api/stock/realtime?codes=${encodeURIComponent(codes)}`, { token });
}

export function getStockTrend(token, code) {
  return request(`/api/stock/trend?code=${encodeURIComponent(code)}`, { token });
}

export function getStockKline(token, code, limit = 100) {
  return request(`/api/stock/kline?code=${encodeURIComponent(code)}&limit=${limit}`, { token });
}

export function getFundRealtime(token, codes) {
  return request(`/api/stock/fund/realtime?codes=${encodeURIComponent(codes)}`, { token });
}

export function getFundKline(token, code, limit = 100) {
  return request(`/api/stock/fund/kline?code=${encodeURIComponent(code)}&limit=${limit}`, { token });
}

export function getDailyNews(token, source, refresh = false, signal) {
  const path = source === "headlines" ? "headlines" : `boards/${encodeURIComponent(source)}`;
  return request(`/api/ai-news/${path}${refresh ? "?refresh=1" : ""}`, { token, signal, cache: "no-store" });
}

export async function getAiNewsRss(token) {
  const headers = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${API_BASE_URL}/api/ai-news/rss`, {
    headers
  });
  if (!response.ok) {
    if (response.status === 401 && token) {
      notifyAuthExpired({ token, message: "登录已失效，请重新登录。" });
    }
    throw new Error(`获取早报数据失败 (${response.status})`);
  }
  return response.text();
}

export async function refreshAiNewsRss(token) {
  const headers = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${API_BASE_URL}/api/ai-news/rss/refresh`, {
    method: "POST",
    headers
  });
  if (!response.ok) {
    if (response.status === 401 && token) {
      notifyAuthExpired({ token, message: "登录已失效，请重新登录。" });
    }
    try {
      const errData = await response.json();
      throw new Error(errData.message || `强制刷新早报失败 (${response.status})`);
    } catch (e) {
      throw new Error(e.message || `强制刷新早报失败 (${response.status})`);
    }
  }
  return response.text();
}

export function getAiChatModels(token) {
  return request("/api/ai-chat/models", { token });
}

export function getAiChatConversations(token) {
  return request("/api/ai-chat/conversations", { token });
}

export function createAiChatConversation(token, input) {
  return request("/api/ai-chat/conversations", {
    method: "POST",
    token,
    body: input
  });
}

export function renameAiChatConversation(token, id, input) {
  return request(`/api/ai-chat/conversations/${id}`, {
    method: "PATCH",
    token,
    body: input
  });
}

export function deleteAiChatConversation(token, id) {
  return request(`/api/ai-chat/conversations/${id}`, {
    method: "DELETE",
    token
  });
}

export function getAiChatMessages(token, id) {
  return request(`/api/ai-chat/conversations/${id}/messages`, { token });
}

export async function streamAiChatReply(token, conversationId, input, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/ai-chat/conversations/${conversationId}/messages/stream`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(input),
      signal: options.signal
    });
  } catch (cause) {
    if (cause?.name === "AbortError") throw cause;
    const error = new Error("无法连接到服务器，请稍后重试。");
    error.status = 0;
    error.isNetworkError = true;
    throw error;
  }

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const error = new Error(data?.message || `请求失败 (${response.status})`);
    error.status = response.status;
    error.data = data;
    if (response.status === 401) notifyAuthExpired({ token, message: error.message });
    throw error;
  }
  if (!response.body) throw new Error("服务器未返回流式响应。");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let streamedError = null;
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || "";
      for (const block of blocks) {
        const dataText = block
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (!dataText) continue;
        let event;
        try {
          event = JSON.parse(dataText);
        } catch {
          continue;
        }
        options.onEvent?.(event);
        if (event.type === "error") {
          streamedError = new Error(event.message || "AI 对话服务暂时不可用。");
          streamedError.code = event.code || "provider_error";
        }
      }
      if (done) break;
    }
  } finally {
    reader.releaseLock();
  }
  if (streamedError) throw streamedError;
}

export function updateCurrentUserTimeEvents(token, { event1Date, event1Title, event2Date, event2Title }) {
  return request("/api/auth/me/time-events", {
    method: "PUT",
    token,
    body: { event1Date, event1Title, event2Date, event2Title }
  });
}

export function getCurrentUserWorkPreferences(token) {
  return workPreferencesRequest(token);
}

export function getLaunchPreferences(token) {
  return request("/api/auth/me/launch-preferences", { token, cache: "no-store" });
}

export function getHomePreferences(token) {
  return request("/api/auth/me/home-preferences", { token, cache: "no-store" });
}

export function saveHomePreferences(token, preferences) {
  return request("/api/auth/me/home-preferences", { token, method: "PUT", body: preferences, keepalive: true });
}

export function getTodoPreferences(token) {
  return request("/api/auth/me/todo-preferences", { token, cache: "no-store" });
}

export function saveTodoPreferences(token, preferences) {
  return request("/api/auth/me/todo-preferences", { token, method: "PUT", body: preferences, keepalive: true });
}
export function saveLaunchPreferences(token, preferences) {
  return request("/api/auth/me/launch-preferences", { token, method: "PUT", body: preferences });
}

export function updateCurrentUserWorkPreferences(token, preferences) {
  return workPreferencesRequest(token, { method: "PUT", body: preferences });
}

async function workPreferencesRequest(token, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    return await request("/api/auth/me/work-preferences", { ...options, token, signal: controller.signal, cache: "no-store" });
  } finally { clearTimeout(timer); }
}

export function updateCurrentUserWeatherCoords(token, { latitude, longitude, cityName, admin1, country }) {
  return request("/api/auth/me/weather-coords", {
    method: "PUT",
    token,
    body: { latitude, longitude, cityName, admin1, country }
  });
}

export function listMenus(token, options = {}) {
  return request("/api/menus", { ...options, token });
}

export function listDesktopApps(token) {
  return request("/api/desktop-apps", { token });
}

export function launchDesktopApp(token, appId) {
  return request(`/api/desktop-apps/${encodeURIComponent(appId)}/launch`, {
    method: "POST",
    token
  });
}

export function createDesktopApp(token, app) {
  return request("/api/desktop-apps", { method: "POST", token, body: app });
}

export function updateDesktopApp(token, appId, app) {
  return request(`/api/desktop-apps/${encodeURIComponent(appId)}`, {
    method: "PUT",
    token,
    body: app
  });
}

export function deleteDesktopApp(token, appId) {
  return request(`/api/desktop-apps/${encodeURIComponent(appId)}`, {
    method: "DELETE",
    token
  });
}

export function updateMenu(token, key, menu) {
  return request(`/api/menus/${key}`, {
    method: "PUT",
    token,
    body: menu
  });
}

export function createMenu(token, menu) {
  return request("/api/menus", {
    method: "POST",
    token,
    body: menu
  });
}

export function deleteMenu(token, key) {
  return request(`/api/menus/${key}`, {
    method: "DELETE",
    token
  });
}

export function getMinesweeperData(token) {
  return request("/api/minesweeper", { token });
}

export function startMinesweeperGame(token, difficulty, firstIndex) {
  return request("/api/minesweeper/games", {
    method: "POST",
    token,
    body: { difficulty, firstIndex }
  });
}

export function saveMinesweeperGame(token, gameId, state) {
  const { keepalive = false, ...body } = state || {};
  return request(`/api/minesweeper/games/${encodeURIComponent(gameId)}`, {
    method: "PUT",
    token,
    body,
    keepalive
  });
}

export function deleteMinesweeperGame(token, gameId, revision) {
  return request(`/api/minesweeper/games/${encodeURIComponent(gameId)}?revision=${encodeURIComponent(revision)}`, {
    method: "DELETE",
    token
  });
}

export function getMinesweeperLeaderboard(token, difficulty, limit = 20) {
  const params = new URLSearchParams({ difficulty, limit: String(limit) });
  return request(`/api/minesweeper/leaderboard?${params.toString()}`, { token });
}

export function getReactionTestData(token) {
  return request("/api/reaction-test", { token });
}

export function saveReactionAttempt(token, reactionMs) {
  return request("/api/reaction-test/attempts", {
    method: "POST",
    token,
    body: { reactionMs }
  });
}

export function getReactionLeaderboard(token, limit = 20) {
  const params = new URLSearchParams({ limit: String(limit) });
  return request(`/api/reaction-test/leaderboard?${params.toString()}`, { token });
}

export function get2048Data(token) {
  return request("/api/2048", { token });
}

export function start2048Game(token, difficulty) {
  return request("/api/2048/games", {
    method: "POST",
    token,
    body: { difficulty }
  });
}

export function save2048Game(token, gameId, state = {}) {
  const { keepalive = false, ...body } = state || {};
  return request(`/api/2048/games/${encodeURIComponent(gameId)}`, {
    method: "PUT",
    token,
    body,
    keepalive
  });
}

export function delete2048Game(token, gameId, revision) {
  return request(`/api/2048/games/${encodeURIComponent(gameId)}?revision=${encodeURIComponent(revision)}`, {
    method: "DELETE",
    token
  });
}

export function get2048Leaderboard(token, difficulty, limit = 20) {
  const params = new URLSearchParams({ difficulty, limit: String(limit) });
  return request(`/api/2048/leaderboard?${params.toString()}`, { token });
}

export function getSlidingPuzzleData(token) {
  return request("/api/sliding-puzzle", { token });
}

export function startSlidingPuzzleGame(token, difficulty) {
  return request("/api/sliding-puzzle/games", {
    method: "POST",
    token,
    body: { difficulty }
  });
}

export function saveSlidingPuzzleGame(token, gameId, state = {}) {
  return request(`/api/sliding-puzzle/games/${encodeURIComponent(gameId)}`, {
    method: "PUT",
    token,
    body: state
  });
}

export function deleteSlidingPuzzleGame(token, gameId, revision) {
  return request(`/api/sliding-puzzle/games/${encodeURIComponent(gameId)}?revision=${encodeURIComponent(revision)}`, {
    method: "DELETE",
    token
  });
}

export function getSlidingPuzzleLeaderboard(token, difficulty, limit = 20) {
  const params = new URLSearchParams({ difficulty, limit: String(limit) });
  return request(`/api/sliding-puzzle/leaderboard?${params.toString()}`, { token });
}

export function getMemoryMatchData(token) {
  return request("/api/memory-match", { token });
}

export function startMemoryMatchGame(token, difficulty) {
  return request("/api/memory-match/games", {
    method: "POST",
    token,
    body: { difficulty }
  });
}

export function saveMemoryMatchGame(token, gameId, state = {}) {
  return request(`/api/memory-match/games/${encodeURIComponent(gameId)}`, {
    method: "PUT",
    token,
    body: state
  });
}

export function deleteMemoryMatchGame(token, gameId, revision) {
  return request(`/api/memory-match/games/${encodeURIComponent(gameId)}?revision=${encodeURIComponent(revision)}`, {
    method: "DELETE",
    token
  });
}

export function getMemoryMatchLeaderboard(token, difficulty, limit = 20) {
  const params = new URLSearchParams({ difficulty, limit: String(limit) });
  return request(`/api/memory-match/leaderboard?${params.toString()}`, { token });
}

export function getLightsOutData(token) {
  return request("/api/lights-out", { token });
}

export function startLightsOutGame(token, difficulty) {
  return request("/api/lights-out/games", {
    method: "POST",
    token,
    body: { difficulty }
  });
}

export function saveLightsOutGame(token, gameId, state = {}) {
  return request(`/api/lights-out/games/${encodeURIComponent(gameId)}`, {
    method: "PUT",
    token,
    body: state
  });
}

export function deleteLightsOutGame(token, gameId, revision) {
  return request(`/api/lights-out/games/${encodeURIComponent(gameId)}?revision=${encodeURIComponent(revision)}`, {
    method: "DELETE",
    token
  });
}

export function getLightsOutLeaderboard(token, difficulty, limit = 20) {
  const params = new URLSearchParams({ difficulty, limit: String(limit) });
  return request(`/api/lights-out/leaderboard?${params.toString()}`, { token });
}

export function getTetrisData(token) {
  return request("/api/tetris", { token });
}

export function startTetrisGame(token, difficulty) {
  return request("/api/tetris/games", {
    method: "POST",
    token,
    body: { difficulty }
  });
}

export function saveTetrisGame(token, gameId, state = {}) {
  const { keepalive = false, ...body } = state || {};
  return request(`/api/tetris/games/${encodeURIComponent(gameId)}`, {
    method: "PUT",
    token,
    body,
    keepalive
  });
}

export function deleteTetrisGame(token, gameId, revision) {
  return request(`/api/tetris/games/${encodeURIComponent(gameId)}?revision=${encodeURIComponent(revision)}`, {
    method: "DELETE",
    token
  });
}

export function getTetrisLeaderboard(token, difficulty, limit = 20) {
  const params = new URLSearchParams({ difficulty, limit: String(limit) });
  return request(`/api/tetris/leaderboard?${params.toString()}`, { token });
}

export function getSudokuData(token) {
  return request("/api/sudoku", { token });
}

export function startSudokuGame(token, difficulty) {
  return request("/api/sudoku/games", {
    method: "POST",
    token,
    body: { difficulty }
  });
}

export function saveSudokuGame(token, gameId, state = {}) {
  return request(`/api/sudoku/games/${encodeURIComponent(gameId)}`, {
    method: "PUT",
    token,
    body: state
  });
}

export function deleteSudokuGame(token, gameId, revision) {
  return request(`/api/sudoku/games/${encodeURIComponent(gameId)}?revision=${encodeURIComponent(revision)}`, {
    method: "DELETE",
    token
  });
}

export function getSudokuLeaderboard(token, difficulty, limit = 20) {
  const params = new URLSearchParams({ difficulty, limit: String(limit) });
  return request(`/api/sudoku/leaderboard?${params.toString()}`, { token });
}

// 后端健康探测：就绪返回 true，未就绪/网络失败返回 false（不抛错），供启动轮询使用
export async function checkHealth(timeoutMs = 3000) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetch(`${API_BASE_URL}/api/health`, {
      signal: controller.signal
    });
    clearTimeout(timer);
    return response.ok;
  } catch (e) {
    return false;
  }
}

export async function pixelPetRequest(token, path = "", options = {}) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (options.signal?.aborted) controller.abort();
  options.signal?.addEventListener("abort", cancel, { once: true });
  const timer = window.setTimeout(cancel, 12000);
  try { return await request(`/api/pixel-pet${path}`, { ...options, token, cache: "no-store", signal: controller.signal }); }
  finally { window.clearTimeout(timer); options.signal?.removeEventListener("abort", cancel); }
}

export function listPetSharing(token) { return request("/api/pixel-pet-sharing", { token, cache: "no-store" }); }
export function updatePetSharing(token, userId, settings) {
  return request(`/api/pixel-pet-sharing/${userId}`, { token, method: "PUT", body: settings });
}

// Weekly morning briefing: sources are selected server-side and results are versioned.
export const getWorkReportOptions = token => request("/api/doc-schedule/work-reports/options", { token });
export const getWorkReportSources = (token, range) => request(`/api/doc-schedule/work-reports/sources?${new URLSearchParams(range)}`, { token });
export const getWorkReports = token => request("/api/doc-schedule/work-reports", { token });
export const deleteWorkReport = (token, id) => request(`/api/doc-schedule/work-reports/${id}`, { token, method: "DELETE" });
export const deleteWorkReports = (token, input) => request("/api/doc-schedule/work-reports", { token, method: "DELETE", body: input });
export const getWorkReport = (token, id) => request(`/api/doc-schedule/work-reports/${id}`, { token });
export const prepareWorkReport = (token, input) => request("/api/doc-schedule/work-reports", { token, method: "POST", body: input });
export const saveWorkReport = (token, id, input) => request(`/api/doc-schedule/work-reports/${id}`, { token, method: "PUT", body: input });
export const generateAiWorkReport = (token, id, input, signal, onProgress) => streamWorkReport(token, id, input, signal, onProgress);

export const copyWorkReport = (token, id, input) => request(`/api/doc-schedule/work-reports/${id}/copy`, { token, method: "POST", body: input });
