import { Router } from "express";

export function createPersistentTodoRouter(store, resolveWorkspace) {
  const router = Router();

  router.use(async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
      const workspace = await resolveWorkspace(req);
      if (!["owner", "editor"].includes(workspace.memberRole)) {
        return res.status(403).json({ message: "没有访问该清单的权限。" });
      }
      res.locals.workspaceId = workspace.id;
      next();
    } catch (error) { next(error); }
  });

  router.get("/", async (_req, res, next) => {
    try {
      const { workspaceId } = res.locals;
      res.json({ workspaceId, items: await store.list(workspaceId) });
    } catch (error) { next(error); }
  });

  router.put("/order", async (req, res, next) => {
    try {
      const { expectedWorkspaceId, originalIds, ids } = req.body || {};
      const original = new Set(Array.isArray(originalIds) ? originalIds : []);
      if (!Number.isSafeInteger(expectedWorkspaceId) || Object.keys(req.body).length !== 3 ||
          !Array.isArray(ids) || ids.length < 2 || original.size !== ids.length ||
          originalIds.length !== ids.length || new Set(ids).size !== ids.length ||
          ids.some(id => typeof id !== "string" || !/^long-[1-9]\d*$/.test(id) || !original.has(id))) {
        return res.status(400).json({ message: "请提交完整的长期待办顺序。" });
      }
      const { workspaceId } = res.locals;
      const items = await store.reorder(workspaceId, req.auth.session.user.id, originalIds, ids);
      res.json({ workspaceId, items });
    } catch (error) { next(error); }
  });

  router.post("/", async (req, res, next) => {
    try {
      const { content, expectedWorkspaceId, requestId } = req.body || {};
      if (!Number.isSafeInteger(expectedWorkspaceId) || typeof requestId !== "string" ||
          !/^[a-f0-9]{32}$/.test(requestId) || Object.keys(req.body).length !== 3) {
        return res.status(400).json({ message: "长期待办参数不正确。" });
      }
      if (typeof content !== "string" || !content.trim() || content.trim().length > 500) {
        return res.status(400).json({ message: "请填写 1 至 500 个字符的长期待办。" });
      }
      const { workspaceId } = res.locals;
      const item = await store.create(workspaceId, req.auth.session.user.id, content.trim(), requestId);
      res.status(201).json({ workspaceId, item });
    } catch (error) { next(error); }
  });

  router.delete("/:id", async (req, res, next) => {
    try {
      const match = /^long-([1-9]\d*)$/.exec(req.params.id);
      const { workspaceId } = res.locals;
      if (!match || !Number.isSafeInteger(Number(match[1])) || req.query.expectedWorkspaceId !== String(workspaceId)) {
        return res.status(400).json({ message: "请核对长期待办编号及清单。" });
      }
      if (!await store.remove(workspaceId, req.auth.session.user.id, Number(match[1]))) {
        return res.status(404).json({ message: "长期待办已删除或无法访问。" });
      }
      res.sendStatus(204);
    } catch (error) { next(error); }
  });

  return router;
}
