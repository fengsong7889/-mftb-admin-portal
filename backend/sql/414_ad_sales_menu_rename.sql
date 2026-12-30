# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 平台端「广告销售」→「广告代投」参考脚本。
-- 运行时真值：DataInitializer#renameAdSalesMenu，版本键 ads:ad-sales-menu-rename-v1。
-- 只接管历史默认名；运营在菜单配置中自定义的名称不覆盖。

START TRANSACTION;

UPDATE sys_menu
SET name = '廣告代投', name_en = 'Ad Placement', updated_by = 'system'
WHERE menu_key = 'ad-sales' AND deleted = 0 AND name = '廣告銷售';

UPDATE sys_menu
SET name_en = 'Ad Placement', updated_by = 'system'
WHERE menu_key = 'ad-sales' AND deleted = 0 AND name = '廣告代投'
  AND (name_en IS NULL OR name_en = '' OR name_en = 'Ad Sales');

UPDATE sys_translation
SET field_name = '廣告代投',
    translations_json = JSON_SET(translations_json, '$."zh-TW"', '廣告代投', '$."en"', 'Ad Placement'),
    updated_by = 'system'
WHERE field_key = 'menu.ad-sales' AND deleted = 0;

UPDATE sys_translation
SET translations_json = JSON_REMOVE(
        JSON_REMOVE(JSON_REMOVE(JSON_REMOVE(translations_json, '$."zh-CN"'), '$."ja"'), '$."ko"'), '$."ru"'),
    updated_by = 'system'
WHERE field_key = 'menu.ad-sales' AND deleted = 0;

COMMIT;
