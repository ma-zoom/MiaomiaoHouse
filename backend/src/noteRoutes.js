import express from "express";
import { NOTES_MENU_KEY, noteError } from "./noteService.js";

// Mounted before the application's 32 KB parser; authentication precedes the larger parser.
export function createNoteRouter({ requireAuth, requireMenuAccess, service }) {
  const router = express.Router();
  router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  router.use(requireAuth, requireMenuAccess(NOTES_MENU_KEY), express.json({ limit: "1mb" }));
  const handle = action => async (req, res, next) => {
    try { await action(req, res, Number(req.auth.session.user.id)); } catch (error) { next(error); }
  };
  router.get("/", handle(async (req, res, uid) => res.json(await service.list(uid, req.query))));
  router.post("/", handle(async (req, res, uid) => res.status(201).json(await service.create(uid, req.body))));
  router.get("/:id", handle(async (req, res, uid) => res.json(await service.get(uid, req.params.id))));
  router.put("/:id", handle(async (req, res, uid) => res.json(await service.update(uid, req.params.id, req.body))));
  router.delete("/:id", handle(async (req, res, uid) => res.json(await service.change(uid, req.params.id, req.body?.revision, "delete"))));
  router.post("/:id/restore", handle(async (req, res, uid) => res.json(await service.change(uid, req.params.id, req.body?.revision, "restore"))));
  router.post("/:id/purge", handle(async (req, res, uid) => {
    if (req.body?.confirm !== true) throw noteError("请确认永久删除这篇笔记。");
    await service.change(uid, req.params.id, req.body.revision, "purge");
    res.status(204).end();
  }));
  router.use((error, _req, res, _next) => {
    const status = error.status >= 400 && error.status < 500 ? error.status : 500;
    const message = error.type === "entity.too.large" ? "笔记数据超过请求大小限制，请拆分内容。"
      : error.type === "entity.parse.failed" ? "笔记数据格式不正确。"
      : status === 500 ? "记事本暂时无法读取或保存，请稍后重试。" : error.message;
    res.status(status).json({ message, code: error.code || "notes_error" });
  });
  return router;
}
