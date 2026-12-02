-- 手动执行：先在数据库客户端选中项目已有数据库，再执行本文件。
-- 本脚本仅新增宠物表及菜单，不创建数据库，不删除已有数据。
CREATE TABLE IF NOT EXISTS pet_profiles (
  user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  pet_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  pet_json JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_pet_id (pet_id),
  CONSTRAINT fk_pet_owner FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
CREATE TABLE IF NOT EXISTS pet_events (
  sequence_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  pet_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  event_json JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_pet_event (event_id),
  KEY idx_pet_owner_events (user_id, sequence_id),
  CONSTRAINT fk_pet_event_owner FOREIGN KEY (user_id) REFERENCES pet_profiles(user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
CREATE TABLE IF NOT EXISTS pet_action_receipts (
  user_id BIGINT UNSIGNED NOT NULL,
  request_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  receipt_json JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, request_id),
  CONSTRAINT fk_pet_receipt_owner FOREIGN KEY (user_id) REFERENCES pet_profiles(user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
-- 幂等凭证暂不自动清理，保证响应丢失后重试不重复照料。
INSERT INTO menus (menu_key, label, description, parent_key, type, path, icon, visible_in_sidebar, sort_order)
VALUES ('pixel-pet', '宠物小屋', '从神秘蛋开始，陪伴像素小伙伴成长', 'daily', 'page', '/pixel-pet', 'Egg', 1, 61)
ON DUPLICATE KEY UPDATE menu_key = menu_key;
-- 仅为系统角色添加缺失权限，已有禁用权限与自定义角色保持原设置。
INSERT INTO role_menu_permissions (role_key, menu_key, can_access, sort_order)
SELECT role_key, 'pixel-pet', 1, CASE WHEN role_key = 'super_admin' THEN 121 ELSE 31 END FROM roles WHERE role_key IN ('super_admin', 'user')
ON DUPLICATE KEY UPDATE menu_key = menu_key;