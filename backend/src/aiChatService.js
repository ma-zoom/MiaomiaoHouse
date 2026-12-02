import crypto from "node:crypto";

function serviceError(message, status = 400, code = "invalid_request") {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function normalizeMessage(value, maxChars) {
  const content = String(value || "").trim();
  if (!content) throw serviceError("请输入对话内容。");
  if (content.length > maxChars) throw serviceError(`单条消息不能超过 ${maxChars} 个字符。`);
  return content;
}

function normalizeRequestId(value) {
  const requestId = String(value || "").trim();
  if (requestId && /^[A-Za-z0-9_-]{8,120}$/.test(requestId)) return requestId;
  return crypto.randomUUID();
}

function mergeSources(target, incoming) {
  for (const source of incoming || []) {
    if (!target.some((item) => item.url === source.url)) target.push(source);
    if (target.length >= 12) break;
  }
}

export function createAiChatService({ store, providerService, config }) {
  const activeUsers = new Set();

  function listModels() {
    const providers = providerService.listModels();
    return {
      providers,
      defaultProvider: providers.some((item) => item.key === config.defaultProvider)
        ? config.defaultProvider
        : providers[0]?.key || null
    };
  }

  async function createConversation(userId, input = {}) {
    providerService.assertModelAvailable(input.providerKey, input.modelKey);
    return store.createConversation(userId, input);
  }

  async function streamReply({
    userId, conversationId, content: rawContent, clientRequestId,
    webSearchEnabled: rawWebSearchEnabled, signal, onEvent
  }) {
    const numericUserId = Number(userId);
    if (activeUsers.has(numericUserId)) {
      throw serviceError("你已有一条回答正在生成，请先停止或等待完成。", 409, "generation_in_progress");
    }
    const content = normalizeMessage(rawContent, config.maxMessageChars);
    const requestId = normalizeRequestId(clientRequestId);
    const webSearchEnabled = rawWebSearchEnabled === true;
    const conversation = await store.findConversation(numericUserId, conversationId);
    if (!conversation) throw serviceError("会话不存在或已删除。", 404, "conversation_not_found");
    providerService.assertModelAvailable(conversation.providerKey, conversation.modelKey);
    if (webSearchEnabled) {
      providerService.assertWebSearchAvailable(conversation.providerKey, conversation.modelKey);
    }

    activeUsers.add(numericUserId);
    let started = null;
    let fullContent = "";
    let promptTokens = null;
    let completionTokens = null;
    const sources = [];
    try {
      started = await store.beginGeneration(numericUserId, conversation.id, content, requestId, { webSearchEnabled });
      if (!started) throw serviceError("会话不存在或已删除。", 404, "conversation_not_found");
      await onEvent?.({
        type: "start",
        conversation: started.conversation,
        userMessageId: started.userMessageId,
        assistantMessageId: started.assistantMessageId,
        requestId,
        webSearchEnabled
      });
      const context = await store.getContextMessages(numericUserId, conversation.id, config.maxContextMessages);
      for await (const event of providerService.streamChat({
        providerKey: conversation.providerKey,
        modelKey: conversation.modelKey,
        messages: context.messages,
        webSearchEnabled,
        signal
      })) {
        if (event.type === "text_delta") {
          fullContent += event.delta;
          await onEvent?.(event);
        } else if (event.type === "usage") {
          promptTokens = event.promptTokens;
          completionTokens = event.completionTokens;
        } else if (event.type === "reasoning_delta") {
          await onEvent?.({ type: "thinking" });
        } else if (event.type === "search_status") {
          await onEvent?.(event);
        } else if (event.type === "sources") {
          mergeSources(sources, event.sources);
          await onEvent?.({ type: "sources", sources: [...sources] });
        }
      }
      const assistantMessage = await store.finishGeneration(
        numericUserId,
        conversation.id,
        started.assistantMessageId,
        { content: fullContent, status: "completed", sources, promptTokens, completionTokens }
      );
      await onEvent?.({ type: "completed", message: assistantMessage, promptTokens, completionTokens });
      return assistantMessage;
    } catch (error) {
      if (started) {
        const canceled = error?.code === "generation_canceled" || signal?.aborted;
        await store.finishGeneration(numericUserId, conversation.id, started.assistantMessageId, {
          content: fullContent,
          status: canceled ? "canceled" : "failed",
          sources,
          promptTokens,
          completionTokens,
          errorCode: error?.code || "provider_error"
        });
      }
      throw error;
    } finally {
      activeUsers.delete(numericUserId);
    }
  }

  return {
    listModels,
    listConversations: (userId) => store.listConversations(userId),
    createConversation,
    renameConversation: (userId, id, input) => store.renameConversation(userId, id, input?.title, input?.revision),
    removeConversation: (userId, id) => store.removeConversation(userId, id),
    listMessages: (userId, id) => store.listMessages(userId, id),
    streamReply
  };
}
