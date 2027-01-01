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
  today = items, pickupItems = [], persistentItems = [{ title: "长期保留" }], viewport } = {}) {
  const { window } = new JSDOM(read("index.html"), {
    url: "https://example.com/api/watch/" + directory + fragment, runScripts: "outside-only", pretendToBeVisual: true
  });
  t.after(() => window.close());
  if (viewport) {
    window.innerWidth = viewport.width;
    window.innerHeight = viewport.height;
    window.visualViewport = Object.assign(new window.EventTarget(), viewport);
  }
  const requests = [];
  const find = selector => window.document.querySelector(selector);
  const dialog = find("dialog");
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => {
    dialog.open = false;
    dialog.dispatchEvent(new window.Event("close"));
  };
  window.fetch = async (path, options) => {
    requests.push({ path, ...options });
    if (fail && options.method === "POST") return Response.json({ message: "暂时无法完成" }, { status: 503 });
    return Response.json({ date: "2026-12-30", shared, allowComplete, items: today, pickupItems, persistentItems });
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
  return { find, requests, navigations, window };
}

test("the watch stays dark and only loads todo data on open, resume and refresh", async t => {
  const { find, requests, window } = await load(t);
  assert.equal(find('meta[name="color-scheme"]').content, "dark");
  assert.equal(find('meta[name="theme-color"]').content, "#000000");
  assert.match(read("watch.css"), /color-scheme:\s*(?:only )?dark;/);
  assert.doesNotMatch(read("watch.css"), /prefers-color-scheme|color-scheme:\s*light/);
  window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true }));
  await tick();
  window.document.dispatchEvent(new window.Event("visibilitychange"));
  await tick();
  find("#refresh").click();
  await tick();
  assert.equal(requests.length, 4);
  assert.ok(requests.every(req => req.path === "/api/watch/todos" && req.method === "GET"));
});

test("the list and bounds preview follow the visible height of the Shortcuts web view", async t => {
  // 真机诊断读数。网址栏收起后多出 40 个 CSS 像素，窗口和可见区域可能分两次更新。
  const viewport = { width: 320, height: 240, scale: 0.65 };
  for (const directory of ["", "debug/"]) {
    const { find, window, requests } = await load(t, { directory, viewport });
    const height = () => find("html").style.getPropertyValue("--watch-height");
    assert.equal(height(), "240px");
    window.scrollY = 45;
    window.innerHeight = 280;
    window.dispatchEvent(new window.Event("resize"));
    assert.equal(height(), "240px");
    window.visualViewport.height = 280;
    window.visualViewport.dispatchEvent(new window.Event("resize"));
    assert.equal(height(), "280px");
    window.innerHeight = 240;
    window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true }));
    assert.equal(height(), "240px");
    window.visualViewport.height = 240;
    window.visualViewport.dispatchEvent(new window.Event("resize"));
    assert.equal(height(), "240px");
    assert.equal(find("html").style.getPropertyValue("--watch-width"), "320px");
    assert.equal(find("main").style.paddingTop, "");
    assert.equal(window.scrollY, 45);
    assert.equal(requests.length, directory ? 0 : 2);
  }
});

test("shortcut toolbar changes never introduce a second top inset, including at scroll origin", async t => {
  const viewport = { width: 208, height: 162, scale: 1 };
  const { window, find, requests } = await load(t, { viewport });
  const main = find("main");
  const width = () => find("html").style.getPropertyValue("--watch-width");
  for (const [y, height] of [[0, 162], [40, 186], [40, 162], [0, 186], [0, 162]]) {
    window.scrollY = y;
    window.innerHeight = window.visualViewport.height = height;
    window.visualViewport.dispatchEvent(new window.Event("resize"));
    window.dispatchEvent(new window.Event("scroll"));
    assert.equal(find("html").style.getPropertyValue("--watch-height"), height + "px");
    assert.equal(width(), "208px");
    assert.equal(main.style.paddingTop, "");
    assert.equal(window.scrollY, y);
  }
  assert.equal(requests.length, 1);
});

test("minor viewport rounding preserves watch text width but a real resize updates it", async t => {
  const { window, find } = await load(t, { viewport: { width: 320, height: 292 } });
  const width = () => find("html").style.getPropertyValue("--watch-width");
  window.scrollY = 120;
  for (const value of [319, 322, 318, 321, 320]) {
    window.innerWidth = value;
    window.dispatchEvent(new window.Event("resize"));
    assert.equal(width(), "320px");
  }
  window.innerWidth = 208;
  window.dispatchEvent(new window.Event("resize"));
  assert.equal(width(), "208px");
  assert.equal(window.scrollY, 120);
});

test("the bounds preview only renders sample rows and never reads or changes a personal list", async t => {
  for (const fragment of ["", "#t=" + token]) {
    const { find, requests, navigations, window } = await load(t, { directory: "debug/", fragment });
    assert.ok(find('script[src="./bounds.js"]'));
    assert.equal(find("dialog").open, false);
    assert.equal(find("#today .label").textContent, "示例待办");
    assert.equal(find("#ongoing .task").textContent, "示例一");
    assert.equal(find("li button"), null);
    window.dispatchEvent(new window.Event("hashchange"));
    window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true }));
    window.document.dispatchEvent(new window.Event("visibilitychange"));
    find("#refresh").click();
    await tick();
    assert.deepEqual(requests, []);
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
  // 清除缓存前先播放约半秒的按钮动效，动效结束才跳转。
  assert.equal(navigations.length, 0);
  assert.equal(refresh.disabled, true);
  assert.ok(refresh.classList.contains("is-reloading"));
  await new Promise(resolve => setTimeout(resolve, 600));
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
  assert.equal(navigations.length, 0);
  await new Promise(resolve => setTimeout(resolve, 600));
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
  assert.equal(find("header h1").textContent, "共同");
  assert.equal(find("header h1").getAttribute("aria-label"), "共同待办");
  assert.equal(find("header > #refresh #arc").getAttribute("stroke-dasharray"), "26.7025 107");
  assert.equal(find("#pickup-heading").hidden, true);
  assert.equal(find("header #count").hidden, false);
  assert.equal(find("header #count").textContent, "已完成 1 / 4");
  assert.equal(find("header #date").dateTime, "2026-12-30");
  assert.equal(find("header #date").textContent, "12/30");
  assert.equal(find("header #mode").textContent, "只读");
  assert.equal(find("#today button, #persistent button"), null);
});

test("watch keeps carried tasks in today, displays completed tasks at the bottom and renders plain text", async t => {
  const { find, requests } = await load(t);
  assert.equal(requests[0].path, "/api/watch/todos");
  assert.equal(requests[0].headers.Authorization, "Watch " + token);
  assert.deepEqual([...find("#today").querySelectorAll(".label")].map(el => el.textContent), ["顺延", "今天", "<img src=x>"]);
  assert.equal(find("#ongoing .task").textContent, "长期保留");
  assert.deepEqual([...find("main").children].filter(el => ["active-todos", "pickups", "persistent", "done-section"].includes(el.id)).map(el => el.id),
    ["active-todos", "pickups", "persistent", "done-section"]);
  assert.equal(find("#persistent + #done-section").id, "done-section");
  assert.equal(find("#persistent #amount").textContent, "1");
  assert.equal(find("#todo-heading").textContent, "待办");
  assert.equal(find("#today .meta").textContent, "顺延 1 天");
  assert.equal(find("#today li:last-child .meta").textContent, "14:30");
  assert.equal(find("#today .done"), null);
  assert.equal(find("#done-list .done .label").textContent, "完成");
  assert.equal(find("#done-heading").textContent, "已完成1");
  assert.equal(find("#persistent + #done-section").hidden, false);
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

test("watch only submits the selected item once and moves its row to completed tasks in list order", async t => {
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
  assert.equal(find("#today .done"), null);
  assert.ok(row.classList.contains("done"));
  assert.equal(find("#done-list li"), row);
  assert.deepEqual([...find("#done-list").querySelectorAll(".label")].map(el => el.textContent), ["今天", "完成"]);
  assert.equal(find("#done-count").textContent, "2");
  assert.equal(row.querySelector("button"), null);
  row.querySelector(".mark").click();
  row.click();
  await tick();
  assert.equal(requests.length, 2);
  assert.equal(find("#done-list li"), row);
  assert.equal(find("#count").textContent, "已完成 2 / 4");
  assert.equal(find("header #arc").getAttribute("stroke-dasharray"), "53.405 107");
});

test("Watch displays pickup codes separately and checks a package without changing today's progress", async t => {
  const pickupItems = [{ id: "pickup-3", code: "001234", name: "<猫粮>", revision: 2, done: false }];
  const { find, requests } = await load(t, { pickupItems, allowComplete: true });
  assert.equal(find("header h1").textContent, "今日");
  assert.equal(find("header #pickup-heading"), null);
  assert.equal(find("#pickups > #pickup-heading").hidden, false);
  assert.equal(find("#pickups").firstElementChild.id, "pickup-heading");
  assert.equal(find("#pickups").getAttribute("aria-labelledby"), "pickup-heading");
  assert.equal(find("#pickups #pickup-count").textContent, "待取 1");
  assert.equal(find("#packages .code").textContent, "001234");
  assert.equal(find("#packages .meta").textContent, "<猫粮>");
  const row = find("#packages li"), progress = find("#completed").textContent;
  find("#packages button").click();
  await tick();
  assert.equal(find("#packages .done"), row);
  assert.equal(find("#done-list .code"), null);
  assert.equal(find("#pickup-count").textContent, "全部已取");
  assert.equal(find("#completed").textContent, progress);
  assert.equal(requests[1].path, "/api/watch/todos/pickups/pickup-3/complete");
  assert.deepEqual(JSON.parse(requests[1].body), { revision: 2 });
  const readonly = await load(t, { pickupItems, today: [] });
  assert.equal(readonly.find("#packages button"), null);
  assert.equal(readonly.find("#mode").textContent, "只读");
  assert.equal(readonly.find("#count").hidden, true);
});

test("the compact header clears its pickup summary and keeps refresh on a bookmark change", async t => {
  const pickupItems = [{ id: "pickup-1", code: "7777", done: false }];
  const { find, window } = await load(t, { shared: true, pickupItems });
  const refresh = find("header > #refresh");
  window.fetch = async () => Response.json({ message: "链接已失效" }, { status: 401 });
  window.dispatchEvent(new window.Event("hashchange"));
  await tick();
  assert.equal(find("#pickup-heading").hidden, true);
  assert.equal(find("#pickups").hidden, true);
  assert.equal(find("#packages li"), null);
  assert.equal(find("#heading").textContent, "今日");
  assert.equal(find("header #refresh"), refresh);
  assert.equal(find("#arc").getAttribute("stroke-dasharray"), "0 107");
});

test("an incomplete bookmark never requests data", async t => {
  const { find, requests } = await load(t, { fragment: "" });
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

test("watch hides empty todo sections and does not move tasks after a failed or unauthorized check", async t => {
  const failed = await load(t, { allowComplete: true, fail: true });
  failed.find("#today button").click();
  await tick();
  assert.equal(failed.find("#today li .label").textContent, "顺延");
  assert.equal(failed.find("#today li").classList.contains("done"), false);
  assert.deepEqual([...failed.find("#done-list").querySelectorAll(".label")].map(el => el.textContent), ["完成"]);

  const single = await load(t, { allowComplete: true, today: [{ id: "single", title: "顺延任务", since: "2026-12-29" }] });
  assert.equal(single.find("#done-section").hidden, true);
  single.find("#today button").click();
  await tick();
  assert.equal(single.find("#active-todos").hidden, true);
  assert.equal(single.find("#today li"), null);
  assert.equal(single.find("#done-section").hidden, false);
  assert.equal(single.find("#done-list .label").textContent, "顺延任务");
  assert.equal(single.find("#done-count").textContent, "1");

  single.window.fetch = async () => Response.json({ message: "链接已失效" }, { status: 401 });
  single.window.dispatchEvent(new single.window.Event("hashchange"));
  await tick();
  assert.equal(single.find("#active-todos").hidden, true);
  assert.equal(single.find("#done-section").hidden, true);
  assert.equal(single.find("li"), null);

  const empty = await load(t, { today: [], persistentItems: [] });
  assert.equal(empty.find("#active-todos").hidden, true);
  assert.equal(empty.find("#done-section").hidden, true);
  assert.equal(empty.find("#empty").hidden, false);
});
