-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 409: 推廣贈送按業務分類拆分（biz_gift_record / biz_gift_consume 補 business_type 列）
--
-- 背景：赠送管理此前只按「门店 × 广告类型」记账，同一门店的外卖到家与团购到店额度混在一份余额里。
--       移动 APP 商家端「外賣管理 · 到家商户通」与「團購核銷 · 到店商户通」读的是同一份可用赠送，
--       无法各自只取本业务额度；团购订单还可能扣掉外卖侧发放的天数/曝光次数（账本错误，非显示错误）。
--
-- 口径：1=外卖到家 2=团购到店，与 biz_ad_waterfall.business_type、前端 AdBusinessType 同取值；
--       订单/定价侧频道（RecommendChannel）为 4=團購到店 时归团购，其余归外卖（GiftBusiness.fromChannel）。
--
-- 执行方式：本文件仅作 MySQL 参考文档，幂等性与后置校验由 Java 迁移 biz:gift-business-type-v1
--          （BizDataInitializer）保证，禁止手动改库。列存在性探测用「SELECT 该列 WHERE 1=0」，
--          不用 INFORMATION_SCHEMA + DATABASE()（后者在 H2 下恒判缺列、会每次启动重复 ALTER）。
--
-- 存量归属：NOT NULL DEFAULT 1 让 MySQL 直接给存量行回填 1，即「存量一律归外卖到家」
--          （2026-12-28 用户定版）。因此改造后外卖侧行为与改造前完全一致，团购侧从新发放开始积累额度；
--          确有历史赠送属于团购的，走业务侧重新发放，不做批量改判入口。
--
-- 回滚：回退代码即可，保留列（读取侧回落外卖不会报错）；禁止 DROP COLUMN（会丢失已发放的业务归属）。

ALTER TABLE `biz_gift_record`
  ADD COLUMN `business_type` TINYINT NOT NULL DEFAULT 1 COMMENT '业务分类: 1=外卖到家 2=团购到店' AFTER `ad_type`;

ALTER TABLE `biz_gift_consume`
  ADD COLUMN `business_type` TINYINT NOT NULL DEFAULT 1 COMMENT '业务分类快照: 1=外卖到家 2=团购到店' AFTER `ad_type`;

-- 校验（Java 迁移的后置校验与此同口径）：两表都必须有 business_type 列
-- SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
-- WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('biz_gift_record', 'biz_gift_consume')
--   AND COLUMN_NAME = 'business_type';
