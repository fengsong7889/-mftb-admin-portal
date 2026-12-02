# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 357: 菜单翻译全量对齐——sys_translation.menu.* 的 zh-TW/en 对齐 sys_menu 真源
-- ---------------------------------------------------------------------------
-- 背景：EAM/AI/RDM 等域历史改名（菜单配置页或各域迁移）均未同步翻译行，
--       实测开发库约 70 个菜单的 translations_json."zh-TW" 仍是旧名，
--       zh-CN/en/ja/ko/ru 界面（侧边栏取 bundle 的 menu.* 键）显示旧菜单名。
--       356 只补偿了走 renameMenuAndSyncTranslations 的 4 个菜单，本迁移收敛全量。
--
-- 记账：DataInitializer 的 versionTracker.applyOnce("core:menu-translation-full-align-v1",
--       alignAllMenuTranslations, verifyAllMenuTranslationsAligned)；
--       幂等与后置校验由 Java 迁移负责，本脚本为一次性参考文档。
--
-- 语义：zh-TW 取 sys_menu.name、en 取 sys_menu.name_en（菜单名真源在 sys_menu，
--       syncMenuNames 建row时即此口径）；zh-CN/ja/ko/ru 旧值删除，
--       交给同一启动链的 zh-CN 回填（ICU 繁简转换）与自动机翻重新补齐；留空串会让 i18next 停止回落。
--       已对齐的行不碰；运营在「菜单配置」改过名的，sys_menu.name 就是新真源，对齐即跟随。
-- ---------------------------------------------------------------------------

-- 漂移枚举（执行前后各跑一次对比数量）：
SELECT m.`menu_key`, m.`name` AS menu_name,
       JSON_UNQUOTE(JSON_EXTRACT(t.`translations_json`, '$."zh-TW"')) AS tr_zh_tw
FROM `sys_menu` m
JOIN `sys_translation` t ON t.`field_key` = CONCAT('menu.', m.`menu_key`) AND t.`deleted` = 0
WHERE m.`deleted` = 0
  AND JSON_UNQUOTE(JSON_EXTRACT(t.`translations_json`, '$."zh-TW"')) <> m.`name`;

-- 全量对齐（Java 迁移逐键改写 JSON，避开带连字符的 zh-TW 路径转义问题；此处为等价 SQL 参考）：
UPDATE `sys_translation` t
JOIN `sys_menu` m ON m.`menu_key` = SUBSTRING(t.`field_key`, 6) AND m.`deleted` = 0
SET t.`field_name` = m.`name`,
    t.`translations_json` = JSON_REMOVE(
        JSON_SET(t.`translations_json`, '$."zh-TW"', m.`name`, '$.en', IFNULL(m.`name_en`, '')),
        '$."zh-CN"', '$.ja', '$.ko', '$.ru'),
    t.`updated_by` = 'system'
WHERE t.`field_key` LIKE 'menu.%' AND t.`deleted` = 0
  AND (JSON_UNQUOTE(JSON_EXTRACT(t.`translations_json`, '$."zh-TW"')) <> m.`name`
       OR JSON_UNQUOTE(JSON_EXTRACT(t.`translations_json`, '$.en')) <> IFNULL(m.`name_en`, ''));

-- 后置确认：漂移数量必须为 0
SELECT COUNT(*) AS remaining_drift
FROM `sys_menu` m
JOIN `sys_translation` t ON t.`field_key` = CONCAT('menu.', m.`menu_key`) AND t.`deleted` = 0
WHERE m.`deleted` = 0
  AND JSON_UNQUOTE(JSON_EXTRACT(t.`translations_json`, '$."zh-TW"')) <> m.`name`;

-- 回滚（代码回滚不会撤销已记账迁移；本迁移只把译文行对齐真源，回滚即恢复迁移前快照）：
--   生产环境禁止删除 sys_schema_version / sys_schema_migration_log 中的迁移记账。
