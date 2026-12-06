# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 363: 需求文档库跨文档搜索索引
-- 保存/发布/删除时幂等更新；权限在查询时过滤，索引本身不携带 ACL。

CREATE TABLE IF NOT EXISTS doc_prd_search_index (
  id            BIGINT AUTO_INCREMENT PRIMARY KEY,
  version_id    BIGINT NOT NULL COMMENT 'doc_prd_version.id',
  section_title VARCHAR(200) NOT NULL DEFAULT '',
  block_type    VARCHAR(16) NOT NULL DEFAULT '' COMMENT 'h3/p/li/quote/table/image/math/annotation',
  search_text   MEDIUMTEXT NOT NULL COMMENT '纯文本投影（不含图片地址/LaTeX源码annotation）',
  anchor_json   VARCHAR(2000) NOT NULL DEFAULT '{}' COMMENT 'ReaderAnchor JSON',
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_prd_si_version (version_id),
  FULLTEXT KEY ft_prd_si_text (search_text) WITH PARSER ngram,
  CONSTRAINT fk_prd_si_version FOREIGN KEY (version_id) REFERENCES doc_prd_version(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文档库·跨文档搜索索引';
