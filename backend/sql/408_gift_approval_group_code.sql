# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 408: 存量赠送审批流程 group_code 归一（集团主键 → 集团业务编码）
-- 仅为参考文档；实际执行由 BizDataInitializer.normalizeGiftApprovalGroupCodes
-- 以 versionKey=biz:gift-approval-group-code-v1 幂等完成（含后置校验）。
--
-- 背景：GiftServiceImpl 早先写流程时把 biz_merchant_group.id 塞进了 group_code，
-- 而审批中心的列表与详情都按数据范围过滤 group_code（sys_data_authorization.group_code
-- 存的是 JT 编码）。结果除超管外，被配置为节点审批人的员工在审批中心永远看不到赠送流程。

-- 等价的一次性修数（MySQL 8 方言，人工执行前务必先跑核对再 UPDATE）：
SELECT a.flow_no, a.group_code AS stale_group_id, g.group_code AS target_group_code
FROM biz_fin_approval a
JOIN biz_merchant_group g ON g.id = CAST(a.group_code AS UNSIGNED)
WHERE a.approval_type = 'gift'
  AND a.group_code REGEXP '^[0-9]+$';

UPDATE biz_fin_approval a
JOIN biz_merchant_group g ON g.id = CAST(a.group_code AS UNSIGNED)
SET a.group_code = g.group_code
WHERE a.approval_type = 'gift'
  AND a.group_code REGEXP '^[0-9]+$';

-- 回滚：Java 迁移会打印「旧 group_code（即集團主鍵）→ 新编码」清单，按清单反查 flow_no 即可回填；
-- 本脚本不做 DROP/TRUNCATE，也不触碰 recharge/transfer/deduct/merge 四类财务流程。
