# Copyright (c) 2027 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 429: 标签计分策略新增「内容化供给画像（商家冷启动）」可选布尔键（契约扩展，无 DDL、无数据迁移）
-- ---------------------------------------------------------------------------
-- 业务口径：投流广告纯化（探索移出投流）后，商家冷启动不再用手动预留配额，改用内容化推导——
--   从商家商品目录的标准标签统计各标签出现商品数，TF（标签商品数÷商品总数）×IDF（热度惩罚）归一，
--   突出有辨识度的标签。内容/行为分离：仅商家无成交有效标签时用内容画像参与匹配（潜在供给），
--   不污染成交供给热度/tagHeat；成交积累后过渡到行为画像。真实推导在外部执行端，本仓定契约＋试算。
-- 契约要点（前后端同口径，新键只加不改）：
--   1) biz_ad_tag_decay_policy.config_json 的 channelValues.{1,2,3} 内新增可选布尔键
--      merchantContentProfileEnabled（缺席/null/false＝不启用＝现行为；true＝启用）；
--   2) 读取 tolerant：键缺席或 null 均视为不启用；既有必填键校验不变；
--   3) 写入规则：非 true（null/false）一律省略键 —— 存储文档形状回到改造前，保证代码回退安全；
--   4) 不 bump schemaVersion（v3 内加键），DEFAULTS / v3Defaults 不变。
-- 本文件仅作参考文档：无 DDL、无启动期自动迁移任务，故不在 catalog.json 登记自动执行条目。
-- 回滚：开关设 false/省略键（形状复原）或经 biz_ad_tag_decay_revision 不可变历史读旧版保存。
-- ---------------------------------------------------------------------------
-- 只读核验示例（人工执行，非迁移脚本；JSON 路径数字键必须双引号包裹）：
SELECT JSON_EXTRACT(config_json, '$."channelValues"."1"."merchantContentProfileEnabled"') AS content_profile,
       revision, schema_version
FROM biz_ad_tag_decay_policy
WHERE id = 1;