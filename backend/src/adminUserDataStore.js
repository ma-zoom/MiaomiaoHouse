import { adminAgendaTodos } from "./agendaAdmin.js";

const DATA_TYPES = new Set(["overview", "daily", "todo", "accounting"]);

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function dateKey(value) {
  const text = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const [year, month, day] = text.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? text
    : "";
}

function localDateKey(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dateDaysAgo(now, days) {
  const date = new Date(now);
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - days);
  return localDateKey(date);
}

function positiveInteger(value, fallback, maximum = Number.MAX_SAFE_INTEGER) {
  if (value === undefined || value === null || value === "") return fallback;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1 || number > maximum) return null;
  return number;
}

export function normalizeAdminUserDataQuery(query = {}, now = new Date()) {
  const type = String(query.type || "overview").trim();
  if (!DATA_TYPES.has(type)) throw badRequest("数据类型不正确。");

  const startDate = query.startDate ? dateKey(query.startDate) : dateDaysAgo(now, 29);
  const endDate = query.endDate ? dateKey(query.endDate) : localDateKey(now);
  if (!startDate || !endDate) throw badRequest("日期范围不正确。");
  if (startDate > endDate) throw badRequest("开始日期不能晚于结束日期。");

  const userId = positiveInteger(query.userId, null);
  if (query.userId && userId === null) throw badRequest("用户编号不正确。");
  const page = positiveInteger(query.page, 1);
  const pageSize = positiveInteger(query.pageSize, 30, 100);
  if (page === null) throw badRequest("页码不正确。");
  if (pageSize === null) throw badRequest("每页条数需为 1-100。");

  return { type, userId, startDate, endDate, page, pageSize };
}

function toUser(row) {
  return {
    userId: Number(row.userId),
    username: row.username,
    displayName: row.displayName || row.username,
    role: row.role,
    status: row.status
  };
}

function pagination(page, pageSize, total) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return {
    page,
    pageSize,
    total,
    totalPages,
    hasPrevious: page > 1,
    hasNext: page < totalPages
  };
}

function addMoney(left, right) {
  const toCents = (value) => {
    const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value || "0"));
    if (!match) return 0n;
    const cents = BigInt(match[2]) * 100n + BigInt((match[3] || "").padEnd(2, "0"));
    return match[1] ? -cents : cents;
  };
  const cents = toCents(left) + toCents(right);
  const sign = cents < 0n ? "-" : "";
  const absolute = cents < 0n ? -cents : cents;
  return `${sign}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}

export class MySqlAdminUserDataStore {
  constructor(pool, agendaStore = null) {
    this.pool = pool;
    this.agendaStore = agendaStore;
  }

  async query(filters) {
    if (filters.type === "overview") return this.overview(filters);
    if (filters.type === "daily") return this.daily(filters);
    if (filters.type === "todo") return this.todos(filters);
    return this.accounting(filters);
  }

  async overview({ userId, startDate, endDate }) {
    const counts = this.agendaStore && await adminAgendaTodos(this.agendaStore, this.pool, { userId, startDate, endDate }, true);
    const [rows] = await this.pool.query(
      `SELECT account.id AS userId, account.username, account.display_name AS displayName,
              account.role, account.status,
              COALESCE(daily_data.recordCount, 0) AS dailyRecordCount,
              COALESCE(daily_data.dayCount, 0) AS dailyDayCount,
              COALESCE(todo_data.recordCount, 0) AS todoCount,
              COALESCE(todo_data.completedCount, 0) AS completedTodoCount,
              COALESCE(accounting_data.recordCount, 0) AS accountingCount,
              COALESCE(accounting_data.income, 0) AS income,
              COALESCE(accounting_data.expense, 0) AS expense
         FROM users AS account
         LEFT JOIN (
           SELECT user_id, COUNT(*) AS recordCount, COUNT(DISTINCT schedule_date) AS dayCount
             FROM doc_schedule_blocks
            WHERE is_deleted = 0 AND record_type = 'daily'
              AND schedule_date BETWEEN :startDate AND :endDate
            GROUP BY user_id
         ) AS daily_data ON daily_data.user_id = account.id
         LEFT JOIN (
           ${counts ? "SELECT NULL AS userId, 0 AS recordCount, 0 AS completedCount WHERE 0" : `
           SELECT workspace.owner_user_id AS userId, COUNT(*) AS recordCount,
                  SUM(CASE WHEN todo.completed = 1 THEN 1 ELSE 0 END) AS completedCount
             FROM personal_todos AS todo
             JOIN personal_todo_workspaces AS workspace ON workspace.id = todo.workspace_id
            WHERE todo.is_deleted = 0 AND todo.todo_date BETWEEN :startDate AND :endDate
            GROUP BY workspace.owner_user_id`}
         ) AS todo_data ON todo_data.userId = account.id
         LEFT JOIN (
           SELECT book.owner_user_id AS userId, COUNT(*) AS recordCount,
                  SUM(CASE WHEN transaction_row.kind = 'income' THEN transaction_row.amount ELSE 0 END) AS income,
                  SUM(CASE WHEN transaction_row.kind = 'expense' THEN transaction_row.amount ELSE 0 END) AS expense
             FROM accounting_transactions AS transaction_row
             JOIN accounting_books AS book ON book.id = transaction_row.book_id
            WHERE transaction_row.is_deleted = 0
              AND transaction_row.transaction_date BETWEEN :startDate AND :endDate
            GROUP BY book.owner_user_id
         ) AS accounting_data ON accounting_data.userId = account.id
        WHERE (:userId IS NULL OR account.id = :userId)
        ORDER BY CASE WHEN account.role = 'super_admin' THEN 0 ELSE 1 END, account.id`,
      { userId, startDate, endDate }
    );

    const items = rows.map((row) => ({
      ...toUser(row),
      dailyRecordCount: Number(row.dailyRecordCount || 0),
      dailyDayCount: Number(row.dailyDayCount || 0),
      todoCount: counts?.get(Number(row.userId))?.todoCount ?? Number(row.todoCount || 0),
      completedTodoCount: counts?.get(Number(row.userId))?.completedTodoCount ?? Number(row.completedTodoCount || 0),
      accountingCount: Number(row.accountingCount || 0),
      income: String(row.income || "0.00"),
      expense: String(row.expense || "0.00")
    }));
    const totals = items.reduce((result, item) => ({
      userCount: result.userCount + 1,
      dailyRecordCount: result.dailyRecordCount + item.dailyRecordCount,
      dailyDayCount: result.dailyDayCount + item.dailyDayCount,
      todoCount: result.todoCount + item.todoCount,
      completedTodoCount: result.completedTodoCount + item.completedTodoCount,
      accountingCount: result.accountingCount + item.accountingCount,
      income: addMoney(result.income, item.income),
      expense: addMoney(result.expense, item.expense)
    }), {
      userCount: 0, dailyRecordCount: 0, dailyDayCount: 0,
      todoCount: 0, completedTodoCount: 0, accountingCount: 0,
      income: "0.00", expense: "0.00"
    });
    return { items, totals };
  }

  async daily(filters) {
    const params = this.pageParams(filters);
    const [countRows] = await this.pool.query(
      `SELECT COUNT(*) AS total
         FROM doc_schedule_blocks AS block
        WHERE block.is_deleted = 0 AND block.record_type = 'daily'
          AND block.schedule_date BETWEEN :startDate AND :endDate
          AND (:userId IS NULL OR block.user_id = :userId)`,
      params
    );
    const total = Number(countRows[0]?.total || 0);
    const [rows] = await this.pool.query(
      `SELECT block.id, account.id AS userId, account.username,
              account.display_name AS displayName, account.role, account.status,
              DATE_FORMAT(block.schedule_date, '%Y-%m-%d') AS recordDate,
              block.block_type AS blockType, block.content, block.completed,
              block.parent_category AS parentCategory, block.category,
              block.todo_time AS todoTime, block.sequence,
              block.created_at AS createdAt, block.updated_at AS updatedAt
         FROM doc_schedule_blocks AS block
         JOIN users AS account ON account.id = block.user_id
        WHERE block.is_deleted = 0 AND block.record_type = 'daily'
          AND block.schedule_date BETWEEN :startDate AND :endDate
          AND (:userId IS NULL OR block.user_id = :userId)
        ORDER BY block.schedule_date DESC, account.id, block.sequence, block.id
        LIMIT :limit OFFSET :offset`,
      params
    );
    return {
      items: rows.map((row) => ({ ...toUser(row), id: row.id, recordDate: row.recordDate,
        blockType: row.blockType, content: row.content, completed: !!row.completed,
        parentCategory: row.parentCategory, category: row.category, todoTime: row.todoTime,
        sequence: Number(row.sequence || 0), createdAt: row.createdAt, updatedAt: row.updatedAt })),
      pagination: pagination(filters.page, filters.pageSize, total)
    };
  }

  async todos(filters) {
    const params = this.pageParams(filters);
    if (this.agendaStore) {
      const all = await adminAgendaTodos(this.agendaStore, this.pool, filters);
      const items = all.slice(params.offset, params.offset + params.limit);
      const ids = [...new Set(items.map(item => item.creatorUserId).filter(Boolean))];
      const [creators] = ids.length ? await this.pool.query(
        "SELECT id, username, display_name FROM users WHERE id IN (:ids)", { ids }) : [[]];
      for (const item of items) {
        const creator = creators.find(user => Number(user.id) === item.creatorUserId);
        item.creatorUsername = creator?.username || "";
        item.creatorDisplayName = creator?.display_name || item.creatorUsername;
        delete item.sortOrder;
      }
      return { items, pagination: pagination(filters.page, filters.pageSize, all.length) };
    }
    const [countRows] = await this.pool.query(
      `SELECT COUNT(*) AS total
         FROM personal_todos AS todo
         JOIN personal_todo_workspaces AS workspace ON workspace.id = todo.workspace_id
        WHERE todo.is_deleted = 0 AND todo.todo_date BETWEEN :startDate AND :endDate
          AND (:userId IS NULL OR workspace.owner_user_id = :userId)`,
      params
    );
    const total = Number(countRows[0]?.total || 0);
    const [rows] = await this.pool.query(
      `SELECT todo.id, owner.id AS userId, owner.username,
              owner.display_name AS displayName, owner.role, owner.status,
              workspace.id AS workspaceId, workspace.name AS workspaceName,
              workspace.workspace_type AS workspaceType,
              DATE_FORMAT(todo.todo_date, '%Y-%m-%d') AS recordDate,
              todo.quadrant, todo.content, todo.completed, todo.overflow_mode AS overflowMode,
              DATE_FORMAT(todo.carryover_since, '%Y-%m-%d') AS carryoverSince,
              creator.id AS creatorUserId, creator.username AS creatorUsername,
              creator.display_name AS creatorDisplayName,
              todo.created_at AS createdAt, todo.updated_at AS updatedAt
         FROM personal_todos AS todo
         JOIN personal_todo_workspaces AS workspace ON workspace.id = todo.workspace_id
         JOIN users AS owner ON owner.id = workspace.owner_user_id
         LEFT JOIN users AS creator ON creator.id = todo.created_by_user_id
        WHERE todo.is_deleted = 0 AND todo.todo_date BETWEEN :startDate AND :endDate
          AND (:userId IS NULL OR workspace.owner_user_id = :userId)
        ORDER BY todo.todo_date DESC, owner.id, todo.quadrant, todo.sort_order, todo.id
        LIMIT :limit OFFSET :offset`,
      params
    );
    return {
      items: rows.map((row) => ({ ...toUser(row), id: Number(row.id), recordDate: row.recordDate,
        workspaceId: Number(row.workspaceId), workspaceName: row.workspaceName,
        workspaceType: row.workspaceType, quadrant: row.quadrant == null ? null : Number(row.quadrant), content: row.content,
        completed: !!row.completed, overflowMode: row.overflowMode, carryoverSince: row.carryoverSince,
        creatorUserId: row.creatorUserId ? Number(row.creatorUserId) : null,
        creatorUsername: row.creatorUsername || "", creatorDisplayName: row.creatorDisplayName || row.creatorUsername || "",
        createdAt: row.createdAt, updatedAt: row.updatedAt })),
      pagination: pagination(filters.page, filters.pageSize, total)
    };
  }

  async accounting(filters) {
    const params = this.pageParams(filters);
    const [countRows] = await this.pool.query(
      `SELECT COUNT(*) AS total
         FROM accounting_transactions AS transaction_row
         JOIN accounting_books AS book ON book.id = transaction_row.book_id
        WHERE transaction_row.is_deleted = 0
          AND transaction_row.transaction_date BETWEEN :startDate AND :endDate
          AND (:userId IS NULL OR book.owner_user_id = :userId)`,
      params
    );
    const total = Number(countRows[0]?.total || 0);
    const [rows] = await this.pool.query(
      `SELECT transaction_row.id, owner.id AS userId, owner.username,
              owner.display_name AS displayName, owner.role, owner.status,
              book.id AS bookId, book.name AS bookName, book.base_currency AS currency,
              transaction_row.kind, transaction_row.amount,
              DATE_FORMAT(transaction_row.transaction_date, '%Y-%m-%d') AS recordDate,
              TIME_FORMAT(transaction_row.transaction_time, '%H:%i') AS recordTime,
              category.name AS categoryName, account.name AS accountName,
              transaction_row.note, creator.id AS creatorUserId,
              creator.username AS creatorUsername, creator.display_name AS creatorDisplayName,
              transaction_row.created_at AS createdAt, transaction_row.updated_at AS updatedAt
         FROM accounting_transactions AS transaction_row
         JOIN accounting_books AS book ON book.id = transaction_row.book_id
         JOIN users AS owner ON owner.id = book.owner_user_id
         JOIN accounting_categories AS category ON category.id = transaction_row.category_id
         LEFT JOIN accounting_accounts AS account ON account.id = transaction_row.account_id
         LEFT JOIN users AS creator ON creator.id = transaction_row.created_by_user_id
        WHERE transaction_row.is_deleted = 0
          AND transaction_row.transaction_date BETWEEN :startDate AND :endDate
          AND (:userId IS NULL OR book.owner_user_id = :userId)
        ORDER BY transaction_row.transaction_date DESC, transaction_row.transaction_time DESC,
                 owner.id, transaction_row.id DESC
        LIMIT :limit OFFSET :offset`,
      params
    );
    return {
      items: rows.map((row) => ({ ...toUser(row), id: Number(row.id), recordDate: row.recordDate,
        recordTime: row.recordTime, bookId: Number(row.bookId), bookName: row.bookName,
        currency: row.currency, kind: row.kind, amount: String(row.amount),
        categoryName: row.categoryName, accountName: row.accountName || "", note: row.note || "",
        creatorUserId: row.creatorUserId ? Number(row.creatorUserId) : null,
        creatorUsername: row.creatorUsername || "", creatorDisplayName: row.creatorDisplayName || row.creatorUsername || "",
        createdAt: row.createdAt, updatedAt: row.updatedAt })),
      pagination: pagination(filters.page, filters.pageSize, total)
    };
  }

  pageParams({ userId, startDate, endDate, page, pageSize }) {
    return { userId, startDate, endDate, limit: pageSize, offset: (page - 1) * pageSize };
  }
}
