import { describe, expect, it } from "vitest";
import {
  workReportClipboard,
  duplicateSourceIds,
  createWorkReportDateOptions,
  sameWorkReportRange,
} from "./workReport.js";
import { streamWorkReport } from "../api/workReportStream.js";
import { vi } from "vitest";
import { workReportTextBlocks } from "../../../shared/workReportStreaming.mjs";

describe("date-based daily report selection", () => {
  it("restores the same period after database JSON reorders its keys", () => {
    const range = {
      reportDate: "2026-12-01",
      startDate: "2026-11-24",
      endDate: "2026-11-30",
    };
    expect(
      sameWorkReportRange(range, {
        endDate: range.endDate,
        startDate: range.startDate,
        reportDate: range.reportDate,
      }),
    ).toBe(true);
    expect(
      sameWorkReportRange(range, { ...range, startDate: "2026-11-25" }),
    ).toBe(false);
    expect(sameWorkReportRange(range, null)).toBe(false);
  });
  it("lists complete calendar dates newest first, counting every record on the same date and excluding undated candidates", () => {
    const options = createWorkReportDateOptions(
      { startDate: "2026-11-24", endDate: "2026-11-30" },
      [
        { date: "2026-11-24" },
        { date: "2026-11-30" },
        { date: "2026-11-30" },
        { date: null },
        { date: "2026-12-01" },
      ],
    );
    expect(options).toHaveLength(7);
    expect(options[0]).toMatchObject({
      date: "2026-11-30",
      label: "11月30日",
      weekday: "周一",
      count: 2,
    });
    expect(options[1]).toMatchObject({
      date: "2026-11-29",
      weekday: "周日",
      count: 0,
    });
    expect(options.at(-1)).toMatchObject({ date: "2026-11-24", count: 1 });
  });
  it("keeps years visible across New Year and handles leap days without accepting invalid or oversized ranges", () => {
    const options = createWorkReportDateOptions({
      startDate: "2026-12-30",
      endDate: "2027-01-01",
    });
    expect(options.map((day) => day.label)).toEqual([
      "2027/01/01",
      "2026/12/31",
      "2026/12/30",
    ]);
    expect(
      createWorkReportDateOptions({
        startDate: "2028-02-28",
        endDate: "2028-03-01",
      })[1].date,
    ).toBe("2028-02-29");
    expect(
      createWorkReportDateOptions({
        startDate: "2026-02-30",
        endDate: "2026-03-01",
      }),
    ).toEqual([]);
    expect(
      createWorkReportDateOptions({
        startDate: "2026-01-01",
        endDate: "2026-12-31",
      }),
    ).toEqual([]);
  });
});

describe("work report export", () => {
  it("copies all direct AI prose including more than five repeated highlights without trimming", () => {
    const text =
      "  AI原文\n\n" +
      "重点进展：保留重复原文和完整措辞。\n".repeat(40) +
      "  \n";
    expect(text.length).toBeGreaterThan(500);
    for (const format of ["ding", "document"]) {
      const copied = workReportClipboard(text, format);
      expect(copied.plain).toBe(text);
      expect(copied.html.match(/保留重复原文和完整措辞/g)).toHaveLength(40);
    }
  });
  it("copies a styled hierarchy while keeping the exact editable plain text", () => {
    const text =
      "早会工作汇报\n范围：2026-11-24—2026-11-30\n\n一、Portal\n已完成：梳理规则。\n进度：合同流转【开发中：60%】";
    const output = workReportClipboard(text);
    expect(output.plain).toBe(text);
    expect(output.html).toContain("<h2");
    expect(output.html).toContain("<h3");
    expect(output.html).toContain("<strong>已完成：</strong>");
    expect(output.html).toContain("开发中：60%");
  });
  it("recognizes trusted category headings and leaves HTML as literal text", () => {
    const blocks = workReportTextBlocks(
      "工作进展汇报\n范围：一周\nPortal / 合同流转【开发中：60%】\n1. <script>文本</script>",
      ["Portal / 合同流转【开发中：60%】"],
    );
    expect(blocks.map((block) => block.kind)).toEqual([
      "title",
      "subtitle",
      "heading",
      "item",
    ]);
    expect(blocks[3].text).toBe("<script>文本</script>");
  });
  it.each(["ding", "document"])(
    "preserves labels and escapes user/AI content for %s",
    (format) => {
      const text =
        '合同流转【开发中：60%】\n<script>alert("x")</script>\n分析中：35%\n客户评审';
      const output = workReportClipboard(text, format);
      expect(output.plain).toBe(text);
      expect(output.html).toContain("开发中：60%");
      expect(output.html).toContain("分析中：35%");
      expect(output.html).toContain("&lt;script&gt;");
      expect(output.html).not.toContain("<script>");
    },
  );
  it("flags repeated descriptions without merging independent rows or projects", () => {
    const base = { parent: "P", category: "C", content: "每日巡检" };
    expect([
      ...duplicateSourceIds([
        { ...base, id: "a" },
        { ...base, id: "b" },
        { ...base, id: "c", parent: "Other" },
      ]),
    ]).toEqual(["a", "b"]);
  });
});

describe("briefing stream completion", () => {
  async function run(parts, onEvent) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        parts.forEach((part) => controller.enqueue(encoder.encode(part)));
        controller.close();
      },
    });
    const mock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(stream, {
        headers: { "Content-Type": "text/event-stream" },
      }),
    );
    try {
      return await streamWorkReport("token", "id", {}, undefined, onEvent);
    } finally {
      mock.mockRestore();
    }
  }
  it("supports split packets and explicit final output", async () => {
    const result = await run([
      ': keep-alive\n\ndata: {"type":"prog',
      'ress","completed":1,"total":1}\n\ndata: {"type":"completed","item":{"id":"report"}}\n\n',
    ]);
    expect(result).toEqual({ item: { id: "report" } });
  });
  it("delivers live text previews before completion without treating them as final results", async () => {
    const onEvent = vi.fn();
    const result = await run(
      [
        'data: {"type":"preview","oral":"正在梳理","detail":"","pending":true}\n\n',
        'data: {"type":"completed","item":{"id":"final"}}\n\n',
      ],
      onEvent,
    );
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "preview",
        oral: "正在梳理",
        pending: true,
      }),
    );
    expect(result.item.id).toBe("final");
    await expect(
      run(['data: {"type":"preview","oral":"未完成","pending":true}\n\n']),
    ).rejects.toThrow("提前中断");
  });
  it("does not mistake premature EOF for success", async () => {
    await expect(
      run(['data: {"type":"progress","completed":1,"total":2}\n\n']),
    ).rejects.toThrow("提前中断");
  });
  it("keeps server errors distinct from successful results", async () => {
    await expect(
      run([
        'data: {"type":"error","message":"余额不足","code":"insufficient_balance"}\n\n',
      ]),
    ).rejects.toThrow("余额不足");
  });
});
