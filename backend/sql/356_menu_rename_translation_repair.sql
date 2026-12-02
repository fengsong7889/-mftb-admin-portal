# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 356: 菜单改名翻译补偿——sys_translation.menu.* 对齐 sys_menu 真源
-- ---------------------------------------------------------------------------
-- 背景：DataInitializer.renameMenuAndSyncTranslations 曾按裸 menuKey 查询 sys_translation
--       （field_key 真源是 CONCAT('menu.', menu_key)），查询永远 0 行，
--       迁移改过名的菜单在 zh-CN/en/ja/ko/ru 界面仍显示旧名（侧边栏取 bundle 的 menu.* 键）。
--
-- 记账：DataInitializer 的 versionTracker.applyOnce("core:menu-rename-translation-repair-v1",
--       repairMenuRenameTranslations, verifyMenuRenameTranslations)；本脚本为一次性参考文档，
--       幂等与后置校验由 Java 迁移负责。
--
-- 范围：仅对齐受该缺陷影响的四个菜单（本批 354 两个 + 历史 326/349 两个）；
--       其余历史菜单的 zh-TW 漂移属另一条治理线，不在本迁移内批量覆盖。
--
-- 语义：zh-TW/en 直接取 sys_menu.name/name_en；zh-CN/ja/ko/ru 旧值删除，
--       交给同一启动链的 zh-CN 回填与自动机翻重新补齐；留空串会让 i18next 停止回落。
-- ---------------------------------------------------------------------------

UPDATE `sys_translation` t
JOIN `sys_menu` m ON m.`menu_key` = 'group-purchase' AND m.`deleted` = 0
SET t.`field_name` = m.`name`,
    t.`translations_json` = JSON_REMOVE(
        JSON_SET(t.`translations_json`, '$."zh-TW"', m.`name`, '$.en', IFNULL(m.`name_en`, '')),
        '$."zh-CN"', '$.ja', '$.ko', '$.ru'),
    t.`updated_by` = 'system'
WHERE t.`field_key` = 'menu.group-purchase' AND t.`deleted` = 0;

UPDATE `sys_translation` t
JOIN `sys_menu` m ON m.`menu_key` = 'flash-sale-register' AND m.`deleted` = 0
SET t.`field_name` = m.`name`,
    t.`translations_json` = JSON_REMOVE(
        JSON_SET(t.`translations_json`, '$."zh-TW"', m.`name`, '$.en', IFNULL(m.`name_en`, '')),
        '$."zh-CN"', '$.ja', '$.ko', '$.ru'),
    t.`updated_by` = 'system'
WHERE t.`field_key` = 'menu.flash-sale-register' AND t.`deleted` = 0;

UPDATE `sys_translation` t
JOIN `sys_menu` m ON m.`menu_key` = 'promotion-word-library' AND m.`deleted` = 0
SET t.`field_name` = m.`name`,
    t.`translations_json` = JSON_REMOVE(
        JSON_SET(t.`translations_json`, '$."zh-TW"', m.`name`, '$.en', IFNULL(m.`name_en`, '')),
        '$."zh-CN"', '$.ja', '$.ko', '$.ru'),
    t.`updated_by` = 'system'
WHERE t.`field_key` = 'menu.promotion-word-library' AND t.`deleted` = 0;

UPDATE `sys_translation` t
JOIN `sys_menu` m ON m.`menu_key` = 'merchant-score-insight' AND m.`deleted` = 0
SET t.`field_name` = m.`name`,
    t.`translations_json` = JSON_REMOVE(
        JSON_SET(t.`translations_json`, '$."zh-TW"', m.`name`, '$.en', IFNULL(m.`name_en`, '')),
        '$."zh-CN"', '$.ja', '$.ko', '$.ru'),
    t.`updated_by` = 'system'
WHERE t.`field_key` = 'menu.merchant-score-insight' AND t.`deleted` = 0;

-- 后置确认：四个菜单的 zh-TW 译文应等于 sys_menu.name
SELECT m.`menu_key`, m.`name`,
       JSON_UNQUOTE(JSON_EXTRACT(t.`translations_json`, '$."zh-TW"')) AS tr_zh_tw
FROM `sys_menu` m
JOIN `sys_translation` t ON t.`field_key` = CONCAT('menu.', m.`menu_key`) AND t.`deleted` = 0
WHERE m.`deleted` = 0
  AND m.`menu_key` IN ('group-purchase', 'flash-sale-register', 'promotion-word-library', 'merchant-score-insight');

-- 回滚（代码回滚不会撤销已记账迁移；本迁移只把译文行对齐真源，回滚即恢复旧译文值）：
--   将上述四行 sys_translation 的 translations_json 恢复为迁移前快照即可；
--   生产环境禁止删除 sys_schema_version / sys_schema_migration_log 中的迁移记账。
