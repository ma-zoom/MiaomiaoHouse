import { Router } from "express";
import { reportError } from "./workReportService.js";

const idValid = (value) =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
const safeErrors = new Set([
  "invalid_report",
  "sources_changed",
  "invalid_ai_report",
  "incomplete_ai_report",
  "provider_not_configured",
  "model_unavailable",
  "insufficient_balance",
  "rate_limited",
  "provider_overloaded",
  "provider_auth_failed",
  "request_timeout",
  "generation_canceled",
  "invalid_provider_response",
  "provider_error",
]);
const publicError = (error) =>
  safeErrors.has(error.code) || (error.status >= 400 && error.status < 500)
    ? { message: error.message, code: error.code }
    : { message: "汇报服务暂时不可用，原稿已保留，请稍后重试。" };
export function createWorkReportRouter({ service, canUseAi }) {
  const router = Router();
  router.get("/options", async (req, res, next) => {
    try {
      const allowed = await canUseAi(req.auth.session.user);
      const providers = allowed ? service.listModels() : [];
      res.json({
        canUseAi: allowed,
        providers,
        defaultProvider: providers.some(
          (provider) => provider.key === service.defaultProvider,
        )
          ? service.defaultProvider
          : providers[0]?.key || null,
      });
    } catch (error) {
      next(error);
    }
  });
  router.get("/sources", async (req, res, next) => {
    try {
      res.json(await service.sources(req.auth.session.user.id, req.query));
    } catch (error) {
      next(error);
    }
  });
  router.get("/", async (req, res, next) => {
    try {
      res.json({ items: await service.store.list(req.auth.session.user.id) });
    } catch (error) {
      next(error);
    }
  });
  router.get("/:id", async (req, res, next) => {
    try {
      const item = await service.find(req.auth.session.user.id, req.params.id);
      if (!item) throw reportError("汇报不存在或不可访问。", 404);
      res.json({ item });
    } catch (error) {
      next(error);
    }
  });
  router.post("/", async (req, res, next) => {
    try {
      if (!idValid(req.body?.requestId))
        throw reportError("请求编号不正确，请重试。");
      res.json({
        item: await service.prepare(req.auth.session.user.id, req.body),
      });
    } catch (error) {
      next(error);
    }
  });
  router.delete("/", async (req, res, next) => {
    try {
      const { ids, all } = req.body || {};
      if (
        !(all === true && ids === undefined) &&
        !(
          all === undefined &&
          Array.isArray(ids) &&
          ids.length > 0 &&
          ids.length <= 1000 &&
          ids.every(idValid) &&
          new Set(ids).size === ids.length
        )
      )
        throw reportError("请选择要删除的汇报，或明确删除全部历史。");
      res.json(
        await service.remove(
          req.auth.session.user.id,
          all === true ? { all: true } : { ids },
        ),
      );
    } catch (error) {
      next(error);
    }
  });
  router.delete("/:id", async (req, res, next) => {
    try {
      if (!idValid(req.params.id)) throw reportError("汇报编号不正确。");
      const result = await service.remove(req.auth.session.user.id, {
        ids: [req.params.id],
      });
      if (!result.deletedCount)
        throw reportError("汇报不存在或不可访问。", 404);
      res.json(result);
    } catch (error) {
      next(error);
    }
  });
  router.post("/:id/generate", async (req, res, next) => {
    const controller = new AbortController();
    const abort = () => {
      if (!res.writableEnded) controller.abort();
    };
    let heartbeat;
    const write = (event) => {
      if (!res.destroyed && !res.writableEnded)
        res.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    req.once("aborted", abort);
    res.once("close", abort);
    try {
      if (!(await canUseAi(req.auth.session.user)))
        throw reportError("当前账号没有 AI 使用权限。", 403);
      if (
        !idValid(req.body?.requestId) ||
        !Number.isInteger(req.body?.revision)
      )
        throw reportError("生成参数不正确。");
      res.set({
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
        Connection: "keep-alive",
      });
      res.flushHeaders();
      heartbeat = setInterval(() => {
        if (!res.destroyed) res.write(": keep-alive\n\n");
      }, 15000);
      heartbeat.unref?.();
      const item = await service.generate(
        req.auth.session.user.id,
        req.params.id,
        req.body,
        controller.signal,
        (progress) => write({ type: "progress", ...progress }),
        (preview) => write({ type: "preview", ...preview }),
      );
      write({ type: "completed", item });
    } catch (error) {
      if (!controller.signal.aborted) {
        if (res.headersSent) write({ type: "error", ...publicError(error) });
        else next(error);
      }
    } finally {
      clearInterval(heartbeat);
      req.removeListener("aborted", abort);
      res.removeListener("close", abort);
      if (res.headersSent && !res.writableEnded) res.end();
    }
  });
  router.post("/:id/copy", async (req, res, next) => {
    try {
      const input = req.body || {};
      if (
        !idValid(input.requestId) ||
        [input.oral, input.detail].some(
          (value) =>
            typeof value !== "string" || !value.trim() || value.length > 100000,
        )
      )
        throw reportError("新稿内容或请求编号不正确。");
      const original = await service.find(
        req.auth.session.user.id,
        req.params.id,
      );
      if (!original) throw reportError("原稿不存在或不可访问。", 404);
      const existing = await service.find(
        req.auth.session.user.id,
        input.requestId,
      );
      if (existing) {
        if (
          existing.copiedFrom !== original.id ||
          existing.oral !== input.oral ||
          existing.detail !== input.detail
        )
          throw reportError("请求编号已使用，请重试。", 409);
        return res.json({ item: existing });
      }
      const item = service.preview(
        req.auth.session.user.id,
        {
          ...original,
          oral: input.oral,
          detail: input.detail,
          copiedFrom: original.id,
        },
        input.requestId,
      );
      if (!item) throw reportError("请求编号已使用，请重试。", 409);
      res.json({ item });
    } catch (error) {
      next(error);
    }
  });
  router.put("/:id", async (req, res, next) => {
    try {
      const input = req.body || {};
      if (
        !["draft", "confirmed"].includes(input.status) ||
        !Number.isInteger(input.revision) ||
        input.revision < 1 ||
        [input.oral, input.detail].some(
          (value) =>
            typeof value !== "string" || !value.trim() || value.length > 100000,
        )
      )
        throw reportError("请填写汇报正文，单份正文最多100000个字符。");
      const result = await service.save(
        req.auth.session.user.id,
        req.params.id,
        input,
      );
      if (result.missing) throw reportError("汇报不存在或不可访问。", 404);
      if (result.locked || result.conflict)
        return res.status(409).json({
          message: result.locked
            ? "该汇报已确认，不能覆盖，请生成新版本。"
            : "汇报已在其他页面修改，本机编辑已保留。",
          current: result.item,
        });
      res.json(result);
    } catch (error) {
      next(error);
    }
  });
  router.use((error, _req, res, _next) => {
    return res.status(error.status || 500).json(publicError(error));
  });
  return router;
}
