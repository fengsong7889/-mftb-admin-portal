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
 * 團購預約单台账（只读）
 * <p>预约由券码派生（一码一条），因此保留 verifyCode 作为回查锚点：
 * 门店端从核销码列表跳预约单时，用码而不是用订单号，否则一单多码会串单。
 */
@Data
@TableName("biz_groupbuy_appointment")
public class GroupbuyAppointment {

    @TableId
    private Long id;

    /** 關聯團購訂單編號 */
    private String orderNo;

    /** 關聯核銷碼 */
    private String verifyCode;

    /** 預約單狀態：1=待確認 2=已確認 3=已完成 4=已取消 */
    private Integer appointmentStatus;

    /** 預約門店 ID（不建外键，门店停用后仍要留档） */
    private Long storeId;

    /** 門店名稱快照 */
    private String storeName;

    private String groupCode;

    private String groupName;

    private String brand;

    private Long productId;

    private String productCode;

    private String productName;

    /** 關聯規格 */
    private String specLabel;

    private String categoryName;

    private Integer activityType;

    private String saleChannel;

    private String payChannel;

    /** 預約人 */
    private String appointName;

    /** 預約人手機 */
    private String appointPhone;

    /** 預約人郵箱 */
    private String appointEmail;

    /** 通知方式（短信/電話/郵件） */
    private String notifyMethod;

    /** 平台備注 */
    private String platformRemark;

    /** 用户備注 */
    private String userRemark;

    private String userPhone;

    private String userNickname;

    private BigDecimal goodsAmount;

    private BigDecimal orderAmount;

    private BigDecimal pointsAmount;

    private BigDecimal platformSubsidy;

    private BigDecimal userPaid;

    /** 預約下單時間 */
    private LocalDateTime appointAt;

    private LocalDateTime orderedAt;

    private LocalDateTime finishedAt;

    private String updatedBy;

    @TableLogic
    private Integer deleted;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
