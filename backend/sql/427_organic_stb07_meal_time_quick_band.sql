# Copyright (c) 2027 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 427: STB_07「出餐時長」新增「快速出餐固定加分」第二档
-- ---------------------------------------------------------------------------
-- 业务口径：商家在店端开启自动校正后，主档既有固定加分不变（prerequisites + score 两列，
-- 由 organic:stb07-meal-time-v1 已收敛）；本次追加一档叠加规则——「出餐時間 ≤ maxMinutes 分鐘 → +score 分」，
-- 未配置则不加分、不累加；主档与快速档互相独立，任一档不满足前提另一档正常计分。
-- 前端要点：
--   1) src/pages/Recommend/organicTrafficConfig.ts DEFAULT_ORGANIC_SCORE_RULES.STB_07 加默认 mealTimeQuickBand {15,20}；
--      新增 MealTimeQuickBand 类型 + DEFAULT_MEAL_TIME_QUICK_BAND + isMealTimeQuickBandEnabled 判定；
--   2) OrganicTrafficScoreConfig.tsx STB_07 只读卡片新增第 2 行 ScoreRow（未配置显示"未配置"灰态），
--      内联编辑面板新增第二行两列 InputNumber + "停用本檔" link（同时清空 maxMinutes/score）；
--   3) 校验：主档 score 必填；快速档 maxMinutes/score 必须同时有值或同时留空；上限分别 180/500；
--   4) 商家 APP / PC 权重分明细通过 merchantApp.rules.STB_07.description i18n 展示新档说明。
-- 本迁移负责数据侧：先 ensure 列存在，再对 IS NULL 的行预填默认 {15,20}，运营已改过的值不顶。
-- executionType=JAVA 的 scriptFiles 不参与 classpath 校验，本文件仅作参考文档；
-- 幂等性与后置校验由 organic:stb07-meal-time-quick-band-v1（OrganicScoreDataInitializer Step 32）保证。
-- ---------------------------------------------------------------------------
ALTER TABLE `biz_organic_score_rule`
    ADD COLUMN `meal_time_quick_band` TEXT DEFAULT NULL
    COMMENT '出餐時長快速出餐固定加分第二檔 JSON（{maxMinutes,score}，僅 STB_07）';

UPDATE `biz_organic_score_rule`
SET `meal_time_quick_band` = '{"maxMinutes":15,"score":20}',
    `updated_by` = 'system'
WHERE `rule_code` = 'STB_07'
  AND `deleted` = 0
  AND `meal_time_quick_band` IS NULL;

-- 回滚（仅代码回退即可，新列 DEFAULT NULL 不影响现有行、不阻塞旧口径计分链路）：
--   -- 若必须彻底清列（一般不建议，会断历史）：
--   -- ALTER TABLE `biz_organic_score_rule` DROP COLUMN `meal_time_quick_band`;
--   -- 若要让下次启动重新执行本迁移：
--   -- DELETE FROM sys_schema_migration_log WHERE version_key = 'organic:stb07-meal-time-quick-band-v1';
--   -- DELETE FROM sys_schema_version WHERE version_key = 'organic:stb07-meal-time-quick-band-v1';
