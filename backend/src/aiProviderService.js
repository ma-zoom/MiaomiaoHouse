function providerError(code, message, status = 502) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

function publicModelLabel(modelKey) {
  const value = String(modelKey);
  const prefix = /^deepseek-/i.test(value) ? "DeepSeek " : /^glm-/i.test(value) ? "GLM " : "";
  const remainder = value.replace(/^(?:deepseek|glm)-/i, "");
  return prefix + remainder
    .split(/[-_]/)
    .map((part) => part ? `${part[0].toUpperCase()}${part.slice(1)}` : "")
    .filter(Boolean)
    .join(" ");
}

function normalizeUpstreamError(providerKey, status, payload) {
  const upstreamCode = String(payload?.error?.code || payload?.code || status || "");
  if (providerKey === "deepseek") {
    if (status === 402) return providerError("insufficient_balance", "AI 服务余额不足，请联系管理员。", 503);
    if (status === 429) return providerError("rate_limited", "AI 服务请求较多，请稍后重试。", 429);
  }
  if (providerKey === "zhipu") {
    if (["1302"].includes(upstreamCode)) return providerError("rate_limited", "智谱服务请求较多，请稍后重试。", 429);
    if (["1305"].includes(upstreamCode)) return providerError("provider_overloaded", "智谱服务当前繁忙，请稍后重试。", 503);
    if (status === 429 && /余额|balance/i.test(String(payload?.error?.message || payload?.message || ""))) {
      return providerError("insufficient_balance", "智谱服务余额不足，请联系管理员。", 503);
    }
    if (status === 429) return providerError("rate_limited", "智谱服务请求较多，请稍后重试。", 429);
  }
  if (status === 401) return providerError("provider_auth_failed", "AI 服务配置无效，请联系管理员。", 503);
  if (status === 400 || status === 422) return providerError("model_unavailable", "所选模型暂不可用，请重新选择模型。", 400);
  if (status === 503) return providerError("provider_overloaded", "AI 服务当前繁忙，请稍后重试。", 503);
  return providerError("provider_error", "AI 服务暂时不可用，请稍后重试。", status >= 500 ? 503 : 502);
}

async function readErrorPayload(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function* parseSseBody(body) {
  if (!body) throw providerError("provider_error", "AI 服务未返回响应内容。", 503);
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || "";
      for (const rawEvent of events) {
        const data = rawEvent
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n")
          .trim();
        if (!data) continue;
        if (data === "[DONE]") {
          yield { type: "done" };
          return;
        }
        try {
          yield { type: "data", data: JSON.parse(data) };
        } catch {
          throw providerError("invalid_provider_response", "AI 服务返回了无法解析的数据。", 503);
        }
      }
      if (done) break;
    }
  } finally {
    reader.releaseLock();
  }
}

function normalizeSource(item) {
  if (!item || typeof item !== "object") return null;
  const rawUrl = String(item.url || item.link || item.href || "").trim();
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol)) return null;
  // DeepSeek 联网搜索返回的 URL 带有 #ws_call_id=... 追踪片段，去除后再展示。
  url.hash = "";
  const title = String(item.title || item.name || item.media || url.hostname).trim().slice(0, 300);
  return {
    title: title || url.hostname,
    url: url.toString().slice(0, 2048),
    siteName: String(item.siteName || item.site_name || item.media || url.hostname).trim().slice(0, 120),
    publishedAt: String(item.publishedAt || item.published_at || item.publish_date || "").trim().slice(0, 64)
  };
}

function extractSources(value) {
  const result = [];
  const seenObjects = new Set();
  const seenUrls = new Set();
  const visit = (item) => {
    if (!item || result.length >= 12) return;
    if (Array.isArray(item)) {
      item.forEach(visit);
      return;
    }
    if (typeof item !== "object" || seenObjects.has(item)) return;
    seenObjects.add(item);
    const source = normalizeSource(item);
    if (source && !seenUrls.has(source.url)) {
      seenUrls.add(source.url);
      result.push(source);
    }
    Object.values(item).forEach(visit);
  };
  visit(value);
  return result;
}

function responseUsage(response) {
  const usage = response?.usage;
  if (!usage) return null;
  return {
    type: "usage",
    promptTokens: Number(usage.input_tokens ?? usage.prompt_tokens ?? 0),
    completionTokens: Number(usage.output_tokens ?? usage.completion_tokens ?? 0)
  };
}

export function createAiProviderService({ config, fetchImpl = globalThis.fetch } = {}) {
  if (!config) throw new Error("缺少 AI 对话配置。");
  const providers = new Map(Object.values(config.providers || {}).map((provider) => [provider.key, provider]));

  function getProvider(providerKey) {
    return providers.get(String(providerKey || "")) || null;
  }

  function assertModelAvailable(providerKey, modelKey) {
    const provider = getProvider(providerKey);
    if (!provider || !provider.apiKey) {
      throw providerError("provider_not_configured", "该 AI 服务尚未配置。", 503);
    }
    if (!provider.models.includes(modelKey)) {
      throw providerError("model_unavailable", "所选模型不在允许列表中。", 400);
    }
    return provider;
  }

  function modelSupportsWebSearch(provider, modelKey) {
    const allowlist = Array.isArray(provider.webSearchModels)
      ? provider.webSearchModels
      : provider.key === "deepseek"
        ? ["deepseek-v4-flash"]
        : provider.models;
    return allowlist.includes(modelKey);
  }

  function assertWebSearchAvailable(providerKey, modelKey) {
    const provider = assertModelAvailable(providerKey, modelKey);
    if (!modelSupportsWebSearch(provider, modelKey)) {
      throw providerError("web_search_unavailable", "当前模型暂不支持联网搜索，请更换模型或关闭联网搜索。", 400);
    }
    return provider;
  }

  function listModels() {
    return [...providers.values()]
      .filter((provider) => provider.apiKey && provider.models.length > 0)
      .map((provider) => ({
        key: provider.key,
        label: provider.label,
        defaultModel: provider.models.includes(provider.defaultModel) ? provider.defaultModel : provider.models[0],
        supportsWebSearch: provider.models.some((key) => modelSupportsWebSearch(provider, key)),
        models: provider.models.map((key) => ({
          key,
          label: publicModelLabel(key),
          supportsWebSearch: modelSupportsWebSearch(provider, key)
        }))
      }));
  }

  async function* streamChat({ providerKey, modelKey, messages, webSearchEnabled = false, signal }) {
    const provider = assertModelAvailable(providerKey, modelKey);
    if (webSearchEnabled) assertWebSearchAvailable(providerKey, modelKey);
    const useDeepSeekResponses = providerKey === "deepseek" && webSearchEnabled;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(new Error("timeout")), config.requestTimeoutMs);
    const abortListener = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", abortListener, { once: true });
    let response;
    try {
      const body = useDeepSeekResponses
        ? {
            model: modelKey,
            input: messages,
            stream: true,
            max_output_tokens: config.maxOutputTokens,
            reasoning: { effort: "none" },
            tools: [{ type: "web_search" }],
            // DeepSeek 强制 tool_choice 时只会执行搜索调用而不生成正文，必须用 auto 让模型搜索后作答。
            tool_choice: "auto"
          }
        : {
            model: modelKey,
            messages,
            stream: true,
            max_tokens: config.maxOutputTokens
          };
      if (!useDeepSeekResponses && providerKey === "deepseek") {
        body.stream_options = { include_usage: true };
        body.thinking = { type: "disabled" };
      }
      if (providerKey === "zhipu" && webSearchEnabled) {
        body.tools = [{
          type: "web_search",
          web_search: {
            enable: true,
            search_engine: provider.webSearchEngine || "search_std",
            search_result: true,
            count: Math.max(1, Math.min(10, Number(config.webSearchResultCount) || 5)),
            search_recency_filter: "noLimit",
            content_size: "medium"
          }
        }];
        body.tool_choice = "auto";
      }
      if (webSearchEnabled) yield { type: "search_status", status: "searching" };
      response = await fetchImpl(`${provider.baseUrl}/${useDeepSeekResponses ? "responses" : "chat/completions"}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${provider.apiKey}`
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });
      if (!response.ok) {
        throw normalizeUpstreamError(providerKey, response.status, await readErrorPayload(response));
      }
      let sawDone = false;
      for await (const event of parseSseBody(response.body)) {
        if (event.type === "done") {
          sawDone = true;
          break;
        }
        const chunk = event.data;
        if (useDeepSeekResponses) {
          if (chunk?.type === "response.output_text.delta" && chunk.delta) {
            yield { type: "text_delta", delta: chunk.delta };
          } else if (chunk?.type === "response.reasoning_text.delta" && chunk.delta) {
            yield { type: "reasoning_delta", delta: chunk.delta };
          } else if (/^response\.web_search_call\./.test(String(chunk?.type || ""))) {
            yield {
              type: "search_status",
              status: chunk.type.endsWith("completed") ? "completed" : "searching"
            };
          } else if (["response.completed", "response.incomplete"].includes(chunk?.type)) {
            const sources = extractSources(chunk.response);
            if (sources.length) yield { type: "sources", sources };
            const usage = responseUsage(chunk.response);
            if (usage) yield usage;
            yield { type: "finish", reason: chunk.type === "response.completed" ? "stop" : "incomplete" };
            sawDone = true;
          } else if (["response.failed", "error"].includes(chunk?.type)) {
            throw providerError("provider_error", "AI 联网搜索暂时不可用，请稍后重试。", 503);
          }
          continue;
        }
        const choice = chunk?.choices?.[0];
        if (choice?.delta?.content) yield { type: "text_delta", delta: choice.delta.content };
        if (choice?.delta?.reasoning_content) yield { type: "reasoning_delta", delta: choice.delta.reasoning_content };
        if (chunk?.usage) {
          yield {
            type: "usage",
            promptTokens: Number(chunk.usage.prompt_tokens || 0),
            completionTokens: Number(chunk.usage.completion_tokens || 0)
          };
        }
        if (providerKey === "zhipu" && webSearchEnabled) {
          const sources = extractSources([
            chunk.web_search,
            chunk.web_search_result,
            chunk.search_results,
            choice?.delta?.web_search,
            choice?.message?.web_search
          ]);
          if (sources.length) yield { type: "sources", sources };
          if (choice?.delta?.tool_calls?.some((tool) => tool?.type === "web_search")) {
            yield { type: "search_status", status: "searching" };
          }
        }
        if (choice?.finish_reason) {
          yield { type: "finish", reason: choice.finish_reason };
        }
      }
      if (!sawDone && controller.signal.aborted) throw controller.signal.reason || new Error("aborted");
    } catch (error) {
      if (controller.signal.aborted || signal?.aborted) {
        const aborted = providerError(
          controller.signal.reason?.message === "timeout" ? "request_timeout" : "generation_canceled",
          controller.signal.reason?.message === "timeout" ? "AI 服务响应超时，请稍后重试。" : "已停止生成。",
          controller.signal.reason?.message === "timeout" ? 504 : 499
        );
        throw aborted;
      }
      if (error?.code) throw error;
      throw providerError("provider_error", "无法连接 AI 服务，请稍后重试。", 503);
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener("abort", abortListener);
    }
  }

  return { listModels, assertModelAvailable, assertWebSearchAvailable, streamChat };
}
