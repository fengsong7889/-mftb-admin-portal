# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 351: 团购商品目录表——商品推广售卖资格与归属校验的真源
-- ---------------------------------------------------------------------------
-- 背景：商品推广购买链路的商品/集团候选此前是前端 Mock 适配层，后端没有
--       商品→集团归属真源（全链路实施记录 §5 例外登记：目录接入前不得开放生产售卖）。
--       本表落地后，下单/加购的服务端归属校验（商品存在、属于该集团+品牌、在售）
--       以此表为准，例外关闭。
--
-- 真值来源：本文件仅作参考文档；实际幂等建表 + 结构后置校验由 Java 迁移
--       AdPromotionDataInitializer#ensureGroupbuyProductCatalog（versionKey
--       adpromo:groupbuy_product_catalog:v1）负责，并已登记 db/migrations/catalog.json；
--       表同时登记 LegacyCoreContracts 契约，每次启动自愈。种子仅在表为空时写入一次，
--       后续商品上下架走数据变更，不重播种子。
--
-- 口径：enabled=0 表示已下架（目录候选仍可见回显，但下单/加购一律拒绝）；
--       stock 是团购商品自身库存，与广告格子配额（dailySalesLimit）无关。
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS biz_groupbuy_product (
    id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键',
    product_code VARCHAR(64) NOT NULL COMMENT '团购商品编码（外部目录ID，下单快照锚点）',
    product_name VARCHAR(128) NOT NULL COMMENT '商品名称（下单快照真源，服务端覆盖前端传值）',
    brand VARCHAR(32) NOT NULL COMMENT '品牌: flashBee/mFood',
    group_code VARCHAR(64) NOT NULL COMMENT '归属集团编码（关联推广金账户与屏蔽主体）',
    group_name VARCHAR(128) NOT NULL COMMENT '归属集团名称快照',
    category_code VARCHAR(32) NOT NULL COMMENT '商品分类编码（pc_set 等目录分类）',
    category_name VARCHAR(64) DEFAULT NULL COMMENT '商品分类名称快照',
    channel VARCHAR(16) NOT NULL DEFAULT 'groupBuy' COMMENT '目录频道: groupBuy=团购到店',
    price DECIMAL(10,2) NOT NULL COMMENT '团购价(MOP)，金额禁用 float',
    origin_price DECIMAL(10,2) DEFAULT NULL COMMENT '原价快照',
    monthly_sales INT DEFAULT NULL COMMENT '月销量（展示辅助）',
    stock INT DEFAULT NULL COMMENT '商品剩余库存（NULL=不限；非广告格子配额）',
    image VARCHAR(16) DEFAULT NULL COMMENT '缩略图标（emoji）',
    enabled TINYINT NOT NULL DEFAULT 1 COMMENT '1=在售 0=已下架，CHECK 约束兜底',
    remark VARCHAR(255) DEFAULT NULL COMMENT '备注',
    created_by VARCHAR(64) DEFAULT NULL COMMENT '创建人',
    updated_by VARCHAR(64) DEFAULT NULL COMMENT '更新人',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted TINYINT NOT NULL DEFAULT 0,
    UNIQUE KEY uk_groupbuy_product_code (product_code),
    KEY idx_groupbuy_product_group (group_code, brand, channel),
    CONSTRAINT ck_groupbuy_product_enabled CHECK (enabled IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='团购商品目录（商品推广售卖资格与归属校验真源）';

-- 样例种子（与迁移 Java 代码逐字一致；仅表空时写入一次）：
-- INSERT IGNORE INTO biz_groupbuy_product (product_code, product_name, brand, group_code, group_name,
--     category_code, category_name, channel, price, origin_price, monthly_sales, stock, image, enabled,
--     created_by, updated_by) VALUES
-- ('GD9001','【火鍋】雙人海鮮火鍋套餐（含飲品任選）','flashBee','GRP0001','閃蜂餐飲集團（样例）','pc_set','套餐','groupBuy',299,458,560,88,'🍲',1,'系統','系統'),
-- ('GD9002','【19店通用】100元代金券（新花城超級市場）【新】','flashBee','GRP0001','閃蜂餐飲集團（样例）','pc_voucher','代金券','groupBuy',97,100,242,NULL,'🎫',1,'系統','系統'),
-- ('GD9003','招牌暴打檸檬茶(中杯)','mFood','GRP0002','M美食茶飲集團（样例）','pc_drink','飲品','groupBuy',26.1,29,1196,200,'🧋',1,'系統','系統'),
-- ('GD9004','五星酒店自助晚餐·雙人套餐（含酒水暢飲·週末節假日通用·限時特惠搶購價）','flashBee','GRP0003','澳門酒店餐飲集團（样例）','pc_buffet','自助餐','groupBuy',599,899,320,12,'🍽️',1,'系統','系統'),
-- ('GD9005','【已下架】下午茶套餐(失效示例)','flashBee','GRP0001','閃蜂餐飲集團（样例）','pc_set','套餐','groupBuy',88,128,0,0,'🍰',0,'系統','系統'),
-- ('GD9006','烤糖粉粿奶茶(中杯)','mFood','GRP0002','M美食茶飲集團（样例）','pc_drink','飲品','groupBuy',26.1,29,630,150,'🧋',1,'系統','系統');
