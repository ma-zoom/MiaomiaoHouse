import { describe, expect, it, vi } from "vitest";
import { buildTodoPushContent } from "../src/todoPushContent.js";
import { MySqlWebPushStore } from "../src/webPushStore.js";

describe("系统待办通知内容层级", () => {
  it("共同待办仅显示任务标题与日期时间，不显示工作区类型", () => {
    expect(buildTodoPushContent({ content: "开发写入代码", remindAt: "2026-09-10 14:30:00", isShared: true }))
      .toEqual({ title: "开发写入代码", body: "9月10日 · 14:30" });
  });
  it("个人待办同样不显示类型，展示实际提醒日期而非任务归属日期", () => {
    expect(buildTodoPushContent({ content: "整理资料", todoDate: "2026-09-11", remindAt: "2026-09-10 23:50:00", isShared: false }))
      .toEqual({ title: "整理资料", body: "9月10日 · 23:50" });
  });
  it("缺失提醒时间时回退待办日期，不解析为 UTC 时间", () => {
    expect(buildTodoPushContent({ content: "整理资料", todoDate: "2026-09-10" }).body).toBe("9月10日");
    expect(buildTodoPushContent({ content: "整理资料", remindAt: "2026-09-10T00:05:00" }).body).toBe("9月10日 · 00:05");
  });
  it("标题清理换行与重复空白，防止内容撑乱系统通知", () => {
    expect(buildTodoPushContent({ content: "  整理\n\n  开发\t文档  " }).title).toBe("整理 开发 文档");
  });
  it("长文本和 emoji 截断保持完整码点，正文保留完整短溢出内容", () => {
    const content = "🔔".repeat(65);
    const result = buildTodoPushContent({ content });
    expect(Array.from(result.title)).toHaveLength(60);
    expect(result.title).toBe("🔔".repeat(59) + "…");
    expect(result.body).toBe("点击查看详情\n" + content);
    expect(buildTodoPushContent({ content: "字".repeat(500) }).body.length).toBeLessThanOrEqual(400);
    const emojiBody = buildTodoPushContent({ content: "🔔".repeat(500), remindAt: "2026-09-10 14:30:00", isShared: true }).body;
    expect(emojiBody.length).toBeLessThanOrEqual(500);
    expect(emojiBody).not.toMatch(/\p{Surrogate}/u);
  });
  it("空内容与损坏日期仍生成可显示的通知", () => {
    expect(buildTodoPushContent({ todoDate: "invalid" })).toEqual({ title: "待办提醒", body: "点击查看详情" });
  });
  it("领取实际投递时使用新文案，保留任务跳转和通知标识（模拟 SQL）", async () => {
    const connection = {
      beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(),
      query: vi.fn().mockResolvedValueOnce([[{ id: 10 }]]).mockResolvedValue([{}])
    };
    const pool = { getConnection: async () => connection, query: vi.fn(async () => [[{
      eligible: 1, attempts: 1, subscription_id: 20, binding_version: 1, ttl: 600,
      endpoint: "https://web.push.apple.com/test", p256dh: "public", auth: "auth",
      title: "待办提醒", body: "开发写入代码", todo_id: 30, todo_date: "2026-09-10",
      workspace_id: 40, workspace_type: "shared", notification_id: 50,
      reminder_display_time: "2026-09-10 14:30:00"
    }]]) };
    const job = await new MySqlWebPushStore(pool).claim();
    expect(job.eligible).toBe(true);
    expect(job.payload).toEqual({ title: "开发写入代码", body: "9月10日 · 14:30",
      tag: "ma-notification-50", url: "/personal-todo?todoId=30&date=2026-09-10&workspaceId=40" });
    expect(pool.query.mock.calls[0][0]).toContain("DATE_FORMAT(d.remind_at, '%Y-%m-%d %H:%i:%s') AS reminder_display_time");
  });
});
