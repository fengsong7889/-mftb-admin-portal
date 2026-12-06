-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 367：标签策略版本约束兼容 v1/v2，不增加行为类型，不修改已有衰变取值。
-- 由 AdTagDecaySchema 在命名锁中核对原 CHECK 后执行；每张表原子替换约束，不留无约束窗口。
-- 当前 JSON 的升级、revision 递增和历史追加由服务事务完成；历史 v1 记录不改写。
-- 先部署兼容后端，确认旧实例退出，再启用 AD_TAG_DECAY_V2_ENABLED。
-- 回滚保留两版兼容后端及全部历史，禁止直接退回仅支持 v1 的后端。
ALTER TABLE biz_ad_tag_decay_policy
    DROP CHECK ck_ad_decay_version,
    ADD CONSTRAINT ck_ad_decay_version CHECK (schema_version IN (1, 2) AND revision >= 1);

ALTER TABLE biz_ad_tag_decay_revision
    DROP CHECK ck_ad_decay_revision,
    ADD CONSTRAINT ck_ad_decay_revision CHECK (schema_version IN (1, 2) AND revision >= 1);
