-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 383: 商家中台批次3 團購到店「商品管理域」建表与扩列（商品標籤 / 積分抵扣模板 + 商品与类目补列）
-- 实际执行由 BizDataInitializer#createGroupbuyProductTables 幂等完成
-- （CREATE TABLE 读本脚本执行，加列走 addColumnIfAbsent 守卫），本脚本仅为一次性参考文档；生产禁止 DROP，仅 ADD/CREATE。

-- 商品池不新建表：biz_groupbuy_product / biz_groupbuy_category 已被廣告推薦系統（團購秒殺报名、
-- 店铺随心推商品目录）在用，且字段与采集档案「到店業務-商品列表」高度重合
-- （原價/供貨成本價/銷售價/總庫存/每日庫存/剩餘庫存/用户側可售狀態/銷售狀態/銷售日期/規格標識/所屬集團）。
-- 再造一张团购商品表会让同一个套餐在两个系统里价格与库存各说各话，故只补团购侧缺的两列。

-- 商品標籤：与外卖 biz_delivery_tag 刻意分表——源系统两条业务各自维护自己的标签列表，
-- 共用会让团购建的标签出现在外卖选标下拉里，反而是污染。
CREATE TABLE IF NOT EXISTS biz_groupbuy_tag (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  name_zh VARCHAR(64) NOT NULL COMMENT '標籤名稱（中文）',
  name_en VARCHAR(64) NULL COMMENT '標籤名稱（英文）',
  bg_color VARCHAR(16) NULL COMMENT '背景顏色（hex）',
  text_color VARCHAR(16) NULL COMMENT '文字顏色（hex）',
  sort_order INT NOT NULL DEFAULT 0 COMMENT '排序值',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=启用 2=停用',
  updated_by VARCHAR(64) NULL COMMENT '更新人',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  UNIQUE KEY uk_gb_tag_name (name_zh),
  KEY idx_gb_tag_status_sort (status, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='團購商品標籤字典';

-- 積分抵扣模板：源系统「每份積分抵扣比例 + 每份補貼上限(MOP)」的可复用配置，商品挂模板而非各填一份。
-- 模板改数值时已挂商品自动跟随（存 template_id 外键，不复制数值），这正是建模板而非给商品加两列的理由。
CREATE TABLE IF NOT EXISTS biz_groupbuy_points_template (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  template_name VARCHAR(64) NOT NULL COMMENT '模板名稱',
  deduct_ratio DECIMAL(5,2) NOT NULL COMMENT '每份積分抵扣比例（百分比，如 30.00 表示可抵扣 30%）',
  subsidy_cap DECIMAL(10,2) NOT NULL COMMENT '每份補貼上限（MOP）',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=启用 2=停用',
  updated_by VARCHAR(64) NULL COMMENT '更新人',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  UNIQUE KEY uk_gb_points_template_name (template_name),
  KEY idx_gb_points_template_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='團購積分抵扣模板';

-- 商品补列：標籤多选 + 積分模板绑定
ALTER TABLE biz_groupbuy_product ADD COLUMN tag_ids VARCHAR(255) NULL COMMENT '商品標籤ID（逗号分隔，关联 biz_groupbuy_tag.id）';
ALTER TABLE biz_groupbuy_product ADD COLUMN points_template_id BIGINT NULL COMMENT '積分抵扣模板（关联 biz_groupbuy_points_template.id）';

-- 类目补列：采集档案「商品分类」有 分類圖片（中文）/（英文）两列，即同一类目按语言各配一张图
ALTER TABLE biz_groupbuy_category ADD COLUMN image_zh VARCHAR(255) NULL COMMENT '分類圖片（中文）';
ALTER TABLE biz_groupbuy_category ADD COLUMN image_en VARCHAR(255) NULL COMMENT '分類圖片（英文）';
