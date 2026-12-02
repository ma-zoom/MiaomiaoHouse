export const LOGIN_LOG_STATUSES = ["success", "failed", "locked"];
export const LOGIN_LOG_RETENTION_DAYS = 90;

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

export function normalizeLoginLogStatus(value) {
  return LOGIN_LOG_STATUSES.includes(value) ? value : "";
}

function normalizePageSize(value) {
  const pageSize = Number.parseInt(value, 10);
  if (!Number.isFinite(pageSize) || pageSize < 1) {
    return DEFAULT_PAGE_SIZE;
  }
  return Math.min(pageSize, MAX_PAGE_SIZE);
}

function normalizePage(value) {
  const page = Number.parseInt(value, 10);
  if (!Number.isFinite(page) || page < 1) {
    return 1;
  }
  return page;
}

function isValidDateKey(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

// 将查询参数规整为统一的过滤条件
export function normalizeLoginLogFilters(query = {}) {
  const filters = {
    username: String(query.username || "").trim().slice(0, 32),
    status: normalizeLoginLogStatus(query.status),
    startDate: isValidDateKey(query.startDate) ? query.startDate : "",
    endDate: isValidDateKey(query.endDate) ? query.endDate : "",
    page: normalizePage(query.page),
    pageSize: normalizePageSize(query.pageSize)
  };

  if (!filters.username) {
    filters.username = "";
  }

  return filters;
}

export class MemoryLoginLogStore {
  constructor() {
    this.logs = [];
    this.nextId = 1;
  }

  async create(log) {
    const saved = {
      id: this.nextId,
      userId: log.userId ?? null,
      username: String(log.username || "").slice(0, 32),
      ipAddress: String(log.ipAddress || "").slice(0, 45),
      userAgent: String(log.userAgent || "").slice(0, 255),
      status: normalizeLoginLogStatus(log.status) || "failed",
      message: String(log.message || "").slice(0, 255),
      createdAt: new Date()
    };
    this.logs.push(saved);
    this.nextId += 1;
    return saved;
  }

  async list(filters = {}) {
    const normalized = normalizeLoginLogFilters(filters);
    const items = this.logs
      .filter((log) => matchesFilters(log, normalized))
      .sort((left, right) => right.id - left.id);

    const start = (normalized.page - 1) * normalized.pageSize;
    return {
      items: items.slice(start, start + normalized.pageSize),
      total: items.length,
      page: normalized.page,
      pageSize: normalized.pageSize
    };
  }

  async cleanOlderThan(date) {
    const threshold = date.getTime();
    const before = this.logs.length;
    this.logs = this.logs.filter((log) => log.createdAt.getTime() >= threshold);
    return before - this.logs.length;
  }
}

export class MySqlLoginLogStore {
  constructor(pool) {
    this.pool = pool;
  }

  async create(log) {
    await this.pool.execute(
      `INSERT INTO login_logs
        (user_id, username, ip_address, user_agent, status, message, created_at)
       VALUES
        (:userId, :username, :ipAddress, :userAgent, :status, :message, NOW(3))`,
      {
        userId: log.userId ?? null,
        username: String(log.username || "").slice(0, 32),
        ipAddress: String(log.ipAddress || "").slice(0, 45),
        userAgent: String(log.userAgent || "").slice(0, 255),
        status: normalizeLoginLogStatus(log.status) || "failed",
        message: String(log.message || "").slice(0, 255)
      }
    );
  }

  async list(filters = {}) {
    const normalized = normalizeLoginLogFilters(filters);
    const conditions = [];
    const params = {
      usernameLike: `%${normalized.username}%`,
      status: normalized.status,
      startDateTime: normalized.startDate ? `${normalized.startDate} 00:00:00` : null,
      endDateTime: normalized.endDate ? `${normalized.endDate} 23:59:59.999` : null
    };

    if (normalized.username) {
      conditions.push("username LIKE :usernameLike");
    }
    if (normalized.status) {
      conditions.push("status = :status");
    }
    if (params.startDateTime) {
      conditions.push("created_at >= :startDateTime");
    }
    if (params.endDateTime) {
      conditions.push("created_at <= :endDateTime");
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const [countRows] = await this.pool.execute(
      `SELECT COUNT(*) AS total FROM login_logs ${whereSql}`,
      params
    );

    const offset = (normalized.page - 1) * normalized.pageSize;
    const [rows] = await this.pool.execute(
      `SELECT id, user_id, username, ip_address, user_agent, status, message, created_at
         FROM login_logs ${whereSql}
        ORDER BY id DESC
        LIMIT ${normalized.pageSize} OFFSET ${offset}`,
      params
    );

    return {
      items: rows.map(mapLoginLogRow),
      total: Number(countRows[0]?.total ?? 0),
      page: normalized.page,
      pageSize: normalized.pageSize
    };
  }

  async cleanOlderThan(date) {
    const [result] = await this.pool.execute(
      "DELETE FROM login_logs WHERE created_at < :threshold",
      { threshold: date }
    );
    return result.affectedRows;
  }
}

function matchesFilters(log, filters) {
  if (filters.username && !log.username.toLowerCase().includes(filters.username.toLowerCase())) {
    return false;
  }
  if (filters.status && log.status !== filters.status) {
    return false;
  }
  if (filters.startDate) {
    const start = new Date(`${filters.startDate}T00:00:00`);
    if (log.createdAt.getTime() < start.getTime()) {
      return false;
    }
  }
  if (filters.endDate) {
    const end = new Date(`${filters.endDate}T23:59:59.999`);
    if (log.createdAt.getTime() > end.getTime()) {
      return false;
    }
  }
  return true;
}

function mapLoginLogRow(row) {
  return {
    id: Number(row.id),
    userId: row.user_id !== null ? Number(row.user_id) : null,
    username: row.username,
    ipAddress: row.ip_address ?? "",
    userAgent: row.user_agent ?? "",
    status: row.status,
    message: row.message ?? "",
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString()
  };
}
