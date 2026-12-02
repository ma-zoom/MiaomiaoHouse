function cleanText(value) {
  return String(value || "").replace(/\s+/gu, " ").trim();
}

function shorten(value, limit) {
  const chars = Array.from(value);
  return chars.length > limit ? `${chars.slice(0, limit - 1).join("")}…` : value;
}

// DATETIME 已由 SQL 格式化为业务本地时间，避免依赖 Node 进程时区再次转换。
export function buildTodoPushContent({ content, todoDate, remindAt } = {}) {
  const text = cleanText(content);
  const match = String(remindAt || "").match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  const date = match || String(todoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dateLabel = date ? `${Number(date[2])}月${Number(date[3])}日${match ? ` · ${match[4]}:${match[5]}` : ""}` : "";
  const metadata = dateLabel || "点击查看详情";
  const title = shorten(text || "待办提醒", 60);
  // 长待办在正文保留更多内容，短待办不重复标题，减少锁屏上的信息堆叠。
  // 200 个码点即使全是 emoji 也能留在 Service Worker 的 500 UTF-16 单元限制内。
  const body = text && title !== text ? `${metadata}\n${shorten(text, 200)}` : metadata;
  return { title, body };
}
