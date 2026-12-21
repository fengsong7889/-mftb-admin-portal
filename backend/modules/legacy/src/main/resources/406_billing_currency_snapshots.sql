-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
-- 406: expand 交易快照；滚动兼容窗口保留明确 MOP/MO 默认值，最终约束阶段移除。
-- 实际执行由 BillingCurrencySnapshots 查询 INFORMATION_SCHEMA 后逐项执行，禁止手工在生产运行。
ALTER TABLE biz_fin_account ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_fin_risk_config ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_fin_approval ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_fin_approval ADD COLUMN billing_territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MO';
ALTER TABLE biz_fin_batch ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_fin_batch ADD COLUMN billing_territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MO';
ALTER TABLE biz_fin_detail ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_fin_detail ADD COLUMN billing_territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MO';
ALTER TABLE biz_fin_debt_bill ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_fin_debt_bill ADD COLUMN billing_territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MO';
ALTER TABLE biz_fin_debt_repayment ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_fin_debt_repayment ADD COLUMN billing_territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MO';
ALTER TABLE biz_ad_order ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_ad_order ADD COLUMN billing_territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MO';
ALTER TABLE biz_ad_order ADD COLUMN currency_snapshot_source TINYINT NULL DEFAULT 2;
ALTER TABLE biz_ad_pricing_star ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_ad_pricing_star ADD COLUMN billing_territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MO';
ALTER TABLE biz_ad_pricing_revive ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_ad_pricing_revive ADD COLUMN billing_territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MO';
ALTER TABLE biz_ad_pricing_hot ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_ad_pricing_hot ADD COLUMN billing_territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MO';
ALTER TABLE biz_ad_pricing_signboard ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_ad_pricing_signboard ADD COLUMN billing_territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MO';
ALTER TABLE biz_ad_pricing_traffic ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_ad_pricing_traffic ADD COLUMN billing_territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MO';
ALTER TABLE biz_ad_pricing_timeslot ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_ad_pricing_timeslot ADD COLUMN billing_territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MO';
ALTER TABLE biz_gift_record ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_gift_record ADD COLUMN billing_territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MO';
ALTER TABLE biz_gift_consume ADD COLUMN currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MOP';
ALTER TABLE biz_gift_consume ADD COLUMN billing_territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MO';
