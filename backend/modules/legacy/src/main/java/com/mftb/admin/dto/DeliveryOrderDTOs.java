/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.math.BigDecimal;
import java.util.List;

/**
 * 外卖到家订单域 DTO（訂單列表 / 退款訂單 台账 + 退款理由配置）
 * <p>订单与退款单是只读台账，本批不提供写接口；因此这里只有 Query/VO，
 * 没有 OrderRequest——留个空壳反而会让后来人以为可以写。
 */
public final class DeliveryOrderDTOs {

    private DeliveryOrderDTOs() {
    }

    /** 订单列表查询条件（筛选项对齐源系统 5 项） */
    @Data
    public static class OrderQuery {
        private long page = 1;
        private long size = 10;
        /** 业务频道：1=美食外送 2=超市百货 */
        @Min(value = 1, message = "頻道取值非法")
        @Max(value = 2, message = "頻道取值非法")
        private Integer channel;
        private String orderNo;
        private String orderSeq;
        /** 下單用户手機號（后 4 位也可匹配） */
        private String userPhone;
        /** 集團名稱/集團ID */
        private String groupKeyword;
        /** 門店名稱/門店ID */
        private String storeKeyword;
        /** 订单状态：1=待接单 2=配送中 3=已完成 4=已取消 */
        @Min(value = 1, message = "訂單狀態取值非法")
        @Max(value = 4, message = "訂單狀態取值非法")
        private Integer orderStatus;
        /** 售后状态：0=无 1=退款中 2=已退款 3=退款拒绝 */
        @Min(value = 0, message = "售後狀態取值非法")
        @Max(value = 3, message = "售後狀態取值非法")
        private Integer afterSaleStatus;
        /** 下单时间起/迄（yyyy-MM-dd） */
        private String orderedFrom;
        private String orderedTo;
    }

    /** 订单列表/详情视图（时间统一 yyyy-MM-dd HH:mm:ss） */
    @Data
    public static class OrderVO {
        private Long id;
        private String orderNo;
        private String orderSeq;
        private Long groupId;
        private String groupCode;
        private String groupName;
        private Long storeId;
        private String storeCode;
        private String storeName;
        private Integer channel;
        private String brand;
        private Integer preOrder;
        private String userPhone;
        private String orderedAt;
        private String finishedAt;
        private BigDecimal amount;
        private BigDecimal merchantDiscount;
        private BigDecimal platformDiscount;
        private BigDecimal deliveryFee;
        private BigDecimal freeDeliveryFee;
        private Integer deliveryMode;
        private Integer deliveryType;
        private String acceptedAt;
        private String readyAt;
        private Integer readyOvertimeMinutes;
        private Integer finishOvertimeMinutes;
        private Integer orderStatus;
        private Integer afterSaleStatus;
        /** 关联退款单号（列表页「查看退款」跳转用，无退款为 null） */
        private String refundNo;
    }

    /** 退款单查询条件 */
    @Data
    public static class RefundQuery {
        private long page = 1;
        private long size = 10;
        @Min(value = 1, message = "頻道取值非法")
        @Max(value = 2, message = "頻道取值非法")
        private Integer channel;
        /** 关键字：订单编号 / 退款单号 / 门店名称 / 集团名称 / 退款原因 */
        private String keyword;
        private String appliedFrom;
        private String appliedTo;
    }

    /** 退款单视图 */
    @Data
    public static class RefundVO {
        private Long id;
        private String refundNo;
        private Long orderId;
        private String orderNo;
        private Long groupId;
        private String groupCode;
        private String groupName;
        private Long storeId;
        private String storeCode;
        private String storeName;
        private Integer channel;
        private Integer refundType;
        private String refundReason;
        private BigDecimal refundAmount;
        private Integer arrivalStatus;
        private String appliedAt;
        private String finishedAt;
        /** 处理经过（详情页时间线） */
        private List<ProcessStep> processLog;
    }

    /** 退款处理经过一条 */
    @Data
    public static class ProcessStep {
        private String actor;
        private String action;
        private String note;
        private String at;
    }

    /** 退款理由新增/编辑请求 */
    @Data
    public static class RefundReasonRequest {
        @NotBlank(message = "退款理由不能為空")
        @Size(max = 128, message = "退款理由不能超過 128 個字符")
        private String reasonZh;
        @Size(max = 128, message = "英文理由不能超過 128 個字符")
        private String reasonEn;
        /** 责任归属：1=商家 2=平台 3=用户 */
        @Min(value = 1, message = "責任歸屬取值非法")
        @Max(value = 3, message = "責任歸屬取值非法")
        private Integer liability;
        /** 适用退款类型：1=全额 2=部分 */
        @Min(value = 1, message = "退款類型取值非法")
        @Max(value = 2, message = "退款類型取值非法")
        private Integer refundType;
        private Integer sortOrder;
        private Integer status;
    }

    /** 退款理由视图 */
    @Data
    public static class RefundReasonVO {
        private Long id;
        private String reasonZh;
        private String reasonEn;
        private Integer liability;
        private Integer refundType;
        private Integer sortOrder;
        private Integer status;
        private String updatedBy;
        private String updatedAt;
    }
}
