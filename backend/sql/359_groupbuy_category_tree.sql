# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 359: 团购商品类目树真源——建表 + 从现存商品类目编码派生种子
-- ---------------------------------------------------------------------------
-- 背景：商品管理菜单的「商品類目」级联此前用一级/二级/三级占位预览；
--       系统内没有团购商品类目主数据，本迁移创建 biz_groupbuy_category（最多三级）
--       并从 biz_groupbuy_product 现存非空 category_code/name 去重派生顶层种子。
--       不虚构业务分类：种子只覆盖库里已被商品引用的类目；
--       类目维护界面（增删改）属下一批，当前新类目先走数据变更。
--
-- 记账：AdPromotionDataInitializer 的 runVerified("adpromo:groupbuy_category_tree:v1",
--       ensureGroupbuyCategoryTree, verifyGroupbuyCategoryTree)；
--       契约 groupbuy-category-tree 每次启动自愈建表。本脚本为一次性参考文档。
--
-- 配套代码口径：
--   1. GET /api/groupbuy/categories 返回启用类目（扁平，前端按 parentId 建树）；
--   2. 商品列表类目过滤由 GroupbuyProductAdminServiceImpl.expandCategorySubtree 按真源树展开子树，
--      选一级/二级时连带命中其下全部层级商品；根码不在树内回落单码，不静默清空。
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS biz_groupbuy_category (
  id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主鍵',
  category_code VARCHAR(64) NOT NULL COMMENT '類目編碼（商品 category_code 参照本碼）',
  category_name VARCHAR(128) NOT NULL COMMENT '類目名稱',
  parent_id BIGINT NOT NULL DEFAULT 0 COMMENT '父類目ID（0=頂層）',
  level TINYINT NOT NULL DEFAULT 1 COMMENT '層級，最多三級' CHECK (level IN (1, 2, 3)),
  sort_order INT NOT NULL DEFAULT 1 COMMENT '同層排序',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '1=啟用 0=停用' CHECK (status IN (0, 1)),
  remark VARCHAR(255) DEFAULT NULL COMMENT '備註',
  created_by VARCHAR(64) DEFAULT NULL COMMENT '創建人',
  updated_by VARCHAR(64) DEFAULT NULL COMMENT '更新人',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted TINYINT NOT NULL DEFAULT 0,
  UNIQUE KEY uk_groupbuy_category_code (category_code),
  KEY idx_groupbuy_category_parent (parent_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='團購商品類目樹（最多三級，商品管理級聯真源）';

-- 数据驱动种子：现存商品引用的类目编码派生顶层（INSERT IGNORE 幂等，不覆盖运营后续维护）
INSERT IGNORE INTO biz_groupbuy_category
  (category_code, category_name, parent_id, level, sort_order, status, created_by, updated_by)
SELECT DISTINCT p.category_code, p.category_name, 0, 1, 1, 1, '系统', '系统'
FROM biz_groupbuy_product p
WHERE p.deleted = 0 AND p.category_code IS NOT NULL AND p.category_name IS NOT NULL;

-- 后置确认：表就绪 + 引用完整性（孤儿类目编码数必须为 0）
SELECT COUNT(*) AS table_exists FROM information_schema.tables
WHERE table_schema = DATABASE() AND table_name = 'biz_groupbuy_category';

SELECT COUNT(*) AS orphan_category_refs FROM biz_groupbuy_product p
WHERE p.deleted = 0 AND p.category_code IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM biz_groupbuy_category c WHERE c.category_code = p.category_code AND c.deleted = 0);

SELECT category_code, category_name, level, status FROM biz_groupbuy_category WHERE deleted = 0 ORDER BY level, sort_order, id;

-- 回滚（代码回滚不会撤销已记账迁移；新表为附加对象，回滚只回代码不删表）：
--   生产环境禁止删除 sys_schema_version / sys_schema_migration_log 中的迁移记账。
