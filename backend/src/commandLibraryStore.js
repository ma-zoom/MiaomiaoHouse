function createStoreError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function mapCategoryRow(row) {
  return {
    id: Number(row.id),
    name: row.name,
    description: row.description || "",
    sortOrder: Number(row.sort_order),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at)
  };
}

function mapCommandRow(row) {
  return {
    id: Number(row.id),
    categoryId: Number(row.category_id),
    title: row.title,
    description: row.description || "",
    commandText: row.command_text,
    sortOrder: Number(row.sort_order),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at)
  };
}

function normalizeIdList(ids) {
  return Array.isArray(ids)
    ? ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0)
    : [];
}

function assertCompleteIdList(actualIds, requestedIds, label) {
  if (!Array.isArray(requestedIds)) {
    throw createStoreError(`${label}排序列表格式不正确。`);
  }
  const normalized = normalizeIdList(requestedIds);
  const actual = actualIds.map(Number);
  if (normalized.length !== requestedIds.length || new Set(normalized).size !== normalized.length) {
    throw createStoreError(`${label}排序列表包含无效或重复 ID。`);
  }
  if (normalized.length !== actual.length || actual.some((id) => !normalized.includes(id))) {
    throw createStoreError(`${label}排序列表必须包含当前全部项目。`);
  }
  return normalized;
}

function handleDuplicateCategory(error) {
  if (error?.code === "ER_DUP_ENTRY") {
    throw createStoreError("同一用户下不能存在重名分类。", 409);
  }
  throw error;
}

export class MySqlCommandLibraryStore {
  constructor(pool) {
    this.pool = pool;
    this.readyPromise = null;
  }

  async ensureReady() {
    if (!this.readyPromise) {
      this.readyPromise = this.ensureTables().catch((error) => {
        this.readyPromise = null;
        throw error;
      });
    }
    return this.readyPromise;
  }

  async ensureTables() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS user_command_categories (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        name VARCHAR(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
        description VARCHAR(255) NOT NULL DEFAULT '',
        sort_order INT NOT NULL DEFAULT 0,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        UNIQUE KEY uk_user_command_category_name (user_id, name),
        UNIQUE KEY uk_user_command_category_owner (user_id, id),
        INDEX idx_user_command_categories_order (user_id, sort_order, id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    const [nameCollationRows] = await this.pool.query(
      `SELECT collation_name
         FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'user_command_categories'
          AND column_name = 'name'`
    );
    if (nameCollationRows[0]?.collation_name !== "utf8mb4_bin") {
      await this.pool.query(`
        ALTER TABLE user_command_categories
        MODIFY name VARCHAR(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL
      `);
    }
    const [ownerIndexRows] = await this.pool.query(
      `SELECT COUNT(*) AS count
         FROM information_schema.statistics
        WHERE table_schema = DATABASE()
          AND table_name = 'user_command_categories'
          AND index_name = 'uk_user_command_category_owner'`
    );
    if (Number(ownerIndexRows[0]?.count || 0) === 0) {
      await this.pool.query(`
        ALTER TABLE user_command_categories
        ADD UNIQUE KEY uk_user_command_category_owner (user_id, id)
      `);
    }
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS user_commands (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        category_id BIGINT UNSIGNED NOT NULL,
        title VARCHAR(120) NOT NULL,
        description VARCHAR(500) NOT NULL DEFAULT '',
        command_text TEXT NOT NULL,
        sort_order INT NOT NULL DEFAULT 0,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX idx_user_commands_category_order (user_id, category_id, sort_order, id),
        CONSTRAINT fk_user_commands_category_owner
          FOREIGN KEY (user_id, category_id)
          REFERENCES user_command_categories (user_id, id)
          ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    const [foreignKeyRows] = await this.pool.query(
      `SELECT COUNT(*) AS count
         FROM information_schema.table_constraints
        WHERE constraint_schema = DATABASE()
          AND table_name = 'user_commands'
          AND constraint_name = 'fk_user_commands_category_owner'
          AND constraint_type = 'FOREIGN KEY'`
    );
    if (Number(foreignKeyRows[0]?.count || 0) === 0) {
      await this.pool.query(`
        DELETE uc
          FROM user_commands AS uc
          LEFT JOIN user_command_categories AS category
            ON category.user_id = uc.user_id AND category.id = uc.category_id
         WHERE category.id IS NULL
      `);
      await this.pool.query(`
        ALTER TABLE user_commands
        ADD CONSTRAINT fk_user_commands_category_owner
          FOREIGN KEY (user_id, category_id)
          REFERENCES user_command_categories (user_id, id)
          ON DELETE CASCADE
      `);
    }
  }

  async list(userId) {
    await this.ensureReady();
    const [categoryRows] = await this.pool.query(
      `SELECT id, name, description, sort_order, created_at, updated_at
         FROM user_command_categories
        WHERE user_id = :userId
        ORDER BY sort_order ASC, id ASC`,
      { userId }
    );
    const [commandRows] = await this.pool.query(
      `SELECT id, category_id, title, description, command_text, sort_order, created_at, updated_at
         FROM user_commands
        WHERE user_id = :userId
        ORDER BY category_id ASC, sort_order ASC, id ASC`,
      { userId }
    );
    const commandsByCategory = new Map();
    commandRows.map(mapCommandRow).forEach((command) => {
      const items = commandsByCategory.get(command.categoryId) || [];
      items.push(command);
      commandsByCategory.set(command.categoryId, items);
    });
    return categoryRows.map(mapCategoryRow).map((category) => ({
      ...category,
      commands: commandsByCategory.get(category.id) || []
    }));
  }

  async getCategory(userId, id) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT id, name, description, sort_order, created_at, updated_at
         FROM user_command_categories
        WHERE user_id = :userId AND id = :id
        LIMIT 1`,
      { userId, id }
    );
    return rows[0] ? mapCategoryRow(rows[0]) : null;
  }

  async createCategory(userId, input) {
    await this.ensureReady();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [orderRows] = await connection.query(
        `SELECT sort_order
           FROM user_command_categories
          WHERE user_id = :userId
          ORDER BY sort_order ASC, id ASC
          FOR UPDATE`,
        { userId }
      );
      const nextSortOrder = Math.max(-10, ...orderRows.map((row) => Number(row.sort_order))) + 10;
      const [result] = await connection.query(
        `INSERT INTO user_command_categories (user_id, name, description, sort_order)
         VALUES (:userId, :name, :description, :sortOrder)`,
        {
          userId,
          name: input.name,
          description: input.description,
          sortOrder: nextSortOrder
        }
      );
      await connection.commit();
      return this.getCategory(userId, result.insertId);
    } catch (error) {
      await connection.rollback();
      return handleDuplicateCategory(error);
    } finally {
      connection.release();
    }
  }

  async updateCategory(userId, id, input) {
    await this.ensureReady();
    try {
      const [result] = await this.pool.query(
        `UPDATE user_command_categories
            SET name = :name, description = :description, updated_at = NOW(3)
          WHERE user_id = :userId AND id = :id`,
        { userId, id, name: input.name, description: input.description }
      );
      return result.affectedRows > 0 ? this.getCategory(userId, id) : null;
    } catch (error) {
      return handleDuplicateCategory(error);
    }
  }

  async deleteCategory(userId, id) {
    await this.ensureReady();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [categoryRows] = await connection.query(
        `SELECT id FROM user_command_categories
          WHERE user_id = :userId AND id = :id
          FOR UPDATE`,
        { userId, id }
      );
      if (categoryRows.length === 0) {
        await connection.commit();
        return false;
      }
      await connection.query(
        "DELETE FROM user_commands WHERE user_id = :userId AND category_id = :id",
        { userId, id }
      );
      const [result] = await connection.query(
        "DELETE FROM user_command_categories WHERE user_id = :userId AND id = :id",
        { userId, id }
      );
      await connection.commit();
      return result.affectedRows > 0;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async reorderCategories(userId, categoryIds) {
    await this.ensureReady();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(
        `SELECT id FROM user_command_categories
          WHERE user_id = :userId
          ORDER BY sort_order ASC, id ASC
          FOR UPDATE`,
        { userId }
      );
      const ids = assertCompleteIdList(rows.map((row) => row.id), categoryIds, "分类");
      for (let index = 0; index < ids.length; index += 1) {
        await connection.query(
          `UPDATE user_command_categories SET sort_order = :sortOrder, updated_at = NOW(3)
            WHERE user_id = :userId AND id = :id`,
          { userId, id: ids[index], sortOrder: index * 10 }
        );
      }
      await connection.commit();
      return this.list(userId);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async getCommand(userId, id) {
    await this.ensureReady();
    const [rows] = await this.pool.query(
      `SELECT id, category_id, title, description, command_text, sort_order, created_at, updated_at
         FROM user_commands
        WHERE user_id = :userId AND id = :id
        LIMIT 1`,
      { userId, id }
    );
    return rows[0] ? mapCommandRow(rows[0]) : null;
  }

  async createCommand(userId, input) {
    await this.ensureReady();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [categoryRows] = await connection.query(
        `SELECT id FROM user_command_categories
          WHERE user_id = :userId AND id = :categoryId
          FOR UPDATE`,
        { userId, categoryId: input.categoryId }
      );
      if (categoryRows.length === 0) {
        throw createStoreError("目标分类不存在。", 404);
      }
      const [orderRows] = await connection.query(
        `SELECT sort_order
           FROM user_commands
          WHERE user_id = :userId AND category_id = :categoryId
          ORDER BY sort_order DESC, id DESC
          LIMIT 1`,
        { userId, categoryId: input.categoryId }
      );
      const [result] = await connection.query(
        `INSERT INTO user_commands
          (user_id, category_id, title, description, command_text, sort_order)
         VALUES
          (:userId, :categoryId, :title, :description, :commandText, :sortOrder)`,
        {
          userId,
          ...input,
          sortOrder: Number(orderRows[0]?.sort_order ?? -10) + 10
        }
      );
      await connection.commit();
      return this.getCommand(userId, result.insertId);
    } catch (error) {
      await connection.rollback();
      if (error?.code === "ER_NO_REFERENCED_ROW_2") {
        throw createStoreError("目标分类不存在。", 404);
      }
      throw error;
    } finally {
      connection.release();
    }
  }

  async updateCommand(userId, id, input) {
    await this.ensureReady();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [categoryRows] = await connection.query(
        `SELECT id FROM user_command_categories
          WHERE user_id = :userId AND id = :categoryId
          FOR UPDATE`,
        { userId, categoryId: input.categoryId }
      );
      if (categoryRows.length === 0) {
        throw createStoreError("目标分类不存在。", 404);
      }
      const [commandRows] = await connection.query(
        `SELECT id, category_id, title, description, command_text, sort_order, created_at, updated_at
           FROM user_commands
          WHERE user_id = :userId AND id = :id
          FOR UPDATE`,
        { userId, id }
      );
      if (commandRows.length === 0) {
        await connection.commit();
        return null;
      }
      const current = mapCommandRow(commandRows[0]);
      let sortOrder = current.sortOrder;
      if (current.categoryId !== input.categoryId) {
        const [orderRows] = await connection.query(
          `SELECT sort_order
             FROM user_commands
            WHERE user_id = :userId AND category_id = :categoryId
            ORDER BY sort_order DESC, id DESC
            LIMIT 1`,
          { userId, categoryId: input.categoryId }
        );
        sortOrder = Number(orderRows[0]?.sort_order ?? -10) + 10;
      }
      await connection.query(
        `UPDATE user_commands
            SET category_id = :categoryId,
                title = :title,
                description = :description,
                command_text = :commandText,
                sort_order = :sortOrder,
                updated_at = NOW(3)
          WHERE user_id = :userId AND id = :id`,
        { userId, id, ...input, sortOrder }
      );
      await connection.commit();
      return this.getCommand(userId, id);
    } catch (error) {
      await connection.rollback();
      if (error?.code === "ER_NO_REFERENCED_ROW_2") {
        throw createStoreError("目标分类不存在。", 404);
      }
      throw error;
    } finally {
      connection.release();
    }
  }

  async deleteCommand(userId, id) {
    await this.ensureReady();
    const [result] = await this.pool.query(
      "DELETE FROM user_commands WHERE user_id = :userId AND id = :id",
      { userId, id }
    );
    return result.affectedRows > 0;
  }

  async reorderCommands(userId, categoryId, commandIds) {
    await this.ensureReady();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [categoryRows] = await connection.query(
        `SELECT id FROM user_command_categories
          WHERE user_id = :userId AND id = :categoryId
          FOR UPDATE`,
        { userId, categoryId }
      );
      if (categoryRows.length === 0) {
        throw createStoreError("目标分类不存在。", 404);
      }
      const [rows] = await connection.query(
        `SELECT id FROM user_commands
          WHERE user_id = :userId AND category_id = :categoryId
          ORDER BY sort_order ASC, id ASC
          FOR UPDATE`,
        { userId, categoryId }
      );
      const ids = assertCompleteIdList(rows.map((row) => row.id), commandIds, "命令");
      for (let index = 0; index < ids.length; index += 1) {
        await connection.query(
          `UPDATE user_commands SET sort_order = :sortOrder, updated_at = NOW(3)
            WHERE user_id = :userId AND category_id = :categoryId AND id = :id`,
          { userId, categoryId, id: ids[index], sortOrder: index * 10 }
        );
      }
      await connection.commit();
      return this.list(userId);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

export class MemoryCommandLibraryStore {
  constructor() {
    this.categories = [];
    this.commands = [];
    this.nextCategoryId = 1;
    this.nextCommandId = 1;
  }

  async list(userId) {
    return this.categories
      .filter((category) => category.userId === userId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
      .map((category) => ({
        ...category,
        commands: this.commands
          .filter((command) => command.userId === userId && command.categoryId === category.id)
          .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
          .map((command) => ({ ...command, userId: undefined }))
      }))
      .map((category) => ({ ...category, userId: undefined }));
  }

  async getCategory(userId, id) {
    const category = this.categories.find((item) => item.userId === userId && item.id === Number(id));
    return category ? { ...category, userId: undefined } : null;
  }

  async createCategory(userId, input) {
    if (this.categories.some((item) => item.userId === userId && item.name === input.name)) {
      throw createStoreError("同一用户下不能存在重名分类。", 409);
    }
    const userCategories = this.categories.filter((item) => item.userId === userId);
    const nextSortOrder = Math.max(-10, ...userCategories.map((item) => item.sortOrder)) + 10;
    const now = new Date().toISOString();
    const category = {
      id: this.nextCategoryId++,
      userId,
      name: input.name,
      description: input.description,
      sortOrder: nextSortOrder,
      createdAt: now,
      updatedAt: now
    };
    this.categories.push(category);
    return { ...category, userId: undefined };
  }

  async updateCategory(userId, id, input) {
    const category = this.categories.find((item) => item.userId === userId && item.id === Number(id));
    if (!category) return null;
    if (this.categories.some((item) =>
      item.userId === userId
      && item.id !== category.id
      && item.name === input.name
    )) {
      throw createStoreError("同一用户下不能存在重名分类。", 409);
    }
    category.name = input.name;
    category.description = input.description;
    category.updatedAt = new Date().toISOString();
    return { ...category, userId: undefined };
  }

  async deleteCategory(userId, id) {
    const numericId = Number(id);
    const index = this.categories.findIndex((item) => item.userId === userId && item.id === numericId);
    if (index < 0) return false;
    this.categories.splice(index, 1);
    this.commands = this.commands.filter((item) => !(item.userId === userId && item.categoryId === numericId));
    return true;
  }

  async reorderCategories(userId, categoryIds) {
    const userCategories = this.categories.filter((item) => item.userId === userId);
    const ids = assertCompleteIdList(userCategories.map((item) => item.id), categoryIds, "分类");
    ids.forEach((id, index) => {
      const category = userCategories.find((item) => item.id === id);
      category.sortOrder = index * 10;
      category.updatedAt = new Date().toISOString();
    });
    return this.list(userId);
  }

  async getCommand(userId, id) {
    const command = this.commands.find((item) => item.userId === userId && item.id === Number(id));
    return command ? { ...command, userId: undefined } : null;
  }

  async createCommand(userId, input) {
    if (!(await this.getCategory(userId, input.categoryId))) {
      throw createStoreError("目标分类不存在。", 404);
    }
    const categoryCommands = this.commands.filter(
      (item) => item.userId === userId && item.categoryId === input.categoryId
    );
    const nextSortOrder = Math.max(-10, ...categoryCommands.map((item) => item.sortOrder)) + 10;
    const now = new Date().toISOString();
    const command = {
      id: this.nextCommandId++,
      userId,
      ...input,
      sortOrder: nextSortOrder,
      createdAt: now,
      updatedAt: now
    };
    this.commands.push(command);
    return { ...command, userId: undefined };
  }

  async updateCommand(userId, id, input) {
    const command = this.commands.find((item) => item.userId === userId && item.id === Number(id));
    if (!command) return null;
    if (!(await this.getCategory(userId, input.categoryId))) {
      throw createStoreError("目标分类不存在。", 404);
    }
    if (command.categoryId !== input.categoryId) {
      const targetCommands = this.commands.filter(
        (item) => item.userId === userId && item.categoryId === input.categoryId
      );
      command.sortOrder = Math.max(-10, ...targetCommands.map((item) => item.sortOrder)) + 10;
    }
    Object.assign(command, input, { updatedAt: new Date().toISOString() });
    return { ...command, userId: undefined };
  }

  async deleteCommand(userId, id) {
    const index = this.commands.findIndex((item) => item.userId === userId && item.id === Number(id));
    if (index < 0) return false;
    this.commands.splice(index, 1);
    return true;
  }

  async reorderCommands(userId, categoryId, commandIds) {
    if (!(await this.getCategory(userId, categoryId))) {
      throw createStoreError("目标分类不存在。", 404);
    }
    const categoryCommands = this.commands.filter(
      (item) => item.userId === userId && item.categoryId === Number(categoryId)
    );
    const ids = assertCompleteIdList(categoryCommands.map((item) => item.id), commandIds, "命令");
    ids.forEach((id, index) => {
      const command = categoryCommands.find((item) => item.id === id);
      command.sortOrder = index * 10;
      command.updatedAt = new Date().toISOString();
    });
    return this.list(userId);
  }
}
