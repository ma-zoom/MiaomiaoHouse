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
