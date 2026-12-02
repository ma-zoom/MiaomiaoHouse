import crypto from "crypto";
import { normalizeDocSchedulePeriodStart } from "../../shared/docScheduleDate.mjs";
import { captureReportSource, captureMemoryReportSource } from "./workReportSources.js";
import { copyTransferredCategoryMeta, isReportCategoryTransfer } from "./docScheduleCategoryTransferMeta.js";

const DEFAULT_USER_ID = 1;
const PRIVATE_TODO_DATE = "2099-12-31";
const WEEKLY_REPORT_START_DATE = "5000-01-01";
const RECORD_TYPES = new Set(["daily", "private_todo", "weekly"]);

function legacyWeeklyPeriodStart(scheduleDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(scheduleDate || ""));
  if (!match || Number(match[1]) < 5000) return null;
  return `${String(Number(match[1]) - 5000).padStart(4, "0")}-${match[2]}-${match[3]}`;
}

function weeklyStorageDate(periodStart) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(periodStart || ""));
  if (!match) return periodStart;
  return `${String(Number(match[1]) + 5000).padStart(4, "0")}-${match[2]}-${match[3]}`;
}

// Accept the old sentinel-date API while keeping all newly stored data semantic.
function normalizeRecord(block, current = {}) {
  const requestedType = block.record_type ?? block.recordType;
  const sourceDate = block.schedule_date ?? current.schedule_date;
  const legacyWeekStart = legacyWeeklyPeriodStart(sourceDate);
  const record_type = requestedType
    || (legacyWeekStart ? "weekly" : sourceDate === PRIVATE_TODO_DATE ? "private_todo" : current.record_type || "daily");

  if (!RECORD_TYPES.has(record_type)) {
    throw new Error("Invalid doc schedule record type");
  }

  if (record_type === "weekly") {
    const period_start = normalizeDocSchedulePeriodStart(block.period_start ?? block.periodStart ?? legacyWeekStart ?? current.period_start ?? sourceDate);
    // Keep the legacy synthetic date as the storage/grouping key until all clients
    // have switched to period_start-aware grouping.
    return { record_type, period_start, schedule_date: legacyWeekStart ? sourceDate : weeklyStorageDate(period_start) };
  }
  if (record_type === "private_todo") {
    return { record_type, period_start: null, schedule_date: PRIVATE_TODO_DATE };
  }
  return { record_type, period_start: null, schedule_date: sourceDate };
}

function toBlock(row) {
  return {
    ...row,
    record_type: row.record_type || "daily",
    period_start: normalizeDocSchedulePeriodStart(row.period_start) || null,
    completed: !!row.completed
  };
}

function recoveryBlock(row) {
  return { ...toBlock(row), content: row.content || "", parent_category: row.parent_category || "默认", category: row.category || "常规", todo_time: row.todo_time || null, sequence: Number(row.sequence) || 0 };
}

function recoveryConflict(current, changes, expected) {
  // Repeating a request after a lost acknowledgement is safe if its target already matches.
  if (Object.keys(changes).every(key => current[key] === changes[key])) return false;
  return Object.keys(changes).some(key => current[key] !== expected[key]);
}

function createPagination(page, pageSize, totalDates) {
  const totalPages = Math.max(1, Math.ceil(totalDates / pageSize));
  const safePage = Math.min(Math.max(page, 1), totalPages);

  return {
    page: safePage,
    pageSize,
    totalDates,
    totalPages,
    hasPrevPage: safePage > 1,
    hasNextPage: safePage < totalPages
  };
}

function resolveUserAndPayload(userId, payload) {
  if (payload === undefined) {
    return {
      userId: DEFAULT_USER_ID,
      payload: userId
    };
  }

  return {
    userId,
    payload
  };
}

export class MySqlDocScheduleStore {
  constructor(pool) {
    this.pool = pool;
  }

  async saveWithExpected(userId, id, changes, expected) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(`SELECT *, DATE_FORMAT(schedule_date, '%Y-%m-%d') AS schedule_date,
        DATE_FORMAT(period_start, '%Y-%m-%d') AS period_start FROM doc_schedule_blocks
        WHERE id = :id AND user_id = :userId AND is_deleted = 0 FOR UPDATE`, { id, userId });
      if (!rows[0]) { await connection.rollback(); return null; }
      const current = recoveryBlock(rows[0]);
      if (recoveryConflict(current, changes, expected)) {
        await connection.rollback();
        return { conflict: true, item: current };
      }
      await captureReportSource(connection, userId, current, undefined, "before_edit");
      const item = { ...current, ...changes };
      Object.assign(item, normalizeRecord(item));
      await connection.query(`UPDATE doc_schedule_blocks SET schedule_date = :schedule_date,
        record_type = :record_type, period_start = :period_start, block_type = :block_type,
        content = :content, completed = :completed, parent_category = :parent_category,
        category = :category, todo_time = :todo_time, sequence = :sequence
        WHERE id = :id AND user_id = :userId AND is_deleted = 0`, { ...item, id, userId });
      await copyTransferredCategoryMeta(connection, userId, current, item);
      await captureReportSource(connection, userId, item);
      await connection.commit();
      return { item };
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }

  async list(userId, startDate, endDate, filters = {}) {
    const recordType = filters.recordType || "daily";
    const sql = `
      SELECT 
        id, 
        DATE_FORMAT(schedule_date, '%Y-%m-%d') AS schedule_date, 
        record_type,
        DATE_FORMAT(period_start, '%Y-%m-%d') AS period_start,
        block_type, 
        content, 
        completed, 
        parent_category,
        category,
        todo_time,
        sequence 
      FROM doc_schedule_blocks 
      WHERE user_id = :userId
        AND record_type = :recordType
        AND ((:recordType = 'weekly' AND period_start BETWEEN :startDate AND :endDate)
          OR (:recordType <> 'weekly' AND schedule_date BETWEEN :startDate AND :endDate))
        AND (:periodStart IS NULL OR period_start = :periodStart)
        AND is_deleted = 0
      ORDER BY schedule_date DESC, sequence ASC
    `;
    const [rows] = await this.pool.query(sql, { userId, startDate, endDate, recordType, periodStart: filters.periodStart || null });
    return rows.map(toBlock);
  }

  async listCalendarDates(userId) {
    const [rows] = await this.pool.query(`
      SELECT DATE_FORMAT(schedule_date, '%Y-%m-%d') AS date, COUNT(*) AS count
      FROM doc_schedule_blocks
      WHERE user_id = :userId AND is_deleted = 0 AND record_type = 'daily'
      GROUP BY schedule_date ORDER BY schedule_date DESC
    `, { userId });
    return rows.map(row => ({ date: row.date, count: Number(row.count) }));
  }

  async listPage(userId, page, pageSize) {
    const countSql = `
      SELECT COUNT(DISTINCT schedule_date) AS totalDates
      FROM doc_schedule_blocks
      WHERE user_id = :userId
        AND is_deleted = 0
        AND record_type = 'daily'
    `;
    const [countRows] = await this.pool.query(countSql, {
      userId
    });
    const totalDates = Number(countRows[0]?.totalDates || 0);
    const pagination = createPagination(page, pageSize, totalDates);

    if (totalDates === 0) {
      return {
        items: [],
        pagination
      };
    }

    const offset = (pagination.page - 1) * pagination.pageSize;
    const sql = `
      SELECT
        id,
        DATE_FORMAT(schedule_date, '%Y-%m-%d') AS schedule_date,
        block_type,
        content,
        completed,
        parent_category,
        category,
        todo_time,
        sequence,
        record_type,
        DATE_FORMAT(period_start, '%Y-%m-%d') AS period_start
      FROM doc_schedule_blocks
      WHERE user_id = :userId
        AND is_deleted = 0
        AND schedule_date IN (
          SELECT schedule_date
          FROM (
            SELECT DISTINCT schedule_date
            FROM doc_schedule_blocks
            WHERE user_id = :userId
              AND is_deleted = 0
              AND record_type = 'daily'
            ORDER BY schedule_date DESC
            LIMIT :pageSize OFFSET :offset
          ) AS selected_dates
        )
      ORDER BY schedule_date DESC, sequence ASC
    `;
    const [rows] = await this.pool.query(sql, {
      userId,
      pageSize: pagination.pageSize,
      offset
    });

    return {
      items: rows.map(toBlock),
      pagination
    };
  }

  async getDateRange(userId) {
    const [rows] = await this.pool.query(`SELECT DATE_FORMAT(MIN(schedule_date), '%Y-%m-%d') AS firstDate,
      DATE_FORMAT(MAX(schedule_date), '%Y-%m-%d') AS lastDate FROM doc_schedule_blocks
      WHERE user_id = :userId AND is_deleted = 0 AND record_type = 'daily'`, { userId });
    return { firstDate: rows[0]?.firstDate || null, lastDate: rows[0]?.lastDate || null };
  }

  async listWeeklyReports(userId) {
    const sql = `
      SELECT
        DATE_FORMAT(period_start, '%Y-%m-%d') AS period_start,
        COUNT(*) AS block_count,
        COALESCE(SUM(block_type = 'todo'), 0) AS todo_count,
        COALESCE(SUM(block_type = 'todo' AND completed = 1), 0) AS completed_todo_count,
        DATE_FORMAT(MAX(updated_at), '%Y-%m-%dT%H:%i:%s.000Z') AS updated_at
      FROM doc_schedule_blocks
      WHERE user_id = :userId AND is_deleted = 0 AND record_type = 'weekly'
      GROUP BY period_start
      ORDER BY period_start DESC
    `;
    const [rows] = await this.pool.query(sql, { userId });
    return rows.map((row) => ({
      period_start: normalizeDocSchedulePeriodStart(row.period_start),
      blockCount: Number(row.block_count || 0),
      todoCount: Number(row.todo_count || 0),
      completedTodoCount: Number(row.completed_todo_count || 0),
      updatedAt: row.updated_at || null
    }));
  }

  async create(userId, block) {
    ({ userId, payload: block } = resolveUserAndPayload(userId, block));
    const id = block.id || crypto.randomUUID();
    const record = normalizeRecord(block);
    const sql = `
      INSERT INTO doc_schedule_blocks (id, user_id, schedule_date, record_type, period_start, block_type, content, completed, parent_category, category, todo_time, sequence)
      VALUES (:id, :userId, :schedule_date, :record_type, :period_start, :block_type, :content, :completed, :parent_category, :category, :todo_time, :sequence)
    `;
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query(sql, {
        id,
        userId,
        schedule_date: record.schedule_date,
        record_type: record.record_type,
        period_start: record.period_start,
        block_type: block.block_type || "text",
        content: block.content || "",
        completed: block.completed ? 1 : 0,
        parent_category: block.parent_category || "默认",
        category: block.category || "常规",
        todo_time: block.todo_time || null,
        sequence: block.sequence || 0
      });
      const item = {
        id,
        user_id: userId,
        schedule_date: record.schedule_date,
        record_type: record.record_type,
        period_start: record.period_start,
        block_type: block.block_type || "text",
        content: block.content || "",
        completed: !!block.completed,
        parent_category: block.parent_category || "默认",
        category: block.category || "常规",
        todo_time: block.todo_time || null,
        sequence: block.sequence || 0
      };
      await captureReportSource(connection, userId, item, undefined, "create");
      await connection.commit();
      return item;
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }

  async update(userId, id, block) {
    if (block === undefined) {
      block = id;
      id = userId;
      userId = DEFAULT_USER_ID;
    }

    const currentSql = `SELECT *, DATE_FORMAT(schedule_date, '%Y-%m-%d') AS schedule_date,
      DATE_FORMAT(period_start, '%Y-%m-%d') AS period_start FROM doc_schedule_blocks
      WHERE id = :id AND user_id = :userId AND is_deleted = 0`;
    const [rows] = await this.pool.query(currentSql, { id, userId });
    if (!rows[0]) return null;
    const current = recoveryBlock(rows[0]);
    const record = normalizeRecord(block, current);
    const changes = { ...record, block_type: block.block_type ?? current.block_type, content: block.content ?? current.content,
      completed: block.completed === undefined ? current.completed : !!block.completed,
      parent_category: block.parent_category ?? current.parent_category, category: block.category ?? current.category,
      todo_time: block.todo_time === undefined ? current.todo_time : block.todo_time, sequence: block.sequence ?? current.sequence };
    const saved = await this.saveWithExpected(userId, id, changes, Object.fromEntries(Object.keys(changes).map(key => [key, current[key]])));
    if (saved?.conflict) throw Object.assign(new Error("云端记录已变化，请刷新后重试"), { status: 409 });
    return saved?.item || null;
  }

  async remove(userId, id) {
    if (id === undefined) { id = userId; userId = DEFAULT_USER_ID; }
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(`SELECT *, DATE_FORMAT(schedule_date, '%Y-%m-%d') AS schedule_date,
        DATE_FORMAT(period_start, '%Y-%m-%d') AS period_start FROM doc_schedule_blocks
        WHERE id = :id AND user_id = :userId AND is_deleted = 0 FOR UPDATE`, { id, userId });
      const block = rows[0];
      if (!block) { await connection.rollback(); return false; }
      await captureReportSource(connection, userId, { ...block, is_deleted: true }, undefined, "delete");
      const empty = !(block.content || "").trim() && !block.completed && !block.todo_time;
      await connection.query(empty ? "DELETE FROM doc_schedule_blocks WHERE id = :id AND user_id = :userId"
        : "UPDATE doc_schedule_blocks SET is_deleted = 1 WHERE id = :id AND user_id = :userId", { id, userId });
      await connection.commit();
      return true;
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }

  async reorder(userId, blocks) {
    ({ userId, payload: blocks } = resolveUserAndPayload(userId, blocks));
    if (!blocks.length) return true;
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(`SELECT *, DATE_FORMAT(schedule_date, '%Y-%m-%d') AS schedule_date,
        DATE_FORMAT(period_start, '%Y-%m-%d') AS period_start FROM doc_schedule_blocks
        WHERE user_id = :userId AND id IN (:ids) AND is_deleted = 0 ORDER BY id FOR UPDATE`, { userId, ids: blocks.map(item => item.id) });
      for (const value of blocks) {
        const current = rows.find(row => row.id === value.id);
        if (!current) continue;
        const item = { ...current, ...normalizeRecord({ schedule_date: value.schedule_date }, current), sequence: value.sequence };
        if (current.schedule_date !== item.schedule_date) {
          await captureReportSource(connection, userId, current, undefined, "move");
          await copyTransferredCategoryMeta(connection, userId, current, item);
          await captureReportSource(connection, userId, item, undefined, "move");
        }
        await connection.query(`UPDATE doc_schedule_blocks SET sequence = :sequence, schedule_date = :schedule_date,
          record_type = :record_type, period_start = :period_start WHERE id = :id AND user_id = :userId AND is_deleted = 0`, { ...item, userId });
      }
      await connection.commit();
      return true;
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }

}

export class MemoryDocScheduleStore {
  constructor() {
    this.blocks = new Map();
  }

  async saveWithExpected(userId, id, changes, expected) {
    const row = this.blocks.get(id);
    if (!row || row.user_id !== userId || row.is_deleted) return null;
    const current = recoveryBlock(row);
    if (recoveryConflict(current, changes, expected)) return { conflict: true, item: { ...current } };
    captureMemoryReportSource(this, userId, current, [...(this.categoryMetaStore?.metas.values() || [])], "before_edit");
    const item = { ...current, ...changes };
    Object.assign(item, normalizeRecord(item));
    this.categoryMetaStore?.copyOnReportMove(userId, current, item);
    this.blocks.set(id, item);
    captureMemoryReportSource(this, userId, item, [...(this.categoryMetaStore?.metas.values() || [])]);
    return { item: { ...item } };
  }

  async list(userId, startDate, endDate, filters = {}) {
    const start = new Date(startDate);
    const end = new Date(endDate);
    const recordType = filters.recordType || "daily";
    const list = Array.from(this.blocks.values())
      .filter((block) => {
        const date = recordType === "weekly" ? block.period_start : block.schedule_date;
        const d = new Date(date);
        return block.user_id === userId && block.record_type === recordType && d >= start && d <= end
          && (!filters.periodStart || block.period_start === filters.periodStart) && !block.is_deleted;
      });

    list.sort((a, b) => {
      if (a.schedule_date !== b.schedule_date) {
        return b.schedule_date.localeCompare(a.schedule_date);
      }
      return a.sequence - b.sequence;
    });

    return JSON.parse(JSON.stringify(list));
  }

  async listCalendarDates(userId) {
    const dates = new Map();
    for (const block of this.blocks.values()) {
      if (block.user_id !== userId || block.is_deleted || block.record_type !== "daily") continue;
      dates.set(block.schedule_date, (dates.get(block.schedule_date) || 0) + 1);
    }
    return [...dates].sort(([a], [b]) => b.localeCompare(a)).map(([date, count]) => ({ date, count }));
  }

  async listPage(userId, page, pageSize) {
    const visibleBlocks = Array.from(this.blocks.values()).filter((block) => {
      return block.user_id === userId
        && !block.is_deleted
        && block.record_type === "daily";
    });
    const sortedDates = [...new Set(visibleBlocks.map((block) => block.schedule_date))]
      .sort((a, b) => b.localeCompare(a));
    const pagination = createPagination(page, pageSize, sortedDates.length);
    const offset = (pagination.page - 1) * pagination.pageSize;
    const selectedDates = new Set(sortedDates.slice(offset, offset + pagination.pageSize));
    const list = visibleBlocks.filter((block) => selectedDates.has(block.schedule_date));

    list.sort((a, b) => {
      if (a.schedule_date !== b.schedule_date) {
        return b.schedule_date.localeCompare(a.schedule_date);
      }
      return a.sequence - b.sequence;
    });

    return {
      items: JSON.parse(JSON.stringify(list)),
      pagination
    };
  }

  async getDateRange(userId = DEFAULT_USER_ID) {
    const dates = await this.listCalendarDates(userId);
    return { firstDate: dates.at(-1)?.date || null, lastDate: dates[0]?.date || null };
  }

  async create(userId, block) {
    ({ userId, payload: block } = resolveUserAndPayload(userId, block));
    const id = block.id || crypto.randomUUID();
    const record = normalizeRecord(block);
    const newBlock = {
      id,
      user_id: userId,
      schedule_date: record.schedule_date,
      record_type: record.record_type,
      period_start: record.period_start,
      block_type: block.block_type || "text",
      content: block.content || "",
      completed: !!block.completed,
      parent_category: block.parent_category || "默认",
      category: block.category || "常规",
      todo_time: block.todo_time || null,
      sequence: block.sequence || 0,
      is_deleted: false
    };
    this.blocks.set(id, newBlock);
    captureMemoryReportSource(this, userId, newBlock, [], "create");
    return JSON.parse(JSON.stringify(newBlock));
  }

  async update(userId, id, block) {
    if (block === undefined) {
      block = id;
      id = userId;
      userId = DEFAULT_USER_ID;
    }

    if (!this.blocks.has(id) || this.blocks.get(id).user_id !== userId) {
      return null;
    }
    const current = this.blocks.get(id);
    const record = normalizeRecord(block, current);
    const updated = {
      ...current,
      schedule_date: record.schedule_date,
      record_type: record.record_type,
      period_start: record.period_start,
      block_type: block.block_type ?? current.block_type,
      content: block.content ?? current.content,
      completed: block.completed !== undefined ? !!block.completed : current.completed,
      parent_category: block.parent_category ?? current.parent_category,
      category: block.category ?? current.category,
      todo_time: block.todo_time ?? current.todo_time,
      sequence: block.sequence !== undefined ? block.sequence : current.sequence
    };
    captureMemoryReportSource(this, userId, current, [...(this.categoryMetaStore?.metas.values() || [])], "before_edit");
    this.categoryMetaStore?.copyOnReportMove(userId, current, updated);
    this.blocks.set(id, updated);
    captureMemoryReportSource(this, userId, updated, [...(this.categoryMetaStore?.metas.values() || [])]);
    return JSON.parse(JSON.stringify(updated));
  }

  async remove(userId, id) {
    if (id === undefined) {
      id = userId;
      userId = DEFAULT_USER_ID;
    }

    if (this.blocks.has(id) && this.blocks.get(id).user_id === userId) {
      const block = this.blocks.get(id);
      captureMemoryReportSource(this, userId, { ...block, is_deleted: true }, [...(this.categoryMetaStore?.metas.values() || [])], "delete");
      const isEmpty = (block.content || "").trim() === "" && !block.completed && !block.todo_time;
      if (isEmpty) {
        this.blocks.delete(id);
      } else {
        block.is_deleted = true;
        this.blocks.set(id, block);
      }
      return true;
    }
    return false;
  }

  async reorder(userId, blocks) {
    ({ userId, payload: blocks } = resolveUserAndPayload(userId, blocks));
    for (const item of blocks) {
      if (this.blocks.has(item.id) && this.blocks.get(item.id).user_id === userId) {
        const current = this.blocks.get(item.id);
        const record = normalizeRecord({ schedule_date: item.schedule_date }, current);
        if (current.schedule_date !== record.schedule_date) captureMemoryReportSource(this, userId, current, [...(this.categoryMetaStore?.metas.values() || [])], "move");
        current.sequence = item.sequence;
        current.schedule_date = record.schedule_date;
        current.record_type = record.record_type;
        current.period_start = record.period_start;
        this.blocks.set(item.id, current);
        captureMemoryReportSource(this, userId, current, [...(this.categoryMetaStore?.metas.values() || [])], "reorder");
      }
    }
    return true;
  }

  async listWeeklyReports(userId) {
    const reports = new Map();
    for (const block of this.blocks.values()) {
      if (block.user_id !== userId || block.is_deleted || block.record_type !== "weekly") continue;
      const report = reports.get(block.period_start) || {
        period_start: block.period_start, blockCount: 0, todoCount: 0, completedTodoCount: 0, updatedAt: null
      };
      report.blockCount++;
      if (block.block_type === "todo") {
        report.todoCount++;
        if (block.completed) report.completedTodoCount++;
      }
      reports.set(block.period_start, report);
    }
    return [...reports.values()].sort((a, b) => b.period_start.localeCompare(a.period_start));
  }
}
