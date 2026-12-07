# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 368: 需求文档库·版本浏览记录（追加式流水）。
-- 口径：
-- 1) 每次打开阅读页记一条（服务层按 user×version 时间窗去重），本表只 INSERT，禁止 UPDATE/DELETE。
-- 2) 姓名/工号在服务端写入时从 sys_user 快照落库，不信任前端传值；随版本删除级联清理。
-- 3) viewed_at 精确到秒（DATETIME），列表按 viewed_at DESC, id DESC 稳定倒序。
-- 4) 计数走 (version_id, viewed_at, id) 覆盖索引 COUNT(*)；量大时再引计数缓存，本期不预聚合。

CREATE TABLE IF NOT EXISTS doc_prd_version_view (
    id         BIGINT AUTO_INCREMENT PRIMARY KEY,
    version_id BIGINT NOT NULL COMMENT 'doc_prd_version.id',
    user_id    BIGINT NOT NULL COMMENT 'sys_user.id（取自 JWT，非前端传值）',
    user_name  VARCHAR(64) NOT NULL DEFAULT '' COMMENT '姓名快照',
    emp_id     VARCHAR(32) NOT NULL DEFAULT '' COMMENT '工号快照（sys_user.emp_id）',
    viewed_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '浏览时间（精确到秒）',
    KEY idx_prd_view_version_time (version_id, viewed_at, id),
    KEY idx_prd_view_user (user_id),
    CONSTRAINT fk_prd_view_version FOREIGN KEY (version_id) REFERENCES doc_prd_version (id) ON DELETE CASCADE,
    CONSTRAINT fk_prd_view_user FOREIGN KEY (user_id) REFERENCES sys_user (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文档库·版本浏览流水';
