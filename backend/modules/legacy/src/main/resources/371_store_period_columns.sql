-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 371: 门店主营／辅营时段列（投流「辅营层」的数据前置）
-- 实际执行由 BizDataInitializer#addStorePeriodColumns 幂等完成（先查 INFORMATION_SCHEMA 再 ADD COLUMN），
-- 本脚本仅为一次性参考文档；生产禁止 DROP，仅 ADD。
ALTER TABLE biz_store ADD COLUMN main_period INT NULL COMMENT '主营时段码值：1=早餐 2=午餐 3=下午茶 4=晚餐 5=宵夜；仅美食外卖门店有值' AFTER address;
ALTER TABLE biz_store ADD COLUMN secondary_periods VARCHAR(16) NULL COMMENT '辅营时段码值，逗号分隔（1~2 个，不可与主营重复）；仅美食外卖门店有值' AFTER main_period;
