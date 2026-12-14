# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- ============================================================
-- 387: 投流广告订单明细新增「起投日」
-- 数据库：MySQL 8.0+
-- 用途：购买时可预约起投日；未到起投日的订单为「待推广」，未起投退款不收手续费
-- 说明：幂等由 Java 迁移 adpromo:traffic-start-date-v1.0 保证（先查 INFORMATION_SCHEMA 再加列）；
--       本脚本仅作参考文档，生产不会直接执行
-- ============================================================
ALTER TABLE biz_ad_order_item_traffic
    ADD COLUMN start_date DATE NULL COMMENT '起投日（预约起投；为空表示购买即投）' AFTER delivery_slot;
