# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 364: 需求文档库批注解决状态与并发版本
-- 解决/重开由文档作者或 edit 权限者执行；显式 PUT 状态而非 toggle。

ALTER TABLE doc_prd_annotation ADD COLUMN resolved TINYINT NOT NULL DEFAULT 0 COMMENT '0未解决 1已解决' AFTER content;
ALTER TABLE doc_prd_annotation ADD COLUMN resolved_by BIGINT NULL COMMENT '解决操作人 sys_user.id' AFTER resolved;
ALTER TABLE doc_prd_annotation ADD COLUMN resolved_at DATETIME NULL AFTER resolved_by;
ALTER TABLE doc_prd_annotation ADD COLUMN state_version INT NOT NULL DEFAULT 0 COMMENT '并发版本，防旧请求覆盖新状态' AFTER resolved_at;
