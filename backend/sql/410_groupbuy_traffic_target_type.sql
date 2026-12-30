# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 410: 团购投流广告目标化改造——投流定价与展示配置补推广对象快照列
-- ---------------------------------------------------------------------------
-- 背景：团购投流当前从外卖投流 1:1 复制，销售定价、广告销售、商家 PC、APP 商家端
--       与订单链路上均无「门店投流 / 商品投流」的概念。团购到店需要区分两种形态，
--       而投流定价表 biz_ad_pricing_traffic 与展示配置表 biz_ad_display_config 都是
--       「广告 × 频道」维度，无法承载目标切片；星星与瀑布流已按 target_type 分片。
--
-- 真值来源：本文件仅作参考文档；实际幂等补列 + 结构后置校验由 Java 迁移
--       AdPromotionDataInitializer#ensureTrafficPricingTargetColumn /
--       ensureDisplayConfigTargetColumn（versionKey
--       adpromo:traffic_pricing_target_col:v1 /
--       adpromo:display_config_target_col:v1）负责，并已登记 db/migrations/catalog.json；
--       列同时登记 LegacyCoreContracts 契约，每次启动自愈。
--
-- 兼容口径：
--   1) 存量投流定价与展示配置全部是门店维度，DEFAULT 1 即正确语义，无需回填；
--   2) 商品投流的 target_type=2 记录由后端在下一批算法协议落地后按业务/目标写入，
--      本期加列不引入新读路径、不改变现有下单/展示裁决；
--   3) 投流定价历史订单不追改，target_type 只在成交时快照。
-- ---------------------------------------------------------------------------

ALTER TABLE biz_ad_pricing_traffic ADD COLUMN target_type TINYINT NOT NULL DEFAULT 1
    COMMENT '推广对象快照: 1=门店 2=商品（保存时从投流算法协议推导）';

ALTER TABLE biz_ad_display_config ADD COLUMN target_type TINYINT NOT NULL DEFAULT 1
    COMMENT '推广对象维度: 1=门店 2=商品（卡片级展示配置的第三种切片）';
