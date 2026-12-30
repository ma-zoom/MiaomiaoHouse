import { afterEach, describe, expect, it, vi } from "vitest";
import "./routerTestSetup.js";
import { createApp, nextTick } from "vue";
import DailyNewsView from "../src/components/DailyNewsView.vue";
import { getDailyNews, getAiNewsRss, refreshAiNewsRss } from "../src/api/client.js";
import { clearAppToasts, useAppToasts } from "../src/utils/appToast.js";
import { heatScore, newsTime } from "../src/utils/dailyNews.js";

vi.mock("../src/api/client.js", () => ({
  getDailyNews: vi.fn(), getAiNewsRss: vi.fn(), refreshAiNewsRss: vi.fn()
}));

const now = Date.parse("2026-12-30T01:09:00Z");
const aiSample = `<rss xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
  <item><title>2026-12-30</title><content:encoded><![CDATA[
    <h2>模型发布</h2><h3>早报示例 <code>#1</code></h3><p>示例内容</p>
    <p><img src="https://example.org/sample.png"></p>
  ]]></content:encoded></item>
</channel></rss>`;
const article = (id) => ({
  title: "资讯 " + id,
  links: [{ publisher: "中新网", url: "https://www.chinanews.com.cn/" + id, publishedAt: now }]
});
const sample = {
  day: "2026-12-30", today: "2026-12-30",
  leads: [article(0)], latest: Array.from({ length: 27 }, (_, i) => article(i + 1)),
  sources: [{ updatedAt: now, stale: false }]
};

let app, host;
async function flush() {
  await Promise.resolve();
  await nextTick();
}
async function mount(width = 390) {
  vi.setSystemTime(now);
  vi.stubGlobal("ResizeObserver", class {
    constructor(resize) { this.resize = resize; }
    observe() { this.resize([{ contentRect: { width } }]); }
    disconnect() {}
  });
  getDailyNews.mockImplementation(async (_, key) => key === "headlines" ? sample : {
    updatedAt: now, source: key, stale: false,
    items: [{ title: key, rank: 1, score: 30000, url: "https://example.org/" }]
  });
  getAiNewsRss.mockResolvedValue(aiSample);
  host = document.body.appendChild(document.createElement("div"));
  app = createApp(DailyNewsView, { sessionToken: "fixture", storageScope: "fixture" });
  app.mount(host);
  await flush();
  await flush();
}
async function click(selector) {
  host.querySelector(selector).click();
  await flush();
  await flush();
}

afterEach(() => {
  app?.unmount();
  host?.remove();
  app = null;
  clearAppToasts();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("每日资讯", () => {
  it("默认要闻、20 条一批，切换榜单后保留列表，早报仅首次进入加载", async () => {
    await mount();
    expect(getDailyNews).toHaveBeenCalledTimes(1);
    expect(host.querySelectorAll(".daily-story")).toHaveLength(20);
    expect(host.querySelector(".daily-heading h2").textContent).toBe("要闻精选");
    await click(".daily-paging button");
    expect(host.querySelectorAll(".daily-story")).toHaveLength(27);
    await click(".daily-toolbar nav button:nth-child(2)");
    await click(".daily-platforms button:nth-child(2)");
    expect(host.querySelector(".daily-platforms [aria-pressed=true]").textContent).toBe("百度热搜");
    expect(host.querySelector(".daily-ranks").textContent).toContain("指数 3 万");
    expect(getAiNewsRss).not.toHaveBeenCalled();
    await click(".daily-toolbar nav button:nth-child(3)");
    await click(".daily-toolbar nav button");
    expect(host.querySelectorAll(".daily-story")).toHaveLength(27);
    await click(".daily-toolbar nav button:nth-child(3)");
    expect(getAiNewsRss).toHaveBeenCalledTimes(1);
  });

  it("宽屏预览复用头条缓存，点击全部按钮加载另两榜", async () => {
    await mount(1024);
    expect(host.querySelector("aside .daily-board li").textContent).toContain("toutiao");
    await click("aside .daily-action");
    expect(getDailyNews.mock.calls.map(([, key]) => key)).toEqual(["headlines", "toutiao", "baidu", "paper"]);
    expect(host.querySelectorAll(".daily-columns li")).toHaveLength(3);
    expect(host.querySelector(".daily-platforms")).toBeNull();
  });

  it("刷新失败保留旧数据并使用全局提示，重试后恢复", async () => {
    await mount();
    getDailyNews.mockRejectedValueOnce(new Error("断网"));
    await click(".daily-refresh");
    expect(host.querySelector(".daily-time").textContent).toContain("上次");
    expect(host.querySelectorAll(".daily-story")).toHaveLength(20);
    const { toasts } = useAppToasts();
    expect(toasts).toHaveLength(1);
    await toasts[0].onAction();
    expect(toasts).toHaveLength(0);
    expect(host.querySelector(".daily-time").textContent).toContain("更新");
  });

  it("部分数据过期时明确指出来源和上次成功时间，不覆盖正常频道", async () => {
    await mount();
    getDailyNews.mockResolvedValueOnce({
      ...sample,
      sources: [
        { source: "cctv", stale: true, updatedAt: now - 3600000 },
        { source: "main", stale: false, updatedAt: now }
      ]
    });
    await click(".daily-refresh");
    expect(host.querySelector(".daily-time").textContent).toBe("部分更新");
    expect(useAppToasts().toasts[0].message).toContain("央视网（上次 08:09）");
    expect(host.querySelectorAll(".daily-story")).toHaveLength(20);
  });

  it("热度按万显示，跨日稿保留上海日期", () => {
    expect(heatScore(123456)).toBe("12.3 万");
    expect(heatScore(1234)).toBe("1234");
    expect(newsTime(now, "2026-12-30")).toBe("09:09");
    expect(newsTime(now, "2026-12-31")).toBe("12-30 09:09");
  });

  it.each(["<rss><channel/></rss>", "<rss><broken>", aiSample.replace("<code>#1</code>", "")])(
    "早报刷新拿到不可用内容时保留正文并显示错误 %#", async (body) => {
      await mount();
      await click(".daily-toolbar nav button:nth-child(3)");
      const card = host.querySelector("#news-1");
      expect(card.textContent).toContain("示例内容");
      refreshAiNewsRss.mockResolvedValueOnce(body);
      await click(".ai-news-refresh");
      expect(host.querySelector("#news-1")).toBe(card);
      expect(useAppToasts().toasts.map((item) => item.type)).toEqual(["error"]);
      refreshAiNewsRss.mockResolvedValueOnce(aiSample.replace("示例内容", "刷新内容"));
      await click(".ai-news-refresh");
      expect(host.querySelector("#news-1").textContent).toContain("刷新内容");
      expect(useAppToasts().toasts.map((item) => item.type)).toEqual(["success"]);
    }
  );

  it("早报大图使用原生模态框，关闭后移除预览并保留缩略图", async () => {
    await mount();
    await click(".daily-toolbar nav button:nth-child(3)");
    await click(".ai-news-image-button");
    const modal = document.body.querySelector("dialog.ai-news-lightbox[open]");
    expect(modal.querySelector("img").src).toBe("https://example.org/sample.png");
    modal.close();
    modal.dispatchEvent(new Event("close"));
    await flush();
    expect(document.body.querySelector(".ai-news-lightbox")).toBeNull();
    expect(host.querySelector(".ai-news-image-button")).not.toBeNull();
  });

  it("慢请求在切换栏目后失败，不在新的栏目弹出旧错误", async () => {
    await mount();
    let rejectPending;
    getDailyNews.mockImplementationOnce(() => new Promise((resolve, reject) => { rejectPending = reject; }));
    await click(".daily-refresh");
    await click(".daily-toolbar nav button:nth-child(3)");
    rejectPending(new Error("网络超时"));
    await flush();
    expect(useAppToasts().toasts).toHaveLength(0);
    expect(host.querySelector("#news-1").textContent).toContain("示例内容");
  });
});
