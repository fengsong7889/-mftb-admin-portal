-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
--
-- 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
-- 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
-- 完整许可条款见仓库根目录 LICENSE 文件。

-- 386: 商家員工帳號（批次6 第二步 S3a）
-- 為什麼不復用 sys_user：商家帳號的歸屬（集團/門店）、角色（role_scope=2）與平台員工完全不同，
-- 混在一張表裡等於讓兩套受眾共用同一套鑑權與會話，商家登錄後能看到的東西無法只靠角色收斂。
-- 口令只存 BCrypt 散列；status=2 為凍結登錄（登錄時服務端校驗，不是前端置灰）。
CREATE TABLE IF NOT EXISTS biz_merchant_account (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  group_id BIGINT NOT NULL COMMENT '所屬集團（biz_merchant_group.id）',
  name VARCHAR(64) NOT NULL COMMENT '人員姓名',
  phone VARCHAR(32) NULL COMMENT '手機號碼',
  login_account VARCHAR(64) NOT NULL COMMENT '登錄帳號（全局唯一）',
  password_hash VARCHAR(120) NOT NULL COMMENT '口令散列（BCrypt）',
  role_id BIGINT NOT NULL COMMENT '員工角色（sys_role.id，必須 role_scope=2）',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '狀態：1=啟用 2=凍結登錄',
  remark VARCHAR(255) NULL COMMENT '備註',
  last_login_at DATETIME NULL COMMENT '最近登錄時間',
  updated_by VARCHAR(64) NULL COMMENT '最後更新人',
  deleted TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_merchant_account_login (login_account),
  KEY idx_merchant_account_group (group_id),
  KEY idx_merchant_account_role (role_id),
  KEY idx_merchant_account_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商家員工帳號';

-- 一個員工可關聯多個門店：源系統列表的「關聯門店」是一格，用逗號展示多店。
-- 不建外鍵：門店停用後帳號仍要留檔，外鍵會擋住停用/刪除。
CREATE TABLE IF NOT EXISTS biz_merchant_account_store (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  account_id BIGINT NOT NULL COMMENT '商家員工帳號 id',
  store_id BIGINT NOT NULL COMMENT '門店 id（biz_store.id）',
  UNIQUE KEY uk_merchant_account_store (account_id, store_id),
  KEY idx_merchant_account_store_store (store_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商家員工帳號↔門店';
