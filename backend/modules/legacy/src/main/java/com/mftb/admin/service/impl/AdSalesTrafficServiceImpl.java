package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.service.support.GiftBusiness;
import com.mftb.admin.service.support.AdOrderPricingSnapshot;
import com.mftb.admin.service.support.AdTrafficAlgorithmParams;
import com.mftb.admin.dto.AdOrderVO;
import com.mftb.admin.dto.AdTrafficOrderRequest;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdOrderItemTraffic;
import com.mftb.admin.entity.AdPricingTraffic;
import com.mftb.admin.entity.AdPricingTrafficLadder;
import com.mftb.admin.entity.AdPricingTrafficTier;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.GroupbuyProduct;
import com.mftb.admin.mapper.AdOrderItemTrafficMapper;
import com.mftb.admin.mapper.AdOrderMapper;
import com.mftb.admin.mapper.AdPricingTrafficLadderMapper;
import com.mftb.admin.mapper.AdPricingTrafficMapper;
import com.mftb.admin.mapper.AdPricingTrafficTierMapper;
import com.mftb.admin.service.AdOrderSupport;
import com.mftb.admin.service.AdSalesTrafficService;
import com.mftb.admin.service.GiftService;
import com.mftb.admin.service.GroupbuyCatalogService;
import com.mftb.admin.util.AdCalcUtils;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;

/**
 * 投流广告投放服务实现（流量包购买下单扣款）
 * <p>
 * 售卖单位: 曝光次数（预付流量包），无商圈/日期/餐段维度，不限库存。
 * 购买方式二选一: 预设档位(套餐价, 支持限时折扣) / 自定义曝光数量(阶梯单价)。
 * 金额全部由服务端按定价配置计算，不信任客户端传入金额。
 */
@Service
@RequiredArgsConstructor
public class AdSalesTrafficServiceImpl implements AdSalesTrafficService {

    /** 赠送管理中投流广告的广告类型标识（biz_gift_record.ad_type） */
    public static final String GIFT_AD_TYPE = "traffic_ad";

    /** 投流定价配置固定算法类型 */
    public static final int ALGO_TYPE_TRAFFIC = 15;
    private static final ZoneId BUSINESS_ZONE = ZoneId.of("Asia/Macau");

    private final AdOrderMapper orderMapper;
    private final AdOrderItemTrafficMapper itemMapper;
    private final AdPricingTrafficMapper pricingMapper;
    private final AdPricingTrafficTierMapper tierMapper;
    private final AdPricingTrafficLadderMapper ladderMapper;
    private final AdOrderSupport orderSupport;
    private final BizSeqService bizSeqService;
    private final OperatorResolver operatorResolver;
    private final GiftService giftService;
    /**
     * 商品投流目标下服务层依据团购目录真源（biz_groupbuy_product + biz_groupbuy_product_store）
     * 重新裁决商品归属与可售状态，不信任前端传值；与无敌星星商品链路共用同一个入口，避免两处判断。
     */
    private final GroupbuyCatalogService groupbuyCatalogService;

    private PreparedOrder prepareOrder(AdTrafficOrderRequest request) {
        // 1. 定价配置校验（必须启用中）
        AdPricingTraffic pricing = pricingMapper.selectById(request.getPricingId());
        if (pricing == null) {
            throw new BusinessException("該定價配置不存在");
        }
        if (pricing.getStatus() == null || pricing.getStatus() != 1) {
            throw new BusinessException("該頻道流量包已停售");
        }

        // 卡片级销售总开关：停售时服务端直接拒绝下单（前端禁用只是体验层）
        AdDisplayConfigHolder.assertSalesEnabled(15, null, pricing.getBizChannel(), pricing.getBrand());

        // 1.5 推广对象裁决：定价行 target_type 就是真值（与算法协议同步写入，不信任前端传值）。
        // 旧存量行 target_type=NULL 归一为门店，与迁移 410 默认一致。
        int target = pricing.getTargetType() == null ? AdTrafficAlgorithmParams.STORE : pricing.getTargetType();
        if (request.getTargetType() != null && request.getTargetType() != target) {
            throw new BusinessException("推廣對象與定價配置不一致");
        }

        // 2. 计价: 预设档位 / 自定义曝光数量（服务端计价）
        boolean tierMode = "tier".equals(request.getMode());
        boolean customMode = "custom".equals(request.getMode());
        if (!tierMode && !customMode) {
            throw new BusinessException("非法的購買方式: " + request.getMode());
        }
        String packageName;
        int impressions;
        BigDecimal originalTotal;
        if (tierMode) {
            if (request.getTierId() == null) {
                throw new BusinessException("請選擇流量包檔位");
            }
            AdPricingTrafficTier tier = tierMapper.selectOne(
                    new LambdaQueryWrapper<AdPricingTrafficTier>()
                            .eq(AdPricingTrafficTier::getId, request.getTierId())
                            .eq(AdPricingTrafficTier::getPricingId, pricing.getId())
                            .last("LIMIT 1"));
            if (tier == null) {
                throw new BusinessException("流量包檔位不存在");
            }
            if (tier.getOnSale() == null || tier.getOnSale() != 1) {
                throw new BusinessException("流量包檔位已下架: " + tier.getTierName());
            }
            packageName = tier.getTierName();
            impressions = tier.getImpressions();
            // 档位折扣生效时按折后价计价，原价与折后价差额计入折扣优惠
            BigDecimal discounted = tierDiscountedPrice(tier, LocalDate.now());
            originalTotal = discounted.compareTo(tier.getPrice()) < 0
                    ? discounted : tier.getPrice();
        } else {
            if (request.getImpressions() == null || request.getImpressions() < 1) {
                throw new BusinessException("請輸入自定義曝光次數");
            }
            int minQty = pricing.getCustomMinQty() == null ? 1 : pricing.getCustomMinQty();
            if (request.getImpressions() < minQty) {
                throw new BusinessException("曝光次數不能低於最低起購量 " + minQty);
            }
            AdPricingTrafficLadder row = matchLadder(pricing.getId(), request.getImpressions());
            if (row == null) {
                throw new BusinessException("未配置匹配的階梯單價，無法計價");
            }
            packageName = "自定義曝光次數";
            impressions = request.getImpressions();
            originalTotal = AdCalcUtils.round2(row.getUnitPrice()
                    .multiply(BigDecimal.valueOf(impressions)));
        }

        // 2.5 起投日与频道校验：跨业务场景售卖必须在服务端拦住，前端 Tab 收窄只是体验不是边界。
        // 门店投流仍以门店为销售主体；商品投流以商品为主体，服务端不取门店（旧客户端传了也忽略）。
        BizStore store = null;
        GroupbuyProduct product = null;
        String brand = request.getResolvedContext() == null ? pricing.getBrand() : request.getResolvedContext().brand();
        if (target == AdTrafficAlgorithmParams.PRODUCT) {
            if (!StringUtils.hasText(request.getProductId())) {
                throw new BusinessException("商品投流必須選擇推廣商品");
            }
            product = requireEligibleProduct(request.getGroupCode(), brand, request.getProductId());
        } else {
            store = orderSupport.findStore(request.getStoreCode());
            if (store == null) {
                throw new BusinessException("投流廣告必須選擇門店後再下單");
            }
            validateChannelForStore(pricing, store, request.getEntryLine());
        }
        String deliverySlot = StringUtils.hasText(request.getDeliverySlot())
                ? request.getDeliverySlot()
                : (target == AdTrafficAlgorithmParams.PRODUCT ? "allday" : "business");
        if (!"business".equals(deliverySlot) && !"allday".equals(deliverySlot)) {
            throw new BusinessException("非法的投流時段");
        }
        // 商品投流没有主营时段语义（团购商家不区分餐段），本批次仅允许 allday。
        if (target == AdTrafficAlgorithmParams.PRODUCT && "business".equals(deliverySlot)) {
            throw new BusinessException("商品投流不支持主營時段，請選全天");
        }
        LocalDateTime promoStartAt = request.getPromoStartAt() == null ? null : request.getPromoStartAt().withNano(0);
        LocalDate promoStartDate = resolvePromoStartDate(request.getPromoStartDate() != null
                ? request.getPromoStartDate() : promoStartAt == null ? null : promoStartAt.toLocalDate());
        validatePromoStartAt(promoStartAt, promoStartDate, deliverySlot, LocalDateTime.now(BUSINESS_ZONE));

        // 3. 赠送曝光次数抵扣：按订单折后单价折算（与其它广告类型的「按份数分摊」同一算法，但文案按次数）
        // 投流在外卖到家与团购到店两侧都卖，余额与扣减都必须按定价频道取对应业务，
        // 否则团购单会扣掉商家拿到的外卖曝光次数。
        int giftBusiness = giftBusiness(pricing);
        int giftImpressions = request.getGiftImpressions() == null ? 0 : request.getGiftImpressions();
        // 商品投流本批次不开放赠送抵扣（无门店上下文），未来接入集团级赠送账本后需同步重新开启。
        if (target == AdTrafficAlgorithmParams.PRODUCT && giftImpressions > 0) {
            throw new BusinessException("商品投流暫不支持贈送曝光抵扣");
        }
        BigDecimal giftDeduction = BigDecimal.ZERO;
        if (giftImpressions > 0) {
            int available = request.getResolvedContext()==null?giftService.availableDays(store.getId(),GIFT_AD_TYPE,giftBusiness)
                :giftService.availableDays(store.getId(),GIFT_AD_TYPE,giftBusiness,request.billingCurrency(),request.getResolvedContext().brand());
            if (available < giftImpressions) {
                throw new BusinessException("贈送曝光次數餘額不足，當前可用 " + available + " 次");
            }
            if (giftImpressions > impressions) {
                throw new BusinessException("抵扣曝光次數不能超過購買曝光次數");
            }
            giftDeduction = AdCalcUtils.round2(originalTotal
                    .multiply(BigDecimal.valueOf(giftImpressions))
                    .divide(BigDecimal.valueOf(impressions), RoundingMode.HALF_UP));
        }
        BigDecimal actualTotal = originalTotal.subtract(giftDeduction);
        BigDecimal discountAmount = originalTotal.subtract(actualTotal);

        if (giftImpressions<0) throw new com.mftb.admin.service.support.BillingException(422,"GIFT_QUANTITY_INVALID","贈送曝光數量不能為負數");
        return new PreparedOrder(pricing,brand,store,product,target,tierMode,packageName,impressions,deliverySlot,promoStartDate,promoStartAt,originalTotal,giftImpressions,giftDeduction,actualTotal);
    }

    /**
     * 商品投流归属与可售裁决：复用 {@link GroupbuyCatalogService#requireOwned} 先确认存在/集团/品牌/enabled，
     * 再补上用户侧开关、销售状态、销售时间窗口与库存。
     * <p>本批次先不写“适用门店必须处于团购开通 + 未关闭 + 合同有效”的硬约束（需业务确认
     * biz_type/brand 空值与集团级合同优先级），已在方案“待确认项”中登记。
     */
    private GroupbuyProduct requireEligibleProduct(String groupCode, String brand, String productCode) {
        GroupbuyProduct product = groupbuyCatalogService.requireOwned(groupCode, brand, List.of(productCode)).get(productCode);
        if (product.getUserSellable() != null && product.getUserSellable() != 1) {
            throw new BusinessException("商品已停止用戶側售賣: " + product.getProductName());
        }
        if (!"on".equals(product.getSaleStatus())) {
            throw new BusinessException("商品未處於售賣狀態: " + product.getProductName());
        }
        LocalDate today = LocalDate.now(BUSINESS_ZONE);
        if (product.getSaleStartDate() != null && today.isBefore(product.getSaleStartDate())) {
            throw new BusinessException("商品尚未進入銷售時段: " + product.getProductName());
        }
        if (product.getSaleEndDate() != null && today.isAfter(product.getSaleEndDate())) {
            throw new BusinessException("商品銷售時段已結束: " + product.getProductName());
        }
        if (product.getStock() != null && product.getStock() <= 0) {
            throw new BusinessException("商品已售罄: " + product.getProductName());
        }
        return product;
    }

    private record PreparedOrder(AdPricingTraffic pricing,String brand,BizStore store,GroupbuyProduct product,int target,boolean tierMode,String packageName,
        int impressions,String deliverySlot,LocalDate promoStartDate,LocalDateTime promoStartAt,
        BigDecimal original,int giftQuantity,BigDecimal gift,BigDecimal actual) {}

    @Override
    @Transactional(readOnly=true)
    public com.mftb.admin.dto.AdBillingQuoteVO quote(AdTrafficOrderRequest request) {
        PreparedOrder p=prepareOrder(request);
        return com.mftb.admin.service.support.AdBillingQuoteSupport.build(p.pricing().getId(),p.pricing(),request,p.original(),p.original(),p.gift(),p.actual());
    }

    @Override
    @Transactional(rollbackFor=Exception.class)
    public AdOrderVO placeOrder(AdTrafficOrderRequest request) {
        PreparedOrder p=prepareOrder(request);
        AdPricingTraffic pricing=p.pricing();
        String brand=p.brand();
        BizStore store=p.store();
        GroupbuyProduct product=p.product();
        int target=p.target();
        boolean tierMode=p.tierMode();
        String packageName=p.packageName(),deliverySlot=p.deliverySlot();
        int impressions=p.impressions(),giftImpressions=p.giftQuantity();
        LocalDate promoStartDate=p.promoStartDate();
        LocalDateTime promoStartAt=p.promoStartAt();
        BigDecimal originalTotal=p.original(),giftDeduction=p.gift(),actualTotal=p.actual();
        BigDecimal discountAmount=originalTotal.subtract(actualTotal);
        // 4. 推广金账户校验 + 余额校验（仅实际需要推广金时才检查账户状态）
        if (request.getResolvedContext()==null) orderSupport.requireSufficientBalance(request.getGroupCode(),brand,actualTotal);
        else orderSupport.requireBillingBalance(request,request.getGroupCode(),brand,actualTotal);

        // 5. 写订单主表 + 明细
        LocalDateTime now = LocalDateTime.now();
        String orderNo = bizSeqService.next(BizSeqService.RULE_AD_ORDER_TRAFFIC);

        AdOrder order = new AdOrder();
        orderSupport.applyBillingSnapshot(order,request,brand);
        order.setOrderNo(orderNo);
        order.setAlgoType(ALGO_TYPE_TRAFFIC);
        order.setAlgoId(pricing.getId()); // 存定价配置ID，用于回查业务频道/退款配置
        order.setAlgoName(pricing.getAlgoName());
        order.setAlgoCode(pricing.getPricingNo()); // 存定价编号，用于订单列表展示"配置ID"
        order.setBrand(brand);
        // 订单频道统一语义: 2=外卖 3=超市百货 4=团购（业务频道 1/2/3 映射）
        order.setChannel(trafficOrderChannel(pricing.getBizChannel()));
        order.setGroupCode(request.getGroupCode());
        order.setGroupName(orderSupport.resolveGroupName(request.getGroupCode()));
        order.setStoreCode(store != null ? store.getStoreCode() : request.getStoreCode());
        order.setStoreName(store != null ? store.getStoreName() : null);
        // 推广对象与商品快照：商品行写 product.productCode/productName，与星星商品单同列口径，
        // 目录后续改名不影响历史订单展示；服务端从商品目录回取，不信任前端传的 productName。
        order.setTargetType(target);
        if (product != null) {
            order.setProductId(product.getProductCode());
            order.setProductName(product.getProductName());
            order.setProductCount(1);
        }
        order.setBdEmpId(request.getBdEmpId());
        // 下单人快照: 当前登录的业务人员
        orderSupport.applyOperatorSnapshot(order);
        order.setItemCount(1);
        order.setOriginalAmount(originalTotal);
        order.setDiscountAmount(discountAmount);
        order.setActualAmount(actualTotal);
        order.setRefundAmount(BigDecimal.ZERO);
        // 字段名沿用历史 gift_days，投流下语义是「赠送曝光次数」（赠送管理对投流的口径就是次数）
        order.setGiftDays(giftImpressions);
        order.setGiftAmount(giftDeduction);
        order.setRefundEnabled(pricing.getRefundEnabled()); // 退款开关快照
        // 成交定价快照：手续费比例与退款开关以成交时为准，后续改频道流量包不得改写本单应退金额。
        AdOrderPricingSnapshot.ofTraffic(pricing).applyTo(order);
        order.setStatus(1); // 初始状态=待推广，查询时动态计算为投放中
        order.setOrderTime(now);
        order.setPayTime(now);
        order.setRemark(request.getRemark());
        order.setUpdatedBy(operatorResolver.currentOperatorName());
        order.setDeleted(0);
        orderMapper.insert(order);

        // 实际单价 = 实付金额 ÷ 购买曝光（退款按此单价折算剩余曝光价值）
        BigDecimal unitPrice = impressions > 0
                ? actualTotal.divide(BigDecimal.valueOf(impressions), 4, RoundingMode.HALF_UP)
                : BigDecimal.ZERO;
        AdOrderItemTraffic item = new AdOrderItemTraffic();
        item.setOrderId(order.getId());
        item.setOrderNo(orderNo);
        item.setMode(tierMode ? "tier" : "custom");
        item.setPackageName(packageName);
        item.setImpressions(impressions);
        item.setUnitPrice(unitPrice);
        item.setDeliverySlot(deliverySlot);
        item.setStartDate(promoStartDate);
        item.setStartAt(promoStartAt);
        item.setOriginalPrice(originalTotal);
        item.setSalePrice(actualTotal);
        item.setRefundPrice(BigDecimal.ZERO);
        item.setRefundFeePercent(pricing.getRefundFeePercent() == null ? 0 : pricing.getRefundFeePercent());
        item.setConsumedImpressions(0);
        item.setDeliveryStatus(1);
        item.setDeleted(0);
        itemMapper.insert(item);

        // 6. 扣减赠送天数余额并写消费流水（与订单同事务）；商品投流本批次 store 为 null，已在上游拒绝 giftImpressions>0，无需扣减。
        int giftBusiness = giftBusiness(pricing);
        if (giftImpressions > 0 && store != null) {
            if (request.getResolvedContext()==null) orderSupport.deductGiftDays(GIFT_AD_TYPE,giftBusiness,store,giftImpressions,orderNo,pricing.getPricingNo(),pricing.getAlgoName());
            else orderSupport.deductBillingGift(request,GIFT_AD_TYPE,giftBusiness,store,giftImpressions,orderNo,pricing.getPricingNo(),pricing.getAlgoName(),brand);
        }

        // 7. 扣款 + 写消费明细（财务写入链: 按充值批次 FIFO 拆分挂批次号, 变动类别=投流广告）
        String changeType = "投流廣告";
        String finChannel = AdOrderSupport.financeChannelLabel(order.getChannel());
        orderSupport.writeAdConsume(order, request.getGroupCode(), brand, finChannel,
                actualTotal, changeType, request.getBdEmpId(), now);
        return AdOrderVO.from(order);
    }

    /* ==================== 内部方法 ==================== */

    /**
     * 投流定价 → 赠送业务分类：报价与下单两处共用一份推导，避免两处各写一遍映射后漂移。
     * <p>投流是少数在两侧都售的广告类型，错误映射会让团购单扣掉外卖侧的曝光次数。
     */
    private static int giftBusiness(AdPricingTraffic pricing) {
        return GiftBusiness.fromChannel(trafficOrderChannel(pricing.getBizChannel()));
    }

    /** 入口业务线允许售卖的业务频道（与前端广告投放两个 Tab 同一口径） */
    private static final Map<String, List<Integer>> ENTRY_LINE_CHANNELS = Map.of(
            "delivery", List.of(1, 2),
            "groupBuy", List.of(3));

    /** 起投日最远可预约天数（与前端投流购买页常量同口径） */
    private static final int MAX_PROMO_START_OFFSET_DAYS = 7;

    /**
     * 频道校验：定价频道必须属于门店实际开通的业务频道（数据真值，不信任前端传的频道），
     * 传了入口业务线时还要落在该入口允许集合内。
     */
    private void validateChannelForStore(AdPricingTraffic pricing, BizStore store, String entryLine) {
        Integer pricingChannel = pricing.getBizChannel();
        List<Integer> storeChannels = parseChannels(store.getBizChannel());
        if (storeChannels.isEmpty()) {
            throw new BusinessException("該門店未開通業務頻道，無法購買投流廣告");
        }
        if (pricingChannel == null || !storeChannels.contains(pricingChannel)) {
            throw new BusinessException("該門店未開通對應業務頻道，無法購買此頻道的投流廣告");
        }
        if (entryLine == null || entryLine.isBlank()) {
            return;
        }
        List<Integer> allowed = ENTRY_LINE_CHANNELS.get(entryLine);
        if (allowed == null) {
            throw new BusinessException("非法的入口業務線: " + entryLine);
        }
        if (!allowed.contains(pricingChannel)) {
            throw new BusinessException("當前入口不允許售賣該業務頻道的投流廣告");
        }
    }

    /** 门店业务频道（逗号分隔码值，1=美食外卖 2=超市百货 3=团购到店）→ 码值集合 */
    private static List<Integer> parseChannels(String bizChannel) {
        if (bizChannel == null || bizChannel.isBlank()) {
            return List.of();
        }
        return java.util.Arrays.stream(bizChannel.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .map(s -> {
                    try {
                        return Integer.valueOf(s);
                    } catch (NumberFormatException e) {
                        return null;
                    }
                })
                .filter(java.util.Objects::nonNull)
                .toList();
    }

    /** 起投日：空=今天；不允许早于今天，也不允许超过今天 + 7 天 */
    private static LocalDate resolvePromoStartDate(LocalDate requested) {
        LocalDate today = LocalDate.now(BUSINESS_ZONE);
        if (requested == null) {
            return today;
        }
        if (requested.isBefore(today)) {
            throw new BusinessException("起投日不能早於今天");
        }
        if (requested.isAfter(today.plusDays(MAX_PROMO_START_OFFSET_DAYS))) {
            throw new BusinessException("起投日最多可預約 " + MAX_PROMO_START_OFFSET_DAYS + " 天內");
        }
        return requested;
    }

    /** 预约时刻由服务端重验，且在任何扣款和订单写入之前完成；不传时保留旧日期契约。 */
    private static void validatePromoStartAt(LocalDateTime requested, LocalDate date, String slot, LocalDateTime now) {
        if (requested == null) return;
        if (!"allday".equals(slot)) {
            throw new BusinessException("主營時段只需選擇日期，不能指定起投時刻");
        }
        if (!requested.toLocalDate().equals(date)) {
            throw new BusinessException("起投日期與時刻不一致，請重新選擇");
        }
        if (!requested.isAfter(now.plusHours(1))) {
            throw new BusinessException("投流時間須晚於當前時間 1 小時");
        }
        if (requested.toLocalDate().isAfter(now.toLocalDate().plusDays(MAX_PROMO_START_OFFSET_DAYS))) {
            throw new BusinessException("起投日最多可預約 " + MAX_PROMO_START_OFFSET_DAYS + " 天內");
        }
    }

    /** 业务频道 → 订单频道: 1=美食外卖→2, 2=超市百货→3, 3=团购到店→4 */
    static Integer trafficOrderChannel(Integer bizChannel) {
        if (bizChannel == null) {
            return null;
        }
        return switch (bizChannel) {
            case 2 -> 3;
            case 3 -> 4;
            default -> 2;
        };
    }

    /** 按购买数量匹配阶梯单价: qty >= minQty 且 (maxQty=0 或 qty <= maxQty) */
    private AdPricingTrafficLadder matchLadder(Long pricingId, int qty) {
        List<AdPricingTrafficLadder> rows = ladderMapper.selectList(
                new LambdaQueryWrapper<AdPricingTrafficLadder>()
                        .eq(AdPricingTrafficLadder::getPricingId, pricingId)
                        .orderByAsc(AdPricingTrafficLadder::getMinQty));
        for (AdPricingTrafficLadder row : rows) {
            int min = row.getMinQty() == null ? 0 : row.getMinQty();
            int max = row.getMaxQty() == null ? 0 : row.getMaxQty();
            if (qty >= min && (max == 0 || qty <= max)) {
                return row;
            }
        }
        return null;
    }

    /** 档位折后价: 折扣开启且(不限时间 或 今天在折扣期内)时生效 */
    static BigDecimal tierDiscountedPrice(AdPricingTrafficTier tier, LocalDate today) {
        BigDecimal price = tier.getPrice() == null ? BigDecimal.ZERO : tier.getPrice();
        if (tier.getDiscountEnabled() == null || tier.getDiscountEnabled() != 1
                || tier.getDiscount() == null || tier.getDiscount().compareTo(BigDecimal.TEN) >= 0) {
            return price;
        }
        if ("limited".equals(tier.getDiscountTimeMode())) {
            if (tier.getDiscountStartDate() != null && today.isBefore(tier.getDiscountStartDate())) {
                return price;
            }
            if (tier.getDiscountEndDate() != null && today.isAfter(tier.getDiscountEndDate())) {
                return price;
            }
        }
        return AdCalcUtils.round2(price.multiply(tier.getDiscount())
                .divide(BigDecimal.TEN, RoundingMode.HALF_UP));
    }
}
