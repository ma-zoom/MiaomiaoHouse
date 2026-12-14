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
