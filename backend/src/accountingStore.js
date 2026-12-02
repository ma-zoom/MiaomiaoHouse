const ACCOUNTING_KINDS = new Set(["expense", "income"]);
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_PATTERN = /^\d{4}-\d{2}$/;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
const CLIENT_REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const AMOUNT_PATTERN = /^\d{1,16}(?:\.\d{1,2})?$/;

export const DEFAULT_ACCOUNTING_CATEGORIES = Object.freeze([
  { kind: "expense", name: "餐饮", icon: "Utensils", colorToken: "orange", sortOrder: 10 },
  { kind: "expense", name: "咖啡", icon: "Coffee", colorToken: "amber", sortOrder: 15 },
  { kind: "expense", name: "交通", icon: "BusFront", colorToken: "blue", sortOrder: 20 },
  { kind: "expense", name: "购物", icon: "ShoppingBag", colorToken: "violet", sortOrder: 30 },
  { kind: "expense", name: "日用", icon: "Package", colorToken: "cyan", sortOrder: 40 },
  { kind: "expense", name: "居住", icon: "House", colorToken: "amber", sortOrder: 50 },
  { kind: "expense", name: "娱乐", icon: "Gamepad2", colorToken: "pink", sortOrder: 60 },
  { kind: "expense", name: "医疗", icon: "HeartPulse", colorToken: "rose", sortOrder: 70 },
  { kind: "expense", name: "学习", icon: "BookOpen", colorToken: "indigo", sortOrder: 80 },
  { kind: "expense", name: "人情", icon: "Gift", colorToken: "red", sortOrder: 90 },
  { kind: "expense", name: "其他", icon: "Ellipsis", colorToken: "slate", sortOrder: 100 },
  { kind: "income", name: "工资", icon: "BriefcaseBusiness", colorToken: "emerald", sortOrder: 10 },
  { kind: "income", name: "奖金", icon: "BadgeDollarSign", colorToken: "green", sortOrder: 20 },
  { kind: "income", name: "理财", icon: "ChartNoAxesCombined", colorToken: "teal", sortOrder: 30 },
  { kind: "income", name: "其他", icon: "Ellipsis", colorToken: "slate", sortOrder: 40 }
]);

export const DEFAULT_ACCOUNTING_ACCOUNTS = Object.freeze([
  { name: "微信支付", accountType: "payment", icon: "MessageCircle", sortOrder: 10 },
  { name: "支付宝", accountType: "payment", icon: "Smartphone", sortOrder: 20 },
  { name: "银行卡", accountType: "bank", icon: "CreditCard", sortOrder: 30 },
  { name: "现金", accountType: "cash", icon: "WalletCards", sortOrder: 40 }
]);

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function conflict(message = "账单已被其他操作修改，请刷新后重试。") {
  const error = new Error(message);
  error.status = 409;
  error.code = "ACCOUNTING_REVISION_CONFLICT";
  return error;
}

function isValidDate(value) {
  if (!DATE_PATTERN.test(String(value || ""))) return false;
  const [year, month, day] = String(value).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

export function normalizeAccountingDate(value) {
  const date = String(value || "").trim();
  if (!isValidDate(date)) throw badRequest("账单日期不正确。");
  return date;
}

export function normalizeAccountingMonth(value) {
  const month = String(value || "").trim();
  if (!MONTH_PATTERN.test(month) || !isValidDate(`${month}-01`)) {
    throw badRequest("账单月份不正确。");
  }
  return month;
}

function normalizeKind(value) {
  const kind = String(value || "").trim();
  if (!ACCOUNTING_KINDS.has(kind)) throw badRequest("收支类型不正确。");
  return kind;
}

export function normalizeAccountingAmount(value) {
  const amount = String(value ?? "").trim();
  if (!AMOUNT_PATTERN.test(amount)) throw badRequest("金额必须大于 0，且最多保留两位小数。");
  const [integerPart, decimalPart = ""] = amount.split(".");
  const cents = BigInt(integerPart) * 100n + BigInt((decimalPart + "00").slice(0, 2));
  if (cents <= 0n || cents > 999999999999999999n) {
    throw badRequest("金额必须大于 0，且不能超过 9999999999999999.99 元。");
  }
  return `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
}

function normalizeTime(value) {
  const time = String(value || "").trim();
  if (!TIME_PATTERN.test(time)) throw badRequest("账单时间不正确。");
  return time.length === 5 ? `${time}:00` : time;
}

function normalizeId(value, label, { optional = false } = {}) {
  if (optional && (value === undefined || value === null || value === "")) return null;
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw badRequest(`${label}不正确。`);
  return id;
}

function normalizeRevision(value) {
  const revision = Number(value);
  if (!Number.isSafeInteger(revision) || revision < 1) throw badRequest("账单版本不正确。");
  return revision;
}

function normalizeClientRequestId(value) {
  const id = String(value || "").trim();
  if (!CLIENT_REQUEST_ID_PATTERN.test(id)) throw badRequest("请求标识不正确。");
  return id;
}

function normalizeNote(value) {
  const note = String(value || "").trim();
  if (note.length > 500) throw badRequest("备注不能超过 500 个字符。");
  return note;
}

function normalizeTransactionInput(input = {}, current = null) {
  const get = (camel, snake, fallback) => {
    if (input[camel] !== undefined) return input[camel];
    if (input[snake] !== undefined) return input[snake];
    return fallback;
  };
  return {
    kind: normalizeKind(get("kind", "kind", current?.kind)),
    amount: normalizeAccountingAmount(get("amount", "amount", current?.amount)),
    transactionDate: normalizeAccountingDate(
      get("transactionDate", "transaction_date", current?.transaction_date)
    ),
    transactionTime: normalizeTime(
      get("transactionTime", "transaction_time", current?.transaction_time || "00:00")
    ),
    categoryId: normalizeId(
      get("categoryId", "category_id", current?.category_id),
      "分类"
    ),
    accountId: normalizeId(
      get("accountId", "account_id", current?.account_id),
      "账户",
      { optional: true }
    ),
    note: normalizeNote(get("note", "note", current?.note || ""))
  };
}

function normalizeMoneyText(value) {
  const text = String(value ?? "0").trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) return "0.00";
  return centsToMoney(moneyToCents(text));
}

function moneyToCents(value) {
  const [integerPart, decimalPart = "00"] = String(value).split(".");
  return BigInt(integerPart) * 100n + BigInt((decimalPart + "00").slice(0, 2));
}

function centsToMoney(value) {
  return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
}

function dateText(value) {
  if (typeof value === "string") return value.slice(0, 10);
  if (value instanceof Date) {
    const pad = (number) => String(number).padStart(2, "0");
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return String(value || "").slice(0, 10);
}

function timeText(value) {
  return String(value || "00:00").slice(0, 5);
}

function toBook(row) {
  return {
    id: Number(row.id),
    ownerUserId: Number(row.owner_user_id || row.ownerUserId || 0),
    name: row.name,
    baseCurrency: row.base_currency || row.baseCurrency || "CNY",
    isShared: row.isShared === true,
    memberRole: row.member_role || row.memberRole || "owner"
  };
}

function isMamaUser(user) {
  return String(user?.username || "").trim().toUpperCase() === "MAMA";
}

function toCategory(row) {
  return {
    id: Number(row.id),
    kind: row.kind,
    name: row.name,
    icon: row.icon,
    colorToken: row.color_token,
    sortOrder: Number(row.sort_order || 0)
  };
}

function toAccount(row) {
  return {
    id: Number(row.id),
    name: row.name,
    accountType: row.account_type,
    icon: row.icon,
    sortOrder: Number(row.sort_order || 0)
  };
}

function toTransaction(row) {
  return {
    id: Number(row.id),
    kind: row.kind,
    amount: String(row.amount),
    transaction_date: dateText(row.transaction_date),
    transaction_time: timeText(row.transaction_time),
    category_id: Number(row.category_id),
    category_name: row.category_name || "未分类",
    category_icon: row.category_icon || "CircleHelp",
    category_color_token: row.category_color_token || "slate",
    account_id: row.account_id === null || row.account_id === undefined ? null : Number(row.account_id),
    account_name: row.account_name || "",
    account_icon: row.account_icon || "WalletCards",
    note: row.note || "",
    created_by_user_id: Number(row.created_by_user_id || row.userId || 0),
    updated_by_user_id: Number(row.updated_by_user_id || row.created_by_user_id || row.userId || 0),
    revision: Number(row.revision || 1),
    created_at: row.created_at || null,
    updated_at: row.updated_at || null
  };
}

function summarize(items) {
  let expense = 0n;
  let income = 0n;
  for (const item of items) {
    const cents = moneyToCents(item.amount);
    if (item.kind === "income") income += cents;
    else expense += cents;
  }
  return {
    expense: centsToMoney(expense),
    income: centsToMoney(income),
    net: `${income >= expense ? "" : "-"}${centsToMoney(income >= expense ? income - expense : expense - income)}`,
    count: items.length
  };
}

function transactionMatchesData(item, data) {
  return item.kind === data.kind
    && item.amount === data.amount
    && item.transaction_date === data.transactionDate
    && timeText(item.transaction_time) === timeText(data.transactionTime)
    && Number(item.category_id) === Number(data.categoryId)
    && (item.account_id === null ? null : Number(item.account_id)) === data.accountId
    && String(item.note || "") === data.note;
}

const TRANSACTION_SELECT = `
  transaction_row.id, transaction_row.kind, transaction_row.amount,
  DATE_FORMAT(transaction_row.transaction_date, '%Y-%m-%d') AS transaction_date,
  TIME_FORMAT(transaction_row.transaction_time, '%H:%i:%s') AS transaction_time,
  transaction_row.category_id, category.name AS category_name, category.icon AS category_icon,
  category.color_token AS category_color_token,
  transaction_row.account_id, account.name AS account_name, account.icon AS account_icon,
  transaction_row.note, transaction_row.created_by_user_id, transaction_row.updated_by_user_id,
  transaction_row.revision, transaction_row.created_at, transaction_row.updated_at
`;

export class MySqlAccountingStore {
  constructor(pool) {
    this.pool = pool;
    this.schemaReadyPromise = null;
  }

  async ensureSchema() {
    if (!this.schemaReadyPromise) {
      this.schemaReadyPromise = this.ensureSchemaInternal().catch((error) => {
        this.schemaReadyPromise = null;
        throw error;
      });
    }
    return this.schemaReadyPromise;
  }

  async ensureSchemaInternal() {
    await this.pool.query(`CREATE TABLE IF NOT EXISTS accounting_books (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      owner_user_id BIGINT UNSIGNED NOT NULL,
      name VARCHAR(96) NOT NULL,
      base_currency CHAR(3) NOT NULL DEFAULT 'CNY',
      status VARCHAR(16) NOT NULL DEFAULT 'active',
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      UNIQUE KEY uk_accounting_books_owner (owner_user_id),
      INDEX idx_accounting_books_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS accounting_book_members (
      book_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      member_role VARCHAR(16) NOT NULL DEFAULT 'editor',
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      added_by_user_id BIGINT UNSIGNED NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (book_id, user_id),
      INDEX idx_accounting_book_member_user (user_id, is_active)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS accounting_categories (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      book_id BIGINT UNSIGNED NOT NULL,
      kind VARCHAR(16) NOT NULL,
      name VARCHAR(48) NOT NULL,
      icon VARCHAR(64) NOT NULL DEFAULT 'CircleHelp',
      color_token VARCHAR(24) NOT NULL DEFAULT 'slate',
      sort_order INT NOT NULL DEFAULT 0,
      is_archived TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      UNIQUE KEY uk_accounting_category_name (book_id, kind, name),
      INDEX idx_accounting_categories_order (book_id, kind, is_archived, sort_order)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS accounting_accounts (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      book_id BIGINT UNSIGNED NOT NULL,
      name VARCHAR(48) NOT NULL,
      account_type VARCHAR(24) NOT NULL DEFAULT 'other',
      icon VARCHAR(64) NOT NULL DEFAULT 'WalletCards',
      sort_order INT NOT NULL DEFAULT 0,
      is_archived TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      UNIQUE KEY uk_accounting_account_name (book_id, name),
      INDEX idx_accounting_accounts_order (book_id, is_archived, sort_order)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS accounting_transactions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      book_id BIGINT UNSIGNED NOT NULL,
      created_by_user_id BIGINT UNSIGNED NOT NULL,
      updated_by_user_id BIGINT UNSIGNED NOT NULL,
      kind VARCHAR(16) NOT NULL,
      amount DECIMAL(18,2) NOT NULL,
      transaction_date DATE NOT NULL,
      transaction_time TIME NOT NULL,
      category_id BIGINT UNSIGNED NOT NULL,
      account_id BIGINT UNSIGNED NULL,
      note VARCHAR(500) NOT NULL DEFAULT '',
      client_request_id VARCHAR(64) NOT NULL,
      revision INT UNSIGNED NOT NULL DEFAULT 1,
      is_deleted TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      UNIQUE KEY uk_accounting_transaction_request (book_id, client_request_id),
      INDEX idx_accounting_transactions_day (book_id, is_deleted, transaction_date, transaction_time, id),
      INDEX idx_accounting_transactions_category (book_id, category_id, transaction_date),
      INDEX idx_accounting_transactions_account (book_id, account_id, transaction_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS accounting_activity_logs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      book_id BIGINT UNSIGNED NOT NULL,
      transaction_id BIGINT UNSIGNED NULL,
      actor_user_id BIGINT UNSIGNED NOT NULL,
      action VARCHAR(24) NOT NULL,
      before_json JSON NULL,
      after_json JSON NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      INDEX idx_accounting_activity_book (book_id, created_at),
      INDEX idx_accounting_activity_transaction (transaction_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await this.pool.query(`INSERT INTO accounting_book_members
      (book_id, user_id, member_role, is_active, added_by_user_id)
      SELECT id, owner_user_id, 'owner', 1, owner_user_id FROM accounting_books
      ON DUPLICATE KEY UPDATE member_role = 'owner', is_active = 1`);
  }

  async ensureBook(user) {
    await this.ensureSchema();
    const userId = Number(user?.id);
    const displayName = String(user?.displayName || user?.username || "用户").trim();
    const bookName = isMamaUser(user) ? "MAMA 共同账本" : `${displayName}的日常账本`;
    await this.pool.query(
      `INSERT INTO accounting_books (owner_user_id, name, base_currency, status)
       VALUES (:userId, :name, 'CNY', 'active')
       ON DUPLICATE KEY UPDATE name = VALUES(name), status = 'active'`,
      { userId, name: bookName }
    );
    const [rows] = await this.pool.query(
      `SELECT id, owner_user_id, name, base_currency FROM accounting_books
        WHERE owner_user_id = :userId AND status = 'active' LIMIT 1`,
      { userId }
    );
    const book = rows[0];
    await this.pool.query(
      `INSERT INTO accounting_book_members
        (book_id, user_id, member_role, is_active, added_by_user_id)
       VALUES (:bookId, :userId, 'owner', 1, :userId)
       ON DUPLICATE KEY UPDATE member_role = 'owner', is_active = 1`,
      { bookId: book.id, userId }
    );
    for (const category of DEFAULT_ACCOUNTING_CATEGORIES) {
      await this.pool.query(
        `INSERT INTO accounting_categories
          (book_id, kind, name, icon, color_token, sort_order, is_archived)
         VALUES (:bookId, :kind, :name, :icon, :colorToken, :sortOrder, 0)
         ON DUPLICATE KEY UPDATE icon = VALUES(icon), color_token = VALUES(color_token)`,
        { bookId: book.id, ...category }
      );
    }
    for (const account of DEFAULT_ACCOUNTING_ACCOUNTS) {
      await this.pool.query(
        `INSERT INTO accounting_accounts
          (book_id, name, account_type, icon, sort_order, is_archived)
         VALUES (:bookId, :name, :accountType, :icon, :sortOrder, 0)
         ON DUPLICATE KEY UPDATE icon = VALUES(icon), account_type = VALUES(account_type)`,
        { bookId: book.id, ...account }
      );
    }
    return { ...toBook(book), isShared: isMamaUser(user), memberRole: "owner" };
  }

  async getActiveBookForUser(user) {
    await this.ensureSchema();
    const userId = Number(user?.id);
    if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error("Invalid user");
    if (isMamaUser(user)) return this.ensureBook(user);

    const [rows] = await this.pool.query(
      `SELECT book.id, book.owner_user_id, book.name, book.base_currency, member.member_role
         FROM accounting_book_members AS member
         JOIN accounting_books AS book ON book.id = member.book_id AND book.status = 'active'
         JOIN users AS owner_account
           ON owner_account.id = book.owner_user_id AND UPPER(owner_account.username) = 'MAMA'
        WHERE member.user_id = :userId AND member.is_active = 1
        ORDER BY book.id ASC LIMIT 1`,
      { userId }
    );
    if (rows.length) return { ...toBook(rows[0]), isShared: true, memberRole: rows[0].member_role };
    return this.ensureBook(user);
  }

  async getBookMembers(bookId) {
    await this.ensureSchema();
    const [rows] = await this.pool.query(
      `SELECT member.user_id, member.member_role, account.username, account.display_name, account.status
         FROM accounting_book_members AS member
         JOIN users AS account ON account.id = member.user_id
        WHERE member.book_id = :bookId AND member.is_active = 1
        ORDER BY CASE WHEN member.member_role = 'owner' THEN 0 ELSE 1 END, account.id ASC`,
      { bookId }
    );
    return rows.map((row) => ({
      userId: Number(row.user_id),
      username: row.username,
      displayName: row.display_name || row.username,
      role: row.member_role,
      status: row.status
    }));
  }

  async getSharedMemberIds(mamaUser) {
    const book = await this.ensureBook(mamaUser);
    const [rows] = await this.pool.query(
      `SELECT user_id FROM accounting_book_members
        WHERE book_id = :bookId AND is_active = 1 AND user_id <> :mamaUserId`,
      { bookId: book.id, mamaUserId: Number(mamaUser.id) }
    );
    return rows.map((row) => Number(row.user_id));
  }

  async setSharedMember(mamaUser, targetUser, enabledValue) {
    const book = await this.ensureBook(mamaUser);
    await this.ensureBook(targetUser);
    const enabled = enabledValue === true;
    const mamaUserId = Number(mamaUser.id);
    const targetUserId = Number(targetUser.id);
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      if (enabled) {
        await connection.query(
          `INSERT INTO accounting_book_members
            (book_id, user_id, member_role, is_active, added_by_user_id)
           VALUES (:bookId, :targetUserId, 'editor', 1, :mamaUserId)
           ON DUPLICATE KEY UPDATE member_role = 'editor', is_active = 1,
             added_by_user_id = VALUES(added_by_user_id)`,
          { bookId: book.id, targetUserId, mamaUserId }
        );
      } else {
        await connection.query(
          `UPDATE accounting_book_members
              SET is_active = 0, added_by_user_id = :mamaUserId
            WHERE book_id = :bookId AND user_id = :targetUserId AND member_role <> 'owner'`,
          { bookId: book.id, targetUserId, mamaUserId }
        );
      }
      await connection.query(
        `INSERT INTO accounting_activity_logs
          (book_id, transaction_id, actor_user_id, action, before_json, after_json)
         VALUES (:bookId, NULL, :mamaUserId, :action, NULL, :afterJson)`,
        {
          bookId: book.id,
          mamaUserId,
          action: enabled ? "member_add" : "member_remove",
          afterJson: JSON.stringify({ targetUserId })
        }
      );
      await connection.commit();
      return { enabled, book };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async bootstrap(user) {
    const book = await this.getActiveBookForUser(user);
    const [categories, accounts] = await Promise.all([
      this.pool.query(
        `SELECT id, kind, name, icon, color_token, sort_order FROM accounting_categories
          WHERE book_id = :bookId AND is_archived = 0 ORDER BY kind, sort_order, id`,
        { bookId: book.id }
      ),
      this.pool.query(
        `SELECT id, name, account_type, icon, sort_order FROM accounting_accounts
          WHERE book_id = :bookId AND is_archived = 0 ORDER BY sort_order, id`,
        { bookId: book.id }
      )
    ]);
    return {
      book,
      categories: categories[0].map(toCategory),
      accounts: accounts[0].map(toAccount)
    };
  }

  async findTransaction(executor, bookId, id) {
    const [rows] = await executor.query(
      `SELECT ${TRANSACTION_SELECT}
         FROM accounting_transactions AS transaction_row
         JOIN accounting_categories AS category ON category.id = transaction_row.category_id
         LEFT JOIN accounting_accounts AS account ON account.id = transaction_row.account_id
        WHERE transaction_row.book_id = :bookId AND transaction_row.id = :id
          AND transaction_row.is_deleted = 0 LIMIT 1`,
      { bookId, id }
    );
    return rows.length ? toTransaction(rows[0]) : null;
  }

  async validateReferences(executor, bookId, data) {
    const [categoryRows] = await executor.query(
      `SELECT id FROM accounting_categories
        WHERE id = :categoryId AND book_id = :bookId AND kind = :kind AND is_archived = 0 LIMIT 1`,
      { categoryId: data.categoryId, bookId, kind: data.kind }
    );
    if (!categoryRows.length) throw badRequest("所选分类不存在或与收支类型不匹配。");
    if (data.accountId !== null) {
      const [accountRows] = await executor.query(
        `SELECT id FROM accounting_accounts
          WHERE id = :accountId AND book_id = :bookId AND is_archived = 0 LIMIT 1`,
        { accountId: data.accountId, bookId }
      );
      if (!accountRows.length) throw badRequest("所选账户不存在。");
    }
  }

  async listDay(user, dateValue) {
    const date = normalizeAccountingDate(dateValue);
    const book = await this.getActiveBookForUser(user);
    const [rows] = await this.pool.query(
      `SELECT ${TRANSACTION_SELECT}
         FROM accounting_transactions AS transaction_row
         JOIN accounting_categories AS category ON category.id = transaction_row.category_id
         LEFT JOIN accounting_accounts AS account ON account.id = transaction_row.account_id
        WHERE transaction_row.book_id = :bookId AND transaction_row.is_deleted = 0
          AND transaction_row.transaction_date = :date
        ORDER BY transaction_row.transaction_time DESC, transaction_row.id DESC`,
      { bookId: book.id, date }
    );
    const items = rows.map(toTransaction);
    return { date, items, summary: summarize(items) };
  }

  async calendar(user, monthValue) {
    const month = normalizeAccountingMonth(monthValue);
    const book = await this.getActiveBookForUser(user);
    const [rows] = await this.pool.query(
      `SELECT DATE_FORMAT(transaction_date, '%Y-%m-%d') AS date,
              COALESCE(SUM(CASE WHEN kind = 'expense' THEN amount ELSE 0 END), 0) AS expense,
              COALESCE(SUM(CASE WHEN kind = 'income' THEN amount ELSE 0 END), 0) AS income,
              COUNT(*) AS count
         FROM accounting_transactions
        WHERE book_id = :bookId AND is_deleted = 0
          AND transaction_date >= CONCAT(:month, '-01')
          AND transaction_date < DATE_ADD(CONCAT(:month, '-01'), INTERVAL 1 MONTH)
        GROUP BY transaction_date ORDER BY transaction_date`,
      { bookId: book.id, month }
    );
    const days = rows.map((row) => ({
      date: dateText(row.date),
      expense: normalizeMoneyText(row.expense),
      income: normalizeMoneyText(row.income),
      count: Number(row.count || 0)
    }));
    const monthItems = days.flatMap((day) => [
      { kind: "expense", amount: day.expense },
      { kind: "income", amount: day.income }
    ]);
    return { month, days, summary: { ...summarize(monthItems), count: days.reduce((sum, day) => sum + day.count, 0) } };
  }

  async create(user, input = {}) {
    const book = await this.getActiveBookForUser(user);
    const data = normalizeTransactionInput(input);
    const clientRequestId = normalizeClientRequestId(input.clientRequestId ?? input.client_request_id);
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [existingRows] = await connection.query(
        `SELECT id FROM accounting_transactions
          WHERE book_id = :bookId AND client_request_id = :clientRequestId LIMIT 1`,
        { bookId: book.id, clientRequestId }
      );
      if (existingRows.length) {
        const existing = await this.findTransaction(connection, book.id, existingRows[0].id);
        if (existing && transactionMatchesData(existing, data)) {
          await connection.commit();
          return existing;
        }
        if (existing) throw conflict("相同请求标识对应的账单内容不一致，请重新提交。");
        throw conflict("该请求已处理，原账单当前不可用。");
      }
      await this.validateReferences(connection, book.id, data);
      const [result] = await connection.query(
        `INSERT INTO accounting_transactions
          (book_id, created_by_user_id, updated_by_user_id, kind, amount,
           transaction_date, transaction_time, category_id, account_id, note,
           client_request_id, revision, is_deleted)
         VALUES (:bookId, :userId, :userId, :kind, :amount, :transactionDate,
                 :transactionTime, :categoryId, :accountId, :note, :clientRequestId, 1, 0)`,
        { bookId: book.id, userId: Number(user.id), clientRequestId, ...data }
      );
      const created = await this.findTransaction(connection, book.id, result.insertId);
      await connection.query(
        `INSERT INTO accounting_activity_logs
          (book_id, transaction_id, actor_user_id, action, before_json, after_json)
         VALUES (:bookId, :transactionId, :userId, 'create', NULL, :afterJson)`,
        { bookId: book.id, transactionId: created.id, userId: Number(user.id), afterJson: JSON.stringify(created) }
      );
      await connection.commit();
      return created;
    } catch (error) {
      await connection.rollback();
      if (error?.code === "ER_DUP_ENTRY") {
        const [rows] = await this.pool.query(
          `SELECT id FROM accounting_transactions
            WHERE book_id = :bookId AND client_request_id = :clientRequestId LIMIT 1`,
          { bookId: book.id, clientRequestId }
        );
        const existing = rows.length ? await this.findTransaction(this.pool, book.id, rows[0].id) : null;
        if (existing && transactionMatchesData(existing, data)) return existing;
        throw conflict("相同请求标识对应的账单内容不一致，请重新提交。");
      }
      throw error;
    } finally {
      connection.release();
    }
  }

  async update(user, idValue, input = {}) {
    const id = normalizeId(idValue, "账单编号");
    const wantedRevision = normalizeRevision(input.revision);
    const book = await this.getActiveBookForUser(user);
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const current = await this.findTransaction(connection, book.id, id);
      if (!current) {
        await connection.rollback();
        return null;
      }
      if (current.revision !== wantedRevision) throw conflict();
      const data = normalizeTransactionInput(input, current);
      await this.validateReferences(connection, book.id, data);
      const [result] = await connection.query(
        `UPDATE accounting_transactions
            SET kind = :kind, amount = :amount, transaction_date = :transactionDate,
                transaction_time = :transactionTime, category_id = :categoryId,
                account_id = :accountId, note = :note, updated_by_user_id = :userId,
                revision = revision + 1
          WHERE book_id = :bookId AND id = :id AND is_deleted = 0 AND revision = :wantedRevision`,
        { bookId: book.id, id, userId: Number(user.id), wantedRevision, ...data }
      );
      if (!result.affectedRows) throw conflict();
      const updated = await this.findTransaction(connection, book.id, id);
      await connection.query(
        `INSERT INTO accounting_activity_logs
          (book_id, transaction_id, actor_user_id, action, before_json, after_json)
         VALUES (:bookId, :id, :userId, 'update', :beforeJson, :afterJson)`,
        {
          bookId: book.id,
          id,
          userId: Number(user.id),
          beforeJson: JSON.stringify(current),
          afterJson: JSON.stringify(updated)
        }
      );
      await connection.commit();
      return updated;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async remove(user, idValue, revisionValue) {
    const id = normalizeId(idValue, "账单编号");
    const wantedRevision = normalizeRevision(revisionValue);
    const book = await this.getActiveBookForUser(user);
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const current = await this.findTransaction(connection, book.id, id);
      if (!current) {
        await connection.rollback();
        return false;
      }
      if (current.revision !== wantedRevision) throw conflict();
      const [result] = await connection.query(
        `UPDATE accounting_transactions
            SET is_deleted = 1, revision = revision + 1, updated_by_user_id = :userId
          WHERE book_id = :bookId AND id = :id AND is_deleted = 0 AND revision = :wantedRevision`,
        { bookId: book.id, id, userId: Number(user.id), wantedRevision }
      );
      if (!result.affectedRows) throw conflict();
      await connection.query(
        `INSERT INTO accounting_activity_logs
          (book_id, transaction_id, actor_user_id, action, before_json, after_json)
         VALUES (:bookId, :id, :userId, 'delete', :beforeJson, NULL)`,
        { bookId: book.id, id, userId: Number(user.id), beforeJson: JSON.stringify(current) }
      );
      await connection.commit();
      return true;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

export class MemoryAccountingStore {
  constructor() {
    this.nextBookId = 1;
    this.nextCategoryId = 1;
    this.nextAccountId = 1;
    this.nextTransactionId = 1;
    this.books = new Map();
    this.members = new Map();
    this.categories = new Map();
    this.accounts = new Map();
    this.transactions = new Map();
    this.activityLogs = [];
  }

  async ensureSchema() {}

  membershipKey(bookId, userId) {
    return `${bookId}:${userId}`;
  }

  ensureBook(user) {
    const userId = Number(user?.id);
    let book = [...this.books.values()].find((item) => item.ownerUserId === userId);
    if (!book) {
      book = {
        id: this.nextBookId++,
        ownerUserId: userId,
        name: isMamaUser(user)
          ? "MAMA 共同账本"
          : `${user?.displayName || user?.username || "用户"}的日常账本`,
        baseCurrency: "CNY"
      };
      this.books.set(book.id, book);
      DEFAULT_ACCOUNTING_CATEGORIES.forEach((category) => {
        const item = { id: this.nextCategoryId++, bookId: book.id, ...category };
        this.categories.set(item.id, item);
      });
      DEFAULT_ACCOUNTING_ACCOUNTS.forEach((account) => {
        const item = { id: this.nextAccountId++, bookId: book.id, ...account };
        this.accounts.set(item.id, item);
      });
    }
    this.members.set(this.membershipKey(book.id, userId), {
      bookId: book.id,
      userId,
      username: user?.username || "",
      displayName: user?.displayName || user?.username || `用户${userId}`,
      status: user?.status || "active",
      role: "owner",
      active: true
    });
    return { ...book, isShared: isMamaUser(user), memberRole: "owner" };
  }

  getActiveBookForUser(user) {
    const userId = Number(user?.id);
    if (isMamaUser(user)) return this.ensureBook(user);
    const membership = [...this.members.values()].find((member) => {
      const ownerBook = this.books.get(member.bookId);
      const ownerMember = ownerBook && this.members.get(this.membershipKey(ownerBook.id, ownerBook.ownerUserId));
      return member.userId === userId && member.active
        && String(ownerMember?.username || "").toUpperCase() === "MAMA";
    });
    if (membership) {
      return { ...this.books.get(membership.bookId), isShared: true, memberRole: membership.role };
    }
    return this.ensureBook(user);
  }

  async getBookMembers(bookId) {
    return [...this.members.values()]
      .filter((member) => member.bookId === Number(bookId) && member.active)
      .sort((left, right) => (left.role === "owner" ? -1 : 1) - (right.role === "owner" ? -1 : 1))
      .map((member) => ({
        userId: member.userId,
        username: member.username,
        displayName: member.displayName,
        role: member.role,
        status: member.status
      }));
  }

  async getSharedMemberIds(mamaUser) {
    const book = this.ensureBook(mamaUser);
    return [...this.members.values()]
      .filter((member) => member.bookId === book.id && member.active && member.userId !== Number(mamaUser.id))
      .map((member) => member.userId);
  }

  async setSharedMember(mamaUser, targetUser, enabledValue) {
    const book = this.ensureBook(mamaUser);
    this.ensureBook(targetUser);
    const enabled = enabledValue === true;
    const targetUserId = Number(targetUser.id);
    this.members.set(this.membershipKey(book.id, targetUserId), {
      bookId: book.id,
      userId: targetUserId,
      username: targetUser.username || "",
      displayName: targetUser.displayName || targetUser.username || `用户${targetUserId}`,
      status: targetUser.status || "active",
      role: "editor",
      active: enabled
    });
    this.activityLogs.push({
      action: enabled ? "member_add" : "member_remove",
      bookId: book.id,
      actorUserId: Number(mamaUser.id),
      targetUserId
    });
    return { enabled, book };
  }

  async bootstrap(user) {
    const book = this.getActiveBookForUser(user);
    return {
      book: {
        id: book.id,
        ownerUserId: book.ownerUserId,
        name: book.name,
        baseCurrency: book.baseCurrency,
        isShared: book.isShared,
        memberRole: book.memberRole
      },
      categories: [...this.categories.values()]
        .filter((item) => item.bookId === book.id)
        .map((item) => ({
          id: item.id, kind: item.kind, name: item.name, icon: item.icon,
          colorToken: item.colorToken, sortOrder: item.sortOrder
        })),
      accounts: [...this.accounts.values()]
        .filter((item) => item.bookId === book.id)
        .map((item) => ({
          id: item.id, name: item.name, accountType: item.accountType,
          icon: item.icon, sortOrder: item.sortOrder
        }))
    };
  }

  publicTransaction(record) {
    const category = this.categories.get(record.categoryId);
    const account = record.accountId ? this.accounts.get(record.accountId) : null;
    return {
      id: record.id,
      kind: record.kind,
      amount: record.amount,
      transaction_date: record.transactionDate,
      transaction_time: record.transactionTime.slice(0, 5),
      category_id: record.categoryId,
      category_name: category?.name || "未分类",
      category_icon: category?.icon || "CircleHelp",
      category_color_token: category?.colorToken || "slate",
      account_id: record.accountId,
      account_name: account?.name || "",
      account_icon: account?.icon || "WalletCards",
      note: record.note,
      created_by_user_id: record.createdByUserId,
      updated_by_user_id: record.updatedByUserId,
      revision: record.revision,
      created_at: record.createdAt,
      updated_at: record.updatedAt
    };
  }

  validateReferences(bookId, data) {
    const category = this.categories.get(data.categoryId);
    if (!category || category.bookId !== bookId || category.kind !== data.kind) {
      throw badRequest("所选分类不存在或与收支类型不匹配。");
    }
    if (data.accountId !== null) {
      const account = this.accounts.get(data.accountId);
      if (!account || account.bookId !== bookId) throw badRequest("所选账户不存在。");
    }
  }

  async listDay(user, dateValue) {
    const date = normalizeAccountingDate(dateValue);
    const book = this.getActiveBookForUser(user);
    const items = [...this.transactions.values()]
      .filter((item) => item.bookId === book.id && !item.isDeleted && item.transactionDate === date)
      .sort((left, right) => right.transactionTime.localeCompare(left.transactionTime) || right.id - left.id)
      .map((item) => this.publicTransaction(item));
    return { date, items, summary: summarize(items) };
  }

  async calendar(user, monthValue) {
    const month = normalizeAccountingMonth(monthValue);
    const book = this.getActiveBookForUser(user);
    const grouped = new Map();
    for (const record of this.transactions.values()) {
      if (record.bookId !== book.id || record.isDeleted || !record.transactionDate.startsWith(month)) continue;
      if (!grouped.has(record.transactionDate)) grouped.set(record.transactionDate, []);
      grouped.get(record.transactionDate).push(this.publicTransaction(record));
    }
    const days = [...grouped.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([date, items]) => ({
      date,
      ...summarize(items)
    }));
    const allItems = [...grouped.values()].flat();
    return { month, days, summary: summarize(allItems) };
  }

  async create(user, input = {}) {
    const book = this.getActiveBookForUser(user);
    const data = normalizeTransactionInput(input);
    const clientRequestId = normalizeClientRequestId(input.clientRequestId ?? input.client_request_id);
    const existing = [...this.transactions.values()].find(
      (item) => item.bookId === book.id && item.clientRequestId === clientRequestId
    );
    if (existing) {
      if (existing.isDeleted) throw conflict("该请求已处理，原账单当前不可用。");
      const publicExisting = this.publicTransaction(existing);
      if (!transactionMatchesData(publicExisting, data)) {
        throw conflict("相同请求标识对应的账单内容不一致，请重新提交。");
      }
      return publicExisting;
    }
    this.validateReferences(book.id, data);
    const now = new Date().toISOString();
    const record = {
      id: this.nextTransactionId++,
      bookId: book.id,
      createdByUserId: Number(user.id),
      updatedByUserId: Number(user.id),
      clientRequestId,
      ...data,
      revision: 1,
      isDeleted: false,
      createdAt: now,
      updatedAt: now
    };
    this.transactions.set(record.id, record);
    this.activityLogs.push({ action: "create", bookId: book.id, transactionId: record.id, actorUserId: Number(user.id) });
    return this.publicTransaction(record);
  }

  async update(user, idValue, input = {}) {
    const id = normalizeId(idValue, "账单编号");
    const wantedRevision = normalizeRevision(input.revision);
    const book = this.getActiveBookForUser(user);
    const current = this.transactions.get(id);
    if (!current || current.bookId !== book.id || current.isDeleted) return null;
    if (current.revision !== wantedRevision) throw conflict();
    const data = normalizeTransactionInput(input, this.publicTransaction(current));
    this.validateReferences(book.id, data);
    Object.assign(current, data, {
      revision: current.revision + 1,
      updatedByUserId: Number(user.id),
      updatedAt: new Date().toISOString()
    });
    this.activityLogs.push({ action: "update", bookId: book.id, transactionId: current.id, actorUserId: Number(user.id) });
    return this.publicTransaction(current);
  }

  async remove(user, idValue, revisionValue) {
    const id = normalizeId(idValue, "账单编号");
    const wantedRevision = normalizeRevision(revisionValue);
    const book = this.getActiveBookForUser(user);
    const current = this.transactions.get(id);
    if (!current || current.bookId !== book.id || current.isDeleted) return false;
    if (current.revision !== wantedRevision) throw conflict();
    current.isDeleted = true;
    current.revision += 1;
    current.updatedByUserId = Number(user.id);
    current.updatedAt = new Date().toISOString();
    this.activityLogs.push({ action: "delete", bookId: book.id, transactionId: current.id, actorUserId: Number(user.id) });
    return true;
  }
}
