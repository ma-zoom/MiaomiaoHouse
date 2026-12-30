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
  it("摘要默认可读，精简只影响最新消息，保留速读和直达原文入口", async () => {
    const lead = article(10);
    lead.links[0].summary = "河道进入封冻期，水文站实行全天值守。";
    const story = article(11);
    story.links[0].summary = "大桥正式通车，跨江通行时间缩短。";
    getDailyNews.mockResolvedValueOnce({ ...sample, leads: [lead], latest: [story, article(12)] });
    await mount();
    expect(host.querySelector(".daily-lead .daily-excerpt").textContent).toContain(lead.links[0].summary);
    expect(host.querySelector(".daily-story .daily-headline").href).toBe(story.links[0].url);
    expect(host.querySelectorAll(".daily-story .daily-excerpt")).toHaveLength(1);
    expect(host.querySelectorAll(".daily-story .daily-read")).toHaveLength(1);
    await click(".daily-density button:last-child");
    expect(host.querySelector(".daily-story .daily-excerpt")).toBeNull();
    expect(host.querySelector(".daily-lead .daily-excerpt")).not.toBeNull();
    await click(".daily-story .daily-read");
    expect(host.querySelector("dialog.daily-digest[open] p").textContent).toBe(story.links[0].summary);
    await click(".daily-digest header button");
    expect(host.querySelector(".daily-digest").open).toBe(false);
    await click(".daily-density button:first-child");
    expect(host.querySelector(".daily-story .daily-excerpt").textContent).toContain(story.links[0].summary);
  });

  it("速读合并相同导语，区分不同报道，保留每家原文且不执行 HTML", async () => {
    const first = article(1);
    const second = article(2);
    for (const lead of [first, second]) {
      const summary = "当日上午，<b>新场馆</b>对公众开放。";
      lead.links[0].summary = summary;
      lead.links.push({ publisher: "央视网", url: "https://news.cctv.com/1", publishedAt: now,
        summary: first === lead ? summary : "本周六起，市民可提前在网上预约入场时段。" });
    }
    getDailyNews.mockResolvedValueOnce({ ...sample, leads: [first, second] });
    await mount();
    await click(".daily-lead .daily-read");
    const dialog = host.querySelector(".daily-digest");
    expect(dialog.querySelectorAll("p")).toHaveLength(1);
    expect(dialog.querySelector("p b")).toBeNull();
    expect(Array.from(dialog.querySelectorAll("a"), (a) => a.href)).toEqual(first.links.map((l) => l.url));
    const close = dialog.querySelector("button");
    const last = dialog.querySelector("a:last-child");
    close.focus();
    close.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Tab", shiftKey: true }));
    expect(document.activeElement).toBe(last);
    last.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Tab" }));
    expect(document.activeElement).toBe(close);
    await click(".daily-digest header button");
    await click(".daily-lead:nth-child(2) .daily-read");
    expect(Array.from(dialog.querySelectorAll("p"), (p) => p.textContent)).toEqual(second.links.map((l) => l.summary));
    expect(getDailyNews).toHaveBeenCalledTimes(1);
  });

  it("榜单按平台显示各自的摘要、分类与相对热度", async () => {
    await mount();
    getDailyNews.mockResolvedValueOnce({ source: "toutiao", updatedAt: now, items: [
      { title: "头条第一", url: "https://www.toutiao.com/1", rank: 1, score: 200, topic: "科技" },
      { title: "头条第二", url: "https://www.toutiao.com/2", rank: 2, score: 100 }
    ] });
    await click(".daily-toolbar nav button:nth-child(2)");
    expect(host.querySelector(".board-topic").textContent).toBe("科技");
    expect(host.querySelector("li:nth-child(2) .board-meter i").style.width).toBe("50%");
    getDailyNews.mockResolvedValueOnce({ source: "baidu", updatedAt: now, items: [
      { title: "话题", url: "https://www.baidu.com/", rank: 1, summary: "平台话题的详情。" }
    ] });
    await click(".daily-platforms button:nth-child(2)");
    expect(host.querySelector(".board-summary").textContent).toBe("平台话题的详情。");
  });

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
