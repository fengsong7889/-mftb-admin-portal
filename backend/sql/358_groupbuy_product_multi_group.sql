# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 358: 团购商品可售门店跨集团——group_code/group_name 改逗号多值快照并扩容
-- ---------------------------------------------------------------------------
-- 背景：商品管理「適用門店」弹窗允许同时勾选多个集团的门店（用户 2026-12-02 裁定，
--       撤销 355 落地时的同集团限制）。集团归属快照与 brand 同口径改为逗号分隔多值。
--
-- 记账：AdPromotionDataInitializer 的 runVerified("adpromo:groupbuy_product_multi_group:v1",
--       ensureGroupbuyProductMultiGroup, verifyGroupbuyProductMultiGroup)；本脚本为一次性参考文档。
--
-- 配套代码口径（缺一即静默漏判）：
--   1. GroupbuyProductAdminServiceImpl.updateStores：多集团反推 group_code/group_name 并集；
--   2. GroupbuyCatalogServiceImpl.products：集团过滤改 FIND_IN_SET({0}, group_code)；
--   3. GroupbuyCatalogServiceImpl.requireOwned：集团改包含匹配（逗号拆分）。
-- ---------------------------------------------------------------------------

ALTER TABLE `biz_groupbuy_product` MODIFY COLUMN `group_code` VARCHAR(255) NULL
  COMMENT '归属集团编码（可售门店反推，多集团逗号分隔；未绑定为 NULL）';

ALTER TABLE `biz_groupbuy_product` MODIFY COLUMN `group_name` VARCHAR(512) NULL
  COMMENT '归属集团名称快照（多集团逗号分隔，服务端从集团主数据覆盖）';

-- 后置确认：两列宽度应分别 >= 255 / 512
SELECT `column_name`, `character_maximum_length`, `is_nullable`
FROM `information_schema`.`columns`
WHERE `table_schema` = DATABASE() AND `table_name` = 'biz_groupbuy_product'
  AND `column_name` IN ('group_code', 'group_name');

-- 回滚（代码回滚不会撤销已记账迁移；扩宽为附加对象，可不回改——回改窄会截断多集团数据，禁止）：
--   生产环境禁止删除 sys_schema_version / sys_schema_migration_log 中的迁移记账。
