# Copyright (c) 2027 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 426: 店鋪維度計分項 STB_02「營業狀態」下架
-- ---------------------------------------------------------------------------
-- 業務決定取消「營業狀態」計分項：外賣到家 / 團購到店兩個入口同步下線。
-- 前端要點：
--   1) src/pages/Recommend/organicTrafficConfig.ts DEFAULT_ORGANIC_SCORE_RULES 已刪除 STB_02 行；
--   2) 同檔 RETIRED_ORGANIC_RULE_IDS 追加 'STB_02'，读取侧（OrganicTrafficScoreConfig / 商家权重分
--      PC / 商家 APP / TrafficSandbox / 瀑布流计分消费）由 isOrganicRuleVisible 统一过滤；
--   3) OrganicTrafficScoreConfig RULE_DISPLAY_CODES 顺势顶位：STB_03→02、STB_04→03…、STB_09→08，
--      保证「店铺维度」行号从 01 连续到 08 无空档；内部编码不动，避免存量草稿/历史行张冠李戴；
--   4) GroupBuyOrganicScoreConfig/catalog.ts SEEDS 删除 GB_STB_04；index.tsx RULE_DISPLAY_CODES
--      同步顶位 GB_STB_05 显示编号 GB_STB_03 → GB_STB_02。
-- 本迁移把口径收敛到数据侧：逻辑删除而非物理删除，与应用自身 deleteRule 的 @TableLogic 语义一致，
-- 保留历史便於對賬與回滾；號位不回收，历史订单与快照仍按该编码追溯。
-- 冪等性與後置校驗由 Java 遷移 organic:retire-stb02-v1（OrganicScoreDataInitializer Step 31）保證，
-- 本文件僅作參考文檔；executionType=JAVA 的 scriptFiles 不参与 classpath 校验。
-- ---------------------------------------------------------------------------
UPDATE `biz_organic_score_rule`
SET `deleted` = 1, `updated_by` = 'system'
WHERE `deleted` = 0 AND `rule_code` = 'STB_02';

-- 回滚（僅在需要恢復該計分項時手工執行；同時必須做兩件事，缺一仍会被前端过滤掉）：
--   1) UPDATE `biz_organic_score_rule` SET `deleted` = 0, `updated_by` = 'system'
--      WHERE `rule_code` = 'STB_02' AND `deleted` = 1;
--   2) 前端同步回退：organicTrafficConfig.ts RETIRED 列表移除 'STB_02' 且把模板行加回 DEFAULT_ORGANIC_SCORE_RULES，
--      OrganicTrafficScoreConfig RULE_DISPLAY_CODES 移除 STB_03~09 顶位映射；
--      GroupBuyOrganicScoreConfig SEEDS 补回 GB_STB_04，RULE_DISPLAY_CODES 恢复 GB_STB_04→02、GB_STB_05→03。
-- 若要让下次启动重新执行本迁移，需删除 sys_schema_migration_log 裡的 organic:retire-stb02-v1 版本行。
