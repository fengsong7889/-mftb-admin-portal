# Copyright (c) 2026 fengsong7889. All Rights Reserved.
# 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
# 完整许可条款见仓库根目录 LICENSE 文件。

-- 财务明细业务频道字典化参考脚本（MySQL 方言）。
-- 运行时真值：BizDataInitializer#normalizeFinDetailChannels，
-- 版本键 fin:detail-channel-dictionary-v1；本文件仅用于人工核查与离线演练。
--
-- 背景：biz_fin_detail.channel 存量只有粗业务线标签「外賣/團購」（集团级行默认外賣），
-- 无法区分美食外卖与超市百货；商家端推广金明细的业务频道筛选固定三值字典
-- （biz_channel 域：美食外賣/超市百貨/團購到店），直接按粗标签筛选会串频道。
-- 口径：订单关联行（flow_no = 订单号）按订单 RecommendChannel 回填字典标签
-- （2/NULL→美食外賣、3→超市百貨、4→團購到店）；其余粗标签行无频道归属，诚实记 '--'。
-- 只改 channel 列，不碰金额、余额、权限与数据范围；写入链同步改写字典标签
-- （AdOrderSupport.financeChannelLabel），迁移后不得再产生粗标签。

UPDATE biz_fin_detail SET channel = '團購到店'
WHERE channel IN ('外賣','團購')
  AND flow_no IN (SELECT order_no FROM biz_ad_order WHERE channel = 4);

UPDATE biz_fin_detail SET channel = '超市百貨'
WHERE channel IN ('外賣','團購')
  AND flow_no IN (SELECT order_no FROM biz_ad_order WHERE channel = 3);

UPDATE biz_fin_detail SET channel = '美食外賣'
WHERE channel IN ('外賣','團購')
  AND flow_no IN (SELECT order_no FROM biz_ad_order WHERE channel = 2 OR channel IS NULL);

UPDATE biz_fin_detail SET channel = '--'
WHERE channel IN ('外賣','團購');

-- 后置校验：不得残留粗标签
SELECT COUNT(*) AS coarse_left FROM biz_fin_detail WHERE channel IN ('外賣','團購');