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
 * 推广广告订单主实体（共享核心层，对应「订单列表/详情」）
 */
@Data
@TableName("biz_ad_order")
public class AdOrder {

    @TableId
    private Long id;

    /** 订单编号: 按编号生成规则 ad_order_* 生成（如 DDWD202608120000） */
    private String orderNo;

    /** 算法类型快照 */
    private Integer algoType;

    /** 算法ID（关联 biz_ad_algorithm.id） */
    private Long algoId;

    /** 算法名称快照 */
    private String algoName;

    /** 算法ID快照 */
    private String algoCode;

    /** 所属品牌: flashBee / mFood */
    private String brand;

    /** 成交币种和交易地区；旧创建入口使用明确的 MO/MOP 兼容上下文。 */
    private String currencyCode = com.mftb.admin.service.support.BillingMoney.LEGACY_MOP;
    private String billingTerritoryCode = "MO";
    /** 1=成交固化，2=历史 MOP 回填。 */
    private Integer currencySnapshotSource = 1;

    /** 业务频道快照 */
    private Integer channel;

    /** 购买集团ID（关联 biz_merchant_group.group_code） */
    private String groupCode;

    /** 集团名称快照 */
    private String groupName;

    /** 购买门店ID */
    private String storeCode;

    /** 门店名称快照 */
    private String storeName;

    /** 推广对象快照: 1=门店 2=商品（下单时从星星算法协议推导） */
    private Integer targetType;

    /** 团购商品编码快照（仅商品订单；真实目录接入后为外部系统ID） */
    private String productId;

    /** 团购商品名称快照（仅商品订单） */
    private String productName;

    /** 商品子行数量（多商品订单≥2；单商品/门店订单为 NULL，读取按 1 处理） */
    private Integer productCount;

    /** 归属BD */
    private String bdEmpId;

    /** 下单人类型: 1=商家 2=业务人员 */
    private Integer operatorType;

    /** 下单人ID (商家=门店ID, 业务人员=工号) */
    private String operatorId;

    /** 下单人姓名 */
    private String operatorName;

    /** 明细格子数 */
    private Integer itemCount;

    /** 原价合计 */
    private BigDecimal originalAmount;

    /** 折扣优惠金额 */
    private BigDecimal discountAmount;

    /** 实付金额（推广金扣款） */
    private BigDecimal actualAmount;

    /** 已退款金额（按取消扣费梯度） */
    private BigDecimal refundAmount;

    /** 赠送天数抵扣快照 */
    private Integer giftDays;

    /** 赠送抵扣金额快照 */
    private BigDecimal giftAmount;

    /** 退款开关快照: 1=允许退款 2=不允许（下单时从计价配置快照，防止配置变更后影响历史订单） */
    private Integer refundEnabled;

    /** 成交定价类型（算法类型）：定位快照属于哪张定价表口径 */
    private Integer pricingType;

    /** 成交定价主键（biz_ad_pricing_*.id；无独立定价的广告为空） */
    private Long pricingId;

    /** 成交定价编号快照（对账追溯用，定价被删除后仍可说明依据哪条配置） */
    private String pricingNo;

    /**
     * 成交定价的广告名称快照。
     * <p>运营改定价的广告名称不得改写历史订单展示，故成交时固化；存量订单为空。
     */
    private String adName;

    /** 成交算法主键（独立定价/无算法的广告为空）；与 {@code algoId} 的多义语义分离 */
    private Long algorithmRefId;

    /**
     * 成交定价快照 JSON：退款/取消/金额重算的唯一依据。
     * <p>只收参与成交计价与退款重算的字段（扣费梯度、折扣档位、退款开关等），
     * 不复制屏蔽名单、预售天数等纯销售门槛配置。由服务端在下单事务内生成，不接受前端传入。
     */
    private String pricingSnapshot;

    /** 快照来源: 1=成交快照 2=上线时历史回填 3=定价不可查、待人工核验（拒绝自动退款） */
    private Integer snapshotSource;

    /** 订单状态: 1=待推广 2=推广中 3=已推广 4=已退款 5=已取消 */
    private Integer status;

    /** 下单时间 */
    private LocalDateTime orderTime;

    /** 支付时间 */
    private LocalDateTime payTime;

    /** 关联财务明细编号 */
    private String flowNo;

    /** 备注 */
    private String remark;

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
