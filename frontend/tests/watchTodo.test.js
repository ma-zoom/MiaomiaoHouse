import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const read = name => readFileSync(new URL("../../backend/src/watch/" + name, import.meta.url), "utf8");
const token = "a".repeat(43);
const tick = () => new Promise(resolve => setImmediate(resolve));
const items = [
  { id: "1", title: "顺延", revision: 1, instanceVersion: 0, since: "2026-12-29" },
  { id: "2", title: "今天", revision: 3, instanceVersion: 0 },
  { id: "3", title: "完成", done: true, since: "2026-12-28" },
  { id: "4", title: "<img src=x>", reminder: "2026-12-30 14:30:00" }
];

async function load(t, { allowComplete = false, shared = false, fragment = "#t=" + token, directory = "", fail = false,
  today = items, persistentItems = [{ title: "长期保留" }], viewport, now, forecast = () => null } = {}) {
  const { window } = new JSDOM(read("index.html"), {
    url: "https://example.com/api/watch/" + directory + fragment, runScripts: "outside-only", pretendToBeVisual: true
  });
  t.after(() => window.close());
  if (viewport) {
    window.innerWidth = viewport.width;
    window.innerHeight = viewport.height;
    window.visualViewport = Object.assign(new window.EventTarget(), viewport);
  }
  const requests = [], themeRequests = [];
  const timers = new Map();
  if (now) {
    window.Date.now = () => now;
    window.setTimeout = (fn, ms) => {
      timers.set(fn, now + ms);
      return fn;
    };
    window.clearTimeout = fn => timers.delete(fn);
  }
  async function advance(to) {
    now = to;
    for (const [fn, at] of [...timers]) {
      if (at <= now && timers.delete(fn)) fn();
    }
    await tick();
  }
  const find = selector => window.document.querySelector(selector);
  const dialog = find("dialog");
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => {
    dialog.open = false;
    dialog.dispatchEvent(new window.Event("close"));
  };
  window.fetch = async (path, options) => {
    if (path === "/api/watch/todos/daylight") {
      themeRequests.push(options);
      return Response.json(await forecast(options.headers.Authorization));
    }
    requests.push({ path, ...options });
    if (fail && options.method === "POST") return Response.json({ message: "暂时无法完成" }, { status: 503 });
    return Response.json({ date: "2026-12-30", shared, allowComplete, items: today, persistentItems });
  };
  // jsdom 不执行跨文档导航，记录 replace 的目标，其他地址操作仍使用真实 DOM。
  const navigations = [];
  const location = {
    get pathname() { return window.location.pathname; },
    get hash() { return window.location.hash; },
    replace(url) { navigations.push(url); }
  };
  window.Function("location", read("watch.js"))(location);
  await tick();
  return { find, requests, themeRequests, navigations, window, advance };
}

const sunrise = Date.parse("2026-12-30T07:18+08:00");
const sunset = Date.parse("2026-12-30T17:04+08:00");
const expiresAt = Date.parse("2026-12-31T00:00+08:00");

test("sunrise and sunset change only the palette and renew at midnight", async t => {
  let day = 0;
  const forecast = () => {
    const offset = day++ * 86400000;
    return { sunrise: sunrise + offset, sunset: sunset + offset, expiresAt: expiresAt + offset };
  };
  const { find, requests, themeRequests, advance } = await load(t, { now: sunrise - 1, forecast });
  const theme = () => find("html").dataset.theme;
  assert.equal(theme(), "dark");
  assert.doesNotMatch(read("watch.css"), /prefers-color-scheme/);
  assert.equal(themeRequests[0].headers.Authorization, "Watch " + token);
  assert.equal(themeRequests[0].credentials, "omit");
  assert.equal(themeRequests[0].cache, "no-store");
  const row = find("#today li");
  await advance(sunrise);
  assert.equal(theme(), "light");
  await advance(sunset - 1);
  assert.equal(theme(), "light");
  await advance(sunset);
  assert.equal(theme(), "dark");
  assert.equal(themeRequests.length, 1);
  await advance(expiresAt);
  assert.equal(themeRequests.length, 2);
  await advance(sunrise + 86400000 - 1);
  assert.equal(theme(), "dark");
  await advance(sunrise + 86400000);
  assert.equal(theme(), "light");
  assert.equal(find("#today li"), row);
  assert.equal(requests.length, 1);
});

test("weather failures silently use the weather page fallback and leave completion available", async t => {
  const start = Date.parse("2026-12-30T06:00+08:00");
  const { find, advance, themeRequests } = await load(t, {
    now: start - 1, allowComplete: true, forecast: () => { throw new Error("offline"); }
  });
  assert.equal(find("html").dataset.theme, "dark");
  await advance(start);
  assert.equal(find("html").dataset.theme, "light");
  find("#refresh").click();
  await tick();
  assert.equal(themeRequests.length, 1);
  find("#today button").click();
  await tick();
  assert.ok(find("#today li").classList.contains("done"));
  await advance(start + 13 * 3600000);
  assert.equal(find("html").dataset.theme, "dark");
  assert.equal(find("dialog").open, false);
});

test("changing links discards slow daylight responses and resuming reevaluates local time", async t => {
  let resolveFirst;
  const slow = new Promise(resolve => { resolveFirst = resolve; });
  const { window, find, themeRequests } = await load(t, {
    now: sunset + 1, forecast: key => key === "Watch " + token ? slow : { sunrise, sunset, expiresAt }
  });
  assert.ok(find("#today li"));
  window.history.replaceState(null, "", "#t=" + "b".repeat(43));
  window.dispatchEvent(new window.Event("hashchange"));
  await tick();
  assert.equal(themeRequests[0].signal.aborted, true);
  resolveFirst({ sunrise, sunset: sunset + 60000, expiresAt });
  await tick();
  assert.equal(find("html").dataset.theme, "dark");
  window.Date.now = () => sunset - 1;
  window.document.dispatchEvent(new window.Event("visibilitychange"));
  assert.equal(find("html").dataset.theme, "light");
  await tick();
  window.Date.now = () => sunset;
  window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true }));
  await tick();
  assert.equal(find("html").dataset.theme, "dark");
});

test("the list and bounds preview follow the visible watch height when the toolbar changes", async t => {
  for (const directory of ["", "debug/"]) {
    const { find, window } = await load(t, { directory, viewport: { width: 320, height: 292, scale: 0.64 } });
    const height = () => find("html").style.getPropertyValue("--watch-height");
    assert.equal(height(), "292px");
    window.innerHeight = 389;
    window.dispatchEvent(new window.Event("resize"));
    assert.equal(height(), "292px");
    window.visualViewport.height = 389;
    window.visualViewport.dispatchEvent(new window.Event("resize"));
    assert.equal(height(), "389px");
    window.innerHeight = 292;
    window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true }));
    assert.equal(height(), "292px");
  }
});

test("the bounds preview only renders sample rows and never reads or changes a personal list", async t => {
  for (const fragment of ["", "#t=" + token]) {
    const { find, requests, themeRequests, navigations, window, advance } = await load(t, {
      directory: "debug/", fragment, now: sunrise
    });
    assert.ok(find('script[src="./bounds.js"]'));
    assert.equal(find("dialog").open, false);
    assert.equal(find("#today .label").textContent, "示例待办");
    assert.equal(find("#ongoing .task").textContent, "示例一");
    assert.equal(find("li button"), null);
    window.dispatchEvent(new window.Event("hashchange"));
    window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true }));
    window.document.dispatchEvent(new window.Event("visibilitychange"));
    find("#refresh").click();
    await advance(expiresAt);
    assert.deepEqual(requests, []);
    assert.deepEqual(themeRequests, []);
    assert.deepEqual(navigations, []);
  }
});

test("spaced refresh taps only read data, the third tap within two seconds reloads the page", async t => {
  const { find, requests, navigations, window } = await load(t);
  assert.equal(find('script[src="./bounds.js"]'), null);
  const refresh = find("#refresh");
  let time = 0;
  window.performance.now = () => time;
  for (time of [0, 1300, 2100]) {
    refresh.click();
    await tick();
  }
  assert.equal(requests.length, 4);
  assert.ok(requests.every(req => req.path === "/api/watch/todos" && req.method === "GET" && req.cache === "no-store"));
  assert.deepEqual(navigations, []);
  time = 2800;
  refresh.click();
  assert.equal(navigations.length, 1);
  const target = new URL(navigations[0], window.location.href);
  assert.match(target.pathname, /^\/api\/watch\/refresh\/\d{13}\/$/);
  assert.equal(target.search, "");
  assert.equal(target.hash, "#t=" + token);
});

test("rapid taps work during a slow read without overlapping requests or reporting an abort", async t => {
  const { find, requests, navigations } = await load(t);
  const refresh = find("#refresh");
  refresh.click();
  assert.equal(refresh.disabled, false);
  assert.equal(refresh.getAttribute("aria-busy"), "true");
  refresh.click();
  refresh.click();
  refresh.click();
  await tick();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].signal.aborted, true);
  assert.equal(navigations.length, 1);
  assert.equal(find("dialog").open, false);
});

test("automatic reads, interrupted tap sequences and task completion do not trigger a page reload", async t => {
  const { find, requests, navigations, window } = await load(t, { allowComplete: true });
  const refresh = find("#refresh");
  for (let i = 0; i < 3; i++) {
    window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true }));
    await tick();
  }
  refresh.click();
  refresh.click();
  await tick();
  find("#today button").click();
  assert.equal(refresh.disabled, true);
  refresh.click();
  refresh.click();
  refresh.click();
  await tick();
  assert.equal(requests.at(-1).method, "POST");
  assert.equal(requests.at(-1).signal.aborted, false);
  assert.equal(refresh.disabled, false);
  refresh.click();
  await tick();
  assert.equal(requests.at(-1).method, "GET");
  assert.deepEqual(navigations, []);
});

test("the refreshed document restores the bookmark without changing the watch authorization", async t => {
  const { window, requests, navigations } = await load(t, { directory: "refresh/1798628800000/" });
  assert.equal(window.location.href, "https://example.com/api/watch/#t=" + token);
  assert.equal(window.history.length, 1);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].headers.Authorization, "Watch " + token);
  assert.deepEqual(navigations, []);
});

test("a shared watch list shows progress, the date and permissions in the header", async t => {
  const { find } = await load(t, { shared: true });
  assert.equal(find("header h1").textContent, "共同待办");
  assert.equal(find("header #count").hidden, false);
  assert.equal(find("header #count").textContent, "已完成 1 / 4");
  assert.equal(find("header #date").dateTime, "2026-12-30");
  assert.equal(find("header #date").textContent, "12/30 周三");
  assert.equal(find("header #mode").textContent, "只读");
  assert.equal(find("#today button, #persistent button"), null);
});

test("watch keeps carried tasks in today, displays persistent titles at the bottom and renders plain text", async t => {
  const { find, requests } = await load(t);
  assert.equal(requests[0].path, "/api/watch/todos");
  assert.equal(requests[0].headers.Authorization, "Watch " + token);
  assert.deepEqual([...find("#today").querySelectorAll(".label")].map(el => el.textContent), ["顺延", "今天", "完成", "<img src=x>"]);
  assert.equal(find("#ongoing .task").textContent, "长期保留");
  assert.equal(find("#today + #persistent #amount").textContent, "1");
  assert.equal(find("#today .meta").textContent, "顺延 1 天");
  assert.equal(find("#today li:last-child .meta").textContent, "14:30");
  assert.equal(find("#today .done .label").textContent, "完成");
  assert.equal(find("img,button.mark"), null);
});

test("a list with only persistent tasks never offers completion", async t => {
  const { find } = await load(t, { allowComplete: true, today: [] });
  assert.equal(find("#count").hidden, true);
  assert.equal(find("#mode").textContent, "");
  assert.equal(find("#persistent").hidden, false);
  assert.equal(find("#persistent .readonly").textContent, "只读");
  assert.equal(find("#ongoing .task").textContent, "长期保留");
  assert.equal(find("#persistent button, #today button"), null);
});

test("an empty persistent group stays hidden", async t => {
  const { find } = await load(t, { allowComplete: true, persistentItems: [] });
  assert.equal(find("#mode").textContent, "可勾选");
  assert.equal(find("#persistent").hidden, true);
  assert.equal(find("#ongoing li"), null);
});

test("watch only submits the selected item once and leaves its row in place", async t => {
  const { find, requests } = await load(t, { allowComplete: true });
  assert.equal(find("#persistent button"), null);
  assert.equal(find("#ongoing .task").textContent, "长期保留");
  const button = find("#today li:nth-child(2) button");
  const row = button.parentNode;
  button.click();
  button.click();
  await tick();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].path, "/api/watch/todos/2/complete");
  assert.deepEqual(JSON.parse(requests[1].body), { revision: 3, instanceVersion: 0 });
  assert.equal(find("#today .done"), row);
  assert.equal(row.querySelector("button"), null);
  assert.equal(find("#count").textContent, "已完成 2 / 4");
});

test("an incomplete bookmark never requests data", async t => {
  const { find, requests, themeRequests } = await load(t, { fragment: "" });
  assert.equal(themeRequests.length, 0);
  assert.equal(requests.length, 0);
  assert.equal(find("dialog").open, true);
  assert.equal(find("li"), null);
});

test("dismissing an error returns focus to the original task", async t => {
  const { find } = await load(t, { allowComplete: true, fail: true });
  const button = find("#today button");
  button.click();
  await tick();
  find("#close").click();
  assert.equal(button.ownerDocument.activeElement, button);
});

test("an unsuccessful submission keeps the task open and enables a fresh read", async t => {
  const { find, requests } = await load(t, { allowComplete: true, fail: true });
  const button = find("#today button");
  button.click();
  await tick();
  assert.equal(find("dialog").open, true);
  assert.equal(button.disabled, false);
  assert.equal(find("#count").textContent, "已完成 1 / 4");
  find("#retry").click();
  await tick();
  assert.equal(find("dialog").open, false);
  assert.equal(requests[2].method, "GET");
});
