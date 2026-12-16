# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 398: 商家端 APP 免登入驻申请的集团占位（待分配集團）
--
-- 背景：biz_store.group_id 为 NOT NULL，而商家端 APP 提交的入驻申请在提交时还没有真实集团。
-- 口径（2026-12-16 用户定版）：申请先挂在保留集团 JT000000「待分配集團」上，
-- 运营在「商家入驻」菜单跟进后再把门店改挂到真实集团。
--
-- 说明：本文件是**一次性参考文档**，实际幂等由 Java 迁移
-- （BizDataInitializer#seedPendingAssignGroup，versionKey = biz:merchant-pending-group-v1.0）保证。
-- group_code 取 JT000000，落在 BizSeqService 自增起点（JT000001）之前，不会与真实集团撞号。

INSERT INTO biz_merchant_group (group_code, group_name, source_channel, deleted)
SELECT 'JT000000', '待分配集團', 'platform', 0 FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM biz_merchant_group WHERE group_code = 'JT000000');
