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
 * 團購訂單台账（只读）
 * <p>集团/门店/商品/类目一律存快照：源系统列表就是这个口径，主数据改名不回写历史订单。
 * 状态列只用于展示与筛选，本批不提供状态流转接口（拆分方案 §九 第 4 条拍定「只读台账」）。
 */
@Data
@TableName("biz_groupbuy_order")
public class GroupbuyOrder {

    @TableId
    private Long id;

    /** 訂單編號 */
    private String orderNo;

    /** 訂單狀態：1=待付款 2=已支付 3=已完成 4=退款中 5=已退款 6=已取消 */
    private Integer orderStatus;

    /** 活動類型：1=团购 2=秒杀 3=预售 */
    private Integer activityType;

    /** 集團編碼快照（多集团逗号分隔） */
    private String groupCode;

    /** 集團名稱快照（多集团逗号分隔） */
    private String groupName;

    /** 渠道品牌 */
    private String brand;

    private Long productId;

    /** 商品編號快照 */
    private String productCode;

    /** 商品名稱快照 */
    private String productName;

    /** 商品類型快照 */
    private String productType;

    /** 商品類目快照 */
    private String categoryName;

    /** 銷售平台 */
    private String salePlatform;

    /** 交易渠道 */
    private String payChannel;

    /** 下單用户手機號 */
    private String userPhone;

    /** 用户暱稱 */
    private String userNickname;

    /** 商品總金額 */
    private BigDecimal goodsAmount;

    /** 訂單金額 */
    private BigDecimal orderAmount;

    /** 抵扣積分 */
    private Integer pointsDeduct;

    /** 抵扣金額 */
    private BigDecimal pointsAmount;

    /** 平台補貼 */
    private BigDecimal platformSubsidy;

    /** 用户實付 */
    private BigDecimal userPaid;

    /** 下單時間 */
    private LocalDateTime orderedAt;

    /** 完成時間 */
    private LocalDateTime finishedAt;

    /** 最后更新人 */
    private String updatedBy;

    /** 逻辑删除 */
    @TableLogic
    private Integer deleted;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
