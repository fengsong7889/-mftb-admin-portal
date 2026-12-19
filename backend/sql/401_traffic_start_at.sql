-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
-- 401：投流订单保存精确起投时刻，澳门业务时间 UTC+08:00。
-- 仅供参考；幂等执行与后置校验由 AdPromotionDataInitializer 负责。
-- 兼容新增可空列，不回填旧订单，不改变旧 start_date 语义。
ALTER TABLE biz_ad_order_item_traffic
    ADD COLUMN start_at DATETIME NULL
    COMMENT '精确起投时刻（澳门时间UTC+08，空则按起投日）';
