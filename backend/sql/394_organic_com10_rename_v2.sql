# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 394: 自然流量計分項 COM_10 內置名稱二次收斂為「金字招牌」
-- 背景：上一版（232）已把舊內置名「購買廣告-金字招牌」收斂為「金字招牌(廣告)」，
--       本版按口徑去掉「(廣告)」後綴，與同維度其他計分項的命名保持一致。
--
-- 執行方式：本文件僅作 MySQL 參考文檔，冪等性與後置校驗由 Java 遷移 organic:com10-rename-v2
--          （OrganicScoreDataInitializer Step 27）保證，禁止手動改庫。
--
-- 口徑：UPDATE 與校驗都以舊值本身作條件——管理員在界面上自定義過名稱的行不會被覆蓋；
--       校驗查「舊值殘留行數必須為 0」而不是查新值存在（殘留說明 UPDATE 未打中，必須讓啟動暴露它）。
--
-- 回滾：把名稱改回「金字招牌(廣告)」即可（僅影響展示名稱，不涉及金額、分值與配置列）。
UPDATE `biz_organic_score_rule`
SET `name` = '金字招牌', `updated_by` = 'system'
WHERE `rule_code` = 'COM_10' AND `name` = '金字招牌(廣告)';
