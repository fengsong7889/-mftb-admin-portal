-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
-- 完整许可条款见仓库根目录 LICENSE 文件。
-- 369: 发布后同版本修订；只增结构，回滚保留历史及资产引用。
CREATE TABLE IF NOT EXISTS doc_prd_revision (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    version_id BIGINT NOT NULL,
    revision_no INT NOT NULL,
    previous_no INT NULL,
    action TINYINT NOT NULL COMMENT '1首次发布 2保存 3还原 4存量接入',
    restored_from_no INT NULL,
    schema_version INT NOT NULL DEFAULT 1,
    snapshot_json JSON NOT NULL,
    content_hash CHAR(64) NOT NULL,
    stats_json JSON NOT NULL,
    note VARCHAR(200) NOT NULL DEFAULT '',
    actor_user_id BIGINT NULL,
    actor_name VARCHAR(64) NOT NULL,
    emp_id VARCHAR(32) NOT NULL DEFAULT '',
    created_at DATETIME(6) NOT NULL COMMENT 'UTC时间，服务端写入',
    UNIQUE KEY uk_prd_revision_no (version_id, revision_no),
    KEY idx_prd_revision_time (version_id, created_at, revision_no),
    CONSTRAINT fk_prd_revision_version FOREIGN KEY (version_id) REFERENCES doc_prd_version(id) ON DELETE RESTRICT,
    CONSTRAINT fk_prd_revision_previous FOREIGN KEY (version_id, previous_no) REFERENCES doc_prd_revision(version_id, revision_no) ON DELETE RESTRICT,
    CONSTRAINT fk_prd_revision_restore FOREIGN KEY (version_id, restored_from_no) REFERENCES doc_prd_revision(version_id, revision_no) ON DELETE RESTRICT,
    CONSTRAINT fk_prd_revision_actor FOREIGN KEY (actor_user_id) REFERENCES sys_user(id) ON DELETE SET NULL,
    CONSTRAINT ck_prd_revision_action CHECK (action IN (1,2,3,4)),
    CONSTRAINT ck_prd_revision_chain CHECK ((revision_no=0 AND previous_no IS NULL AND action IN (1,4)) OR (revision_no>0 AND previous_no IS NOT NULL AND previous_no=revision_no-1 AND action IN (2,3))),
    CONSTRAINT ck_prd_revision_restore CHECK ((action=3 AND restored_from_no IS NOT NULL AND restored_from_no<revision_no) OR (action<>3 AND restored_from_no IS NULL)),
    CONSTRAINT ck_prd_revision_schema CHECK (schema_version=1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文档不可变修订快照';

CREATE TABLE IF NOT EXISTS doc_prd_revision_head (
    version_id BIGINT PRIMARY KEY,
    current_no INT NOT NULL,
    baseline_no INT NOT NULL DEFAULT 0,
    CONSTRAINT fk_prd_head_version FOREIGN KEY (version_id) REFERENCES doc_prd_version(id) ON DELETE RESTRICT,
    CONSTRAINT fk_prd_head_current FOREIGN KEY (version_id, current_no) REFERENCES doc_prd_revision(version_id, revision_no) ON DELETE RESTRICT,
    CONSTRAINT fk_prd_head_baseline FOREIGN KEY (version_id, baseline_no) REFERENCES doc_prd_revision(version_id, revision_no) ON DELETE RESTRICT,
    CONSTRAINT ck_prd_head_baseline CHECK (baseline_no=0 AND current_no>=0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='版本当前修订及首次发布基线引用';

CREATE TABLE IF NOT EXISTS doc_prd_revision_asset (
    revision_id BIGINT NOT NULL,
    asset_id BIGINT NOT NULL,
    PRIMARY KEY (revision_id, asset_id),
    KEY idx_prd_revision_asset (asset_id),
    CONSTRAINT fk_prd_revision_asset_revision FOREIGN KEY (revision_id) REFERENCES doc_prd_revision(id) ON DELETE RESTRICT,
    CONSTRAINT fk_prd_revision_asset_asset FOREIGN KEY (asset_id) REFERENCES doc_prd_asset(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='历史图片引用，禁止清理仍被修订引用的对象';

CREATE TABLE IF NOT EXISTS doc_prd_write_receipt (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    version_id BIGINT NOT NULL,
    operation_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    actor_user_id BIGINT NOT NULL,
    request_hash CHAR(64) NOT NULL,
    result_json JSON NOT NULL,
    created_at DATETIME(6) NOT NULL,
    UNIQUE KEY uk_prd_write_operation (version_id, operation_id),
    CONSTRAINT fk_prd_write_version FOREIGN KEY (version_id) REFERENCES doc_prd_version(id) ON DELETE RESTRICT,
    CONSTRAINT fk_prd_write_actor FOREIGN KEY (actor_user_id) REFERENCES sys_user(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='成功写操作幂等回执，包含无变化保存';

CREATE TABLE IF NOT EXISTS doc_prd_version_origin (
    version_id BIGINT PRIMARY KEY,
    base_version_id BIGINT NOT NULL,
    base_revision_no INT NOT NULL,
    CONSTRAINT fk_prd_origin_version FOREIGN KEY (version_id) REFERENCES doc_prd_version(id) ON DELETE RESTRICT,
    CONSTRAINT fk_prd_origin_revision FOREIGN KEY (base_version_id, base_revision_no) REFERENCES doc_prd_revision(version_id, revision_no) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='新草稿继承的来源修订，不为草稿生成修订';
