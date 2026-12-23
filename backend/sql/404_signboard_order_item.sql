-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
-- 404：补齐金字招牌订单明细表（含场景）。运行时由 AdSignboardOrderSchema 幂等建表/补列并验证。
-- 仅参考，不手工改生产库；存量表缺 scenario 时由迁移先检查 INFORMATION_SCHEMA 再补列。
CREATE TABLE IF NOT EXISTS biz_ad_order_item_signboard (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT NOT NULL,
  order_no VARCHAR(64) NOT NULL,
  biz_date DATE NOT NULL,
  label_type VARCHAR(32) NOT NULL,
  scenario VARCHAR(32) DEFAULT NULL COMMENT '场景：all_macau/all_macau_category/district/district_category，统计类为空',
  original_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  sale_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  refund_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  delivery_status TINYINT NOT NULL DEFAULT 1,
  deleted TINYINT DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_ad_item_signboard_order (order_id),
  KEY idx_ad_item_signboard_cell (biz_date, label_type),
  KEY idx_ad_item_signboard_status (delivery_status),
  CONSTRAINT fk_ad_item_signboard_order FOREIGN KEY (order_id) REFERENCES biz_ad_order(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='金字招牌订单明细表（标签x日期，金额MOP）';
