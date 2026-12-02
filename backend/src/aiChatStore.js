function httpError(message, status = 400, code = "invalid_request") {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function normalizeId(value, label = "编号") {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw httpError(`${label}不正确。`);
  }
  return id;
}

export function normalizeAiChatTitle(value, fallback = "新对话") {
  const title = String(value || "").trim().replace(/\s+/g, " ");
  return (title || fallback).slice(0, 120);
}

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizeSources(value) {
  let items = value;
  if (typeof items === "string") {
    try {
      items = JSON.parse(items);
    } catch {
      items = [];
    }
  }
  if (!Array.isArray(items)) return [];
  const seen = new Set();
  return items.flatMap((item) => {
    const url = String(item?.url || item?.link || "").trim();
    if (!/^https?:\/\//i.test(url) || seen.has(url)) return [];
    seen.add(url);
    return [{
      title: String(item?.title || item?.name || item?.media || url).trim().slice(0, 300),
      url: url.slice(0, 2048),
      siteName: String(item?.siteName || item?.media || "").trim().slice(0, 120),
      publishedAt: String(item?.publishedAt || item?.publish_date || "").trim().slice(0, 64)
    }];
  }).slice(0, 12);
}

function normalizeBoolean(value) {
  return value === true || Number(value) === 1;
}

function publicConversation(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    title: row.title,
    providerKey: row.provider_key ?? row.providerKey,
    modelKey: row.model_key ?? row.modelKey,
    status: row.status || "active",
    revision: Number(row.revision || 1),
    createdAt: toIso(row.created_at ?? row.createdAt),
    updatedAt: toIso(row.updated_at ?? row.updatedAt)
  };
}

function publicMessage(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    conversationId: Number(row.conversation_id ?? row.conversationId),
    role: row.role,
    content: row.content || "",
    status: row.status || "completed",
    providerKey: row.provider_key ?? row.providerKey ?? null,
    modelKey: row.model_key ?? row.modelKey ?? null,
    webSearchEnabled: normalizeBoolean(row.web_search_enabled ?? row.webSearchEnabled),
    sources: normalizeSources(row.sources_json ?? row.sources),
    promptTokens: row.prompt_tokens ?? row.promptTokens ?? null,
    completionTokens: row.completion_tokens ?? row.completionTokens ?? null,
    requestId: row.request_id ?? row.requestId ?? null,
    errorCode: row.error_code ?? row.errorCode ?? null,
    createdAt: toIso(row.created_at ?? row.createdAt),
    updatedAt: toIso(row.updated_at ?? row.updatedAt)
  };
}

export class MySqlAiChatStore {
  constructor(pool) {
    this.pool = pool;
  }

  async listConversations(userId, limit = 100) {
    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 100));
    const [rows] = await this.pool.query(
      `SELECT id, title, provider_key, model_key, status, revision, created_at, updated_at
         FROM ai_chat_conversations
        WHERE user_id = :userId AND deleted_at IS NULL
        ORDER BY updated_at DESC, id DESC
        LIMIT ${safeLimit}`,
      { userId: Number(userId) }
    );
    return rows.map(publicConversation);
  }

  async findConversation(userId, conversationId, executor = this.pool) {
    const id = normalizeId(conversationId, "会话编号");
    const [rows] = await executor.query(
      `SELECT id, user_id, title, provider_key, model_key, status, revision, created_at, updated_at
         FROM ai_chat_conversations
        WHERE id = :id AND user_id = :userId AND deleted_at IS NULL
        LIMIT 1`,
      { id, userId: Number(userId) }
    );
    return publicConversation(rows[0]);
  }

  async createConversation(userId, input) {
    const title = normalizeAiChatTitle(input?.title);
    const [result] = await this.pool.query(
      `INSERT INTO ai_chat_conversations
        (user_id, title, provider_key, model_key, status, revision)
       VALUES (:userId, :title, :providerKey, :modelKey, 'active', 1)`,
      {
        userId: Number(userId),
        title,
        providerKey: input.providerKey,
        modelKey: input.modelKey
      }
    );
    return this.findConversation(userId, result.insertId);
  }

  async renameConversation(userId, conversationId, titleValue, revisionValue) {
    const id = normalizeId(conversationId, "会话编号");
    const revision = normalizeId(revisionValue, "会话版本");
    const title = normalizeAiChatTitle(titleValue, "");
    if (!title) throw httpError("会话标题不能为空。");
    const [result] = await this.pool.query(
      `UPDATE ai_chat_conversations
          SET title = :title, revision = revision + 1
        WHERE id = :id AND user_id = :userId AND deleted_at IS NULL AND revision = :revision`,
      { id, userId: Number(userId), title, revision }
    );
    if (!result.affectedRows) {
      const existing = await this.findConversation(userId, id);
      if (!existing) return null;
      throw httpError("会话已在其他设备更新，请刷新后重试。", 409, "revision_conflict");
    }
    return this.findConversation(userId, id);
  }

  async removeConversation(userId, conversationId) {
    const id = normalizeId(conversationId, "会话编号");
    const [result] = await this.pool.query(
      `UPDATE ai_chat_conversations
          SET deleted_at = NOW(3), revision = revision + 1
        WHERE id = :id AND user_id = :userId AND deleted_at IS NULL`,
      { id, userId: Number(userId) }
    );
    if (result.affectedRows) {
      await this.pool.query(
        `UPDATE ai_chat_messages m
          JOIN ai_chat_conversations c ON c.id = m.conversation_id
           SET m.status = 'canceled', m.error_code = 'conversation_deleted'
         WHERE m.conversation_id = :id AND c.user_id = :userId AND m.status = 'generating'`,
        { id, userId: Number(userId) }
      );
    }
    return result.affectedRows > 0;
  }

  async listMessages(userId, conversationId) {
    const conversation = await this.findConversation(userId, conversationId);
    if (!conversation) return null;
    const [rows] = await this.pool.query(
      `SELECT id, conversation_id, role, content, status, provider_key, model_key,
              web_search_enabled, sources_json, prompt_tokens, completion_tokens,
              request_id, error_code, created_at, updated_at
         FROM ai_chat_messages
        WHERE conversation_id = :conversationId
        ORDER BY id ASC`,
      { conversationId: conversation.id }
    );
    return { conversation, items: rows.map(publicMessage) };
  }

  async getContextMessages(userId, conversationId, limit = 40) {
    const conversation = await this.findConversation(userId, conversationId);
    if (!conversation) return null;
    const safeLimit = Math.max(2, Math.min(200, Number(limit) || 40));
    const [rows] = await this.pool.query(
      `SELECT role, content
         FROM (
           SELECT id, role, content
             FROM ai_chat_messages
            WHERE conversation_id = :conversationId
              AND status = 'completed'
              AND role IN ('user', 'assistant')
            ORDER BY id DESC
            LIMIT ${safeLimit}
         ) recent
        ORDER BY id ASC`,
      { conversationId: conversation.id }
    );
    return { conversation, messages: rows.map((row) => ({ role: row.role, content: row.content })) };
  }

  async beginGeneration(userId, conversationId, content, requestId, options = {}) {
    const id = normalizeId(conversationId, "会话编号");
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [conversationRows] = await connection.query(
        `SELECT id, title, provider_key, model_key, revision
           FROM ai_chat_conversations
          WHERE id = :id AND user_id = :userId AND deleted_at IS NULL
          LIMIT 1 FOR UPDATE`,
        { id, userId: Number(userId) }
      );
      if (!conversationRows[0]) {
        await connection.rollback();
        return null;
      }
      const [activeRows] = await connection.query(
        `SELECT id FROM ai_chat_messages
          WHERE conversation_id = :id AND status = 'generating' LIMIT 1`,
        { id }
      );
      if (activeRows[0]) {
        throw httpError("当前会话正在生成回答，请先停止或等待完成。", 409, "generation_in_progress");
      }
      const [userResult] = await connection.query(
        `INSERT INTO ai_chat_messages
          (conversation_id, role, content, status, web_search_enabled, request_id)
         VALUES (:id, 'user', :content, 'completed', :webSearchEnabled, :requestId)`,
        { id, content, webSearchEnabled: options.webSearchEnabled ? 1 : 0, requestId: `${requestId}:user` }
      );
      const [assistantResult] = await connection.query(
        `INSERT INTO ai_chat_messages
          (conversation_id, role, content, status, provider_key, model_key, web_search_enabled, request_id)
         VALUES (:id, 'assistant', '', 'generating', :providerKey, :modelKey, :webSearchEnabled, :requestId)`,
        {
          id,
          providerKey: conversationRows[0].provider_key,
          modelKey: conversationRows[0].model_key,
          webSearchEnabled: options.webSearchEnabled ? 1 : 0,
          requestId
        }
      );
      const nextTitle = conversationRows[0].title === "新对话"
        ? normalizeAiChatTitle(content)
        : conversationRows[0].title;
      await connection.query(
        `UPDATE ai_chat_conversations
            SET title = :title, revision = revision + 1, updated_at = NOW(3)
          WHERE id = :id`,
        { id, title: nextTitle }
      );
      await connection.commit();
      return {
        conversation: await this.findConversation(userId, id),
        userMessageId: Number(userResult.insertId),
        assistantMessageId: Number(assistantResult.insertId)
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async finishGeneration(userId, conversationId, assistantMessageId, result) {
    const conversation = await this.findConversation(userId, conversationId);
    if (!conversation) return null;
    const messageId = normalizeId(assistantMessageId, "消息编号");
    await this.pool.query(
      `UPDATE ai_chat_messages
          SET content = :content, status = :status,
              sources_json = :sourcesJson,
              prompt_tokens = :promptTokens, completion_tokens = :completionTokens,
              error_code = :errorCode, updated_at = NOW(3)
        WHERE id = :messageId AND conversation_id = :conversationId AND status = 'generating'`,
      {
        messageId,
        conversationId: conversation.id,
        content: result.content || "",
        status: result.status,
        sourcesJson: JSON.stringify(normalizeSources(result.sources)),
        promptTokens: result.promptTokens ?? null,
        completionTokens: result.completionTokens ?? null,
        errorCode: result.errorCode || null
      }
    );
    await this.pool.query(
      `UPDATE ai_chat_conversations SET revision = revision + 1, updated_at = NOW(3) WHERE id = :id`,
      { id: conversation.id }
    );
    const data = await this.listMessages(userId, conversation.id);
    return data?.items.find((item) => item.id === messageId) || null;
  }
}

export class MemoryAiChatStore {
  constructor() {
    this.nextConversationId = 1;
    this.nextMessageId = 1;
    this.conversations = new Map();
    this.messages = new Map();
  }

  publicConversation(record) {
    return publicConversation(record);
  }

  async listConversations(userId) {
    return [...this.conversations.values()]
      .filter((item) => item.userId === Number(userId) && !item.deletedAt)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((item) => this.publicConversation(item));
  }

  async findConversation(userId, conversationId) {
    const record = this.conversations.get(normalizeId(conversationId, "会话编号"));
    return record && record.userId === Number(userId) && !record.deletedAt
      ? this.publicConversation(record)
      : null;
  }

  async createConversation(userId, input) {
    const now = new Date().toISOString();
    const record = {
      id: this.nextConversationId++, userId: Number(userId), title: normalizeAiChatTitle(input.title),
      providerKey: input.providerKey, modelKey: input.modelKey, status: "active", revision: 1,
      createdAt: now, updatedAt: now, deletedAt: null
    };
    this.conversations.set(record.id, record);
    return this.publicConversation(record);
  }

  async renameConversation(userId, conversationId, titleValue, revisionValue) {
    const record = this.conversations.get(normalizeId(conversationId, "会话编号"));
    if (!record || record.userId !== Number(userId) || record.deletedAt) return null;
    if (record.revision !== normalizeId(revisionValue, "会话版本")) {
      throw httpError("会话已在其他设备更新，请刷新后重试。", 409, "revision_conflict");
    }
    const title = normalizeAiChatTitle(titleValue, "");
    if (!title) throw httpError("会话标题不能为空。");
    record.title = title;
    record.revision += 1;
    record.updatedAt = new Date().toISOString();
    return this.publicConversation(record);
  }

  async removeConversation(userId, conversationId) {
    const record = this.conversations.get(normalizeId(conversationId, "会话编号"));
    if (!record || record.userId !== Number(userId) || record.deletedAt) return false;
    record.deletedAt = new Date().toISOString();
    record.revision += 1;
    for (const message of this.messages.values()) {
      if (message.conversationId === record.id && message.status === "generating") {
        message.status = "canceled";
        message.errorCode = "conversation_deleted";
      }
    }
    return true;
  }

  async listMessages(userId, conversationId) {
    const conversation = await this.findConversation(userId, conversationId);
    if (!conversation) return null;
    const items = [...this.messages.values()]
      .filter((item) => item.conversationId === conversation.id)
      .sort((a, b) => a.id - b.id)
      .map(publicMessage);
    return { conversation, items };
  }

  async getContextMessages(userId, conversationId, limit = 40) {
    const data = await this.listMessages(userId, conversationId);
    if (!data) return null;
    return {
      conversation: data.conversation,
      messages: data.items
        .filter((item) => item.status === "completed" && ["user", "assistant"].includes(item.role))
        .slice(-limit)
        .map(({ role, content }) => ({ role, content }))
    };
  }

  async beginGeneration(userId, conversationId, content, requestId, options = {}) {
    const record = this.conversations.get(normalizeId(conversationId, "会话编号"));
    if (!record || record.userId !== Number(userId) || record.deletedAt) return null;
    if ([...this.messages.values()].some((item) => item.conversationId === record.id && item.status === "generating")) {
      throw httpError("当前会话正在生成回答，请先停止或等待完成。", 409, "generation_in_progress");
    }
    const now = new Date().toISOString();
    const userMessage = {
      id: this.nextMessageId++, conversationId: record.id, role: "user", content,
      status: "completed", webSearchEnabled: options.webSearchEnabled === true,
      requestId: `${requestId}:user`, createdAt: now, updatedAt: now
    };
    const assistantMessage = {
      id: this.nextMessageId++, conversationId: record.id, role: "assistant", content: "",
      status: "generating", providerKey: record.providerKey, modelKey: record.modelKey,
      webSearchEnabled: options.webSearchEnabled === true, sources: [],
      requestId, createdAt: now, updatedAt: now
    };
    this.messages.set(userMessage.id, userMessage);
    this.messages.set(assistantMessage.id, assistantMessage);
    if (record.title === "新对话") record.title = normalizeAiChatTitle(content);
    record.revision += 1;
    record.updatedAt = now;
    return {
      conversation: this.publicConversation(record),
      userMessageId: userMessage.id,
      assistantMessageId: assistantMessage.id
    };
  }

  async finishGeneration(userId, conversationId, assistantMessageId, result) {
    const conversation = await this.findConversation(userId, conversationId);
    const message = this.messages.get(normalizeId(assistantMessageId, "消息编号"));
    if (!conversation || !message || message.conversationId !== conversation.id) return null;
    Object.assign(message, {
      content: result.content || "", status: result.status,
      sources: normalizeSources(result.sources),
      promptTokens: result.promptTokens ?? null, completionTokens: result.completionTokens ?? null,
      errorCode: result.errorCode || null, updatedAt: new Date().toISOString()
    });
    const record = this.conversations.get(conversation.id);
    record.revision += 1;
    record.updatedAt = message.updatedAt;
    return publicMessage(message);
  }
}
