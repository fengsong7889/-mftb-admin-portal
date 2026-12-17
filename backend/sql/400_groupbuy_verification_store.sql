-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 400: 團購核銷碼台账補門店歸屬列（store_id / store_name）
--
-- 背景：核銷是門店動作，業務系統回傳時必須帶門店；此前 biz_groupbuy_verification 無門店列，
--       門店級核銷量無法歸屬，而「無門店歸屬的核銷不計入、也不能當作真實 0 份」是團購核銷梯度計分的前置口徑。
--
-- 執行方式：本文件僅作 MySQL 參考文檔，冪等性與後置校驗由 Java 遷移 biz:groupbuy-verification-store-v1
--          （BizDataInitializer）保證，禁止手動改庫。列存在性探測用「SELECT 該列 WHERE 1=0」，
--          不用 INFORMATION_SCHEMA + DATABASE()（後者在 H2 下恆判缺列、會每次啟動重複 ALTER）。
--
-- 存量行保持 NULL：未回傳即無歸屬，不回填演示值以免把「未歸屬」偽裝成有歸屬。
--
-- 回滾：回退代碼即可，保留列；禁止 DROP COLUMN（會丟失已回傳的門店歸屬）。

ALTER TABLE `biz_groupbuy_verification`
  ADD COLUMN `store_id` BIGINT NULL COMMENT '核銷門店主鍵（業務系統回傳；無歸屬為 NULL）',
  ADD COLUMN `store_name` VARCHAR(128) NULL COMMENT '核銷門店名稱快照';

-- 校驗（Java 遷移的後置校驗與此同口徑）：兩列都必須存在
-- SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
-- WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'biz_groupbuy_verification'
--   AND COLUMN_NAME IN ('store_id', 'store_name');
