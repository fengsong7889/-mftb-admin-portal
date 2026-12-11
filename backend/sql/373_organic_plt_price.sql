# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 373: 平台維度新增内置计分项 PLT_PRICE「全澳格價」
-- ---------------------------------------------------------------------------
-- 業務決定：新增平台維度計分项「全澳格價」——商家外賣價格與全澳同類商家比價後的檔位
-- （至低／持平）；當前處於哪個檔位由業務系統判定並傳入，命中一檔即停、不累加，未配置的檔位不加分。
-- 與店鋪維度 STB_01「主營時段加分」、PLT_01「距離衰減」同構（檔位 → 分值清單，命中一檔即停）。
--
-- 新增專用列 price_level_config（沿用 time_period_config / decay_period_config 先例）：
--   行形狀 [{levelValue, levelName, score}]，levelValue ∈ {lowest 至低, parity 持平}；
--   不复用 condition_items —— 避免消費方把「當前價格檔位命中一檔」誤讀成條件計分；
--   列已在 LegacyCoreContracts.organicScoreRuleContract 登記 CREATE DDL 與可自愈 ColumnSpec。
--
-- ⚠️ 時序：SchemaContractValidator 是 @Order(Integer.MAX_VALUE)，跑在 OrganicScoreDataInitializer 之後，
--   新庫首啟時該列尚未被契約自愈補上，因此 Java 遷移先探測列是否就緒（SELECT 該列 WHERE 1=0）再決定是否 ALTER，
--   ALTER 失敗不吞異常、直接拋出。不用 INFORMATION_SCHEMA + DATABASE() 模板（H2 下永不相等）。
--   本文件僅作參考文檔，冪等性與後置校驗由 Java 遷移 organic:plt-price-v1 保證。
--
-- 編碼用語義後綴 PLT_PRICE 而非 PLT_05：generateNextRuleCode 只匹配 PREFIX_數字，
--   語義編碼既不會被自動編號掃到、也不會與運營自建項的數字號位撞車（同 COM_SLOT 先例）。
-- ---------------------------------------------------------------------------
ALTER TABLE `biz_organic_score_rule`
    ADD COLUMN `price_level_config` TEXT DEFAULT NULL COMMENT '全澳格價分價格檔位計分配置 JSON（[{levelValue,levelName,score}]，僅 PLT_PRICE）';

-- 補種內置行（冪等：rule_code 已存在則不插入，不頂掉運營改過的名稱/分值/檔位/啟停）；
-- score 置 0，本項得分此後只由 price_level_config 決定，保留固定分會讓外部計分引擎重複累加。
INSERT INTO `biz_organic_score_rule`
    (`rule_code`, `dimension`, `name`, `description`, `mode`, `score`, `price_level_config`, `status`, `builtin`, `sort_order`, `updated_by`)
SELECT 'PLT_PRICE', 4, '全澳格價',
       '商家外賣價格與全澳同類商家比價，當前檔位命中已配置的至低／持平即得該檔加分，命中一檔即停不累加；未配置的檔位不加分',
       1, 0,
       '{"items":[{"levelValue":"lowest","levelName":"至低","score":30},{"levelValue":"parity","levelName":"持平","score":10}]}',
       1, 1, 6, 'system'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `biz_organic_score_rule` WHERE `rule_code` = 'PLT_PRICE');

-- 回滾（僅在需要下架本項時手工執行；同時必須把前端模板與面板入口一併移除，否則界面仍按檔位清單讀寫）：
--   UPDATE `biz_organic_score_rule` SET `deleted` = 1, `updated_by` = 'system' WHERE `rule_code` = 'PLT_PRICE';
-- 列依「生產禁止 DROP COLUMN」規則保留，不回滾結構。
-- 若要让下次启动重新执行本迁移，需删除 sys_schema_migration_log 裡的 organic:plt-price-v1 版本行。
