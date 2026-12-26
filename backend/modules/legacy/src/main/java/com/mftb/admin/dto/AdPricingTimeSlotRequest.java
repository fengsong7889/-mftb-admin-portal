/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/**
 * 時段推薦計價配置新增/編輯請求
 */
@Data
public class AdPricingTimeSlotRequest {

    /** 關聯算法ID（時段推薦無算法，可空） */
    private Long algoId;

    /**
     * 時段推薦名稱（歷史字段，保留兼容存量行）。
     * <p>名称口径已统一到「广告名称」：前端不再传本字段，新增/编辑只写 adName。
     * 去掉原 @NotBlank，否则前端改传 adName 后会被校验拦住。
     */
    private String algoName;

    /** 广告名称（运营自拟，供购买页选择；时段推荐的唯一名称口径，必填） */
    @NotBlank(message = "廣告名稱不能為空")
    @Size(max = 128, message = "廣告名稱不能超過 128 個字符")
    private String adName;

    /** 活动示例图 object_key */
    @Size(max = 128, message = "圖片標識不能超過 128 個字符")
    private String exampleImg;

    /** 所属品牌 */
    private String brand;

    /** 業務頻道 */
    @NotNull(message = "業務頻道不能為空")
    private Integer channel;

    /** 預售天數（默認 7） */
    @NotNull(message = "預售天數不能為空")
    private Integer presaleDays;

    /** 商家可購範圍: all/whitelist/blacklist/category */
    private String merchantScope;

    /** 可購分類編碼數組（category 模式） */
    private List<String> allowCategories;

    /** 可購商家白名單（whitelist 模式），每項含 storeCode/groupCode/groupName/storeName */
    private List<Map<String, Object>> whitelistMerchants;

    /** 不可購商家黑名單（blacklist 模式） */
    private List<Map<String, Object>> blacklistMerchants;

    /** 分類內排除商家（category 模式） */
    private List<Map<String, Object>> categoryExcludeMerchants;

    /** 按購買天數折扣開關 */
    private Boolean daysDiscountEnabled;

    /** 按購買天數折扣梯度: [{"minDays":n,"discount":折}] */
    private List<Map<String, Object>> daysDiscountTiers;

    /** 退款開關: 1=允許退款 2=不允許 */
    private Integer refundEnabled;
    /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;NULL=舊語義(全程逐日梯度) */
    private Integer refundScope;
    /** 推廣中退款剩餘量門檻(天/時段/曝光);NULL=1 */
    private Integer minRemainUnits;
    /** 推廣中未消耗付費本金扣費比例0-100;NULL=0 */
    private Integer inProgressFeePercent;

    /** 取消扣費梯度: [{"remainDays":n,"ratio":pct}] */
    private List<Map<String, Object>> cancelFeeTiers;

    /** 服務狀態: 1=啟用 2=停用 */
    private Integer status;

    /** 備註 */
    private String remark;

    /** 時段明細（至少一個） */
    @NotEmpty(message = "請至少配置一個售卖時段")
    private List<SlotItem> slots;

    /** 時段明細條目 */
    @Data
    public static class SlotItem {
        /** 時段標識 */
        private String slotKey;
        /** 時段名稱 */
        @NotBlank(message = "時段名稱不能為空")
        private String slotName;
        /** 售卖開始時間 HH:mm */
        private String startTime;
        /** 售卖結束時間 HH:mm */
        private String endTime;
        /** 售卖價格（MOP） */
        @NotNull(message = "時段售卖價格不能為空")
        private BigDecimal price;
        /** 是否配置折扣 */
        private Boolean discountEnabled;
        /** 折扣（折，如 9.5） */
        private BigDecimal discount;
        /** 折扣時間模式: limited=限時折扣 unlimited=長期打折 */
        private String discountTimeMode;
        /** 限時折扣開始日期 YYYY-MM-DD */
        private String discountStartDate;
        /** 限時折扣結束日期 YYYY-MM-DD */
        private String discountEndDate;
    }
}
