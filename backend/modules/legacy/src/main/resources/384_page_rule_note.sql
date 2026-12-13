# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 384: 页面级规则说明（页面级 README）。主表 + 批注三件套 + 阅读进度 + 浏览记录 + 图片资产 + 审计。
-- 口径：
-- 1) 与文档中心需求文档库完全解耦：独立表、独立权限锚点（page-rule-note），不做数据同步与权限互通。
-- 2) 正文存 sections 树 JSON（与文档库同构，驱动同一套分页与编辑器），不存渲染结果。
-- 3) page_key 是页面稳定键（菜单 key，可带界面变体如 ?type=15）；单页单版本，因此没有版本表。
-- 4) 软删用 deleted_at 哨兵并入唯一键：删除后允许以同一 page_key 重建。
-- 5) 图片一律走 page_rule_asset（内容寻址 + 服务端生成 object_key），正文只存本站资产引用，
--    禁 dataURL 与外链——一处堵住存储型 XSS、SSRF 与存储无限膨胀。
-- 6) 审计仅 INSERT（追加式）。

CREATE TABLE IF NOT EXISTS page_rule_note (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    page_key VARCHAR(200) NOT NULL COMMENT '页面稳定键：菜单 key，可带界面变体',
    menu_key VARCHAR(64) NOT NULL COMMENT '归属菜单 sys_menu.menu_key，读权限裁决锚点',
    title VARCHAR(200) NOT NULL DEFAULT '' COMMENT '规则说明标题',
    summary VARCHAR(500) NOT NULL DEFAULT '' COMMENT '一句话摘要',
    content_json JSON NOT NULL COMMENT '章节树 sections（与文档库同构）',
    status TINYINT NOT NULL DEFAULT 1 COMMENT '1=生效 0=停用',
    row_version INT NOT NULL DEFAULT 0 COMMENT '乐观锁：保存时回传，不一致 409',
    created_by VARCHAR(64) NOT NULL DEFAULT 'system',
    updated_by VARCHAR(64) NOT NULL DEFAULT 'system',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at DATETIME NOT NULL DEFAULT '1970-01-01 00:00:00' COMMENT '软删哨兵',
    UNIQUE KEY uk_page_rule_note_key (page_key, deleted_at),
    KEY idx_page_rule_note_menu (menu_key, status),
    CONSTRAINT ck_page_rule_note_status CHECK (status IN (0,1)),
    CONSTRAINT ck_page_rule_note_sections CHECK (JSON_LENGTH(content_json) BETWEEN 0 AND 60)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='页面级规则说明-主表';

CREATE TABLE IF NOT EXISTS page_rule_annotation (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    note_id BIGINT NOT NULL,
    segments_json JSON NOT NULL COMMENT '划线锚点 [{blockId,start,end}]，偏移按 block.text 纯文本计算',
    quote VARCHAR(1000) NOT NULL DEFAULT '' COMMENT '引文快照（正文变更后仍可读）',
    content VARCHAR(4000) NOT NULL COMMENT '批注内容',
    author_user_id BIGINT NULL,
    author_name VARCHAR(64) NOT NULL DEFAULT '',
    resolved TINYINT NOT NULL DEFAULT 0 COMMENT '0=未解决 1=已解决',
    state_version INT NOT NULL DEFAULT 0 COMMENT '解决状态并发版本',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_page_rule_annotation_note (note_id, id),
    CONSTRAINT fk_page_rule_annotation_note FOREIGN KEY (note_id) REFERENCES page_rule_note (id) ON DELETE CASCADE,
    CONSTRAINT fk_page_rule_annotation_author FOREIGN KEY (author_user_id) REFERENCES sys_user (id) ON DELETE SET NULL,
    CONSTRAINT ck_page_rule_annotation_segments CHECK (JSON_LENGTH(segments_json) BETWEEN 1 AND 64),
    CONSTRAINT ck_page_rule_annotation_resolved CHECK (resolved IN (0,1)),
    CONSTRAINT ck_page_rule_annotation_content CHECK (CHAR_LENGTH(TRIM(content)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='页面级规则说明-划线批注';

CREATE TABLE IF NOT EXISTS page_rule_annotation_like (
    annotation_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    user_name VARCHAR(64) NOT NULL DEFAULT '' COMMENT '姓名快照',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (annotation_id, user_id),
    KEY idx_page_rule_like_user (user_id),
    CONSTRAINT fk_page_rule_like_annotation FOREIGN KEY (annotation_id) REFERENCES page_rule_annotation (id) ON DELETE CASCADE,
    CONSTRAINT fk_page_rule_like_user FOREIGN KEY (user_id) REFERENCES sys_user (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='页面级规则说明-批注点赞';

CREATE TABLE IF NOT EXISTS page_rule_annotation_reply (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    annotation_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    user_name VARCHAR(64) NOT NULL DEFAULT '',
    content VARCHAR(2000) NOT NULL,
    is_author TINYINT NOT NULL DEFAULT 0 COMMENT '1=回复者是规则说明作者（服务端比对，不信任前端）',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_page_rule_reply_annotation (annotation_id, id),
    CONSTRAINT fk_page_rule_reply_annotation FOREIGN KEY (annotation_id) REFERENCES page_rule_annotation (id) ON DELETE CASCADE,
    CONSTRAINT fk_page_rule_reply_user FOREIGN KEY (user_id) REFERENCES sys_user (id) ON DELETE CASCADE,
    CONSTRAINT ck_page_rule_reply_author CHECK (is_author IN (0,1)),
    CONSTRAINT ck_page_rule_reply_content CHECK (CHAR_LENGTH(TRIM(content)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='页面级规则说明-批注回复';

CREATE TABLE IF NOT EXISTS page_rule_asset (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    sha256 CHAR(64) COLLATE utf8mb4_bin NOT NULL COMMENT '内容哈希（去重与对象键来源）',
    object_key VARCHAR(255) NOT NULL COMMENT '存储键，服务端由哈希生成，禁使用者可控路径',
    original_name VARCHAR(200) NOT NULL DEFAULT '',
    mime VARCHAR(32) NOT NULL COMMENT 'image/png|image/jpeg|image/webp',
    size_bytes BIGINT NOT NULL,
    pixel_width INT NULL,
    pixel_height INT NULL,
    source TINYINT NOT NULL DEFAULT 2 COMMENT '1=页面快照 2=本地上传 3=剪贴板粘贴',
    status TINYINT NOT NULL DEFAULT 1 COMMENT '1=暂存（正文未引用）2=已挂载',
    storage_provider VARCHAR(32) NOT NULL DEFAULT 'local',
    uploaded_by BIGINT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    attached_at DATETIME NULL COMMENT '首次被正文引用的时间',
    UNIQUE KEY uk_page_rule_asset_sha (sha256),
    KEY idx_page_rule_asset_sweep (status, created_at),
    CONSTRAINT fk_page_rule_asset_user FOREIGN KEY (uploaded_by) REFERENCES sys_user (id),
    CONSTRAINT ck_page_rule_asset_mime CHECK (mime IN ('image/png','image/jpeg','image/webp')),
    CONSTRAINT ck_page_rule_asset_size CHECK (size_bytes BETWEEN 1 AND 5242880),
    CONSTRAINT ck_page_rule_asset_source CHECK (source IN (1,2,3)),
    CONSTRAINT ck_page_rule_asset_status CHECK (status IN (1,2))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='页面级规则说明-配图资产';

CREATE TABLE IF NOT EXISTS page_rule_reading_progress (
    user_id BIGINT NOT NULL,
    note_id BIGINT NOT NULL,
    page_index INT NOT NULL DEFAULT 0 COMMENT '逻辑页序',
    total_pages INT NULL COMMENT '最后一次分页的总页数',
    percent DECIMAL(5,2) NOT NULL DEFAULT 0 COMMENT '0-100',
    anchor_json VARCHAR(2000) NULL COMMENT '阅读锚点快照',
    content_revision VARCHAR(64) NULL COMMENT '写入时的正文修订标识',
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, note_id),
    KEY idx_page_rule_progress_user (user_id, updated_at),
    CONSTRAINT fk_page_rule_progress_user FOREIGN KEY (user_id) REFERENCES sys_user (id) ON DELETE CASCADE,
    CONSTRAINT fk_page_rule_progress_note FOREIGN KEY (note_id) REFERENCES page_rule_note (id) ON DELETE CASCADE,
    CONSTRAINT ck_page_rule_progress_percent CHECK (percent BETWEEN 0 AND 100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='页面级规则说明-阅读进度（按人×说明覆盖）';

CREATE TABLE IF NOT EXISTS page_rule_view (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    note_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    user_name VARCHAR(64) NOT NULL DEFAULT '',
    emp_id VARCHAR(64) NOT NULL DEFAULT '' COMMENT '工号快照',
    viewed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_page_rule_view_note (note_id, viewed_at),
    KEY idx_page_rule_view_user (user_id, viewed_at),
    CONSTRAINT fk_page_rule_view_note FOREIGN KEY (note_id) REFERENCES page_rule_note (id) ON DELETE CASCADE,
    CONSTRAINT fk_page_rule_view_user FOREIGN KEY (user_id) REFERENCES sys_user (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='页面级规则说明-浏览记录（追加式流水）';

CREATE TABLE IF NOT EXISTS page_rule_audit (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    note_id BIGINT NOT NULL,
    page_key VARCHAR(200) NOT NULL,
    actor_user_id BIGINT NOT NULL,
    actor_name VARCHAR(64) NOT NULL DEFAULT '',
    action VARCHAR(32) NOT NULL COMMENT 'CREATE/UPDATE/DISABLE/ENABLE',
    detail VARCHAR(500) NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_page_rule_audit_note (note_id, id),
    KEY idx_page_rule_audit_page (page_key, id),
    CONSTRAINT fk_page_rule_audit_note FOREIGN KEY (note_id) REFERENCES page_rule_note (id) ON DELETE CASCADE,
    CONSTRAINT fk_page_rule_audit_actor FOREIGN KEY (actor_user_id) REFERENCES sys_user (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='页面级规则说明-关键操作审计（仅 INSERT）';
