-- 手动升级：先选中后端正在使用的数据库，并已执行 pixel-pet.sql。
-- 本脚本只增加成员关系表，不迁移、合并、重置或删除宠物，不默认添加成员。
CREATE TABLE IF NOT EXISTS pet_shared_members (
  owner_user_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 0,
  membership_version INT UNSIGNED NOT NULL DEFAULT 0,
  updated_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (owner_user_id,user_id),
  UNIQUE KEY uk_pet_shared_user (user_id),
  KEY idx_pet_shared_owner (owner_user_id,is_active),
  CONSTRAINT fk_pet_shared_owner FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pet_shared_member FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
-- 验证（需要时手动查询）：
-- SHOW TABLES LIKE 'pet_shared_members';
-- SELECT owner_user_id,user_id,is_active,membership_version FROM pet_shared_members;