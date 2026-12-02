import crypto from "crypto";

export class MySqlFoodRecipeStore {
  constructor(pool) {
    this.pool = pool;
  }

  async ensureNearbyCacheTableExists() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS food_nearby_cache (
        lat_lon_key VARCHAR(50) PRIMARY KEY,
        results_json TEXT NOT NULL,
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
    `);
  }

  async getNearbyCache(latLonKey) {
    await this.ensureNearbyCacheTableExists();
    const sql = `
      SELECT results_json, updated_at
      FROM food_nearby_cache
      WHERE lat_lon_key = :latLonKey
    `;
    const [rows] = await this.pool.query(sql, { latLonKey });
    return rows[0] || null;
  }

  async setNearbyCache(latLonKey, resultsJson) {
    await this.ensureNearbyCacheTableExists();
    const sql = `
      INSERT INTO food_nearby_cache (lat_lon_key, results_json)
      VALUES (:latLonKey, :resultsJson)
      ON DUPLICATE KEY UPDATE
        results_json = :resultsJson,
        updated_at = CURRENT_TIMESTAMP(3)
    `;
    await this.pool.query(sql, { latLonKey, resultsJson });
    return true;
  }

  async list(userId) {
    const sql = `
      SELECT id, name, weight, sequence
      FROM food_recipes
      WHERE user_id = :userId
      ORDER BY sequence ASC
    `;
    const [rows] = await this.pool.query(sql, { userId });
    return rows;
  }

  async sync(userId, recipes) {
    if (!Array.isArray(recipes)) {
      throw new Error("食谱列表格式不正确");
    }

    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();

      // 1. 清空已有食谱
      await connection.query("DELETE FROM food_recipes WHERE user_id = :userId", { userId });

      // 2. 批量插入新食谱
      if (recipes.length > 0) {
        const sql = `
          INSERT INTO food_recipes (user_id, id, name, weight, sequence)
          VALUES (:userId, :id, :name, :weight, :sequence)
        `;
        for (let i = 0; i < recipes.length; i++) {
          const item = recipes[i];
          await connection.query(sql, {
            userId,
            id: item.id || crypto.randomUUID(),
            name: String(item.name || "").trim().slice(0, 64),
            weight: typeof item.weight === "number" ? item.weight : 1,
            sequence: typeof item.sequence === "number" ? item.sequence : i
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

export class MemoryFoodRecipeStore {
  constructor() {
    this.recipes = [];
    this.nearbyCache = {};
  }

  async getNearbyCache(latLonKey) {
    return this.nearbyCache[latLonKey] ? {
      results_json: this.nearbyCache[latLonKey],
      updated_at: new Date()
    } : null;
  }

  async setNearbyCache(latLonKey, resultsJson) {
    this.nearbyCache[latLonKey] = resultsJson;
    return true;
  }

  async list(userId) {
    return JSON.parse(JSON.stringify(this.recipes.filter((item) => item.userId === userId)));
  }

  async sync(userId, recipes) {
    if (!Array.isArray(recipes)) {
      throw new Error("食谱列表格式不正确");
    }
    
    const nextRecipes = recipes.map((item, idx) => ({
      userId,
      id: item.id || crypto.randomUUID(),
      name: String(item.name || "").trim().slice(0, 64),
      weight: typeof item.weight === "number" ? item.weight : 1,
      sequence: typeof item.sequence === "number" ? item.sequence : idx
    }));
    this.recipes = [
      ...this.recipes.filter((item) => item.userId !== userId),
      ...nextRecipes
    ];
    return true;
  }
}
