import { shanghaiToday } from "./calendarDates.js";

export const boards = [
  { key: "toutiao", label: "头条热榜", metric: "热度" },
  { key: "baidu", label: "百度热搜", metric: "指数" },
  { key: "paper", label: "澎湃热门" }
];

const clock = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});

export function newsTime(timestamp, today = shanghaiToday()) {
  if (!timestamp) return "";
  const date = new Date(timestamp);
  const day = shanghaiToday(date);
  const prefix = day === today ? "" : day.slice(5) + " ";
  return prefix + clock.format(date);
}

export function heatScore(value) {
  if (!value || value < 0) return "";
  return value >= 10000 ? Number((value / 10000).toFixed(1)) + " 万" : String(value);
}

export function newsStatus(feed) {
  if (!feed.data) return feed.failed ? "暂无数据" : "加载中";
  const sources = feed.data.sources;
  if (!sources) return (feed.failed ? "上次 " : "更新 ") + newsTime(feed.data.updatedAt);
  const failed = sources.filter((source) => source.stale);
  if (failed.length && failed.length < sources.length) return "部分更新";
  const timestamp = Math.max(...sources.map((source) => source.updatedAt));
  return (feed.failed ? "上次 " : "更新 ") + newsTime(timestamp);
}

const publisherNames = { main: "中新网要闻", society: "中新网社会", flash: "中新网即时", cctv: "央视网" };
export function unavailableSources(data) {
  return data.sources.filter((source) => source.stale).map(({ source, updatedAt }) => {
    return publisherNames[source] + (updatedAt ? "（上次 " + newsTime(updatedAt) + "）" : "");
  });
}
