# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- ============================================================
-- 392: 数据授权门店粒度表（角色/部门 → 可见门店）
--
-- 背景：店铺随心推要求「员工账号只能看到和操作其被授权的门店」。
--       原 sys_data_authorization 只有集团粒度（group_code），平台员工会话在
--       /api/stores 与各下单接口上一律放行，等于全量门店可见。
--
-- 口径：门店授权非空 → 只认门店（收窄，忽略集团授权）；
--       门店授权为空 → 回退到已授权集团下的全部门店（保持存量行为不变）。
--       超管不限制。
--
-- 与 sys_data_authorization 并列而非加列：集团授权的唯一键是
-- (target_type, target_id, group_code)，加 store_code 列会让「同一对象授权多个集团」
-- 与「同一对象授权多个门店」互相污染唯一键语义。
-- ============================================================
CREATE TABLE IF NOT EXISTS sys_data_authorization_store (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  target_type VARCHAR(20) NOT NULL COMMENT '授权对象类型: role / department',
  target_id   BIGINT NOT NULL COMMENT '角色ID 或 部门ID',
  store_code  VARCHAR(32) NOT NULL COMMENT '授权门店编码 (biz_store.store_code)',
  status      TINYINT DEFAULT 1 COMMENT '1=启用 0=停用',
  created_by  VARCHAR(64) DEFAULT NULL COMMENT '创建人',
  updated_by  VARCHAR(64) DEFAULT NULL COMMENT '最后更新人',
  deleted     TINYINT DEFAULT 0 COMMENT '逻辑删除',
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_target_store (target_type, target_id, store_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
COMMENT='数据授权表：角色/部门 → 可见门店范围';
