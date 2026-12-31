import { Router } from "express";
import { normalizePickupCode, pickupBatchLimit, pickupNameLimit, validPickupCode } from "../../shared/pickupCodes.mjs";
import { pickupSnapshot } from "./pickupCodeStore.js";

function check(value, message) {
  if (!value) throw Object.assign(new Error(message), { status: 400 });
}

function fields(item) {
  check(typeof item?.code === "string" && typeof item.name === "string", "请核对取件码和物品名称。");
  const code = normalizePickupCode(item.code);
  const name = item.name.trim();
  check(validPickupCode(code) && name.length <= pickupNameLimit, "请核对取件码格式和物品名称长度。");
  return { code, name };
}

export function createPickupCodeRouter(store, resolveWorkspace) {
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
      res.json(await pickupSnapshot(store, res.locals.workspaceId));
    } catch (error) { next(error); }
  });
  router.post("/", async (req, res, next) => {
    try {
      const { workspaceId } = res.locals;
      const { expectedWorkspaceId, type, items, requestId, id, revision } = req.body || {};
      check(expectedWorkspaceId === workspaceId, "请核对当前清单。");
      let action;
      if (type === "import") {
        check(typeof requestId === "string" && /^[a-f0-9]{32}$/.test(requestId) &&
          Array.isArray(items) && items.length && items.length <= pickupBatchLimit, "请核对批量导入内容。");
        action = { type, requestId, items: items.map(fields) };
      } else {
        check(["complete", "reopen", "delete", "edit"].includes(type) &&
          typeof id === "string" && /^pickup-[1-9]\d{0,19}$/.test(id) &&
          Number.isSafeInteger(revision) && revision > 0, "取件操作无效。");
        action = { type, id: id.slice(7), revision, ...(type === "edit" ? fields(req.body) : {}) };
      }
      await store.write(workspaceId, req.auth.session.user.id, action);
      res.json(await pickupSnapshot(store, workspaceId));
    } catch (error) { next(error); }
  });
  return router;
}
