# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 396: 全澳格價計分項編碼由 PLT_PRICE 收编為數字編碼 PLT_02
-- 背景：平台維度其餘內置項都是數字編號（PLT_01 距離衰減 / PLT_03 流量均衡），
--       只有全澳格價用語義後綴 PLT_PRICE，列表上與同維度編號不連續。02 號位已空
--       （配送範圍 PLT_02A 已下架、舊 PLT_02 已被 51_organic_score_code_normalization.sql 刪除）。
--
-- 執行方式：本文件僅作 MySQL 參考文檔，冪等性與後置校驗由 Java 遷移 organic:plt-price-code-numeric-v1
--          （OrganicScoreDataInitializer Step 29）保證，禁止手動改庫。
--
-- 守衛：Java 遷移先探測 rule_code='PLT_02' 是否已被佔用（唯一鍵，含邏輯刪除行）；
--       被佔用時直接中止並讓啟動暴露，絕不覆蓋運營自建項。前端已加 PLT_PRICE→PLT_02 讀取別名，
--       遷移未生效的窗口內兩邊都能正常渲染與寫庫。
--
-- 校驗：只斷言「舊編碼不殘留」，不斷言新編碼必存在（未播種不算失敗）。
--
-- 回滾：把 rule_code 改回 PLT_PRICE 即可（僅改編碼，不涉及名稱、分值與配置列）。
UPDATE `biz_organic_score_rule`
SET `rule_code` = 'PLT_02', `updated_by` = 'system'
WHERE `rule_code` = 'PLT_PRICE';
