-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 377: 商家中台批次1 商家意见（商家反饋）建表
-- 实际执行由 BizDataInitializer#createMerchantFeedbackTable 幂等完成（先查 INFORMATION_SCHEMA.TABLES 再 CREATE TABLE），
-- 本脚本仅为一次性参考文档；生产禁止 DROP，仅 ADD/CREATE。
CREATE TABLE IF NOT EXISTS biz_merchant_feedback (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  group_id BIGINT NOT NULL COMMENT '集团主键（关联 biz_merchant_group.id）',
  store_id BIGINT NULL COMMENT '门店主键（关联 biz_store.id；集团级反馈可空）',
  brand VARCHAR(64) NULL COMMENT '所属品牌（提交时快照，码值与 biz_store.brand 一致）',
  biz_type VARCHAR(32) NULL COMMENT '业务类型（提交时快照，码值与 biz_store.biz_channel 一致）',
  issue_type VARCHAR(64) NOT NULL COMMENT '问题类型',
  description VARCHAR(500) NOT NULL COMMENT '问题描述',
  login_port TINYINT NOT NULL DEFAULT 1 COMMENT '登录端口：1=商家端 App 2=商家端 Web',
  app_version VARCHAR(32) NULL COMMENT 'App 版本号',
  contact_name VARCHAR(64) NULL COMMENT '联系人',
  user_phone VARCHAR(32) NULL COMMENT '用户电话',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=待处理 2=已处理',
  feedback_at DATETIME NOT NULL COMMENT '反馈时间',
  handled_by VARCHAR(64) NULL COMMENT '处理人（服务端取当前操作人）',
  handled_at DATETIME NULL COMMENT '处理时间',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  KEY idx_feedback_group (group_id),
  KEY idx_feedback_store (store_id),
  KEY idx_feedback_status (status),
  KEY idx_feedback_at (feedback_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商家意見（商家端反饋）';
