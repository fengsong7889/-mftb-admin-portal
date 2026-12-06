# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 365: 阅读进度增加稳定锚点与内容修订标识
-- 保留 pageIndex/totalPages 兼容旧客户端；anchor_json 为可选新字段。

ALTER TABLE doc_prd_reading_progress ADD COLUMN anchor_json VARCHAR(2000) NULL COMMENT 'ReaderAnchor JSON（稳定内容位置）' AFTER percent;
ALTER TABLE doc_prd_reading_progress ADD COLUMN content_revision VARCHAR(64) NULL COMMENT '保存时的内容修订标识' AFTER anchor_json;
