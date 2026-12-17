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
 * 團購核銷码台账（只读）
 * <p>一单可多码（一次买 N 份产 N 张券），故独立成表而不是在订单行放一个 code 列。
 * 不做核销/撤销写操作：核销动作发生在门店端或第三方回传，本入口只呈现结果。
 */
@Data
@TableName("biz_groupbuy_verification")
public class GroupbuyVerification {

    @TableId
    private Long id;

    /** 核銷碼 */
    private String verifyCode;

    /** 核銷碼狀態：1=未核銷 2=已核銷 3=已過期 4=已退款 */
    private Integer codeStatus;

    /** 券碼類型：1=套餐券 2=代金券 3=次卡 4=預約券 */
    private Integer codeType;

    /** 核銷記錄編號（第三方核销回传） */
    private String recordNo;

    /** 是否第三方核銷：1=是 0=否 */
    private Integer thirdParty;

    /** 是否撤銷核銷：1=是 0=否 */
    private Integer revoked;

    /** 核銷次數 */
    private Integer verifyCount;

    /** 所屬訂單編號 */
    private String orderNo;

    /** 核銷門店主鍵（業務系統回傳；無歸屬為 NULL——該核銷不計入門店級核銷梯度，也不能當作真實 0 份） */
    private Long storeId;

    /** 核銷門店名稱快照 */
    private String storeName;

    private String groupCode;

    private String groupName;

    private String brand;

    private Long productId;

    private String productCode;

    private String productName;

    private String productType;

    private String categoryName;

    /** 活動類型：1=团购 2=秒杀 3=预售 */
    private Integer activityType;

    private String saleChannel;

    private String payChannel;

    private String userPhone;

    private String userNickname;

    private BigDecimal goodsAmount;

    private BigDecimal orderAmount;

    private BigDecimal pointsAmount;

    private BigDecimal platformSubsidy;

    private BigDecimal userPaid;

    /** 券碼有效期開始 */
    private LocalDateTime validStart;

    /** 券碼有效期結束 */
    private LocalDateTime validEnd;

    /** 核銷時間 */
    private LocalDateTime verifiedAt;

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
