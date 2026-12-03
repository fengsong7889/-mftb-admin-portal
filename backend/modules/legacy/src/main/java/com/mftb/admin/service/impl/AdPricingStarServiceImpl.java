package com.mftb.admin.service.impl;

import com.mftb.admin.service.support.AdStarAlgorithmParams;
import com.mftb.admin.service.support.AdSalesLifecycleGuard;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdPricingStarRequest;
import com.mftb.admin.dto.AdPricingStarVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.entity.AdPricingStar;
import com.mftb.admin.entity.AdPricingStarRegion;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdPricingStarMapper;
import com.mftb.admin.mapper.AdPricingStarRegionMapper;
import com.mftb.admin.service.AdPricingStarService;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.BiConsumer;
import java.util.stream.Collectors;

/**
 * 无敌星星销售定价服务实现
 */
@Service
public class AdPricingStarServiceImpl extends
        AbstractAdPricingService<AdPricingStar, AdPricingStarVO, AdPricingStarRequest, AdPricingStarMapper>
        implements AdPricingStarService {

    private final AdPricingStarRegionMapper regionMapper;
    private final AdAlgorithmMapper algorithmMapper;
    private final BizSeqService bizSeqService;
    private final AdSalesLifecycleGuard lifecycleGuard;

    public AdPricingStarServiceImpl(AdPricingStarMapper pricingMapper, OperatorResolver operatorResolver,
                                    AdPricingStarRegionMapper regionMapper, AdAlgorithmMapper algorithmMapper,
                                    BizSeqService bizSeqService, AdSalesLifecycleGuard lifecycleGuard) {
        super(pricingMapper, operatorResolver);
        this.regionMapper = regionMapper;
        this.algorithmMapper = algorithmMapper;
        this.bizSeqService = bizSeqService;
        this.lifecycleGuard = lifecycleGuard;
    }

    /* ==================== 接口方法 — 签名各异不能提至基类 ==================== */

    @Override
    public PageResult<AdPricingStarVO> page(long page, long size, Long algoId, String brand, Integer status,
                                            Integer channel, Integer targetType) {
        page = PageResult.normalizePage(page);
        size = PageResult.normalizeSize(size);
        LambdaQueryWrapper<AdPricingStar> wrapper = new LambdaQueryWrapper<>();
        if (algoId != null) wrapper.eq(AdPricingStar::getAlgoId, algoId);
        if (StringUtils.hasText(brand)) wrapper.eq(AdPricingStar::getBrand, brand);
        if (status != null) wrapper.eq(AdPricingStar::getStatus, status);
        if (channel != null) wrapper.eq(AdPricingStar::getChannel, channel);
        applyTargetType(wrapper, targetType);
        wrapper.orderByDesc(AdPricingStar::getId);

        Page<AdPricingStar> result = pricingMapper.selectPage(new Page<>(page, size), wrapper);
        List<AdPricingStarVO> records = result.getRecords().stream()
                .map(this::toVO)
                .toList();
        return new PageResult<>(records, result.getTotal());
    }

    /**
     * 推廣對象過濾：商品必須精確匹配，門店要兼容改造前尚未寫入 target_type 的存量記錄
     * （那些記錄的默認值即門店，若用 eq(1) 会把它们整批藏起来，列表看起来"数据丢了"）。
     */
    private static void applyTargetType(LambdaQueryWrapper<AdPricingStar> wrapper, Integer targetType) {
        if (targetType == null) return;
        if (targetType == AdStarAlgorithmParams.PRODUCT) {
            wrapper.eq(AdPricingStar::getTargetType, AdStarAlgorithmParams.PRODUCT);
        } else if (targetType == AdStarAlgorithmParams.STORE) {
            wrapper.and(w -> w.eq(AdPricingStar::getTargetType, AdStarAlgorithmParams.STORE)
                    .or().isNull(AdPricingStar::getTargetType));
        } else {
            throw new BusinessException(422, "推廣對象參數無效");
        }
    }

    @Override
    public AdPricingStarVO activeByAlgo(Long algoId) {
        AdPricingStar pricing = pricingMapper.selectOne(
                new LambdaQueryWrapper<AdPricingStar>()
                        .eq(AdPricingStar::getAlgoId, algoId)
                        .eq(AdPricingStar::getStatus, 1)
                        .orderByDesc(AdPricingStar::getId)
                        .last("LIMIT 1"));
        return pricing == null ? null : toVO(pricing);
    }

    /**
     * 按「算法 + 業務頻道」取价：頻道為 null 時退回舊口徑（取最新一條），
     * 僅供未升級的調用方兼容；購買鏈路必須傳頻道，否則同算法多頻道時會错配價格。
     */
    @Override
    public AdPricingStarVO activeByAlgoAndChannel(Long algoId, Integer channel) {
        if (channel == null) {
            return activeByAlgo(algoId);
        }
        AdPricingStar pricing = pricingMapper.selectOne(
                new LambdaQueryWrapper<AdPricingStar>()
                        .eq(AdPricingStar::getAlgoId, algoId)
                        .eq(AdPricingStar::getChannel, channel)
                        .eq(AdPricingStar::getStatus, 1)
                        .orderByDesc(AdPricingStar::getId)
                        .last("LIMIT 1"));
        return pricing == null ? null : toVO(pricing);
    }

    @Override
    public List<Integer> listActiveChannels(Integer algoType, String brand) {
        LambdaQueryWrapper<AdPricingStar> wrapper = new LambdaQueryWrapper<AdPricingStar>()
                .select(AdPricingStar::getChannel, AdPricingStar::getAlgoId)
                .eq(AdPricingStar::getStatus, 1)
                .orderByAsc(AdPricingStar::getChannel);
        if (StringUtils.hasText(brand)) {
            wrapper.eq(AdPricingStar::getBrand, brand);
        }
        List<AdPricingStar> rows = pricingMapper.selectList(wrapper);
        /* 频道候选只校验"绑定没坏"（算法存在且类型匹配），不按算法状态过滤（2026-12-03 定版）：
         * 定价能不能卖由自己的 status 决定，算法停用/删除不该把一个在卖的频道从下拉里抽掉。
         * 类型校验仍然必要——历史上出现过把人氣商家(type5)算法挂进星星定价表，
         * 于是频道候选里多出一个"选了必空"的假頻道。 */
        Set<Long> validAlgoIds = lifecycleGuard.validBindingAlgoIds(
                rows.stream().map(AdPricingStar::getAlgoId).filter(Objects::nonNull).collect(Collectors.toSet()), algoType);
        return rows.stream()
                .filter(row -> row.getAlgoId() != null && validAlgoIds.contains(row.getAlgoId()))
                .map(AdPricingStar::getChannel)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
    }

    /* ==================== 创建/更新前校验钩子 ==================== */

    @Override
    protected void preCreate(AdPricingStarRequest request) {
        // 新建就是"新选算法"：候选必须启用中且未删除，服务端拦住不能只靠下拉过滤；
        // 算法可用性与"定价能不能卖"无关，所以不参考定价自己的 status。
        requireNewBinding(request.getAlgoId(), request.getChannel());
        requireChannelUnique(request.getAlgoId(), request.getChannel(), null);
    }

    @Override
    protected void preUpdate(Long id, AdPricingStarRequest request) {
        requireChannelUnique(request.getAlgoId(), request.getChannel(), id);
    }

    /**
     * 开关切回启用才校算法状态（2026-12-03 定版）：
     * 已停用的定价不允许恢复成一个算法侧已下线的配置，否则用户会拿到一个“启用但选不到”的定价。
     */
    @Override
    protected void preStatusUpdate(AdPricingStar entity, Integer status) {
        if (!Integer.valueOf(1).equals(status)) {
            return;
        }
        lifecycleGuard.requireAlgorithmEnabledForReopen(entity.getAlgoId(), AdSalesLifecycleGuard.TYPE_STAR);
        lifecycleGuard.requireBrandMatches(
                lifecycleGuard.requireExistingBinding(entity.getAlgoId(), AdSalesLifecycleGuard.TYPE_STAR),
                entity.getBrand());
    }

    /** 同一算法同一業務頻道只允許一條定價配置（與投流廣告同口径，避免購買页取价歧義） */
    private void requireChannelUnique(Long algoId, Integer channel, Long excludeId) {
        if (algoId == null || channel == null) {
            return;
        }
        LambdaQueryWrapper<AdPricingStar> wrapper = new LambdaQueryWrapper<AdPricingStar>()
                .eq(AdPricingStar::getAlgoId, algoId)
                .eq(AdPricingStar::getChannel, channel);
        if (excludeId != null) {
            wrapper.ne(AdPricingStar::getId, excludeId);
        }
        Long duplicated = pricingMapper.selectCount(wrapper);
        if (duplicated != null && duplicated > 0) {
            throw new BusinessException("該算法在此業務頻道已存在定價配置，請直接編輯");
        }
    }

    /* ==================== 抽象方法实现 ==================== */

    @Override
    protected AdPricingStarVO toVO(AdPricingStar entity) {
        AdPricingStarVO vo = AdPricingStarVO.from(entity);
        // 只读失配原因码：算法停用/已删除都不算失配（不影响售卖），只报"绑定坏了"
        vo.setSaleBlockReason(lifecycleGuard.bindingMismatchReason(
                AdSalesLifecycleGuard.TYPE_STAR, entity.getAlgoId(), entity.getBrand()));
        List<AdPricingStarRegion> regions = regionMapper.selectList(
                new LambdaQueryWrapper<AdPricingStarRegion>()
                        .eq(AdPricingStarRegion::getPricingId, entity.getId())
                        .orderByAsc(AdPricingStarRegion::getRegion));
        for (AdPricingStarRegion region : regions) {
            AdPricingStarVO.RegionPriceItem item = new AdPricingStarVO.RegionPriceItem();
            item.setId(region.getId());
            item.setRegion(region.getRegion());
            item.setDailyPrice(region.getDailyPrice());
            item.setDailySalesLimit(region.getDailySalesLimit() == null ? 1 : region.getDailySalesLimit());
            vo.getRegionPrices().add(item);
        }
        return vo;
    }

    @Override
    protected String nextPricingNo() {
        return bizSeqService.next(BizSeqService.RULE_PRICING_STAR);
    }

    @Override
    protected void applyRequest(AdPricingStar entity, AdPricingStarRequest request) {
        // 换绑与沿用既有绑定分开判：算法停用/删除不得拦住"保存既有定价"（2026-12-03 定版）
        AdAlgorithm algorithm = isRebinding(entity, request)
                ? requireNewBinding(request.getAlgoId(), request.getChannel())
                : requireExistingBinding(request.getAlgoId(), request.getChannel());
        int targetType = resolveTargetType(algorithm);
        boolean product = targetType == AdStarAlgorithmParams.PRODUCT;
        // 可售时段标识合法性（门店/商品同口径）：商品维度已开放按餐段售卖，不再强制全天
        requireValidSellSlots(request);
        if (product) {
            // 商品维度屏蔽主体是集团，门店名单在该口径下不可能命中，禁止落库。
            requireProductBlockList(request);
        }
        entity.setTargetType(targetType);
        entity.setAlgoId(algorithm.getId());
        entity.setAlgoName(algorithm.getAlgoName());
        String effectiveBrand = StringUtils.hasText(request.getBrand()) ? request.getBrand() : algorithm.getBrand();
        // 品牌与算法不一致时，购买页按「品牌→頻道→算法」级联永远查不到该算法，配上去就是死配置
        lifecycleGuard.requireBrandMatches(algorithm, effectiveBrand);
        entity.setBrand(effectiveBrand);
        // 商品星星固定团购到店频道（算法协议不携带频道，不能退回「取算法旧频道」的门店口径）。
        entity.setChannel(product ? GROUP_BUY_CHANNEL
                : request.getChannel() != null ? request.getChannel() : algorithm.getChannel());
        entity.setPresaleDays(request.getPresaleDays());
        entity.setRefundEnabled(request.getRefundEnabled() == null ? 1 : request.getRefundEnabled());
        entity.setDiscountTiers(request.getDiscountTiers() == null ? null : JsonUtils.toJson(request.getDiscountTiers()));
        entity.setCancelFeeTiers(request.getCancelFeeTiers() == null ? null : JsonUtils.toJson(request.getCancelFeeTiers()));
        entity.setBlockMerchant(request.getBlockMerchant() == null ? 2 : request.getBlockMerchant());
        entity.setBlockList(request.getBlockList() == null ? null : JsonUtils.toJson(request.getBlockList()));
        entity.setSellTimeSlots(request.getSellTimeSlots() == null ? null : JsonUtils.toJson(request.getSellTimeSlots()));
        // 清理不在可售时段内的折扣字段，防止脏数据残留
        entity.setSlotDiscounts(request.getSlotDiscounts() == null ? null
                : JsonUtils.toJson(sanitizeSlotDiscounts(request.getSlotDiscounts(), request.getSellTimeSlots())));
        if (request.getStatus() != null) {
            entity.setStatus(request.getStatus());
        }
        entity.setRemark(request.getRemark());
    }

    @Override
    protected void saveChildren(Long pricingId, AdPricingStarRequest request) {
        saveRegionPrices(pricingId, request);
    }

    @Override
    protected void deleteChildren(Long pricingId) {
        regionMapper.delete(new LambdaQueryWrapper<AdPricingStarRegion>()
                .eq(AdPricingStarRegion::getPricingId, pricingId));
    }

    /* ==================== 实体 Hook（一行实现） ==================== */

    @Override protected AdPricingStar newEntity() { return new AdPricingStar(); }
    @Override protected void setPricingNo(AdPricingStar e, String no) { e.setPricingNo(no); }
    @Override protected Integer getStatus(AdPricingStar e) { return e.getStatus(); }
    @Override protected void setStatus(AdPricingStar e, Integer s) { e.setStatus(s); }
    @Override protected void setUpdatedBy(AdPricingStar e, String u) { e.setUpdatedBy(u); }
    @Override protected void setDeleted(AdPricingStar e, int d) { e.setDeleted(d); }
    @Override protected Long getId(AdPricingStar e) { return e.getId(); }

    /* ==================== 内部方法 ==================== */

    /** 团购到店业务频道（RecommendChannel.GROUP_BUY=4）：商品星星定价唯一可用频道。 */
    private static final int GROUP_BUY_CHANNEL = 4;

    /** 新选/换绑：算法必须启用中且未删除 */
    private AdAlgorithm requireNewBinding(Long algoId, Integer channel) {
        return requireChannelRule(lifecycleGuard.requireSelectableAlgorithm(algoId, AdSalesLifecycleGuard.TYPE_STAR),
                channel);
    }

    /** 沿用既有绑定：只校存在与类型，不校算法状态 */
    private AdAlgorithm requireExistingBinding(Long algoId, Integer channel) {
        return requireChannelRule(lifecycleGuard.requireExistingBinding(algoId, AdSalesLifecycleGuard.TYPE_STAR),
                channel);
    }

    /**
     * 星星定价专属的频道规则：商品星星仅开放团购到店頻道。
     * <p>挂错算法类型会制造出频道候选里“选了必空”的假頻道，所以类型校在守卫里完成。
     */
    private AdAlgorithm requireChannelRule(AdAlgorithm algorithm, Integer channel) {
        // 商品星星不再被全局拒绝，但仅开放团购到店频道；门店星星/旧协议记录保持原样。
        Integer target = AdStarAlgorithmParams.starTargetType(algorithm);
        if (target != null && target == AdStarAlgorithmParams.PRODUCT && !Objects.equals(channel, GROUP_BUY_CHANNEL)) {
            throw new BusinessException(422, "商品無敵星星僅支持團購到店頻道定價");
        }
        return algorithm;
    }

    /** 本次保存是否在换绑：新建（无旧 algoId）或算法 ID 变了 */
    private static boolean isRebinding(AdPricingStar entity, AdPricingStarRequest request) {
        return entity == null || entity.getAlgoId() == null || !entity.getAlgoId().equals(request.getAlgoId());
    }

    /** 推广对象快照：星星按协议 targetType，无协议旧记录按门店；非星星算法不参与商品口径。 */
    private static int resolveTargetType(AdAlgorithm algorithm) {
        Integer target = AdStarAlgorithmParams.starTargetType(algorithm);
        return target == null ? AdStarAlgorithmParams.STORE : target;
    }

    /**
     * 商品维度的屏蔽名单必须是集团键（前端把「屏蔽商家」换成「屏蔽集团」只是 UX，服务端才是边界）。
     * <p>依据：商品无敌星星的订单归属「集团＋商品」且不选门店，购买链路只送 groupCode+productId，
     * 因此门店键永远命中不了 {@code requireNotBlocked}——收下它等于配了一个静默失效的开关。
     */
    private void requireProductBlockList(AdPricingStarRequest request) {
        if (request.getBlockList() == null) {
            return;
        }
        for (Map<String, Object> entry : request.getBlockList()) {
            Object groupCode = entry.get("groupCode");
            Object storeCode = entry.get("storeCode");
            boolean hasGroup = groupCode != null && !String.valueOf(groupCode).isBlank();
            boolean hasStore = storeCode != null && !String.valueOf(storeCode).isBlank();
            if (hasStore) {
                throw new BusinessException(422, "商品維度屏蔽名單不支持門店，請改用屏蔽集團");
            }
            if (!hasGroup) {
                throw new BusinessException(422, "商品維度屏蔽名單必須為集團");
            }
        }
    }

    /** 合法的可售时段标识：全天 + 5 个餐段（商品与门店同口径，非法标识一律拒绝入库）。 */
    private static final Set<String> VALID_SELL_SLOTS = Set.of(
            "fullDay", "breakfast", "lunch", "afternoon", "dinner", "supper");

    /** 可售时段标识校验（前端勾选只是 UX，服务端必须拒绝未知时段写入库）。 */
    private void requireValidSellSlots(AdPricingStarRequest request) {
        List<String> slots = request.getSellTimeSlots();
        if (slots == null) {
            return;
        }
        for (String slot : slots) {
            if (slot == null || !VALID_SELL_SLOTS.contains(slot)) {
                throw new BusinessException(422, "可售時段標識無效: " + slot);
            }
        }
    }

    private void saveRegionPrices(Long pricingId, AdPricingStarRequest request) {
        List<AdPricingStarRequest.RegionPrice> prices = request.getRegionPrices();
        if (prices == null || prices.isEmpty()) {
            return;
        }
        Set<Integer> seen = new HashSet<>();
        for (AdPricingStarRequest.RegionPrice price : prices) {
            if (price.getRegion() == null) {
                throw new BusinessException("商圈不能為空");
            }
            if (!seen.add(price.getRegion())) {
                throw new BusinessException("商圈配置重複");
            }
            AdPricingStarRegion region = new AdPricingStarRegion();
            region.setPricingId(pricingId);
            region.setRegion(price.getRegion());
            region.setDailyPrice(price.getDailyPrice() == null ? BigDecimal.ZERO : price.getDailyPrice());
            region.setDailySalesLimit(price.getDailySalesLimit() == null || price.getDailySalesLimit() < 1
                    ? 1 : price.getDailySalesLimit());
            region.setDeleted(0);
            regionMapper.insert(region);
        }
    }

    /**
     * 清理不在可售时段内的时段折扣字段:
     * 当 sellTimeSlots 为指定模式（非 fullDay）时，移除未勾选时段对应的折扣值，
     * 保证数据库中的 slotDiscounts 与 sellTimeSlots 保持一致。
     */
    private List<AdPricingStarRequest.RegionSlotDiscount> sanitizeSlotDiscounts(
            List<AdPricingStarRequest.RegionSlotDiscount> discounts, List<String> sellTimeSlots) {
        if (discounts == null || discounts.isEmpty()) return discounts;
        // 全部时段模式或空：无需清理
        if (sellTimeSlots == null || sellTimeSlots.isEmpty() || sellTimeSlots.contains("fullDay")) {
            return discounts;
        }
        Set<String> allowed = new HashSet<>(sellTimeSlots);
        // 时段字段名 → 清除方法映射
        Map<String, BiConsumer<AdPricingStarRequest.RegionSlotDiscount, Object>> slotClearMap = Map.of(
                "breakfast", (d, v) -> d.setBreakfast(null),
                "lunch",     (d, v) -> d.setLunch(null),
                "afternoon", (d, v) -> d.setAfternoon(null),
                "dinner",    (d, v) -> d.setDinner(null),
                "supper",    (d, v) -> d.setSupper(null)
        );
        for (AdPricingStarRequest.RegionSlotDiscount d : discounts) {
            for (var entry : slotClearMap.entrySet()) {
                if (!allowed.contains(entry.getKey())) {
                    entry.getValue().accept(d, null);
                }
            }
        }
        return discounts;
    }
}
