const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const dateInChina = (timestamp) => new Date(timestamp + 8 * 60 * MINUTE).toISOString().slice(0, 10);

const feeds = {
  main: "https://www.chinanews.com.cn/rss/importnews.xml",
  society: "https://www.chinanews.com.cn/rss/society.xml",
  flash: "https://www.chinanews.com.cn/rss/scroll-news.xml",
  cctv: "https://news.cctv.com/2019/07/gaiban/cmsdatainterface/page/news_1.jsonp"
};
const boards = {
  toutiao: "https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc",
  baidu: "https://top.baidu.com/board?tab=realtime",
  paper: "https://cache.thepaper.cn/contentapi/wwwIndex/rightSidebar"
};
const topics = {
  finance: "财经", military: "军事", taiwan: "台湾", international: "国际", entertainment: "娱乐",
  sports: "体育", education: "教育", technology: "科技", health: "健康", car: "汽车", society: "社会"
};

const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function titleOf(value) {
  if (typeof value !== "string") return "";
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (_, name) => name === "#39" ? "'" : entities[name])
    .replace(/\s+/g, " ").trim();
}

// 只取源站提供的导语。部分 RSS 的 description 只有电头、署名或标题。
function summaryOf(value, title) {
  if (typeof value !== "string") return "";
  const text = titleOf(value.slice(0, 3000).replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/p>/gi, " "))
    .replace(/^中新[网社][^，。！？\s]{0,12}\d{1,2}月\d{1,2}日电\s*(?:[（(][^()（）]{1,32}[）)]\s*)?/, "")
    .replace(/^题[：:]\s*/, "");
  const comparable = (s) => s.replace(/[\p{P}\s]/gu, "");
  if (text.length < 12 || comparable(title).includes(comparable(text)) ||
    /^(?:本报记者|作者[：: ]|文\/|图\/)[^，。！？]{1,32}$/.test(text)) return "";
  const chars = Array.from(text);
  return chars.length > 360 ? chars.slice(0, 360).join("") + "…" : text;
}

function articleUrl(value, domain) {
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) return "";
    if (url.hostname !== domain && !url.hostname.endsWith("." + domain)) return "";
    url.protocol = "https:";
    url.hash = "";
    // 头条的 log_pb 含每次请求的曝光标识，不参与正文定位。
    if (domain === "toutiao.com") url.searchParams.delete("log_pb");
    return url.href;
  } catch {
    return "";
  }
}

function parseArticles(source, text) {
  if (source === "cctv") {
    // 只解析 JSONP 参数，不执行网页脚本。央视的时间没有时区，按北京时间处理。
    const raw = text.trim().match(/^news\s*\(([\s\S]*)\)\s*;?$/)?.[1];
    return JSON.parse(raw).data.list.map((item) => ({
      title: titleOf(item.title),
      summary: summaryOf(item.brief, titleOf(item.title)),
      url: articleUrl(item.url, "cctv.com"),
      publishedAt: Date.parse(String(item.focus_date).replace(" ", "T") + "+08:00")
    }));
  }
  return Array.from(text.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi), ([, item]) => {
    const title = titleOf(item.match(/<title>([\s\S]*?)<\/title>/i)?.[1]);
    return {
      title,
      summary: summaryOf(item.match(/<description>([\s\S]*?)<\/description>/i)?.[1], title),
      url: articleUrl(titleOf(item.match(/<link>([\s\S]*?)<\/link>/i)?.[1]), "chinanews.com.cn"),
      publishedAt: Date.parse(item.match(/<pubDate>([^<]*)<\/pubDate>/i)?.[1])
    };
  });
}

function parseBoard(source, text) {
  if (source === "paper") {
    return JSON.parse(text).data.hotNews.map((item, index) => ({
      rank: index + 1,
      title: titleOf(item.name),
      topic: titleOf(item.nodeInfo?.name).slice(0, 20),
      url: /^\d+$/.test(item.contId) ? "https://www.thepaper.cn/newsDetail_forward_" + item.contId : "",
      publishedAt: Number(item.pubTimeLong)
    }));
  }
  const items = source === "toutiao" ? JSON.parse(text).data
    : JSON.parse(text.match(/<!--s-data:([\s\S]*?)-->/)?.[1]).data.cards
      .find((card) => card.component === "rankList").content.filter((item) => !item.isTop);
  return items.map((item, index) => {
    const score = Number(source === "toutiao" ? item.HotValue : item.hotScore);
    const title = titleOf(source === "toutiao" ? item.Title : item.word);
    const summary = source === "baidu" && summaryOf(item.desc, title);
    const category = item.InterestCategory?.[0];
    return {
      rank: index + 1,
      title,
      ...(summary && { summary }),
      ...(source === "toutiao" && Object.hasOwn(topics, category) && { topic: topics[category] }),
      url: source === "toutiao" ? articleUrl(item.Url, "toutiao.com") : articleUrl(item.url, "baidu.com"),
      score: Number.isFinite(score) && score > 0 ? score : null
    };
  });
}

// 只合并相同链接或同日同题稿件。多家刊载时保留每家最新的一条原文。
function groupArticles(snapshots, now) {
  const articles = new Map();
  for (const { source, items } of snapshots) {
    for (const item of items) {
      const previous = articles.get(item.url);
      if (!previous || previous.publishedAt < item.publishedAt) {
        articles.set(item.url, {
          ...item, summary: item.summary || previous?.summary, publisher: source === "cctv" ? "央视网" : "中新网",
          featured: source === "main" || Boolean(previous?.featured)
        });
      } else {
        previous.summary ||= item.summary;
        if (source === "main") previous.featured = true;
      }
    }
  }

  const today = dateInChina(now);
  const sorted = [...articles.values()].sort((a, b) => b.publishedAt - a.publishedAt);
  const day = sorted.length ? dateInChina(sorted[0].publishedAt) : today;
  const groups = new Map();
  for (const article of sorted) {
    if (dateInChina(article.publishedAt) !== day) continue;
    const key = article.title.replace(/^法治在线[丨|]\s*/, "");
    if (!groups.has(key)) groups.set(key, { title: article.title, links: [], featured: false });
    const group = groups.get(key);
    group.featured ||= article.featured;
    if (!group.links.some((link) => link.publisher === article.publisher)) {
      const { publisher, url, publishedAt, summary } = article;
      group.links.push({ publisher, url, publishedAt, ...(summary && { summary }) });
    }
  }

  const all = [...groups.values()];
  const leads = all.filter((group) => group.links.length > 1).slice(0, 3);
  for (const group of all) {
    if (leads.length >= 3) break;
    if (group.featured && !leads.includes(group)) leads.push(group);
  }
  return { day, today, leads, latest: all.filter((group) => !leads.includes(group)) };
}

export function createDailyNewsService({ fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  // 每个上游只保留一份成功快照与一个在途请求，所有登录用户共用。
  const cache = new Map();
  async function readSource(source, force) {
    const isBoard = Object.hasOwn(boards, source);
    const url = isBoard ? boards[source] : feeds[source];
    const entry = cache.get(source) ?? { snapshot: { source, items: [], updatedAt: null, stale: true } };
    cache.set(source, entry);
    if (entry.pending) return entry.pending;
    const { snapshot } = entry;
    const time = now();
    const reachedMidnight = !isBoard && dateInChina(time) !== dateInChina(snapshot.updatedAt || 0);
    const ttl = force || reachedMidnight ? 30_000 : (isBoard ? 15 : 30) * MINUTE;
    if (time < entry.retryAfter || (!snapshot.stale && time - snapshot.updatedAt < ttl)) {
      return snapshot;
    }

    async function refresh() {
      try {
        const response = await fetchImpl(url, {
          headers: { "User-Agent": "Ma-Light-App/0.1" },
          signal: AbortSignal.timeout(8000)
        });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const body = await response.text();
        const parsed = isBoard ? parseBoard(source, body) : parseArticles(source, body);
        const updatedAt = now();
        const items = parsed.filter((item) => item.title && item.url && (item.publishedAt === undefined ||
          (item.publishedAt > 0 && item.publishedAt <= updatedAt + 5 * MINUTE &&
            dateInChina(item.publishedAt) <= dateInChina(updatedAt))));
        if (!items.length || ((!isBoard || source === "paper") &&
          !items.some((item) => item.publishedAt >= updatedAt - 2 * DAY))) {
          throw new Error("没有有效的近期内容");
        }
        entry.snapshot = { source, updatedAt, items, stale: false };
        entry.retryAfter = 0;
      } catch (error) {
        entry.snapshot = { ...snapshot, stale: true };
        entry.retryAfter = now() + MINUTE;
        console.warn("资讯源更新失败", source, error.message);
      }
      return entry.snapshot;
    }
    entry.pending = refresh().finally(() => { entry.pending = null; });
    return entry.pending;
  }

  return {
    async getHeadlines(force = false) {
      const snapshots = await Promise.all(Object.keys(feeds).map((key) => readSource(key, force)));
      return {
        ...groupArticles(snapshots, now()),
        sources: snapshots.map(({ source, updatedAt, stale }) => ({ source, updatedAt, stale }))
      };
    },
    async getBoard(source, force = false) {
      if (!Object.hasOwn(boards, source)) {
        throw Object.assign(new Error("未知的热榜来源。"), { status: 404 });
      }
      return readSource(source, force);
    }
  };
}
