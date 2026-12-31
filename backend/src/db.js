import { WORK_REPORT_SOURCES_SQL, WORK_REPORT_EVENTS_SQL } from "./workReportSources.js";
import { WORK_REPORTS_SQL } from "./workReportStore.js";
import mysql from "mysql2/promise";
import { CONFIG } from "./config.js";
import { NOTES_TABLE_SQL } from "./noteStore.js";
import { WORK_PREFERENCES_TABLE_SQL } from "./workPreferencesStore.js";
import { LAUNCH_PREFERENCES_TABLE_SQL } from "./launchPreferencesStore.js";
import { HOME_PREFERENCES_TABLE_SQL } from "./homePreferencesStore.js";
import { TODO_DAY_ORDER_SQL } from "./todoDayOrder.js";
import { PICKUP_CODE_TABLE_SQL } from "./pickupCodeStore.js";
import { PERSISTENT_TODO_TABLE_SQL } from "./persistentTodoStore.js";
import { WATCH_TODO_TABLE_SQL } from "./watchTodoStore.js";
import { TODO_PREFERENCES_TABLE_SQL } from "./todoPreferencesStore.js";
import { ensureTodoQuadrantNullable } from "./personalTodoStore.js";
import { DOC_CATEGORY_META_SQL, ensureDocCategoryCustomLabel } from "./docScheduleCategoryStore.js";
import {
  createDefaultRole,
  GAME_LEADERBOARD_PERMISSION_KEY,
  GAME_PERMISSION_KEY,
  getDefaultRoleMenuSortOrder,
  LEGACY_GAME_LEADERBOARD_PERMISSION_KEYS,
  LEGACY_GAME_PERMISSION_KEYS,
  MENU_CATALOG,
  MENU_KEYS,
  SIDEBAR_PET_IDS,
  SYSTEM_ROLE_KEYS
} from "./roleService.js";

let pool;
let migrationPromise;
let migrationError;
const ROLE_MENU_LAYOUT_MIGRATION_KEY = "role_menu_layout_v1_migrated";

async function columnExists(p, tableName, columnName) {
  const [rows] = await p.query(
    `SELECT COUNT(*) AS count
       FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = ?
        AND column_name = ?`,
    [tableName, columnName]
  );

  return rows[0]?.count > 0;
}

async function indexExists(p, tableName, indexName) {
  const [rows] = await p.query(
    `SELECT COUNT(*) AS count
       FROM information_schema.statistics
      WHERE table_schema = DATABASE()
        AND table_name = ?
        AND index_name = ?`,
    [tableName, indexName]
  );

  return rows[0]?.count > 0;
}

async function foreignKeyExists(p, tableName, constraintName) {
  const [rows] = await p.query(
    `SELECT COUNT(*) AS count
       FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE()
        AND table_name = ?
        AND constraint_name = ?
        AND constraint_type = 'FOREIGN KEY'`,
    [tableName, constraintName]
  );

  return rows[0]?.count > 0;
}

async function ensureColumn(p, tableName, columnName, definition) {
  if (await columnExists(p, tableName, columnName)) return;

  try {
    await p.query(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
  } catch (error) {
    // Another app instance may add the same column after the metadata check.
    if (error?.code !== "ER_DUP_FIELDNAME" && error?.errno !== 1060) throw error;
  }
}

async function getColumnCollation(p, tableName, columnName) {
  const [rows] = await p.query(
    `SELECT collation_name
       FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = ?
        AND column_name = ?`,
    [tableName, columnName]
  );

  return rows[0]?.collation_name || null;
}

async function getPrimaryKeyColumns(p, tableName) {
  const [rows] = await p.query(
    `SELECT column_name
       FROM information_schema.statistics
      WHERE table_schema = DATABASE()
        AND table_name = ?
        AND index_name = 'PRIMARY'
      ORDER BY seq_in_index ASC`,
    [tableName]
  );

  return rows.map((row) => row.column_name);
}

async function ensureIndex(p, tableName, indexName, columnsSql) {
  if (await indexExists(p, tableName, indexName)) {
    return;
  }

  await p.query(`ALTER TABLE ${tableName} ADD INDEX ${indexName} (${columnsSql})`);
}

async function ensurePrimaryKey(p, tableName, columns) {
  const currentColumns = await getPrimaryKeyColumns(p, tableName);

  if (JSON.stringify(currentColumns) === JSON.stringify(columns)) {
    return;
  }

  const columnsSql = columns.join(", ");
  if (currentColumns.length > 0) {
    await p.query(`ALTER TABLE ${tableName} DROP PRIMARY KEY, ADD PRIMARY KEY (${columnsSql})`);
    return;
  }

  await p.query(`ALTER TABLE ${tableName} ADD PRIMARY KEY (${columnsSql})`);
}

async function ensureUserIdColumn(p, tableName, afterColumn, mamaUserId) {
  if (!(await columnExists(p, tableName, "user_id"))) {
    await p.query(`ALTER TABLE ${tableName} ADD COLUMN user_id BIGINT UNSIGNED NULL AFTER ${afterColumn}`);
  }

  await p.query(`UPDATE ${tableName} SET user_id = ? WHERE user_id IS NULL`, [mamaUserId]);
  await p.query(`ALTER TABLE ${tableName} MODIFY user_id BIGINT UNSIGNED NOT NULL`);
  await ensureIndex(p, tableName, `idx_${tableName}_user_id`, "user_id");
}

async function ensureUsersTable(p) {
  await p.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(32) NOT NULL,
      display_name VARCHAR(64) NOT NULL,
      role VARCHAR(32) NOT NULL DEFAULT 'user',
      status ENUM('active', 'disabled') NOT NULL DEFAULT 'active',
      auth_type ENUM('dynamic', 'password') NOT NULL DEFAULT 'password',
      stock_holdings JSON NULL,
      fund_holdings JSON NULL,
      password_hash VARCHAR(255) NULL,
      password_salt VARCHAR(64) NULL,
      password_iterations INT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      UNIQUE KEY uk_users_username (username),
      INDEX idx_users_role (role),
      INDEX idx_users_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);

  await p.query("ALTER TABLE users MODIFY role VARCHAR(32) NOT NULL DEFAULT 'user'");

  const columnsToAdd = [
    { name: "event1_date", definition: "DATE NULL AFTER auth_type" },
    { name: "event1_title", definition: "VARCHAR(64) NULL AFTER event1_date" },
    { name: "event2_date", definition: "DATE NULL AFTER event1_title" },
    { name: "event2_title", definition: "VARCHAR(64) NULL AFTER event2_date" },
    { name: "weather_lat", definition: "DECIMAL(10, 6) NULL AFTER event2_title" },
    { name: "weather_lng", definition: "DECIMAL(10, 6) NULL AFTER weather_lat" },
    { name: "weather_city_name", definition: "VARCHAR(128) NULL AFTER weather_lng" },
    { name: "weather_admin1", definition: "VARCHAR(128) NULL AFTER weather_city_name" },
    { name: "weather_country", definition: "VARCHAR(128) NULL AFTER weather_admin1" },
    { name: "stock_holdings", definition: "JSON NULL AFTER weather_country" },
    { name: "fund_holdings", definition: "JSON NULL AFTER stock_holdings" }
  ];
  for (const col of columnsToAdd) {
    try {
      const [cols] = await p.query(`SHOW COLUMNS FROM users LIKE '${col.name}'`);
      if (cols.length === 0) {
        await p.query(`ALTER TABLE users ADD COLUMN ${col.name} ${col.definition}`);
      }
    } catch (e) {
      console.error(`Failed to add column ${col.name} to users table:`, e);
    }
  }

  await p.query(`
    INSERT INTO users
      (username, display_name, role, status, auth_type, created_at, updated_at)
    VALUES
      ('MAMA', 'MAMA', 'super_admin', 'active', 'dynamic', NOW(3), NOW(3))
    ON DUPLICATE KEY UPDATE
      display_name = VALUES(display_name),
      role = 'super_admin',
      status = 'active',
      auth_type = 'dynamic',
      updated_at = NOW(3)
  `);

  const [rows] = await p.query("SELECT id FROM users WHERE username = 'MAMA' LIMIT 1");
  return rows[0]?.id;
}

async function migrateLegacyGameMenuPermissions(p) {
  const allLegacyKeys = [
    ...LEGACY_GAME_PERMISSION_KEYS,
    ...LEGACY_GAME_LEADERBOARD_PERMISSION_KEYS
  ];

  async function mergePermission(targetKey, sourceKeys) {
    await p.query(
      `INSERT INTO role_menu_permissions
        (role_key, menu_key, can_access, sort_order, updated_at)
       SELECT legacy.role_key, ?, legacy.can_access, legacy.sort_order, NOW(3)
         FROM (
           SELECT role_key, MAX(can_access) AS can_access, MIN(sort_order) AS sort_order
             FROM role_menu_permissions
            WHERE menu_key IN (${sourceKeys.map(() => "?").join(", ")})
            GROUP BY role_key
         ) AS legacy
       ON DUPLICATE KEY UPDATE
        can_access = GREATEST(role_menu_permissions.can_access, VALUES(can_access)),
        sort_order = LEAST(role_menu_permissions.sort_order, VALUES(sort_order)),
        updated_at = NOW(3)`,
      [targetKey, ...sourceKeys]
    );
  }

  await mergePermission(GAME_PERMISSION_KEY, allLegacyKeys);
  await mergePermission(GAME_LEADERBOARD_PERMISSION_KEY, LEGACY_GAME_LEADERBOARD_PERMISSION_KEYS);
  await p.query(
    `DELETE FROM role_menu_permissions
      WHERE menu_key IN (${allLegacyKeys.map(() => "?").join(", ")})`,
    allLegacyKeys
  );
}

async function migrateRoleMenuLayouts(p) {
  const [settings] = await p.query(
    "SELECT setting_value FROM app_settings WHERE setting_key = ? LIMIT 1",
    [ROLE_MENU_LAYOUT_MIGRATION_KEY]
  );
  if (settings[0]?.setting_value === "true") return;

  const [menuRows] = await p.query(
    "SELECT menu_key, parent_key, type FROM menus ORDER BY sort_order ASC, menu_key ASC"
  );
  const menuByKey = new Map(menuRows.map((row) => [row.menu_key, row]));
  const [permissionRows] = await p.query(
    `SELECT role_key, menu_key
       FROM role_menu_permissions
      WHERE can_access = 1
      ORDER BY role_key ASC, sort_order ASC, menu_key ASC`
  );

  let currentRoleKey = "";
  let currentGroupKey = "";
  for (const row of permissionRows) {
    if (row.role_key !== currentRoleKey) {
      currentRoleKey = row.role_key;
      currentGroupKey = "";
    }
    const menu = menuByKey.get(row.menu_key);
    if (!menu) continue;

    if (menu.type === "group") {
      currentGroupKey = menu.menu_key;
      continue;
    }

    const inferredParentKey = menu.type === "action"
      ? menu.parent_key
      : !["home", GAME_PERMISSION_KEY].includes(menu.menu_key) && currentGroupKey
        ? currentGroupKey
        : menu.parent_key;
    const storedParentKey = inferredParentKey === menu.parent_key ? null : inferredParentKey;
    await p.query(
      `UPDATE role_menu_permissions
          SET parent_key = ?
        WHERE role_key = ? AND menu_key = ?`,
      [storedParentKey || null, row.role_key, row.menu_key]
    );
  }

  await p.query(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES (?, 'true', NOW(3))
     ON DUPLICATE KEY UPDATE setting_value = 'true', updated_at = NOW(3)`,
    [ROLE_MENU_LAYOUT_MIGRATION_KEY]
  );
}

async function ensureRolesTables(p) {
  await p.query(`
    CREATE TABLE IF NOT EXISTS roles (
      role_key VARCHAR(32) NOT NULL PRIMARY KEY,
      name VARCHAR(64) NOT NULL,
      description VARCHAR(255) NOT NULL DEFAULT '',
      status ENUM('active', 'disabled') NOT NULL DEFAULT 'active',
      is_system TINYINT(1) NOT NULL DEFAULT 0,
      show_sidebar_pet TINYINT(1) NOT NULL DEFAULT 1,
      sidebar_pet_ids VARCHAR(255) NOT NULL DEFAULT '__legacy__',
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      INDEX idx_roles_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);

  await p.query(`
    CREATE TABLE IF NOT EXISTS role_menu_permissions (
      role_key VARCHAR(32) NOT NULL,
      menu_key VARCHAR(64) NOT NULL,
      parent_key VARCHAR(64) NULL,
      can_access TINYINT(1) NOT NULL DEFAULT 1,
      sort_order INT NOT NULL DEFAULT 9999,
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (role_key, menu_key),
      INDEX idx_role_menu_permissions_menu_key (menu_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);

  await p.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      setting_key VARCHAR(64) NOT NULL PRIMARY KEY,
      setting_value VARCHAR(255) NOT NULL,
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);

  await p.query(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES ('sidebar_pet_global_visible', 'true', NOW(3))
     ON DUPLICATE KEY UPDATE setting_key = setting_key`
  );

  await p.query(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES ('codex_quota_global_visible', 'true', NOW(3))
     ON DUPLICATE KEY UPDATE setting_key = setting_key`
  );

  await p.query(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES ('codex_quota_refresh_minutes', '3', NOW(3))
     ON DUPLICATE KEY UPDATE setting_key = setting_key`
  );

  await p.query(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES ('theme_schedule', '{"enabled":false,"darkStart":"19:00","darkEnd":"07:00","timeZone":"Asia/Shanghai"}', NOW(3))
     ON DUPLICATE KEY UPDATE setting_key = setting_key`
  );

  try {
    const [cols] = await p.query("SHOW COLUMNS FROM role_menu_permissions LIKE 'sort_order'");
    if (cols.length === 0) {
      await p.query("ALTER TABLE role_menu_permissions ADD COLUMN sort_order INT NOT NULL DEFAULT 9999 AFTER can_access");
    }
  } catch (e) {
    // ignore
  }

  try {
    const [cols] = await p.query("SHOW COLUMNS FROM roles LIKE 'show_sidebar_pet'");
    if (cols.length === 0) {
      await p.query("ALTER TABLE roles ADD COLUMN show_sidebar_pet TINYINT(1) NOT NULL DEFAULT 1 AFTER is_system");
    }
  } catch (e) {
    // ignore
  }

  await ensureColumn(p, "role_menu_permissions", "parent_key", "VARCHAR(64) NULL AFTER menu_key");

  try {
    const [cols] = await p.query("SHOW COLUMNS FROM roles LIKE 'sidebar_pet_ids'");
    if (cols.length === 0) {
      await p.query("ALTER TABLE roles ADD COLUMN sidebar_pet_ids VARCHAR(255) NOT NULL DEFAULT '__legacy__' AFTER show_sidebar_pet");
    }
    await p.query(
      "UPDATE roles SET sidebar_pet_ids = IF(show_sidebar_pet = 0, '[]', ?) WHERE sidebar_pet_ids = '__legacy__'",
      [JSON.stringify(SIDEBAR_PET_IDS)]
    );
  } catch (e) {
    // ignore
  }

  for (const roleKey of SYSTEM_ROLE_KEYS) {
    const role = createDefaultRole(roleKey);
    await p.query(
      `INSERT INTO roles
        (role_key, name, description, status, is_system, show_sidebar_pet, sidebar_pet_ids, created_at, updated_at)
       VALUES
        (?, ?, ?, 'active', 1, ?, ?, NOW(3), NOW(3))
       ON DUPLICATE KEY UPDATE
        name = VALUES(name),
        description = VALUES(description),
        status = 'active',
        is_system = 1,
        updated_at = NOW(3)`,
      [role.key, role.name, role.description, role.showSidebarPet ? 1 : 0, JSON.stringify(role.sidebarPetIds)]
    );

    for (let i = 0; i < role.menuKeys.length; i++) {
      const menuKey = role.menuKeys[i];
      await p.query(
        `INSERT INTO role_menu_permissions
          (role_key, menu_key, can_access, sort_order, updated_at)
         VALUES
          (?, ?, 1, ?, NOW(3))
          ON DUPLICATE KEY UPDATE
           can_access = IF(role_key = 'super_admin', 1, can_access),
           updated_at = NOW(3)`,
        [role.key, menuKey, getDefaultRoleMenuSortOrder(role.key, menuKey, i)]
      );
    }
  }

  await migrateLegacyGameMenuPermissions(p);

  await p.query(
    `UPDATE role_menu_permissions
        SET can_access = 1,
            updated_at = NOW(3)
      WHERE role_key = 'super_admin'
        AND menu_key IN (${MENU_KEYS.map(() => "?").join(", ")})`,
    MENU_KEYS
  );
}

async function ensureAiChatTables(p) {
  await p.query(`
    CREATE TABLE IF NOT EXISTS ai_chat_conversations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id BIGINT UNSIGNED NOT NULL,
      title VARCHAR(120) NOT NULL,
      provider_key VARCHAR(32) NOT NULL,
      model_key VARCHAR(128) NOT NULL,
      status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
      revision INT UNSIGNED NOT NULL DEFAULT 1,
      deleted_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      INDEX idx_ai_chat_conversations_user_updated (user_id, deleted_at, updated_at),
      INDEX idx_ai_chat_conversations_provider_model (provider_key, model_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);

  await p.query(`
    CREATE TABLE IF NOT EXISTS ai_chat_messages (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      conversation_id BIGINT UNSIGNED NOT NULL,
      role ENUM('system', 'user', 'assistant') NOT NULL,
      content LONGTEXT NOT NULL,
      status ENUM('generating', 'completed', 'canceled', 'failed') NOT NULL DEFAULT 'completed',
      provider_key VARCHAR(32) NULL,
      model_key VARCHAR(128) NULL,
      web_search_enabled TINYINT(1) NOT NULL DEFAULT 0,
      sources_json JSON NULL,
      prompt_tokens INT UNSIGNED NULL,
      completion_tokens INT UNSIGNED NULL,
      request_id VARCHAR(128) NULL,
      error_code VARCHAR(64) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      INDEX idx_ai_chat_messages_conversation (conversation_id, id),
      INDEX idx_ai_chat_messages_status_updated (status, updated_at),
      UNIQUE KEY uk_ai_chat_messages_request (conversation_id, request_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);
  await ensureColumn(p, "ai_chat_messages", "web_search_enabled", "TINYINT(1) NOT NULL DEFAULT 0 AFTER model_key");
  await ensureColumn(p, "ai_chat_messages", "sources_json", "JSON NULL AFTER web_search_enabled");
}

async function checkAndMigrateDb(p) {
  try {
    const mamaUserId = await ensureUsersTable(p);
    await p.query(WORK_PREFERENCES_TABLE_SQL);
    await p.query(LAUNCH_PREFERENCES_TABLE_SQL);
    await p.query(HOME_PREFERENCES_TABLE_SQL);
    await p.query(TODO_PREFERENCES_TABLE_SQL);
    await p.query(WATCH_TODO_TABLE_SQL);
    await ensureColumn(p, "watch_todo_links", "token_ciphertext", "VARBINARY(96) NULL AFTER token_hash");
    await ensureColumn(p, "watch_todo_links", "include_pickups", "TINYINT(1) NOT NULL DEFAULT 0 AFTER allow_complete");
    await p.query(PICKUP_CODE_TABLE_SQL);
    await p.query(PERSISTENT_TODO_TABLE_SQL);
    await ensureColumn(p, "personal_persistent_todos", "sort_order", "INT UNSIGNED NULL AFTER content");
    await p.query(TODO_DAY_ORDER_SQL);
    if (await tableExists(p, "personal_todos")) await ensureTodoQuadrantNullable(p);
    await ensureRolesTables(p);
    await ensureAiChatTables(p);
    await p.query(NOTES_TABLE_SQL);

    await ensureUserIdColumn(p, "auth_sessions", "token_hash", mamaUserId);

    await p.query(`
      CREATE TABLE IF NOT EXISTS login_logs (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NULL,
        username VARCHAR(32) NOT NULL,
        ip_address VARCHAR(45) NULL,
        user_agent VARCHAR(255) NULL,
        status ENUM('success', 'failed', 'locked') NOT NULL,
        message VARCHAR(255) NOT NULL DEFAULT '',
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX idx_login_logs_user_id (user_id),
        INDEX idx_login_logs_username (username),
        INDEX idx_login_logs_status (status),
        INDEX idx_login_logs_created_at (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    if (await tableExists(p, "holiday_overrides")) {
      await ensureUserIdColumn(p, "holiday_overrides", "holiday_date", mamaUserId);
      await ensurePrimaryKey(p, "holiday_overrides", ["user_id", "holiday_date"]);
    }

    if (await tableExists(p, "doc_schedule_blocks")) {
      await p.query(DOC_CATEGORY_META_SQL);
      await p.query(WORK_REPORT_SOURCES_SQL);
      await p.query(WORK_REPORT_EVENTS_SQL);
      await p.query(WORK_REPORTS_SQL);
      await ensureDocCategoryCustomLabel(p);
      await ensureUserIdColumn(p, "doc_schedule_blocks", "id", mamaUserId);

      if (!(await columnExists(p, "doc_schedule_blocks", "record_type"))) {
        await p.query("ALTER TABLE doc_schedule_blocks ADD COLUMN record_type VARCHAR(20) NOT NULL DEFAULT 'daily' AFTER schedule_date");
      }
      if (!(await columnExists(p, "doc_schedule_blocks", "period_start"))) {
        await p.query("ALTER TABLE doc_schedule_blocks ADD COLUMN period_start DATE NULL AFTER record_type");
      }

      // Backfill legacy transport keys. New code uses record_type/period_start,
      // while schedule_date intentionally remains unchanged for older clients.
      await p.query(`
        UPDATE doc_schedule_blocks
        SET record_type = 'private_todo', period_start = NULL
        WHERE schedule_date = '2099-12-31' AND record_type = 'daily'
      `);
      await p.query(`
        UPDATE doc_schedule_blocks
        SET record_type = 'weekly',
            period_start = STR_TO_DATE(CONCAT(YEAR(schedule_date) - 5000, DATE_FORMAT(schedule_date, '-%m-%d')), '%Y-%m-%d')
        WHERE schedule_date >= '5000-01-01' AND record_type = 'daily'
      `);
      await ensureIndex(
        p,
        "doc_schedule_blocks",
        "idx_doc_schedule_user_type_period",
        "user_id, is_deleted, record_type, period_start"
      );
    }

    if (await tableExists(p, "weather_geocoding_cache")) {
      await ensureUserIdColumn(p, "weather_geocoding_cache", "query_name", mamaUserId);
      await ensurePrimaryKey(p, "weather_geocoding_cache", ["user_id", "query_name"]);
    }

    if (await tableExists(p, "weather_forecast_cache")) {
      await ensureUserIdColumn(p, "weather_forecast_cache", "lat_lon_key", mamaUserId);
      await ensurePrimaryKey(p, "weather_forecast_cache", ["user_id", "lat_lon_key"]);
    }

    if (await tableExists(p, "food_recipes")) {
      await ensureUserIdColumn(p, "food_recipes", "id", mamaUserId);
      await ensurePrimaryKey(p, "food_recipes", ["user_id", "id"]);
    }

    const checkSql = `
      SELECT COUNT(*) AS count
      FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'doc_schedule_blocks'
        AND column_name = 'todo_time'
    `;
    const [rows] = await p.query(checkSql);
    const exists = rows[0]?.count > 0;
    if (!exists) {
      console.log("检测到数据库中缺少 todo_time 列，正在自动添加...");
      await p.query(`
        ALTER TABLE doc_schedule_blocks 
        ADD COLUMN todo_time VARCHAR(10) NULL DEFAULT NULL AFTER category
      `);
      console.log("todo_time 列自动添加成功！");
    }

    const checkIsDeletedSql = `
      SELECT COUNT(*) AS count
      FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'doc_schedule_blocks'
        AND column_name = 'is_deleted'
    `;
    const [isDeletedRows] = await p.query(checkIsDeletedSql);
    const isDeletedExists = isDeletedRows[0]?.count > 0;
    if (!isDeletedExists) {
      console.log("检测到数据库中缺少 is_deleted 列，正在自动添加...");
      await p.query(`
        ALTER TABLE doc_schedule_blocks 
        ADD COLUMN is_deleted TINYINT(1) NOT NULL DEFAULT 0 AFTER sequence
      `);
      console.log("is_deleted 列自动添加成功！");
    }

    if (await tableExists(p, "doc_schedule_blocks")) {
      await ensureIndex(
        p,
        "doc_schedule_blocks",
        "idx_doc_schedule_user_deleted_date",
        "user_id, is_deleted, schedule_date"
      );
    }

    // 检测并创建 food_recipes 表
    const checkTableSql = `
      SELECT COUNT(*) AS count 
      FROM information_schema.tables 
      WHERE table_schema = DATABASE() 
        AND table_name = 'food_recipes'
    `;
    const [tableRows] = await p.query(checkTableSql);
    if (tableRows[0]?.count === 0) {
      console.log("检测到数据库中缺少 food_recipes 表，正在自动创建...");
      await p.query(`
        CREATE TABLE food_recipes (
          user_id BIGINT UNSIGNED NOT NULL,
          id VARCHAR(36) NOT NULL,
          name VARCHAR(64) NOT NULL,
          weight INT NOT NULL DEFAULT 1,
          sequence INT NOT NULL DEFAULT 0,
          created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
          PRIMARY KEY (user_id, id),
          INDEX idx_food_recipes_user_id (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
      `);
      console.log("food_recipes 表自动创建成功！");
    }

    // 检测并创建 user_stock_watchlist 表
    const checkStockWatchlistTableSql = `
      SELECT COUNT(*) AS count 
      FROM information_schema.tables 
      WHERE table_schema = DATABASE() 
        AND table_name = 'user_stock_watchlist'
    `;
    const [stockWatchlistTableRows] = await p.query(checkStockWatchlistTableSql);
    if (stockWatchlistTableRows[0]?.count === 0) {
      console.log("检测到数据库中缺少 user_stock_watchlist 表，正在自动创建...");
      await p.query(`
        CREATE TABLE user_stock_watchlist (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          user_id BIGINT UNSIGNED NOT NULL,
          code VARCHAR(32) NOT NULL,
          type ENUM('stock', 'fund') NOT NULL DEFAULT 'stock',
          is_pinned TINYINT(1) NOT NULL DEFAULT 0,
          sort_order INT NOT NULL DEFAULT 0,
          created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
          UNIQUE KEY uk_user_code_type (user_id, code, type),
          INDEX idx_user_stock_watchlist_user_id (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
      `);
      console.log("user_stock_watchlist 表自动创建成功！");
    }

    const [docLinkTableRows] = await p.query(`
      SELECT COUNT(*) AS count
      FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name = 'user_doc_links'
    `);
    if (docLinkTableRows[0]?.count === 0) {
      await p.query(`
        CREATE TABLE user_doc_links (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          user_id BIGINT UNSIGNED NOT NULL,
          title VARCHAR(64) NOT NULL,
          url VARCHAR(2048) NOT NULL,
          note VARCHAR(255) NOT NULL DEFAULT '',
          sort_order INT NOT NULL DEFAULT 0,
          created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
          INDEX idx_user_doc_links_user_order (user_id, sort_order)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
      `);
      console.log("user_doc_links 表自动创建成功！");
    }
    if (!(await columnExists(p, "user_doc_links", "note"))) {
      await p.query("ALTER TABLE user_doc_links ADD COLUMN note VARCHAR(255) NOT NULL DEFAULT '' AFTER url");
    }

    await p.query(`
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
    if ((await getColumnCollation(p, "user_command_categories", "name")) !== "utf8mb4_bin") {
      await p.query(`
        ALTER TABLE user_command_categories
        MODIFY name VARCHAR(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL
      `);
    }
    if (!(await indexExists(p, "user_command_categories", "uk_user_command_category_owner"))) {
      await p.query(`
        ALTER TABLE user_command_categories
        ADD UNIQUE KEY uk_user_command_category_owner (user_id, id)
      `);
    }
    await p.query(`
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
    if (!(await foreignKeyExists(p, "user_commands", "fk_user_commands_category_owner"))) {
      await p.query(`
        DELETE uc
          FROM user_commands AS uc
          LEFT JOIN user_command_categories AS category
            ON category.user_id = uc.user_id AND category.id = uc.category_id
         WHERE category.id IS NULL
      `);
      await p.query(`
        ALTER TABLE user_commands
        ADD CONSTRAINT fk_user_commands_category_owner
          FOREIGN KEY (user_id, category_id)
          REFERENCES user_command_categories (user_id, id)
          ON DELETE CASCADE
      `);
    }

    const [desktopAppTableRows] = await p.query(`
      SELECT COUNT(*) AS count
      FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name = 'user_desktop_apps'
    `);
    if (desktopAppTableRows[0]?.count === 0) {
      await p.query(`
        CREATE TABLE user_desktop_apps (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          user_id BIGINT UNSIGNED NOT NULL,
          name VARCHAR(64) NOT NULL,
          description VARCHAR(160) NOT NULL DEFAULT '',
          executable VARCHAR(1024) NOT NULL,
          arguments_json JSON NOT NULL,
          icon VARCHAR(32) NOT NULL DEFAULT 'AppWindow',
          accent VARCHAR(16) NOT NULL DEFAULT 'teal',
          sort_order INT NOT NULL DEFAULT 0,
          created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
          INDEX idx_user_desktop_apps_user_order (user_id, sort_order)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
      `);
      console.log("user_desktop_apps 表已创建。");
    }

    await p.query(`
      CREATE TABLE IF NOT EXISTS user_minesweeper_progress (
        user_id BIGINT UNSIGNED NOT NULL,
        difficulty VARCHAR(16) NOT NULL,
        game_id CHAR(36) NOT NULL,
        board_rows SMALLINT UNSIGNED NOT NULL,
        board_cols SMALLINT UNSIGNED NOT NULL,
        mine_count SMALLINT UNSIGNED NOT NULL,
        mines_json JSON NOT NULL,
        revealed_json JSON NOT NULL,
        flagged_json JSON NOT NULL,
        status ENUM('playing', 'lost') NOT NULL DEFAULT 'playing',
        exploded_index INT UNSIGNED NULL,
        elapsed_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        timer_active TINYINT(1) NOT NULL DEFAULT 1,
        last_active_at DATETIME(3) NULL,
        started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (user_id, difficulty),
        UNIQUE KEY uk_minesweeper_progress_game (user_id, game_id),
        INDEX idx_minesweeper_progress_updated (user_id, updated_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    await ensureColumn(
      p,
      "user_minesweeper_progress",
      "timer_active",
      "TINYINT(1) NOT NULL DEFAULT 0 AFTER revision"
    );
    await ensureColumn(
      p,
      "user_minesweeper_progress",
      "last_active_at",
      "DATETIME(3) NULL AFTER timer_active"
    );

    await p.query(`
      CREATE TABLE IF NOT EXISTS minesweeper_scores (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        game_id CHAR(36) NOT NULL,
        difficulty VARCHAR(16) NOT NULL,
        board_rows SMALLINT UNSIGNED NOT NULL,
        board_cols SMALLINT UNSIGNED NOT NULL,
        mine_count SMALLINT UNSIGNED NOT NULL,
        duration_ms BIGINT UNSIGNED NOT NULL,
        completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        UNIQUE KEY uk_minesweeper_score_game (user_id, game_id),
        INDEX idx_minesweeper_scores_user (user_id, difficulty, duration_ms, completed_at),
        INDEX idx_minesweeper_scores_rank (difficulty, duration_ms, completed_at, id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    // 检测并创建 menus 表
    const checkMenusTableSql = `
      SELECT COUNT(*) AS count 
      FROM information_schema.tables 
      WHERE table_schema = DATABASE() 
        AND table_name = 'menus'
    `;
    const [menusTableRows] = await p.query(checkMenusTableSql);
    if (menusTableRows[0]?.count === 0) {
      console.log("检测到数据库中缺少 menus 表，正在自动创建...");
      await p.query(`
        CREATE TABLE menus (
          menu_key VARCHAR(64) NOT NULL PRIMARY KEY,
          label VARCHAR(128) NOT NULL,
          description VARCHAR(255) NOT NULL DEFAULT '',
          parent_key VARCHAR(64) NULL,
          type VARCHAR(32) NOT NULL DEFAULT 'page',
          path VARCHAR(255) NOT NULL DEFAULT '',
          icon VARCHAR(64) NOT NULL DEFAULT '',
          visible_in_sidebar TINYINT(1) NOT NULL DEFAULT 1,
          sort_order INT NOT NULL DEFAULT 9999,
          updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
      `);
      console.log("menus 表自动创建成功！");
    }

    // 检测并创建 ai_news 表
    const checkAiNewsTableSql = `
      SELECT COUNT(*) AS count 
      FROM information_schema.tables 
      WHERE table_schema = DATABASE() 
        AND table_name = 'ai_news'
    `;
    const [aiNewsTableRows] = await p.query(checkAiNewsTableSql);
    if (aiNewsTableRows[0]?.count === 0) {
      console.log("检测到数据库中缺少 ai_news 表，正在自动创建...");
      await p.query(`
        CREATE TABLE ai_news (
          issue_date VARCHAR(10) NOT NULL PRIMARY KEY,
          pub_date VARCHAR(64) NOT NULL,
          title VARCHAR(128) NOT NULL,
          xml_content LONGTEXT NOT NULL,
          updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
      `);
      console.log("ai_news 表自动创建成功！");
    }

    // 动态检测并扩展缺少的字段
    const columnsToExtend = [
      { name: "parent_key", definition: "VARCHAR(64) NULL AFTER description" },
      { name: "type", definition: "VARCHAR(32) NOT NULL DEFAULT 'page' AFTER parent_key" },
      { name: "path", definition: "VARCHAR(255) NOT NULL DEFAULT '' AFTER type" },
      { name: "icon", definition: "VARCHAR(64) NOT NULL DEFAULT '' AFTER path" },
      { name: "visible_in_sidebar", definition: "TINYINT(1) NOT NULL DEFAULT 1 AFTER icon" },
      { name: "sort_order", definition: "INT NOT NULL DEFAULT 9999 AFTER visible_in_sidebar" }
    ];
    for (const col of columnsToExtend) {
      if (!(await columnExists(p, "menus", col.name))) {
        console.log(`检测到 menus 表中缺少 ${col.name} 列，正在自动添加...`);
        await p.query(`ALTER TABLE menus ADD COLUMN ${col.name} ${col.definition}`);
      }
    }

    // 无论表是否新建，均 INSERT INTO ... ON DUPLICATE KEY UPDATE 填充或同步预设菜单项（避免覆盖用户修改过的 label 和 description）
    for (const menu of MENU_CATALOG) {
      await p.query(
        `INSERT INTO menus 
          (menu_key, label, description, parent_key, type, path, icon, visible_in_sidebar, sort_order) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          parent_key = VALUES(parent_key),
          type = VALUES(type),
          path = VALUES(path),
          icon = VALUES(icon),
          visible_in_sidebar = VALUES(visible_in_sidebar),
          sort_order = VALUES(sort_order)`,
        [
          menu.key,
          menu.label,
          menu.description,
          menu.parentKey || null,
          menu.type || "page",
          menu.path || "",
          menu.iconName || "",
          menu.visibleInSidebar !== false ? 1 : 0,
          menu.sortOrder || 9999
        ]
      );
    }

    const legacyGameMenuKeys = [
      ...LEGACY_GAME_PERMISSION_KEYS,
      ...LEGACY_GAME_LEADERBOARD_PERMISSION_KEYS
    ];
    await p.query(
      `DELETE FROM menus
        WHERE menu_key IN (${legacyGameMenuKeys.map(() => "?").join(", ")})`,
      legacyGameMenuKeys
    );
    await migrateRoleMenuLayouts(p);
  } catch (error) {
    console.error("执行数据库迁移检查出错:", error);
    throw error;
  }
}

async function tableExists(p, tableName) {
  const [rows] = await p.query(
    `SELECT COUNT(*) AS count
       FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name = ?`,
    [tableName]
  );

  return rows[0]?.count > 0;
}

export function getPool() {
  if (!pool) {
    pool = mysql.createPool(CONFIG.db);
  }

  return pool;
}

export async function ensureDatabaseReady() {
  const currentPool = getPool();
  if (!migrationPromise) {
    migrationPromise = checkAndMigrateDb(currentPool).catch((err) => {
      migrationError = err;
      console.error("数据库迁移检查失败:", err);
    });
  }
  await migrationPromise;
  if (migrationError) throw migrationError;
}

export async function closePool() {
  if (pool) {
    await pool.end();
    pool = undefined;
    migrationPromise = undefined;
    migrationError = undefined;
  }
}
