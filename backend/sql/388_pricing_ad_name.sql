# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- ============================================================
-- 388: 6 张广告定价表新增「广告名称」
-- 数据库：MySQL 8.0+
-- 用途：同一算法被多次定价时，算法名称列无法区分；广告名称由运营自拟
--       （如「南山区推广」「五一特惠活动」），购买页据此选择定价方案。
-- 说明：幂等由 Java 迁移 adpromo:pricing-ad-name-v1.0 保证（先查 INFORMATION_SCHEMA 再加列）；
--       本脚本仅作参考文档，生产不会直接执行。
-- 约束：ad_name 纯展示用，不参与金额、权限、唯一性判定；全部 NULL 可空，纯加法，回滚应用无需回滚表结构。
-- ============================================================

ALTER TABLE biz_ad_pricing_star
    ADD COLUMN ad_name VARCHAR(128) NULL COMMENT '广告名称（运营自拟，供购买页选择；不参与金额与唯一性判定）' AFTER algo_name;

ALTER TABLE biz_ad_pricing_revive
    ADD COLUMN ad_name VARCHAR(128) NULL COMMENT '广告名称（运营自拟，供购买页选择；不参与金额与唯一性判定）' AFTER algo_name;

ALTER TABLE biz_ad_pricing_hot
    ADD COLUMN ad_name VARCHAR(128) NULL COMMENT '广告名称（运营自拟，供购买页选择；不参与金额与唯一性判定）' AFTER algo_name;

ALTER TABLE biz_ad_pricing_signboard
    ADD COLUMN ad_name VARCHAR(128) NULL COMMENT '广告名称（运营自拟，供购买页选择；不参与金额与唯一性判定）' AFTER algo_name;

ALTER TABLE biz_ad_pricing_traffic
    ADD COLUMN ad_name VARCHAR(128) NULL COMMENT '广告名称（运营自拟，供购买页选择；不参与金额与唯一性判定）' AFTER algo_name;

ALTER TABLE biz_ad_pricing_timeslot
    ADD COLUMN ad_name VARCHAR(128) NULL COMMENT '广告名称（运营自拟，供购买页选择；不参与金额与唯一性判定）' AFTER algo_name;
