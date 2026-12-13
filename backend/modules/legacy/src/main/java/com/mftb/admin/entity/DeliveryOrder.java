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
 * 外卖到家订单台账（商家中台批次2，只读）
 * <p>集团与门店的名称/编码是下单时快照：门店改名或换集团后回看历史订单不能变。
 * 本批不提供状态流转写接口（发起退款、审核在源系统属商家端与客服域），
 * 因此本实体只被查询侧使用，写入留给商家端/客服域接入。
 */
@Data
@TableName("biz_delivery_order")
public class DeliveryOrder {

    @TableId
    private Long id;

    /** 订单编号 */
    private String orderNo;

    /** 订单序号（门店内日流水号） */
    private String orderSeq;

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

    /** 所属品牌快照 */
    private String brand;

    /** 是否预订单：1=是 0=否 */
    private Integer preOrder;

    /** 下单用户手机号 */
    private String userPhone;

    /** 下单时间 */
    private LocalDateTime orderedAt;

    /** 完成时间 */
    private LocalDateTime finishedAt;

    /** 订单金额 */
    private BigDecimal amount;

    /** 商家优惠 */
    private BigDecimal merchantDiscount;

    /** 平台优惠 */
    private BigDecimal platformDiscount;

    /** 配送费 */
    private BigDecimal deliveryFee;

    /** 减免配送费 */
    private BigDecimal freeDeliveryFee;

    /** 配送方式：1=商家自送 2=平台配送 3=用户自取 */
    private Integer deliveryMode;

    /** 配送类型：1=即时 2=预约 */
    private Integer deliveryType;

    /** 商家接单时间 */
    private LocalDateTime acceptedAt;

    /** 出餐/拣货时间 */
    private LocalDateTime readyAt;

    /** 出餐/拣货超时（分钟，0=未超时） */
    private Integer readyOvertimeMinutes;

    /** 订单完成超时（分钟） */
    private Integer finishOvertimeMinutes;

    /** 订单状态：1=待接单 2=配送中 3=已完成 4=已取消 */
    private Integer orderStatus;

    /** 售后状态：0=无 1=退款中 2=已退款 3=退款拒绝 */
    private Integer afterSaleStatus;

    /** 逻辑删除 */
    @TableLogic
    private Integer deleted;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
