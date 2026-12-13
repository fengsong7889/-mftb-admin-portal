-- Copyright (c) 2026 fengsong7889. All Rights Reserved.
-- 本文件属专有软件组成部分，完整许可见根目录 LICENSE。
-- 380: 商家中台批次2 外卖到家 订单域建表（订单台账 / 退款单台账 / 退款理由配置）
-- 实际执行由 BizDataInitializer#createDeliveryOrderTables 幂等完成（先查 INFORMATION_SCHEMA 再 CREATE TABLE），
-- 本脚本仅为一次性参考文档；生产禁止 DROP，仅 ADD/CREATE。
--
-- 订单与退款单按「只读台账」口径建表：本批不提供状态流转写接口（发起退款/审核在源系统属商家端与客服域），
-- 因此金额列一律 DECIMAL(12,2)（禁 float），集团/门店/业务类型存下单时快照——订单是历史事实，
-- 门店改名或换集团后回看订单不能变。

CREATE TABLE IF NOT EXISTS biz_delivery_order (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  order_no VARCHAR(32) NOT NULL COMMENT '订单编号',
  order_seq VARCHAR(32) NULL COMMENT '订单序号（门店内日流水号）',
  group_id BIGINT NOT NULL COMMENT '集团主键',
  group_code VARCHAR(32) NULL COMMENT '集团编码快照',
  group_name VARCHAR(64) NULL COMMENT '集团名称快照',
  store_id BIGINT NOT NULL COMMENT '门店主键',
  store_code VARCHAR(32) NULL COMMENT '门店编码快照',
  store_name VARCHAR(64) NULL COMMENT '门店名称快照',
  channel TINYINT NOT NULL DEFAULT 1 COMMENT '业务频道：1=美食外送 2=超市百货 3=团购到店（本表只用 1/2）',
  brand VARCHAR(64) NULL COMMENT '所属品牌快照',
  pre_order TINYINT NOT NULL DEFAULT 0 COMMENT '是否预订单：1=是 0=否',
  user_phone VARCHAR(32) NULL COMMENT '下单用户手机号',
  ordered_at DATETIME NULL COMMENT '下单时间',
  finished_at DATETIME NULL COMMENT '完成时间',
  amount DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT '订单金额',
  merchant_discount DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT '商家优惠',
  platform_discount DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT '平台优惠',
  delivery_fee DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT '配送费',
  free_delivery_fee DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT '减免配送费',
  delivery_mode TINYINT NULL COMMENT '配送方式：1=商家自送 2=平台配送 3=用户自取',
  delivery_type TINYINT NULL COMMENT '配送类型：1=即时 2=预约',
  accepted_at DATETIME NULL COMMENT '商家接单时间',
  ready_at DATETIME NULL COMMENT '出餐/拣货时间',
  ready_overtime_minutes INT NOT NULL DEFAULT 0 COMMENT '出餐/拣货超时（分钟，0=未超时）',
  finish_overtime_minutes INT NOT NULL DEFAULT 0 COMMENT '订单完成超时（分钟）',
  order_status TINYINT NOT NULL DEFAULT 1 COMMENT '订单状态：1=待接单 2=配送中 3=已完成 4=已取消',
  after_sale_status TINYINT NOT NULL DEFAULT 0 COMMENT '售后状态：0=无 1=退款中 2=已退款 3=退款拒绝',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  UNIQUE KEY uk_delivery_order_no (order_no),
  KEY idx_delivery_order_store (store_id),
  KEY idx_delivery_order_group (group_id),
  KEY idx_delivery_order_channel_time (channel, ordered_at),
  KEY idx_delivery_order_status (order_status, after_sale_status),
  KEY idx_delivery_order_user_phone (user_phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='外卖到家订单台账（只读）';

CREATE TABLE IF NOT EXISTS biz_delivery_refund_order (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  refund_no VARCHAR(32) NOT NULL COMMENT '退款单号',
  order_id BIGINT NOT NULL COMMENT '主订单主键（关联 biz_delivery_order.id）',
  order_no VARCHAR(32) NULL COMMENT '主订单编号快照',
  group_id BIGINT NOT NULL COMMENT '集团主键',
  group_code VARCHAR(32) NULL COMMENT '集团编码快照',
  group_name VARCHAR(64) NULL COMMENT '集团名称快照',
  store_id BIGINT NOT NULL COMMENT '门店主键',
  store_code VARCHAR(32) NULL COMMENT '门店编码快照',
  store_name VARCHAR(64) NULL COMMENT '门店名称快照',
  channel TINYINT NOT NULL DEFAULT 1 COMMENT '业务频道：1=美食外送 2=超市百货',
  refund_type TINYINT NOT NULL DEFAULT 1 COMMENT '退款类型：1=全额退款 2=部分退款',
  refund_reason VARCHAR(255) NULL COMMENT '退款原因（用户提交的自由文本）',
  refund_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT '退款金额',
  arrival_status TINYINT NOT NULL DEFAULT 1 COMMENT '退款到账状态：1=处理中 2=已到账 3=到账失败',
  applied_at DATETIME NULL COMMENT '退款申请时间',
  finished_at DATETIME NULL COMMENT '退款完成时间',
  process_log TEXT NULL COMMENT '处理经过 JSON 数组 [{actor,action,note,at}]',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  UNIQUE KEY uk_delivery_refund_no (refund_no),
  KEY idx_delivery_refund_order (order_id),
  KEY idx_delivery_refund_store (store_id),
  KEY idx_delivery_refund_channel_time (channel, applied_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='外卖到家退款单台账（只读）';

-- 退款理由是配置项（源系统本页有新增/编辑/停用/删除），不是台账
CREATE TABLE IF NOT EXISTS biz_delivery_refund_reason (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID',
  reason_zh VARCHAR(128) NOT NULL COMMENT '退款理由（中文）',
  reason_en VARCHAR(128) NULL COMMENT '退款理由（英文）',
  liability TINYINT NOT NULL DEFAULT 1 COMMENT '责任归属：1=商家 2=平台 3=用户',
  refund_type TINYINT NOT NULL DEFAULT 1 COMMENT '适用退款类型：1=全额退款 2=部分退款',
  sort_order INT NOT NULL DEFAULT 0 COMMENT '排序编号',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=启用 2=停用',
  updated_by VARCHAR(64) NULL COMMENT '更新人',
  deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  UNIQUE KEY uk_delivery_refund_reason (reason_zh),
  KEY idx_delivery_refund_reason_status (status, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='外卖退款理由配置';
