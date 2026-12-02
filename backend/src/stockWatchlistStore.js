export class MySqlStockWatchlistStore {
  constructor(pool) {
    this.pool = pool;
  }

  async list(userId) {
    const sql = `
      SELECT code, type, is_pinned
      FROM user_stock_watchlist
      WHERE user_id = :userId
      ORDER BY sort_order ASC, id ASC
    `;
    const [rows] = await this.pool.query(sql, { userId });

    const watchlist = [];
    const pinnedCodes = [];
    const fundWatchlist = [];
    const fundPinnedCodes = [];

    for (const row of rows) {
      if (row.type === "stock") {
        watchlist.push(row.code);
        if (row.is_pinned === 1) {
          pinnedCodes.push(row.code);
        }
      } else if (row.type === "fund") {
        fundWatchlist.push(row.code);
        if (row.is_pinned === 1) {
          fundPinnedCodes.push(row.code);
        }
      }
    }

    return {
      watchlist,
      pinnedCodes,
      fundWatchlist,
      fundPinnedCodes
    };
  }

  async sync(userId, { watchlist = [], pinnedCodes = [], fundWatchlist = [], fundPinnedCodes = [] }) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();

      // 1. 删除当前用户原有的自选股票和基金数据
      await connection.query(
        "DELETE FROM user_stock_watchlist WHERE user_id = :userId",
        { userId }
      );

      // 2. 批量写入股票
      if (watchlist.length > 0) {
        const sql = `
          INSERT INTO user_stock_watchlist (user_id, code, type, is_pinned, sort_order)
          VALUES (:userId, :code, 'stock', :isPinned, :sortOrder)
        `;
        for (let i = 0; i < watchlist.length; i++) {
          const code = watchlist[i];
          const isPinned = pinnedCodes.includes(code) ? 1 : 0;
          await connection.query(sql, {
            userId,
            code: String(code).trim().slice(0, 32),
            isPinned,
            sortOrder: i
          });
        }
      }

      // 3. 批量写入基金
      if (fundWatchlist.length > 0) {
        const sql = `
          INSERT INTO user_stock_watchlist (user_id, code, type, is_pinned, sort_order)
          VALUES (:userId, :code, 'fund', :isPinned, :sortOrder)
        `;
        for (let i = 0; i < fundWatchlist.length; i++) {
          const code = fundWatchlist[i];
          const isPinned = fundPinnedCodes.includes(code) ? 1 : 0;
          await connection.query(sql, {
            userId,
            code: String(code).trim().slice(0, 32),
            isPinned,
            sortOrder: i
          });
        }
      }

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

export class MemoryStockWatchlistStore {
  constructor() {
    this.data = {};
  }

  async list(userId) {
    const userWatchlist = this.data[userId] || {
      watchlist: [],
      pinnedCodes: [],
      fundWatchlist: [],
      fundPinnedCodes: []
    };
    return JSON.parse(JSON.stringify(userWatchlist));
  }

  async sync(userId, { watchlist = [], pinnedCodes = [], fundWatchlist = [], fundPinnedCodes = [] }) {
    this.data[userId] = {
      watchlist,
      pinnedCodes,
      fundWatchlist,
      fundPinnedCodes
    };
    return true;
  }
}

