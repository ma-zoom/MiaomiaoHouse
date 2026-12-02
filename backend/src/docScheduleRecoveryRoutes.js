import { Router } from "express";
import { isValidDocScheduleTodoTime } from "../../shared/docScheduleTiming.mjs";

export const RECOVERY_FIELDS = ["schedule_date", "record_type", "period_start", "block_type", "content", "completed", "parent_category", "category", "todo_time", "sequence"];

export function createDocScheduleRecoveryRouter(store, { afterCategoryChange } = {}) {
  const router = Router();
  router.put("/:id/save", async (req, res, next) => {
    try {
      const { changes, expected } = req.body || {};
      if (!changes || !expected || typeof changes !== "object" || typeof expected !== "object" || Array.isArray(changes) || Array.isArray(expected)) return res.status(400).json({ message: "保存数据格式不正确" });
      const keys = Object.keys(changes);
      if (!keys.length || keys.some(key => !RECOVERY_FIELDS.includes(key) || !Object.hasOwn(expected, key))) return res.status(400).json({ message: "保存字段不正确" });
      const valid = (key, value) => {
        if (key === "completed") return typeof value === "boolean";
        if (key === "sequence") return Number.isFinite(value);
        if (key === "record_type") return ["daily", "weekly", "private_todo"].includes(value);
        if (key === "block_type") return ["text", "todo"].includes(value);
        if (key === "todo_time") return isValidDocScheduleTodoTime(value);
        if (key === "period_start" && value === null) return true;
        if (["schedule_date", "period_start"].includes(key)) return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
        return typeof value === "string";
      };
      if (keys.some(key => !valid(key, changes[key]) || !valid(key, expected[key]))) return res.status(400).json({ message: "保存字段值不正确" });
      const result = await store.saveWithExpected(req.auth.session.user.id, String(req.params.id), changes, expected);
      if (!result) return res.status(404).json({ message: "原记录已删除或不可访问，草稿仍保留在本机" });
      if (result.conflict) return res.status(409).json({ message: "云端记录已变化，请对比后处理草稿", current: result.item });
      if (keys.some((key) => ["schedule_date", "record_type", "parent_category", "category"].includes(key))) await afterCategoryChange?.(req.auth.session.user.id);
      return res.json({ item: result.item });
    } catch (error) { next(error); }
  });
  return router;
}
