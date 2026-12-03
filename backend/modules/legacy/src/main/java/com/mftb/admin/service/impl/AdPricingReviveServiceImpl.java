package com.mftb.admin.service.impl;

import com.mftb.admin.service.support.AdStarAlgorithmParams;
import com.mftb.admin.service.support.AdSalesLifecycleGuard;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdPricingReviveRequest;
import com.mftb.admin.dto.AdPricingReviveVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.entity.AdPricingRevive;
import com.mftb.admin.entity.AdPricingReviveRegion;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdPricingReviveMapper;
import com.mftb.admin.mapper.AdPricingReviveRegionMapper;
import com.mftb.admin.service.AdPricingReviveService;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 盘活复苏销售定价服务实现
 */
@Service
public class AdPricingReviveServiceImpl extends
        AbstractAdPricingService<AdPricingRevive, AdPricingReviveVO, AdPricingReviveRequest, AdPricingReviveMapper>
        implements AdPricingReviveService {

    /** 预售天数缺省值（盘活复苏默认 180 天） */
    private static final int DEFAULT_PRESALE_DAYS = 180;

    private final AdPricingReviveRegionMapper regionMapper;
    private final AdAlgorithmMapper algorithmMapper;
    private final BizSeqService bizSeqService;
    private final AdSalesLifecycleGuard lifecycleGuard;

    public AdPricingReviveServiceImpl(AdPricingReviveMapper pricingMapper, OperatorResolver operatorResolver,
                                      AdPricingReviveRegionMapper regionMapper, AdAlgorithmMapper algorithmMapper,
                                      BizSeqService bizSeqService, AdSalesLifecycleGuard lifecycleGuard) {
        super(pricingMapper, operatorResolver);
        this.regionMapper = regionMapper;
        this.algorithmMapper = algorithmMapper;
        this.bizSeqService = bizSeqService;
        this.lifecycleGuard = lifecycleGuard;
    }

    /* ==================== 接口方法 — 签名各异不能提至基类 ==================== */

    @Override
    public PageResult<AdPricingReviveVO> page(long page, long size, Long algoId, String brand, Integer status) {
        page = PageResult.normalizePage(page);
        size = PageResult.normalizeSize(size);
        LambdaQueryWrapper<AdPricingRevive> wrapper = new LambdaQueryWrapper<>();
        if (algoId != null) wrapper.eq(AdPricingRevive::getAlgoId, algoId);
        if (StringUtils.hasText(brand)) wrapper.eq(AdPricingRevive::getBrand, brand);
        if (status != null) wrapper.eq(AdPricingRevive::getStatus, status);
        wrapper.orderByDesc(AdPricingRevive::getId);

        Page<AdPricingRevive> result = pricingMapper.selectPage(new Page<>(page, size), wrapper);
        List<AdPricingReviveVO> records = result.getRecords().stream()
                .map(this::toVO)
                .toList();
        return new PageResult<>(records, result.getTotal());
    }

    @Override
    public AdPricingReviveVO activeByAlgo(Long algoId) {
        AdPricingRevive pricing = pricingMapper.selectOne(
                new LambdaQueryWrapper<AdPricingRevive>()
                        .eq(AdPricingRevive::getAlgoId, algoId)
                        .eq(AdPricingRevive::getStatus, 1)
                        .orderByDesc(AdPricingRevive::getId)
                        .last("LIMIT 1"));
        return pricing == null ? null : toVO(pricing);
    }

    /** 按「算法 + 業務頻道」取价；頻道為 null 時退回舊口徑（仅兼容未升級調用方） */
    @Override
    public AdPricingReviveVO activeByAlgoAndChannel(Long algoId, Integer channel) {
        if (channel == null) {
            return activeByAlgo(algoId);
        }
        AdPricingRevive pricing = pricingMapper.selectOne(
                new LambdaQueryWrapper<AdPricingRevive>()
                        .eq(AdPricingRevive::getAlgoId, algoId)
                        .eq(AdPricingRevive::getChannel, channel)
                        .eq(AdPricingRevive::getStatus, 1)
                        .orderByDesc(AdPricingRevive::getId)
                        .last("LIMIT 1"));
        return pricing == null ? null : toVO(pricing);
    }

    @Override
    public List<Integer> listActiveChannels(Integer algoType, String brand) {
        LambdaQueryWrapper<AdPricingRevive> wrapper = new LambdaQueryWrapper<AdPricingRevive>()
                .select(AdPricingRevive::getChannel, AdPricingRevive::getAlgoId)
                .eq(AdPricingRevive::getStatus, 1)
                .orderByAsc(AdPricingRevive::getChannel);
        if (StringUtils.hasText(brand)) {
            wrapper.eq(AdPricingRevive::getBrand, brand);
        }
        // 与星星同口径：只按"绑定没坏"（存在且类型匹配）过滤频道，不按算法状态过滤
        List<AdPricingRevive> rows = pricingMapper.selectList(wrapper);
        Set<Long> validAlgoIds = lifecycleGuard.validBindingAlgoIds(
                rows.stream().map(AdPricingRevive::getAlgoId).filter(Objects::nonNull).collect(Collectors.toSet()), algoType);
        return rows.stream()
                .filter(row -> row.getAlgoId() != null && validAlgoIds.contains(row.getAlgoId()))
                .map(AdPricingRevive::getChannel)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
    }

    /* ==================== 创建/更新前校验钩子 ==================== */

    @Override
    protected void preCreate(AdPricingReviveRequest request) {
        // 新建 = 新选算法：候选必须启用中且未删除；与"定价能不能卖"无关
        requireNewBinding(request.getAlgoId());
        requireChannelUnique(request.getAlgoId(), request.getChannel(), null);
    }

    @Override
    protected void preUpdate(Long id, AdPricingReviveRequest request) {
        requireChannelUnique(request.getAlgoId(), request.getChannel(), id);
    }

    /** 开关切回启用才校算法状态：不允许把已停用的定价恢复成一个算法侧已下线的配置 */
    @Override
    protected void preStatusUpdate(AdPricingRevive entity, Integer status) {
        if (!Integer.valueOf(1).equals(status)) {
            return;
        }
        lifecycleGuard.requireAlgorithmEnabledForReopen(entity.getAlgoId(), AdSalesLifecycleGuard.TYPE_REVIVE);
        lifecycleGuard.requireBrandMatches(
                lifecycleGuard.requireExistingBinding(entity.getAlgoId(), AdSalesLifecycleGuard.TYPE_REVIVE),
                entity.getBrand());
    }

    /** 同一算法同一業務頻道只允許一條定價配置（與投流廣告同口径） */
    private void requireChannelUnique(Long algoId, Integer channel, Long excludeId) {
        if (algoId == null || channel == null) {
            return;
        }
        LambdaQueryWrapper<AdPricingRevive> wrapper = new LambdaQueryWrapper<AdPricingRevive>()
                .eq(AdPricingRevive::getAlgoId, algoId)
                .eq(AdPricingRevive::getChannel, channel);
        if (excludeId != null) {
            wrapper.ne(AdPricingRevive::getId, excludeId);
        }
        Long duplicated = pricingMapper.selectCount(wrapper);
        if (duplicated != null && duplicated > 0) {
            throw new BusinessException("該算法在此業務頻道已存在定價配置，請直接編輯");
        }
    }

    /* ==================== 抽象方法实现 ==================== */

    @Override
    protected AdPricingReviveVO toVO(AdPricingRevive entity) {
        AdPricingReviveVO vo = AdPricingReviveVO.from(entity);
        // 只读失配原因码：算法停用/已删除都不算失配（不影响售卖），只报"绑定坏了"
        vo.setSaleBlockReason(lifecycleGuard.bindingMismatchReason(
                AdSalesLifecycleGuard.TYPE_REVIVE, entity.getAlgoId(), entity.getBrand()));
        List<AdPricingReviveRegion> regions = regionMapper.selectList(
                new LambdaQueryWrapper<AdPricingReviveRegion>()
                        .eq(AdPricingReviveRegion::getPricingId, entity.getId())
                        .orderByAsc(AdPricingReviveRegion::getRegion));
        for (AdPricingReviveRegion region : regions) {
            AdPricingReviveVO.RegionPriceItem item = new AdPricingReviveVO.RegionPriceItem();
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
        return bizSeqService.next(BizSeqService.RULE_PRICING_REVIVE);
    }

    @Override
    protected void applyRequest(AdPricingRevive entity, AdPricingReviveRequest request) {
        // 换绑才要求算法可用；沿用既有绑定时算法停用/删除不得拦住保存
        AdAlgorithm algorithm = isRebinding(entity, request)
                ? requireNewBinding(request.getAlgoId())
                : requireExistingBinding(request.getAlgoId());
        entity.setAlgoId(algorithm.getId());
        entity.setAlgoName(algorithm.getAlgoName());
        String effectiveBrand = StringUtils.hasText(request.getBrand()) ? request.getBrand() : algorithm.getBrand();
        lifecycleGuard.requireBrandMatches(algorithm, effectiveBrand);
        entity.setBrand(effectiveBrand);
        entity.setChannel(request.getChannel() != null ? request.getChannel() : algorithm.getChannel());
        entity.setPresaleDays(request.getPresaleDays() == null || request.getPresaleDays() < 1
                ? DEFAULT_PRESALE_DAYS : request.getPresaleDays());
        entity.setRefundEnabled(request.getRefundEnabled() == null ? 1 : request.getRefundEnabled());
        entity.setDiscountTiers(request.getDiscountTiers() == null ? null : JsonUtils.toJson(request.getDiscountTiers()));
        entity.setCancelFeeTiers(request.getCancelFeeTiers() == null ? null : JsonUtils.toJson(request.getCancelFeeTiers()));
        entity.setBlockMerchant(request.getBlockMerchant() == null ? 2 : request.getBlockMerchant());
        entity.setBlockList(request.getBlockList() == null ? null : JsonUtils.toJson(request.getBlockList()));
        if (request.getStatus() != null) {
            entity.setStatus(request.getStatus());
        }
        entity.setRemark(request.getRemark());
    }

    @Override
    protected void saveChildren(Long pricingId, AdPricingReviveRequest request) {
        saveRegionPrices(pricingId, request);
    }

    @Override
    protected void deleteChildren(Long pricingId) {
        regionMapper.delete(new LambdaQueryWrapper<AdPricingReviveRegion>()
                .eq(AdPricingReviveRegion::getPricingId, pricingId));
    }

    /* ==================== 实体 Hook（一行实现） ==================== */

    @Override protected AdPricingRevive newEntity() { return new AdPricingRevive(); }
    @Override protected void setPricingNo(AdPricingRevive e, String no) { e.setPricingNo(no); }
    @Override protected Integer getStatus(AdPricingRevive e) { return e.getStatus(); }
    @Override protected void setStatus(AdPricingRevive e, Integer s) { e.setStatus(s); }
    @Override protected void setUpdatedBy(AdPricingRevive e, String u) { e.setUpdatedBy(u); }
    @Override protected void setDeleted(AdPricingRevive e, int d) { e.setDeleted(d); }
    @Override protected Long getId(AdPricingRevive e) { return e.getId(); }

    /* ==================== 内部方法 ==================== */

    /** 新选/换绑：算法必须存在、类型匹配且启用中 */
    private AdAlgorithm requireNewBinding(Long algoId) {
        AdAlgorithm algorithm = lifecycleGuard.requireSelectableAlgorithm(algoId, AdSalesLifecycleGuard.TYPE_REVIVE);
        AdStarAlgorithmParams.requireStoreCompatible(algorithm);
        return algorithm;
    }

    /** 沿用既有绑定：只校存在与类型，不校算法状态（停用/删除不影响已启用定价售卖） */
    private AdAlgorithm requireExistingBinding(Long algoId) {
        AdAlgorithm algorithm = lifecycleGuard.requireExistingBinding(algoId, AdSalesLifecycleGuard.TYPE_REVIVE);
        AdStarAlgorithmParams.requireStoreCompatible(algorithm);
        return algorithm;
    }

    /** 本次保存是否在换绑：新建（无旧 algoId）或算法 ID 变了 */
    private static boolean isRebinding(AdPricingRevive entity, AdPricingReviveRequest request) {
        return entity == null || entity.getAlgoId() == null || !entity.getAlgoId().equals(request.getAlgoId());
    }

    private void saveRegionPrices(Long pricingId, AdPricingReviveRequest request) {
        List<AdPricingReviveRequest.RegionPrice> prices = request.getRegionPrices();
        if (prices == null || prices.isEmpty()) {
            return;
        }
        Set<Integer> seen = new HashSet<>();
        for (AdPricingReviveRequest.RegionPrice price : prices) {
            if (price.getRegion() == null) {
                throw new BusinessException("商圈不能為空");
            }
            if (!seen.add(price.getRegion())) {
                throw new BusinessException("商圈配置重複");
            }
            AdPricingReviveRegion region = new AdPricingReviveRegion();
            region.setPricingId(pricingId);
            region.setRegion(price.getRegion());
            region.setDailyPrice(price.getDailyPrice() == null ? BigDecimal.ZERO : price.getDailyPrice());
            region.setDailySalesLimit(price.getDailySalesLimit() == null || price.getDailySalesLimit() < 1
                    ? 1 : price.getDailySalesLimit());
            region.setDeleted(0);
            regionMapper.insert(region);
        }
    }
}
