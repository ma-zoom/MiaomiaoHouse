import { describe, it, expect, vi, afterEach } from "vitest";
import { createDailyNewsService } from "../src/dailyNewsService.js";

const start = Date.parse("2026-12-30T15:00:00+08:00");
const xml = (title, id, hour = 14) => `<item><title><![CDATA[${title}]]></title>
  <link>http://www.chinanews.com.cn/${id}</link><pubDate>Wed, 30 Dec 2026 ${hour}:00:00 +0800</pubDate></item>`;
const cctv = (list) => "news(" + JSON.stringify({ data: { list } }) + ");";
const story = { title: "同题新闻", url: "https://news.cctv.com/article", focus_date: "2026-12-30 12:00:00" };
const response = (body) => ({ ok: true, text: async () => body });
function harness() {
  let time = start;
  const mock = {
    "importnews.xml": xml("同题新闻", 1) + xml("第二条", 2, 13),
    "society.xml": xml("同题新闻", 1) + xml("普通消息", 3, 10),
    "scroll-news.xml": xml("法治在线丨普通消息", 4, 11),
    "news_1.jsonp": cctv([story]),
    "toutiao_pc": JSON.stringify({ fixed_top_data: [{}], data: [
      { Title: "话题", HotValue: "48500", Url: "https://www.toutiao.com/trending/1?log_pb=123&topic_id=1" }
    ] }),
    "realtime": '<!--s-data:{"data":{"cards":[{"component":"rankList","content":[{"isTop":true},{"word":"词条","hotScore":"163","url":"https://www.baidu.com/s?wd=abc"}]}]}}-->',
    "rightSidebar": JSON.stringify({ data: { hotNews: [
      { name: "昨天的热门稿", contId: 123, pubTimeLong: start - 86400000 }
    ] } })
  };
  const fetchImpl = vi.fn(async (url) => response(mock[Object.keys(mock).find((key) => url.endsWith(key))]));
  return {
    mock, fetchImpl,
    advance: (ms) => { time += ms; },
    ...createDailyNewsService({ fetchImpl, now: () => time })
  };
}

afterEach(() => vi.restoreAllMocks());

describe("每日资讯", () => {
  it("同题不同媒体保留各自的导语，同链接可从其他频道补齐摘要", async () => {
    const { mock, getHeadlines } = harness();
    const lead = "今日一号线正式开通，沿线新增六座车站。";
    const brief = "首班车于上午七点发出，全程用时约四十分钟。";
    const withLead = (text) => xml("同题新闻", 1).replace("</item>", "<description>" + text + "</description></item>");
    mock["society.xml"] = withLead("<![CDATA[<p>中新网北京12月30日电 (记者 张三) " + lead + "</p>]]>");
    mock["news_1.jsonp"] = cctv([{ ...story, brief: "&lt;p&gt;" + brief + "&lt;/p&gt;<script>hide()</script>" }]);
    const { leads } = await getHeadlines();
    expect(leads[0].links.map((link) => link.summary)).toEqual([lead, brief]);
    expect(leads[1].links[0]).not.toHaveProperty("summary");
  });

  it("省去重复标题和署名，超长导语保留截断标记", async () => {
    const { mock, getHeadlines } = harness();
    const title = "市区首条跨江线路今天正式开通";
    mock["society.xml"] = xml("其他新闻", 9, 10);
    mock["importnews.xml"] = [title + "。", "作者 张一 李二 王三 孙四", "文".repeat(500)].map((text, id) =>
      xml(title + id, id + 51).replace("</item>", "<description>" + text + "</description></item>")
    ).join("");
    const { leads } = await getHeadlines();
    expect(leads.map((item) => item.links[0].summary)).toEqual([undefined, undefined, "文".repeat(360) + "…"]);
  });

  it("热榜摘要及栏目取自各平台，未知分类不推测", async () => {
    const { mock, getBoard } = harness();
    const desc = "新区公园向公众开放，周末延长开放时间。";
    mock.realtime = mock.realtime.replace('"hotScore"', '"desc":"<b>' + desc + '</b>","hotScore"');
    mock.toutiao_pc = mock.toutiao_pc.replace('"Title"', '"InterestCategory":["technology"],"Title"');
    mock.rightSidebar = mock.rightSidebar.replace('"name"', '"nodeInfo":{"name":"城市漫步"},"name"');
    expect((await getBoard("baidu")).items[0].summary).toBe(desc);
    expect((await getBoard("toutiao")).items[0].topic).toBe("科技");
    expect((await getBoard("paper")).items[0].topic).toBe("城市漫步");
  });

  it("保留两家原文、去重、要闻补位，最新区不重复展示，日期按北京时间", async () => {
    const { getHeadlines } = harness();
    const data = await getHeadlines();
    expect(data.day).toBe("2026-12-30");
    expect(data.leads.map((x) => x.title)).toEqual(["同题新闻", "第二条"]);
    expect(data.leads[0].links).toEqual([
      { publisher: "中新网", publishedAt: start - 3600000, url: "https://www.chinanews.com.cn/1" },
      { publisher: "央视网", publishedAt: start - 10800000, url: story.url }
    ]);
    expect(data.latest).toHaveLength(1);
    expect(data.latest[0].links[0].publishedAt).toBe(start - 4 * 3600000);
  });

  it("三榜保留顺序与各自的数据，过滤置顶和跟踪参数，拒绝未知来源", async () => {
    const { getBoard, fetchImpl } = harness();
    await expect(getBoard("constructor")).rejects.toMatchObject({ status: 404 });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect((await getBoard("toutiao")).items).toEqual([
      { rank: 1, title: "话题", score: 48500, url: "https://www.toutiao.com/trending/1?topic_id=1" }
    ]);
    expect((await getBoard("baidu")).items).toEqual([
      { rank: 1, title: "词条", score: 163, url: "https://www.baidu.com/s?wd=abc" }
    ]);
    expect((await getBoard("paper")).items[0]).toMatchObject({
      rank: 1, url: "https://www.thepaper.cn/newsDetail_forward_123", publishedAt: start - 86400000
    });
  });

  it("合并并发请求，热榜 15 分钟、新闻 30 分钟缓存，手动刷新有短暂冷却", async () => {
    const { getBoard, getHeadlines, fetchImpl, advance } = harness();
    const read = () => Promise.all([getHeadlines(), getBoard("toutiao")]);
    await Promise.all([read(), read(), read()]);
    await getBoard("toutiao", true);
    expect(fetchImpl).toHaveBeenCalledTimes(5);
    advance(15 * 60000);
    await read();
    expect(fetchImpl).toHaveBeenCalledTimes(6);
    advance(15 * 60000);
    await read();
    expect(fetchImpl).toHaveBeenCalledTimes(11);
    advance(31000);
    await getBoard("toutiao", true);
    expect(fetchImpl).toHaveBeenCalledTimes(12);
  });

  it("解析失败、空榜、过期数据和非法链接都不能覆盖成功快照，冷却后恢复", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getBoard, getHeadlines, fetchImpl, mock, advance } = harness();
    const first = await getHeadlines();
    const firstBoard = await getBoard("baidu");
    advance(30 * 60000);
    mock["importnews.xml"] = xml("过期", 5).replace("2026", "2016");
    mock["society.xml"] = xml("错误", 6).replace("www.chinanews.com.cn", "chinanews.com.cn.invalid");
    mock["news_1.jsonp"] = "not news({})";
    mock.realtime = "<html>验证页</html>";
    mock.toutiao_pc = '{"data":[]}';
    const next = await getHeadlines();
    expect(next.sources.map((source) => source.stale)).toEqual([true, true, false, true]);
    expect(next.leads).toEqual(first.leads);
    expect(await getBoard("baidu")).toEqual({ ...firstBoard, stale: true });
    expect(await getBoard("toutiao")).toMatchObject({ items: [], stale: true, updatedAt: null });
    const count = fetchImpl.mock.calls.length;
    await getHeadlines();
    expect(fetchImpl).toHaveBeenCalledTimes(count);
    advance(60000);
    mock["news_1.jsonp"] = cctv([story]);
    expect((await getHeadlines()).sources.at(-1).stale).toBe(false);
  });

  it("跨日无稿时标记实际日期，有当天稿时不混入昨日新闻", async () => {
    const { getHeadlines, mock, advance } = harness();
    advance(10 * 3600000);
    expect(await getHeadlines()).toMatchObject({ day: "2026-12-30", today: "2026-12-31" });
    advance(30 * 60000);
    mock["news_1.jsonp"] = cctv([{ ...story, focus_date: "2026-12-31 00:15:00" }]);
    const result = await getHeadlines();
    expect(result.day).toBe("2026-12-31");
    expect(result.leads).toHaveLength(0);
    expect(result.latest).toHaveLength(1);
    expect(result.latest[0].links).toHaveLength(1);
  });

  it("主动刷新超时后只等待失败冷却，普通请求可以在原缓存期内恢复", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getBoard, advance, fetchImpl } = harness();
    const first = await getBoard("toutiao");
    advance(31000);
    fetchImpl.mockRejectedValueOnce(new DOMException("请求超时", "TimeoutError"));
    expect(await getBoard("toutiao", true)).toEqual({ ...first, stale: true });
    advance(59000);
    expect((await getBoard("toutiao")).stale).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    advance(1000);
    const recovered = await getBoard("toutiao");
    expect(recovered.stale).toBe(false);
    expect(recovered.updatedAt).toBe(start + 91000);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
});
