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
