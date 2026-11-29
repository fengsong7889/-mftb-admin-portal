# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 350: 需求文档库（广告 PRD）。一广告一文档 + 版本快照/变更记录。
-- 文档正文与版本快照独立存档（content 均为 MEDIUMTEXT）；规则指纹用于「检测规则变更 → 确认同步」，
-- 手动编辑内容永远不会被同步静默覆盖（同步只对齐 rule_fingerprint 并追加 sync 版本）。
CREATE TABLE IF NOT EXISTS doc_ad_prd (
    id              BIGINT AUTO_INCREMENT PRIMARY KEY,
    ad_type         INT NOT NULL COMMENT '广告类型（AlgorithmType 同值），一广告一文档',
    ad_name         VARCHAR(64) NOT NULL COMMENT '广告名称快照',
    title           VARCHAR(200) NOT NULL,
    doc_no          VARCHAR(32) NOT NULL COMMENT '文档编号 PRD-AD-xxx',
    biz_channels    VARCHAR(200) NOT NULL DEFAULT '' COMMENT '业务频道，逗号分隔',
    purchasable     TINYINT NOT NULL DEFAULT 1 COMMENT '1=可购买广告 0=自然推荐算法',
    current_version VARCHAR(16) NOT NULL DEFAULT 'v1.0',
    sync_status     TINYINT NOT NULL DEFAULT 0 COMMENT '0=已同步 1=规则有变更待同步',
    sync_hint       VARCHAR(500) NULL COMMENT '待同步时的规则变化摘要',
    rule_fingerprint CHAR(64) COLLATE utf8mb4_bin NULL COMMENT '规则配置指纹（SHA-256）',
    status          TINYINT NOT NULL DEFAULT 1 COMMENT '1=生效 0=归档',
    content         MEDIUMTEXT NOT NULL COMMENT '正文 HTML（保存/渲染侧统一净化）',
    row_version     INT NOT NULL DEFAULT 0 COMMENT '并发版本号，保存时校验防覆盖',
    created_by      VARCHAR(64) NOT NULL DEFAULT 'system',
    updated_by      VARCHAR(64) NOT NULL DEFAULT 'system',
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_doc_ad_prd_type (ad_type),
    UNIQUE KEY uk_doc_ad_prd_no (doc_no),
    KEY idx_doc_ad_prd_updated (updated_at),
    CONSTRAINT ck_doc_ad_prd_status CHECK (status IN (0,1)),
    CONSTRAINT ck_doc_ad_prd_sync CHECK (sync_status IN (0,1)),
    CONSTRAINT ck_doc_ad_prd_purchasable CHECK (purchasable IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文档库-广告PRD';

CREATE TABLE IF NOT EXISTS doc_ad_prd_version (
    id          BIGINT AUTO_INCREMENT PRIMARY KEY,
    prd_id      BIGINT NOT NULL,
    version     VARCHAR(16) NOT NULL,
    change_type VARCHAR(16) NOT NULL COMMENT 'init/manual/sync/rollback',
    summary     VARCHAR(500) NOT NULL COMMENT '变更摘要（手动保存必填）',
    changed_by  VARCHAR(64) NOT NULL,
    content     MEDIUMTEXT NOT NULL COMMENT '该版全文快照，回滚取此内容',
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_doc_ad_prd_version (prd_id, version),
    KEY idx_doc_ad_prd_version_prd (prd_id),
    CONSTRAINT ck_doc_ad_prd_change_type CHECK (change_type IN ('init','manual','sync','rollback')),
    CONSTRAINT fk_doc_ad_prd_version FOREIGN KEY (prd_id) REFERENCES doc_ad_prd (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文档库-版本快照与变更记录';
