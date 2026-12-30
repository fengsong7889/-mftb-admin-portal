# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 規則中心「廣告銷售規則」→「廣告投放規則」参考脚本（随 420 的菜单定版名同步）。
-- 运行时真值：DataInitializer#renameRuleAdSalesMenu，版本键 core:rule-ad-sales-menu-rename-v1。
-- 只接管历史默认名；运营在「菜單配置」里自定义过的名称不覆盖。
-- rule-ad-sales key、/rule-center/ad-sales 路由、RuleConfigKeyRegistry 归属、
-- 角色/部门授权与 sys_config 规则 key 全部不变，因此不需要动关联表。

START TRANSACTION;

UPDATE sys_menu
SET name = '廣告投放規則', name_en = 'Ad Placement Rules', updated_by = 'system'
WHERE menu_key = 'rule-ad-sales' AND deleted = 0 AND name = '廣告銷售規則';

UPDATE sys_menu
SET name_en = 'Ad Placement Rules', updated_by = 'system'
WHERE menu_key = 'rule-ad-sales' AND deleted = 0 AND name = '廣告投放規則'
  AND (name_en IS NULL OR name_en = '' OR name_en = 'Ad Sales Rules');

UPDATE sys_translation
SET field_name = '廣告投放規則',
    translations_json = JSON_SET(translations_json, '$."zh-TW"', '廣告投放規則', '$."en"', 'Ad Placement Rules'),
    updated_by = 'system'
WHERE field_key = 'menu.rule-ad-sales' AND deleted = 0;

-- 简中/日/韩/俄旧值删除：zh-CN 由启动期回填，ja/ko/ru 交下一批机翻按新名重做。
UPDATE sys_translation
SET translations_json = JSON_REMOVE(
        JSON_REMOVE(JSON_REMOVE(JSON_REMOVE(translations_json, '$."zh-CN"'), '$."ja"'), '$."ko"'), '$."ru"'),
    updated_by = 'system'
WHERE field_key = 'menu.rule-ad-sales' AND deleted = 0;

COMMIT;

-- 回滚（仅当未被后续改名覆盖时有效）：
-- UPDATE sys_menu SET name = '廣告銷售規則', name_en = 'Ad Sales Rules', updated_by = 'system'
--   WHERE menu_key = 'rule-ad-sales' AND deleted = 0 AND name = '廣告投放規則';
-- UPDATE sys_translation SET field_name = '廣告銷售規則',
--     translations_json = JSON_SET(translations_json, '$."zh-TW"', '廣告銷售規則', '$."en"', 'Ad Sales Rules'),
--     updated_by = 'system'
--   WHERE field_key = 'menu.rule-ad-sales' AND deleted = 0;
