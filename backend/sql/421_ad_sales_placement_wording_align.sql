# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 「广告投放」定版名的库侧文案对齐（420 的后续批次）。
-- 运行时真值：
--   BizSeqRuleInitializer#renameAdOrderRuleBizMenu  版本键 seq:init-v25
--   DataInitializer#alignAdSalesPlacementTranslations 版本键 ads:ad-sales-placement-wording-v1
-- 只接管种子/默认文案写过的旧值；运营在「編號生成規則」「詞條管理」里自定义过的一律不覆盖。
-- ja/ko/ru 属机翻语言（前端静态镜像不含这三种语言），删除后界面按 fallbackLng 退回英文，
-- 下一批机翻按新名重做，与 sql/356、sql/357 的收敛口径一致。

START TRANSACTION;

-- 1) 編號生成規則「所屬菜單」归属文案（7 条 ad_order_* 規則）
UPDATE sys_biz_seq_rule
SET biz_menu = '廣告投放'
WHERE biz_menu = '廣告銷售';

-- 2) 广告购买页标题词条：删掉仍指向旧菜单名的机翻值
UPDATE sys_translation
SET translations_json = JSON_REMOVE(
        JSON_REMOVE(JSON_REMOVE(translations_json, '$.ja'), '$.ko'), '$.ru'),
    updated_by = 'system'
WHERE field_key = 'adSales.adSalesTitle' AND deleted = 0;

-- 3) 门户系统卡片说明词条：仅仍是旧默认文案时改写（该键不走语言包镜像）
UPDATE sys_translation
SET field_name = '廣告投放、商家推廣、推廣通與團購秒殺',
    translations_json = JSON_REMOVE(
        JSON_REMOVE(
            JSON_REMOVE(
                JSON_SET(translations_json,
                    '$."zh-TW"', '廣告投放、商家推廣、推廣通與團購秒殺',
                    '$.en', 'Ad placement, merchant promotion and group deals',
                    '$."zh-CN"', '广告投放、商家推广、推广通与团购秒杀'),
            '$.ja'), '$.ko'), '$.ru'),
    updated_by = 'system'
WHERE field_key = 'system.ads.description' AND deleted = 0
  AND JSON_UNQUOTE(JSON_EXTRACT(translations_json, '$."zh-TW"')) = '廣告銷售、商家推廣、推廣通與團購秒殺';

COMMIT;

-- 回滚（仅当未被后续修改覆盖时有效）：
-- UPDATE sys_biz_seq_rule SET biz_menu = '廣告銷售' WHERE biz_menu = '廣告投放';
-- 词条侧无法回滚旧机翻值（已删除），需重跑一次机翻批次按当时名称重新生成。
