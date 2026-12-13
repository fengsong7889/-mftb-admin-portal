-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 376: 商家中台批次1 门店入驻字段（商家入駐 / 未入駐商家 两个视图的数据源）
-- 实际执行由 BizDataInitializer#addMerchantSettleColumns 幂等完成（先查 INFORMATION_SCHEMA 再 ADD COLUMN），
-- 本脚本仅为一次性参考文档；生产禁止 DROP，仅 ADD。
-- 建模口径（用户拍定）：入驻由门店派生，不建独立表；存量门店按「已入驻」处理；联系电话复用已有 boss_phone。
ALTER TABLE biz_store ADD COLUMN settle_status TINYINT NOT NULL DEFAULT 1 COMMENT '入驻状态：1=已入驻 2=未入驻' AFTER taxpayer_no;
ALTER TABLE biz_store ADD COLUMN settle_contact VARCHAR(64) NULL COMMENT '入驻联系人' AFTER settle_status;
ALTER TABLE biz_store ADD COLUMN settle_remark VARCHAR(255) NULL COMMENT '入驻备注/跟进记录' AFTER settle_contact;
ALTER TABLE biz_store ADD COLUMN settle_operator VARCHAR(64) NULL COMMENT '入驻/跟进操作人' AFTER settle_remark;
ALTER TABLE biz_store ADD COLUMN settle_at DATETIME NULL COMMENT '入驻/最近跟进时间' AFTER settle_operator;
