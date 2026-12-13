-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 379: 商家中台批次2 外卖到家 商品域建表（品类树 / 标签 / 参数 / 商品）+ 门店营业状态列
-- 实际执行由 BizDataInitializer#createDeliveryCatalogTables 幂等完成（先查 INFORMATION_SCHEMA 再 CREATE/ALTER），
-- 本脚本仅为一次性参考文档；生产禁止 DROP，仅 ADD/CREATE。

-- 门店运营状态：源系统外卖/团购门店列表都有「門店狀態 / 營業狀態」两列，
-- 二者语义不同：store_status 是门店是否仍在合作（关店=终止合作），business_status 是当天是否在营业。
ALTER TABLE biz_store ADD COLUMN store_status TINYINT NOT NULL DEFAULT 1 COMMENT '门店状态：1=正常 2=已关闭';
ALTER TABLE biz_store ADD COLUMN business_status TINYINT NOT NULL DEFAULT 1 COMMENT '营业状态：1=营业中 2=休息中';

-- 分类树：商品平台分类（scope=1）与门店营业品类（scope=2）列结构、层级、操作集完全一致，
-- 因此合表存储并以 scope 分流；引用方（商品/门店）绑定时必须按 scope 校验，避免跨域引用。
-- channel 区分到家域内两条频道（1=美食外送 2=超市百货），超市业务复用同一张树而不是再建一套。
CREATE TABLE IF NOT EXISTS biz_delivery_category (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  scope TINYINT NOT NULL DEFAULT 1 COMMENT '分类域：1=商品平台分类 2=门店营业品类',
  channel TINYINT NOT NULL DEFAULT 1 COMMENT '所属频道：1=美食外送 2=超市百货',
  parent_id BIGINT NULL COMMENT '父级ID（NULL=一级）',
  level TINYINT NOT NULL DEFAULT 1 COMMENT '层级：1/2/3',
  name VARCHAR(64) NOT NULL COMMENT '分类名称',
  name_en VARCHAR(64) NULL COMMENT '英文名称',
  icon VARCHAR(255) NULL COMMENT '分类图标（URL 或图标名）',
  sort_order INT NOT NULL DEFAULT 0 COMMENT '排序值',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=显示 2=隐藏',
  updated_by VARCHAR(64) NULL COMMENT '更新人',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  KEY idx_category_scope_parent (scope, channel, parent_id),
  KEY idx_category_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='外卖到家分类树（商品平台分类/门店营业品类）';

-- 商品标签：字典表，商品通过 biz_delivery_product.tag_ids 以 CSV 引用（与 biz_store.brand 同风格）
CREATE TABLE IF NOT EXISTS biz_delivery_tag (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  name_zh VARCHAR(64) NOT NULL COMMENT '中文标签名称',
  name_en VARCHAR(64) NULL COMMENT '英文标签名称',
  border_color VARCHAR(16) NULL COMMENT '边框颜色',
  text_color VARCHAR(16) NULL COMMENT '文字颜色',
  sort_order INT NOT NULL DEFAULT 0 COMMENT '排序值',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=启用 2=停用',
  updated_by VARCHAR(64) NULL COMMENT '更新人',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  UNIQUE KEY uk_delivery_tag_name (name_zh),
  KEY idx_delivery_tag_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='外卖商品标签';

-- 商品参数：平台侧字典（候选值 + 输入控制 + 搜索控制），JSON 一律 TEXT 存储（与 sys_role.permissions 同风格）
CREATE TABLE IF NOT EXISTS biz_delivery_param (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  name VARCHAR(64) NOT NULL COMMENT '参数名称',
  options TEXT NULL COMMENT '候选值 JSON 数组',
  sort_order INT NOT NULL DEFAULT 0 COMMENT '排序',
  required TINYINT NOT NULL DEFAULT 0 COMMENT '输入控制（必填）：1=是 0=否',
  searchable TINYINT NOT NULL DEFAULT 0 COMMENT '搜索控制（可搜索）：1=是 0=否',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=启用 2=停用',
  updated_by VARCHAR(64) NULL COMMENT '更新人',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  UNIQUE KEY uk_delivery_param_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='外卖商品参数';

-- 外卖/超市商品：门店级 SKU（一条 = 某门店的一个菜品/一个可售品），
-- 与团购「商品池（可多集团多门店绑定）」模型不对称，故分表；channel 区分到家域两条频道。
CREATE TABLE IF NOT EXISTS biz_delivery_product (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  store_id BIGINT NOT NULL COMMENT '门店主键（关联 biz_store.id）',
  group_id BIGINT NOT NULL COMMENT '集团主键（关联 biz_merchant_group.id）',
  channel TINYINT NOT NULL DEFAULT 1 COMMENT '业务频道：1=美食外送 2=超市百货（超市业务复用本表）',
  product_name VARCHAR(128) NOT NULL COMMENT '商品名称',
  product_name_en VARCHAR(128) NULL COMMENT '商品英文名称',
  product_type TINYINT NOT NULL DEFAULT 1 COMMENT '商品类型：1=单品 2=组合',
  category_id BIGINT NULL COMMENT '平台分类（biz_delivery_category.id，scope=1）',
  price DECIMAL(10,2) NOT NULL DEFAULT 0.00 COMMENT '售价（金额禁 float）',
  meal_fee DECIMAL(10,2) NOT NULL DEFAULT 0.00 COMMENT '餐盒费',
  stock INT NOT NULL DEFAULT 0 COMMENT '库存',
  shelf_status TINYINT NOT NULL DEFAULT 1 COMMENT '上下架：1=上架 2=下架',
  shelf_mode TINYINT NOT NULL DEFAULT 1 COMMENT '上下架方式：1=手动 2=自动',
  audit_status TINYINT NOT NULL DEFAULT 1 COMMENT '审核状态：1=待审核 2=审核通过 3=审核驳回',
  sale_start_time TIME NULL COMMENT '销售开始时间',
  sale_end_time TIME NULL COMMENT '销售结束时间',
  tag_ids VARCHAR(255) NULL COMMENT '标签ID集合（CSV）',
  specs TEXT NULL COMMENT '规格/属性 JSON 数组 [{kind,name,values[]}]',
  updated_by VARCHAR(64) NULL COMMENT '更新人',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  KEY idx_delivery_product_store (store_id),
  KEY idx_delivery_product_group (group_id),
  KEY idx_delivery_product_channel (channel, shelf_status),
  KEY idx_delivery_product_category (category_id),
  KEY idx_delivery_product_shelf (shelf_status, audit_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='外卖到家商品（门店级 SKU）';
