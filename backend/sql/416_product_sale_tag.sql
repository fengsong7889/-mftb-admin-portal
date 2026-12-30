-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 416: 商品售卖标签「独立词库」建表（字典 biz_sale_tag + 赋值关系 biz_sale_tag_rel）
-- 实际执行由 SaleTagSchema 幂等完成（applyOnce + ContractSpec 每次启动自愈），本脚本仅为一次性参考文档；
-- 生产禁止 DROP，仅 ADD/CREATE。

-- 独立词库：与「瀑布流计分词库」prom_word_library、「门店身份标签」biz_store.store_group（独家/品牌/连锁/金牌，
-- 供 STB_04 自然流）刻意分离，命名与配置都区分开。按业务频道（1外卖/2超市/3团购）分片，
-- 每条业务线只看得到自己频道的词条，频道隔离由服务端在每个读路径强制过滤，不信任前端传值。
CREATE TABLE IF NOT EXISTS biz_sale_tag (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  biz_channel TINYINT NOT NULL COMMENT '业务频道：1=美食外卖 2=超市百货 3=团购到店',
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
  UNIQUE KEY uk_sale_tag_channel_name (biz_channel, name_zh),
  KEY idx_sale_tag_channel_status (biz_channel, status, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品售卖标签独立字典';

-- 商品↔售卖标签赋值：单商品每频道最多 10 个（服务端裁决），重复选择拒、频道不符拒、标签不存在/停用拒。
-- 用关系表而非 CSV：便于按 (biz_channel, product_id) 计数封顶、按 tag_id 反查引用计数（字典删除守卫）。
CREATE TABLE IF NOT EXISTS biz_sale_tag_rel (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  biz_channel TINYINT NOT NULL COMMENT '业务频道：1=美食外卖 2=超市百货 3=团购到店（决定商品来源表）',
  product_id BIGINT NOT NULL COMMENT '商品ID：频道1/2→biz_delivery_product.id，频道3→biz_groupbuy_product.id',
  tag_id BIGINT NOT NULL COMMENT '售卖标签ID（关联 biz_sale_tag.id）',
  sort_order INT NOT NULL DEFAULT 0 COMMENT '展示排序值',
  updated_by VARCHAR(64) NULL COMMENT '更新人',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  UNIQUE KEY uk_sale_tag_rel (biz_channel, product_id, tag_id),
  KEY idx_sale_tag_rel_product (biz_channel, product_id),
  KEY idx_sale_tag_rel_tag (tag_id),
  CONSTRAINT fk_sale_tag_rel_tag FOREIGN KEY (tag_id) REFERENCES biz_sale_tag (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品售卖标签赋值关系（单商品≤10，服务端裁决）';
