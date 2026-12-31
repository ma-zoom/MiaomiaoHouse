/*!40101 SET NAMES utf8mb4 */;

-- 表结构已于 2026-11-12 根据 DBX 中 ma_light_app 的 63 张表核对同步。
-- 本文件用于首次初始化；已有数据库升级请按部署文档执行对应迁移。

CREATE DATABASE IF NOT EXISTS ma_light_app
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_general_ci;

USE ma_light_app;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(32) NOT NULL,
  display_name VARCHAR(64) NOT NULL,
  role VARCHAR(32) NOT NULL DEFAULT 'user',
  status ENUM('active', 'disabled') NOT NULL DEFAULT 'active',
  auth_type ENUM('dynamic', 'password') NOT NULL DEFAULT 'password',
  event1_date DATE NULL,
  event1_title VARCHAR(64) NULL,
  event2_date DATE NULL,
  event2_title VARCHAR(64) NULL,
  weather_lat DECIMAL(10, 6) NULL,
  weather_lng DECIMAL(10, 6) NULL,
  weather_city_name VARCHAR(128) NULL,
  weather_admin1 VARCHAR(128) NULL,
  weather_country VARCHAR(128) NULL,
  stock_holdings JSON NULL,
  fund_holdings JSON NULL,
  entry_date DATE NULL,
  password_hash VARCHAR(255) NULL,
  password_salt VARCHAR(64) NULL,
  password_iterations INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_users_username (username),
  INDEX idx_users_role (role),
  INDEX idx_users_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO users
  (id, username, display_name, role, status, auth_type, event1_date, event1_title, event2_date, event2_title, entry_date, password_hash, password_salt, password_iterations, created_at, updated_at)
VALUES
  (1, 'MAMA', 'MAMA', 'super_admin', 'active', 'dynamic', NULL, NULL, NULL, NULL, NULL, 'CdrpQIIbU5rumIdhcISKAVJc293T/jVlb4HY/Igw3vA=', 'aK9ereF1YYIYcMGNWatvhw', 120000, NOW(3), NOW(3))
ON DUPLICATE KEY UPDATE
  display_name = VALUES(display_name),
  role = 'super_admin',
  status = 'active',
  auth_type = 'dynamic',
  event1_date = VALUES(event1_date),
  event1_title = VALUES(event1_title),
  event2_date = VALUES(event2_date),
  event2_title = VALUES(event2_title),
  entry_date = VALUES(entry_date),
  password_hash = VALUES(password_hash),
  password_salt = VALUES(password_salt),
  password_iterations = VALUES(password_iterations),
  updated_at = NOW(3);

ALTER TABLE users MODIFY role VARCHAR(32) NOT NULL DEFAULT 'user';

CREATE TABLE IF NOT EXISTS user_work_preferences (
  user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  schedule_json JSON NOT NULL,
  skipped_overtime_dates_json JSON NOT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_work_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

SET @roles_show_sidebar_pet_exists = (
  SELECT COUNT(*)
    FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'roles'
     AND column_name = 'show_sidebar_pet'
);

SET @add_roles_show_sidebar_pet_sql = IF(
  @roles_show_sidebar_pet_exists = 0,
  'ALTER TABLE roles ADD COLUMN show_sidebar_pet TINYINT(1) NOT NULL DEFAULT 1 AFTER is_system',
  'SELECT 1'
);

PREPARE add_roles_show_sidebar_pet_stmt FROM @add_roles_show_sidebar_pet_sql;
EXECUTE add_roles_show_sidebar_pet_stmt;
DEALLOCATE PREPARE add_roles_show_sidebar_pet_stmt;

SET @roles_sidebar_pet_ids_exists = (
  SELECT COUNT(*)
    FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'roles'
     AND column_name = 'sidebar_pet_ids'
);

SET @add_roles_sidebar_pet_ids_sql = IF(
  @roles_sidebar_pet_ids_exists = 0,
  'ALTER TABLE roles ADD COLUMN sidebar_pet_ids VARCHAR(255) NOT NULL DEFAULT ''__legacy__'' AFTER show_sidebar_pet',
  'SELECT 1'
);

PREPARE add_roles_sidebar_pet_ids_stmt FROM @add_roles_sidebar_pet_ids_sql;
EXECUTE add_roles_sidebar_pet_ids_stmt;
DEALLOCATE PREPARE add_roles_sidebar_pet_ids_stmt;

UPDATE roles
   SET sidebar_pet_ids = IF(
     show_sidebar_pet = 0,
     '[]',
     '["yier-bubu","kabi","pearl-idol","tide-muse"]'
   )
 WHERE sidebar_pet_ids = '__legacy__';

CREATE TABLE IF NOT EXISTS role_menu_permissions (
  role_key VARCHAR(32) NOT NULL,
  menu_key VARCHAR(64) NOT NULL,
  parent_key VARCHAR(64) NULL,
  can_access TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 9999,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (role_key, menu_key),
  INDEX idx_role_menu_permissions_menu_key (menu_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key VARCHAR(64) NOT NULL PRIMARY KEY,
  setting_value VARCHAR(255) NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO app_settings
  (setting_key, setting_value, updated_at)
VALUES
  ('sidebar_pet_global_visible', 'true', NOW(3)),
  ('codex_quota_global_visible', 'true', NOW(3)),
  ('codex_quota_refresh_minutes', '3', NOW(3)),
  ('theme_schedule', '{"enabled":false,"darkStart":"19:00","darkEnd":"07:00","timeZone":"Asia/Shanghai"}', NOW(3))
ON DUPLICATE KEY UPDATE
  setting_key = VALUES(setting_key);

SET @role_menu_sort_order_exists = (
  SELECT COUNT(*)
    FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'role_menu_permissions'
     AND column_name = 'sort_order'
);

SET @add_role_menu_sort_order_sql = IF(
  @role_menu_sort_order_exists = 0,
  'ALTER TABLE role_menu_permissions ADD COLUMN sort_order INT NOT NULL DEFAULT 9999 AFTER can_access',
  'SELECT 1'
);

PREPARE add_role_menu_sort_order_stmt FROM @add_role_menu_sort_order_sql;
EXECUTE add_role_menu_sort_order_stmt;
DEALLOCATE PREPARE add_role_menu_sort_order_stmt;

INSERT INTO roles
  (role_key, name, description, status, is_system, show_sidebar_pet, sidebar_pet_ids, created_at, updated_at)
VALUES
  ('super_admin', '超级管理员', '拥有全部菜单和管理权限，默认保留给 MAMA。', 'active', 1, 1, '["yier-bubu","kabi","pearl-idol","tide-muse"]', NOW(3), NOW(3)),
  ('user', '普通用户', '默认业务用户，可使用基础业务菜单。', 'active', 1, 1, '["yier-bubu","kabi","pearl-idol","tide-muse"]', NOW(3), NOW(3))
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  description = VALUES(description),
  status = 'active',
  is_system = 1,
  updated_at = NOW(3);

INSERT INTO role_menu_permissions
  (role_key, menu_key, can_access, sort_order, updated_at)
VALUES
  ('super_admin', 'home', 1, 0, NOW(3)),
  ('super_admin', 'holiday-override-edit', 1, 10, NOW(3)),
  ('super_admin', 'minesweeper', 1, 12, NOW(3)),
  ('super_admin', 'minesweeper-leaderboard', 1, 14, NOW(3)),
  ('super_admin', 'reaction-test', 1, 16, NOW(3)),
  ('super_admin', 'reaction-test-leaderboard', 1, 18, NOW(3)),
  ('super_admin', 'game-2048', 1, 19, NOW(3)),
  ('super_admin', 'game-2048-leaderboard', 1, 21, NOW(3)),
  ('super_admin', 'sliding-puzzle', 1, 22, NOW(3)),
  ('super_admin', 'sliding-puzzle-leaderboard', 1, 24, NOW(3)),
  ('super_admin', 'memory-match', 1, 26, NOW(3)),
  ('super_admin', 'memory-match-leaderboard', 1, 28, NOW(3)),
  ('super_admin', 'tetris', 1, 29, NOW(3)),
  ('super_admin', 'tetris-leaderboard', 1, 31, NOW(3)),
  ('super_admin', 'lights-out', 1, 33, NOW(3)),
  ('super_admin', 'lights-out-leaderboard', 1, 35, NOW(3)),
  ('super_admin', 'sudoku', 1, 36, NOW(3)),
  ('super_admin', 'sudoku-leaderboard', 1, 37, NOW(3)),
  ('super_admin', 'daily', 1, 20, NOW(3)),
  ('super_admin', 'calendar', 1, 32, NOW(3)),
  ('super_admin', 'doc-schedule', 1, 30, NOW(3)),
  ('super_admin', 'accounting', 1, 117, NOW(3)),
  ('super_admin', 'weather', 1, 40, NOW(3)),
  ('super_admin', 'food-wheel', 1, 50, NOW(3)),
  ('super_admin', 'ai-news', 1, 60, NOW(3)),
  ('super_admin', 'dev-guide', 1, 65, NOW(3)),
  ('super_admin', 'tools', 1, 70, NOW(3)),
  ('super_admin', 'ai-chat', 1, 75, NOW(3)),
  ('super_admin', 'formatter', 1, 80, NOW(3)),
  ('super_admin', 'text-diff', 1, 85, NOW(3)),
  ('super_admin', 'conversion', 1, 90, NOW(3)),
  ('super_admin', 'page-cycle', 1, 95, NOW(3)),
  ('super_admin', 'market', 1, 100, NOW(3)),
  ('super_admin', 'stock', 1, 110, NOW(3)),
  ('super_admin', 'system', 1, 120, NOW(3)),
  ('super_admin', 'admin-user-data', 1, 125, NOW(3)),
  ('super_admin', 'users', 1, 130, NOW(3))
ON DUPLICATE KEY UPDATE
  can_access = 1,
  updated_at = NOW(3);

INSERT IGNORE INTO role_menu_permissions
  (role_key, menu_key, can_access, sort_order, updated_at)
VALUES
  ('user', 'home', 1, 0, NOW(3)),
  ('user', 'daily', 1, 10, NOW(3)),
  ('user', 'calendar', 1, 23, NOW(3)),
  ('user', 'doc-schedule', 1, 20, NOW(3)),
  ('user', 'accounting', 1, 27, NOW(3)),
  ('user', 'weather', 1, 30, NOW(3)),
  ('user', 'food-wheel', 1, 40, NOW(3)),
  ('user', 'ai-news', 1, 50, NOW(3)),
  ('user', 'dev-guide', 1, 55, NOW(3)),
  ('user', 'tools', 1, 60, NOW(3)),
  ('user', 'formatter', 1, 70, NOW(3)),
  ('user', 'text-diff', 1, 75, NOW(3)),
  ('user', 'conversion', 1, 80, NOW(3)),
  ('user', 'page-cycle', 1, 85, NOW(3)),
  ('user', 'market', 1, 90, NOW(3)),
  ('user', 'stock', 1, 100, NOW(3));

SET @mama_user_id = (
  SELECT id FROM users WHERE username = 'MAMA' LIMIT 1
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash CHAR(64) NOT NULL PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  ip_address VARCHAR(45) NULL,
  created_at DATETIME(3) NOT NULL,
  last_active_at DATETIME(3) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  INDEX idx_auth_sessions_user_id (user_id),
  INDEX idx_auth_sessions_expires_at (expires_at),
  INDEX idx_auth_sessions_revoked_at (revoked_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

SET @ip_column_exists = (
  SELECT COUNT(*)
    FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'auth_sessions'
     AND column_name = 'ip_address'
);

SET @add_ip_column_sql = IF(
  @ip_column_exists = 0,
  'ALTER TABLE auth_sessions ADD COLUMN ip_address VARCHAR(45) NULL AFTER token_hash',
  'SELECT 1'
);

PREPARE add_ip_column_stmt FROM @add_ip_column_sql;
EXECUTE add_ip_column_stmt;
DEALLOCATE PREPARE add_ip_column_stmt;

SET @auth_sessions_user_column_exists = (
  SELECT COUNT(*)
    FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'auth_sessions'
     AND column_name = 'user_id'
);

SET @add_auth_sessions_user_column_sql = IF(
  @auth_sessions_user_column_exists = 0,
  'ALTER TABLE auth_sessions ADD COLUMN user_id BIGINT UNSIGNED NULL AFTER token_hash',
  'SELECT 1'
);

PREPARE add_auth_sessions_user_column_stmt FROM @add_auth_sessions_user_column_sql;
EXECUTE add_auth_sessions_user_column_stmt;
DEALLOCATE PREPARE add_auth_sessions_user_column_stmt;

UPDATE auth_sessions SET user_id = @mama_user_id WHERE user_id IS NULL;
ALTER TABLE auth_sessions MODIFY user_id BIGINT UNSIGNED NOT NULL;

CREATE TABLE IF NOT EXISTS holiday_overrides (
  user_id BIGINT UNSIGNED NOT NULL,
  holiday_date DATE NOT NULL,
  override_type ENUM('holiday', 'workday') NOT NULL,
  name VARCHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, holiday_date),
  INDEX idx_holiday_overrides_user_id (user_id),
  INDEX idx_holiday_overrides_type (override_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS weather_geocoding_cache (
  user_id BIGINT UNSIGNED NOT NULL,
  query_name VARCHAR(100) NOT NULL,
  results_json TEXT NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, query_name),
  INDEX idx_weather_geocoding_cache_user_id (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS weather_forecast_cache (
  user_id BIGINT UNSIGNED NOT NULL,
  lat_lon_key VARCHAR(50) NOT NULL,
  forecast_json TEXT NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, lat_lon_key),
  INDEX idx_weather_forecast_cache_user_id (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 日报子分类的工作阶段独立保存，不重复写入分类下的每条待办。
CREATE TABLE IF NOT EXISTS doc_schedule_category_meta (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  schedule_date DATE NOT NULL,
  parent_category VARCHAR(64) COLLATE utf8mb4_bin NOT NULL DEFAULT '默认',
  category VARCHAR(64) COLLATE utf8mb4_bin NOT NULL DEFAULT '常规',
  stage VARCHAR(20) NULL,
  custom_label VARCHAR(32) NULL,
  development_progress TINYINT UNSIGNED NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_doc_category_meta (user_id, schedule_date, parent_category, category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS doc_schedule_blocks (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  schedule_date DATE NOT NULL,
  record_type VARCHAR(20) NOT NULL DEFAULT 'daily',
  period_start DATE NULL,
  block_type VARCHAR(20) NOT NULL DEFAULT 'text',
  content TEXT NOT NULL,
  completed TINYINT(1) NOT NULL DEFAULT 0,
  parent_category VARCHAR(64) NOT NULL DEFAULT '默认',
  category VARCHAR(64) NOT NULL DEFAULT '常规',
  todo_time VARCHAR(10) NULL DEFAULT NULL,
  sequence INT NOT NULL,
  is_deleted TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_doc_schedule_blocks_user_id (user_id),
  INDEX idx_doc_schedule_user_deleted_date (user_id, is_deleted, schedule_date),
  INDEX idx_doc_schedule_user_type_period (user_id, is_deleted, record_type, period_start),
  INDEX idx_schedule_date (schedule_date),
  INDEX idx_sequence (sequence)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

SET @parent_category_column_exists = (
  SELECT COUNT(*)
    FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'doc_schedule_blocks'
     AND column_name = 'parent_category'
);

SET @add_parent_category_column_sql = IF(
  @parent_category_column_exists = 0,
  'ALTER TABLE doc_schedule_blocks ADD COLUMN parent_category VARCHAR(64) NOT NULL DEFAULT \'默认\' AFTER completed',
  'SELECT 1'
);

PREPARE add_parent_category_column_stmt FROM @add_parent_category_column_sql;
EXECUTE add_parent_category_column_stmt;
DEALLOCATE PREPARE add_parent_category_column_stmt;

SET @todo_time_column_exists = (
  SELECT COUNT(*)
    FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'doc_schedule_blocks'
     AND column_name = 'todo_time'
);

SET @add_todo_time_column_sql = IF(
  @todo_time_column_exists = 0,
  'ALTER TABLE doc_schedule_blocks ADD COLUMN todo_time VARCHAR(10) NULL DEFAULT NULL AFTER category',
  'SELECT 1'
);

PREPARE add_todo_time_column_stmt FROM @add_todo_time_column_sql;
EXECUTE add_todo_time_column_stmt;
DEALLOCATE PREPARE add_todo_time_column_stmt;

SET @is_deleted_column_exists = (
  SELECT COUNT(*)
    FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'doc_schedule_blocks'
     AND column_name = 'is_deleted'
);

SET @add_is_deleted_column_sql = IF(
  @is_deleted_column_exists = 0,
  'ALTER TABLE doc_schedule_blocks ADD COLUMN is_deleted TINYINT(1) NOT NULL DEFAULT 0 AFTER sequence',
  'SELECT 1'
);

PREPARE add_is_deleted_column_stmt FROM @add_is_deleted_column_sql;
EXECUTE add_is_deleted_column_stmt;
DEALLOCATE PREPARE add_is_deleted_column_stmt;

SET @doc_record_type_column_exists = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE() AND table_name = 'doc_schedule_blocks' AND column_name = 'record_type'
);
SET @add_doc_record_type_column_sql = IF(
  @doc_record_type_column_exists = 0,
  'ALTER TABLE doc_schedule_blocks ADD COLUMN record_type VARCHAR(20) NOT NULL DEFAULT \'daily\' AFTER schedule_date',
  'SELECT 1'
);
PREPARE add_doc_record_type_column_stmt FROM @add_doc_record_type_column_sql;
EXECUTE add_doc_record_type_column_stmt;
DEALLOCATE PREPARE add_doc_record_type_column_stmt;

SET @doc_period_start_column_exists = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE() AND table_name = 'doc_schedule_blocks' AND column_name = 'period_start'
);
SET @add_doc_period_start_column_sql = IF(
  @doc_period_start_column_exists = 0,
  'ALTER TABLE doc_schedule_blocks ADD COLUMN period_start DATE NULL AFTER record_type',
  'SELECT 1'
);
PREPARE add_doc_period_start_column_stmt FROM @add_doc_period_start_column_sql;
EXECUTE add_doc_period_start_column_stmt;
DEALLOCATE PREPARE add_doc_period_start_column_stmt;

UPDATE doc_schedule_blocks
   SET record_type = 'private_todo', period_start = NULL
 WHERE schedule_date = '2099-12-31' AND record_type = 'daily';
UPDATE doc_schedule_blocks
   SET record_type = 'weekly',
       period_start = STR_TO_DATE(CONCAT(YEAR(schedule_date) - 5000, DATE_FORMAT(schedule_date, '-%m-%d')), '%Y-%m-%d')
 WHERE schedule_date >= '5000-01-01' AND record_type = 'daily';

CREATE TABLE IF NOT EXISTS food_recipes (
  user_id BIGINT UNSIGNED NOT NULL,
  id VARCHAR(36) NOT NULL,
  name VARCHAR(64) NOT NULL,
  weight INT NOT NULL DEFAULT 1,
  sequence INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, id),
  INDEX idx_food_recipes_user_id (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS food_nearby_cache (
  lat_lon_key VARCHAR(50) NOT NULL PRIMARY KEY,
  results_json TEXT NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

SET @holiday_user_column_exists = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'holiday_overrides'
     AND column_name = 'user_id'
);
SET @add_holiday_user_column_sql = IF(
  @holiday_user_column_exists = 0,
  'ALTER TABLE holiday_overrides ADD COLUMN user_id BIGINT UNSIGNED NULL FIRST',
  'SELECT 1'
);
PREPARE add_holiday_user_column_stmt FROM @add_holiday_user_column_sql;
EXECUTE add_holiday_user_column_stmt;
DEALLOCATE PREPARE add_holiday_user_column_stmt;
UPDATE holiday_overrides SET user_id = @mama_user_id WHERE user_id IS NULL;
ALTER TABLE holiday_overrides MODIFY user_id BIGINT UNSIGNED NOT NULL;
SET @holiday_primary_key = (
  SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index)
    FROM information_schema.statistics
   WHERE table_schema = DATABASE()
     AND table_name = 'holiday_overrides'
     AND index_name = 'PRIMARY'
);
SET @holiday_primary_sql = IF(
  @holiday_primary_key = 'user_id,holiday_date',
  'SELECT 1',
  'ALTER TABLE holiday_overrides DROP PRIMARY KEY, ADD PRIMARY KEY (user_id, holiday_date)'
);
PREPARE holiday_primary_stmt FROM @holiday_primary_sql;
EXECUTE holiday_primary_stmt;
DEALLOCATE PREPARE holiday_primary_stmt;

SET @doc_user_column_exists = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'doc_schedule_blocks'
     AND column_name = 'user_id'
);
SET @add_doc_user_column_sql = IF(
  @doc_user_column_exists = 0,
  'ALTER TABLE doc_schedule_blocks ADD COLUMN user_id BIGINT UNSIGNED NULL AFTER id',
  'SELECT 1'
);
PREPARE add_doc_user_column_stmt FROM @add_doc_user_column_sql;
EXECUTE add_doc_user_column_stmt;
DEALLOCATE PREPARE add_doc_user_column_stmt;
UPDATE doc_schedule_blocks SET user_id = @mama_user_id WHERE user_id IS NULL;
ALTER TABLE doc_schedule_blocks MODIFY user_id BIGINT UNSIGNED NOT NULL;

SET @doc_pagination_index_exists = (
  SELECT COUNT(*) FROM information_schema.statistics
   WHERE table_schema = DATABASE()
     AND table_name = 'doc_schedule_blocks'
     AND index_name = 'idx_doc_schedule_user_deleted_date'
);
SET @add_doc_pagination_index_sql = IF(
  @doc_pagination_index_exists = 0,
  'ALTER TABLE doc_schedule_blocks ADD INDEX idx_doc_schedule_user_deleted_date (user_id, is_deleted, schedule_date)',
  'SELECT 1'
);
PREPARE add_doc_pagination_index_stmt FROM @add_doc_pagination_index_sql;
EXECUTE add_doc_pagination_index_stmt;
DEALLOCATE PREPARE add_doc_pagination_index_stmt;

SET @doc_type_period_index_exists = (
  SELECT COUNT(*) FROM information_schema.statistics
   WHERE table_schema = DATABASE()
     AND table_name = 'doc_schedule_blocks'
     AND index_name = 'idx_doc_schedule_user_type_period'
);
SET @add_doc_type_period_index_sql = IF(
  @doc_type_period_index_exists = 0,
  'ALTER TABLE doc_schedule_blocks ADD INDEX idx_doc_schedule_user_type_period (user_id, is_deleted, record_type, period_start)',
  'SELECT 1'
);
PREPARE add_doc_type_period_index_stmt FROM @add_doc_type_period_index_sql;
EXECUTE add_doc_type_period_index_stmt;
DEALLOCATE PREPARE add_doc_type_period_index_stmt;

SET @weather_geo_user_column_exists = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'weather_geocoding_cache'
     AND column_name = 'user_id'
);
SET @add_weather_geo_user_column_sql = IF(
  @weather_geo_user_column_exists = 0,
  'ALTER TABLE weather_geocoding_cache ADD COLUMN user_id BIGINT UNSIGNED NULL FIRST',
  'SELECT 1'
);
PREPARE add_weather_geo_user_column_stmt FROM @add_weather_geo_user_column_sql;
EXECUTE add_weather_geo_user_column_stmt;
DEALLOCATE PREPARE add_weather_geo_user_column_stmt;
UPDATE weather_geocoding_cache SET user_id = @mama_user_id WHERE user_id IS NULL;
ALTER TABLE weather_geocoding_cache MODIFY user_id BIGINT UNSIGNED NOT NULL;
SET @weather_geo_primary_key = (
  SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index)
    FROM information_schema.statistics
   WHERE table_schema = DATABASE()
     AND table_name = 'weather_geocoding_cache'
     AND index_name = 'PRIMARY'
);
SET @weather_geo_primary_sql = IF(
  @weather_geo_primary_key = 'user_id,query_name',
  'SELECT 1',
  'ALTER TABLE weather_geocoding_cache DROP PRIMARY KEY, ADD PRIMARY KEY (user_id, query_name)'
);
PREPARE weather_geo_primary_stmt FROM @weather_geo_primary_sql;
EXECUTE weather_geo_primary_stmt;
DEALLOCATE PREPARE weather_geo_primary_stmt;

SET @weather_forecast_user_column_exists = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'weather_forecast_cache'
     AND column_name = 'user_id'
);
SET @add_weather_forecast_user_column_sql = IF(
  @weather_forecast_user_column_exists = 0,
  'ALTER TABLE weather_forecast_cache ADD COLUMN user_id BIGINT UNSIGNED NULL FIRST',
  'SELECT 1'
);
PREPARE add_weather_forecast_user_column_stmt FROM @add_weather_forecast_user_column_sql;
EXECUTE add_weather_forecast_user_column_stmt;
DEALLOCATE PREPARE add_weather_forecast_user_column_stmt;
UPDATE weather_forecast_cache SET user_id = @mama_user_id WHERE user_id IS NULL;
ALTER TABLE weather_forecast_cache MODIFY user_id BIGINT UNSIGNED NOT NULL;
SET @weather_forecast_primary_key = (
  SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index)
    FROM information_schema.statistics
   WHERE table_schema = DATABASE()
     AND table_name = 'weather_forecast_cache'
     AND index_name = 'PRIMARY'
);
SET @weather_forecast_primary_sql = IF(
  @weather_forecast_primary_key = 'user_id,lat_lon_key',
  'SELECT 1',
  'ALTER TABLE weather_forecast_cache DROP PRIMARY KEY, ADD PRIMARY KEY (user_id, lat_lon_key)'
);
PREPARE weather_forecast_primary_stmt FROM @weather_forecast_primary_sql;
EXECUTE weather_forecast_primary_stmt;
DEALLOCATE PREPARE weather_forecast_primary_stmt;

SET @food_user_column_exists = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'food_recipes'
     AND column_name = 'user_id'
);
SET @add_food_user_column_sql = IF(
  @food_user_column_exists = 0,
  'ALTER TABLE food_recipes ADD COLUMN user_id BIGINT UNSIGNED NULL FIRST',
  'SELECT 1'
);
PREPARE add_food_user_column_stmt FROM @add_food_user_column_sql;
EXECUTE add_food_user_column_stmt;
DEALLOCATE PREPARE add_food_user_column_stmt;
UPDATE food_recipes SET user_id = @mama_user_id WHERE user_id IS NULL;
ALTER TABLE food_recipes MODIFY user_id BIGINT UNSIGNED NOT NULL;
SET @food_primary_key = (
  SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index)
    FROM information_schema.statistics
   WHERE table_schema = DATABASE()
     AND table_name = 'food_recipes'
     AND index_name = 'PRIMARY'
);
SET @food_primary_sql = IF(
  @food_primary_key = 'user_id,id',
  'SELECT 1',
  'ALTER TABLE food_recipes DROP PRIMARY KEY, ADD PRIMARY KEY (user_id, id)'
);
PREPARE food_primary_stmt FROM @food_primary_sql;
EXECUTE food_primary_stmt;
DEALLOCATE PREPARE food_primary_stmt;

-- 创建 menus 表
CREATE TABLE IF NOT EXISTS menus (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 检测并动态扩展 menus 表缺少的字段
SET @menus_parent_key_exists = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'menus'
     AND column_name = 'parent_key'
);
SET @add_menus_parent_key_sql = IF(
  @menus_parent_key_exists = 0,
  'ALTER TABLE menus ADD COLUMN parent_key VARCHAR(64) NULL AFTER description',
  'SELECT 1'
);
PREPARE add_menus_parent_key_stmt FROM @add_menus_parent_key_sql;
EXECUTE add_menus_parent_key_stmt;
DEALLOCATE PREPARE add_menus_parent_key_stmt;

SET @menus_type_exists = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'menus'
     AND column_name = 'type'
);
SET @add_menus_type_sql = IF(
  @menus_type_exists = 0,
  'ALTER TABLE menus ADD COLUMN type VARCHAR(32) NOT NULL DEFAULT \'page\' AFTER parent_key',
  'SELECT 1'
);
PREPARE add_menus_type_stmt FROM @add_menus_type_sql;
EXECUTE add_menus_type_stmt;
DEALLOCATE PREPARE add_menus_type_stmt;

SET @menus_path_exists = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'menus'
     AND column_name = 'path'
);
SET @add_menus_path_sql = IF(
  @menus_path_exists = 0,
  'ALTER TABLE menus ADD COLUMN path VARCHAR(255) NOT NULL DEFAULT \'\' AFTER type',
  'SELECT 1'
);
PREPARE add_menus_path_stmt FROM @add_menus_path_sql;
EXECUTE add_menus_path_stmt;
DEALLOCATE PREPARE add_menus_path_stmt;

SET @menus_icon_exists = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'menus'
     AND column_name = 'icon'
);
SET @add_menus_icon_sql = IF(
  @menus_icon_exists = 0,
  'ALTER TABLE menus ADD COLUMN icon VARCHAR(64) NOT NULL DEFAULT \'\' AFTER path',
  'SELECT 1'
);
PREPARE add_menus_icon_stmt FROM @add_menus_icon_sql;
EXECUTE add_menus_icon_stmt;
DEALLOCATE PREPARE add_menus_icon_stmt;

SET @menus_visible_exists = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'menus'
     AND column_name = 'visible_in_sidebar'
);
SET @add_menus_visible_sql = IF(
  @menus_visible_exists = 0,
  'ALTER TABLE menus ADD COLUMN visible_in_sidebar TINYINT(1) NOT NULL DEFAULT 1 AFTER icon',
  'SELECT 1'
);
PREPARE add_menus_visible_stmt FROM @add_menus_visible_sql;
EXECUTE add_menus_visible_stmt;
DEALLOCATE PREPARE add_menus_visible_stmt;

SET @menus_sort_exists = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'menus'
     AND column_name = 'sort_order'
);
SET @add_menus_sort_sql = IF(
  @menus_sort_exists = 0,
  'ALTER TABLE menus ADD COLUMN sort_order INT NOT NULL DEFAULT 9999 AFTER visible_in_sidebar',
  'SELECT 1'
);
PREPARE add_menus_sort_stmt FROM @add_menus_sort_sql;
EXECUTE add_menus_sort_stmt;
DEALLOCATE PREPARE add_menus_sort_stmt;

-- 插入初始的预设菜单项
INSERT IGNORE INTO menus (menu_key, label, description, parent_key, type, path, icon, visible_in_sidebar, sort_order) VALUES
  ('home', '主页', '时钟与日历', NULL, 'page', '/', 'Home', 1, 10),
  ('holiday-override-edit', '主页：假期设置操作', '控制是否可以修改或删除主页中的假期与工作状态设置', 'home', 'action', '', 'Settings', 0, 20),
  ('minesweeper', '扫雷游戏', '隐藏的休闲扫雷页面', NULL, 'page', '/minesweeper', 'Bomb', 0, 22),
  ('minesweeper-leaderboard', '扫雷：查看排行榜', '控制是否可以查看其他用户的扫雷最好成绩', 'minesweeper', 'action', '', 'Trophy', 0, 24),
  ('reaction-test', '反应力测试', '隐藏的休闲反应力测试页面', NULL, 'page', '/reaction-test', 'Zap', 0, 26),
  ('reaction-test-leaderboard', '反应力：查看排行榜', '控制是否可以查看其他用户的反应力最好成绩', 'reaction-test', 'action', '', 'Trophy', 0, 28),
  ('game-2048', '2048', '隐藏的休闲 2048 页面', NULL, 'page', '/2048', 'Grid2x2', 0, 30),
  ('game-2048-leaderboard', '2048：查看排行榜', '控制是否可以查看其他用户的 2048 最好成绩', 'game-2048', 'action', '', 'Trophy', 0, 32),
  ('sliding-puzzle', '数字华容道', '隐藏的休闲数字华容道页面', NULL, 'page', '/sliding-puzzle', 'Puzzle', 0, 34),
  ('sliding-puzzle-leaderboard', '华容道：查看排行榜', '控制是否可以查看其他用户的华容道最好成绩', 'sliding-puzzle', 'action', '', 'Trophy', 0, 36),
  ('memory-match', '记忆翻牌', '隐藏的休闲记忆翻牌配对页面', NULL, 'page', '/memory-match', 'Brain', 0, 38),
  ('memory-match-leaderboard', '记忆翻牌：查看排行榜', '控制是否可以查看其他用户的记忆翻牌最好成绩', 'memory-match', 'action', '', 'Trophy', 0, 40),
  ('tetris', '俄罗斯方块', '隐藏的休闲俄罗斯方块页面', NULL, 'page', '/tetris', 'Blocks', 0, 42),
  ('tetris-leaderboard', '俄罗斯方块：查看排行榜', '控制是否可以查看其他用户的俄罗斯方块最好成绩', 'tetris', 'action', '', 'Trophy', 0, 44),
  ('lights-out', '点灯谜题', '隐藏的休闲点灯谜题页面', NULL, 'page', '/lights-out', 'Lightbulb', 0, 46),
  ('lights-out-leaderboard', '点灯：查看排行榜', '控制是否可以查看其他用户的点灯最好成绩', 'lights-out', 'action', '', 'Trophy', 0, 48),
  ('sudoku', '数独谜题', '隐藏的休闲数独谜题页面', NULL, 'page', '/sudoku', 'Grid3x3', 0, 50),
  ('sudoku-leaderboard', '数独：查看排行榜', '控制是否可以查看其他用户的数独最好成绩', 'sudoku', 'action', '', 'Trophy', 0, 52),
  ('daily', '日常工作', '日报、天气、饮食和资讯', NULL, 'group', '', 'Folder', 1, 30),
  ('doc-schedule', '工作日报', '直接打字记录和待办', 'daily', 'page', '/doc-schedule', 'Notebook', 1, 40),
  ('weather', '天气预报', '实时天气与未来七天预测', 'daily', 'page', '/weather', 'CloudSun', 1, 50),
  ('food-wheel', '今日吃什么', '转盘随机决定今天吃什么', 'daily', 'page', '/food-wheel', 'Sparkles', 1, 60),
  ('ai-news', '每日资讯', '今日要闻、平台热榜与 AI 早报', 'daily', 'page', '/ai-news', 'Newspaper', 1, 70),
  ('calendar', '日历', '按年、月、周、日查看日期、班休和待办', 'daily', 'page', '/calendar', 'CalendarDays', 1, 42),
  ('personal-todo', '个人待办', '四象限个人待办管理', 'daily', 'page', '/personal-todo', 'ListChecks', 1, 45),
  ('accounting', '日常记账', '快捷记录收支，按日期查看账单', 'daily', 'page', '/accounting', 'WalletCards', 1, 47),
  ('dev-guide', '开发指南', 'OpenCode 快捷键与 Git 约定式提交速查', 'daily', 'page', '/dev-guide', 'BookOpen', 1, 75),
  ('tools', '工具箱', 'AI 对话、格式化和单位转化', NULL, 'group', '', 'Wrench', 1, 80),
  ('ai-chat', 'AI 对话', '使用 DeepSeek 或智谱 GLM 进行多轮对话', 'tools', 'page', '/ai-chat', 'MessageSquareText', 1, 85),
  ('formatter', '格式化', '代码与数据格式化', 'tools', 'page', '/formatter', 'Braces', 1, 90),
  ('text-diff', '差异对比', '文件、文本与 JSON 差异比较及定位', 'tools', 'page', '/text-diff', 'FileDiff', 1, 95),
  ('conversion', '转化', '常用单位、时间与数字转化', 'tools', 'page', '/conversion', 'ArrowLeftRight', 1, 100),
  ('page-cycle', '页面周期访问', '在当前页面内按配置打开、停留和关闭文章', 'tools', 'page', '/page-cycle', 'BookOpen', 1, 105),
  ('market', '行情数据', '股票与基金行情', NULL, 'group', '', 'TrendingUp', 1, 110),
  ('stock', '股票实时', '实时查看指定股票行情', 'market', 'page', '/stock', 'TrendingUp', 0, 120),
  ('system', '系统管理', '用户、角色与权限配置', NULL, 'group', '', 'Settings', 1, 130),
  ('admin-user-data', '用户数据', '只读查看全体用户的日报、待办与记账数据', 'system', 'page', '/admin/user-data', 'Database', 1, 140),
  ('users', '权限管理', '管理用户、角色和菜单权限', 'system', 'page', '/users', 'Users', 1, 150);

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建个人待办工作区：MAMA 使用共享工作区，其他用户保留个人工作区
CREATE TABLE IF NOT EXISTS personal_todo_workspaces (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  owner_user_id BIGINT UNSIGNED NOT NULL,
  workspace_type VARCHAR(16) NOT NULL DEFAULT 'personal',
  name VARCHAR(96) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'active',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_personal_todo_workspace_owner_type (owner_user_id, workspace_type),
  INDEX idx_personal_todo_workspace_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS personal_pickup_codes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  workspace_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(40) NOT NULL,
  item_name VARCHAR(120) NOT NULL DEFAULT '',
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  request_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  line_number SMALLINT UNSIGNED NOT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  picked_at_ms BIGINT UNSIGNED NULL,
  picked_by_user_id BIGINT UNSIGNED NULL,
  deleted_at DATETIME(3) NULL,
  UNIQUE KEY uk_pickup_import (workspace_id, created_by_user_id, request_id, line_number),
  INDEX idx_pickup_active (workspace_id, deleted_at, picked_at_ms, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 每个账号最多保留一条有效的手表待办链接。旧链接首次使用后补存密文。
CREATE TABLE IF NOT EXISTS watch_todo_links (
  user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  workspace_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  token_ciphertext VARBINARY(96) NULL,
  allow_complete TINYINT(1) NOT NULL DEFAULT 0,
  include_pickups TINYINT(1) NOT NULL DEFAULT 0,
  expires_at_ms BIGINT UNSIGNED NOT NULL,
  CONSTRAINT fk_watch_link_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS personal_todo_workspace_members (
  workspace_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  member_role VARCHAR(16) NOT NULL DEFAULT 'editor',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  added_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (workspace_id, user_id),
  INDEX idx_personal_todo_member_user (user_id, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO personal_todo_workspaces
  (owner_user_id, workspace_type, name, status, created_at, updated_at)
SELECT id,
       CASE WHEN UPPER(username) = 'MAMA' THEN 'shared' ELSE 'personal' END,
       CASE WHEN UPPER(username) = 'MAMA'
         THEN 'MAMA 共同待办'
         ELSE CONCAT(COALESCE(NULLIF(display_name, ''), username), '的个人待办')
       END,
       'active', NOW(3), NOW(3)
  FROM users
ON DUPLICATE KEY UPDATE name = VALUES(name), status = 'active', updated_at = NOW(3);

INSERT INTO personal_todo_workspace_members
  (workspace_id, user_id, member_role, is_active, added_by_user_id, created_at, updated_at)
SELECT id, owner_user_id, 'owner', 1, owner_user_id, NOW(3), NOW(3)
  FROM personal_todo_workspaces
ON DUPLICATE KEY UPDATE member_role = 'owner', is_active = 1, updated_at = NOW(3);

-- 手工顺序按工作区和日期独立保存，不改变任务状态及提醒
CREATE TABLE IF NOT EXISTS personal_todo_day_orders (
  workspace_id BIGINT UNSIGNED NOT NULL,
  todo_date DATE NOT NULL,
  ordered_ids JSON NOT NULL,
  revision INT UNSIGNED NOT NULL,
  PRIMARY KEY (workspace_id, todo_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 长期待办按当前清单独立维护，不参与日期、顺延和完成统计
CREATE TABLE IF NOT EXISTS personal_persistent_todos (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  workspace_id BIGINT UNSIGNED NOT NULL,
  content VARCHAR(500) NOT NULL,
  sort_order INT UNSIGNED NULL,
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  request_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL,
  deleted_by_user_id BIGINT UNSIGNED NULL,
  UNIQUE KEY uk_persistent_request (workspace_id, created_by_user_id, request_id),
  INDEX idx_persistent_list (workspace_id, deleted_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建个人待办（四象限）表，数据归属于工作区并记录真实操作人
CREATE TABLE IF NOT EXISTS personal_todos (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  create_key CHAR(64) CHARACTER SET ascii NULL UNIQUE,
  workspace_id BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  created_by_user_id BIGINT UNSIGNED NULL,
  updated_by_user_id BIGINT UNSIGNED NULL,
  todo_date DATE NOT NULL,
  quadrant TINYINT NULL,
  content VARCHAR(500) NOT NULL,
  completed TINYINT(1) NOT NULL DEFAULT 0,
  overflow_mode VARCHAR(10) NOT NULL DEFAULT 'none',
  carryover_since DATE NULL,
  sort_order INT NOT NULL DEFAULT 0,
  remind_at DATETIME(3) NULL,
  reminder_state VARCHAR(16) NOT NULL DEFAULT 'none',
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  is_deleted TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_personal_todos_user_date (user_id, is_deleted, todo_date),
  INDEX idx_personal_todos_workspace_date (workspace_id, is_deleted, todo_date),
  INDEX idx_personal_todos_reminder (reminder_state, remind_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 站内通知：提醒到期时由后端调度器写入，前端轮询展示并标记已读
-- 个人日程，next_due 与 last_fired 为北京时间的分钟序号
CREATE TABLE IF NOT EXISTS calendar_events (
  user_id BIGINT UNSIGNED NOT NULL,
  event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version INT UNSIGNED NOT NULL,
  payload JSON NULL,
  mutation_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  first_day DATE NULL,
  last_day DATE NULL,
  next_due BIGINT NULL,
  last_fired BIGINT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, event_id),
  INDEX idx_calendar_window (user_id, last_day, first_day),
  INDEX idx_calendar_due (next_due)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 统一事项方案 C，独立执行的增量建表脚本。只创建新表，不切换读写或启动调度。
CREATE TABLE IF NOT EXISTS agenda_batches (
  batch_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  cutover_at CHAR(16) CHARACTER SET ascii NOT NULL,
  manifest_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  source_count INT UNSIGNED NOT NULL,
  processed INT UNSIGNED NOT NULL DEFAULT 0,
  status VARCHAR(16) CHARACTER SET ascii NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT chk_agenda_batch CHECK (status IN ('loading', 'staged', 'active', 'rolled_back') AND processed <= source_count)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS agenda_items (
  item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  owner_user_id BIGINT UNSIGNED NOT NULL,
  workspace_id BIGINT UNSIGNED NULL,
  visibility VARCHAR(16) CHARACTER SET ascii NOT NULL,
  title VARCHAR(500) NULL,
  location VARCHAR(200) NULL,
  notes TEXT NULL,
  item_date DATE NULL,
  kind VARCHAR(12) CHARACTER SET ascii NOT NULL,
  start_at DATETIME NULL,
  end_at DATETIME NULL,
  repeat_type VARCHAR(12) CHARACTER SET ascii NOT NULL,
  repeat_until DATE NULL,
  quadrant TINYINT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  overflow_mode VARCHAR(10) CHARACTER SET ascii NOT NULL DEFAULT 'none',
  carryover_since DATE NULL,
  version INT UNSIGNED NOT NULL,
  is_deleted TINYINT UNSIGNED NOT NULL DEFAULT 0,
  created_by_user_id BIGINT UNSIGNED NULL,
  updated_by_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NULL,
  updated_at DATETIME(3) NULL,
  CONSTRAINT chk_agenda_visibility CHECK (
    (visibility = 'private' AND workspace_id IS NULL) OR
    (visibility IN ('personal', 'shared') AND workspace_id IS NOT NULL)
  ),
  CONSTRAINT chk_agenda_time CHECK (
    (is_deleted = 1 AND kind = 'deleted') OR
    (item_date IS NOT NULL AND title IS NOT NULL AND (
      (kind = 'date' AND start_at IS NULL AND end_at IS NULL) OR
      (kind IN ('timed', 'allDay') AND start_at IS NOT NULL AND end_at IS NOT NULL AND end_at > start_at)
    ))
  ),
  INDEX idx_agenda_owner_day (owner_user_id, visibility, is_deleted, item_date),
  INDEX idx_agenda_workspace_day (workspace_id, is_deleted, item_date),
  INDEX idx_agenda_repeat (repeat_type, repeat_until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS agenda_occurrences (
  item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  original_key VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  occurrence_key VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  override_payload JSON NULL,
  actual_start DATETIME NULL,
  actual_end DATETIME NULL,
  is_canceled TINYINT UNSIGNED NOT NULL DEFAULT 0,
  completion VARCHAR(12) CHARACTER SET ascii NULL,
  completed_by_user_id BIGINT UNSIGNED NULL,
  completed_at DATETIME(3) NULL,
  version INT UNSIGNED NOT NULL,
  PRIMARY KEY (item_id, original_key),
  INDEX idx_agenda_actual (actual_start, actual_end),
  CONSTRAINT fk_agenda_occ_item FOREIGN KEY (item_id) REFERENCES agenda_items(item_id) ON DELETE CASCADE,
  CONSTRAINT chk_agenda_completion CHECK (completion IS NULL OR completion IN ('open', 'done', 'unmarked'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 保存旧提醒的原始精度和处理进度。迁移过程不产生投递任务。
CREATE TABLE IF NOT EXISTS agenda_reminders (
  item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  minutes_before INT UNSIGNED NULL,
  remind_at DATETIME(3) NULL,
  reminder_state VARCHAR(16) CHARACTER SET ascii NULL,
  next_due BIGINT NULL,
  last_fired BIGINT NULL,
  version INT UNSIGNED NOT NULL,
  INDEX idx_agenda_reminder_due (next_due),
  INDEX idx_agenda_reminder_pending (reminder_state, remind_at),
  CONSTRAINT fk_agenda_reminder_item FOREIGN KEY (item_id) REFERENCES agenda_items(item_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS agenda_refs (
  source_key VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  batch_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  source_version INT UNSIGNED NOT NULL,
  source_user_id BIGINT UNSIGNED NOT NULL,
  mutation_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  create_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE,
  first_day DATE NULL,
  last_day DATE NULL,
  content_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  INDEX idx_agenda_refs_batch (batch_id, source_key),
  CONSTRAINT fk_agenda_ref_item FOREIGN KEY (item_id) REFERENCES agenda_items(item_id) ON DELETE CASCADE,
  CONSTRAINT fk_agenda_ref_batch FOREIGN KEY (batch_id) REFERENCES agenda_batches(batch_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 统一事项第三阶段，保留拆分系列的原始身份及请求重试结果。
CREATE TABLE IF NOT EXISTS agenda_segments (
  item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  root_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  parent_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  boundary_date DATE NOT NULL,
  INDEX idx_agenda_segments_root (root_id, boundary_date),
  CONSTRAINT fk_agenda_segment_item FOREIGN KEY (item_id) REFERENCES agenda_items(item_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS agenda_operations (
  actor_user_id BIGINT UNSIGNED NOT NULL,
  request_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  action_name VARCHAR(20) CHARACTER SET ascii NOT NULL,
  edit_scope VARCHAR(12) CHARACTER SET ascii NULL,
  workspace_id BIGINT UNSIGNED NULL,
  item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  result_json JSON NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (actor_user_id, request_id),
  INDEX idx_agenda_activity_workspace (workspace_id, created_at),
  INDEX idx_agenda_activity_item (item_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 旧入口新建的编号映射，与历史迁移批次分开保存。
CREATE TABLE IF NOT EXISTS agenda_legacy_links (
  source_key VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  CONSTRAINT fk_agenda_legacy_item FOREIGN KEY (item_id) REFERENCES agenda_items(item_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 统一事项第四阶段。通知清空后仍保留逻辑投递凭据，防止补发。
CREATE TABLE IF NOT EXISTS agenda_deliveries (
  occurrence_key VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reminder_version INT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  workspace_id BIGINT UNSIGNED NULL,
  due_at DATETIME(3) NOT NULL,
  notification_id BIGINT UNSIGNED NOT NULL UNIQUE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (occurrence_key, reminder_version, user_id),
  INDEX idx_agenda_inbox (user_id, notification_id),
  INDEX idx_agenda_delivery_item (item_id, due_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS user_notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  type VARCHAR(24) NOT NULL DEFAULT 'todo_reminder',
  title VARCHAR(120) NOT NULL,
  body VARCHAR(500) NOT NULL DEFAULT '',
  todo_id BIGINT UNSIGNED NULL,
  todo_date DATE NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_user_notifications_user_unread (user_id, is_read, id),
  INDEX idx_user_notifications_user_recent (user_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS personal_todo_activity_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  workspace_id BIGINT UNSIGNED NOT NULL,
  todo_id BIGINT UNSIGNED NULL,
  actor_user_id BIGINT UNSIGNED NOT NULL,
  action VARCHAR(24) NOT NULL,
  before_json JSON NULL,
  after_json JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_personal_todo_activity_workspace (workspace_id, created_at),
  INDEX idx_personal_todo_activity_todo (todo_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建个人记账账本、预置分类/账户、账单与活动日志
CREATE TABLE IF NOT EXISTS accounting_books (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  owner_user_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(96) NOT NULL,
  base_currency CHAR(3) NOT NULL DEFAULT 'CNY',
  status VARCHAR(16) NOT NULL DEFAULT 'active',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_accounting_books_owner (owner_user_id),
  INDEX idx_accounting_books_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS accounting_book_members (
  book_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  member_role VARCHAR(16) NOT NULL DEFAULT 'editor',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  added_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (book_id, user_id),
  INDEX idx_accounting_book_member_user (user_id, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS accounting_categories (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS accounting_accounts (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS accounting_transactions (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS accounting_activity_logs (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO accounting_book_members
  (book_id, user_id, member_role, is_active, added_by_user_id)
SELECT id, owner_user_id, 'owner', 1, owner_user_id FROM accounting_books
ON DUPLICATE KEY UPDATE member_role = 'owner', is_active = 1;

-- 创建 user_stock_watchlist 表
CREATE TABLE IF NOT EXISTS user_stock_watchlist (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS user_doc_links (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(64) NOT NULL,
  url VARCHAR(2048) NOT NULL,
  note VARCHAR(255) NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_user_doc_links_user_order (user_id, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS user_desktop_apps (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

SET @minesweeper_timer_active_exists = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'user_minesweeper_progress'
     AND column_name = 'timer_active'
);
SET @add_minesweeper_timer_active_sql = IF(
  @minesweeper_timer_active_exists = 0,
  'ALTER TABLE user_minesweeper_progress ADD COLUMN timer_active TINYINT(1) NOT NULL DEFAULT 0 AFTER revision',
  'SELECT 1'
);
PREPARE add_minesweeper_timer_active_stmt FROM @add_minesweeper_timer_active_sql;
EXECUTE add_minesweeper_timer_active_stmt;
DEALLOCATE PREPARE add_minesweeper_timer_active_stmt;

SET @minesweeper_last_active_at_exists = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'user_minesweeper_progress'
     AND column_name = 'last_active_at'
);
SET @add_minesweeper_last_active_at_sql = IF(
  @minesweeper_last_active_at_exists = 0,
  'ALTER TABLE user_minesweeper_progress ADD COLUMN last_active_at DATETIME(3) NULL AFTER timer_active',
  'SELECT 1'
);
PREPARE add_minesweeper_last_active_at_stmt FROM @add_minesweeper_last_active_at_sql;
EXECUTE add_minesweeper_last_active_at_stmt;
DEALLOCATE PREPARE add_minesweeper_last_active_at_stmt;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建反应力测试成绩表
CREATE TABLE IF NOT EXISTS reaction_test_scores (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  reaction_ms INT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_reaction_scores_user (user_id, reaction_ms, created_at),
  INDEX idx_reaction_scores_rank (reaction_ms, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建 2048 进度表（每个难度一局进行中的对局）
CREATE TABLE IF NOT EXISTS user_2048_progress (
  user_id BIGINT UNSIGNED NOT NULL,
  difficulty VARCHAR(16) NOT NULL,
  game_id CHAR(36) NOT NULL,
  board_size SMALLINT UNSIGNED NOT NULL,
  board_json JSON NOT NULL,
  score BIGINT UNSIGNED NOT NULL DEFAULT 0,
  moves INT UNSIGNED NOT NULL DEFAULT 0,
  best_tile INT UNSIGNED NOT NULL DEFAULT 0,
  won TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('playing', 'over') NOT NULL DEFAULT 'playing',
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, difficulty),
  UNIQUE KEY uk_2048_progress_game (user_id, game_id),
  INDEX idx_2048_progress_updated (user_id, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建 2048 成绩表
CREATE TABLE IF NOT EXISTS game_2048_scores (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  game_id CHAR(36) NOT NULL,
  difficulty VARCHAR(16) NOT NULL,
  board_size SMALLINT UNSIGNED NOT NULL,
  score BIGINT UNSIGNED NOT NULL,
  best_tile INT UNSIGNED NOT NULL,
  moves INT UNSIGNED NOT NULL,
  duration_ms BIGINT UNSIGNED NOT NULL,
  completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_2048_score_game (user_id, game_id),
  INDEX idx_2048_scores_user (user_id, difficulty, score, completed_at),
  INDEX idx_2048_scores_rank (difficulty, score, completed_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建数字华容道进度表（每个难度一局进行中的对局）
CREATE TABLE IF NOT EXISTS user_sliding_puzzle_progress (
  user_id BIGINT UNSIGNED NOT NULL,
  difficulty VARCHAR(16) NOT NULL,
  game_id CHAR(36) NOT NULL,
  board_size SMALLINT UNSIGNED NOT NULL,
  board_json JSON NOT NULL,
  moves INT UNSIGNED NOT NULL DEFAULT 0,
  status ENUM('playing', 'over') NOT NULL DEFAULT 'playing',
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, difficulty),
  UNIQUE KEY uk_sliding_progress_game (user_id, game_id),
  INDEX idx_sliding_progress_updated (user_id, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建数字华容道成绩表
CREATE TABLE IF NOT EXISTS sliding_puzzle_scores (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  game_id CHAR(36) NOT NULL,
  difficulty VARCHAR(16) NOT NULL,
  board_size SMALLINT UNSIGNED NOT NULL,
  moves INT UNSIGNED NOT NULL,
  duration_ms BIGINT UNSIGNED NOT NULL,
  completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_sliding_score_game (user_id, game_id),
  INDEX idx_sliding_scores_user (user_id, difficulty, moves, duration_ms),
  INDEX idx_sliding_scores_rank (difficulty, moves, duration_ms, completed_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建记忆翻牌进度表（每个难度一局进行中的对局）
CREATE TABLE IF NOT EXISTS user_memory_match_progress (
  user_id BIGINT UNSIGNED NOT NULL,
  difficulty VARCHAR(16) NOT NULL,
  game_id CHAR(36) NOT NULL,
  board_cols SMALLINT UNSIGNED NOT NULL,
  board_rows SMALLINT UNSIGNED NOT NULL,
  pairs SMALLINT UNSIGNED NOT NULL,
  deck_json JSON NOT NULL,
  matched_json JSON NOT NULL,
  flipped_json JSON NOT NULL,
  moves INT UNSIGNED NOT NULL DEFAULT 0,
  status ENUM('playing', 'over') NOT NULL DEFAULT 'playing',
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, difficulty),
  UNIQUE KEY uk_memory_progress_game (user_id, game_id),
  INDEX idx_memory_progress_updated (user_id, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建记忆翻牌成绩表
CREATE TABLE IF NOT EXISTS memory_match_scores (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  game_id CHAR(36) NOT NULL,
  difficulty VARCHAR(16) NOT NULL,
  pairs SMALLINT UNSIGNED NOT NULL,
  moves INT UNSIGNED NOT NULL,
  duration_ms BIGINT UNSIGNED NOT NULL,
  completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_memory_score_game (user_id, game_id),
  INDEX idx_memory_scores_user (user_id, difficulty, moves, duration_ms),
  INDEX idx_memory_scores_rank (difficulty, moves, duration_ms, completed_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建点灯进度表（每个难度一局进行中的对局）
CREATE TABLE IF NOT EXISTS user_lights_out_progress (
  user_id BIGINT UNSIGNED NOT NULL,
  difficulty VARCHAR(16) NOT NULL,
  game_id CHAR(36) NOT NULL,
  board_size SMALLINT UNSIGNED NOT NULL,
  board_json JSON NOT NULL,
  moves INT UNSIGNED NOT NULL DEFAULT 0,
  status ENUM('playing', 'over') NOT NULL DEFAULT 'playing',
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, difficulty),
  UNIQUE KEY uk_lights_progress_game (user_id, game_id),
  INDEX idx_lights_progress_updated (user_id, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建点灯成绩表
CREATE TABLE IF NOT EXISTS lights_out_scores (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  game_id CHAR(36) NOT NULL,
  difficulty VARCHAR(16) NOT NULL,
  board_size SMALLINT UNSIGNED NOT NULL,
  moves INT UNSIGNED NOT NULL,
  duration_ms BIGINT UNSIGNED NOT NULL,
  completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_lights_score_game (user_id, game_id),
  INDEX idx_lights_scores_user (user_id, difficulty, moves, duration_ms),
  INDEX idx_lights_scores_rank (difficulty, moves, duration_ms, completed_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建俄罗斯方块进度表（客户端权威，服务端保存断点快照）
CREATE TABLE IF NOT EXISTS user_tetris_progress (
  user_id BIGINT UNSIGNED NOT NULL,
  difficulty VARCHAR(16) NOT NULL,
  game_id CHAR(36) NOT NULL,
  seed INT UNSIGNED NOT NULL,
  board_json JSON NOT NULL,
  score BIGINT UNSIGNED NOT NULL DEFAULT 0,
  lines_cleared INT UNSIGNED NOT NULL DEFAULT 0,
  level INT UNSIGNED NOT NULL DEFAULT 1,
  next_index INT UNSIGNED NOT NULL DEFAULT 0,
  status ENUM('playing', 'over') NOT NULL DEFAULT 'playing',
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, difficulty),
  UNIQUE KEY uk_tetris_progress_game (user_id, game_id),
  INDEX idx_tetris_progress_updated (user_id, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建俄罗斯方块成绩表
CREATE TABLE IF NOT EXISTS tetris_scores (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  game_id CHAR(36) NOT NULL,
  difficulty VARCHAR(16) NOT NULL,
  score BIGINT UNSIGNED NOT NULL,
  lines_cleared INT UNSIGNED NOT NULL,
  level INT UNSIGNED NOT NULL,
  duration_ms BIGINT UNSIGNED NOT NULL,
  completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_tetris_score_game (user_id, game_id),
  INDEX idx_tetris_scores_user (user_id, difficulty, score, completed_at),
  INDEX idx_tetris_scores_rank (difficulty, score, completed_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建数独进度表（每个难度一局进行中的对局）
CREATE TABLE IF NOT EXISTS user_sudoku_progress (
  user_id BIGINT UNSIGNED NOT NULL,
  difficulty VARCHAR(16) NOT NULL,
  game_id CHAR(36) NOT NULL,
  puzzle_json JSON NOT NULL,
  solution_json JSON NOT NULL,
  board_json JSON NOT NULL,
  moves INT UNSIGNED NOT NULL DEFAULT 0,
  status ENUM('playing', 'over') NOT NULL DEFAULT 'playing',
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, difficulty),
  UNIQUE KEY uk_sudoku_progress_game (user_id, game_id),
  INDEX idx_sudoku_progress_updated (user_id, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建数独成绩表
CREATE TABLE IF NOT EXISTS sudoku_scores (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  game_id CHAR(36) NOT NULL,
  difficulty VARCHAR(16) NOT NULL,
  moves INT UNSIGNED NOT NULL,
  duration_ms BIGINT UNSIGNED NOT NULL,
  completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_sudoku_score_game (user_id, game_id),
  INDEX idx_sudoku_scores_user (user_id, difficulty, duration_ms, moves),
  INDEX idx_sudoku_scores_rank (difficulty, duration_ms, moves, completed_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 创建 ai_news 表
CREATE TABLE IF NOT EXISTS ai_news (
  issue_date VARCHAR(10) NOT NULL PRIMARY KEY,
  pub_date VARCHAR(64) NOT NULL,
  title VARCHAR(128) NOT NULL,
  xml_content LONGTEXT NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 个人记事本：正文结构化存储，版本校验与回收站
CREATE TABLE IF NOT EXISTS notes (
  id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(120) NOT NULL DEFAULT '',
  content JSON NOT NULL,
  plain_text MEDIUMTEXT NOT NULL,
  is_pinned TINYINT(1) NOT NULL DEFAULT 0,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  deleted_at DATETIME(3) NULL,
  is_purged TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, id),
  INDEX idx_notes_user_list (user_id, is_purged, deleted_at, is_pinned, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 移动端启动页面偏好
CREATE TABLE IF NOT EXISTS user_launch_preferences (
  user_id BIGINT UNSIGNED NOT NULL,
  mobile_start_page VARCHAR(32) NOT NULL DEFAULT 'personal-todo',
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id),
  CONSTRAINT fk_launch_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 天气昨日、今日与明日对比缓存
CREATE TABLE IF NOT EXISTS weather_comparison_cache (
  cache_key VARCHAR(120) NOT NULL,
  data_json MEDIUMTEXT NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (cache_key),
  KEY idx_weather_comparison_updated (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- AI 新闻兼容缓存：保留当前库中已有的独立缓存表
CREATE TABLE IF NOT EXISTS ai_news_cache (
  id INT NOT NULL AUTO_INCREMENT,
  xml_text LONGTEXT NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 宠物小屋：直接建立多宠物最终结构，不迁移或预置用户宠物数据
CREATE TABLE IF NOT EXISTS pet_profiles (
  user_id BIGINT UNSIGNED NOT NULL,
  pet_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  pet_json JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  collection_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id),
  UNIQUE KEY uk_pet_id (pet_id),
  CONSTRAINT fk_pet_owner FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS pet_events (
  sequence_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  pet_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  event_json JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (sequence_id),
  UNIQUE KEY uk_pet_event (event_id),
  KEY idx_pet_owner_events (user_id, sequence_id),
  KEY idx_pet_instance_events (user_id, pet_id, sequence_id),
  CONSTRAINT fk_pet_event_owner FOREIGN KEY (user_id) REFERENCES pet_profiles (user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS pet_action_receipts (
  user_id BIGINT UNSIGNED NOT NULL,
  request_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  receipt_json JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, request_id),
  CONSTRAINT fk_pet_receipt_owner FOREIGN KEY (user_id) REFERENCES pet_profiles (user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS pet_instances (
  pet_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  owner_user_id BIGINT UNSIGNED NOT NULL,
  adoption_no INT UNSIGNED NOT NULL,
  stage VARCHAR(16) NOT NULL,
  pet_json JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (pet_id),
  UNIQUE KEY uk_pet_adoption (owner_user_id, adoption_no),
  KEY idx_pet_owner_stage (owner_user_id, stage),
  CONSTRAINT fk_pet_instance_owner FOREIGN KEY (owner_user_id) REFERENCES pet_profiles (user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS pet_shared_members (
  owner_user_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 0,
  membership_version INT UNSIGNED NOT NULL DEFAULT 0,
  updated_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (owner_user_id, user_id),
  UNIQUE KEY uk_pet_shared_user (user_id),
  KEY idx_pet_shared_owner (owner_user_id, is_active),
  CONSTRAINT fk_pet_shared_member FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_pet_shared_owner FOREIGN KEY (owner_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 生理期管理：个人配置、周期记录、日记录与请求幂等凭证
CREATE TABLE IF NOT EXISTS menstrual_profiles (
  user_id BIGINT UNSIGNED NOT NULL,
  profile_json JSON NOT NULL,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_menstrual_profile_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS menstrual_periods (
  id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE DEFAULT NULL,
  end_state ENUM('ongoing','confirmed','unknown') NOT NULL,
  record_json JSON NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_menstrual_start (user_id, start_date),
  CONSTRAINT fk_menstrual_period_user FOREIGN KEY (user_id) REFERENCES menstrual_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT ck_menstrual_period_dates CHECK ((((end_state = _utf8mb4'confirmed') AND (end_date IS NOT NULL) AND (end_date >= start_date)) OR ((end_state <> _utf8mb4'confirmed') AND (end_date IS NULL))))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS menstrual_daily_logs (
  id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  log_date DATE NOT NULL,
  record_json JSON NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_menstrual_day (user_id, log_date),
  CONSTRAINT fk_menstrual_daily_user FOREIGN KEY (user_id) REFERENCES menstrual_profiles (user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS menstrual_request_receipts (
  user_id BIGINT UNSIGNED NOT NULL,
  request_key VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  period_id CHAR(36) NOT NULL,
  fingerprint CHAR(64) NOT NULL,
  PRIMARY KEY (user_id, request_key),
  CONSTRAINT fk_menstrual_receipt_user FOREIGN KEY (user_id) REFERENCES menstrual_profiles (user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Web Push：设备订阅与通知投递状态
CREATE TABLE IF NOT EXISTS web_push_subscriptions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  endpoint_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  endpoint TEXT NOT NULL,
  p256dh VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  auth VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  binding_version INT UNSIGNED NOT NULL DEFAULT 1,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_test_at DATETIME(3) DEFAULT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_web_push_endpoint (endpoint_hash),
  KEY idx_web_push_user (user_id, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS web_push_deliveries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  notification_id BIGINT UNSIGNED NOT NULL,
  subscription_id BIGINT UNSIGNED NOT NULL,
  binding_version INT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  workspace_id BIGINT UNSIGNED NOT NULL,
  remind_at DATETIME(3) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  lease_token CHAR(36) CHARACTER SET ascii COLLATE ascii_general_ci DEFAULT NULL,
  lease_until DATETIME(3) DEFAULT NULL,
  next_attempt_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at DATETIME(3) NOT NULL,
  last_status INT NOT NULL DEFAULT 0,
  sent_at DATETIME(3) DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_web_push_notification_device (notification_id, subscription_id),
  KEY idx_web_push_pending (status, next_attempt_at),
  KEY idx_web_push_lease (status, lease_until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 用户个人待办显示偏好
CREATE TABLE IF NOT EXISTS user_todo_preferences (
    user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
    mode VARCHAR(16) NOT NULL DEFAULT 'quadrant',
    quadrant_layout VARCHAR(8) NOT NULL DEFAULT 'grid',
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    CONSTRAINT fk_todo_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 用户主页视觉偏好
CREATE TABLE IF NOT EXISTS user_home_preferences (
    user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
    fluid_background_enabled TINYINT(1) NOT NULL DEFAULT 1,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    CONSTRAINT fk_home_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Work briefing source snapshots, change records and report versions.
CREATE TABLE IF NOT EXISTS doc_schedule_report_sources (
  user_id BIGINT UNSIGNED NOT NULL,
  block_id VARCHAR(36) NOT NULL,
  source_date DATE NOT NULL,
  snapshot JSON NOT NULL,
  meta_snapshot JSON NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, block_id, source_date),
  KEY idx_report_sources_date (user_id, source_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS doc_schedule_report_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  block_id VARCHAR(36) NOT NULL,
  source_date DATE NULL,
  event_kind VARCHAR(24) NOT NULL,
  snapshot JSON NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_report_events_source (user_id, block_id, recorded_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS doc_schedule_work_reports (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  report_date DATE NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'draft',
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  payload JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_work_reports_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
