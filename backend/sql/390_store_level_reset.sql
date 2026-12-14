-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
--
-- 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
-- 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
-- 完整许可条款见仓库根目录 LICENSE 文件。

-- 390: 门店等级口径重置（Lv.1~Lv.5 → 7 档：大KA／充值大戶／A~E 級）
-- 為什麼要改：原「門店等級」是 Lv.1~5 的經營分級，與算法配置側的門店等級（大KA／充值大戶／A~E）不是一個口徑；
-- 2026-12-14 用戶定版統一成算法側的 7 檔單選。
-- 1) 列由 NOT NULL DEFAULT 1 改為可空、無默認值（界面允許清空）
-- 2) 存量 1~5 在新口徑下沒有對應含義，統一清空，由運營重新選擇
-- 冪等性由 Java 遷移 biz:store-level-reset-v1.0 保證（applyOnce + 後置校驗），本腳本僅作參考文檔。
ALTER TABLE biz_store MODIFY COLUMN store_level TINYINT NULL DEFAULT NULL COMMENT '門店等級：1=大KA 2=充值大戶 3=A級 4=B級 5=C級 6=D級 7=E級';
UPDATE biz_store SET store_level = NULL WHERE store_level BETWEEN 1 AND 5;
