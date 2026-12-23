package com.mftb.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.LocalDate;
import java.util.List;

/**
 * 金字招牌下单请求（从推广金账户扣款）
 */
@Data
@EqualsAndHashCode(callSuper=true)
public class AdSignboardOrderRequest extends BillingTradeRequest {

    /** 算法ID（用于按「算法×頻道」定位定价；订单主表 algoId 存的才是定价配置ID） */
    @NotNull(message = "算法不能為空")
    private Long algoId;

    /**
     * 定价ID（购买页按广告名称选方案时传）。
     * <p>同算法同频道允许多条定价同时启用，不传则回落「算法+频道取启用中定价」的旧口径。
     */
    private Long pricingId;

    /** 购买集团ID（关联推广金账户） */
    @NotBlank(message = "購買集團不能為空")
    private String groupCode;

    /** 购买门店ID */
    private String storeCode;

    /** 归属BD */
    private String bdEmpId;

    /** 業務頻道（1=大首頁 2=外賣頻道 3=超市百貨 4=團購到店）：定價按「算法×頻道」配置，下單必須指定 */
    private Integer channel;

    /** 备注 */
    private String remark;

    /** 赠送天数抵扣（来自赠送管理发放的余额） */
    private Integer giftDays;

    /** 选购的格子列表（标签 x 日期） */
    @NotEmpty(message = "請至少選擇一個格子")
    private List<CellSelection> cells;

    /** 格子选择 */
    @Data
    public static class CellSelection {
        /** 投放日期 */
        private LocalDate bizDate;
        /** 标签类型（hot/popular/sales/rating/repurchase/favorites/customers） */
        private String labelType;
        /** 场景（all_macau/all_macau_category/district/district_category/null，对比类标签必传，统计类不传） */
        private String scenario;
    }
}
