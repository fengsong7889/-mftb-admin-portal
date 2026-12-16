# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 395: 商業維度新增内置計分項 COM_POPULAR「人氣商家」+ 專用列 popular_skin_config
-- 背景：人氣商家皮膚按「展示模式（小圖／大圖）× 皮膚等級（經典／精選／旗艦／至尊）」計分；
--       以商家當前生效（投放期內、未退款）訂單所持皮膚為準，同時持有多套只取得分最高的一檔、不累加；
--       未配置的格子不計分（不設兜底分）。本項得分只由 popular_skin_config 決定，固定分 score 置 0。
--
-- 編碼用語義後綴 COM_POPULAR 而非 COM_11/COM_12：後端自動編號只取現有行最大序號 +1，
--       數字編碼會與運營自建計分項撞車（同 COM_SLOT / PLT_PRICE 先例）；COM_08、COM_11 已被 51 腳本刪除。
--
-- 結構：新增專用列 popular_skin_config（沿用 price_level_config / time_period_config 先例）：
--   存「格子 → 分值」清單 JSON：{ items: [{ displayMode, tier, score }] }，
--   displayMode ∈ {small 小圖, large 大圖}，tier ∈ {classic, premium, flagship, ultimate}。
--   不复用 condition_items —— 避免消費方把「命中取最高一檔」誤讀成條件計分。
--   列已在 LegacyCoreContracts.organicScoreRuleContract 登記 CREATE DDL 與可自愈 ColumnSpec。
--
-- 執行方式：本文件僅作 MySQL 參考文檔。實際補列由 Java 遷移 organic:popular-skin-v1
--          （OrganicScoreDataInitializer Step 28）先探測再 ALTER，補種行按 rule_code 冪等插入、
--          不覆寫運營改過的名稱/說明/啟停；禁止手動改庫。
--
-- ⚠️ 時序：SchemaContractValidator 是 @Order(Integer.MAX_VALUE)，跑在 OrganicScoreDataInitializer 之後，
--          新庫首啟時該列尚未被契約自愈補上，因此 Java 遷移先探測列是否就緒（SELECT 該列 WHERE 1=0）
--          再決定是否 ALTER，ALTER 失敗不吞異常、直接拋出。
--
-- 回滾：列可保留不刪（舊代碼不會讀取），如需清理請走發布評審，禁止直接 DROP COLUMN；
--       補種行如需下架，走應用自身的邏輯刪除語義，不要物理刪除。
ALTER TABLE `biz_organic_score_rule`
    ADD COLUMN `popular_skin_config` TEXT DEFAULT NULL
    COMMENT '人氣商家皮膚計分配置 JSON（[{displayMode,tier,score}]，僅 COM_POPULAR）';

INSERT INTO `biz_organic_score_rule`
    (`rule_code`, `dimension`, `name`, `description`, `mode`, `score`, `status`, `builtin`, `sort_order`, `updated_by`)
SELECT 'COM_POPULAR', 1, '人氣商家',
       '商家購買人氣商家皮膚後，按當前生效訂單所持皮膚的展示模式（小圖／大圖）與等級（經典／精選／旗艦／至尊）計分，同時持有多套時只取得分最高的一檔、不累加；未配置的格子不計分',
       1, 0, 1, 1, 11, 'system'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `biz_organic_score_rule` WHERE `rule_code` = 'COM_POPULAR');
