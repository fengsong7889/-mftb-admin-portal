-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 382: 商家中台批次3 團購到店「門店管理域」建表（門店分類 / 自定義商圈 / 服務設施 / 退款原因 + 门店扩展列）
-- 实际执行由 BizDataInitializer#createGroupbuyStoreTables 幂等完成
-- （读 classpath 本脚本执行 CREATE TABLE，ALTER 列走 addStoreColumnIfAbsent），本脚本仅为一次性参考文档；生产禁止 DROP，仅 ADD/CREATE。

-- 團購門店分類（主管級設置）：三级树，与外卖的「門店營業品類」是两套字典——
-- 外卖按菜系分类给消费者筛选，团购按到店业态（美食/休闲娱乐/美體綜合…）分类，源系统即各自独立维护。
CREATE TABLE IF NOT EXISTS biz_groupbuy_store_category (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  parent_id BIGINT NULL COMMENT '父分类ID（顶级为 NULL）',
  level TINYINT NOT NULL DEFAULT 1 COMMENT '层级：1/2/3（源系统限制三级）',
  name_zh VARCHAR(64) NOT NULL COMMENT '分类名称（中文）',
  name_en VARCHAR(64) NULL COMMENT '分类名称（英文）',
  map_icon VARCHAR(64) NULL COMMENT '地图模式 Icon（营业态）',
  map_rest_icon VARCHAR(64) NULL COMMENT '地图模式 Icon（休息态）',
  sort_order INT NOT NULL DEFAULT 0 COMMENT '排序值',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=显示 2=隐藏',
  updated_by VARCHAR(64) NULL COMMENT '更新人',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  UNIQUE KEY uk_gb_category_parent_name (parent_id, name_zh),
  KEY idx_gb_category_status_sort (status, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='團購門店分類（主管級設置）';

-- 自定義商圈：平台运营自建的门店归属商圈（源系统另有「行政商圈」= 平台既有 biz_store.region，两者并存不合并）。
-- 与外賣的「業務商圈」区别：外賣只有业务商圈一列，团购同时展示行政商圈与自定义商圈，故自定义部分必须独立成表。
CREATE TABLE IF NOT EXISTS biz_groupbuy_district (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  city VARCHAR(64) NOT NULL COMMENT '城市名稱',
  name_zh VARCHAR(64) NOT NULL COMMENT '商圈名稱（中文）',
  name_en VARCHAR(64) NULL COMMENT '商圈名稱（英文）',
  floors VARCHAR(255) NULL COMMENT '樓層配置（逗号分隔，如 B1,F1,F2）',
  map_range TEXT NULL COMMENT '查看地圖範圍（JSON：中心点 + 半径/多边形顶点）',
  sort_order INT NOT NULL DEFAULT 0 COMMENT '排序值',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=启用 2=停用',
  updated_by VARCHAR(64) NULL COMMENT '更新人',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  UNIQUE KEY uk_gb_district_city_name (city, name_zh),
  KEY idx_gb_district_status_sort (status, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='團購自定義商圈字典';

-- 門店服務設施（Wi-Fi/停車場/包間…）：到店体验的配置项，门店多选绑定
CREATE TABLE IF NOT EXISTS biz_groupbuy_facility (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  name_zh VARCHAR(64) NOT NULL COMMENT '設施名稱（中文）',
  name_en VARCHAR(64) NULL COMMENT '設施名稱（英文）',
  icon VARCHAR(64) NULL COMMENT '圖標',
  sort_order INT NOT NULL DEFAULT 0 COMMENT '排序',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=启用 2=停用',
  updated_by VARCHAR(64) NULL COMMENT '更新人',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  UNIQUE KEY uk_gb_facility_name (name_zh),
  KEY idx_gb_facility_status_sort (status, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='門店服務設施字典';

-- 團購退款原因：与外卖「退款理由」不同构（外卖带责任归属/退款类型/到账方式，团购只用品类维度），
-- 刻意分表而不是给外卖表加列：两张表的必填校验与消费方完全不同，合并只会让两侧都得判空。
CREATE TABLE IF NOT EXISTS biz_groupbuy_refund_reason (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  name_zh VARCHAR(128) NOT NULL COMMENT '退款原因（中文）',
  name_en VARCHAR(128) NULL COMMENT '退款原因（英文）',
  category VARCHAR(64) NULL COMMENT '適用一級品類（可空=全品类）',
  sort_order INT NOT NULL DEFAULT 0 COMMENT '排序值',
  updated_by VARCHAR(64) NULL COMMENT '更新人',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  UNIQUE KEY uk_gb_refund_reason (name_zh),
  KEY idx_gb_refund_reason_category (category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='團購退款原因配置';

-- 门店扩展列：团购门店列表视图需要（業務商圈走既有 region=行政商圈，故此处只补自定义商圈与到店属性）
ALTER TABLE biz_store ADD COLUMN custom_district_id BIGINT NULL COMMENT '自定義商圈（关联 biz_groupbuy_district.id）';
ALTER TABLE biz_store ADD COLUMN groupbuy_category_id BIGINT NULL COMMENT '團購門店分類（关联 biz_groupbuy_store_category.id，与外賣 category 列并存）';
ALTER TABLE biz_store ADD COLUMN store_level TINYINT NOT NULL DEFAULT 1 COMMENT '門店等級：1~5（团购到店视图展示）';
ALTER TABLE biz_store ADD COLUMN facility_ids VARCHAR(255) NULL COMMENT '服務設施ID（逗号分隔，关联 biz_groupbuy_facility.id）';
ALTER TABLE biz_store ADD COLUMN package_expire_days INT NULL COMMENT '套餐默認有效期（天）';
