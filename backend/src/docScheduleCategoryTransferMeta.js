import crypto from "node:crypto";
import { categoryMetaKey, customCategoryLabel } from "../../shared/docScheduleCategory.mjs";

export function isReportCategoryTransfer(source, target) {
  return ["daily", "weekly"].includes(source.record_type || "daily") && ["daily", "weekly"].includes(target.record_type || "daily")
    && source.schedule_date !== target.schedule_date;
}

export function transferredCategoryMeta(userId, sourceMeta, targetMeta, target) {
  if (!sourceMeta?.stage || targetMeta?.stage) return null;
  return { ...(targetMeta || { id: crypto.randomUUID(), user_id: userId }), schedule_date: target.schedule_date,
    parent_category: target.parent_category || "默认", category: target.category || "常规", stage: sourceMeta.stage, custom_label: customCategoryLabel(sourceMeta),
    development_progress: sourceMeta.development_progress == null ? null : Number(sourceMeta.development_progress), revision: Number(targetMeta?.revision || 0) + 1 };
}

export async function copyTransferredCategoryMeta(connection, userId, source, target) {
  if (!isReportCategoryTransfer(source, target)) return;
  const [rows] = await connection.query(`SELECT *, DATE_FORMAT(schedule_date, '%Y-%m-%d') AS schedule_date
    FROM doc_schedule_category_meta WHERE user_id = :userId AND (
      (schedule_date = :sourceDate AND parent_category = :sourceParent AND category = :sourceCategory)
      OR (schedule_date = :targetDate AND parent_category = :targetParent AND category = :targetCategory))
    ORDER BY schedule_date, parent_category, category FOR UPDATE`, { userId, sourceDate: source.schedule_date,
    sourceParent: source.parent_category || "默认", sourceCategory: source.category || "常规", targetDate: target.schedule_date,
    targetParent: target.parent_category || "默认", targetCategory: target.category || "常规" });
  const sourceMeta = rows.find((row) => categoryMetaKey(row) === categoryMetaKey(source));
  const targetMeta = rows.find((row) => categoryMetaKey(row) === categoryMetaKey(target));
  const item = transferredCategoryMeta(userId, sourceMeta, targetMeta, target);
  if (item) await connection.query(`INSERT INTO doc_schedule_category_meta
    (id, user_id, schedule_date, parent_category, category, stage, custom_label, development_progress, revision)
    VALUES (:id, :user_id, :schedule_date, :parent_category, :category, :stage, :custom_label, :development_progress, :revision)
    ON DUPLICATE KEY UPDATE stage = VALUES(stage), custom_label = VALUES(custom_label), development_progress = VALUES(development_progress), revision = VALUES(revision)`, item);
}
