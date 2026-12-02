import { describe, expect, it, vi } from "vitest";
import { createAiProviderService } from "../src/aiProviderService.js";
import { createAiChatService } from "../src/aiChatService.js";
import { MemoryAiChatStore } from "../src/aiChatStore.js";
import { getDefaultRoleMenuKeys } from "../src/roleService.js";

function createConfig(overrides = {}) {
  return {
    maxMessageChars: 12000,
    maxContextMessages: 40,
    maxOutputTokens: 4096,
    webSearchResultCount: 5,
    requestTimeoutMs: 5000,
    defaultProvider: "deepseek",
    providers: {
      deepseek: {
        key: "deepseek",
        label: "DeepSeek",
        apiKey: "deepseek-test-key",
        baseUrl: "https://api.deepseek.test",
        models: ["deepseek-v4-flash"],
        defaultModel: "deepseek-v4-flash",
        webSearchModels: ["deepseek-v4-flash"]
      },
      zhipu: {
        key: "zhipu",
        label: "智谱 GLM",
        apiKey: "zhipu-test-key",
        baseUrl: "https://open.bigmodel.test/api/paas/v4",
        models: ["glm-5.2"],
        defaultModel: "glm-5.2",
        webSearchModels: ["glm-5.2"],
        webSearchEngine: "search_std"
      }
    },
    ...overrides
  };
}

function streamingResponse(chunks) {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)));
      controller.close();
    }
  }), {
    status: 200,
    headers: { "Content-Type": "text/event-stream" }
  });
}

describe("AI provider service", () => {
  it("normalizes DeepSeek streaming chunks and usage", async () => {
    const fetchImpl = vi.fn(async () => streamingResponse([
      "data: {\"choices\":[{\"delta\":{\"content\":\"你\"}}]}\n\n",
      "data: {\"choices\":[{\"delta\":{\"content\":\"好\"},\"finish_reason\":\"stop\"}],\"usage\":{\"prompt_tokens\":3,\"completion_tokens\":2}}\n\n",
      "data: [DONE]\n\n"
    ]));
    const service = createAiProviderService({ config: createConfig(), fetchImpl });
    const events = [];
    for await (const event of service.streamChat({
      providerKey: "deepseek",
      modelKey: "deepseek-v4-flash",
      messages: [{ role: "user", content: "你好" }]
    })) {
      events.push(event);
    }

    expect(events.filter((event) => event.type === "text_delta").map((event) => event.delta).join(""))
      .toBe("你好");
    expect(events.find((event) => event.type === "usage")).toMatchObject({
      promptTokens: 3,
      completionTokens: 2
    });
    const requestBody = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(requestBody).toMatchObject({
      model: "deepseek-v4-flash",
      stream: true,
      thinking: { type: "disabled" }
    });
  });

  it("maps Zhipu rate-limit business errors", async () => {
    const fetchImpl = vi.fn(async () => new Response(
      JSON.stringify({ error: { code: "1302", message: "rate limit" } }),
      { status: 429, headers: { "Content-Type": "application/json" } }
    ));
    const service = createAiProviderService({ config: createConfig(), fetchImpl });
    const consume = async () => {
      for await (const _event of service.streamChat({
        providerKey: "zhipu",
        modelKey: "glm-5.2",
        messages: [{ role: "user", content: "测试" }]
      })) {
        // consume stream
      }
    };
    await expect(consume()).rejects.toMatchObject({ code: "rate_limited", status: 429 });
  });

  it("uses DeepSeek Responses web_search and normalizes citation sources", async () => {
    const fetchImpl = vi.fn(async () => streamingResponse([
      "data: {\"type\":\"response.web_search_call.searching\"}\n\n",
      "data: {\"type\":\"response.output_text.delta\",\"delta\":\"最新结果\"}\n\n",
      "data: {\"type\":\"response.completed\",\"response\":{\"output\":[{\"content\":[{\"annotations\":[{\"type\":\"url_citation\",\"title\":\"官方资料\",\"url\":\"https://example.com/news\"}]}]}],\"usage\":{\"input_tokens\":11,\"output_tokens\":4}}}\n\n"
    ]));
    const service = createAiProviderService({ config: createConfig(), fetchImpl });
    const events = [];
    for await (const event of service.streamChat({
      providerKey: "deepseek",
      modelKey: "deepseek-v4-flash",
      messages: [{ role: "user", content: "今天有什么更新" }],
      webSearchEnabled: true
    })) events.push(event);

    expect(fetchImpl.mock.calls[0][0]).toBe("https://api.deepseek.test/responses");
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toMatchObject({
      model: "deepseek-v4-flash",
      tools: [{ type: "web_search" }],
      tool_choice: "auto"
    });
    expect(events.find((event) => event.type === "sources")?.sources).toEqual([
      expect.objectContaining({ title: "官方资料", url: "https://example.com/news" })
    ]);
    expect(events.find((event) => event.type === "usage")).toMatchObject({
      promptTokens: 11,
      completionTokens: 4
    });
  });

  it("adds the Zhipu Web Search tool only when search is enabled", async () => {
    const fetchImpl = vi.fn(async () => streamingResponse([
      "data: {\"web_search\":[{\"title\":\"智谱来源\",\"link\":\"https://example.cn/article\",\"media\":\"示例站点\"}],\"choices\":[{\"delta\":{\"content\":\"搜索回答\"}}]}\n\n",
      "data: [DONE]\n\n"
    ]));
    const service = createAiProviderService({ config: createConfig(), fetchImpl });
    const events = [];
    for await (const event of service.streamChat({
      providerKey: "zhipu",
      modelKey: "glm-5.2",
      messages: [{ role: "user", content: "搜索" }],
      webSearchEnabled: true
    })) events.push(event);

    const requestBody = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(fetchImpl.mock.calls[0][0]).toBe("https://open.bigmodel.test/api/paas/v4/chat/completions");
    expect(requestBody.tools[0]).toMatchObject({
      type: "web_search",
      web_search: { enable: true, search_engine: "search_std", search_result: true, count: 5 }
    });
    expect(events.find((event) => event.type === "sources")?.sources[0]).toMatchObject({
      title: "智谱来源",
      url: "https://example.cn/article",
      siteName: "示例站点"
    });
  });

  it("returns only configured provider model allowlists", () => {
    const config = createConfig();
    config.providers.zhipu.apiKey = "";
    const service = createAiProviderService({ config, fetchImpl: vi.fn() });
    expect(service.listModels()).toEqual([
      {
        key: "deepseek",
        label: "DeepSeek",
        defaultModel: "deepseek-v4-flash",
        supportsWebSearch: true,
        models: [{ key: "deepseek-v4-flash", label: "DeepSeek V4 Flash", supportsWebSearch: true }]
      }
    ]);
  });

  it("marks DeepSeek web-search capability per model", () => {
    const config = createConfig();
    config.providers.deepseek.models.push("deepseek-v4-pro");
    const service = createAiProviderService({ config, fetchImpl: vi.fn() });
    expect(service.listModels()[0].models).toEqual([
      expect.objectContaining({ key: "deepseek-v4-flash", supportsWebSearch: true }),
      expect.objectContaining({ key: "deepseek-v4-pro", supportsWebSearch: false })
    ]);
    expect(() => service.assertWebSearchAvailable("deepseek", "deepseek-v4-pro"))
      .toThrow(expect.objectContaining({ code: "web_search_unavailable" }));
  });
});

describe("AI chat service", () => {
  it("grants AI chat to super admin but not to the default user role", () => {
    expect(getDefaultRoleMenuKeys("super_admin")).toContain("ai-chat");
    expect(getDefaultRoleMenuKeys("user")).not.toContain("ai-chat");
  });

  it("persists conversations and streamed replies per user", async () => {
    const store = new MemoryAiChatStore();
    const providerService = {
      listModels: () => [{
        key: "deepseek",
        label: "DeepSeek",
        defaultModel: "deepseek-v4-flash",
        models: [{ key: "deepseek-v4-flash", label: "DeepSeek V4 Flash" }]
      }],
      assertModelAvailable: vi.fn(() => true),
      async *streamChat({ messages }) {
        expect(messages).toEqual([{ role: "user", content: "介绍一下这个项目" }]);
        yield { type: "text_delta", delta: "这是" };
        yield { type: "text_delta", delta: "一个项目。" };
        yield { type: "usage", promptTokens: 8, completionTokens: 5 };
      }
    };
    const service = createAiChatService({ store, providerService, config: createConfig() });
    const conversation = await service.createConversation(7, {
      providerKey: "deepseek",
      modelKey: "deepseek-v4-flash"
    });
    const events = [];
    await service.streamReply({
      userId: 7,
      conversationId: conversation.id,
      content: "介绍一下这个项目",
      clientRequestId: "request_12345678",
      onEvent: async (event) => events.push(event)
    });

    const saved = await service.listMessages(7, conversation.id);
    expect(saved.items.map((item) => [item.role, item.content, item.status])).toEqual([
      ["user", "介绍一下这个项目", "completed"],
      ["assistant", "这是一个项目。", "completed"]
    ]);
    expect(saved.items[1]).toMatchObject({ promptTokens: 8, completionTokens: 5 });
    expect(events.at(-1).type).toBe("completed");
    expect((await service.listConversations(7))[0].title).toBe("介绍一下这个项目");
    expect(await service.listMessages(8, conversation.id)).toBeNull();
  });

  it("does not allow arbitrary provider models", async () => {
    const store = new MemoryAiChatStore();
    const providerService = {
      listModels: () => [],
      assertModelAvailable: () => {
        const error = new Error("所选模型不在允许列表中。");
        error.code = "model_unavailable";
        error.status = 400;
        throw error;
      }
    };
    const service = createAiChatService({ store, providerService, config: createConfig() });
    await expect(service.createConversation(1, {
      providerKey: "unknown",
      modelKey: "expensive-model"
    })).rejects.toMatchObject({ code: "model_unavailable" });
  });

  it("persists web-search state and deduplicated sources", async () => {
    const store = new MemoryAiChatStore();
    const providerService = {
      listModels: () => [],
      assertModelAvailable: vi.fn(() => true),
      assertWebSearchAvailable: vi.fn(() => true),
      async *streamChat({ webSearchEnabled }) {
        expect(webSearchEnabled).toBe(true);
        yield { type: "search_status", status: "searching" };
        yield {
          type: "sources",
          sources: [{ title: "来源", url: "https://example.com/a", siteName: "Example" }]
        };
        yield {
          type: "sources",
          sources: [{ title: "重复来源", url: "https://example.com/a" }]
        };
        yield { type: "text_delta", delta: "联网回答" };
      }
    };
    const service = createAiChatService({ store, providerService, config: createConfig() });
    const conversation = await service.createConversation(9, {
      providerKey: "zhipu",
      modelKey: "glm-5.2"
    });
    await service.streamReply({
      userId: 9,
      conversationId: conversation.id,
      content: "查一下",
      clientRequestId: "request_search_12345678",
      webSearchEnabled: true
    });

    const saved = await service.listMessages(9, conversation.id);
    expect(saved.items[0]).toMatchObject({ role: "user", webSearchEnabled: true });
    expect(saved.items[1]).toMatchObject({
      role: "assistant",
      webSearchEnabled: true,
      sources: [{ title: "来源", url: "https://example.com/a", siteName: "Example" }]
    });
  });
});
