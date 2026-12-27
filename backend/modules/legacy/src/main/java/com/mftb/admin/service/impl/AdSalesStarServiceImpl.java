package com.mftb.admin.service.impl;

import com.mftb.admin.service.support.AdOrderPricingSnapshot;
import com.mftb.admin.service.support.AdStarAlgorithmParams;
import com.mftb.admin.service.support.MealSlotWindow;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdInventoryVO;
import com.mftb.admin.dto.AdOrderVO;
import com.mftb.admin.dto.AdPricingStarVO;
import com.mftb.admin.dto.AdStarOrderRequest;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.entity.AdCellLock;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdOrderItemStar;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.FinAccount;
import com.mftb.admin.entity.GroupbuyProduct;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdCellLockMapper;
import com.mftb.admin.mapper.AdOrderItemStarMapper;
import com.mftb.admin.mapper.AdOrderMapper;
import com.mftb.admin.service.AdCellQuotaService;
import com.mftb.admin.service.AdOrderSupport;
import com.mftb.admin.service.AdPricingStarService;
import com.mftb.admin.service.AdSalesStarService;
import com.mftb.admin.service.FinAccountService;
import com.mftb.admin.service.GroupbuyCatalogService;
import com.mftb.admin.service.FinWriteChainService;
import com.mftb.admin.service.SysConfigService;
import com.mftb.admin.util.AdAlgoTypeNames;
import com.mftb.admin.util.AdCalcUtils;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DuplicateKeyException;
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
import java.util.Objects;
import java.util.Set;

/**
 * 无敌星星广告销售服务实现（库存查询 + 下单扣款）
 * <p>
 * 售卖单位: 门店与商品维度均为商圈 x 日期 x 5餐段时段（商品不选门店，适用门店由团购业务系统预配置），
 * 均按商圈每日销售个数(dailySalesLimit)控制库存，默认 1 即独家占；退款/取消后释放可再售。
 * 格子单价: 门店与商品均为商圈日单价/5；多选格子按时段折扣+梯度折扣计价后从推广金账户扣款。
 * 商品星星仅开放团购到店频道；商品归属/在售由目录表 biz_groupbuy_product 裁决（requireOwned），
 * 名称快照服务端覆盖不信任前端；items 多商品子行与存量单商品请求经 normalizeItems 归一后同链路处理。
 * 存量商品订单的 meal_slot=fullDay（改造前全天口径）保留可读，防重校验视其覆盖当日全部餐段。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class AdSalesStarServiceImpl implements AdSalesStarService {

    /** 5 个餐段时段 */
    public static final List<String> MEAL_SLOTS = List.of("breakfast", "lunch", "afternoon", "dinner", "supper");

    /** 改造前商品维度全天售卖格子的时段标识：仅用于存量订单兼容（防重校验），新订单一律写实际餐段 */
    public static final String ALL_DAY_SLOT = "fullDay";

    /** 团购到店业务频道：商品星星唯一开放频道（RecommendChannel.GROUP_BUY=4） */
    private static final int GROUP_BUY_CHANNEL = 4;

    /** 加购锁定时长（秒）: 商家加购后锁定格子，其它商家看到已售罄，到期自动释放；
     *  实际时长从 sys_config（ad_click_cart_lock_seconds）读取，规则配置页可修改 */

    /**
     * 餐段开始分钟（规则中心》时段配置优先，缺失回落默认）。
     * <p>不再在本类硬编码整点小时：时段是全系统公共口径，订单状态判定与购买页都读同一份配置。
     *
     * @return 识别不了的时段（如存量 fullDay）回 null，表示不做开售线限制
     */
    private Integer slotStartMinute(String slotKey) {
        int[] range = MealSlotWindow.resolve(sysConfigService::getConfigValueCached, slotKey);
        return range == null ? null : range[0];
    }

    private final AdAlgorithmMapper algorithmMapper;
    private final AdCellLockMapper lockMapper;
    private final AdOrderMapper orderMapper;
    private final AdOrderItemStarMapper itemMapper;
    private final AdPricingStarService pricingService;
    private final AdCellQuotaService cellQuotaService;
    private final AdOrderSupport orderSupport;
    private final FinAccountService accountService;
    private final SysConfigService sysConfigService;
    private final FinWriteChainService finWriteChainService;
    private final BizSeqService bizSeqService;
    private final OperatorResolver operatorResolver;
    private final GroupbuyCatalogService catalogService;

    /* ==================== 库存查询 ==================== */

    @Override
    public AdInventoryVO inventory(Long algoId, String storeCode, String groupCode, Integer channel, Long pricingId) {
        AdAlgorithm algorithm = requirePurchasableAlgorithm(algoId);
        boolean product = isProductStar(algorithm);
        if (product && !Objects.equals(channel, GROUP_BUY_CHANNEL)) {
            throw new BusinessException(422, "商品無敵星星僅支持團購到店頻道購買");
        }
        AdPricingStarVO pricing = resolvePricing(algoId, channel, pricingId);
        if (pricing.getRegionPrices().isEmpty()) {
            throw new BusinessException("該算法未配置商圈計價");
        }
        // 屏蔽商家拦截（规则6）
        requireNotBlocked(pricing, storeCode, groupCode);

        // 区域限制（规则8）：开启后按門店主档大区过滤商圈库存，跨区不可见；
        // 归属只认门店 region 字段，不用集团/配送范围推断；门店未维护区域时不隐藏（下单服务端仍拦截）
        Integer storeAreaGroup = null;
        if (Integer.valueOf(1).equals(pricing.getAreaRestrictionEnabled()) && StringUtils.hasText(storeCode)) {
            BizStore restricted = orderSupport.findStore(storeCode);
            storeAreaGroup = restricted == null ? null : areaGroupOfRegion(restricted.getRegion());
        }
        final int buyerAreaGroup = storeAreaGroup == null ? 0 : storeAreaGroup;

        LocalDate today = LocalDate.now();
        LocalDateTime now = LocalDateTime.now();
        // 规则1: 仅预售期内可售；规则2: 仅遍历定价已配置商圈
        LocalDate endDate = today.plusDays(pricing.getPresaleDays() - 1L);
        Map<String, Integer> occupied = occupiedCounts(today, endDate);
        Map<String, Set<String>> lockGroups = activeLockGroups(algoId, today, endDate);
        Set<String> sellSlots = parseSellSlots(pricing.getSellTimeSlots());
        List<String> slots = MEAL_SLOTS;
        BigDecimal cellDivisor = BigDecimal.valueOf(MEAL_SLOTS.size());

        AdInventoryVO vo = new AdInventoryVO();
        vo.setAlgoId(algoId);
        vo.setPresaleDays(pricing.getPresaleDays());
        vo.setDiscountTiers(pricing.getDiscountTiers());
        vo.setSlotDiscounts(pricing.getSlotDiscounts());
        for (AdPricingStarVO.RegionPriceItem regionPrice : pricing.getRegionPrices()) {
            // 跨区商圈直接跳过：不进入格子列表，商家端无从展示与加购
            if (buyerAreaGroup != 0 && areaGroupOfRegion(regionPrice.getRegion()) != buyerAreaGroup) {
                continue;
            }
            BigDecimal cellPrice = AdCalcUtils.round2(regionPrice.getDailyPrice()
                    .divide(cellDivisor, RoundingMode.HALF_UP));
            int salesLimit = regionPrice.getDailySalesLimit() == null || regionPrice.getDailySalesLimit() < 1
                    ? 1 : regionPrice.getDailySalesLimit();
            for (LocalDate date = today; !date.isAfter(endDate); date = date.plusDays(1)) {
                for (String slot : slots) {
                    AdInventoryVO.Cell cell = new AdInventoryVO.Cell();
                    cell.setBizDate(date);
                    cell.setRegion(regionPrice.getRegion());
                    cell.setMealSlot(slot);
                    cell.setCellPrice(cellPrice);
                    cell.setSalesLimit(salesLimit);
                    String key = cellKey(date, regionPrice.getRegion(), slot);
                    int taken = takenCount(key, occupied, lockGroups, groupCode);
                    cell.setRemaining(Math.max(0, salesLimit - taken));
                    cell.setStatus(resolveCellStatus(date, slot, salesLimit, taken, sellSlots, today, now));
                    vo.getCells().add(cell);
                }
            }
        }
        // 保证前端按日期/商圈/餐段稳定渲染
        vo.getCells().sort(Comparator.comparing(AdInventoryVO.Cell::getBizDate)
                .thenComparing(AdInventoryVO.Cell::getRegion)
                .thenComparing(AdInventoryVO.Cell::getMealSlot));
        return vo;
    }

    /**
     * 格子状态判定:
     * 规则3 占用数(活跃订单)+其它商家锁数 达到库存 → 已售罄（退款后释放）;
     * 规则7 不在定价可售时段内 → 不可售;
     * 规则5 当天已过时段开始时间 → 不可售。
     */
    private String resolveCellStatus(LocalDate date, String slot, int salesLimit, int taken,
                                     Set<String> sellSlots, LocalDate today, LocalDateTime now) {
        if (taken >= salesLimit) {
            return "soldOut";
        }
        if (!sellSlots.contains(slot)) {
            return "unavailable";
        }
        Integer startMinute = slotStartMinute(slot);
        if (date.isEqual(today) && startMinute != null && now.getHour() * 60 + now.getMinute() >= startMinute) {
            return "unavailable";
        }
        return "available";
    }

    /* ==================== 下单扣款 ==================== */

    private PreparedOrder prepareOrder(AdStarOrderRequest request) {
        AdAlgorithm algorithm = requirePurchasableAlgorithm(request.getAlgoId());
        AdPricingStarVO pricing = resolvePricing(request.getAlgoId(), request.getChannel(), request.getPricingId());
        // 卡片级销售总开关：停售时服务端直接拒绝下单（前端禁用只是体验层）
        AdDisplayConfigHolder.assertSalesEnabled(1, pricing.getChannel(), null, algorithm.getBrand());
        if (pricing.getRegionPrices().isEmpty()) {
            throw new BusinessException("該算法未配置商圈計價");
        }
        boolean product = isProductStar(algorithm);
        String brand = algorithm.getBrand();
        if (product && !Objects.equals(request.getChannel(), GROUP_BUY_CHANNEL)) {
            throw new BusinessException(422, "商品無敵星星僅支持團購到店頻道購買");
        }
        if (product && StringUtils.hasText(request.getStoreCode())) {
            throw new BusinessException(422, "商品購買不選門店，適用門店由團購業務系統決定");
        }
        // 按天售卖：梯度折扣按「天数」命中，必须在 normalizeItems 展开 fullDay→5 餐段前统计原始整天格数
        int dayCount = countFullDayCells(request);
        // 归一化为商品子行：items 多商品或存量单商品请求；归属/在售由目录表裁决，名称快照服务端覆盖
        List<AdStarOrderRequest.ItemSelection> orderItems = normalizeItems(algorithm, request, brand);
        List<AdStarOrderRequest.CellSelection> allCells = flattenCells(orderItems);
        if (product) {
            for (AdStarOrderRequest.ItemSelection item : orderItems) {
                requireProductNotPurchased(algorithm, item);
            }
        }
        // 屏蔽商家拦截（规则6）
        requireNotBlocked(pricing, request.getStoreCode(), request.getGroupCode());

        // 只读准备不查询或锁定钱包；真实下单在计价完成后锁钱包。

        // 2. 格子去重 + 窗口/定价校验
        LocalDate today = LocalDate.now();
        LocalDateTime now = LocalDateTime.now();
        LocalDate endDate = today.plusDays(pricing.getPresaleDays() - 1L);
        Set<String> sellSlots = parseSellSlots(pricing.getSellTimeSlots());
        List<String> slotsAllowed = MEAL_SLOTS;
        Map<Integer, BigDecimal> regionDailyPrice = new LinkedHashMap<>();
        Map<Integer, Integer> regionSalesLimit = new LinkedHashMap<>();
        for (AdPricingStarVO.RegionPriceItem item : pricing.getRegionPrices()) {
            regionDailyPrice.put(item.getRegion(), item.getDailyPrice());
            regionSalesLimit.put(item.getRegion(), item.getDailySalesLimit() == null || item.getDailySalesLimit() < 1
                    ? 1 : item.getDailySalesLimit());
        }
        Set<String> requestKeys = new HashSet<>();
        // 规则8预解析：区域限制只查一次門店主档，避免逐格重复查库
        Integer buyerAreaGroup = null;
        if (Integer.valueOf(1).equals(pricing.getAreaRestrictionEnabled()) && !product) {
            BizStore areaStore = orderSupport.findStore(request.getStoreCode());
            buyerAreaGroup = areaStore == null ? null : areaGroupOfRegion(areaStore.getRegion());
        }
        for (AdStarOrderRequest.CellSelection cell : allCells) {
            if (cell.getBizDate() == null || cell.getRegion() == null || !StringUtils.hasText(cell.getMealSlot())) {
                throw new BusinessException("格子信息不完整");
            }
            if (!slotsAllowed.contains(cell.getMealSlot())) {
                throw new BusinessException("非法的時段: " + cell.getMealSlot());
            }
            if (cell.getBizDate().isBefore(today) || cell.getBizDate().isAfter(endDate)) {
                throw new BusinessException("購買日期超出預售窗口(" + today + " ~ " + endDate + ")");
            }
            if (!regionDailyPrice.containsKey(cell.getRegion())) {
                throw new BusinessException("商圈未配置計價");
            }
            // 规则8: 区域限制开启后，門店主档大区与商圈大区必须一致（商品维度不绑定门店，不适用）
            if (buyerAreaGroup != null && buyerAreaGroup != 0 && areaGroupOfRegion(cell.getRegion()) != buyerAreaGroup) {
                throw new BusinessException("已開啟區域限制：門店與該商圈不屬同一區域（澳門/氹仔），跨區不可購買");
            }
            // 规则7: 定价可售时段限制
            if (!sellSlots.contains(cell.getMealSlot())) {
                throw new BusinessException("該時段不在可售時段範圍內");
            }
            // 规则5: 当天已过时段开始时间不可购买
            Integer startMinute = slotStartMinute(cell.getMealSlot());
            if (cell.getBizDate().isEqual(today) && startMinute != null
                    && now.getHour() * 60 + now.getMinute() >= startMinute) {
                throw new BusinessException("該時段已開始，無法購買");
            }
            if (!requestKeys.add(cellKey(cell.getBizDate(), cell.getRegion(), cell.getMealSlot()))) {
                throw new BusinessException("選購格子重複");
            }
        }

        // 3. 库存校验（仅活跃订单占用格子）+ 规则4 其它商家加购锁校验 + 原子占位（防并发超卖）
        Map<String, Integer> occupied = occupiedCounts(today, endDate);
        Map<String, Set<String>> lockGroups = activeLockGroups(request.getAlgoId(), today, endDate);
        for (AdStarOrderRequest.CellSelection cell : allCells) {
            String key = cellKey(cell.getBizDate(), cell.getRegion(), cell.getMealSlot());
            int taken = takenCount(key, occupied, lockGroups, request.getGroupCode());
            int limit = salesLimitOfKey(key, regionSalesLimit);
            if (taken >= limit) {
                throw new BusinessException("部分格子已售罄，請刷新後重新選擇");
            }
            // 这里只读核验库存；真实下单在钱包锁内执行原子占位。
        }

        // 4. 计价: 先时段折扣（全时段/单独时段），再按时段个数梯度折上折；商品与门店同口径（格子价=商圈日单价/5）
        BigDecimal cellUnitDivisor = BigDecimal.valueOf(MEAL_SLOTS.size());
        Map<Integer, Map<String, Object>> slotDiscountByRegion = AdCalcUtils.parseSlotDiscounts(pricing.getSlotDiscounts());
        // 同商品同日期同商圈选购的餐段集合（门店订单无商品，按日期×商圈聚合）：集齐全部 5 段时适用全时段折扣
        Map<String, Set<String>> coveredSlotsByKey = new LinkedHashMap<>();
        for (AdStarOrderRequest.ItemSelection item : orderItems) {
            for (AdStarOrderRequest.CellSelection cell : item.getCells()) {
                String coverKey = (product ? item.getProductId() + "|" : "") + cell.getBizDate() + "|" + cell.getRegion();
                coveredSlotsByKey.computeIfAbsent(coverKey, k -> new HashSet<>()).add(cell.getMealSlot());
            }
        }
        BigDecimal originalTotal = BigDecimal.ZERO;
        BigDecimal slotDiscountedTotal = BigDecimal.ZERO;
        Map<String, BigDecimal> cellPriceMap = new LinkedHashMap<>();
        Map<String, BigDecimal> cellDiscountedMap = new LinkedHashMap<>();
        for (AdStarOrderRequest.ItemSelection item : orderItems) {
            for (AdStarOrderRequest.CellSelection cell : item.getCells()) {
                BigDecimal cellPrice = AdCalcUtils.round2(regionDailyPrice.get(cell.getRegion())
                        .divide(cellUnitDivisor, RoundingMode.HALF_UP));
                String key = cellKey(cell.getBizDate(), cell.getRegion(), cell.getMealSlot());
                cellPriceMap.put(key, cellPrice);
                originalTotal = originalTotal.add(cellPrice);
                String coverKey = (product ? item.getProductId() + "|" : "") + cell.getBizDate() + "|" + cell.getRegion();
                Set<String> covered = coveredSlotsByKey.get(coverKey);
                BigDecimal factor = AdCalcUtils.slotDiscountFactor(
                        slotDiscountByRegion.get(cell.getRegion()), cell.getMealSlot(),
                        covered != null && covered.containsAll(MEAL_SLOTS));
                BigDecimal discounted = AdCalcUtils.round2(cellPrice.multiply(factor)
                        .divide(BigDecimal.valueOf(100), RoundingMode.HALF_UP));
                cellDiscountedMap.put(key, discounted);
                slotDiscountedTotal = slotDiscountedTotal.add(discounted);
            }
        }
        // 时段个数梯度折扣匹配总格子数，对时段折扣后的价格再打折（折上折）
        // 时段个数梯度折扣匹配总格子数，对时段折扣后的价格再打折（折上折）；
        // 按天售卖（dayCount>0）时前端与本页均按「天数」命中梯度（阈值键沿用 minSlots 承载天数），不能用展开后的 5×天数
        int tierCount = dayCount > 0 ? dayCount : allCells.size();
        BigDecimal discountPercent = AdCalcUtils.matchDiscountTier(pricing.getDiscountTiers(), "minSlots", tierCount);
        BigDecimal actualTotal = AdCalcUtils.round2(slotDiscountedTotal.multiply(discountPercent)
                .divide(BigDecimal.valueOf(100), RoundingMode.HALF_UP));
        BigDecimal discountAmount = originalTotal.subtract(actualTotal);

        return new PreparedOrder(algorithm,pricing,product,brand,orderItems,allCells,regionSalesLimit,originalTotal,actualTotal,cellPriceMap,cellDiscountedMap,discountPercent);
    }

    private record PreparedOrder(AdAlgorithm algorithm,AdPricingStarVO pricing,boolean product,String brand,
        List<AdStarOrderRequest.ItemSelection> orderItems,List<AdStarOrderRequest.CellSelection> allCells,
        Map<Integer,Integer> limits,BigDecimal original,BigDecimal actual,Map<String,BigDecimal> prices,
        Map<String,BigDecimal> discountedPrices,BigDecimal percent) {}

    @Override
    @Transactional(readOnly=true)
    public com.mftb.admin.dto.AdBillingQuoteVO quote(AdStarOrderRequest request) {
        PreparedOrder p=prepareOrder(request);
        return com.mftb.admin.service.support.AdBillingQuoteSupport.build(p.pricing().getId(),p.pricing(),request,p.original(),p.actual(),BigDecimal.ZERO,p.actual());
    }

    @Override
    @Transactional(rollbackFor=Exception.class)
    public AdOrderVO placeOrder(AdStarOrderRequest request) {
        PreparedOrder p=prepareOrder(request);
        AdAlgorithm algorithm=p.algorithm();
        AdPricingStarVO pricing=p.pricing();
        boolean product=p.product();
        String brand=p.brand();
        List<AdStarOrderRequest.ItemSelection> orderItems=p.orderItems();
        List<AdStarOrderRequest.CellSelection> allCells=p.allCells();
        Map<String,BigDecimal> cellPriceMap=p.prices(),cellDiscountedMap=p.discountedPrices();
        BigDecimal originalTotal=p.original(),actualTotal=p.actual(),discountPercent=p.percent();
        BigDecimal discountAmount=originalTotal.subtract(actualTotal);
        LocalDateTime now=LocalDateTime.now();
        FinAccount account=request.getResolvedContext()==null?accountService.requireUsable(request.getGroupCode(),brand)
            :accountService.requireUsable(request.getGroupCode(),brand,request.billingCurrency());
        com.mftb.admin.service.support.AdBillingQuoteSupport.assertAmount(request,actualTotal);
        for (var cell:allCells) cellQuotaService.takeCell(AdCellQuotaService.MODULE_STAR,cell.getBizDate(),cell.getRegion(),cell.getMealSlot(),p.limits().get(cell.getRegion()));
        // 5. 余额校验
        BigDecimal balance = account.getVirtualBalance() == null ? BigDecimal.ZERO : account.getVirtualBalance();
        if (balance.compareTo(actualTotal) < 0) {
            throw new BusinessException("推廣金餘額不足，當前餘額 " + balance + "，需支付 " + actualTotal);
        }

        // 6. 写订单主表 + 明细 + 财务扣款（非 BusinessException 一律转为友好提示，避免「系统繁忙」）
        try {
        String orderNo = bizSeqService.next(BizSeqService.RULE_AD_ORDER_STAR);
        BizStore store = orderSupport.findStore(request.getStoreCode());

        AdOrder order = new AdOrder();
        orderSupport.applyBillingSnapshot(order,request,brand);
        order.setOrderNo(orderNo);
        order.setAlgoType(algorithm.getAlgoType());
        order.setAlgoId(algorithm.getId());
        order.setAlgoName(algorithm.getAlgoName());
        order.setAlgoCode(algorithm.getAlgoCode());
        order.setBrand(brand);
        // 频道以命中定价为准：算法自身的頻道字段存量大量为空，直接取会把订单写成无频道
        order.setChannel(pricing.getChannel() != null ? pricing.getChannel() : algorithm.getChannel());
        order.setGroupCode(request.getGroupCode());
        order.setGroupName(orderSupport.resolveGroupName(request.getGroupCode()));
        order.setStoreCode(store != null ? store.getStoreCode() : request.getStoreCode());
        order.setStoreName(store != null ? store.getStoreName() : null);
        // 推广对象与商品快照：target_type 由算法协议推导；商品名称为客户端快照，真实目录接入后由服务端覆盖
        order.setTargetType(product ? 2 : 1);
        // 单商品订单主表写商品快照（兼容存量列表/筛选）；多商品订单主表商品列置空并记子行数，归属下沉明细
        if (product && orderItems.size() == 1) {
            order.setProductId(orderItems.get(0).getProductId());
            order.setProductName(orderItems.get(0).getProductName());
        } else if (product) {
            order.setProductCount(orderItems.size());
        }
        order.setBdEmpId(request.getBdEmpId());
        // 下单人快照: 当前登录的业务人员
        orderSupport.applyOperatorSnapshot(order);
        order.setItemCount(allCells.size());
        order.setOriginalAmount(originalTotal);
        order.setDiscountAmount(discountAmount);
        order.setActualAmount(actualTotal);
        order.setRefundAmount(BigDecimal.ZERO);
        order.setRefundEnabled(pricing.getRefundEnabled()); // 退款开关快照
        // 成交定价快照：本单之后的退款/取消/金额重算只读这份快照，
        // 定价改梯度、停用或被删除都不得改写已成交订单的应退金额。
        AdOrderPricingSnapshot.ofStar(pricing).applyTo(order);
        order.setStatus(1); // 初始状态=待推广，查询时动态计算真实状态
        order.setOrderTime(now);
        order.setPayTime(now);
        order.setRemark(request.getRemark());
        order.setUpdatedBy(operatorResolver.currentOperatorName());
        order.setDeleted(0);
        orderMapper.insert(order);

        for (AdStarOrderRequest.ItemSelection productItem : orderItems) {
            for (AdStarOrderRequest.CellSelection cell : productItem.getCells()) {
                String key = cellKey(cell.getBizDate(), cell.getRegion(), cell.getMealSlot());
                BigDecimal originalPrice = cellPriceMap.get(key);
                // 明细实付 = 时段折扣后价格 x 梯度折扣（与总价同算法）
                BigDecimal salePrice = AdCalcUtils.round2(cellDiscountedMap.get(key).multiply(discountPercent)
                        .divide(BigDecimal.valueOf(100), RoundingMode.HALF_UP));
                AdOrderItemStar item = new AdOrderItemStar();
                item.setOrderId(order.getId());
                item.setOrderNo(orderNo);
                item.setBizDate(cell.getBizDate());
                item.setRegion(cell.getRegion());
                item.setMealSlot(cell.getMealSlot());
                item.setProductId(product ? productItem.getProductId() : null);
                item.setProductName(product ? productItem.getProductName() : null);
                item.setOriginalPrice(originalPrice);
                item.setSalePrice(salePrice);
                item.setRefundPrice(BigDecimal.ZERO);
                item.setDeliveryStatus(1);
                item.setDeleted(0);
                itemMapper.insert(item);
            }
        }

        // 7. 扣款 + 写消费明细（财务写入链: 按充值批次 FIFO 拆分挂批次号, 变动类别=广告类型）
        // 财务明细的业务线标签以命中定价的频道为准：团购到店订单不能继续记成外卖，否则对账报表串业务线
        String changeType = AdAlgoTypeNames.of(algorithm.getAlgoType());
        String financeChannelLabel = Objects.equals(order.getChannel(), GROUP_BUY_CHANNEL) ? "團購" : "外賣";
        String firstDetailId = finWriteChainService.writeAdConsume(
                request.getGroupCode(), order.getGroupName(), brand, order.getCurrencyCode(), order.getBillingTerritoryCode(),
                order.getStoreCode(), order.getStoreName(), financeChannelLabel,
                actualTotal, changeType, request.getBdEmpId(),
                changeType + "廣告購買 訂單" + orderNo, orderNo, now);

        order.setFlowNo(firstDetailId);
        orderMapper.updateById(order);

        // 8. 下单成功后释放本商家对这些格子的加购锁（规则4）
        releaseLocks(request.getAlgoId(), request.getGroupCode(), allCells);
        return AdOrderVO.from(order);
        } catch (BusinessException e) {
            throw e;  // 业务异常直接抛出，由全局处理器处理
        } catch (DuplicateKeyException e) {
            log.warn("下单并发冲突(订单号重复): algoId={}, groupCode={}", request.getAlgoId(), request.getGroupCode());
            throw new BusinessException("訂單編號生成衝突，請稍後重試");
        } catch (Exception e) {
            log.error("广告下单异常: algoId={}, groupCode={}, storeCode={}, cells={}",
                    request.getAlgoId(), request.getGroupCode(), request.getStoreCode(),
                    request.getCells().size(), e);
            throw new BusinessException("下單失敗: " + e.getMessage());
        }
    }

    /* ==================== 加购锁定（规则4: 60秒） ==================== */

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void lockCells(AdStarOrderRequest request) {
        AdAlgorithm lockAlgorithm = requirePurchasableAlgorithm(request.getAlgoId());
        boolean product = isProductStar(lockAlgorithm);
        AdPricingStarVO pricing = requireActivePricing(request.getAlgoId(), request.getChannel());
        if (pricing.getRegionPrices().isEmpty()) {
            throw new BusinessException("該算法未配置商圈計價");
        }
        if (product && !Objects.equals(request.getChannel(), GROUP_BUY_CHANNEL)) {
            throw new BusinessException(422, "商品無敵星星僅支持團購到店頻道購買");
        }
        // 与下单同源的商品子行归一：items 多商品或存量单商品请求，归属/互斥一并裁决
        List<AdStarOrderRequest.ItemSelection> lockItems = normalizeItems(lockAlgorithm, request, lockAlgorithm.getBrand());
        List<AdStarOrderRequest.CellSelection> lockCells = flattenCells(lockItems);
        requireNotBlocked(pricing, request.getStoreCode(), request.getGroupCode());

        LocalDate today = LocalDate.now();
        LocalDateTime now = LocalDateTime.now();
        LocalDate endDate = today.plusDays(pricing.getPresaleDays() - 1L);
        Set<String> sellSlots = parseSellSlots(pricing.getSellTimeSlots());
        List<String> slotsAllowed = MEAL_SLOTS;
        Set<Integer> configuredRegions = new HashSet<>();
        Map<Integer, Integer> regionSalesLimit = new LinkedHashMap<>();
        for (AdPricingStarVO.RegionPriceItem item : pricing.getRegionPrices()) {
            configuredRegions.add(item.getRegion());
            regionSalesLimit.put(item.getRegion(), item.getDailySalesLimit() == null || item.getDailySalesLimit() < 1
                    ? 1 : item.getDailySalesLimit());
        }
        Map<String, Integer> occupied = occupiedCounts(today, endDate);
        Map<String, Set<String>> lockGroups = activeLockGroups(request.getAlgoId(), today, endDate);

        for (AdStarOrderRequest.CellSelection cell : lockCells) {
            if (cell.getBizDate() == null || cell.getRegion() == null || !StringUtils.hasText(cell.getMealSlot())) {
                throw new BusinessException("格子信息不完整");
            }
            if (!slotsAllowed.contains(cell.getMealSlot())) {
                throw new BusinessException("非法的時段: " + cell.getMealSlot());
            }
            if (cell.getBizDate().isBefore(today) || cell.getBizDate().isAfter(endDate)) {
                throw new BusinessException("鎖定日期超出預售窗口");
            }
            if (!configuredRegions.contains(cell.getRegion())) {
                throw new BusinessException("商圈未配置計價");
            }
            if (!sellSlots.contains(cell.getMealSlot())) {
                throw new BusinessException("該時段不在可售時段範圍內");
            }
            Integer startMinute = slotStartMinute(cell.getMealSlot());
            if (cell.getBizDate().isEqual(today) && startMinute != null
                    && now.getHour() * 60 + now.getMinute() >= startMinute) {
                throw new BusinessException("該時段已開始，無法加購");
            }
            String key = cellKey(cell.getBizDate(), cell.getRegion(), cell.getMealSlot());
            int taken = takenCount(key, occupied, lockGroups, request.getGroupCode());
            int limit = salesLimitOfKey(key, regionSalesLimit);
            if (taken >= limit) {
                throw new BusinessException("該時段已售罄");
            }
        }

        LocalDateTime expireAt = now.plusSeconds(sysConfigService.getAdClickCartLockSeconds());
        for (AdStarOrderRequest.CellSelection cell : lockCells) {
            // 先清理该格子的过期锁与本人旧锁，再写入新锁（续期）
            lockMapper.delete(new LambdaQueryWrapper<AdCellLock>()
                    .eq(AdCellLock::getAlgoId, request.getAlgoId())
                    .eq(AdCellLock::getBizDate, cell.getBizDate())
                    .eq(AdCellLock::getRegion, cell.getRegion())
                    .eq(AdCellLock::getMealSlot, cell.getMealSlot())
                    .and(w -> w.le(AdCellLock::getExpireAt, now)
                            .or().eq(AdCellLock::getGroupCode, request.getGroupCode())));
            AdCellLock lock = new AdCellLock();
            lock.setAlgoId(request.getAlgoId());
            lock.setBizDate(cell.getBizDate());
            lock.setRegion(cell.getRegion());
            lock.setMealSlot(cell.getMealSlot());
            lock.setGroupCode(request.getGroupCode());
            lock.setStoreCode(request.getStoreCode());
            lock.setExpireAt(expireAt);
            try {
                lockMapper.insert(lock);
            } catch (DuplicateKeyException e) {
                throw new BusinessException("該時段已被其他商家加購鎖定，請稍後再試");
            }
        }
    }

    @Override
    public void unlockCells(AdStarOrderRequest request) {
        List<AdStarOrderRequest.CellSelection> cells = expandFullDayCells(request.getItems() != null && !request.getItems().isEmpty()
                ? flattenCells(request.getItems()) : request.getCells());
        if (cells == null) {
            return;
        }
        for (AdStarOrderRequest.CellSelection cell : cells) {
            if (cell.getBizDate() == null || cell.getRegion() == null || !StringUtils.hasText(cell.getMealSlot())) {
                continue;
            }
            lockMapper.delete(new LambdaQueryWrapper<AdCellLock>()
                    .eq(AdCellLock::getAlgoId, request.getAlgoId())
                    .eq(AdCellLock::getGroupCode, request.getGroupCode())
                    .eq(AdCellLock::getBizDate, cell.getBizDate())
                    .eq(AdCellLock::getRegion, cell.getRegion())
                    .eq(AdCellLock::getMealSlot, cell.getMealSlot()));
        }
    }

    /* ==================== 内部方法 ==================== */

    private AdAlgorithm requirePurchasableAlgorithm(Long algoId) {
        AdAlgorithm algorithm = algorithmMapper.selectById(algoId);
        if (algorithm == null) {
            // 逻辑删除的行不在 @TableLogic 视图里；按定版口径算法删除不影响已启用定价售卖，
            // 回查含删除的快照，避免把"已删除"误报成"不存在"而误拦购买。
            algorithm = algorithmMapper.selectByIdIncludeDeleted(algoId);
        }
        if (algorithm == null) {
            throw new BusinessException("算法不存在");
        }
        // 不再校验算法 status：定价能不能卖由定价自己的 status + 屏蔽名单裁决（2026-12-03 定版）。
        return algorithm;
    }

    /** 推广对象判定：星星算法按协议 targetType，无协议/非星星一律门店语义。 */
    private static boolean isProductStar(AdAlgorithm algorithm) {
        Integer target = AdStarAlgorithmParams.starTargetType(algorithm);
        return target != null && target == AdStarAlgorithmParams.PRODUCT;
    }

    /**
     * 请求归一化为商品子行（下单/加锁同源）：
     * - 门店星星：单行无商品，拒绝任何商品标识；
     * - 商品星星 items：每行归属（存在/属于该集团+品牌/在售）由目录表裁决，商品名一律以目录快照覆盖（不信任前端）；
     *   重复商品行拒绝，一格一商品由跨行格子互斥裁决；
     * - 商品星星存量单商品请求（顶层 productId+cells）：归一为单行走同一归属校验。
     */
    private List<AdStarOrderRequest.ItemSelection> normalizeItems(AdAlgorithm algorithm, AdStarOrderRequest request, String brand) {
        boolean product = isProductStar(algorithm);
        boolean hasItems = request.getItems() != null && !request.getItems().isEmpty();
        if (!product) {
            if (hasItems || StringUtils.hasText(request.getProductId())) {
                throw new BusinessException(422, "僅商品算法訂單可攜帶商品標識");
            }
            requireNotEmptyCells(request.getCells());
            return List.of(singleItem(null, null, request.getCells()));
        }
        if (hasItems) {
            if (StringUtils.hasText(request.getProductId())) {
                throw new BusinessException(422, "items 與頂層商品字段二選一");
            }
            Set<String> seenCodes = new HashSet<>();
            List<String> codes = new ArrayList<>();
            for (AdStarOrderRequest.ItemSelection item : request.getItems()) {
                String code = item.getProductId().trim();
                if (!seenCodes.add(code)) {
                    throw new BusinessException(422, "存在重複商品子行，請合併同商品格子");
                }
                codes.add(code);
            }
            Map<String, GroupbuyProduct> owned = catalogService.requireOwned(request.getGroupCode(), brand, codes);
            List<AdStarOrderRequest.ItemSelection> normalized = new ArrayList<>();
            for (AdStarOrderRequest.ItemSelection item : request.getItems()) {
                GroupbuyProduct catalog = owned.get(item.getProductId().trim());
                normalized.add(singleItem(catalog.getProductCode(), catalog.getProductName(), item.getCells()));
            }
            requireCrossItemCellExclusion(normalized);
            return normalized;
        }
        if (!StringUtils.hasText(request.getProductId())) {
            throw new BusinessException(422, "商品購買必須指定商品");
        }
        requireNotEmptyCells(request.getCells());
        String code = request.getProductId().trim();
        GroupbuyProduct catalog = catalogService.requireOwned(request.getGroupCode(), brand, List.of(code)).get(code);
        return List.of(singleItem(catalog.getProductCode(), catalog.getProductName(), request.getCells()));
    }

    private static void requireNotEmptyCells(List<AdStarOrderRequest.CellSelection> cells) {
        if (cells == null || cells.isEmpty()) {
            throw new BusinessException("請至少選擇一個格子");
        }
    }

    private static AdStarOrderRequest.ItemSelection singleItem(String productId, String productName,
                                                               List<AdStarOrderRequest.CellSelection> cells) {
        AdStarOrderRequest.ItemSelection item = new AdStarOrderRequest.ItemSelection();
        item.setProductId(productId);
        item.setProductName(productName);
        item.setCells(expandFullDayCells(cells));
        return item;
    }

    /**
     * 按天售卖契约：团购到店无敌星星（门店/商品）前端把「一天×商圈」聚合成一个 mealSlot=fullDay 格提交，
     * 后端库存/加锁/占位/明细/状态推导统一是「餐段粒度」。故在此把每个 fullDay 格展开成当日该商圈的 5 个真实餐段格，
     * 下游 slotsAllowed/sellSlots/takeCell/occupied/明细/外卖宵夜跨 00 点状态推导全部零改动复用。
     * 梯度折扣是唯一例外：应按「天数」命中（见 prepareOrder 里 countFullDayCells），不能用展开后的格子数。
     * 外卖到家从不下发 fullDay（前端只送真实餐段），故本方法对外卖链路恒为恒等映射，无回归面。
     */
    private static List<AdStarOrderRequest.CellSelection> expandFullDayCells(List<AdStarOrderRequest.CellSelection> cells) {
        if (cells == null || cells.stream().noneMatch(c -> c != null && ALL_DAY_SLOT.equals(c.getMealSlot()))) {
            return cells;
        }
        List<AdStarOrderRequest.CellSelection> expanded = new ArrayList<>();
        for (AdStarOrderRequest.CellSelection cell : cells) {
            if (cell == null || !ALL_DAY_SLOT.equals(cell.getMealSlot())) {
                expanded.add(cell);
                continue;
            }
            for (String slot : MEAL_SLOTS) {
                AdStarOrderRequest.CellSelection real = new AdStarOrderRequest.CellSelection();
                real.setBizDate(cell.getBizDate());
                real.setRegion(cell.getRegion());
                real.setMealSlot(slot);
                expanded.add(real);
            }
        }
        return expanded;
    }

    /** 原始请求中的 fullDay（整天）格数 = 按天售卖的「天数」，供梯度折扣阈值命中；需在展开前统计 */
    private static int countFullDayCells(AdStarOrderRequest request) {
        List<AdStarOrderRequest.CellSelection> raw = request.getItems() != null && !request.getItems().isEmpty()
                ? flattenCells(request.getItems()) : request.getCells();
        if (raw == null) {
            return 0;
        }
        int days = 0;
        for (AdStarOrderRequest.CellSelection cell : raw) {
            if (cell != null && ALL_DAY_SLOT.equals(cell.getMealSlot())) {
                days++;
            }
        }
        return days;
    }

    /** 商品子行格子扁平化：窗口/商圈/时段/配额/释放等格子维度校验统一面向展平后的集合 */
    private static List<AdStarOrderRequest.CellSelection> flattenCells(List<AdStarOrderRequest.ItemSelection> items) {
        List<AdStarOrderRequest.CellSelection> cells = new ArrayList<>();
        items.forEach(item -> cells.addAll(item.getCells()));
        return cells;
    }

    /** 一格一商品（D4 服务端边界）：同一「日期×商圈×餐段」跨商品子行出现即拒绝 */
    private static void requireCrossItemCellExclusion(List<AdStarOrderRequest.ItemSelection> items) {
        Set<String> seen = new HashSet<>();
        for (AdStarOrderRequest.ItemSelection item : items) {
            for (AdStarOrderRequest.CellSelection cell : item.getCells()) {
                if (cell.getBizDate() == null || cell.getRegion() == null || cell.getMealSlot() == null) {
                    continue; // 格子信息缺失由后续统一校验拒绝
                }
                if (!seen.add(cellKey(cell.getBizDate(), cell.getRegion(), cell.getMealSlot()))) {
                    throw new BusinessException(422, "同一格子（日期×商圈×時段）只能投放一個商品，請錯開時段");
                }
            }
        }
    }

    /**
     * 同商品同格重复购买拦截：同一算法 + 商品在有效订单（待推广/推广中/已推广）中
     * 已占用任一请求格子时拒绝。两个锚点：订单主表商品列（存量/单商品订单）
     * 与明细行商品列（多商品订单主表商品列为空）；存量全天订单（meal_slot=fullDay）
     * 视其覆盖当日该商圈全部餐段。商品归属已由目录表 requireOwned 裁决，本方法只管防重。
     */
    private void requireProductNotPurchased(AdAlgorithm algorithm, AdStarOrderRequest.ItemSelection productItem) {
        String productId = productItem.getProductId();
        List<AdOrder> existing = orderMapper.selectList(new LambdaQueryWrapper<AdOrder>()
                .eq(AdOrder::getAlgoId, algorithm.getId())
                .eq(AdOrder::getProductId, productId)
                .in(AdOrder::getStatus, 1, 2, 3));
        long duplicated = 0;
        if (!existing.isEmpty()) {
            List<Long> orderIds = existing.stream().map(AdOrder::getId).toList();
            duplicated += itemMapper.selectCount(new LambdaQueryWrapper<AdOrderItemStar>()
                    .in(AdOrderItemStar::getOrderId, orderIds)
                    .in(AdOrderItemStar::getDeliveryStatus, 1, 2)
                    .and(wrapper -> {
                        for (AdStarOrderRequest.CellSelection cell : productItem.getCells()) {
                            wrapper.or(group -> group
                                    .eq(AdOrderItemStar::getBizDate, cell.getBizDate())
                                    .eq(AdOrderItemStar::getRegion, cell.getRegion())
                                    .eq(AdOrderItemStar::getMealSlot, cell.getMealSlot()));
                            // 存量全天订单兼容：改造前的 fullDay 明细覆盖当日该商圈全部餐段
                            wrapper.or(group -> group
                                    .eq(AdOrderItemStar::getBizDate, cell.getBizDate())
                                    .eq(AdOrderItemStar::getRegion, cell.getRegion())
                                    .eq(AdOrderItemStar::getMealSlot, ALL_DAY_SLOT));
                        }
                    }));
        }
        // 多商品订单主表商品列为空，防重锚点走明细行商品列（仅活跃明细）
        duplicated += itemMapper.selectCount(new LambdaQueryWrapper<AdOrderItemStar>()
                .eq(AdOrderItemStar::getProductId, productId)
                .in(AdOrderItemStar::getDeliveryStatus, 1, 2)
                .and(wrapper -> {
                    for (AdStarOrderRequest.CellSelection cell : productItem.getCells()) {
                        wrapper.or(group -> group
                                .eq(AdOrderItemStar::getBizDate, cell.getBizDate())
                                .eq(AdOrderItemStar::getRegion, cell.getRegion())
                                .eq(AdOrderItemStar::getMealSlot, cell.getMealSlot()));
                    }
                }));
        if (duplicated > 0) {
            throw new BusinessException(422, "該商品在選定日期/商圈已有有效推廣訂單，請換個格子或續費原訂單");
        }
    }

    /**
     * 取算法在指定業務頻道下启用中的定價。
     * <p>定價按「算法×頻道」配置，同算法多頻道时必须指定頻道，否则退化成取最新一条会错配价格。
     */
    private AdPricingStarVO requireActivePricing(Long algoId, Integer channel) {
        AdPricingStarVO pricing = pricingService.activeByAlgoAndChannel(algoId, channel);
        if (pricing == null) {
            throw new BusinessException(channel == null
                    ? "該算法未配置銷售定價"
                    : "該算法在所选業務頻道未配置銷售定價");
        }
        return pricing;
    }

    /** 按定价ID取定价；未启用或不存在一律拦（购买页按广告名称选方案时走这里） */
    private AdPricingStarVO requirePricingById(Long pricingId) {
        AdPricingStarVO pricing = pricingService.detail(pricingId);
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
    private AdPricingStarVO resolvePricing(Long algoId, Integer channel, Long pricingId) {
        if (pricingId == null) {
            return requireActivePricing(algoId, channel);
        }
        AdPricingStarVO pricing = requirePricingById(pricingId);
        if (!Objects.equals(pricing.getAlgoId(), algoId)) {
            throw new BusinessException("該定價不屬於所選算法");
        }
        if (channel != null && !Objects.equals(pricing.getChannel(), channel)) {
            throw new BusinessException("該定價不屬於所選業務頻道");
        }
        return pricing;
    }

    /** 预售窗口内被活跃订单（未退款）占用的格子计数: 格子键 → 占用个数 */
    private Map<String, Integer> occupiedCounts(LocalDate start, LocalDate end) {
        List<AdOrderItemStar> items = itemMapper.selectList(
                new LambdaQueryWrapper<AdOrderItemStar>()
                        .ge(AdOrderItemStar::getBizDate, start)
                        .le(AdOrderItemStar::getBizDate, end)
                        .in(AdOrderItemStar::getDeliveryStatus, 1, 2));
        Map<String, Integer> counts = new LinkedHashMap<>();
        for (AdOrderItemStar item : items) {
            counts.merge(cellKey(item.getBizDate(), item.getRegion(), item.getMealSlot()), 1, Integer::sum);
        }
        return counts;
    }

    /** 预售窗口内未过期的加购锁: 格子键 → 持锁集团集合（同集团唯一键仅一条） */
    private Map<String, Set<String>> activeLockGroups(Long algoId, LocalDate start, LocalDate end) {
        List<AdCellLock> locks = lockMapper.selectList(
                new LambdaQueryWrapper<AdCellLock>()
                        .eq(AdCellLock::getAlgoId, algoId)
                        .ge(AdCellLock::getBizDate, start)
                        .le(AdCellLock::getBizDate, end)
                        .gt(AdCellLock::getExpireAt, LocalDateTime.now()));
        Map<String, Set<String>> map = new LinkedHashMap<>();
        for (AdCellLock lock : locks) {
            map.computeIfAbsent(cellKey(lock.getBizDate(), lock.getRegion(), lock.getMealSlot()),
                    k -> new HashSet<>()).add(lock.getGroupCode());
        }
        return map;
    }

    /** 格子已被占用个数: 活跃订单占用 + 其它商家加购锁（本商家锁不占用自己的可购额度） */
    private static int takenCount(String key, Map<String, Integer> occupied,
                                  Map<String, Set<String>> lockGroups, String viewerGroupCode) {
        int taken = occupied.getOrDefault(key, 0);
        Set<String> groups = lockGroups.get(key);
        if (groups != null) {
            for (String group : groups) {
                if (!group.equals(viewerGroupCode)) {
                    taken++;
                }
            }
        }
        return taken;
    }

    /** 从格子键(日期|商圈|餐段)提取商圈并取库存上限 */
    private static int salesLimitOfKey(String key, Map<Integer, Integer> regionSalesLimit) {
        String[] parts = key.split("\\|");
        if (parts.length >= 2) {
            try {
                return regionSalesLimit.getOrDefault(Integer.parseInt(parts[1]), 1);
            } catch (NumberFormatException ignored) {
            }
        }
        return 1;
    }

    /** 下单成功后释放本商家的加购锁 */
    private void releaseLocks(Long algoId, String groupCode, List<AdStarOrderRequest.CellSelection> cells) {
        for (AdStarOrderRequest.CellSelection cell : cells) {
            lockMapper.delete(new LambdaQueryWrapper<AdCellLock>()
                    .eq(AdCellLock::getAlgoId, algoId)
                    .eq(AdCellLock::getGroupCode, groupCode)
                    .eq(AdCellLock::getBizDate, cell.getBizDate())
                    .eq(AdCellLock::getRegion, cell.getRegion())
                    .eq(AdCellLock::getMealSlot, cell.getMealSlot()));
        }
    }

    /** 屏蔽商家校验: 开关启用且命中屏蔽名单时禁止购买（规则6） */
    private void requireNotBlocked(AdPricingStarVO pricing, String storeCode, String groupCode) {
        if (pricing.getBlockMerchant() == null || pricing.getBlockMerchant() != 1) {
            return;
        }
        for (Map<String, Object> entry : JsonUtils.parseMapList(pricing.getBlockList())) {
            String entryStore = entry.get("storeCode") == null ? null : String.valueOf(entry.get("storeCode"));
            String entryGroup = entry.get("groupCode") == null ? null : String.valueOf(entry.get("groupCode"));
            if (StringUtils.hasText(storeCode) && storeCode.equals(entryStore)) {
                throw new BusinessException("該商家已被屏蔽，無法購買該算法廣告");
            }
            if (StringUtils.hasText(groupCode) && groupCode.equals(entryGroup)) {
                throw new BusinessException("該商家已被屏蔽，無法購買該算法廣告");
            }
        }
    }

    /** 解析可售时段: 空或含 fullDay 表示全部餐段（规则7）；商品与门店同口径，读定价 sell_time_slots 配置 */
    private static Set<String> parseSellSlots(String sellTimeSlotsJson) {
        List<String> slots = JsonUtils.parseStringList(sellTimeSlotsJson);
        if (slots.isEmpty() || slots.contains("fullDay")) {
            return new HashSet<>(MEAL_SLOTS);
        }
        return new HashSet<>(slots);
    }

    /** 商圈→大区分组（与前端 AREA_TO_REGIONS 同源）：1=澳門 2=氹仔 0=其他/未维护（不参与限制） */
    static int areaGroupOfRegion(Integer region) {
        if (region == null) {
            return 0;
        }
        if (region >= 1 && region <= 5) {
            return 1;
        }
        if (region >= 6 && region <= 11) {
            return 2;
        }
        return 0;
    }

    /** 格子唯一键: 日期|商圈|餐段 */
    private static String cellKey(LocalDate date, Integer region, String slot) {
        return date + "|" + region + "|" + slot;
    }
}
