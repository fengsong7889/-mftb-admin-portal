package com.mftb.admin.service.impl;

import com.mftb.admin.service.support.GiftBusiness;
import com.mftb.admin.service.support.AdOrderPricingSnapshot;
import com.mftb.admin.service.support.AdStarAlgorithmParams;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdOrderVO;
import com.mftb.admin.dto.AdPricingReviveVO;
import com.mftb.admin.dto.AdReviveInventoryVO;
import com.mftb.admin.dto.AdReviveOrderRequest;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.entity.AdDayLockRevive;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdOrderItemRevive;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdDayLockReviveMapper;
import com.mftb.admin.mapper.AdOrderItemReviveMapper;
import com.mftb.admin.mapper.AdOrderMapper;
import com.mftb.admin.service.AdCellQuotaService;
import com.mftb.admin.service.AdOrderSupport;
import com.mftb.admin.service.AdPricingReviveService;
import com.mftb.admin.service.AdSalesReviveService;
import com.mftb.admin.service.SysConfigService;
import com.mftb.admin.util.AdAlgoTypeNames;
import com.mftb.admin.util.AdCalcUtils;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 盘活复苏广告销售服务实现（库存查询 + 加购锁 + 下单扣款）
 * <p>
 * 售卖单位: 商圈 x 日期（无餐段维度），按商圈每日销售个数(dailySalesLimit)控制库存。
 * 多天梯度折扣按购买天数匹配，赠送天数抵扣按折后日均价折算后从推广金账户扣实付。
 */
@Service
@RequiredArgsConstructor
public class AdSalesReviveServiceImpl implements AdSalesReviveService {

    /** 加购锁定时长（秒）: 商家加购后锁定格子，其它商家额度被占用，到期自动释放；
     *  实际时长从 sys_config（ad_click_cart_lock_seconds）读取，规则配置页可修改 */

    /** 赠送管理中盘活复苏的广告类型标识（biz_gift_record.ad_type） */
    public static final String GIFT_AD_TYPE = "revival";

    private final AdAlgorithmMapper algorithmMapper;
    private final AdDayLockReviveMapper lockMapper;
    private final AdOrderMapper orderMapper;
    private final AdOrderItemReviveMapper itemMapper;
    private final AdPricingReviveService pricingService;
    private final AdCellQuotaService cellQuotaService;
    private final AdOrderSupport orderSupport;
    private final SysConfigService sysConfigService;
    private final BizSeqService bizSeqService;
    private final OperatorResolver operatorResolver;

    /* ==================== 库存查询 ==================== */

    @Override
    public AdReviveInventoryVO inventory(Long algoId, String storeCode, String groupCode, Integer channel, Long pricingId) {
        requirePurchasableAlgorithm(algoId);
        AdPricingReviveVO pricing = resolvePricing(algoId, channel, pricingId);
        if (pricing.getRegionPrices().isEmpty()) {
            throw new BusinessException("該算法未配置商圈計價");
        }
        // 屏蔽商家拦截
        requireNotBlocked(pricing, storeCode, groupCode);

        LocalDate today = LocalDate.now();
        // 仅预售期内可售；仅遍历定价已配置商圈
        LocalDate endDate = today.plusDays(pricing.getPresaleDays() - 1L);
        Map<String, Integer> occupied = occupiedCounts(today, endDate);
        Map<String, Set<String>> lockGroups = activeLockGroups(algoId, today, endDate);

        AdReviveInventoryVO vo = new AdReviveInventoryVO();
        vo.setAlgoId(algoId);
        vo.setPresaleDays(pricing.getPresaleDays());
        vo.setDiscountTiers(pricing.getDiscountTiers());
        vo.setRefundEnabled(pricing.getRefundEnabled());
        for (AdPricingReviveVO.RegionPriceItem regionPrice : pricing.getRegionPrices()) {
            int salesLimit = regionPrice.getDailySalesLimit() == null || regionPrice.getDailySalesLimit() < 1
                    ? 1 : regionPrice.getDailySalesLimit();
            for (LocalDate date = today; !date.isAfter(endDate); date = date.plusDays(1)) {
                AdReviveInventoryVO.Cell cell = new AdReviveInventoryVO.Cell();
                cell.setBizDate(date);
                cell.setRegion(regionPrice.getRegion());
                cell.setDailyPrice(regionPrice.getDailyPrice());
                cell.setSalesLimit(salesLimit);
                int taken = takenCount(cellKey(date, regionPrice.getRegion()), occupied, lockGroups, groupCode);
                cell.setRemaining(Math.max(0, salesLimit - taken));
                cell.setStatus(taken >= salesLimit ? "soldOut" : "available");
                vo.getCells().add(cell);
            }
        }
        // 保证前端按日期/商圈稳定渲染
        vo.getCells().sort(Comparator.comparing(AdReviveInventoryVO.Cell::getBizDate)
                .thenComparing(AdReviveInventoryVO.Cell::getRegion));
        return vo;
    }

    /* ==================== 下单扣款 ==================== */

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AdOrderVO placeOrder(AdReviveOrderRequest request) {
        PreparedOrder prepared=prepareOrder(request);
        AdAlgorithm algorithm=prepared.algorithm();
        AdPricingReviveVO pricing=prepared.pricing();
        String brand=algorithm.getBrand();
        LocalDate today=prepared.today();
        LocalDateTime now=LocalDateTime.now();
        LocalDate endDate=prepared.endDate();
        Map<Integer,Integer> regionSalesLimit=prepared.limits();

        // 3. 库存校验（活跃订单占用）+ 其它商家加购锁校验 + 原子占位（防并发超卖）
        Map<String, Integer> occupied = occupiedCounts(today, endDate);
        Map<String, Set<String>> lockGroups = activeLockGroups(request.getAlgoId(), today, endDate);
        for (AdReviveOrderRequest.CellSelection cell : request.getCells()) {
            String key = cellKey(cell.getBizDate(), cell.getRegion());
            int taken = takenCount(key, occupied, lockGroups, request.getGroupCode());
            int limit = salesLimitOfKey(key, regionSalesLimit);
            if (taken >= limit) {
                throw new BusinessException("部分日期已售罄，請刷新後重新選擇");
            }
            // 原子占位: 计数+1 受 taken<limit 约束, 计数器与订单同事务, 失败即整体回滚（无餐段维度, mealSlot 传空串）
            cellQuotaService.takeCell(AdCellQuotaService.MODULE_REVIVE,
                    cell.getBizDate(), cell.getRegion(), "", limit);
        }

        // 4、5. 与只读报价使用同一份计价结果；下单仍重新准备并锁定库存。
        BigDecimal originalTotal=prepared.original();
        Map<String,BigDecimal> cellPriceMap=prepared.prices();
        BigDecimal discountPercent=prepared.percent();
        BigDecimal discountedTotal=prepared.discounted();
        int giftDays=prepared.giftDays();
        BizStore store=prepared.store();
        BigDecimal giftDeduction=prepared.gift();
        BigDecimal actualTotal=prepared.actual();
        BigDecimal discountAmount=originalTotal.subtract(actualTotal);

        // 6. 推广金账户校验 + 余额校验（仅实际需要推广金时才检查账户状态）
        if (request.getResolvedContext()==null) orderSupport.requireSufficientBalance(request.getGroupCode(),brand,actualTotal);
        else orderSupport.requireBillingBalance(request,request.getGroupCode(),brand,actualTotal);

        // 7. 写订单主表 + 明细
        String orderNo = bizSeqService.next(BizSeqService.RULE_AD_ORDER_REVIVE);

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
        order.setBdEmpId(request.getBdEmpId());
        // 下单人快照: 当前登录的业务人员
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
        AdOrderPricingSnapshot.ofRevive(pricing).applyTo(order);
        order.setStatus(1); // 初始状态=待推广，查询时动态计算真实状态
        order.setOrderTime(now);
        order.setPayTime(now);
        order.setRemark(request.getRemark());
        order.setUpdatedBy(operatorResolver.currentOperatorName());
        order.setDeleted(0);
        orderMapper.insert(order);

        // 明细实付按抵扣后实付等比分摊（尾差修正保证合计 = 实付，退款只退推广金部分）
        BigDecimal allocated = BigDecimal.ZERO;
        List<AdReviveOrderRequest.CellSelection> cells = request.getCells();
        for (int i = 0; i < cells.size(); i++) {
            AdReviveOrderRequest.CellSelection cell = cells.get(i);
            String key = cellKey(cell.getBizDate(), cell.getRegion());
            BigDecimal salePrice;
            if (i == cells.size() - 1) {
                salePrice = actualTotal.subtract(allocated);
            } else {
                salePrice = discountedTotal.signum() == 0 ? BigDecimal.ZERO
                        : AdCalcUtils.round2(cellPriceMap.get(key).multiply(discountPercent)
                                .divide(BigDecimal.valueOf(100), RoundingMode.HALF_UP)
                                .multiply(actualTotal)
                                .divide(discountedTotal, RoundingMode.HALF_UP));
                allocated = allocated.add(salePrice);
            }
            AdOrderItemRevive item = new AdOrderItemRevive();
            item.setOrderId(order.getId());
            item.setOrderNo(orderNo);
            item.setBizDate(cell.getBizDate());
            item.setRegion(cell.getRegion());
            item.setOriginalPrice(cellPriceMap.get(key));
            item.setSalePrice(salePrice);
            item.setRefundPrice(BigDecimal.ZERO);
            item.setDeliveryStatus(1);
            item.setDeleted(0);
            itemMapper.insert(item);
        }

        // 8. 扣减赠送天数余额并写消费流水（与订单同事务）
        // 盘活复苏当前只在卖外卖到家，仍按频道取业务而不是写死外卖：频道才是额度归属的真值，以后开放团购不会漏改
        int giftBusiness = GiftBusiness.fromChannel(pricing.getChannel() != null ? pricing.getChannel() : algorithm.getChannel());
        if (request.getResolvedContext()==null) orderSupport.deductGiftDays(GIFT_AD_TYPE,giftBusiness,store,giftDays,orderNo,algorithm.getAlgoCode(),algorithm.getAlgoName());
        else orderSupport.deductBillingGift(request,GIFT_AD_TYPE,giftBusiness,store,giftDays,orderNo,algorithm.getAlgoCode(),algorithm.getAlgoName(),brand);

        // 9. 扣款 + 写消费明细（财务写入链: 按充值批次 FIFO 拆分挂批次号, 变动类别=广告类型）
        String changeType = AdAlgoTypeNames.of(algorithm.getAlgoType());
        String finChannel = algorithm.getChannel() != null && algorithm.getChannel() == 4 ? "團購" : "外賣";
        orderSupport.writeAdConsume(order, request.getGroupCode(), brand, finChannel,
                actualTotal, changeType, request.getBdEmpId(), now);

        // 10. 下单成功后释放本商家对这些格子的加购锁
        releaseLocks(request.getAlgoId(), request.getGroupCode(), request.getCells());
        return AdOrderVO.from(order);
    }

    @Override
    @Transactional(readOnly=true)
    public com.mftb.admin.dto.AdBillingQuoteVO quote(AdReviveOrderRequest request) {
        PreparedOrder p=prepareOrder(request);
        return com.mftb.admin.service.support.AdBillingQuoteSupport.build(p.pricing().getId(),p.pricing(),request,p.original(),p.discounted(),p.gift(),p.actual());
    }

    private record PreparedOrder(AdAlgorithm algorithm,AdPricingReviveVO pricing,LocalDate today,LocalDate endDate,
        Map<Integer,Integer> limits,Map<String,BigDecimal> prices,BigDecimal percent,BigDecimal original,
        BigDecimal discounted,BizStore store,int giftDays,BigDecimal gift,BigDecimal actual) {}

    /** 共用的只读准备；不占库存、不扣推广金或权益、不建单。 */
    private PreparedOrder prepareOrder(AdReviveOrderRequest request) {
        if (request.getCells()==null || request.getCells().isEmpty()) throw new BusinessException("請至少選擇一個日期");
        AdAlgorithm algorithm=requirePurchasableAlgorithm(request.getAlgoId());
        AdPricingReviveVO pricing=resolvePricing(request.getAlgoId(),request.getChannel(),request.getPricingId());
        AdDisplayConfigHolder.assertSalesEnabled(3,pricing.getChannel(),null,algorithm.getBrand());
        if (pricing.getRegionPrices().isEmpty()) throw new BusinessException("該算法未配置商圈計價");
        if (request.getResolvedContext()!=null && !request.getResolvedContext().brand().equals(algorithm.getBrand())) throw new com.mftb.admin.service.support.BillingException(422,"BRAND_MISMATCH","算法品牌與交易品牌不一致");
        requireNotBlocked(pricing,request.getStoreCode(),request.getGroupCode());
        LocalDate today=LocalDate.now(),end=today.plusDays(pricing.getPresaleDays()-1L);
        Map<Integer,BigDecimal> daily=new LinkedHashMap<>();
        Map<Integer,Integer> limits=new LinkedHashMap<>();
        for (var item:pricing.getRegionPrices()) {
            daily.put(item.getRegion(),item.getDailyPrice());
            limits.put(item.getRegion(),item.getDailySalesLimit()==null || item.getDailySalesLimit()<1?1:item.getDailySalesLimit());
        }
        Set<String> keys=new HashSet<>();
        Map<String,BigDecimal> prices=new LinkedHashMap<>();
        BigDecimal original=BigDecimal.ZERO;
        for (var cell:request.getCells()) {
            if (cell==null || cell.getBizDate()==null || cell.getRegion()==null) throw new BusinessException("格子信息不完整");
            if (cell.getBizDate().isBefore(today) || cell.getBizDate().isAfter(end)) throw new BusinessException("購買日期超出預售窗口(" + today + " ~ " + end + ")");
            if (!daily.containsKey(cell.getRegion())) throw new BusinessException("商圈未配置計價");
            String key=cellKey(cell.getBizDate(),cell.getRegion());
            if (!keys.add(key)) throw new BusinessException("選購日期重複");
            BigDecimal price=AdCalcUtils.round2(daily.get(cell.getRegion()));
            prices.put(key,price);
            original=original.add(price);
        }
        BigDecimal percent=AdCalcUtils.matchDiscountTier(pricing.getDiscountTiers(),"minDays",request.getCells().size());
        BigDecimal discounted=AdCalcUtils.round2(original.multiply(percent).divide(BigDecimal.valueOf(100),RoundingMode.HALF_UP));
        int days=request.getGiftDays()==null?0:request.getGiftDays();
        BizStore store=orderSupport.findStore(request.getStoreCode());
        // 赠送抵扣只认同业务发放的额度（频道 4=團購到店 → 业务 2）
        int giftBusiness=GiftBusiness.fromChannel(pricing.getChannel()!=null?pricing.getChannel():algorithm.getChannel());
        BigDecimal gift=request.getResolvedContext()==null?orderSupport.calcGiftDeduction(GIFT_AD_TYPE,giftBusiness,store,days,request.getCells().size(),discounted)
            :orderSupport.calcBillingGift(request,GIFT_AD_TYPE,giftBusiness,store,days,request.getCells().size(),discounted,algorithm.getBrand());
        return new PreparedOrder(algorithm,pricing,today,end,limits,prices,percent,original,discounted,store,days,gift,discounted.subtract(gift));
    }

    /* ==================== 加购锁定（60秒） ==================== */

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void lockCells(AdReviveOrderRequest request) {
        requirePurchasableAlgorithm(request.getAlgoId());
        AdPricingReviveVO pricing = resolvePricing(request.getAlgoId(), request.getChannel(), request.getPricingId());
        if (pricing.getRegionPrices().isEmpty()) {
            throw new BusinessException("該算法未配置商圈計價");
        }
        requireNotBlocked(pricing, request.getStoreCode(), request.getGroupCode());

        LocalDate today = LocalDate.now();
        LocalDateTime now = LocalDateTime.now();
        LocalDate endDate = today.plusDays(pricing.getPresaleDays() - 1L);
        Set<Integer> configuredRegions = new HashSet<>();
        Map<Integer, Integer> regionSalesLimit = new LinkedHashMap<>();
        for (AdPricingReviveVO.RegionPriceItem item : pricing.getRegionPrices()) {
            configuredRegions.add(item.getRegion());
            regionSalesLimit.put(item.getRegion(), item.getDailySalesLimit() == null || item.getDailySalesLimit() < 1
                    ? 1 : item.getDailySalesLimit());
        }
        Map<String, Integer> occupied = occupiedCounts(today, endDate);
        Map<String, Set<String>> lockGroups = activeLockGroups(request.getAlgoId(), today, endDate);

        Set<String> seen = new HashSet<>();
        for (AdReviveOrderRequest.CellSelection cell : request.getCells()) {
            if (cell.getBizDate() == null || cell.getRegion() == null) {
                throw new BusinessException("格子信息不完整");
            }
            if (cell.getBizDate().isBefore(today) || cell.getBizDate().isAfter(endDate)) {
                throw new BusinessException("鎖定日期超出預售窗口");
            }
            if (!configuredRegions.contains(cell.getRegion())) {
                throw new BusinessException("商圈未配置計價");
            }
            String key = cellKey(cell.getBizDate(), cell.getRegion());
            if (!seen.add(key)) {
                continue; // 同一批次重复加购同一格子视为续期
            }
            int taken = takenCount(key, occupied, lockGroups, request.getGroupCode());
            int limit = regionSalesLimit.getOrDefault(cell.getRegion(), 1);
            if (taken >= limit) {
                throw new BusinessException("該日期已售罄");
            }
        }

        LocalDateTime expireAt = now.plusSeconds(sysConfigService.getAdClickCartLockSeconds());
        for (AdReviveOrderRequest.CellSelection cell : request.getCells()) {
            // 先清理该格子的过期锁与本人旧锁，再写入新锁（续期）
            lockMapper.delete(new LambdaQueryWrapper<AdDayLockRevive>()
                    .eq(AdDayLockRevive::getAlgoId, request.getAlgoId())
                    .eq(AdDayLockRevive::getBizDate, cell.getBizDate())
                    .eq(AdDayLockRevive::getRegion, cell.getRegion())
                    .and(w -> w.le(AdDayLockRevive::getExpireAt, now)
                            .or().eq(AdDayLockRevive::getGroupCode, request.getGroupCode())));
            AdDayLockRevive lock = new AdDayLockRevive();
            lock.setAlgoId(request.getAlgoId());
            lock.setBizDate(cell.getBizDate());
            lock.setRegion(cell.getRegion());
            lock.setGroupCode(request.getGroupCode());
            lock.setStoreCode(request.getStoreCode());
            lock.setExpireAt(expireAt);
            try {
                lockMapper.insert(lock);
            } catch (DuplicateKeyException e) {
                throw new BusinessException("該日期已被其他商家加購鎖定，請稍後再試");
            }
        }
    }

    @Override
    public void unlockCells(AdReviveOrderRequest request) {
        for (AdReviveOrderRequest.CellSelection cell : request.getCells()) {
            if (cell.getBizDate() == null || cell.getRegion() == null) {
                continue;
            }
            lockMapper.delete(new LambdaQueryWrapper<AdDayLockRevive>()
                    .eq(AdDayLockRevive::getAlgoId, request.getAlgoId())
                    .eq(AdDayLockRevive::getGroupCode, request.getGroupCode())
                    .eq(AdDayLockRevive::getBizDate, cell.getBizDate())
                    .eq(AdDayLockRevive::getRegion, cell.getRegion()));
        }
    }

    /* ==================== 内部方法 ==================== */

    private AdAlgorithm requirePurchasableAlgorithm(Long algoId) {
        AdAlgorithm algorithm = algorithmMapper.selectById(algoId);
        if (algorithm == null) {
            // 与星星同口径（2026-12-03 定版）：算法逻辑删除不得拦住已启用定价的售卖，
            // 回查含删除的快照后再报错，避免把"已删除"误报成"不存在"。
            algorithm = algorithmMapper.selectByIdIncludeDeleted(algoId);
        }
        if (algorithm == null) {
            throw new BusinessException("算法不存在");
        }
        AdStarAlgorithmParams.requireStoreCompatible(algorithm);
        // 不再校验算法 status：盘活能不能卖由定价自己的 status 裁决
        return algorithm;
    }

    /**
     * 取算法在指定業務頻道下启用中的定價（同算法多頻道时必须指定頻道，否则价格会错配）。
     */
    private AdPricingReviveVO requireActivePricing(Long algoId, Integer channel) {
        AdPricingReviveVO pricing = pricingService.activeByAlgoAndChannel(algoId, channel);
        if (pricing == null) {
            throw new BusinessException(channel == null
                    ? "該算法未配置銷售定價"
                    : "該算法在所选業務頻道未配置銷售定價");
        }
        return pricing;
    }

    /** 按定价ID取定价；未启用或不存在一律拦（购买页按广告名称选方案时走这里） */
    private AdPricingReviveVO requirePricingById(Long pricingId) {
        AdPricingReviveVO pricing = pricingService.detail(pricingId);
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
    private AdPricingReviveVO resolvePricing(Long algoId, Integer channel, Long pricingId) {
        if (pricingId == null) {
            return requireActivePricing(algoId, channel);
        }
        AdPricingReviveVO pricing = requirePricingById(pricingId);
        if (algoId != null && !algoId.equals(pricing.getAlgoId())) {
            throw new BusinessException("該定價不屬於所選算法");
        }
        if (channel != null && !channel.equals(pricing.getChannel())) {
            throw new BusinessException("該定價不屬於所選業務頻道");
        }
        return pricing;
    }

    /** 预售窗口内被活跃订单（未退款）占用的格子计数: 格子键 → 占用个数 */
    private Map<String, Integer> occupiedCounts(LocalDate start, LocalDate end) {
        List<AdOrderItemRevive> items = itemMapper.selectList(
                new LambdaQueryWrapper<AdOrderItemRevive>()
                        .ge(AdOrderItemRevive::getBizDate, start)
                        .le(AdOrderItemRevive::getBizDate, end)
                        .in(AdOrderItemRevive::getDeliveryStatus, 1, 2));
        Map<String, Integer> counts = new LinkedHashMap<>();
        for (AdOrderItemRevive item : items) {
            counts.merge(cellKey(item.getBizDate(), item.getRegion()), 1, Integer::sum);
        }
        return counts;
    }

    /** 预售窗口内未过期的加购锁: 格子键 → 持锁集团集合 */
    private Map<String, Set<String>> activeLockGroups(Long algoId, LocalDate start, LocalDate end) {
        List<AdDayLockRevive> locks = lockMapper.selectList(
                new LambdaQueryWrapper<AdDayLockRevive>()
                        .eq(AdDayLockRevive::getAlgoId, algoId)
                        .ge(AdDayLockRevive::getBizDate, start)
                        .le(AdDayLockRevive::getBizDate, end)
                        .gt(AdDayLockRevive::getExpireAt, LocalDateTime.now()));
        Map<String, Set<String>> map = new LinkedHashMap<>();
        for (AdDayLockRevive lock : locks) {
            map.computeIfAbsent(cellKey(lock.getBizDate(), lock.getRegion()),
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

    /** 下单成功后释放本商家的加购锁 */
    private void releaseLocks(Long algoId, String groupCode, List<AdReviveOrderRequest.CellSelection> cells) {
        for (AdReviveOrderRequest.CellSelection cell : cells) {
            lockMapper.delete(new LambdaQueryWrapper<AdDayLockRevive>()
                    .eq(AdDayLockRevive::getAlgoId, algoId)
                    .eq(AdDayLockRevive::getGroupCode, groupCode)
                    .eq(AdDayLockRevive::getBizDate, cell.getBizDate())
                    .eq(AdDayLockRevive::getRegion, cell.getRegion()));
        }
    }

    /** 屏蔽商家校验: 开关启用且命中屏蔽名单时禁止购买 */
    private void requireNotBlocked(AdPricingReviveVO pricing, String storeCode, String groupCode) {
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

    /** 格子唯一键: 日期|商圈 */
    private static String cellKey(LocalDate date, Integer region) {
        return date + "|" + region;
    }

    /** 从格子键(日期|商圈)提取商圈并取库存上限 */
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
}
