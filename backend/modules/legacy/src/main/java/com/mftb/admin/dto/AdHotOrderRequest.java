package com.mftb.admin.dto;

import jakarta.validation.Valid;
import lombok.EqualsAndHashCode;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

import java.time.LocalDate;
import java.util.List;

/**
 * 人气商家下单请求（从推广金账户扣款）
 */
@Data
@EqualsAndHashCode(callSuper=true)
public class AdHotOrderRequest extends BillingTradeRequest {

    /** 算法ID */
    @NotNull(message = "算法不能為空")
    private Long algoId;

    /** 购买集团ID（关联推广金账户） */
    @NotBlank(message = "購買集團不能為空")
    private String groupCode;

    /** 购买门店ID */
    private String storeCode;

    /** 归属BD */
    private String bdEmpId;

    /** 备注 */
    private String remark;

    /** 赠送天数抵扣（来自赠送管理发放的余额） */
    @Min(value = 0, message = "贈送天數不能為負數")
    private Integer giftDays;

    /** 人气商家的 algoId 是定价主键；v2 显式 pricingId 必须与其一致。 */
    private Long pricingId;

    /** 选购的格子列表（皮肤 x 日期） */
    @NotEmpty(message = "請至少選擇一個格子")
    @Valid
    private List<@NotNull CellSelection> cells;

    /** 格子选择 */
    @Data
    public static class CellSelection {
        /** 投放日期 */
        @NotNull(message = "投放日期不能為空")
        private LocalDate bizDate;
        /** 皮肤名称 */
        @NotBlank(message = "皮膚名稱不能為空")
        private String skinName;
    }
}
