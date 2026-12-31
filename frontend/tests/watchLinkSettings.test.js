// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import "./routerTestSetup.js";
import { createApp, nextTick } from "vue";
import WatchTodoSettings from "../src/components/WatchTodoSettings.vue";

const token = "a".repeat(43);
const expectedUrl = window.location.origin + "/api/watch/#t=" + token;
const current = {
  workspaceId: 12, expiresAt: Date.now() + 3600000, shared: true,
  state: "active", allowComplete: false, canReveal: true
};
const query = selector => document.querySelector(selector);
const button = name => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === name);
const respond = (body, status = 200) => Response.json(body, { status });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
let app;

async function mount(settings = current) {
  const request = vi.fn().mockResolvedValueOnce(respond(settings));
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  app = createApp(WatchTodoSettings, { sessionToken: "main-session" });
  const component = app.mount(document.createElement("div"));
  await component.open();
  return { request, writeText, component };
}

afterEach(() => {
  app.unmount();
  vi.unstubAllGlobals();
});

it("copies the existing link on demand without exposing it, then clears a viewed link on close", async () => {
  const { request, writeText, component } = await mount();
  expect(query(".watch-settings[open]").parentNode).toBe(document.body);
  expect(query("textarea")).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
  request.mockResolvedValueOnce(respond({ token }));
  button("复制链接").click();
  await flush();
  const [path, options] = request.mock.lastCall;
  expect(path.endsWith("/api/watch/link/reveal")).toBe(true);
  expect(options).toMatchObject({ method: "POST", cache: "no-store", headers: { Authorization: "Bearer main-session" } });
  expect(JSON.parse(options.body)).toEqual({ workspaceId: current.workspaceId, expiresAt: current.expiresAt });
  expect(writeText).toHaveBeenCalledWith(expectedUrl);
  expect(query("textarea")).toBeNull();
  expect(button("已复制")).toBeDefined();
  request.mockResolvedValueOnce(respond({ token }));
  button("查看链接").click();
  await flush();
  expect(query("textarea").value).toBe(expectedUrl);
  query(".watch-settings .icon").click();
  await nextTick();
  expect(query("textarea")).toBeNull();
  request.mockResolvedValueOnce(respond(current));
  await component.open();
  expect(query("textarea")).toBeNull();
  expect(request).toHaveBeenCalledTimes(4);
});

it("rechecks a legacy bookmark without issuing a new one, and offers manual copy on clipboard failure", async () => {
  const { request, writeText } = await mount({ ...current, canReveal: false });
  expect(button("复制链接")).toBeUndefined();
  request.mockResolvedValueOnce(respond(current));
  button("重新检查").click();
  await flush();
  expect(request.mock.calls.map(([, options]) => options.method)).toEqual(["GET", "GET"]);
  request.mockResolvedValueOnce(respond({ token }));
  writeText.mockRejectedValueOnce(new Error("denied"));
  button("复制链接").click();
  await flush();
  expect(query(".notice[open]").textContent).toContain("手动复制");
  button("知道了").click();
  const address = query("textarea");
  expect(address.value).toBe(expectedUrl);
  address.click();
  expect(address.selectionEnd - address.selectionStart).toBe(expectedUrl.length);
  button("隐藏链接").click();
  await nextTick();
  expect(query("textarea")).toBeNull();
});

it("confirms pickup visibility on existing bookmarks, preserving the original link and permissions", async () => {
  const { request } = await mount({ ...current, includePickups: false });
  const checkbox = [...document.querySelectorAll("label")].find(el => el.textContent.includes("显示取件码")).querySelector("input");
  checkbox.click();
  await nextTick();
  expect(checkbox.checked).toBe(false);
  expect(request).toHaveBeenCalledTimes(1);
  request.mockResolvedValueOnce(new Response(null, { status: 204 }));
  button("确认开启").click();
  await flush();
  const [path, options] = request.mock.lastCall;
  expect(path.endsWith("/api/watch/link/pickups")).toBe(true);
  expect(JSON.parse(options.body)).toEqual({ workspaceId: 12, expiresAt: current.expiresAt, enabled: true });
  expect(checkbox.checked).toBe(true);
  request.mockResolvedValueOnce(respond({ message: "请重试" }, 503));
  checkbox.click();
  await flush();
  expect(checkbox.checked).toBe(true);
  expect(query(".notice[open]").textContent).toContain("请重试");
  button("知道了").click();
  request.mockResolvedValueOnce(new Response(null, { status: 204 }));
  checkbox.click();
  await flush();
  expect(checkbox.checked).toBe(false);
});

it("does not copy a stale link after revocation or when the dialog closes during retrieval", async () => {
  const { request, writeText } = await mount();
  request.mockResolvedValueOnce(respond({ message: "链接状态已变化" }, 409));
  button("复制链接").click();
  await flush();
  expect(query(".notice[open]").textContent).toContain("链接状态已变化");
  button("知道了").click();
  let finish;
  request.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  button("复制链接").click();
  query(".watch-settings .icon").click();
  finish(respond({ token }));
  await flush();
  expect(writeText).not.toHaveBeenCalled();
  expect(query("textarea, dialog[open]")).toBeNull();
});
