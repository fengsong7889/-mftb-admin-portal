# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 353: 需求文档库（书架式 PRD）。产品线 / 分類頁簽字典 / 版本正文 / 划线批注 / 快照资产 / 阅读态 / 审计。
-- 口径：
-- 1) 正文以 sections 树整体入 JSON 列——段落行内格式（formats）与列表行（lists）是按 block.text
--    字符偏移锚定的区间数组，拆表会让批注偏移与版本 diff 失去稳定参照；服务端以 schema 校验兜底。
-- 2) 发布/归档后的版本快照不可变（服务层拒改），编辑只发生在 status=1 草稿，因此不需要行级乐观并发的
--    多客户端合并，row_version 仅用于「同一草稿被两人打开」的覆盖检测。
-- 3) 软删用 deleted_at 哨兵（未删='1970-01-01'）并入唯一键：既保住「同版本号不重复」，
--    又允许删除后重建同号（纯 UNIQUE(code) 会让删掉的版本号永久占位）。
-- 4) 图片一律走 doc_prd_asset（内容寻址 + 服务端生成 object_key），正文只存本站资产引用，
--    禁 dataURL 与外链——一处堵住存储型 XSS、SSRF 与存储无限膨胀。
-- 5) doc_audit_event 的 space_id NOT NULL 且外键指向 doc_space_access，跨域不可复用，故建同构专表。

CREATE TABLE IF NOT EXISTS doc_prd_category (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(32) NOT NULL COMMENT '分類穩定鍵（前端 PrdCategory.key）',
    name VARCHAR(32) NOT NULL COMMENT '書架頁簽顯示名',
    sort_order INT NOT NULL DEFAULT 0 COMMENT '頁簽排序',
    builtin TINYINT NOT NULL DEFAULT 0 COMMENT '1=內置種子（下架後可恢復）',
    created_by VARCHAR(64) NOT NULL DEFAULT 'system',
    updated_by VARCHAR(64) NOT NULL DEFAULT 'system',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at DATETIME NOT NULL DEFAULT '1970-01-01 00:00:00' COMMENT '軟刪哨兵',
    UNIQUE KEY uk_doc_prd_category_code (code, deleted_at),
    UNIQUE KEY uk_doc_prd_category_name (name, deleted_at),
    CONSTRAINT ck_doc_prd_category_builtin CHECK (builtin IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文檔庫-分類頁簽字典';

CREATE TABLE IF NOT EXISTS doc_prd_product (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(32) NOT NULL COMMENT '產品線穩定鍵（前端 PrdProduct.key）',
    name VARCHAR(64) NOT NULL COMMENT '產品線名稱',
    en_name VARCHAR(64) NOT NULL DEFAULT '' COMMENT '封面英文名副標',
    description VARCHAR(500) NOT NULL DEFAULT '' COMMENT '一句話描述',
    accent TINYINT NOT NULL DEFAULT 1 COMMENT '1=brand 2=info 3=purple 4=success',
    custom_color CHAR(7) NULL COMMENT '自定義封面色 #RRGGBB，優先於 accent',
    category_id BIGINT NULL COMMENT '歸類頁簽；NULL=未分類（前端 other）',
    builtin TINYINT NOT NULL DEFAULT 0 COMMENT '1=內置種子產品線',
    status TINYINT NOT NULL DEFAULT 1 COMMENT '1=生效 0=已下架',
    sort_order INT NOT NULL DEFAULT 0,
    created_by VARCHAR(64) NOT NULL DEFAULT 'system',
    updated_by VARCHAR(64) NOT NULL DEFAULT 'system',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at DATETIME NOT NULL DEFAULT '1970-01-01 00:00:00' COMMENT '軟刪哨兵',
    UNIQUE KEY uk_doc_prd_product_code (code, deleted_at),
    KEY idx_doc_prd_product_category (category_id),
    KEY idx_doc_prd_product_status (status, sort_order),
    CONSTRAINT fk_doc_prd_product_category FOREIGN KEY (category_id) REFERENCES doc_prd_category (id) ON DELETE RESTRICT,
    CONSTRAINT ck_doc_prd_product_accent CHECK (accent IN (1,2,3,4)),
    CONSTRAINT ck_doc_prd_product_status CHECK (status IN (0,1)),
    CONSTRAINT ck_doc_prd_product_builtin CHECK (builtin IN (0,1)),
    CONSTRAINT ck_doc_prd_product_color CHECK (custom_color IS NULL OR custom_color REGEXP '^#[0-9A-Fa-f]{6}$')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文檔庫-產品線書架';

CREATE TABLE IF NOT EXISTS doc_prd_version (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    product_id BIGINT NOT NULL COMMENT '所屬產品線',
    version VARCHAR(16) NOT NULL COMMENT '三段式語義化版本號 V2.1.0',
    title VARCHAR(200) NOT NULL,
    summary VARCHAR(500) NOT NULL DEFAULT '' COMMENT '本版變更摘要（版本列表展示）',
    change_kind VARCHAR(16) NOT NULL COMMENT 'arch/ui/feature/rule/patch/bugfix',
    status TINYINT NOT NULL DEFAULT 1 COMMENT '1=草稿 2=已發布 3=已歸檔',
    base_version_id BIGINT NULL COMMENT '繼承基線（首版為 NULL）',
    author_user_id BIGINT NULL COMMENT '作者（取自 JWT，非前端傳值）',
    author_name VARCHAR(64) NOT NULL DEFAULT '' COMMENT '作者姓名快照',
    published_at DATETIME NULL,
    content_json JSON NOT NULL COMMENT '章節樹 sections（發布後不可變）',
    row_version INT NOT NULL DEFAULT 0 COMMENT '併發版本號，草稿保存校驗防覆蓋',
    created_by VARCHAR(64) NOT NULL DEFAULT 'system',
    updated_by VARCHAR(64) NOT NULL DEFAULT 'system',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at DATETIME NOT NULL DEFAULT '1970-01-01 00:00:00' COMMENT '軟刪哨兵',
    UNIQUE KEY uk_doc_prd_version_product (product_id, version, deleted_at),
    KEY idx_doc_prd_version_product (product_id, status),
    CONSTRAINT fk_doc_prd_version_product FOREIGN KEY (product_id) REFERENCES doc_prd_product (id) ON DELETE RESTRICT,
    CONSTRAINT fk_doc_prd_version_base FOREIGN KEY (base_version_id) REFERENCES doc_prd_version (id) ON DELETE SET NULL,
    CONSTRAINT fk_doc_prd_version_author FOREIGN KEY (author_user_id) REFERENCES sys_user (id) ON DELETE SET NULL,
    CONSTRAINT ck_doc_prd_version_status CHECK (status IN (1,2,3)),
    CONSTRAINT ck_doc_prd_version_kind CHECK (change_kind IN ('arch','ui','feature','rule','patch','bugfix')),
    CONSTRAINT ck_doc_prd_version_number CHECK (version REGEXP '^V[0-9]+\\.[0-9]+\\.[0-9]+$'),
    CONSTRAINT ck_doc_prd_version_sections CHECK (JSON_LENGTH(content_json) BETWEEN 0 AND 60)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文檔庫-版本與正文快照';

CREATE TABLE IF NOT EXISTS doc_prd_annotation (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    version_id BIGINT NOT NULL,
    segments_json JSON NOT NULL COMMENT '劃線錨點 [{blockId,start,end}]，偏移按 block.text 純文本計算',
    quote VARCHAR(1000) NOT NULL DEFAULT '' COMMENT '引文快照（正文變更後仍可讀）',
    content VARCHAR(4000) NOT NULL COMMENT '批注內容',
    author_user_id BIGINT NULL,
    author_name VARCHAR(64) NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_doc_prd_annotation_version (version_id, id),
    CONSTRAINT fk_doc_prd_annotation_version FOREIGN KEY (version_id) REFERENCES doc_prd_version (id) ON DELETE CASCADE,
    CONSTRAINT fk_doc_prd_annotation_author FOREIGN KEY (author_user_id) REFERENCES sys_user (id) ON DELETE SET NULL,
    CONSTRAINT ck_doc_prd_annotation_segments CHECK (JSON_LENGTH(segments_json) BETWEEN 1 AND 64),
    CONSTRAINT ck_doc_prd_annotation_content CHECK (CHAR_LENGTH(TRIM(content)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文檔庫-劃線批注';

CREATE TABLE IF NOT EXISTS doc_prd_annotation_like (
    annotation_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    user_name VARCHAR(64) NOT NULL DEFAULT '' COMMENT '姓名快照（前端 likes 数组沿用）',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (annotation_id, user_id),
    KEY idx_doc_prd_like_user (user_id),
    CONSTRAINT fk_doc_prd_like_annotation FOREIGN KEY (annotation_id) REFERENCES doc_prd_annotation (id) ON DELETE CASCADE,
    CONSTRAINT fk_doc_prd_like_user FOREIGN KEY (user_id) REFERENCES sys_user (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文檔庫-批注評價（點讚）';

CREATE TABLE IF NOT EXISTS doc_prd_annotation_reply (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    annotation_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    user_name VARCHAR(64) NOT NULL DEFAULT '',
    content VARCHAR(2000) NOT NULL,
    is_author TINYINT NOT NULL DEFAULT 0 COMMENT '1=回覆者是文檔作者（服務端比對，不信任前端）',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_doc_prd_reply_annotation (annotation_id, id),
    CONSTRAINT fk_doc_prd_reply_annotation FOREIGN KEY (annotation_id) REFERENCES doc_prd_annotation (id) ON DELETE CASCADE,
    CONSTRAINT fk_doc_prd_reply_user FOREIGN KEY (user_id) REFERENCES sys_user (id) ON DELETE CASCADE,
    CONSTRAINT ck_doc_prd_reply_author CHECK (is_author IN (0,1)),
    CONSTRAINT ck_doc_prd_reply_content CHECK (CHAR_LENGTH(TRIM(content)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文檔庫-批注回覆';

CREATE TABLE IF NOT EXISTS doc_prd_asset (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    sha256 CHAR(64) COLLATE utf8mb4_bin NOT NULL COMMENT '內容雜湊（去重與物件鍵來源）',
    object_key VARCHAR(255) NOT NULL COMMENT '存儲鍵，服務端由雜湊生成，禁使用者可控路徑',
    original_name VARCHAR(200) NOT NULL DEFAULT '',
    mime VARCHAR(32) NOT NULL COMMENT 'image/png|image/jpeg|image/webp',
    size_bytes BIGINT NOT NULL,
    pixel_width INT NULL,
    pixel_height INT NULL,
    source TINYINT NOT NULL DEFAULT 2 COMMENT '1=頁面快照 2=本地上傳 3=剪貼簿粘貼',
    status TINYINT NOT NULL DEFAULT 1 COMMENT '1=暫存（正文未引用）2=已掛載',
    storage_provider VARCHAR(32) NOT NULL DEFAULT 'local',
    uploaded_by BIGINT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    attached_at DATETIME NULL COMMENT '首次被正文引用的時間',
    UNIQUE KEY uk_doc_prd_asset_sha (sha256),
    KEY idx_doc_prd_asset_sweep (status, created_at),
    CONSTRAINT fk_doc_prd_asset_user FOREIGN KEY (uploaded_by) REFERENCES sys_user (id),
    CONSTRAINT ck_doc_prd_asset_mime CHECK (mime IN ('image/png','image/jpeg','image/webp')),
    CONSTRAINT ck_doc_prd_asset_size CHECK (size_bytes BETWEEN 1 AND 5242880),
    CONSTRAINT ck_doc_prd_asset_source CHECK (source IN (1,2,3)),
    CONSTRAINT ck_doc_prd_asset_status CHECK (status IN (1,2))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文檔庫-快照與配圖資產';

CREATE TABLE IF NOT EXISTS doc_prd_reading_progress (
    user_id BIGINT NOT NULL,
    version_id BIGINT NOT NULL,
    page_index INT NOT NULL DEFAULT 0 COMMENT '邏輯頁序（單頁/雙頁共用同一頁模型）',
    total_pages INT NULL COMMENT '最後一次分頁的總頁數（進度百分比用）',
    percent DECIMAL(5,2) NOT NULL DEFAULT 0 COMMENT '0-100',
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, version_id),
    KEY idx_doc_prd_progress_user (user_id, updated_at),
    CONSTRAINT fk_doc_prd_progress_user FOREIGN KEY (user_id) REFERENCES sys_user (id) ON DELETE CASCADE,
    CONSTRAINT fk_doc_prd_progress_version FOREIGN KEY (version_id) REFERENCES doc_prd_version (id) ON DELETE CASCADE,
    CONSTRAINT ck_doc_prd_progress_percent CHECK (percent BETWEEN 0 AND 100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文檔庫-閱讀進度（按人×版本覆蓋）';

CREATE TABLE IF NOT EXISTS doc_prd_user_pref (
    user_id BIGINT NOT NULL PRIMARY KEY,
    view_mode VARCHAR(12) NOT NULL DEFAULT 'single' COMMENT 'single=單頁翻頁 spread=雙頁對開',
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_doc_prd_pref_user FOREIGN KEY (user_id) REFERENCES sys_user (id) ON DELETE CASCADE,
    CONSTRAINT ck_doc_prd_pref_mode CHECK (view_mode IN ('single','spread'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文檔庫-閱讀視圖偏好';

CREATE TABLE IF NOT EXISTS doc_prd_audit_event (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    entity_type VARCHAR(32) NOT NULL COMMENT 'category/product/version/annotation/asset',
    entity_id BIGINT NOT NULL,
    actor_user_id BIGINT NOT NULL,
    actor_name VARCHAR(64) NOT NULL DEFAULT '',
    action VARCHAR(64) NOT NULL COMMENT 'CREATE/UPDATE/DELETE/PUBLISH/ARCHIVE/UPLOAD/ATTACH...',
    detail VARCHAR(500) NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_doc_prd_audit_entity (entity_type, entity_id, id),
    KEY idx_doc_prd_audit_actor (actor_user_id, id),
    CONSTRAINT fk_doc_prd_audit_user FOREIGN KEY (actor_user_id) REFERENCES sys_user (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文檔庫-追加式關鍵操作審計（僅 INSERT）';
