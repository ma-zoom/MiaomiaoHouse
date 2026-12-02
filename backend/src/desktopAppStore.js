function parseStoredArgs(value) {
  if (Array.isArray(value)) return value;
  const text = String(value ?? "").trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    // 兼容手工 SQL 导入的旧数据：普通文本视为单个安全参数。
    return text.length <= 256 && !/[\u0000\r\n]/.test(text) ? [text] : [];
  }
}

export class MySqlDesktopAppStore {
  constructor(pool) {
    this.pool = pool;
  }

  async list(userId) {
    const [rows] = await this.pool.query(
      `SELECT id, name, description, executable, arguments_json, icon, accent, sort_order
         FROM user_desktop_apps
        WHERE user_id = :userId
        ORDER BY sort_order ASC, id ASC`,
      { userId }
    );
    return rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      description: row.description,
      executable: row.executable,
      args: parseStoredArgs(row.arguments_json),
      icon: row.icon,
      accent: row.accent,
      sortOrder: Number(row.sort_order)
    }));
  }

  async count(userId) {
    const [rows] = await this.pool.query(
      "SELECT COUNT(*) AS count FROM user_desktop_apps WHERE user_id = :userId",
      { userId }
    );
    return Number(rows[0]?.count || 0);
  }

  async create(userId, app) {
    const [result] = await this.pool.query(
      `INSERT INTO user_desktop_apps
        (user_id, name, description, executable, arguments_json, icon, accent, sort_order)
       VALUES (:userId, :name, :description, :executable, :argumentsJson, :icon, :accent, :sortOrder)`,
      {
        userId,
        name: app.name,
        description: app.description,
        executable: app.executable,
        argumentsJson: JSON.stringify(app.args),
        icon: app.icon,
        accent: app.accent,
        sortOrder: app.sortOrder
      }
    );
    return this.getById(userId, result.insertId);
  }

  async getById(userId, id) {
    const [rows] = await this.pool.query(
      `SELECT id, name, description, executable, arguments_json, icon, accent, sort_order
         FROM user_desktop_apps
        WHERE user_id = :userId AND id = :id
        LIMIT 1`,
      { userId, id }
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: Number(row.id),
      name: row.name,
      description: row.description,
      executable: row.executable,
      args: parseStoredArgs(row.arguments_json),
      icon: row.icon,
      accent: row.accent,
      sortOrder: Number(row.sort_order)
    };
  }

  async update(userId, id, app) {
    const [result] = await this.pool.query(
      `UPDATE user_desktop_apps
          SET name = :name,
              description = :description,
              executable = :executable,
              arguments_json = :argumentsJson,
              icon = :icon,
              accent = :accent,
              sort_order = :sortOrder
        WHERE user_id = :userId AND id = :id`,
      {
        userId,
        id,
        name: app.name,
        description: app.description,
        executable: app.executable,
        argumentsJson: JSON.stringify(app.args),
        icon: app.icon,
        accent: app.accent,
        sortOrder: app.sortOrder
      }
    );
    return result.affectedRows ? this.getById(userId, id) : null;
  }

  async remove(userId, id) {
    const [result] = await this.pool.query(
      "DELETE FROM user_desktop_apps WHERE user_id = :userId AND id = :id",
      { userId, id }
    );
    return result.affectedRows > 0;
  }
}

export class MemoryDesktopAppStore {
  constructor() {
    this.itemsByUser = new Map();
    this.nextId = 1;
  }

  async list(userId) {
    return [...(this.itemsByUser.get(userId) || [])].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  }

  async count(userId) {
    return (this.itemsByUser.get(userId) || []).length;
  }

  async create(userId, app) {
    const item = { id: this.nextId++, ...app };
    const items = this.itemsByUser.get(userId) || [];
    items.push(item);
    this.itemsByUser.set(userId, items);
    return { ...item };
  }

  async getById(userId, id) {
    const item = (this.itemsByUser.get(userId) || []).find((entry) => entry.id === Number(id));
    return item ? { ...item } : null;
  }

  async update(userId, id, app) {
    const items = this.itemsByUser.get(userId) || [];
    const index = items.findIndex((entry) => entry.id === Number(id));
    if (index < 0) return null;
    items[index] = { id: items[index].id, ...app };
    return { ...items[index] };
  }

  async remove(userId, id) {
    const items = this.itemsByUser.get(userId) || [];
    const next = items.filter((entry) => entry.id !== Number(id));
    this.itemsByUser.set(userId, next);
    return next.length !== items.length;
  }
}
