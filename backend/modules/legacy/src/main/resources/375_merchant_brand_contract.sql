-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 375: 商家中台批次1 品牌库与合同台账建表（主表 / 历史活动 / 审核记录）
-- 实际执行由 BizDataInitializer#createMerchantBrandContractTables 幂等完成（先查 INFORMATION_SCHEMA.TABLES 再 CREATE TABLE），
-- 本脚本仅为一次性参考文档；生产禁止 DROP，仅 ADD/CREATE。
CREATE TABLE IF NOT EXISTS biz_brand (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  brand_code VARCHAR(32) NOT NULL COMMENT '品牌码值（与 biz_store.brand 一致）',
  brand_name VARCHAR(64) NOT NULL COMMENT '品牌名称',
  brand_name_en VARCHAR(64) NULL COMMENT '品牌英文名称',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=启用 2=停用',
  updated_by VARCHAR(64) NULL COMMENT '最后更新人',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  UNIQUE KEY uk_brand_code (brand_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='集团门店品牌库';

CREATE TABLE IF NOT EXISTS biz_merchant_contract (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  contract_no VARCHAR(32) NOT NULL COMMENT '合同编号（HT+yyyyMM+4位序号）',
  group_id BIGINT NOT NULL COMMENT '集团主键（关联 biz_merchant_group.id）',
  store_id BIGINT NULL COMMENT '门店主键（关联 biz_store.id；集团级合同可空）',
  brand VARCHAR(64) NULL COMMENT '所属品牌',
  biz_type VARCHAR(128) NULL COMMENT '业务类型（多值逗号分隔）',
  settlement VARCHAR(32) NULL COMMENT '结算方式',
  currency VARCHAR(8) NULL COMMENT '货币：MOP/HKD/CNY',
  reconcile_cycle VARCHAR(32) NULL COMMENT '对账周期',
  commission_plan VARCHAR(128) NULL COMMENT '佣金方案名称',
  use_template TINYINT NOT NULL DEFAULT 0 COMMENT '是否使用模板参数：1=是 0=否',
  audit_node VARCHAR(64) NULL COMMENT '审核节点',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '合同状态：1=生效中 2=已过期 3=已终止',
  period_start DATE NULL COMMENT '合同期开始',
  period_end DATE NULL COMMENT '合同期结束',
  updated_by VARCHAR(64) NULL COMMENT '最后更新人',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  UNIQUE KEY uk_contract_no (contract_no),
  KEY idx_contract_group (group_id),
  KEY idx_contract_store (store_id),
  KEY idx_contract_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商家合同台账';

CREATE TABLE IF NOT EXISTS biz_merchant_contract_activity (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  contract_id BIGINT NOT NULL COMMENT '合同主键',
  actor VARCHAR(64) NULL COMMENT '操作人',
  action VARCHAR(64) NOT NULL COMMENT '动作（創建合同/終止合同 等）',
  note VARCHAR(255) NULL COMMENT '备注',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  KEY idx_activity_contract (contract_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='合同历史活动';

CREATE TABLE IF NOT EXISTS biz_merchant_contract_audit (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  contract_id BIGINT NOT NULL COMMENT '合同主键',
  node VARCHAR(64) NOT NULL COMMENT '审核节点',
  auditor VARCHAR(64) NULL COMMENT '审核人',
  result VARCHAR(32) NULL COMMENT '审核结果',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  KEY idx_audit_contract (contract_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='合同审核记录';
