# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 平台端「广告代投」→「广告投放」参考脚本（414 的后续批次）。
-- 运行时真值：DataInitializer#renameAdSalesMenuV2，版本键 ads:ad-sales-menu-rename-v2。
-- 只接管 414 写入的默认名；运营在菜单配置中自定义的名称不覆盖。
-- menu_key=ad-sales、/ad-sales 路由、角色/部门授权、API 均不变，故无需清理关联表。

START TRANSACTION;

UPDATE sys_menu
SET name = '廣告投放', name_en = 'Ad Placement', updated_by = 'system'
WHERE menu_key = 'ad-sales' AND deleted = 0 AND name = '廣告代投';

-- 上一批只改过 zh-TW，name_en 仍可能是 Ad Sales/空，这里补齐（不动运营自定义的英文名）。
UPDATE sys_menu
SET name_en = 'Ad Placement', updated_by = 'system'
WHERE menu_key = 'ad-sales' AND deleted = 0 AND name = '廣告投放'
  AND (name_en IS NULL OR name_en = '' OR name_en = 'Ad Sales');

UPDATE sys_translation
SET field_name = '廣告投放',
    translations_json = JSON_SET(translations_json, '$."zh-TW"', '廣告投放', '$."en"', 'Ad Placement'),
    updated_by = 'system'
WHERE field_key = 'menu.ad-sales' AND deleted = 0;

-- 简中/日/韩/俄旧值删除，交给启动期 zh-CN 回填与自动机翻按新名重新补齐。
UPDATE sys_translation
SET translations_json = JSON_REMOVE(
        JSON_REMOVE(JSON_REMOVE(JSON_REMOVE(translations_json, '$."zh-CN"'), '$."ja"'), '$."ko"'), '$."ru"'),
    updated_by = 'system'
WHERE field_key = 'menu.ad-sales' AND deleted = 0;

COMMIT;

-- 回滚（仅当未被后续改名覆盖时有效）：
-- UPDATE sys_menu SET name = '廣告代投', updated_by = 'system'
--   WHERE menu_key = 'ad-sales' AND deleted = 0 AND name = '廣告投放';
-- UPDATE sys_translation SET field_name = '廣告代投',
--     translations_json = JSON_SET(translations_json, '$."zh-TW"', '廣告代投'), updated_by = 'system'
--   WHERE field_key = 'menu.ad-sales' AND deleted = 0;
