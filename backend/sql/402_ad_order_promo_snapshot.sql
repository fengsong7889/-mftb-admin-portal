-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件，完整许可见仓库根目录 LICENSE。
-- 402：订单推广效果共享快照；Java AdOrderPromoSchema 负责幂等建表与校验。
CREATE TABLE IF NOT EXISTS biz_ad_order_promo_snapshot (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT NOT NULL,
  source VARCHAR(8) NOT NULL,
  schema_version INT NOT NULL DEFAULT 1,
  data_version BIGINT NOT NULL DEFAULT 1,
  generator_version VARCHAR(32) NULL,
  eligibility_key VARCHAR(64) NOT NULL,
  payload JSON NOT NULL,
  generated_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  UNIQUE KEY uk_ad_promo_order (order_id),
  CONSTRAINT fk_ad_promo_order FOREIGN KEY (order_id) REFERENCES biz_ad_order(id),
  CONSTRAINT ck_ad_promo_source CHECK (source IN ('MOCK', 'REAL')),
  CONSTRAINT ck_ad_promo_version CHECK (schema_version > 0 AND data_version > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='订单推广效果共享快照（不参与资金计算）';
