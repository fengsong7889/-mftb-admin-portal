/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.entity;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * 外卖退款单台账（商家中台批次2，只读）
 * <p>处理经过以 JSON 数组存 TEXT，供详情页展示；主订单快照冗余一份，
 * 使退款列表不必回查主订单也能按集团/门店筛选。
 */
@Data
@TableName("biz_delivery_refund_order")
public class DeliveryRefundOrder {

    @TableId
    private Long id;

    /** 退款单号 */
    private String refundNo;

    /** 主订单主键 */
    private Long orderId;

    /** 主订单编号快照 */
    private String orderNo;

    /** 集团主键 */
    private Long groupId;

    /** 集团编码快照 */
    private String groupCode;

    /** 集团名称快照 */
    private String groupName;

    /** 门店主键 */
    private Long storeId;

    /** 门店编码快照 */
    private String storeCode;

    /** 门店名称快照 */
    private String storeName;

    /** 业务频道：1=美食外送 2=超市百货 */
    private Integer channel;

    /** 退款类型：1=全额退款 2=部分退款 */
    private Integer refundType;

    /** 退款原因（用户提交文本） */
    private String refundReason;

    /** 退款金额 */
    private BigDecimal refundAmount;

    /** 退款到账状态：1=处理中 2=已到账 3=到账失败 */
    private Integer arrivalStatus;

    /** 退款申请时间 */
    private LocalDateTime appliedAt;

    /** 退款完成时间 */
    private LocalDateTime finishedAt;

    /** 处理经过 JSON 数组 [{actor,action,note,at}] */
    private String processLog;

    /** 逻辑删除 */
    @TableLogic
    private Integer deleted;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
