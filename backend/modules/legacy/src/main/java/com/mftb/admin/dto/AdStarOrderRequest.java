package com.mftb.admin.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.LocalDate;
import java.util.List;

/**
 * 无敌星星下单请求（从推广金账户扣款）
 */
@Data
@EqualsAndHashCode(callSuper=true)
public class AdStarOrderRequest extends BillingTradeRequest {

    /** 算法ID */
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

    /** 团购商品编码：商品星星下单必填，门店订单禁传；服务端按算法协议裁决归属 */
    @Size(max = 64, message = "商品編碼過長")
    private String productId;

    /** 团购商品名称快照（仅商品订单；真实目录接入后由服务端覆盖） */
    @Size(max = 128, message = "商品名稱過長")
    private String productName;

    /** 業務頻道（1=大首頁 2=外賣頻道 3=超市百貨 4=團購到店）：定價按「算法×頻道」配置，下單/加購必須指定 */
    private Integer channel;

    /** 备注 */
    private String remark;

    /** 选购的格子列表（门店/单商品请求必填；items 多商品请求需同时携带扁平化格子，服务层统一校验非空） */
    private List<CellSelection> cells;

    /**
     * 多商品子行（仅商品星星）：一行 = 一个商品 + 它的格子；一格一商品由服务端跨行互斥裁决。
     * 与顶层 productId 二选一：items 存在时顶层商品字段禁传；存量单商品请求继续合法。
     */
    @Valid
    private List<ItemSelection> items;

    /** 商品子行选择 */
    @Data
    public static class ItemSelection {
        /** 团购商品编码：服务端按目录表裁决存在/归属/在售，不信任前端 */
        @NotBlank(message = "商品編碼不能為空")
        @Size(max = 64, message = "商品編碼過長")
        private String productId;
        /** 商品名称快照（仅作占位，服务端一律以目录表覆盖） */
        @Size(max = 128, message = "商品名稱過長")
        private String productName;
        /** 该商品的格子列表 */
        @NotEmpty(message = "商品行請至少選擇一個格子")
        private List<CellSelection> cells;
    }

    /** 格子选择 */
    @Data
    public static class CellSelection {
        /** 投放日期 */
        private LocalDate bizDate;
        /** 商圈 */
        private Integer region;
        /** 餐段时段: breakfast/lunch/afternoon/dinner/supper；商品维度固定 fullDay */
        private String mealSlot;
    }
}
