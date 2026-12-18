# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。
#
# 393: 广告展示配置表（卡片级：广告类型 × 频道 × 品牌）
# 承载销售定价卡片「广告设置」面板的销售总开关、三张展示图 object_key 与宣传语。
# 其中示例图自 400 迁移起仅用于新店广告与历史兼容兜底；其他广告按定价配置示例图。
# 实际建表由 AdPromotionDataInitializer 的 adpromo:display_config_table:v1 负责；
# 品牌列与唯一键升级由 adpromo:display_config_brand:v1 负责，本文件仅作参考文档，不可整脚本重放。

CREATE TABLE IF NOT EXISTS biz_ad_display_config (
    id             BIGINT       PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
    algo_type      INT          NOT NULL                   COMMENT '广告类型（与前端 AlgorithmType 一致）',
    channel        INT          NOT NULL                   COMMENT '业务频道: 1=外卖到家 2=团购到店',
    brand          VARCHAR(32)  DEFAULT NULL               COMMENT '品牌: NULL=全品牌兜底，flashBee/mFood=品牌覆盖',
    sales_enabled  TINYINT      NOT NULL DEFAULT 1         COMMENT '销售总开关: 1=可售 0=停售',
    cover_img      VARCHAR(128) DEFAULT NULL               COMMENT '广告封面图 object_key',
    intro_img      VARCHAR(128) DEFAULT NULL               COMMENT '广告介绍图 object_key',
    example_img    VARCHAR(128) DEFAULT NULL               COMMENT '广告示例图 object_key',
    slogan         VARCHAR(64)  DEFAULT NULL               COMMENT '广告宣传语（≤20 字）',
    updated_by     VARCHAR(64)  DEFAULT NULL               COMMENT '最后修改人',
    created_at     DATETIME     DEFAULT CURRENT_TIMESTAMP  COMMENT '创建时间',
    updated_at     DATETIME     DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    UNIQUE KEY uk_ad_display_algo_channel_brand (algo_type, channel, brand)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='广告展示配置（卡片级：广告类型×频道×品牌）';
