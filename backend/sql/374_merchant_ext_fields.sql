-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 374: 商家中台批次1 扩展列（门店分组/币种/老闆電話/經緯度/证照編號 + 集团來源渠道）
-- 实际执行由 BizDataInitializer#addMerchantExtColumns 幂等完成（先查 INFORMATION_SCHEMA 再 ADD COLUMN），
-- 本脚本仅为一次性参考文档；生产禁止 DROP，仅 ADD。
ALTER TABLE biz_store ADD COLUMN store_group VARCHAR(8) NULL COMMENT '门店分组 A~F' AFTER secondary_periods;
ALTER TABLE biz_store ADD COLUMN currency VARCHAR(8) NULL COMMENT '门店币种：MOP=澳門幣 / HKD=港幣 / CNY=人民幣' AFTER store_group;
ALTER TABLE biz_store ADD COLUMN boss_phone VARCHAR(32) NULL COMMENT '老闆聯繫電話' AFTER currency;
ALTER TABLE biz_store ADD COLUMN longitude DECIMAL(10,6) NULL COMMENT '經度（-180~180）' AFTER boss_phone;
ALTER TABLE biz_store ADD COLUMN latitude DECIMAL(10,6) NULL COMMENT '緯度（-90~90）' AFTER longitude;
ALTER TABLE biz_store ADD COLUMN hygiene_no VARCHAR(64) NULL COMMENT '衞生署編號' AFTER latitude;
ALTER TABLE biz_store ADD COLUMN reg_cert_no VARCHAR(64) NULL COMMENT '登記證編號' AFTER hygiene_no;
ALTER TABLE biz_store ADD COLUMN taxpayer_no VARCHAR(64) NULL COMMENT '納税人編號' AFTER reg_cert_no;
ALTER TABLE biz_merchant_group ADD COLUMN source_channel VARCHAR(32) NULL COMMENT '來源渠道：platform=平台入駐 / bd=BD拓展 / invite=邀請入駐' AFTER login_account;
