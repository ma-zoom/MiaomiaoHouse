import { DEFAULT_TODO_QUADRANT } from "../../shared/todoPreferences.mjs";

const QUADRANTS = new Set([1, 2, 3, 4]);
const OVERFLOW_MODES = new Set(["none", "carryover"]);

export async function ensureTodoQuadrantNullable(pool) {
  const [columns] = await pool.query("SHOW COLUMNS FROM personal_todos LIKE 'quadrant'");
  if (columns[0]?.Null === "NO") {
    await pool.query("ALTER TABLE personal_todos MODIFY COLUMN quadrant TINYINT NULL");
  }
}

function isValidDateKey(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
}

// 提醒时间：接受 datetime-local 的 "YYYY-MM-DDTHH:MM" 或 "YYYY-MM-DD HH:MM[:SS]"，
// 统一存为 "YYYY-MM-DD HH:MM:SS"；空值返回 null（表示清除提醒）。
function normalizeRemindAt(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (!text) return null;
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) throw new Error("Invalid remind time");
  const [, year, month, day, hour, minute, second] = match;
  const parsed = new Date(
    Number(year), Number(month) - 1, Number(day),
    Number(hour), Number(minute), Number(second || 0)
  );
  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > 31
    || Number(hour) > 23 || Number(minute) > 59) {
    throw new Error("Invalid remind time");
  }
  if (parsed.getFullYear() !== Number(year) || parsed.getMonth() !== Number(month) - 1
    || parsed.getDate() !== Number(day)) {
    throw new Error("Invalid remind time");
  }
  return `${year}-${month}-${day} ${hour}:${minute}:${second || "00"}`;
}

function hasKey(object, key) {
  return object !== null && typeof object === "object" && Object.prototype.hasOwnProperty.call(object, key);
}

function previousDateKey(value) {
  if (!isValidDateKey(value)) {
    throw new Error("Invalid target date");
  }
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() - 1);
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function normalizeTodoInput(todo = {}, current = {}) {
  // 旧记录只勾选或改期时保留原值。新建和主动清空象限时使用默认分类。
  const rawQuadrant = todo.quadrant === undefined && current.quadrant !== undefined
    ? current.quadrant : todo.quadrant ?? DEFAULT_TODO_QUADRANT;
  const quadrant = rawQuadrant == null ? null : Number(rawQuadrant);
  if (quadrant !== null && !QUADRANTS.has(quadrant)) {
    throw new Error("Invalid quadrant");
  }

  const content = String(todo.content ?? current.content ?? "").trim();
  if (!content || content.length > 500) {
    throw new Error("Invalid content");
  }

  const todoDate = todo.todo_date ?? todo.todoDate ?? current.todo_date;
  if (!isValidDateKey(todoDate)) {
    throw new Error("Invalid todo date");
  }

  const overflow_mode = todo.overflow_mode ?? todo.overflowMode ?? current.overflow_mode ?? "carryover";
  if (!OVERFLOW_MODES.has(overflow_mode)) {
    throw new Error("Invalid overflow mode");
  }

  const completed = todo.completed === undefined ? current.completed ?? 0 : (todo.completed ? 1 : 0);

  // 显式提醒（含 null 清除）优先；只改待办日期时，保留提醒时刻并同步日期。
  const hasExplicitReminder = hasKey(todo, "remind_at") || hasKey(todo, "remindAt");
  const previousReminder = normalizeRemindAt(current.remind_at ?? null);
  const remind_at = hasExplicitReminder
    ? normalizeRemindAt(todo.remind_at ?? todo.remindAt)
    : previousReminder && todoDate !== current.todo_date
      ? normalizeRemindAt(`${todoDate} ${previousReminder.slice(11)}`)
      : previousReminder;

  // 提醒状态派生：清除→none；修改时间→pending；完成且未发出→canceled。
  let reminder_state = current.reminder_state || "none";
  if (remind_at === null) {
    reminder_state = "none";
  } else if (remind_at !== current.remind_at) {
    reminder_state = "pending";
  }
  if (completed && reminder_state === "pending") {
    reminder_state = "canceled";
  }

  return {
    quadrant,
    content,
    todo_date: todoDate,
    overflow_mode,
    completed,
    remind_at,
    reminder_state
  };
}

function toTodo(row) {
  return {
    id: Number(row.id),
    todo_date: row.todo_date,
    quadrant: row.quadrant == null ? null : Number(row.quadrant),
    content: row.content,
    completed: !!row.completed,
    overflow_mode: row.overflow_mode || "none",
    carryover_since: row.carryover_since || null,
    sort_order: Number(row.sort_order || 0),
    remind_at: row.remind_at || null,
    reminder_state: row.reminder_state || "none"
  };
}

const SELECT_COLUMNS = `
  id,
  DATE_FORMAT(todo_date, '%Y-%m-%d') AS todo_date,
  quadrant,
  content,
  completed,
  overflow_mode,
  DATE_FORMAT(carryover_since, '%Y-%m-%d') AS carryover_since,
  sort_order,
  DATE_FORMAT(remind_at, '%Y-%m-%d %H:%i:%s') AS remind_at,
  reminder_state
`;

export class MySqlPersonalTodoStore {
  constructor(pool) {
    this.pool = pool;
  }

  async carryoverPrevious(userId, targetDate) {
    const sourceDate = previousDateKey(targetDate);
    const sql = `
      UPDATE personal_todos
         SET carryover_since = COALESCE(carryover_since, todo_date),
             reminder_state = CASE WHEN remind_at IS NULL THEN 'none' ELSE 'pending' END,
             remind_at = CASE WHEN remind_at IS NULL THEN NULL ELSE TIMESTAMP(:targetDate, TIME(remind_at)) END,
             todo_date = :targetDate
       WHERE user_id = :userId
         AND is_deleted = 0
         AND completed = 0
         AND todo_date = :sourceDate
    `;
    const [result] = await this.pool.query(sql, { userId, sourceDate, targetDate });
    return {
      count: Number(result.affectedRows || 0),
      sourceDate,
      targetDate
    };
  }

  async list(userId, startDate, endDate) {
    if (!isValidDateKey(startDate) || !isValidDateKey(endDate)) {
      throw new Error("Invalid date range");
    }

    const sql = `
      SELECT ${SELECT_COLUMNS}
      FROM personal_todos
      WHERE user_id = :userId
        AND is_deleted = 0
        AND todo_date BETWEEN :startDate AND :endDate
      ORDER BY todo_date ASC, quadrant ASC, sort_order ASC, id ASC
    `;
    const [rows] = await this.pool.query(sql, { userId, startDate, endDate });
    return rows.map(toTodo);
  }

  async create(userId, todo) {
    const data = normalizeTodoInput(todo);
    const sql = `
      INSERT INTO personal_todos
        (user_id, todo_date, quadrant, content, completed, overflow_mode, sort_order, remind_at, reminder_state)
      VALUES
        (:userId, :todo_date, :quadrant, :content, :completed, :overflow_mode, :sortOrder, :remind_at, :reminder_state)
    `;
    const [result] = await this.pool.query(sql, {
      userId,
      ...data,
      sortOrder: Number(todo.sort_order ?? todo.sortOrder ?? 0)
    });
    return this.findById(userId, result.insertId);
  }

  async findById(userId, id) {
    const sql = `
      SELECT ${SELECT_COLUMNS}
      FROM personal_todos
      WHERE user_id = :userId AND id = :id AND is_deleted = 0
    `;
    const [rows] = await this.pool.query(sql, { userId, id });
    return rows.length ? toTodo(rows[0]) : null;
  }

  async update(userId, id, todo) {
    const current = await this.findById(userId, id);
    if (!current) {
      return null;
    }
    const data = normalizeTodoInput(todo, current);
    const sortOrder = Number(todo.sort_order ?? todo.sortOrder ?? current.sort_order);
    const sql = `
      UPDATE personal_todos
         SET todo_date = :todo_date,
             quadrant = :quadrant,
             content = :content,
             completed = :completed,
             overflow_mode = :overflow_mode,
             sort_order = :sortOrder,
             remind_at = :remind_at,
             reminder_state = :reminder_state
       WHERE user_id = :userId AND id = :id AND is_deleted = 0
    `;
    await this.pool.query(sql, { userId, id, ...data, sortOrder });
    return this.findById(userId, id);
  }

  async remove(userId, id) {
    const sql = `
      UPDATE personal_todos
         SET is_deleted = 1
       WHERE user_id = :userId AND id = :id AND is_deleted = 0
    `;
    const [result] = await this.pool.query(sql, { userId, id });
    return result.affectedRows > 0;
  }
}

export class MemoryPersonalTodoStore {
  constructor() {
    this.nextId = 1;
    this.todos = new Map();
  }

  async carryoverPrevious(userId, targetDate) {
    const sourceDate = previousDateKey(targetDate);
    let count = 0;
    for (const todo of this.todos.values()) {
      if (
        todo.user_id === userId
        && !todo.is_deleted
        && !todo.completed
        && todo.todo_date === sourceDate
      ) {
        todo.carryover_since = todo.carryover_since || todo.todo_date;
        Object.assign(todo, normalizeTodoInput({ todo_date: targetDate }, todo));
        count += 1;
      }
    }
    return { count, sourceDate, targetDate };
  }

  async list(userId, startDate, endDate) {
    return [...this.todos.values()]
      .filter((t) => t.user_id === userId && !t.is_deleted && t.todo_date >= startDate && t.todo_date <= endDate)
      .sort((a, b) => (a.todo_date < b.todo_date ? -1 : a.todo_date > b.todo_date ? 1 : a.id - b.id))
      .map(toTodo);
  }

  async create(userId, todo) {
    const data = normalizeTodoInput(todo);
    const record = {
      id: this.nextId++,
      user_id: userId,
      ...data,
      carryover_since: null,
      sort_order: Number(todo.sort_order ?? todo.sortOrder ?? 0),
      is_deleted: false
    };
    if (!("remind_at" in record)) record.remind_at = null;
    if (!("reminder_state" in record)) record.reminder_state = "none";
    this.todos.set(record.id, record);
    return toTodo(record);
  }

  async findById(userId, id) {
    const record = this.todos.get(Number(id));
    if (!record || record.user_id !== userId || record.is_deleted) return null;
    return toTodo(record);
  }

  async update(userId, id, todo) {
    const record = this.todos.get(Number(id));
    if (!record || record.user_id !== userId || record.is_deleted) return null;
    const data = normalizeTodoInput(todo, toTodo(record));
    Object.assign(record, data);
    return toTodo(record);
  }

  async remove(userId, id) {
    const record = this.todos.get(Number(id));
    if (!record || record.user_id !== userId || record.is_deleted) return false;
    record.is_deleted = true;
    return true;
  }
}
