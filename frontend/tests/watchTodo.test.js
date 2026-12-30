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

async function load(t, { allowComplete = false, shared = false, fragment = "#t=" + token, fail = false,
  today = items, persistentItems = [{ title: "长期保留" }] } = {}) {
  const { window } = new JSDOM(read("index.html"), {
    url: "https://example.com/api/watch/" + fragment, runScripts: "outside-only"
  });
  t.after(() => window.close());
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
    return Response.json({ date: "2026-12-30", shared, allowComplete, items: today, persistentItems });
  };
  window.eval(read("watch.js"));
  await tick();
  return { find, requests };
}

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
