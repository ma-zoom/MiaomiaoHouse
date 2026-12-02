-- 工时与收入账号配置表；幂等执行，不修改已有配置数据。
CREATE TABLE IF NOT EXISTS user_work_preferences (
  user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  schedule_json JSON NOT NULL,
  skipped_overtime_dates_json JSON NOT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_work_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
