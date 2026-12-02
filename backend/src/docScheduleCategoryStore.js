import { captureReportSource, captureMemoryReportSource } from "./workReportSources.js";
import crypto from "node:crypto";
import { normalizeDocSchedulePeriod } from "../../shared/docScheduleDate.mjs";
import { categoryMetaKey, customCategoryLabel } from "../../shared/docScheduleCategory.mjs";
import { planWeeklyCategoryTransfer } from "./docScheduleWeeklyCategoryTransfer.js";
import { planDailyCategoryTransfer } from "./docScheduleDailyCategoryTransfer.js";
import { copyTransferredCategoryMeta, isReportCategoryTransfer, transferredCategoryMeta } from "./docScheduleCategoryTransferMeta.js";

export const DOC_CATEGORY_META_SQL = `CREATE TABLE IF NOT EXISTS doc_schedule_category_meta (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  schedule_date DATE NOT NULL,
  parent_category VARCHAR(64) COLLATE utf8mb4_bin NOT NULL DEFAULT '默认',
  category VARCHAR(64) COLLATE utf8mb4_bin NOT NULL DEFAULT '常规',
  stage VARCHAR(20) NULL,
  custom_label VARCHAR(32) NULL,
  development_progress TINYINT UNSIGNED NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_doc_category_meta (user_id, schedule_date, parent_category, category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`;

export async function ensureDocCategoryCustomLabel(pool) {
  const [rows] = await pool.query(`SELECT COUNT(*) AS count FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'doc_schedule_category_meta' AND column_name = 'custom_label'`);
  if (!Number(rows[0]?.count)) await pool.query("ALTER TABLE doc_schedule_category_meta ADD COLUMN custom_label VARCHAR(32) NULL AFTER stage");
}

const metaRow = (row) => ({ ...row, stage: row.stage || null, custom_label: customCategoryLabel(row),
  development_progress: row.development_progress == null ? null : Number(row.development_progress), revision: Number(row.revision) });
const sameCategory = (a, b) => categoryMetaKey(a) === categoryMetaKey(b);
const exists = (items, key) => items.some((item) => sameCategory(item, key));

function saveState(userId, items, metas, input) {
  if (!exists(items, input)) return { missing: true };
  const current = metas.find((meta) => sameCategory(meta, input));
  // The same request may be repeated after a response is lost.
  if (current && current.stage === input.stage && current.development_progress === input.development_progress
    && customCategoryLabel(current) === customCategoryLabel(input)) return { item: current };
  if ((current?.revision || 0) !== input.expected_revision) return { conflict: true, item: current || null };
  const item = { ...(current || { id: crypto.randomUUID(), user_id: userId }),
    schedule_date: input.schedule_date, parent_category: input.parent_category, category: input.category,
    stage: input.stage, custom_label: customCategoryLabel(input), development_progress: input.development_progress, revision: (current?.revision || 0) + 1 };
  return { item };
}

// Category mutations and their metadata are computed together and committed together.
export function changeCategoryData(items, metas, input) {
  const { action, parent_category: parent, category, target_parent: targetParent, target_category: targetCategory } = input;
  const parentAction = action === "rename_parent" || action === "remove_parent";
  const selected = (row) => (row.parent_category || "默认") === parent && (parentAction || (row.category || "常规") === category);
  const source = items.filter(selected);
  if (!source.length) return { missing: true };
  const removing = action === "remove" || action === "remove_parent";
  const nextItems = items.map((item) => ({ ...item }));
  let sequence = Math.max(0, ...items.map((item) => Number(item.sequence) || 0));
  for (const row of nextItems.filter(selected)) {
    if (removing) { row.is_deleted = true; continue; }
    row.parent_category = action === "rename" ? parent : targetParent;
    if (action === "rename") row.category = targetCategory;
    if (action === "move") row.sequence = (sequence += 1000);
  }
  const nextMetas = metas.filter((meta) => !selected(meta)).map((meta) => ({ ...meta }));
  let merged = false;
  for (const meta of metas.filter(selected)) {
    if (removing) continue;
    const moved = { ...meta, parent_category: action === "rename" ? parent : targetParent,
      category: action === "rename" ? targetCategory : meta.category, revision: meta.revision + 1 };
    const destination = nextMetas.find((item) => sameCategory(item, moved));
    if (destination?.stage) { merged = true; continue; }
    if (destination) {
      Object.assign(destination, { stage: moved.stage, custom_label: customCategoryLabel(moved), development_progress: moved.development_progress, revision: destination.revision + 1 });
    } else nextMetas.push(moved);
  }
  return { items: nextItems.filter((item) => !item.is_deleted), changedItems: nextItems.filter((item) => source.some((row) => row.id === item.id)),
    metaItems: nextMetas.filter((meta) => exists(nextItems.filter((item) => !item.is_deleted), meta)), merged };
}

export class MemoryDocScheduleCategoryStore {
  constructor(blockStore) { this.blocks = blockStore; this.metas = new Map(); blockStore.categoryMetaStore = this; }
  reportItems(userId, date) {
    return [...this.blocks.blocks.values()].filter((row) => row.user_id === userId && !row.is_deleted
      && ["daily", "weekly"].includes(row.record_type) && row.schedule_date === date);
  }
  dayItems(userId, date) {
    return [...this.blocks.blocks.values()].filter((row) => row.user_id === userId && !row.is_deleted
      && row.record_type === "daily" && row.schedule_date === date);
  }
  async list(userId, start, end) {
    return [...this.metas.values()].filter((row) => row.user_id === userId
      && (!start || row.schedule_date >= start) && (!end || row.schedule_date <= end)
      && exists(this.reportItems(userId, row.schedule_date), row)).map((row) => ({ ...row }));
  }
  async prune(userId) {
    for (const [key, row] of this.metas) if (row.user_id === userId && !exists(this.reportItems(userId, row.schedule_date), row)) this.metas.delete(key);
  }
  async save(userId, input) {
    const result = saveState(userId, this.reportItems(userId, input.schedule_date), await this.list(userId, input.schedule_date, input.schedule_date), input);
    if (result.item && !result.conflict) {
      this.metas.set(result.item.id, { ...result.item });
      for (const row of this.reportItems(userId, input.schedule_date).filter(row => sameCategory(row, input)))
        captureMemoryReportSource(this.blocks, userId, row, [result.item], "category_stage");
    }
    return result;
  }
  async change(userId, input) {
    const result = changeCategoryData(this.reportItems(userId, input.schedule_date), await this.list(userId, input.schedule_date, input.schedule_date), input);
    if (result.missing) return result;
    for (const item of result.changedItems) this.blocks.blocks.set(item.id, { ...this.blocks.blocks.get(item.id), ...item });
    for (const [key, meta] of this.metas) if (meta.user_id === userId && meta.schedule_date === input.schedule_date) this.metas.delete(key);
    for (const meta of result.metaItems) this.metas.set(meta.id, { ...meta });
    for (const row of result.changedItems) captureMemoryReportSource(this.blocks, userId, row, result.metaItems, "category_change");
    return result;
  }
  transferWeekly(userId, input) { return this.transferReports(userId, input, false); }
  transferDaily(userId, input) { return this.transferReports(userId, input, true); }
  async transferReports(userId, input, toWeekly) {
    const weeklyDate = toWeekly ? input.target_date : input.source_date;
    const dailyDate = toWeekly ? input.source_date : input.target_date;
    const weeklyItems = [...this.blocks.blocks.values()].filter((row) => row.user_id === userId && !row.is_deleted
      && row.record_type === "weekly" && row.schedule_date === weeklyDate && row.period_start === input.period_start);
    const dailyItems = this.dayItems(userId, dailyDate);
    const result = toWeekly ? planDailyCategoryTransfer(userId, dailyItems, weeklyItems, input)
      : planWeeklyCategoryTransfer(userId, weeklyItems, dailyItems, input);
    if (result.conflict) return result;
    if (!result.alreadyMoved) {
      for (const row of (toWeekly ? dailyItems : weeklyItems).filter(row => result.movedIds.includes(row.id)))
        captureMemoryReportSource(this.blocks, userId, row, [...this.metas.values()], "move");
      this.copyOnReportMove(userId, (toWeekly ? dailyItems : weeklyItems).find((item) => item.id === result.movedIds[0]), result.changedItems[0]);
      for (const [key, meta] of this.metas) if (meta.user_id === userId && categoryMetaKey(meta) === categoryMetaKey({ schedule_date: input.source_date, parent_category: input.parent_category, category: input.category })) this.metas.delete(key);
    }
    for (const item of result.changedItems) this.blocks.blocks.set(item.id, { ...item });
    if (result.placeholder) this.blocks.blocks.set(result.placeholder.id, { ...result.placeholder });
    return result;
  }
  copyOnReportMove(userId, source, target) {
    if (!isReportCategoryTransfer(source, target)) return;
    const metas = [...this.metas.values()].filter((row) => row.user_id === userId);
    const item = transferredCategoryMeta(userId, metas.find((row) => sameCategory(row, source)), metas.find((row) => sameCategory(row, target)), target);
    if (item) this.metas.set(item.id, item);
  }
}

export class MySqlDocScheduleCategoryStore {
  constructor(pool) { this.pool = pool; }
  async list(userId, start, end) {
    const [rows] = await this.pool.query(`SELECT m.*, DATE_FORMAT(m.schedule_date, '%Y-%m-%d') AS schedule_date
      FROM doc_schedule_category_meta m WHERE m.user_id = :userId
      AND (:start IS NULL OR m.schedule_date >= :start) AND (:end IS NULL OR m.schedule_date <= :end)
      AND EXISTS (SELECT 1 FROM doc_schedule_blocks b WHERE b.user_id = m.user_id AND b.is_deleted = 0
        AND b.record_type IN ('daily', 'weekly') AND b.schedule_date = m.schedule_date
        AND b.parent_category = m.parent_category AND b.category = m.category)`, { userId, start: start || null, end: end || null });
    return rows.map(metaRow);
  }
  async prune(userId) {
    await this.pool.query(`DELETE m FROM doc_schedule_category_meta m WHERE m.user_id = :userId
      AND NOT EXISTS (SELECT 1 FROM doc_schedule_blocks b WHERE b.user_id = m.user_id AND b.is_deleted = 0
        AND b.record_type IN ('daily', 'weekly') AND b.schedule_date = m.schedule_date
        AND b.parent_category = m.parent_category AND b.category = m.category)`, { userId });
  }
  async writeMeta(connection, item) {
    await connection.query(`INSERT INTO doc_schedule_category_meta
      (id, user_id, schedule_date, parent_category, category, stage, custom_label, development_progress, revision)
      VALUES (:id, :user_id, :schedule_date, :parent_category, :category, :stage, :custom_label, :development_progress, :revision)
      ON DUPLICATE KEY UPDATE stage = VALUES(stage), custom_label = VALUES(custom_label), development_progress = VALUES(development_progress), revision = VALUES(revision)`, { ...item, custom_label: customCategoryLabel(item) });
  }
  async transaction(userId, date, operation) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [items] = await connection.query(`SELECT *, DATE_FORMAT(schedule_date, '%Y-%m-%d') AS schedule_date,
        DATE_FORMAT(period_start, '%Y-%m-%d') AS period_start
        FROM doc_schedule_blocks WHERE user_id = :userId AND schedule_date = :date AND record_type IN ('daily', 'weekly') AND is_deleted = 0 ORDER BY sequence, id FOR UPDATE`, { userId, date });
      const [metas] = await connection.query(`SELECT *, DATE_FORMAT(schedule_date, '%Y-%m-%d') AS schedule_date
        FROM doc_schedule_category_meta WHERE user_id = :userId AND schedule_date = :date FOR UPDATE`, { userId, date });
      const result = await operation(connection, items.map((item) => normalizeDocSchedulePeriod({ ...item, completed: !!item.completed })), metas.map(metaRow));
      await connection.commit();
      return result;
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }
  async save(userId, input) {
    return this.transaction(userId, input.schedule_date, async (connection, items, metas) => {
      const result = saveState(userId, items, metas, input);
      if (result.item && !result.conflict) {
        await this.writeMeta(connection, result.item);
        for (const row of items.filter(row => sameCategory(row, input)))
          await captureReportSource(connection, userId, row, result.item, "category_stage");
      }
      return result;
    });
  }
  async change(userId, input) {
    return this.transaction(userId, input.schedule_date, async (connection, items, metas) => {
      const result = changeCategoryData(items, metas, input);
      if (result.missing) return result;
      for (const item of result.changedItems) await connection.query(`UPDATE doc_schedule_blocks SET parent_category = :parent_category,
        category = :category, sequence = :sequence, is_deleted = :is_deleted WHERE user_id = :userId AND id = :id`, { ...item, userId, is_deleted: item.is_deleted ? 1 : 0 });
      await connection.query("DELETE FROM doc_schedule_category_meta WHERE user_id = :userId AND schedule_date = :date", { userId, date: input.schedule_date });
      for (const meta of result.metaItems) await this.writeMeta(connection, meta);
      for (const row of result.changedItems) await captureReportSource(connection, userId, row,
        result.metaItems.find(meta => sameCategory(meta, row)) || null, "category_change");
      return result;
    });
  }
  transferWeekly(userId, input) { return this.transferReports(userId, input, false); }
  transferDaily(userId, input) { return this.transferReports(userId, input, true); }
  async transferReports(userId, input, toWeekly) {
    const weeklyDate = toWeekly ? input.target_date : input.source_date;
    const dailyDate = toWeekly ? input.source_date : input.target_date;
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(`SELECT *, DATE_FORMAT(schedule_date, '%Y-%m-%d') AS schedule_date,
        DATE_FORMAT(period_start, '%Y-%m-%d') AS period_start FROM doc_schedule_blocks
        WHERE user_id = :userId AND is_deleted = 0 AND (
          (record_type = 'weekly' AND schedule_date = :weeklyDate AND period_start = :period_start)
          OR (record_type = 'daily' AND schedule_date = :dailyDate)) ORDER BY schedule_date, id FOR UPDATE`, { ...input, userId, weeklyDate, dailyDate });
      const items = rows.map((item) => normalizeDocSchedulePeriod({ ...item, completed: !!item.completed }));
      const weeklyItems = items.filter((item) => item.record_type === "weekly");
      const dailyItems = items.filter((item) => item.record_type === "daily");
      const result = toWeekly ? planDailyCategoryTransfer(userId, dailyItems, weeklyItems, input)
        : planWeeklyCategoryTransfer(userId, weeklyItems, dailyItems, input);
      if (result.conflict) { await connection.rollback(); return result; }
      for (const row of items.filter(row => result.movedIds.includes(row.id) && !result.alreadyMoved))
        await captureReportSource(connection, userId, row, undefined, "move");
      for (const item of result.changedItems) await connection.query(`UPDATE doc_schedule_blocks SET
        schedule_date = :schedule_date, record_type = :record_type, period_start = :period_start, parent_category = :parent_category,
        category = :category, todo_time = :todo_time, sequence = :sequence
        WHERE user_id = :userId AND id = :id AND is_deleted = 0`, { ...item, userId });
      if (!result.alreadyMoved) {
        await copyTransferredCategoryMeta(connection, userId, items.find((item) => item.id === result.movedIds[0]), result.changedItems[0]);
        await connection.query(`DELETE FROM doc_schedule_category_meta WHERE user_id = :userId AND schedule_date = :source_date
          AND parent_category = :parent_category AND category = :category`, { ...input, userId });
      }
      if (result.placeholder) await connection.query(`INSERT INTO doc_schedule_blocks
        (id, user_id, schedule_date, record_type, period_start, block_type, content, completed, parent_category, category, todo_time, sequence)
        VALUES (:id, :user_id, :schedule_date, :record_type, :period_start, :block_type, :content, :completed, :parent_category, :category, :todo_time, :sequence)`,
      { ...result.placeholder, completed: 0 });
      await connection.commit();
      return result;
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }
}
