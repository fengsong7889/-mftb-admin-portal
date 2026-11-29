# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 352: 商品星星多商品订单——明细行商品归属列 + 主表商品子行数
-- ---------------------------------------------------------------------------
-- 背景：商品推广批量购买要求「一单多商品」（主订单+商品子行，决策 D2/D4）：
--       下单请求 items[] 按商品分组，明细行必须携带各自商品归属，
--       按商品行部分退款与「同商品同格防重」都以明细商品列为查询锚点。
--       一格一商品（订单内格子互斥）由服务端下单校验裁决，明细唯一性由
--       (order_id, biz_date, region, meal_slot) 业务约束保证。
--
-- 兼容口径：存量单商品订单主表 product_id 已有值、明细商品列为空——
--       读取时「明细商品列 ?? 主表商品列」回退；分页商品筛选同时匹配两处。
--       biz_ad_order.product_count 仅多商品订单写 ≥2，单商品/门店订单为 NULL。
--
-- 真值来源：本文件仅作参考文档；实际幂等补列 + 结构后置校验由 Java 迁移
--       AdPromotionDataInitializer#ensureStarItemProductColumns（versionKey
--       adpromo:star_item_product_cols:v1）负责，并已登记 db/migrations/catalog.json；
--       列同时登记 LegacyCoreContracts 契约，每次启动自愈。
-- ---------------------------------------------------------------------------

ALTER TABLE biz_ad_order_item_star ADD COLUMN product_id VARCHAR(64) DEFAULT NULL
    COMMENT '团购商品编码快照（多商品订单按行归属；存量单商品订单为空，读取回退主表）';
ALTER TABLE biz_ad_order_item_star ADD COLUMN product_name VARCHAR(128) DEFAULT NULL
    COMMENT '团购商品名称快照（服务端从目录表覆盖，不信任前端）';
ALTER TABLE biz_ad_order_item_star ADD KEY idx_star_item_product (product_id);

ALTER TABLE biz_ad_order ADD COLUMN product_count SMALLINT DEFAULT NULL
    COMMENT '商品子行数量（多商品订单≥2；单商品/门店订单为 NULL，读取按 1 处理）';
