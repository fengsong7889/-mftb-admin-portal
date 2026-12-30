-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可条款见仓库根目录 LICENSE 文件。
-- 412: 商品标签计分策略独立单例与不可变历史。
-- 实际执行由 ProductTagScoringPolicySchema 幂等完成；本脚本为一次性参考文档。
-- 商品策略与门店/用户标签策略分离，保存不触发订单计分或推荐执行。

CREATE TABLE IF NOT EXISTS biz_ad_product_tag_policy (
    id TINYINT NOT NULL,
    schema_version INT NOT NULL,
    revision INT NOT NULL,
    config_json JSON NOT NULL,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    updated_by VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_ad_product_tag_policy_singleton CHECK (id = 1),
    CONSTRAINT ck_ad_product_tag_policy_version CHECK (schema_version = 1 AND revision >= 1),
    CONSTRAINT ck_ad_product_tag_policy_object CHECK (JSON_TYPE(config_json) = 'OBJECT')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品标签计分策略当前版本';

CREATE TABLE IF NOT EXISTS biz_ad_product_tag_revision (
    policy_id TINYINT NOT NULL,
    revision INT NOT NULL,
    schema_version INT NOT NULL,
    config_json JSON NOT NULL,
    created_at DATETIME(3) NOT NULL,
    created_by VARCHAR(64) NOT NULL,
    PRIMARY KEY (policy_id, revision),
    CONSTRAINT fk_ad_product_tag_policy FOREIGN KEY (policy_id) REFERENCES biz_ad_product_tag_policy (id),
    CONSTRAINT ck_ad_product_tag_revision_version CHECK (schema_version = 1 AND revision >= 1),
    CONSTRAINT ck_ad_product_tag_revision_object CHECK (JSON_TYPE(config_json) = 'OBJECT')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品标签计分策略不可变版本';
