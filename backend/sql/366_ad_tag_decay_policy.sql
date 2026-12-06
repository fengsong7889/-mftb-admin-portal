-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可条款见仓库根目录 LICENSE 文件。
-- 366：标签策略中心，单一当前版本 + 不可变历史；业务频道 1/2/3，0 仅表示全局配置作用域。
-- 由 AdTagDecaySchema 执行并校验，种子在命名锁内补空，不覆盖既有配置。
-- 应用回滚保留两表及历史。配置回退须读取旧版本后经带 expectedRevision 的保存接口生成新版本。

CREATE TABLE IF NOT EXISTS biz_ad_tag_decay_policy (
    id TINYINT NOT NULL,
    schema_version INT NOT NULL,
    revision INT NOT NULL,
    config_json JSON NOT NULL,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    updated_by VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_ad_decay_singleton CHECK (id = 1),
    CONSTRAINT ck_ad_decay_version CHECK (schema_version = 1 AND revision >= 1),
    CONSTRAINT ck_ad_decay_object CHECK (JSON_TYPE(config_json) = 'OBJECT')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='标签衰变策略当前版本';

CREATE TABLE IF NOT EXISTS biz_ad_tag_decay_revision (
    policy_id TINYINT NOT NULL,
    revision INT NOT NULL,
    schema_version INT NOT NULL,
    config_json JSON NOT NULL,
    changed_scope TINYINT NOT NULL,
    created_at DATETIME(3) NOT NULL,
    created_by VARCHAR(64) NOT NULL,
    PRIMARY KEY (policy_id, revision),
    CONSTRAINT fk_ad_decay_policy FOREIGN KEY (policy_id) REFERENCES biz_ad_tag_decay_policy (id),
    CONSTRAINT ck_ad_decay_revision CHECK (schema_version = 1 AND revision >= 1),
    CONSTRAINT ck_ad_decay_scope CHECK (changed_scope IN (0, 1, 2, 3)),
    CONSTRAINT ck_ad_decay_snapshot CHECK (JSON_TYPE(config_json) = 'OBJECT')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='标签衰变策略不可变版本与操作留痕';
