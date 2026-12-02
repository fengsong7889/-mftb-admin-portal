# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 355: 团购商品主数据（商品管理菜单）：目录表扩列 + 可售门店绑定表 + 归属列改可空 + TG 商品ID发号规则
-- ---------------------------------------------------------------------------
-- 背景：「秒杀商品登记」菜单已更名「商品管理」，商品推广后续从该菜单读取商品。
--       biz_groupbuy_product 由「只读目录」升级为「一品一条的商品主数据」：
--       新增类型/销售时间/规格/四类库存/成本价/积分/佣金/可售状态/销售状态列；
--       可售门店走独立绑定表，集团/品牌归属由绑定门店反推，未绑定前允许为空。
--
-- 记账：AdPromotionDataInitializer 的 runVerified("adpromo:groupbuy_product_master:v1",
--       ensureGroupbuyProductMaster, verifyGroupbuyProductMaster)；
--       结构真源契约 LegacyCoreContracts.groupbuyProductMasterContracts() 每次启动自愈。
--       本脚本为一次性参考文档，幂等由 Java 迁移负责。
--
-- 商品ID：服务端走 BizSeqService（rule_key=groupbuy_product）发号，
--       格式 TG + YYYYMMDD + 8位日流水（如 TG2026120100000001），前端不可手填；
--       存量 GD9001 等旧编码作为 legacy 保留，唯一键 uk_groupbuy_product_code 兜底防重。
--
-- 回滚：加列/新表/规则行均为附加对象，回滚只回代码不删结构；
--       归属列 NOT NULL 不回改（改回会挡住未绑定门店的新商品写入）。
-- ---------------------------------------------------------------------------

ALTER TABLE biz_groupbuy_product ADD COLUMN product_type VARCHAR(20) DEFAULT NULL
  CHECK (product_type IS NULL OR product_type IN ('meal', 'physical', 'times_card', 'voucher', 'reservation'))
  COMMENT '商品類型: meal=團餐商品 physical=實物商品 times_card=次數卡 voucher=團購代金券 reservation=預約商品';
ALTER TABLE biz_groupbuy_product ADD COLUMN sale_start_date DATE DEFAULT NULL COMMENT '銷售開始日期';
ALTER TABLE biz_groupbuy_product ADD COLUMN sale_end_date DATE DEFAULT NULL COMMENT '銷售結束日期（NULL=長期有效）';
ALTER TABLE biz_groupbuy_product ADD COLUMN spec_count INT NOT NULL DEFAULT 1 CHECK (spec_count >= 1) COMMENT '規格數量（1=單規格）';
ALTER TABLE biz_groupbuy_product ADD COLUMN total_stock INT DEFAULT NULL CHECK (total_stock IS NULL OR total_stock >= 0) COMMENT '總庫存（NULL=不限）';
ALTER TABLE biz_groupbuy_product ADD COLUMN daily_stock INT DEFAULT NULL CHECK (daily_stock IS NULL OR daily_stock >= 0) COMMENT '每日庫存（NULL=不限）';
ALTER TABLE biz_groupbuy_product ADD COLUMN remaining_daily_stock INT DEFAULT NULL CHECK (remaining_daily_stock IS NULL OR remaining_daily_stock >= 0) COMMENT '剩餘每日庫存（NULL=不限）';
ALTER TABLE biz_groupbuy_product ADD COLUMN cost_price DECIMAL(10,2) DEFAULT NULL CHECK (cost_price IS NULL OR cost_price >= 0) COMMENT '供貨成本價(MOP)，金額禁用 float';
ALTER TABLE biz_groupbuy_product ADD COLUMN points_config VARCHAR(255) DEFAULT NULL COMMENT '積分抵扣配置';
ALTER TABLE biz_groupbuy_product ADD COLUMN commission_config VARCHAR(255) DEFAULT NULL COMMENT '商品傭金配置';
ALTER TABLE biz_groupbuy_product ADD COLUMN user_sellable TINYINT NOT NULL DEFAULT 1 CHECK (user_sellable IN (0, 1)) COMMENT '用戶側可賣狀態: 1=可購買 0=不可購買';
ALTER TABLE biz_groupbuy_product ADD COLUMN sale_status VARCHAR(20) NOT NULL DEFAULT 'on' CHECK (sale_status IN ('not_started', 'on', 'off')) COMMENT '銷售狀態: not_started=未開售 on=銷售中 off=已停售';

-- 归属列改可空：新商品在绑定可售门店前允许无集团/品牌/类目（Java 迁移按 IS_NULLABLE 幂等判断）
ALTER TABLE biz_groupbuy_product MODIFY COLUMN group_code VARCHAR(64) NULL COMMENT '归属集团编码（可售门店绑定后由门店主数据反推；未绑定为 NULL）';
ALTER TABLE biz_groupbuy_product MODIFY COLUMN group_name VARCHAR(128) NULL COMMENT '归属集团名称快照（服务端从集团主数据覆盖）';
ALTER TABLE biz_groupbuy_product MODIFY COLUMN brand VARCHAR(32) NULL COMMENT '品牌: flashBee/mFood/flashBee,mFood（可售门店绑定后由门店品牌反推，逗号分隔）';
ALTER TABLE biz_groupbuy_product MODIFY COLUMN category_code VARCHAR(32) NULL COMMENT '商品分类编码（未配置为 NULL）';

-- 商品图片列扩容：emoji 16 字符 → URL 255 字符
ALTER TABLE biz_groupbuy_product MODIFY COLUMN image VARCHAR(255) DEFAULT NULL COMMENT '商品图片（URL 或 emoji）';

-- 可售门店绑定表（商品管理操作列「适用门店」弹窗维护；同批绑定门店必须同属一个商户集团）
CREATE TABLE IF NOT EXISTS biz_groupbuy_product_store (
  id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主鍵',
  product_id BIGINT NOT NULL COMMENT '商品主鍵（biz_groupbuy_product.id）',
  store_id BIGINT NOT NULL COMMENT '門店主鍵（biz_store.id）',
  created_by VARCHAR(64) DEFAULT NULL COMMENT '創建人',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '創建時間',
  UNIQUE KEY uk_groupbuy_product_store (product_id, store_id),
  KEY idx_groupbuy_product_store_store (store_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='團購商品可售門店綁定';

-- 商品ID发号规则种子（只刷规则元数据，不动 sys_biz_seq 流水水位）
INSERT INTO sys_biz_seq_rule (rule_key, rule_name, biz_menu, prefix, date_format, seq_length, seq_start, status, remark)
VALUES ('groupbuy_product', '團購商品ID', '到店業務(團購)-商品管理', 'TG', 'YYYYMMDD', 8, 1, 1,
        '{prefix} + YYYYMMDD + {n}位自增序號（服务端发号，不可手填）')
ON DUPLICATE KEY UPDATE rule_name = VALUES(rule_name), biz_menu = VALUES(biz_menu),
        prefix = VALUES(prefix), date_format = VALUES(date_format),
        seq_length = VALUES(seq_length), seq_start = VALUES(seq_start),
        remark = VALUES(remark), status = VALUES(status);

-- 后置确认：列、表、规则就绪
SELECT column_name, is_nullable, column_type FROM information_schema.columns
WHERE table_schema = DATABASE() AND table_name = 'biz_groupbuy_product'
  AND column_name IN ('product_type', 'sale_start_date', 'sale_end_date', 'spec_count', 'total_stock',
                      'daily_stock', 'remaining_daily_stock', 'cost_price', 'points_config',
                      'commission_config', 'user_sellable', 'sale_status', 'group_code', 'group_name', 'brand', 'category_code', 'image');

SELECT COUNT(*) AS store_table_exists FROM information_schema.tables
WHERE table_schema = DATABASE() AND table_name = 'biz_groupbuy_product_store';

SELECT rule_key, prefix, date_format, seq_length, seq_start, status FROM sys_biz_seq_rule
WHERE rule_key = 'groupbuy_product';
