-- 手动升级：先选中后端实际使用的数据库，已执行 pixel-pet.sql 与 pixel-pet-sharing.sql。
-- 执行前停止旧版本后端写入并备份数据库；完成后启动新版后端。
-- 不删除/重置原宠物，不自动添加共享成员。本脚本需要 CREATE ROUTINE 权限。
SET @pet_multi_column_sql = (SELECT IF(COUNT(*)=0,
  'ALTER TABLE pet_profiles ADD COLUMN collection_version INT UNSIGNED NOT NULL DEFAULT 1',
  'SELECT 1 AS pet_multi_column_ready') FROM information_schema.columns
  WHERE table_schema=DATABASE() AND table_name='pet_profiles' AND column_name='collection_version');
PREPARE pet_multi_stmt FROM @pet_multi_column_sql;
EXECUTE pet_multi_stmt;
DEALLOCATE PREPARE pet_multi_stmt;

CREATE TABLE IF NOT EXISTS pet_instances (
  pet_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  owner_user_id BIGINT UNSIGNED NOT NULL,
  adoption_no INT UNSIGNED NOT NULL,
  stage VARCHAR(16) NOT NULL,
  pet_json JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_pet_adoption (owner_user_id,adoption_no),
  KEY idx_pet_owner_stage (owner_user_id,stage),
  CONSTRAINT fk_pet_instance_owner FOREIGN KEY (owner_user_id) REFERENCES pet_profiles(user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

SET @pet_multi_index_sql = (SELECT IF(COUNT(*)=0,
  'ALTER TABLE pet_events ADD INDEX idx_pet_instance_events (user_id,pet_id,sequence_id)',
  'SELECT 1 AS pet_multi_index_ready') FROM information_schema.statistics
  WHERE table_schema=DATABASE() AND table_name='pet_events' AND index_name='idx_pet_instance_events');
PREPARE pet_multi_stmt FROM @pet_multi_index_sql;
EXECUTE pet_multi_stmt;
DEALLOCATE PREPARE pet_multi_stmt;

DELIMITER $$
DROP PROCEDURE IF EXISTS ma_migrate_pet_instances$$
CREATE PROCEDURE ma_migrate_pet_instances()
BEGIN
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
  START TRANSACTION;
  IF EXISTS (SELECT 1 FROM pet_profiles p WHERE JSON_UNQUOTE(JSON_EXTRACT(p.pet_json,'$.id')) IS NULL
    OR BINARY JSON_UNQUOTE(JSON_EXTRACT(p.pet_json,'$.id')) <> BINARY p.pet_id
    OR JSON_UNQUOTE(JSON_EXTRACT(p.pet_json,'$.stage')) IS NULL
    OR JSON_UNQUOTE(JSON_EXTRACT(p.pet_json,'$.stage')) NOT IN ('egg','baby','child','teen','adult')) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Legacy pet ID or stage is invalid; migration stopped';
  END IF;
  IF EXISTS (SELECT 1 FROM pet_profiles p JOIN pet_instances i ON i.pet_id=p.pet_id
    WHERE i.owner_user_id<>p.user_id OR i.adoption_no<>1) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Legacy pet ownership conflicts with instances; migration stopped';
  END IF;
  INSERT INTO pet_instances (pet_id,owner_user_id,adoption_no,stage,pet_json,created_at)
    SELECT p.pet_id,p.user_id,1,JSON_UNQUOTE(JSON_EXTRACT(p.pet_json,'$.stage')),p.pet_json,p.updated_at
    FROM pet_profiles p WHERE NOT EXISTS (SELECT 1 FROM pet_instances i WHERE i.pet_id=p.pet_id);
  UPDATE pet_profiles p SET collection_version=GREATEST(p.collection_version,
    (SELECT COUNT(*) FROM pet_instances i WHERE i.owner_user_id=p.user_id));
  COMMIT;
END$$
CALL ma_migrate_pet_instances()$$
DROP PROCEDURE ma_migrate_pet_instances$$
DELIMITER ;
-- 新实例为唯一运行时宠物存档；原 pet_profiles.pet_json 仅保留为迁移依据。
-- 重复执行仅补充尚未迁移的第一只，绝不覆盖已经存在的新实例。
-- 新空小屋在首次领取时同时创建 pet_profiles 归属行和实例，不需要预建空存档。
