# Copyright (c) 2027 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 428: 标签计分策略新增「计分窗口」可选键（契约扩展，无 DDL、无数据迁移）
-- ---------------------------------------------------------------------------
-- 业务口径：源头计分改造（外卖到家投流先行）。有效分上限裁定为「单标签」护栏（每个标签各自
--   min(计分, 上限)，非全店共享池、非预算；投流预算由流量包剩余次数硬约束）。新增滑动计分窗口：
--   开启后有效分 = 近 W 天已完成且未退款订单加分之和，按单标签上限截断；线性衰减与无新增清理被旁路
--   （窗口即遗忘机制，历史爆品出窗即归零，新品凭近期真实销售起量）。留空/缺席 = 不启用 = 现行为。
-- 契约要点（前后端同口径，新键只加不改）：
--   1) biz_ad_tag_decay_policy.config_json 的 channelValues.{1,2,3} 内新增可选键
--      merchantScoreWindowDays / userScoreWindowDays（整数 1–365 天）；
--   2) biz_ad_product_tag_policy.config_json 的 values 内新增可选键 productScoreWindowDays（1–365）；
--   3) 读取 tolerant：键缺席或 null 均视为不启用；既有必填键（衰变 8 项 / 商品 5 项）校验不变；
--   4) 写入规则：null 一律省略键 —— 存储文档形状回到改造前，保证代码回退安全；
--   5) 不 bump schemaVersion（v3 内加键），DEFAULTS / v3Defaults 不变，迁移后行为与改造前一致。
-- 本文件仅作参考文档：无 DDL、无启动期自动迁移任务，故不在 catalog.json 登记自动执行条目
--   （catalog 的 JAVA 条目需真实 executor、SQL 条目需打包资源；本改动是运行时 tolerant 校验，
--    向后兼容，旧文档无需回填）。幂等与就绪由既有 AdTagDecaySchema / ProductTagScoringPolicySchema 保证。
-- 灰度：v3 三频道天然独立，先频道 1（美食外卖）、后频道 3（团购到店，W 建议 60–90 起步，计分事件=核销）。
-- 回滚：窗口设 null（键缺席，形状复原）或经 biz_ad_tag_decay_revision 不可变历史读旧版经 expectedRevision 保存。
-- ---------------------------------------------------------------------------
-- 只读核验示例（人工执行，非迁移脚本；JSON 路径数字键必须双引号包裹，否则静默返回 NULL）：
-- 查看美食外卖频道当前窗口键（缺席返回 NULL = 不启用）：
SELECT JSON_EXTRACT(config_json, '$."channelValues"."1"."merchantScoreWindowDays"') AS merchant_window,
       JSON_EXTRACT(config_json, '$."channelValues"."1"."userScoreWindowDays"')     AS user_window,
       revision, schema_version
FROM biz_ad_tag_decay_policy
WHERE id = 1;

-- 查看商品策略窗口键（缺席返回 NULL = 不启用）：
SELECT JSON_EXTRACT(config_json, '$."values"."productScoreWindowDays"') AS product_window,
       revision, schema_version
FROM biz_ad_product_tag_policy
WHERE id = 1;