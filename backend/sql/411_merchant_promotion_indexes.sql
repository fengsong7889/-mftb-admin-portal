# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 411: 商家 PC 推广经营明细查询索引
-- 真值入口：BizDataInitializer（biz:merchant-promotion-indexes-v1）。
-- 本文件仅作 MySQL 参考文档；实际迁移先查 information_schema.STATISTICS 再补索引，并带后置校验。
-- 仅新增索引，不修改业务字段、余额、赠送或订单数据；回滚保留索引。

ALTER TABLE biz_fin_detail ADD INDEX idx_fin_detail_group_brand_currency_time
    (group_code, brand, currency_code, trade_time);

ALTER TABLE biz_gift_record ADD INDEX idx_gift_store_business_ad_status_expire
    (store_id, business_type, ad_type, status, expire_date);

ALTER TABLE biz_gift_consume ADD INDEX idx_gift_consume_store_business_date_ad
    (store_id, business_type, change_date, ad_type);
