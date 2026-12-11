-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 372: 存量门店业务频道违规组合收敛（同时含 1 美食外卖与 2 超市百货 → 保留 1，保留 3 团购到店）
-- 实际执行由 BizDataInitializer#normalizeStoreBizChannels 幂等完成，本脚本仅为一次性参考文档。
-- 空业务频道只告警不代填，需人工补齐。
UPDATE biz_store
SET biz_channel = CONCAT_WS(',', '1', IF(FIND_IN_SET('3', biz_channel) > 0, '3', NULL))
WHERE deleted = 0
  AND FIND_IN_SET('1', biz_channel) > 0
  AND FIND_IN_SET('2', biz_channel) > 0;
