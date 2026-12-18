// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import "./routerTestSetup.js";
import { createApp, nextTick } from "vue";
import AiChatView from "../src/components/AiChatView.vue";

vi.mock("../src/api/client.js", () => ({
  getAiChatModels: async () => ({ providers: [] }),
  getAiChatConversations: async () => ({ items: [] })
}));

let app;
const query = selector => document.querySelector(selector);

async function mountChat() {
  const media = { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  window.matchMedia.mockReturnValueOnce(media);
  app = createApp(AiChatView, { sessionToken: "test-token" });
  app.mount(document.body.appendChild(document.createElement("div")));
  await nextTick();
  const trigger = query(".ai-chat-history-trigger");
  trigger.focus();
  trigger.click();
  await nextTick();
  return { media, trigger, history: query(".ai-chat-history"), close: query(".ai-chat-history-close") };
}

async function press(key, shiftKey = false) {
  document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));
  await nextTick();
}

afterEach(() => {
  app?.unmount();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("AI 历史抽屉", () => {
  it("打开后焦点在抽屉内循环，搜索时先清空再关闭并归还焦点", async () => {
    const { history, trigger, close } = await mountChat();
    expect(query(".ai-chat-history-layer").contains(history)).toBe(true);
    expect(history.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(close);
    const search = history.querySelector("input");
    // jsdom 不计算布局，模拟两个可见控件。
    for (const el of [close, search]) vi.spyOn(el, "getClientRects").mockReturnValue([{}]);
    await press("Tab", true);
    expect(document.activeElement).toBe(search);
    await press("Tab");
    expect(document.activeElement).toBe(close);

    search.focus();
    search.value = "历史";
    search.dispatchEvent(new Event("input"));
    await press("Escape");
    expect(search.value).toBe("");
    expect(document.activeElement).toBe(search);
    await press("Escape");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    expect(query(".ai-chat-history-backdrop")).toBeNull();
  });

  it("切换到桌面后历史栏恢复常驻，主区可操作", async () => {
    const { media, history } = await mountChat();
    const change = media.addEventListener.mock.calls[0][1];
    change({ matches: false });
    await nextTick();
    expect(history.parentElement).toBe(query(".ai-chat-view"));
    expect(history.hasAttribute("inert")).toBe(false);
    expect(history.hasAttribute("aria-modal")).toBe(false);
    expect(query(".ai-chat-main").hasAttribute("inert")).toBe(false);
    expect(query(".ai-chat-history-backdrop")).toBeNull();
  });
});
