# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 362: 需求文档库阅读收藏与书签
-- 收藏按人×产品线，书签按人×版本×锚点；均不授予权限，打开仍需正常 view 校验。

CREATE TABLE IF NOT EXISTS doc_prd_favorite (
  user_id    BIGINT NOT NULL COMMENT 'sys_user.id',
  product_id BIGINT NOT NULL COMMENT 'doc_prd_product.id',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, product_id),
  KEY idx_prd_fav_user (user_id, created_at),
  CONSTRAINT fk_prd_fav_user FOREIGN KEY (user_id) REFERENCES sys_user(id),
  CONSTRAINT fk_prd_fav_product FOREIGN KEY (product_id) REFERENCES doc_prd_product(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文档库·用户收藏产品线';

CREATE TABLE IF NOT EXISTS doc_prd_bookmark (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id     BIGINT NOT NULL COMMENT 'sys_user.id',
  version_id  BIGINT NOT NULL COMMENT 'doc_prd_version.id',
  anchor_json VARCHAR(2000) NOT NULL COMMENT 'ReaderAnchor JSON',
  label       VARCHAR(200) NOT NULL DEFAULT '' COMMENT '用户自定义标签',
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_prd_bm_user_ver (user_id, version_id, created_at),
  CONSTRAINT fk_prd_bm_user FOREIGN KEY (user_id) REFERENCES sys_user(id),
  CONSTRAINT fk_prd_bm_version FOREIGN KEY (version_id) REFERENCES doc_prd_version(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求文档库·版本书签';
