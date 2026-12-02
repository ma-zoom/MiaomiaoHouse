import { describe, expect, it, vi } from "vitest";
import { generateWorkReportContent } from "../src/workReportGeneration.js";
import { readPartialWorkReportJson } from "../../shared/workReportStreaming.mjs";

const source = (id, extra = {}) => ({
  id,
  parent: "需求",
  category: "合同流转",
  content: "处理接口",
  blockType: "todo",
  completed: false,
  date: "2026-11-25",
  ...extra,
});
const originalFor = (sources = [source("a")]) => ({
  range: {
    reportDate: "2026-11-26",
    startDate: "2026-11-19",
    endDate: "2026-11-25",
  },
  sources,
  oral: "旧简版",
  detail: "旧详版",
});
const providerFor = (value, finish = "stop") => ({
  streamChat: vi.fn(async function* () {
    yield {
      type: "text_delta",
      delta: typeof value === "string" ? value : JSON.stringify(value),
    };
    if (finish) yield { type: "finish", reason: finish };
  }),
});
const run = (providerService, extra = {}) =>
  generateWorkReportContent({
    original: originalFor(),
    input: { providerKey: "mock", modelKey: "fast" },
    providerService,
    ...extra,
  });

describe("direct model-authored report bodies", () => {
  it("preserves every character without selecting, sorting, repairing or appending source text", async () => {
    const oral =
      "  AI原文标题\n\n" +
      Array.from(
        { length: 7 },
        (_, i) => `同一项目重点${i}：已上线 99% ${"模型的独立表述".repeat(15)}`,
      ).join("\n") +
      "\n重复重点\n重复重点\n  ";
    const detail = "AI详版\n<接口> & 保留内容\n\n未列来源编号也保留。\n";
    const result = await run(providerFor({ oral, detail }));
    expect(result.oral).toBe(oral);
    expect(result.detail).toBe(detail);
    expect(result.oral).not.toContain("处理接口");
    expect(result).toMatchObject({
      contentFormat: "ai-text",
      sections: [],
      briefProjects: [],
      corrections: null,
    });
  });
  it("streams the two actual body fields and returns the exact final preview", async () => {
    const oral = "早会原文\n\n一、需求\n完成开发，继续联调 🚀\n",
      detail = "详版原文\n1. 模型直接撰写\n2. 保留全部段落\n";
    const serialized = JSON.stringify({ oral, detail });
    const previews = [];
    const provider = {
      async *streamChat() {
        const split = serialized.indexOf("detail") - 2;
        yield { type: "text_delta", delta: serialized.slice(0, split) };
        expect(previews[0].oral).toBe(oral);
        expect(previews[0].detail).toBe("");
        yield { type: "text_delta", delta: serialized.slice(split) };
        yield { type: "usage", promptTokens: 15, completionTokens: 8 };
        yield { type: "finish", reason: "stop" };
      },
    };
    const result = await run(provider, { onPreview: (p) => previews.push(p) });
    expect(previews.at(-1)).toEqual({ oral, detail, pending: true });
    expect(result.oral).toBe(oral);
    expect(result.detail).toBe(detail);
    expect(result.usage).toEqual({ promptTokens: 15, completionTokens: 8 });
  });
  it("sends all selected records and labels in one request, without fragmenting and reassembling prose", async () => {
    const original = originalFor(
      Array.from({ length: 65 }, (_, i) =>
        source(`id-${i}`, {
          parent: i % 2 ? "需求" : "问题",
          content: "处理接口".repeat(90),
          meta: { stage: "development", development_progress: 60 },
        }),
      ),
    );
    const provider = providerFor({
      oral: "模型最终总结",
      detail: "模型完整正文",
    });
    await run(provider, { original });
    expect(provider.streamChat).toHaveBeenCalledOnce();
    const args = provider.streamChat.mock.calls[0][0],
      material = JSON.parse(args.messages[1].content);
    expect(material.sources).toHaveLength(65);
    expect(material.sources[0]).toMatchObject({
      content: original.sources[0].content,
      stage: "开发中：60%",
      completed: false,
    });
    expect(args.webSearchEnabled).toBe(false);
    expect(args.messages[0].content).toContain("原样展示、保存和复制");
  });
  it("passes focused-project edits and previous complete bodies to the model instead of merging text in code", async () => {
    const original = originalFor();
    const provider = providerFor({
      oral: "模型重写后的完整简版",
      detail: "模型重写后的完整详版",
    });
    const result = await run(provider, {
      original,
      input: { groupKey: JSON.stringify(["需求", "合同流转"]) },
    });
    const material = JSON.parse(
      provider.streamChat.mock.calls[0][0].messages[1].content,
    );
    expect(material.focusProject).toEqual(["需求", "合同流转"]);
    expect(material.previousReport).toEqual({
      oral: original.oral,
      detail: original.detail,
    });
    expect(result.oral).toBe("模型重写后的完整简版");
  });
  it("decodes only the transport envelope, retaining any Markdown in the authored text", async () => {
    const oral = "# 标题\n**重点**\n- 原文",
      detail = "  详版\n\n";
    const result = await run(
      providerFor("```json\n" + JSON.stringify({ oral, detail }) + "\n```"),
    );
    expect(result.oral).toBe(oral);
    expect(result.detail).toBe(detail);
  });
  it.each([
    "{invalid",
    "{}",
    "null",
    '{"oral":"只有简版"}',
    '{"oral":1,"detail":"详版"}',
    '{"oral":" ","detail":"详版"}',
  ])(
    "rejects missing/unusable transport fields without creating replacement prose: %s",
    async (value) => {
      await expect(run(providerFor(value))).rejects.toThrow(
        /格式无法解析|未返回完整/,
      );
    },
  );
  it.each(["length", null])(
    "does not commit incomplete provider output: %s",
    async (finish) => {
      await expect(
        run(providerFor({ oral: "部分简版", detail: "部分详版" }, finish)),
      ).rejects.toMatchObject({ code: "incomplete_ai_report" });
    },
  );
  it("retains the existing storage length limit rather than silently truncating the model body", async () => {
    await expect(
      run(providerFor({ oral: "长".repeat(100001), detail: "详版" })),
    ).rejects.toThrow("未返回完整");
  });
  it("cancels before sending source data", async () => {
    const controller = new AbortController();
    controller.abort();
    const provider = providerFor({ oral: "简版", detail: "详版" });
    await expect(
      run(provider, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: "generation_canceled" });
    expect(provider.streamChat).not.toHaveBeenCalled();
  });
  it("does not return a completed result after cancellation during partial streaming", async () => {
    const controller = new AbortController();
    const provider = {
      async *streamChat() {
        yield { type: "text_delta", delta: '{"oral":"部分原文' };
        controller.abort();
        yield { type: "text_delta", delta: '中文","detail":"详版"}' };
        yield { type: "finish", reason: "stop" };
      },
    };
    await expect(
      run(provider, { signal: controller.signal, onPreview: vi.fn() }),
    ).rejects.toMatchObject({ code: "generation_canceled" });
  });
  it("preserves upstream failures instead of fabricating a successful result", async () => {
    const provider = {
      async *streamChat() {
        yield { type: "text_delta", delta: '{"oral":"部分原文' };
        throw new Error("upstream failed");
      },
    };
    await expect(run(provider)).rejects.toThrow("upstream failed");
  });
  it("rejects overlarge input before sending rather than dropping selected records", async () => {
    const provider = providerFor({ oral: "简版", detail: "详版" });
    await expect(
      run(provider, {
        original: originalFor([
          source("large", { content: "材".repeat(240001) }),
        ]),
      }),
    ).rejects.toMatchObject({ code: "report_material_too_large" });
    expect(provider.streamChat).not.toHaveBeenCalled();
  });
});

describe("partial body decoding", () => {
  it("waits for complete unicode escapes without leaking JSON punctuation", () => {
    expect(readPartialWorkReportJson('{"oral":"审批\\u89').oral).toBe("审批");
    expect(
      readPartialWorkReportJson('{"oral":"含\\"引号\\"和\\n换行').oral,
    ).toBe('含"引号"和\n换行');
  });
  it("keeps HTML as text and does not mutate object prototypes", () => {
    const parsed = readPartialWorkReportJson(
      '{"__proto__":{"polluted":true},"oral":"<script>原文</script>"}',
    );
    expect(parsed.oral).toBe("<script>原文</script>");
    expect({}.polluted).toBeUndefined();
  });
});
