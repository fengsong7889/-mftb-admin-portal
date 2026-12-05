# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 361: 订单成交定价快照——biz_ad_order 补定价引用列与不可变快照列
-- ---------------------------------------------------------------------------
-- 背景：退款/取消原先始终回查 biz_ad_pricing_* 当前配置，管理员改一次扣费梯度或
--       折扣档位就会连带改写所有历史订单的应退金额；定价被逻辑删除后更会查不到
--       梯度，matchCancelFeeRate 按 0 手续费全额退。订单必须自持成交规则。
--
-- 真值来源：本文件仅作参考文档；实际幂等补列 + 结构后置校验由 Java 迁移
--       AdPromotionDataInitializer#ensureOrderPricingSnapshotColumns（versionKey
--       adpromo:order_pricing_snapshot_cols:v1）负责，存量在途订单的一次性冻结由
--       backfillOrderPricingSnapshot（versionKey adpromo:order_pricing_snapshot_backfill:v1）
--       完成，两条均已登记 db/migrations/catalog.json；列同时登记 LegacyCoreContracts
--       契约 ad-order-pricing-snapshot，每次启动自愈。
--
-- 兼容口径：全部新列为 NULL 可空，纯加法；旧代码不读这些列，回滚应用无需回滚表结构。
--       snapshot_source: 1=成交快照 2=上线时历史回填 3=定价不可查、待人工核验
--       （标 3 的订单拒绝自动退款/取消，必须人工复核成交定价）。
-- ---------------------------------------------------------------------------

ALTER TABLE biz_ad_order ADD COLUMN pricing_type TINYINT DEFAULT NULL
    COMMENT '成交定价类型（算法类型）';
ALTER TABLE biz_ad_order ADD COLUMN pricing_id BIGINT DEFAULT NULL
    COMMENT '成交定价主键（biz_ad_pricing_*.id；无独立定价的广告为空）';
ALTER TABLE biz_ad_order ADD COLUMN pricing_no VARCHAR(32) DEFAULT NULL
    COMMENT '成交定价编号快照（对账追溯用）';
ALTER TABLE biz_ad_order ADD COLUMN algorithm_ref_id BIGINT DEFAULT NULL
    COMMENT '成交算法主键（独立定价/无算法的广告为空，与 algo_id 多义语义分离）';
ALTER TABLE biz_ad_order ADD COLUMN pricing_snapshot TEXT DEFAULT NULL
    COMMENT '成交定价快照 JSON（退款/取消/金额重算唯一依据）';
ALTER TABLE biz_ad_order ADD COLUMN snapshot_source TINYINT DEFAULT NULL
    COMMENT '快照来源: 1=成交快照 2=历史回填 3=待核验';
ALTER TABLE biz_ad_order ADD KEY idx_ad_order_pricing (pricing_type, pricing_id);
