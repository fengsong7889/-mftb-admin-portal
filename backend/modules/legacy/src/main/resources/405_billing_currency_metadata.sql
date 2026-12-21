-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
-- 405: 国家/地区与币种元数据；缺失才补种，不覆盖管理员配置。
CREATE TABLE IF NOT EXISTS sys_currency (
  currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name_zh VARCHAR(64) NOT NULL,
  name_en VARCHAR(64) NOT NULL,
  symbol VARCHAR(16) NOT NULL,
  minor_unit TINYINT UNSIGNED NOT NULL,
  enabled TINYINT NOT NULL DEFAULT 1,
  version BIGINT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (currency_code),
  CONSTRAINT ck_currency_code CHECK (currency_code REGEXP '^[A-Z]{3}$'),
  CONSTRAINT ck_currency_precision CHECK (minor_unit BETWEEN 0 AND 3),
  CONSTRAINT ck_currency_activation CHECK (enabled = 0 OR minor_unit = 2),
  CONSTRAINT ck_currency_enabled CHECK (enabled IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS sys_billing_territory (
  territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  country_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name_zh VARCHAR(64) NOT NULL,
  name_en VARCHAR(64) NOT NULL,
  enabled TINYINT NOT NULL DEFAULT 1,
  version BIGINT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (territory_code),
  UNIQUE KEY uk_billing_territory_currency (territory_code,currency_code),
  CONSTRAINT fk_billing_territory_currency FOREIGN KEY (currency_code) REFERENCES sys_currency (currency_code),
  CONSTRAINT ck_billing_territory_code CHECK (territory_code REGEXP '^[A-Z]{2}$'),
  CONSTRAINT ck_billing_country_code CHECK (country_code REGEXP '^[A-Z]{2}$'),
  CONSTRAINT ck_billing_territory_enabled CHECK (enabled IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS biz_group_billing_market (
  group_id BIGINT NOT NULL,
  brand VARCHAR(64) NOT NULL,
  territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  enabled TINYINT NOT NULL DEFAULT 1,
  version BIGINT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (group_id,brand,territory_code),
  KEY idx_group_market_territory (territory_code,enabled),
  CONSTRAINT fk_group_market_group FOREIGN KEY (group_id) REFERENCES biz_merchant_group (id),
  CONSTRAINT fk_group_market_territory FOREIGN KEY (territory_code) REFERENCES sys_billing_territory (territory_code),
  CONSTRAINT ck_group_market_brand CHECK (CHAR_LENGTH(TRIM(brand)) > 0),
  CONSTRAINT ck_group_market_enabled CHECK (enabled IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS biz_billing_idempotency (
  principal_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  operation_type VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  business_no VARCHAR(64) NULL,
  status VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  response_json JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (principal_key,operation_type,request_key),
  KEY idx_billing_idempotency_business (business_no),
  CONSTRAINT fk_billing_idempotency_currency FOREIGN KEY (currency_code) REFERENCES sys_currency (currency_code),
  CONSTRAINT ck_billing_idempotency_status CHECK (status IN ('PROCESSING','SUCCEEDED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
INSERT INTO sys_currency (currency_code,name_zh,name_en,symbol,minor_unit)
  SELECT 'CNY','人民幣','Chinese Yuan','￥',2 WHERE NOT EXISTS (SELECT 1 FROM sys_currency WHERE currency_code='CNY');
INSERT INTO sys_currency (currency_code,name_zh,name_en,symbol,minor_unit)
  SELECT 'MOP','澳門幣','Macanese Pataca','MOP',2 WHERE NOT EXISTS (SELECT 1 FROM sys_currency WHERE currency_code='MOP');
INSERT INTO sys_currency (currency_code,name_zh,name_en,symbol,minor_unit)
  SELECT 'USD','美元','US Dollar','$',2 WHERE NOT EXISTS (SELECT 1 FROM sys_currency WHERE currency_code='USD');
INSERT INTO sys_billing_territory (territory_code,country_code,currency_code,name_zh,name_en)
  SELECT 'CN','CN','CNY','中國（大陸）','China (Mainland)' WHERE NOT EXISTS (SELECT 1 FROM sys_billing_territory WHERE territory_code='CN');
INSERT INTO sys_billing_territory (territory_code,country_code,currency_code,name_zh,name_en)
  SELECT 'MO','CN','MOP','中國-澳門','China - Macao' WHERE NOT EXISTS (SELECT 1 FROM sys_billing_territory WHERE territory_code='MO');
INSERT INTO sys_billing_territory (territory_code,country_code,currency_code,name_zh,name_en)
  SELECT 'US','US','USD','美國','United States' WHERE NOT EXISTS (SELECT 1 FROM sys_billing_territory WHERE territory_code='US');
INSERT INTO sys_config (config_key,config_value,description)
  SELECT 'commerce.default_territory','MO','廣告與資金默認交易地區' WHERE NOT EXISTS (SELECT 1 FROM sys_config WHERE config_key='commerce.default_territory');
INSERT INTO sys_config (config_key,config_value,description)
  SELECT 'commerce.money_mode','legacy_mop','legacy_mop → snapshot_only → multi_currency；禁止自動兌換' WHERE NOT EXISTS (SELECT 1 FROM sys_config WHERE config_key='commerce.money_mode');
INSERT INTO sys_config (config_key,config_value,description)
  SELECT 'commerce.context_revision','1','交易配置共享修訂號；金融寫入與配置更新共同鎖定' WHERE NOT EXISTS (SELECT 1 FROM sys_config WHERE config_key='commerce.context_revision');
