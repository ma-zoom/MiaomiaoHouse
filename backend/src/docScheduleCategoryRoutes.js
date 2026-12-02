import { Router } from "express";
import { validCategoryState } from "../../shared/docScheduleCategory.mjs";
import { weeklyCategorySourceDate } from "./docScheduleWeeklyCategoryTransfer.js";

const reportDateValid = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value && value !== "2099-12-31";
const dateValid = (value) => reportDateValid(value) && value < "5000-01-01";
const nameValid = (value) => typeof value === "string" && value.trim().length > 0 && [...value].length <= 64;
const keyValid = (input) => reportDateValid(input.schedule_date) && nameValid(input.parent_category) && nameValid(input.category);

export function createDocScheduleCategoryRouter(store) {
  const router = Router();
  router.post("/categories/transfer-daily", async (req, res, next) => {
    try {
      const input = req.body || {};
      const weekEnd = new Date(`${input.period_start}T00:00:00Z`);
      weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);
      if (!dateValid(input.period_start) || new Date(`${input.period_start}T00:00:00Z`).getUTCDay() !== 1
        || !dateValid(input.source_date) || input.source_date < input.period_start || input.source_date > weekEnd.toISOString().slice(0, 10)
        || input.target_date !== weeklyCategorySourceDate(input.period_start)
        || !nameValid(input.parent_category) || !nameValid(input.category) || !nameValid(input.target_parent)
        || !Array.isArray(input.expected_ids) || !input.expected_ids.length || input.expected_ids.length > 5000
        || input.expected_ids.some((id) => typeof id !== "string" || !id.length || id.length > 36)
        || new Set(input.expected_ids).size !== input.expected_ids.length) return res.status(400).json({ message: "日报分类移动参数不正确" });
      const result = await store.transferDaily(req.auth.session.user.id, input);
      if (result.conflict) return res.status(409).json({ code: result.conflict, message: "日报子分类中的记录已变化，请刷新后重新移动。" });
      return res.json({ weeklyItems: result.weeklyItems, dailyItems: result.dailyItems, movedIds: result.movedIds, alreadyMoved: result.alreadyMoved });
    } catch (error) { next(error); }
  });
  router.post("/categories/transfer-weekly", async (req, res, next) => {
    try {
      const input = req.body || {};
      if (!dateValid(input.period_start) || input.source_date !== weeklyCategorySourceDate(input.period_start)
        || !dateValid(input.target_date) || !nameValid(input.parent_category) || !nameValid(input.category) || !nameValid(input.target_parent)
        || !Array.isArray(input.expected_ids) || !input.expected_ids.length || input.expected_ids.length > 5000
        || input.expected_ids.some((id) => typeof id !== "string" || !id.length || id.length > 36)
        || new Set(input.expected_ids).size !== input.expected_ids.length) return res.status(400).json({ message: "周报分类移动参数不正确" });
      const result = await store.transferWeekly(req.auth.session.user.id, input);
      if (result.conflict) return res.status(409).json({ code: result.conflict, message: result.conflict === "target_missing"
        ? "今天的目标大分类已变化，请刷新分类后重新选择。" : "周报子分类中的记录已变化，请关闭窗口并刷新周报后重试。" });
      return res.json({ weeklyItems: result.weeklyItems, dailyItems: result.dailyItems, movedIds: result.movedIds, alreadyMoved: result.alreadyMoved });
    } catch (error) { next(error); }
  });
  router.get("/category-meta", async (req, res, next) => {
    try {
      const { startDate, endDate } = req.query;
      if ((startDate && !reportDateValid(startDate)) || (endDate && !reportDateValid(endDate)) || (startDate && endDate && startDate > endDate)) return res.status(400).json({ message: "日报或周报日期范围不正确" });
      return res.json({ items: await store.list(req.auth.session.user.id, startDate, endDate) });
    } catch (error) { next(error); }
  });
  router.put("/category-meta", async (req, res, next) => {
    try {
      const input = req.body || {};
      if (!keyValid(input) || !validCategoryState(input) || !Number.isInteger(input.expected_revision) || input.expected_revision < 0) return res.status(400).json({ message: input.stage === "custom"
        ? "自定义标签请填写 1–32 个字符，且不能包含换行或控制字符" : "分类状态或阶段进度不正确，请填写 0–100 的整数百分比" });
      const result = await store.save(req.auth.session.user.id, input);
      if (result.missing) return res.status(404).json({ message: "日报子分类已不存在，请刷新后重试" });
      if (result.conflict) return res.status(409).json({ message: "该分类的标签已在其他页面修改，请查看最新状态后重新保存", current: result.item });
      return res.json({ item: result.item });
    } catch (error) { next(error); }
  });
  router.post("/categories/change", async (req, res, next) => {
    try {
      const input = req.body || {};
      const parentAction = ["rename_parent", "remove_parent"].includes(input.action);
      if (!reportDateValid(input.schedule_date) || !nameValid(input.parent_category)
        || (!parentAction && !nameValid(input.category)) || !["rename", "rename_parent", "move", "remove", "remove_parent"].includes(input.action)
        || (["rename_parent", "move"].includes(input.action) && !nameValid(input.target_parent))
        || (input.action === "rename" && !nameValid(input.target_category))) return res.status(400).json({ message: "分类操作参数不正确" });
      if ((input.action === "rename" && input.target_category === input.category)
        || (["rename_parent", "move"].includes(input.action) && input.target_parent === input.parent_category)) return res.status(400).json({ message: "目标分类与来源相同" });
      const result = await store.change(req.auth.session.user.id, input);
      if (result.missing) return res.status(404).json({ message: "来源分类已不存在，请刷新后重试" });
      return res.json({ items: result.items, metaItems: result.metaItems, merged: result.merged });
    } catch (error) { next(error); }
  });
  return router;
}
