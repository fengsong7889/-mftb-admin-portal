-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
-- 完整许可条款见仓库根目录 LICENSE 文件。

-- 407: 广告定价退款策略二期落地——6 张定价表补「退款范围 / 推广中剩余量门槛 / 推广中扣费比例」三列
-- 语义（与前端 AdRefundConfigCard 一期定稿一致）：
--   refund_scope          1=仅推广前可退 2=推广前与推广中均可退；NULL 视为 2（旧行为=全程按 cancel_fee_tiers 逐日扣费）
--   min_remain_units      推广中退款要求剩余未投放量 ≥ N（天/时段/曝光）；NULL 视为 1（沿用旧门槛）
--   in_progress_fee_percent 推广中退款对「未消耗付费本金」的扣费比例 0-100；NULL 视为 0
-- 存量订单不受影响：退款只读成交快照，v2 及更早快照继续走旧语义。
-- 实际幂等由 AdPromotionDataInitializer#ensurePricingRefundPolicyColumns（applyOnce+校验）负责，本文件仅为参考文档。

ALTER TABLE biz_ad_pricing_star     ADD COLUMN refund_scope TINYINT NULL COMMENT '退款范围:1=仅推广前 2=推广前与推广中;NULL=旧语义';
ALTER TABLE biz_ad_pricing_revive   ADD COLUMN refund_scope TINYINT NULL COMMENT '退款范围:1=仅推广前 2=推广前与推广中;NULL=旧语义';
ALTER TABLE biz_ad_pricing_hot      ADD COLUMN refund_scope TINYINT NULL COMMENT '退款范围:1=仅推广前 2=推广前与推广中;NULL=旧语义';
ALTER TABLE biz_ad_pricing_signboard ADD COLUMN refund_scope TINYINT NULL COMMENT '退款范围:1=仅推广前 2=推广前与推广中;NULL=旧语义';
ALTER TABLE biz_ad_pricing_timeslot ADD COLUMN refund_scope TINYINT NULL COMMENT '退款范围:1=仅推广前 2=推广前与推广中;NULL=旧语义';
ALTER TABLE biz_ad_pricing_traffic  ADD COLUMN refund_scope TINYINT NULL COMMENT '退款范围:1=仅推广前 2=推广前与推广中;NULL=旧语义';

ALTER TABLE biz_ad_pricing_star     ADD COLUMN min_remain_units INT NULL COMMENT '推广中退款剩余量门槛;NULL=1';
ALTER TABLE biz_ad_pricing_revive   ADD COLUMN min_remain_units INT NULL COMMENT '推广中退款剩余量门槛;NULL=1';
ALTER TABLE biz_ad_pricing_hot      ADD COLUMN min_remain_units INT NULL COMMENT '推广中退款剩余量门槛;NULL=1';
ALTER TABLE biz_ad_pricing_signboard ADD COLUMN min_remain_units INT NULL COMMENT '推广中退款剩余量门槛;NULL=1';
ALTER TABLE biz_ad_pricing_timeslot ADD COLUMN min_remain_units INT NULL COMMENT '推广中退款剩余量门槛;NULL=1';
ALTER TABLE biz_ad_pricing_traffic  ADD COLUMN min_remain_units INT NULL COMMENT '推广中退款剩余量门槛;NULL=1';

ALTER TABLE biz_ad_pricing_star     ADD COLUMN in_progress_fee_percent INT NULL COMMENT '推广中未消耗付费本金扣费比例0-100;NULL=0';
ALTER TABLE biz_ad_pricing_revive   ADD COLUMN in_progress_fee_percent INT NULL COMMENT '推广中未消耗付费本金扣费比例0-100;NULL=0';
ALTER TABLE biz_ad_pricing_hot      ADD COLUMN in_progress_fee_percent INT NULL COMMENT '推广中未消耗付费本金扣费比例0-100;NULL=0';
ALTER TABLE biz_ad_pricing_signboard ADD COLUMN in_progress_fee_percent INT NULL COMMENT '推广中未消耗付费本金扣费比例0-100;NULL=0';
ALTER TABLE biz_ad_pricing_timeslot ADD COLUMN in_progress_fee_percent INT NULL COMMENT '推广中未消耗付费本金扣费比例0-100;NULL=0';
ALTER TABLE biz_ad_pricing_traffic  ADD COLUMN in_progress_fee_percent INT NULL COMMENT '推广中未消耗付费本金扣费比例0-100;NULL=0(投流既有refund_fee_percent继续生效)';

-- 星星专属：区域限制开关（仅 biz_ad_pricing_star；商品维度不绑定单一门店，服务端不生效）
ALTER TABLE biz_ad_pricing_star ADD COLUMN area_restriction_enabled TINYINT NULL COMMENT '區域限制:1=澳門與氹仔跨區不可見不可購 2=不限制;NULL=不限制';
