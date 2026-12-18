# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。
#
# 400: 6 张广告定价表新增活动示例图列。
# 实际迁移由 AdPromotionDataInitializer 的 adpromo:pricing-example-img:v1.0 负责；
# 本文件仅作参考文档，不可整脚本重放。

ALTER TABLE biz_ad_pricing_star
    ADD COLUMN example_img VARCHAR(128) NULL COMMENT '活动示例图 object_key' AFTER ad_name;

ALTER TABLE biz_ad_pricing_revive
    ADD COLUMN example_img VARCHAR(128) NULL COMMENT '活动示例图 object_key' AFTER ad_name;

ALTER TABLE biz_ad_pricing_hot
    ADD COLUMN example_img VARCHAR(128) NULL COMMENT '活动示例图 object_key' AFTER ad_name;

ALTER TABLE biz_ad_pricing_signboard
    ADD COLUMN example_img VARCHAR(128) NULL COMMENT '活动示例图 object_key' AFTER ad_name;

ALTER TABLE biz_ad_pricing_traffic
    ADD COLUMN example_img VARCHAR(128) NULL COMMENT '活动示例图 object_key' AFTER ad_name;

ALTER TABLE biz_ad_pricing_timeslot
    ADD COLUMN example_img VARCHAR(128) NULL COMMENT '活动示例图 object_key' AFTER ad_name;
