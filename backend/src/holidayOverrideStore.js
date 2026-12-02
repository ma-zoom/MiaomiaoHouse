const GLOBAL_HOLIDAY_SCOPE_ID = 0;

export class MemoryHolidayOverrideStore {
  constructor() {
    this.items = new Map();
  }

  async list() {
    return [...this.items.values()]
      .sort((left, right) => left.date.localeCompare(right.date));
  }

  async upsert(item) {
    const saved = {
      ...item,
      updatedAt: new Date()
    };
    this.items.set(item.date, saved);
    return saved;
  }

  async remove(date) {
    return this.items.delete(date);
  }
}

export class MySqlHolidayOverrideStore {
  constructor(pool) {
    this.pool = pool;
  }

  async list() {
    const [rows] = await this.pool.execute(
      `SELECT user_id,
              DATE_FORMAT(holiday_date, '%Y-%m-%d') AS holiday_date,
              override_type,
              name,
              updated_at
         FROM holiday_overrides
        ORDER BY holiday_date ASC,
                 (user_id = :scopeId) DESC,
                 updated_at DESC,
                 user_id ASC`,
      { scopeId: GLOBAL_HOLIDAY_SCOPE_ID }
    );

    const latestRowsByDate = new Map();
    for (const row of rows) {
      if (!latestRowsByDate.has(row.holiday_date)) {
        latestRowsByDate.set(row.holiday_date, row);
      }
    }

    return [...latestRowsByDate.values()].map(mapRow);
  }

  async upsert(item) {
    await this.pool.execute(
      `INSERT INTO holiday_overrides
        (user_id, holiday_date, override_type, name, created_at, updated_at)
       VALUES
        (:scopeId, :date, :type, :name, NOW(3), NOW(3))
       ON DUPLICATE KEY UPDATE
        override_type = VALUES(override_type),
        name = VALUES(name),
        updated_at = NOW(3)`,
      { scopeId: GLOBAL_HOLIDAY_SCOPE_ID, ...item }
    );

    const [rows] = await this.pool.execute(
      `SELECT DATE_FORMAT(holiday_date, '%Y-%m-%d') AS holiday_date,
              override_type,
              name,
              updated_at
         FROM holiday_overrides
        WHERE user_id = :scopeId
          AND holiday_date = :date
        LIMIT 1`,
      { scopeId: GLOBAL_HOLIDAY_SCOPE_ID, date: item.date }
    );

    return mapRow(rows[0]);
  }

  async remove(date) {
    const [result] = await this.pool.execute(
      `DELETE FROM holiday_overrides
        WHERE holiday_date = :date`,
      { date }
    );

    return result.affectedRows > 0;
  }
}

function mapRow(row) {
  return {
    date: row.holiday_date,
    type: row.override_type,
    name: row.name,
    updatedAt: row.updated_at instanceof Date
      ? row.updated_at.toISOString()
      : new Date(row.updated_at).toISOString()
  };
}
