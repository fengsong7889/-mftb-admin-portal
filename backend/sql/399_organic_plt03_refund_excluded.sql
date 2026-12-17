-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 399: PLT_03 流量均衡「退款訂單」收斂為固定不計入
--
-- 背景：界面已刪掉「計入退款訂單」開關並寫明「退款訂單不納入計算」，
--       但計分引擎消費的是庫裡 traffic_balance_config.includeRefunded；
--       存量為 true 的行會讓界面口徑與實際計分不一致，必須收斂為 false。
--
-- 執行方式：本文件僅作 MySQL 參考文檔，冪等性與後置校驗由 Java 遷移 organic:plt03-refund-excluded-v1
--          （OrganicScoreDataInitializer Step 30）保證，禁止手動改庫。
--
-- 口徑：說明文案以舊內置值作條件更新（管理員自定義過的不頂）；
--       非法 JSON 不猜結構、不覆寫，只記錄並跳過；
--       校驗只斷言「不得殘留 includeRefunded=true 與舊內置說明」，未播種（查無 PLT_03 行）不算失敗。
--
-- 回滾：把 includeRefunded 改回 true 並還原說明即可（僅影響統計口徑，不涉及金額與分值）。

-- 1) 說明文案（僅仍為舊內置說明的行才收斂）
UPDATE `biz_organic_score_rule`
SET `description` = '統一商家扶持與訂單過熱調控：按滾動過去 N 天的外賣/自取訂單量梯度非負加分，訂單量越高加分越少；已取消訂單與退款訂單均不納入。本頁僅配檔位，算分由業務系統消費 traffic_balance_config',
    `updated_by` = 'system'
WHERE `rule_code` = 'PLT_03' AND `deleted` = 0
  AND `description` = '統一商家扶持與訂單過熱調控：按滾動過去 N 天的外賣/自取訂單量梯度非負加分，訂單量越高加分越少；已取消訂單不納入，退款是否計入可配。本頁僅配檔位，算分由業務系統消費 traffic_balance_config';

-- 2) 配置列：把 includeRefunded 置為 false（字段缺失時也顯式寫入，不留歧義）。
--    實際執行由 Java 解析 JSON 後回寫（非法 JSON 會被跳過），此處僅示意等價效果：
-- UPDATE `biz_organic_score_rule`
-- SET `traffic_balance_config` = JSON_SET(`traffic_balance_config`, '$.includeRefunded', false),
--     `updated_by` = 'system'
-- WHERE `rule_code` = 'PLT_03' AND `deleted` = 0 AND JSON_VALID(`traffic_balance_config`);

-- 校驗（Java 遷移的後置校驗與此同口徑）：不得存在 includeRefunded=true 的 PLT_03 行
-- SELECT COUNT(*) FROM `biz_organic_score_rule`
-- WHERE `rule_code` = 'PLT_03' AND `deleted` = 0
--   AND JSON_VALID(`traffic_balance_config`)
--   AND JSON_EXTRACT(`traffic_balance_config`, '$.includeRefunded') = true;
