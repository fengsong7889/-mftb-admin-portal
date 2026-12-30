package com.mftb.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * 投流广告下单请求（从推广金账户扣款，支持赠送天数抵扣）
 * <p>
 * 购买方式二选一：
 * - tier: 传 tierId（预设档位），曝光/价格由服务端从定价配置读取；
 * - custom: 传 impressions（自定义曝光数量），按阶梯单价服务端计价。
 */
@Data
@EqualsAndHashCode(callSuper=true)
public class AdTrafficOrderRequest extends BillingTradeRequest {

    /** 投流定价配置ID（biz_ad_pricing_traffic.id，即某算法某业务频道的定价） */
    @NotNull(message = "定價配置不能為空")
    private Long pricingId;

    /** 购买方式: tier=预设档位 custom=自定义数量 */
    @NotBlank(message = "購買方式不能為空")
    private String mode;

    /** 档位ID（mode=tier 时必填） */
    private Long tierId;

    /** 自定义曝光次数（mode=custom 时必填） */
    private Integer impressions;

    /** 投流时段: business=主营时段投流 allday=全天投流 */
    private String deliverySlot;

    /**
     * 起投日（可空=今天，即购买即投）。
     * <p>不允许早于今天，也不允许超过今天 + 7 天：预约过远会让定价、门店状态与推广金长期挂账。
     */
    private LocalDate promoStartDate;

    /** 精确起投时刻（澳门业务时间 UTC+08:00），仅全天预约使用；可空兼容旧的按日期下单。 */
    private LocalDateTime promoStartAt;

    /**
     * 下单入口业务线：delivery=外卖到家（仅美食外卖/超市百货） groupBuy=团购到店（仅团购到店）。
     * <p>可空；传了就必须与定价频道匹配。频道归属的最终裁决仍以门店实际开通的业务频道为准，
     * 本字段只是把前端 Tab 收窄的口径镜像到服务端，防止跨业务场景售卖。
     */
    private String entryLine;

    /** 购买集团ID（关联推广金账户） */
    @NotBlank(message = "集團不能為空")
    private String groupCode;

    /** 购买门店编码 */
    private String storeCode;

    /**
     * 推广对象（1=門店 / 2=商品）。可空：不传时服务端按定价行的 target_type 回填，
     * 传了但与定价行不一致会直接拒绝（不信任前端传的 target）。
     * 团购到店商品投流写 2，门店投流写 1 或不传；外卖旧链路不传保持旧行为。
     */
    private Integer targetType;

    /**
     * 团购商品编码（仅 targetType=2 使用）。商品订单必传，服务端从 biz_groupbuy_product
     * 回取商品名称写入订单快照；门店订单禁传，防止同单同时挂门店与商品两个主体。
     */
    private String productId;

    /** 归属BD */
    private String bdEmpId;

    /**
     * 赠送曝光次数抵扣（投流按曝光计价：赠送名额的单位就是「曝光次数」）。
     * <p>抵扣金额 = 赠送次数 × 订单折后单价（折后总额 ÷ 购买曝光），不超过订单金额，也不超过购买曝光数。
     * 不再按「赠送天数 × 每日折算价值」折算——投流没有天数维度，按天折算会让赠送额度变成不可控的曝光量。
     */
    private Integer giftImpressions;

    /** 备注 */
    private String remark;
}
