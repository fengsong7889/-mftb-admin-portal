package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.service.support.GiftBusiness;
import com.mftb.admin.service.support.AdOrderPricingSnapshot;
import com.mftb.admin.constant.StoreCategory;
import com.mftb.admin.dto.AdOrderVO;
import com.mftb.admin.dto.AdPricingSignboardVO;
import com.mftb.admin.dto.AdSignboardInventoryVO;
import com.mftb.admin.dto.AdSignboardOrderRequest;
import com.mftb.admin.dto.StoreDataConfigDTO;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdOrderItemSignboard;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.BizStoreDataConfig;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdOrderItemSignboardMapper;
import com.mftb.admin.mapper.AdOrderMapper;
import com.mftb.admin.mapper.BizStoreDataConfigMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.service.AdOrderSupport;
import com.mftb.admin.service.AdPricingSignboardService;
import com.mftb.admin.service.AdSalesSignboardService;
import com.mftb.admin.service.StoreDataConfigService;
import com.mftb.admin.util.AdCalcUtils;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 金字招牌广告销售服务实现（库存查询 + 下单扣款）
 * <p>
 * 售卖单位: 标签 x 日期（无商圈/餐段维度），不限库存，多商家可同时购买同一格子，
 * 但同一商家(集团)已购买的「标签x日期」不能重复购买（退款释放后可再购）。
 * 每个标签独立计价，梯度折扣按该标签购买天数匹配，实付从推广金账户扣款。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class AdSalesSignboardServiceImpl implements AdSalesSignboardService {

    /** 赠送管理中金字招牌的广告类型标识（biz_gift_record.ad_type） */
    public static final String GIFT_AD_TYPE = "golden_signboard";

    private static final List<String> SCENARIO_CONFIG_KEYS = List.of("allMacau", "allMacauCategory", "district", "districtCategory");
    private static final List<String> SCENARIO_API_VALUES = List.of("all_macau", "all_macau_category", "district", "district_category");
    private static final Set<String> COMPARISON_LABELS = Set.of(
            "hot", "popular", "sales", "rating", "repurchase");

    /** 新写入/新请求必须落到四个显式场景；历史 NULL 对比类定价兼容为全澳对比。 */
    private static String normalizeScenario(String labelType, String scenario) {
        if (!COMPARISON_LABELS.contains(labelType)) {
            return null;
        }
        String normalized = scenario == null ? "" : scenario.trim();
        if (normalized.isEmpty()) {
            return "all_macau";
        }
        if (!SCENARIO_API_VALUES.contains(normalized)) {
            throw new BusinessException("無效場景: " + scenario);
        }
        return normalized;
    }

    /** 读取历史格子时不因为脏数据直接炸列表，未知值仍按原键参与去重。 */
    private static String normalizeStoredScenario(String labelType, String scenario) {
        if (!COMPARISON_LABELS.contains(labelType)) {
            return null;
        }
        String normalized = scenario == null ? "" : scenario.trim();
        return normalized.isEmpty() ? "all_macau" : normalized;
    }

    private static String scenarioConfigKey(String scenario) {
        return switch (scenario == null ? "" : scenario) {
            case "all_macau" -> "allMacau";
            case "all_macau_category" -> "allMacauCategory";
            case "district" -> "district";
            case "district_category" -> "districtCategory";
            default -> "";
        };
    }

    private static String scenarioConfigKeyForScope(String scope) {
        return switch (scope == null ? "" : scope) {
            case "macauCategoryMerchants" -> "allMacauCategory";
            case "districtCategoryMerchants" -> "districtCategory";
            case "districtMerchants" -> "district";
            default -> "allMacau";
        };
    }

    private static boolean districtScenario(String scenarioKey) {
        return "district".equals(scenarioKey) || "districtCategory".equals(scenarioKey);
    }

    private static boolean categoryScenario(String scenarioKey) {
        return "allMacauCategory".equals(scenarioKey) || "districtCategory".equals(scenarioKey);
    }

    private static String scenarioLabel(String scenario) {
        return switch (scenario == null ? "" : scenario) {
            case "all_macau" -> "全澳對比";
            case "all_macau_category" -> "全澳品類對比";
            case "district" -> "商圈對比";
            case "district_category" -> "商圈品類對比";
            default -> scenario;
        };
    }

    private static String scenarioScope(String scenarioKey) {
        return switch (scenarioKey) {
            case "allMacauCategory" -> "macauCategoryMerchants";
            case "districtCategory" -> "districtCategoryMerchants";
            case "district" -> "districtMerchants";
            default -> "allMerchants";
        };
    }

    private final AdOrderMapper orderMapper;
    private final AdOrderItemSignboardMapper itemMapper;
    private final AdAlgorithmMapper algorithmMapper;
    private final BizStoreMapper storeMapper;
    private final BizStoreDataConfigMapper storeDataConfigMapper;
    private final AdPricingSignboardService pricingService;
    private final AdOrderSupport orderSupport;
    private final StoreDataConfigService storeDataConfigService;
    private final BizSeqService bizSeqService;
    private final OperatorResolver operatorResolver;

    /* ==================== 库存查询 ==================== */

    @Override
    public AdSignboardInventoryVO inventory(Long algoId, String storeCode, String groupCode, Integer channel, Long pricingId) {
        AdPricingSignboardVO pricing = resolvePricing(algoId, channel, pricingId);
        if (pricing.getSignboardItems().isEmpty()) {
            throw new BusinessException("該算法未配置標籤計價");
        }

        LocalDate today = LocalDate.now();
        LocalDate endDate = today.plusDays(pricing.getPresaleDays() - 1L);
        // 订单主表 algoId 存的是定价配置ID，此处必须用 pricing.getId() 匹配已购格子
        Set<String> purchased = purchasedCells(pricing.getId(), groupCode, today, endDate);

        AdSignboardInventoryVO vo = new AdSignboardInventoryVO();
        vo.setAlgoId(algoId);
        vo.setPresaleDays(pricing.getPresaleDays());
        vo.setRefundEnabled(pricing.getRefundEnabled());
        vo.setCancelFeeTiers(pricing.getCancelFeeTiers());

        // 加载算法配置中的场景资格条件 + 构建当前门店的资格评估上下文
        Map<String, Map<String, ScenarioCondition>> algoConditions = loadAlgoConditions(pricing.getAlgoId());
        EvalContext evalCtx = buildEvalContext(pricing.getBrand(), pricing.getChannel(), storeCode);

        // 标签计价信息（含场景 + 资格条件 + 实际评估结果）
        for (AdPricingSignboardVO.LabelPriceItem label : pricing.getSignboardItems()) {
            AdSignboardInventoryVO.LabelPrice lp = new AdSignboardInventoryVO.LabelPrice();
            String scenario = normalizeScenario(label.getLabelType(), label.getScenario());
            lp.setLabelType(label.getLabelType());
            lp.setScenario(scenario);
            lp.setEnabled(label.getEnabled());
            lp.setPricePerDay(label.getPrice());
            lp.setDiscountTiers(label.getDiscountTiers());
            // 填充资格条件信息（按当前门店数据实时评估）
            fillQualificationInfo(lp, algoConditions, evalCtx);
            // 文案数据：门店品类名（「{品類}」）+ 统计类标签实际人数
            lp.setCategoryName(StoreCategory.labelOf(evalCtx.store != null ? evalCtx.store.getCategory() : null));
            lp.setActualCount(actualCountOf(evalCtx.current, label.getLabelType()));
            vo.getLabels().add(lp);
        }

        // 生成格子: 仅展示已启用标签（每个标签x场景 独立一格）
        List<AdPricingSignboardVO.LabelPriceItem> enabledLabels = pricing.getSignboardItems().stream()
                .filter(l -> Boolean.TRUE.equals(l.getEnabled()))
                .toList();
        for (LocalDate date = today; !date.isAfter(endDate); date = date.plusDays(1)) {
            for (AdPricingSignboardVO.LabelPriceItem label : enabledLabels) {
                AdSignboardInventoryVO.Cell cell = new AdSignboardInventoryVO.Cell();
                String scenario = normalizeScenario(label.getLabelType(), label.getScenario());
                cell.setBizDate(date);
                cell.setLabelType(label.getLabelType());
                cell.setScenario(scenario);
                cell.setPricePerDay(label.getPrice());
                boolean bought = StringUtils.hasText(groupCode)
                        && purchased.contains(cellKey(date, label.getLabelType(), scenario));
                cell.setStatus(bought ? "purchased" : "available");
                vo.getCells().add(cell);
            }
        }
        vo.getCells().sort(Comparator.comparing(AdSignboardInventoryVO.Cell::getBizDate)
                .thenComparing(AdSignboardInventoryVO.Cell::getLabelType)
                .thenComparing(AdSignboardInventoryVO.Cell::getScenario, Comparator.nullsLast(Comparator.naturalOrder())));
        return vo;
    }

    /* ==================== 下单扣款 ==================== */

    private PreparedOrder prepareOrder(AdSignboardOrderRequest request) {
        AdPricingSignboardVO pricing = resolvePricing(request.getAlgoId(), request.getChannel(), request.getPricingId());
        // 卡片级销售总开关：停售时服务端直接拒绝下单（前端禁用只是体验层）
        AdDisplayConfigHolder.assertSalesEnabled(13, pricing.getChannel(), null, pricing.getBrand());
        if (pricing.getSignboardItems().isEmpty()) {
            throw new BusinessException("該算法未配置標籤計價");
        }
        String brand = request.getResolvedContext()==null?pricing.getBrand():request.getResolvedContext().brand();
        Integer channel = pricing.getChannel();

        // 1. 构建标签价格映射（key = labelType:scenario，全局模式下所有标签共用主表全局折扣）
        boolean isGlobalDiscount = "global".equals(pricing.getDiscountMode());
        String globalTiersJson = pricing.getGlobalDiscountTiers();
        Map<String, BigDecimal> labelPriceMap = new LinkedHashMap<>();
        Map<String, String> labelDiscountTiersMap = new LinkedHashMap<>();
        for (AdPricingSignboardVO.LabelPriceItem label : pricing.getSignboardItems()) {
            if (Boolean.TRUE.equals(label.getEnabled())) {
                String scenario = normalizeScenario(label.getLabelType(), label.getScenario());
                String key = labelKey(label.getLabelType(), scenario);
                labelPriceMap.put(key, label.getPrice());
                labelDiscountTiersMap.put(key,
                        isGlobalDiscount ? globalTiersJson : label.getDiscountTiers());
            }
        }

        // 2. 格子去重 + 定价校验
        LocalDate today = LocalDate.now();
        LocalDateTime now = LocalDateTime.now();
        LocalDate endDate = today.plusDays(pricing.getPresaleDays() - 1L);
        Set<String> requestKeys = new HashSet<>();
        for (AdSignboardOrderRequest.CellSelection cell : request.getCells()) {
            if (cell.getBizDate() == null || !StringUtils.hasText(cell.getLabelType())) {
                throw new BusinessException("格子信息不完整");
            }
            if (cell.getBizDate().isBefore(today) || cell.getBizDate().isAfter(endDate)) {
                throw new BusinessException("購買日期超出預售窗口(" + today + " ~ " + endDate + ")");
            }
            String scenario = normalizeScenario(cell.getLabelType(), cell.getScenario());
            String pk = labelKey(cell.getLabelType(), scenario);
            if (!labelPriceMap.containsKey(pk)) {
                throw new BusinessException("標籤未啟用或未配置計價: " + cell.getLabelType()
                        + (scenario != null ? "(" + scenario + ")" : ""));
            }
            if (!requestKeys.add(cellKey(cell.getBizDate(), cell.getLabelType(), scenario))) {
                throw new BusinessException("選購格子重複（同一標籤同一場景同一日期只能購買一次）");
            }
        }

        // 3. 重复购买校验（订单主表 algoId 存的是定价配置ID，必须用 pricing.getId() 匹配）
        Set<String> purchased = purchasedCells(pricing.getId(), request.getGroupCode(), today, endDate);
        for (String key : requestKeys) {
            if (purchased.contains(key)) {
                throw new BusinessException("該標籤在所選日期已購買，不能重複購買");
            }
        }

        // 3.5 对比类标签资格校验 + 同一天同一标签场景互斥校验
        BizStore store = orderSupport.findStore(request.getStoreCode());
        validateComparisonCells(pricing, request, store, purchased);

        // 4. 计价: 按标签x场景分别计算原价 → 按该组合天数匹配梯度折扣
        BigDecimal originalTotal = BigDecimal.ZERO;
        Map<String, BigDecimal> cellPriceMap = new LinkedHashMap<>();
        // 按标签x场景分组统计天数
        Map<String, Long> labelDayCount = new LinkedHashMap<>();
        for (AdSignboardOrderRequest.CellSelection cell : request.getCells()) {
            String scenario = normalizeScenario(cell.getLabelType(), cell.getScenario());
            String lk = labelKey(cell.getLabelType(), scenario);
            labelDayCount.merge(lk, 1L, Long::sum);
        }
        // 按标签x场景计算折扣
        Map<String, BigDecimal> labelDiscountPercent = new LinkedHashMap<>();
        for (Map.Entry<String, Long> entry : labelDayCount.entrySet()) {
            String lk = entry.getKey();
            long days = entry.getValue();
            String tiersJson = labelDiscountTiersMap.get(lk);
            labelDiscountPercent.put(lk, AdCalcUtils.matchDiscountTier(tiersJson, "minDays", (int) days));
        }
        // 逐格计价
        BigDecimal discountedTotal = BigDecimal.ZERO;
        for (AdSignboardOrderRequest.CellSelection cell : request.getCells()) {
            String scenario = normalizeScenario(cell.getLabelType(), cell.getScenario());
            String pk = labelKey(cell.getLabelType(), scenario);
            BigDecimal price = AdCalcUtils.round2(labelPriceMap.get(pk));
            String key = cellKey(cell.getBizDate(), cell.getLabelType(), scenario);
            cellPriceMap.put(key, price);
            originalTotal = originalTotal.add(price);
            // 折后价 = 原价 × 折扣百分比 / 100
            BigDecimal dp = labelDiscountPercent.get(pk);
            discountedTotal = discountedTotal.add(
                    AdCalcUtils.round2(price.multiply(dp).divide(BigDecimal.valueOf(100), RoundingMode.HALF_UP)));
        }

        // 5. 赠送天数抵扣（只抵同业务发放的额度：频道 4=團購到店 → 业务 2）
        int giftDays = request.getGiftDays() == null ? 0 : request.getGiftDays();
        int giftBusiness = GiftBusiness.fromChannel(channel);
        BigDecimal giftDeduction = request.getResolvedContext()==null?orderSupport.calcGiftDeduction(GIFT_AD_TYPE,giftBusiness,store,giftDays,request.getCells().size(),discountedTotal)
            :orderSupport.calcBillingGift(request,GIFT_AD_TYPE,giftBusiness,store,giftDays,request.getCells().size(),discountedTotal,brand);
        BigDecimal actualTotal = discountedTotal.subtract(giftDeduction);
        BigDecimal discountAmount = originalTotal.subtract(actualTotal);

        return new PreparedOrder(pricing,brand,channel,store,cellPriceMap,labelDiscountPercent,originalTotal,discountedTotal,giftDays,giftDeduction,actualTotal);
    }

    private record PreparedOrder(AdPricingSignboardVO pricing,String brand,Integer channel,BizStore store,
        Map<String,BigDecimal> prices,Map<String,BigDecimal> percents,BigDecimal original,BigDecimal discounted,
        int giftDays,BigDecimal gift,BigDecimal actual) {}

    @Override
    @Transactional(readOnly=true)
    public com.mftb.admin.dto.AdBillingQuoteVO quote(AdSignboardOrderRequest request) {
        PreparedOrder p=prepareOrder(request);
        return com.mftb.admin.service.support.AdBillingQuoteSupport.build(p.pricing().getId(),p.pricing(),request,p.original(),p.discounted(),p.gift(),p.actual());
    }

    @Override
    @Transactional(rollbackFor=Exception.class)
    public AdOrderVO placeOrder(AdSignboardOrderRequest request) {
        PreparedOrder p=prepareOrder(request);
        AdPricingSignboardVO pricing=p.pricing();
        String brand=p.brand();
        Integer channel=p.channel();
        BizStore store=p.store();
        Map<String,BigDecimal> cellPriceMap=p.prices(),labelDiscountPercent=p.percents();
        BigDecimal originalTotal=p.original(),discountedTotal=p.discounted(),giftDeduction=p.gift(),actualTotal=p.actual();
        BigDecimal discountAmount=originalTotal.subtract(actualTotal);
        int giftDays=p.giftDays();
        LocalDateTime now=LocalDateTime.now();
        // 6. 推广金账户校验 + 余额校验
        if (request.getResolvedContext()==null) orderSupport.requireSufficientBalance(request.getGroupCode(),brand,actualTotal);
        else orderSupport.requireBillingBalance(request,request.getGroupCode(),brand,actualTotal);

        // 7. 写订单主表
        String orderNo = bizSeqService.next(BizSeqService.RULE_AD_ORDER_SIGNBOARD);

        AdOrder order = new AdOrder();
        orderSupport.applyBillingSnapshot(order,request,brand);
        order.setOrderNo(orderNo);
        order.setAlgoType(13); // 金字招牌固定类型
        order.setAlgoId(pricing.getId()); // 存定价配置ID
        order.setAlgoName(pricing.getAlgoName());
        order.setAlgoCode(pricing.getPricingNo());
        order.setBrand(brand);
        order.setChannel(channel);
        order.setGroupCode(request.getGroupCode());
        order.setGroupName(orderSupport.resolveGroupName(request.getGroupCode()));
        order.setStoreCode(store != null ? store.getStoreCode() : request.getStoreCode());
        order.setStoreName(store != null ? store.getStoreName() : null);
        order.setBdEmpId(request.getBdEmpId());
        orderSupport.applyOperatorSnapshot(order);
        order.setItemCount(request.getCells().size());
        order.setOriginalAmount(originalTotal);
        order.setDiscountAmount(discountAmount);
        order.setActualAmount(actualTotal);
        order.setRefundAmount(BigDecimal.ZERO);
        order.setGiftDays(giftDays);
        order.setGiftAmount(giftDeduction);
        order.setRefundEnabled(pricing.getRefundEnabled()); // 退款开关快照
        // 成交定价快照：本单之后的退款/取消只读这份快照，不再回查当前定价配置。
        AdOrderPricingSnapshot.ofSignboard(pricing).applyTo(order);
        order.setStatus(1); // 待推广
        order.setOrderTime(now);
        order.setPayTime(now);
        order.setRemark(request.getRemark());
        order.setUpdatedBy(operatorResolver.currentOperatorName());
        order.setDeleted(0);
        orderMapper.insert(order);

        // 8. 写明细: 按标签折扣后价等比分摊
        BigDecimal allocated = BigDecimal.ZERO;
        List<AdSignboardOrderRequest.CellSelection> cells = request.getCells();
        for (int i = 0; i < cells.size(); i++) {
            AdSignboardOrderRequest.CellSelection cell = cells.get(i);
            String scenario = normalizeScenario(cell.getLabelType(), cell.getScenario());
            String key = cellKey(cell.getBizDate(), cell.getLabelType(), scenario);
            BigDecimal cellOrigPrice = cellPriceMap.get(key);
            String lk = labelKey(cell.getLabelType(), scenario);
            BigDecimal dp = labelDiscountPercent.get(lk);
            BigDecimal cellDiscounted = AdCalcUtils.round2(cellOrigPrice.multiply(dp)
                    .divide(BigDecimal.valueOf(100), RoundingMode.HALF_UP));
            BigDecimal salePrice;
            if (i == cells.size() - 1) {
                salePrice = actualTotal.subtract(allocated);
            } else {
                salePrice = discountedTotal.signum() == 0 ? BigDecimal.ZERO
                        : AdCalcUtils.round2(cellDiscounted
                                .multiply(actualTotal)
                                .divide(discountedTotal, RoundingMode.HALF_UP));
                allocated = allocated.add(salePrice);
            }
            AdOrderItemSignboard item = new AdOrderItemSignboard();
            item.setOrderId(order.getId());
            item.setOrderNo(orderNo);
            item.setBizDate(cell.getBizDate());
            item.setLabelType(cell.getLabelType());
            item.setScenario(scenario);
            item.setOriginalPrice(cellOrigPrice);
            item.setSalePrice(salePrice);
            item.setRefundPrice(BigDecimal.ZERO);
            item.setDeliveryStatus(1);
            item.setDeleted(0);
            itemMapper.insert(item);
        }

        // 9. 扣减赠送天数（与本单同业务）
        if (request.getResolvedContext()==null) orderSupport.deductGiftDays(GIFT_AD_TYPE,GiftBusiness.fromChannel(channel),store,giftDays,orderNo,pricing.getPricingNo(),pricing.getAlgoName());
        else orderSupport.deductBillingGift(request,GIFT_AD_TYPE,GiftBusiness.fromChannel(channel),store,giftDays,orderNo,pricing.getPricingNo(),pricing.getAlgoName(),brand);

        // 10. 扣款 + 写消费明细
        String changeType = "金字招牌";
        String finChannel = channel != null && channel == 4 ? "團購" : "外賣";
        orderSupport.writeAdConsume(order, request.getGroupCode(), brand, finChannel,
                actualTotal, changeType, request.getBdEmpId(), now);
        return AdOrderVO.from(order);
    }

    /* ==================== 内部方法 ==================== */

    private AdPricingSignboardVO requireActivePricing(Long algoId, Integer channel) {
        // 按「算法+業務頻道」定位启用中的定價配置（同算法多頻道时避免取错价）
        AdPricingSignboardVO pricing = pricingService.activeByAlgoAndChannel(algoId, channel);
        if (pricing == null) {
            throw new BusinessException(channel == null
                    ? "該算法未配置銷售定價或定價未啟用"
                    : "該算法在所选業務頻道未配置銷售定價或定價未啟用");
        }
        return pricing;
    }

    /** 按定价ID取定价；未启用或不存在一律拦（购买页按广告名称选方案时走这里） */
    private AdPricingSignboardVO requirePricingById(Long pricingId) {
        AdPricingSignboardVO pricing = pricingService.detail(pricingId);
        if (pricing == null) {
            throw new BusinessException("該定價配置不存在");
        }
        if (pricing.getStatus() == null || pricing.getStatus() != 1) {
            throw new BusinessException("該定價配置未啟用");
        }
        return pricing;
    }

    /**
     * 解析本次购买使用的定价。
     * <p>传了 pricingId 就以它为准：同算法同频道允许多条定价同时启用（各自带广告名称），
     * 再按 algoId+channel 取价会取到不确定的一条。未传则回落旧口径，兼容尚未改造的调用方。
     * <p>pricingId 必须属于本次购买的算法、且频道与请求频道一致——前端收窄不是安全边界。
     */
    private AdPricingSignboardVO resolvePricing(Long algoId, Integer channel, Long pricingId) {
        if (pricingId == null) {
            return requireActivePricing(algoId, channel);
        }
        AdPricingSignboardVO pricing = requirePricingById(pricingId);
        if (algoId != null && !algoId.equals(pricing.getAlgoId())) {
            throw new BusinessException("該定價不屬於所選算法");
        }
        if (channel != null && !channel.equals(pricing.getChannel())) {
            throw new BusinessException("該定價不屬於所選業務頻道");
        }
        return pricing;
    }

    /** 预售窗口内该商家(集团)已购买的活跃格子集合: 日期|标签|场景 */
    private Set<String> purchasedCells(Long algoId, String groupCode, LocalDate start, LocalDate end) {
        Set<String> purchased = new HashSet<>();
        if (!StringUtils.hasText(groupCode)) {
            return purchased;
        }
        List<Long> orderIds = orderMapper.selectList(
                new LambdaQueryWrapper<AdOrder>()
                        .select(AdOrder::getId)
                        .eq(AdOrder::getAlgoType, 13)
                        .eq(AdOrder::getAlgoId, algoId)
                        .eq(AdOrder::getGroupCode, groupCode)
                        .in(AdOrder::getStatus, 1, 2))
                .stream().map(AdOrder::getId).toList();
        if (orderIds.isEmpty()) {
            return purchased;
        }
        List<AdOrderItemSignboard> items = itemMapper.selectList(
                new LambdaQueryWrapper<AdOrderItemSignboard>()
                        .in(AdOrderItemSignboard::getOrderId, orderIds)
                        .ge(AdOrderItemSignboard::getBizDate, start)
                        .le(AdOrderItemSignboard::getBizDate, end)
                        .in(AdOrderItemSignboard::getDeliveryStatus, 1, 2));
        for (AdOrderItemSignboard item : items) {
            purchased.add(cellKey(item.getBizDate(), item.getLabelType(), item.getScenario()));
        }
        return purchased;
    }

    /** 格子唯一键: 日期|标签|场景。历史 NULL 对比类格子归入 all_macau。 */
    private static String cellKey(LocalDate date, String labelType, String scenario) {
        return date + "|" + labelType + "|" + normalizeStoredScenario(labelType, scenario);
    }

    /** 标签计价key: labelType:scenario。 */
    private static String labelKey(String labelType, String scenario) {
        return labelType + ":" + (normalizeStoredScenario(labelType, scenario) != null
                ? normalizeStoredScenario(labelType, scenario) : "");
    }

    /* ==================== 资格条件解析与评估 ==================== */

    /** 单条资格条件 */
    private static class Condition {
        String metric;
        String comparison;
        double value;
        String scope;
        /** 与下一条条件的关系: and/or */
        String nextOperator;
    }

    /** 场景资格条件（从算法配置解析） */
    private static class ScenarioCondition {
        String conditionDesc;
        /** 对比范围（allMerchants/…CategoryMerchants）；含 Category 时标签文案需带品类 */
        String qualificationScope;
        final List<Condition> conditions = new ArrayList<>();
    }

    /** 资格评估结果 */
    private static class QualificationResult {
        boolean qualified;
        /** 本门店实际情况描述（排名/数值），供前端弹窗展示 */
        String actualDesc;
    }

    /** 评估上下文: 当前门店数据 + 按品牌/频道过滤后的对比组 */
    private static class EvalContext {
        /** 当前门店（用于取品类等展示字段，缺失时 null） */
        BizStore store;
        BizStoreDataConfig current;
        final List<BizStoreDataConfig> allMacauGroup = new ArrayList<>();
        final List<BizStoreDataConfig> allMacauCategoryGroup = new ArrayList<>();
        final List<BizStoreDataConfig> districtGroup = new ArrayList<>();
        final List<BizStoreDataConfig> districtCategoryGroup = new ArrayList<>();
        boolean storeMissing = false;
        boolean regionMissing = false;
    }

    /**
     * 从算法配置中加载各标签x场景的资格条件
     * @return Map<labelType, Map<scenarioKey, ScenarioCondition>>
     *         scenarioKey: allMacau / allMacauCategory / district / districtCategory
     */
    private Map<String, Map<String, ScenarioCondition>> loadAlgoConditions(Long algoId) {
        Map<String, Map<String, ScenarioCondition>> result = new LinkedHashMap<>();
        AdAlgorithm algo = algorithmMapper.selectById(algoId);
        if (algo == null || !StringUtils.hasText(algo.getParams())) {
            return result;
        }
        try {
            Map<String, Object> params = JsonUtils.parseMap(algo.getParams());
            Object itemsObj = params.get("signboardItems");
            if (!(itemsObj instanceof List<?> itemsList)) return result;
            for (Object itemObj : itemsList) {
                if (!(itemObj instanceof Map<?, ?> item)) continue;
                String labelType = String.valueOf(item.get("labelType"));
                Map<String, ScenarioCondition> labelConditions = new LinkedHashMap<>();
                Object scenariosObj = item.get("scenarios");
                if (scenariosObj instanceof Map<?, ?> scenarios) {
                    for (String scenarioKey : SCENARIO_CONFIG_KEYS) {
                        Object scObj = scenarios.get(scenarioKey);
                        if (!(scObj instanceof Map<?, ?> scMap)) continue;
                        List<Condition> conditions = parseConditions(scMap);
                        if ("allMacau".equals(scenarioKey) || "district".equals(scenarioKey)) {
                            // 旧两场景配置可能混用品类/非品类条件，按范围拆分到四个独立场景。
                            Map<String, List<Condition>> grouped = conditions.stream()
                                    .collect(Collectors.groupingBy(c -> scenarioConfigKeyForScope(c.scope), LinkedHashMap::new, Collectors.toList()));
                            grouped.forEach((key, groupedConditions) -> putScenarioCondition(labelConditions, key, groupedConditions));
                        } else {
                            putScenarioCondition(labelConditions, scenarioKey, conditions);
                        }
                    }
                } else if (item.get("conditions") instanceof List<?> conditions) {
                    // 更早的 conditions 结构同样按范围拆入四场景。
                    Map<String, List<Condition>> grouped = parseConditionMaps(conditions).stream()
                            .collect(Collectors.groupingBy(c -> scenarioConfigKeyForScope(c.scope), LinkedHashMap::new, Collectors.toList()));
                    grouped.forEach((key, groupedConditions) -> putScenarioCondition(labelConditions, key, groupedConditions));
                }
                result.put(labelType, labelConditions);
            }
        } catch (Exception e) {
            // 解析失败不影响主流程
            log.warn("招牌算法场景条件解析失败: algoId={}, msg={}", algo != null ? algo.getId() : null, e.getMessage());
        }
        return result;
    }

    private static List<Condition> parseConditions(Map<?, ?> scenarioMap) {
        Object conditionsObj = scenarioMap.get("conditions");
        return conditionsObj instanceof List<?> conditions ? parseConditionMaps(conditions) : List.of();
    }

    private static List<Condition> parseConditionMaps(List<?> conditions) {
        List<Condition> result = new ArrayList<>();
        for (Object conditionObj : conditions) {
            if (!(conditionObj instanceof Map<?, ?> conditionMap)) continue;
            Condition condition = new Condition();
            condition.metric = conditionMap.get("qualificationMetric") != null
                    ? String.valueOf(conditionMap.get("qualificationMetric")) : "";
            condition.comparison = conditionMap.get("qualificationComparison") != null
                    ? String.valueOf(conditionMap.get("qualificationComparison")) : "ranking";
            condition.value = parseDouble(conditionMap.get("qualificationValue"));
            condition.scope = conditionMap.get("qualificationScope") != null
                    ? String.valueOf(conditionMap.get("qualificationScope")) : "allMerchants";
            condition.nextOperator = "or".equals(String.valueOf(conditionMap.get("nextOperator"))) ? "or" : "and";
            result.add(condition);
        }
        return result;
    }

    private static void putScenarioCondition(Map<String, ScenarioCondition> target, String scenarioKey, List<Condition> conditions) {
        if (conditions.isEmpty()) return;
        ScenarioCondition scenarioCondition = new ScenarioCondition();
        scenarioCondition.qualificationScope = scenarioScope(scenarioKey);
        scenarioCondition.conditionDesc = buildConditionDesc(scenarioKey, conditions);
        scenarioCondition.conditions.addAll(conditions);
        target.put(scenarioKey, scenarioCondition);
    }

    private record ScenarioConditionMatch(String key, ScenarioCondition condition) {}

    private static ScenarioConditionMatch resolveScenarioCondition(Map<String, ScenarioCondition> labelConditions, String apiScenario) {
        if (labelConditions == null) return null;
        String scenarioKey = scenarioConfigKey(apiScenario);
        ScenarioCondition condition = labelConditions.get(scenarioKey);
        if ((condition == null || condition.conditions.isEmpty()) && "allMacau".equals(scenarioKey)) {
            scenarioKey = "allMacauCategory";
            condition = labelConditions.get(scenarioKey);
        }
        if ((condition == null || condition.conditions.isEmpty()) && "district".equals(scenarioKey)) {
            scenarioKey = "districtCategory";
            condition = labelConditions.get(scenarioKey);
        }
        return condition == null ? null : new ScenarioConditionMatch(scenarioKey, condition);
    }

    private static double parseDouble(Object obj) {
        if (obj == null) return 0;
        try {
            return Double.parseDouble(String.valueOf(obj));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    /**
     * 构建资格评估上下文: 加载当前门店数据配置，并按定价的品牌+业务频道过滤对比组
     * （全澳 = 所有匹配门店；商圈 = 与当前门店 region 相同的匹配门店）
     */
    private EvalContext buildEvalContext(String brand, Integer channel, String storeCode) {
        EvalContext ctx = new EvalContext();
        if (!StringUtils.hasText(storeCode)) {
            ctx.storeMissing = true;
            return ctx;
        }
        BizStore store = storeMapper.selectOne(new LambdaQueryWrapper<BizStore>()
                .eq(BizStore::getStoreCode, storeCode).last("LIMIT 1"));
        if (store == null) {
            ctx.storeMissing = true;
            return ctx;
        }
        ctx.store = store;
        if (store.getRegion() == null) {
            ctx.regionMissing = true;
        }
        // 当前门店无配置时自动预生成（按 storeId 种子确定性随机）
        ctx.current = storeDataConfigMapper.selectOne(new LambdaQueryWrapper<BizStoreDataConfig>()
                .eq(BizStoreDataConfig::getStoreId, store.getId()));
        if (ctx.current == null) {
            StoreDataConfigDTO generated = storeDataConfigService.getConfig(store.getId());
            ctx.current = new BizStoreDataConfig();
            ctx.current.setStoreId(store.getId());
            ctx.current.setMonthlyOrders(generated.getMonthlyOrders());
            ctx.current.setMonthlyRepurchaseOrders(generated.getMonthlyRepurchaseOrders());
            ctx.current.setMonthlyPositiveOrders(generated.getMonthlyPositiveOrders());
            ctx.current.setMonthlyVisits(generated.getMonthlyVisits());
            ctx.current.setStoreFavorites(generated.getStoreFavorites());
            ctx.current.setMonthlyCustomers(generated.getMonthlyCustomers());
        }
        // 对比组: 品牌+频道匹配且已配置数据的有效门店
        Map<Long, BizStoreDataConfig> cfgByStoreId = storeDataConfigMapper.selectList(null).stream()
                .collect(Collectors.toMap(BizStoreDataConfig::getStoreId, c -> c, (a, b) -> a));
        List<BizStore> stores = storeMapper.selectList(null);
        for (BizStore s : stores) {
            if (!matchesBrandChannel(s, brand, channel)) continue;
            BizStoreDataConfig c = cfgByStoreId.get(s.getId());
            if (c == null) continue;
            ctx.allMacauGroup.add(c);
            boolean sameCategory = StringUtils.hasText(store.getCategory()) && store.getCategory().equals(s.getCategory());
            if (sameCategory) ctx.allMacauCategoryGroup.add(c);
            if (store.getRegion() != null && store.getRegion().equals(s.getRegion())) {
                ctx.districtGroup.add(c);
                if (sameCategory) ctx.districtCategoryGroup.add(c);
            }
        }
        // 确保当前门店参与排名（品牌/频道不匹配或配置刚生成时补入）
        if (ctx.allMacauGroup.stream().noneMatch(c -> c.getStoreId().equals(store.getId()))) {
            ctx.allMacauGroup.add(ctx.current);
        }
        if (StringUtils.hasText(store.getCategory())
                && ctx.allMacauCategoryGroup.stream().noneMatch(c -> c.getStoreId().equals(store.getId()))) {
            ctx.allMacauCategoryGroup.add(ctx.current);
        }
        if (store.getRegion() != null
                && ctx.districtGroup.stream().noneMatch(c -> c.getStoreId().equals(store.getId()))) {
            ctx.districtGroup.add(ctx.current);
        }
        if (store.getRegion() != null && StringUtils.hasText(store.getCategory())
                && ctx.districtCategoryGroup.stream().noneMatch(c -> c.getStoreId().equals(store.getId()))) {
            ctx.districtCategoryGroup.add(ctx.current);
        }
        return ctx;
    }

    /** 门店是否属于定价适用的品牌+业务频道（门店两字段均为逗号分隔多值） */
    private static boolean matchesBrandChannel(BizStore store, String brand, Integer channel) {
        if (StringUtils.hasText(brand)) {
            if (!StringUtils.hasText(store.getBrand())
                    || !List.of(store.getBrand().split(",")).contains(brand)) {
                return false;
            }
        }
        if (channel != null) {
            if (!StringUtils.hasText(store.getBizChannel())
                    || !List.of(store.getBizChannel().split(",")).contains(String.valueOf(channel))) {
                return false;
            }
        }
        return true;
    }

    /**
     * 评估当前门店是否满足场景条件（排名基于门店数据配置，与标签购买情况无关）
     * <p>
     * ranking: 对比组内排名 ≤ 值；percentage: 排名占比 ≤ 值%（前 X% 的商家）；absolute: 指标值 ≥ 值。
     * 多条条件按 nextOperator 以 and/or 左折叠组合。
     */
    private static QualificationResult evaluate(String scenarioKey, ScenarioCondition sc, EvalContext ctx) {
        QualificationResult r = new QualificationResult();
        if (ctx.storeMissing) {
            // 未选门店时展示阶段不拦截，下单时强制校验
            r.qualified = true;
            return r;
        }
        if (districtScenario(scenarioKey) && ctx.regionMissing) {
            r.qualified = false;
            r.actualDesc = "門店未設置所屬商圈，無法參與商圈對比";
            return r;
        }
        if (categoryScenario(scenarioKey) && !StringUtils.hasText(ctx.store.getCategory())) {
            r.qualified = false;
            r.actualDesc = "門店未設置品類，無法參與品類對比";
            return r;
        }
        List<BizStoreDataConfig> group = switch (scenarioKey) {
            case "allMacauCategory" -> ctx.allMacauCategoryGroup;
            case "districtCategory" -> ctx.districtCategoryGroup;
            case "district" -> ctx.districtGroup;
            default -> ctx.allMacauGroup;
        };
        String scopeLabel = districtScenario(scenarioKey) ? "商圈內" : "全澳";
        Boolean overall = null;
        StringBuilder actual = new StringBuilder();
        for (int i = 0; i < sc.conditions.size(); i++) {
            Condition c = sc.conditions.get(i);
            if (i > 0) {
                actual.append("or".equals(sc.conditions.get(i - 1).nextOperator) ? " 或 " : " 且 ");
            }
            int currentValue = metricValue(c.metric, ctx.current);
            // 竞争排名: 并列同名次（1 + 严格大于本门店的商家数）
            int rank = 1;
            for (BizStoreDataConfig g : group) {
                if (metricValue(c.metric, g) > currentValue) rank++;
            }
            boolean pass;
            switch (c.comparison) {
                case "percentage" -> {
                    pass = group.isEmpty() || rank * 100.0 <= c.value * group.size();
                    actual.append(scopeLabel).append(metricLabel(c.metric))
                            .append("前 ").append((int) c.value).append("%，本門店：第 ")
                            .append(rank).append("/").append(group.size()).append(" 名");
                }
                case "absolute" -> {
                    pass = currentValue >= (int) c.value;
                    actual.append(scopeLabel).append(metricLabel(c.metric))
                            .append(" ≥ ").append((int) c.value).append("，本門店：").append(currentValue);
                }
                default -> {
                    pass = rank <= (int) c.value;
                    actual.append(scopeLabel).append(metricLabel(c.metric))
                            .append("前 ").append((int) c.value).append(" 名，本門店：第 ")
                            .append(rank).append(" 名");
                }
            }
            actual.append(pass ? " ✔" : " ✘");
            if (overall == null) {
                overall = pass;
            } else if ("or".equals(sc.conditions.get(i - 1).nextOperator)) {
                overall = overall || pass;
            } else {
                overall = overall && pass;
            }
        }
        r.qualified = overall == null || overall;
        r.actualDesc = actual.toString();
        return r;
    }

    /** 指标值映射: 算法配置指标 → 门店数据配置字段 */
    private static int metricValue(String metric, BizStoreDataConfig c) {
        if (c == null) return 0;
        return switch (metric) {
            case "monthlyOrders" -> nz(c.getMonthlyOrders());
            case "monthlyRepurchase" -> nz(c.getMonthlyRepurchaseOrders());
            case "monthlyRating" -> nz(c.getMonthlyPositiveOrders());
            case "monthlyVisits" -> nz(c.getMonthlyVisits());
            case "storeFavorites", "favoritesCount" -> nz(c.getStoreFavorites());
            case "monthlyCustomers", "customerCount" -> nz(c.getMonthlyCustomers());
            default -> 0;
        };
    }

    private static int nz(Integer v) {
        return v == null ? 0 : v;
    }

    /** 下单时校验对比类标签: 资格 + 同标签一次购买仅能选择一种场景 + 与已购日期场景互斥。 */
    private void validateComparisonCells(AdPricingSignboardVO pricing, AdSignboardOrderRequest request,
                                         BizStore store, Set<String> purchased) {
        List<AdSignboardOrderRequest.CellSelection> comparisonCells = request.getCells().stream()
                .filter(c -> COMPARISON_LABELS.contains(c.getLabelType())).toList();
        if (comparisonCells.isEmpty()) {
            return;
        }
        if (store == null) {
            throw new BusinessException("請選擇門店後再購買對比類標籤");
        }
        Map<String, Map<String, ScenarioCondition>> algoConditions = loadAlgoConditions(pricing.getAlgoId());
        EvalContext ctx = buildEvalContext(pricing.getBrand(), pricing.getChannel(), request.getStoreCode());
        for (AdSignboardOrderRequest.CellSelection cell : comparisonCells) {
            String scenario = normalizeScenario(cell.getLabelType(), cell.getScenario());
            ScenarioConditionMatch match = resolveScenarioCondition(algoConditions.get(cell.getLabelType()), scenario);
            if (match == null || match.condition().conditions.isEmpty()) {
                continue;
            }
            QualificationResult r = evaluate(match.key(), match.condition(), ctx);
            if (!r.qualified) {
                throw new BusinessException("門店不滿足 " + cell.getLabelType() + " 標籤（"
                        + scenarioLabel(scenario) + "）購買條件："
                        + (r.actualDesc != null ? r.actualDesc : "資格不符"));
            }
        }
        // 一次购买中，同一标签类型只能选择一个场景。
        Map<String, Set<String>> scenariosByLabel = new LinkedHashMap<>();
        for (AdSignboardOrderRequest.CellSelection cell : comparisonCells) {
            String scenario = normalizeScenario(cell.getLabelType(), cell.getScenario());
            scenariosByLabel.computeIfAbsent(cell.getLabelType(), key -> new HashSet<>()).add(scenario);
        }
        for (Map.Entry<String, Set<String>> entry : scenariosByLabel.entrySet()) {
            if (entry.getValue().size() > 1) {
                throw new BusinessException(entry.getKey() + " 標籤一次購買僅可選擇一種展示場景，如需更換請先取消當前選擇");
            }
        }
        // 与历史已购格子互斥：同一天同一标签不能跨场景重复展示。
        for (AdSignboardOrderRequest.CellSelection cell : comparisonCells) {
            String scenario = normalizeScenario(cell.getLabelType(), cell.getScenario());
            for (String otherScenario : SCENARIO_API_VALUES) {
                if (otherScenario.equals(scenario)) continue;
                if (purchased.contains(cellKey(cell.getBizDate(), cell.getLabelType(), otherScenario))) {
                    throw new BusinessException(cell.getBizDate() + " 的 " + cell.getLabelType() + " 標籤已購買"
                            + scenarioLabel(otherScenario) + "場景，同一天同一標籤只能展示一種場景");
                }
            }
        }
    }

    /** 构建单个场景的条件描述文本。 */
    private static String buildConditionDesc(String scenarioKey, List<Condition> conditions) {
        if (conditions.isEmpty()) return "";
        StringBuilder sb = new StringBuilder();
        String scopeLabel = districtScenario(scenarioKey) ? "商圈內" : "全澳";
        for (int i = 0; i < conditions.size(); i++) {
            Condition cond = conditions.get(i);
            if (i > 0) {
                sb.append("or".equals(conditions.get(i - 1).nextOperator) ? " 或 " : " 且 ");
            }
            sb.append(scopeLabel).append(metricLabel(cond.metric))
                    .append(comparisonLabel(cond.comparison, formatConditionValue(cond.value)));
        }
        return sb.toString();
    }

    private static String formatConditionValue(double value) {
        return value == Math.rint(value) ? String.valueOf((long) value) : String.valueOf(value);
    }

    private static String metricLabel(String metric) {
        return switch (metric) {
            case "monthlyVisits" -> "月訪問量";
            case "monthlyOrders" -> "月訂單量";
            case "monthlyRepurchase" -> "月復購訂單數據";
            case "monthlyRating" -> "月好評訂單數據";
            case "storeFavorites", "favoritesCount" -> "門店收藏";
            case "monthlyCustomers", "customerCount" -> "顧客數";
            default -> metric;
        };
    }

    private static String comparisonLabel(String comparison, String value) {
        return switch (comparison) {
            case "ranking" -> "排名前 " + value + " 名";
            case "percentage" -> "前 " + value + "% 的商家";
            case "absolute" -> "≥ " + value;
            default -> "≥ " + value;
        };
    }

    /** 根据算法条件 + 当前门店数据填充 LabelPrice 的资格信息 */
    private static void fillQualificationInfo(AdSignboardInventoryVO.LabelPrice lp,
                                              Map<String, Map<String, ScenarioCondition>> algoConditions,
                                              EvalContext ctx) {
        // 统计类标签无场景，默认合格
        if (lp.getScenario() == null) {
            lp.setQualified(true);
            lp.setConditionDesc(null);
            return;
        }
        // 对比类标签：查找算法配置中对应的四场景条件；旧基础场景可回落到品类场景。
        Map<String, ScenarioCondition> labelConditions = algoConditions.get(lp.getLabelType());
        ScenarioConditionMatch match = resolveScenarioCondition(labelConditions, lp.getScenario());
        if (match == null || match.condition().conditions.isEmpty()) {
            // 算法无此场景条件配置，默认合格
            lp.setQualified(true);
            lp.setConditionDesc(null);
            return;
        }
        lp.setConditionDesc(match.condition().conditionDesc.isEmpty() ? null : match.condition().conditionDesc);
        lp.setQualificationScope(match.condition().qualificationScope);
        QualificationResult r = evaluate(match.key(), match.condition(), ctx);
        lp.setQualified(r.qualified);
        lp.setActualDesc(r.actualDesc);
    }

    /** 统计类标签展示用实际人数：收藏取门店收藏数、顾客数取近周期顾客数；其它标签无人数 */
    private static Integer actualCountOf(BizStoreDataConfig config, String labelType) {
        if (config == null) {
            return null;
        }
        return switch (labelType) {
            case "favorites" -> config.getStoreFavorites();
            case "customers" -> config.getMonthlyCustomers();
            default -> null;
        };
    }
}
