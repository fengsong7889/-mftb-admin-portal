package com.mftb.admin.service.impl;

import cn.hutool.extra.pinyin.PinyinUtil;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdAlgorithmBusinessConfigRequest;
import com.mftb.admin.dto.AdAlgorithmRequest;
import com.mftb.admin.dto.AdAlgorithmQuery;
import com.mftb.admin.dto.AdAlgorithmVO;
import com.mftb.admin.dto.AdPricingHotVO;
import com.mftb.admin.dto.AdPricingReviveVO;
import com.mftb.admin.dto.AdPricingStarVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.entity.AdWaterfall;
import com.mftb.admin.entity.AdWaterfallRecommendation;
import com.mftb.admin.entity.AdWaterfallSlot;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdWaterfallMapper;
import com.mftb.admin.mapper.AdWaterfallRecommendationMapper;
import com.mftb.admin.mapper.AdWaterfallSlotMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.service.AdAlgorithmService;
import com.mftb.admin.service.support.AdSimilarAlgorithmParams;
import com.mftb.admin.service.support.AdOrganicAlgorithmParams;
import com.mftb.admin.service.support.AdStarAlgorithmParams;
import com.mftb.admin.service.support.AdTrafficAlgorithmParams;
import com.mftb.admin.service.support.AdExclusiveAlgorithmParams;
import com.mftb.admin.service.support.AdStarAlgorithmQuerySupport;
import com.mftb.admin.service.AdPricingHotService;
import com.mftb.admin.service.AdPricingReviveService;
import com.mftb.admin.service.AdPricingSignboardService;
import com.mftb.admin.service.AdPricingStarService;
import com.mftb.admin.service.AdPricingTrafficService;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;

/**
 * 推广算法库服务实现
 */
@Service
@RequiredArgsConstructor
public class AdAlgorithmServiceImpl implements AdAlgorithmService {

    private static final int TRAFFIC_ALGORITHM_TYPE = 15;
    private static final String TRAFFIC_TRUNCATION_EXEMPTION = "matchingIncludeSubthresholdTags";

    private final AdAlgorithmMapper algorithmMapper;
    private final AdWaterfallSlotMapper waterfallSlotMapper;
    private final AdWaterfallMapper waterfallMapper;
    private final AdWaterfallRecommendationMapper waterfallRecommendationMapper;
    private final AdPricingStarService pricingService;
    private final AdPricingReviveService revivePricingService;
    private final AdPricingHotService hotPricingService;
    private final AdPricingSignboardService signboardPricingService;
    private final AdPricingTrafficService trafficPricingService;
    private final BizStoreMapper storeMapper;
    private final BizMerchantGroupMapper groupMapper;
    private final OperatorResolver operatorResolver;
    private final BizSeqService bizSeqService;

    @Override
    public PageResult<AdAlgorithmVO> page(long page, long size, Integer algoType, String brand,
                                          Integer channel, Integer status, String keyword, String storeCode,
                                          Boolean hasPricing, Integer pricingChannel) {
        AdAlgorithmQuery query = new AdAlgorithmQuery();
        query.setPage(page);
        query.setSize(size);
        query.setAlgoType(algoType);
        query.setBrand(brand);
        query.setChannel(channel);
        query.setStatus(status);
        query.setKeyword(keyword);
        query.setStoreCode(storeCode);
        query.setHasPricing(hasPricing);
        query.setPricingChannel(pricingChannel);
        return query(query);
    }

    @Override
    public PageResult<AdAlgorithmVO> query(AdAlgorithmQuery query) {
        long page = PageResult.normalizePage(query.getPage());
        long size = PageResult.normalizeSize(query.getSize());
        Integer algoType = query.getAlgoType();
        String brand = query.getBrand();
        Integer channel = query.getChannel();
        Integer status = query.getStatus();
        String keyword = query.getKeyword();
        String storeCode = query.getStoreCode();
        Boolean hasPricing = query.getHasPricing();
        Integer pricingChannel = query.getPricingChannel();
        LambdaQueryWrapper<AdAlgorithm> wrapper = new LambdaQueryWrapper<>();
        AdStarAlgorithmQuerySupport.apply(wrapper, query);
        applyUsageScope(wrapper, query.getUsage());
        if (algoType != null) wrapper.eq(AdAlgorithm::getAlgoType, algoType);
        if (StringUtils.hasText(brand)) wrapper.eq(AdAlgorithm::getBrand, brand);
        if (channel != null) wrapper.eq(AdAlgorithm::getChannel, channel);
        if (status != null) wrapper.eq(AdAlgorithm::getStatus, status);
        if (StringUtils.hasText(keyword)) {
            wrapper.and(w -> w.like(AdAlgorithm::getAlgoName, keyword)
                    .or().like(AdAlgorithm::getAlgoCode, keyword));
        }
        wrapper.orderByDesc(AdAlgorithm::getId);

        Page<AdAlgorithm> result = algorithmMapper.selectPage(new Page<>(page, size), wrapper);
        List<AdAlgorithmVO> records = result.getRecords().stream()
                .map(AdAlgorithmVO::from)
                .toList();
        long total = result.getTotal();
        // 销售菜单场景: 过滤掉对该门店屏蔽的算法（规则6）
        if (StringUtils.hasText(storeCode)) {
            int before = records.size();
            records = records.stream()
                    .filter(algo -> !isBlockedForStore(algo.getId(), storeCode))
                    .toList();
            total = Math.max(0, total - (before - records.size()));
        }
        // hasPricing: 过滤无启用定价的算法；pricingChannel 非空时按「算法×頻道」定位定價，
        // 避免同算法多頻道时退化成「任一頻道有定价就放出」而取错价
        if (Boolean.TRUE.equals(hasPricing)) {
            int before = records.size();
            records = records.stream()
                    .filter(algo -> hasActivePricing(algo.getId(), algo.getAlgoType(), query))
                    .toList();
            total = Math.max(0, total - (before - records.size()));
        }
        return new PageResult<>(records, total);
    }

    @Override
    public List<Integer> listActiveChannels(Integer algoType, String brand) {
        if (algoType == null) {
            return Collections.emptyList();
        }
        if (algoType == 3) {
            return revivePricingService.listActiveChannels(algoType, brand);
        } else if (algoType == 5) {
            return hotPricingService.listActiveChannels(algoType, brand);
        } else if (algoType == 13) {
            return signboardPricingService.listActiveChannels(algoType, brand);
        } else if (algoType == 15) {
            return trafficPricingService.listActiveChannels(algoType, brand);
        } else if (algoType == 1) {
            return pricingService.listActiveChannels(algoType, brand);
        }
        // 其余算法类型无独立定價表（如新店廣告不按頻道定价）
        return Collections.emptyList();
    }

    /**
     * 判断算法是否有启用中的定价配置。
     * <p>频道语义按算法类型分域：投流 type15 读 pricingBizChannel（bizChannel 1/2/3），
     * 星星/盘活/人气/金字招牌读 pricingRecommendChannel（RecommendChannel 2/3/4）；
     * 旧客户端只传 pricingChannel 时仍按同域含义回退（type15 → biz，其余 → recommend），
     * 避免本批次一次改完把存量商家端首页取价链打断。
     */
    private boolean hasActivePricing(Long algoId, Integer algoType, AdAlgorithmQuery query) {
        if (algoId == null || algoType == null) return false;
        Integer legacy = query.getPricingChannel();
        Integer bizChannel = algoType == 15
                ? (query.getPricingBizChannel() != null ? query.getPricingBizChannel() : legacy)
                : null;
        Integer recommendChannel = algoType == 15
                ? null
                : (query.getPricingRecommendChannel() != null ? query.getPricingRecommendChannel() : legacy);
        if (algoType == 3) {
            return revivePricingService.activeByAlgoAndChannel(algoId, recommendChannel) != null;
        } else if (algoType == 5) {
            return hotPricingService.activeByAlgoAndChannel(algoId, recommendChannel) != null;
        } else if (algoType == 13) {
            // 金字招牌：查独立计价表，且需至少有一个启用的标签定价
            var pricing = signboardPricingService.activeByAlgoAndChannel(algoId, recommendChannel);
            if (pricing == null) return false;
            return pricing.getSignboardItems() != null && pricing.getSignboardItems().stream()
                    .anyMatch(item -> Boolean.TRUE.equals(item.getEnabled()) && item.getPrice() != null && item.getPrice().doubleValue() > 0);
        } else if (algoType == 15) {
            // 投流广告：未选频道时任一频道有定价即可售；选了频道则按该频道定位（bizChannel 域）
            return bizChannel == null
                    ? trafficPricingService.hasActivePricing(algoId)
                    : trafficPricingService.activeByAlgo(algoId, bizChannel) != null;
        } else {
            return pricingService.activeByAlgoAndChannel(algoId, recommendChannel) != null;
        }
    }

    /** 该算法启用中的定价是否屏蔽了指定门店（含其所属集团），按算法类型取对应计价配置 */
    private boolean isBlockedForStore(Long algoId, String storeCode) {
        Integer blockMerchant;
        String blockListJson;
        AdAlgorithm algorithm = algorithmMapper.selectById(algoId);
        // 投流广告无屏蔽商家功能，直接放行；金字招牌同理（无屏蔽配置字段）
        if (algorithm != null && algorithm.getAlgoType() != null
                && (algorithm.getAlgoType() == 15 || algorithm.getAlgoType() == 13)) {
            return false;
        }
        if (algorithm != null && algorithm.getAlgoType() != null && algorithm.getAlgoType() == 3) {
            AdPricingReviveVO pricing = revivePricingService.activeByAlgo(algoId);
            if (pricing == null || pricing.getBlockMerchant() == null || pricing.getBlockMerchant() != 1) {
                return false;
            }
            blockMerchant = pricing.getBlockMerchant();
            blockListJson = pricing.getBlockList();
        } else if (algorithm != null && algorithm.getAlgoType() != null && algorithm.getAlgoType() == 5) {
            AdPricingHotVO pricing = hotPricingService.activeByAlgo(algoId);
            if (pricing == null || pricing.getBlockMerchant() == null || pricing.getBlockMerchant() != 1) {
                return false;
            }
            blockMerchant = pricing.getBlockMerchant();
            blockListJson = pricing.getBlockList();
        } else {
            AdPricingStarVO pricing = pricingService.activeByAlgo(algoId);
            if (pricing == null || pricing.getBlockMerchant() == null || pricing.getBlockMerchant() != 1) {
                return false;
            }
            blockMerchant = pricing.getBlockMerchant();
            blockListJson = pricing.getBlockList();
        }
        BizStore store = storeMapper.selectOne(new LambdaQueryWrapper<BizStore>()
                .eq(BizStore::getStoreCode, storeCode)
                .last("LIMIT 1"));
        String groupCode = null;
        if (store != null && store.getGroupId() != null) {
            BizMerchantGroup group = groupMapper.selectById(store.getGroupId());
            groupCode = group != null ? group.getGroupCode() : null;
        }
        for (Map<String, Object> entry : JsonUtils.parseMapList(blockListJson)) {
            String entryStore = entry.get("storeCode") == null ? null : String.valueOf(entry.get("storeCode"));
            String entryGroup = entry.get("groupCode") == null ? null : String.valueOf(entry.get("groupCode"));
            if (storeCode.equals(entryStore)) {
                return true;
            }
            if (groupCode != null && groupCode.equals(entryGroup)) {
                return true;
            }
        }
        return false;
    }

    @Override
    public AdAlgorithmVO detail(Long id) {
        return AdAlgorithmVO.from(require(id));
    }

    @Override
    public AdAlgorithmVO getByCode(String algoCode) {
        if (!StringUtils.hasText(algoCode)) {
            throw new BusinessException("算法ID不能為空");
        }
        AdAlgorithm entity = algorithmMapper.selectOne(
                new LambdaQueryWrapper<AdAlgorithm>()
                        .eq(AdAlgorithm::getAlgoCode, algoCode.trim())
                        .last("LIMIT 1"));
        if (entity == null) {
            throw new BusinessException("算法不存在: " + algoCode);
        }
        return AdAlgorithmVO.from(entity);
    }

    /** 用途筛选：未声明用途的旧消费者与坑位/销售场景默认排除 type17，避免未适配界面误展示或误售。 */
    private void applyUsageScope(LambdaQueryWrapper<AdAlgorithm> wrapper, String usage) {
        if (usage == null || usage.isBlank() || "slot".equals(usage) || "sales".equals(usage)) {
            wrapper.ne(AdAlgorithm::getAlgoType, AdSimilarAlgorithmParams.ALGORITHM_TYPE);
            return;
        }
        if (!"library".equals(usage) && !"scenario".equals(usage)) {
            throw new BusinessException(422, "算法查詢用途無效");
        }
    }

    /** 参数校验按算法类型分派：type17 走独立协议，type1 继续星星协议，type4/type11 裁决保障阈值，其余保持原透传。 */
    private Map<String, Object> prepareParams(AdAlgorithm current, AdAlgorithmRequest request) {
        if (AdSimilarAlgorithmParams.isSimilarType(request.getAlgoType())) {
            if (current != null && !AdSimilarAlgorithmParams.isSimilarType(current.getAlgoType())) {
                throw new BusinessException(422, "算法類型不可跨類變更");
            }
            Map<String, Object> validated = AdSimilarAlgorithmParams.validate(request.getParams());
            if (current != null) {
                AdSimilarAlgorithmParams.requireTargetUnchanged(
                        AdSimilarAlgorithmParams.read(current.getParams()), validated);
            }
            return validated;
        }
        if (current != null && AdSimilarAlgorithmParams.isSimilarType(current.getAlgoType())) {
            throw new BusinessException(422, "算法類型不可跨類變更");
        }
        // 自然流量（type7）走独立协议：团购按门店/商品维度版本化，外卖旧无协议记录原样透传。
        if (AdOrganicAlgorithmParams.isOrganicType(request.getAlgoType())
                || (current != null && AdOrganicAlgorithmParams.isOrganicType(current.getAlgoType()))) {
            return AdOrganicAlgorithmParams.prepare(current, request);
        }
        // 投流（type15）先于星星拦截：新协议使用 schemaVersion/targetType/applicableBusinessTypes，
        // 若先交给星星会误判为旧记录缺 productRules/storeRules 而报 422。旧扁平 v4 记录无协议键，仍原样透传。
        if (AdTrafficAlgorithmParams.isTrafficType(request.getAlgoType())
                || (current != null && AdTrafficAlgorithmParams.isTrafficType(current.getAlgoType()))) {
            Map<String, Object> trafficParams = AdTrafficAlgorithmParams.prepare(current, request);
            // 新开关服务端重验：不强制旧记录补键，也不把字符串或数字悄悄转换为布尔值。
            if (trafficParams != null && trafficParams.containsKey(TRAFFIC_TRUNCATION_EXEMPTION)
                    && !(trafficParams.get(TRAFFIC_TRUNCATION_EXEMPTION) instanceof Boolean)) {
                throw new BusinessException(422, "標籤截斷豁免必須為布林值");
            }
            return trafficParams;
        }
        Map<String, Object> params = AdStarAlgorithmParams.prepare(current, request);
        // 联盟商家（type4）与品牌商家 KA（type11）：params 历史上整体透传，保障阈值改由服务端裁决。
        if (AdExclusiveAlgorithmParams.isExclusiveType(request.getAlgoType())
                || (current != null && AdExclusiveAlgorithmParams.isExclusiveType(current.getAlgoType()))) {
            return AdExclusiveAlgorithmParams.validate(request.getAlgoType(), params);
        }
        return params;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AdAlgorithmVO create(AdAlgorithmRequest request) {
        Map<String, Object> params = prepareParams(null, request);
        AdAlgorithm entity = new AdAlgorithm();
        entity.setAlgoCode(generateCode(request.getAlgoName(), request.getAlgoType()));
        applyRequest(entity, request, params);
        if (entity.getStatus() == null) {
            entity.setStatus(1);
        }
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        entity.setDeleted(0);
        algorithmMapper.insert(entity);
        return AdAlgorithmVO.from(entity);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AdAlgorithmVO update(Long id, AdAlgorithmRequest request) {
        AdAlgorithm entity = requireLocked(id);
        Map<String, Object> params = prepareParams(entity, request);
        applyRequest(entity, request, params);
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        algorithmMapper.updateById(entity);
        return AdAlgorithmVO.from(entity);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AdAlgorithmVO updateBusinessConfig(Long id, AdAlgorithmBusinessConfigRequest request) {
        AdAlgorithm entity = requireLocked(id);
        if (!AdSimilarAlgorithmParams.isSimilarType(entity.getAlgoType())) {
            throw new BusinessException(422, "僅交互式相似推薦算法支持按業務保存");
        }
        if (request.getExpectedUpdatedAt() != null
                && !Objects.equals(entity.getUpdatedAt(), request.getExpectedUpdatedAt())) {
            throw new BusinessException(409, "算法已被其他頁面修改，請重新載入後再保存");
        }
        Map<String, Object> current = AdSimilarAlgorithmParams.read(entity.getParams());
        if (AdSimilarAlgorithmParams.schemaVersion(current) != AdSimilarAlgorithmParams.SCHEMA_VERSION) {
            throw new BusinessException(422, "舊版參數請先通過完整編輯升級後再按業務保存");
        }
        Object businesses = current.get("applicableBusinessTypes");
        if (!(businesses instanceof List<?> list) || !list.contains(request.getBusinessType())) {
            throw new BusinessException(422, "算法適用範圍不包含該業務類型");
        }
        Map<String, Object> configs = new LinkedHashMap<>(castMap(current.get("businessConfigs")));
        configs.put(String.valueOf(request.getBusinessType()), new LinkedHashMap<>(request.getConfig()));
        Map<String, Object> next = new LinkedHashMap<>(current);
        next.put("businessConfigs", configs);
        Map<String, Object> validated = AdSimilarAlgorithmParams.validate(next);
        AdSimilarAlgorithmParams.requireTargetUnchanged(current, validated);
        entity.setParams(AdSimilarAlgorithmParams.encode(validated));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        algorithmMapper.updateById(entity);
        return AdAlgorithmVO.from(entity);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> castMap(Object value) {
        if (!(value instanceof Map<?, ?>)) throw new BusinessException(422, "算法業務配置格式無效");
        return (Map<String, Object>) value;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void updateStatus(Long id, Integer status) {
        if (status == null || (status != 1 && status != 2)) {
            throw new BusinessException("非法的服務狀態: " + status);
        }
        AdAlgorithm entity = requireLocked(id);
        // 算法停用不再反查定价（2026-12-03 定版）：一套算法常跨频道/品牌绑 N 条定价，
        // 定价能不能卖由它自己的 status 决定，停用算法不得级联停售。
        if (Integer.valueOf(AdStarAlgorithmParams.ALGORITHM_TYPE).equals(entity.getAlgoType())) {
            Map<String, Object> params = AdStarAlgorithmParams.read(entity.getParams());
            AdStarAlgorithmParams.Metadata metadata = AdStarAlgorithmParams.metadata(params);
            if (metadata.versioned()) {
                params.put("revision", metadata.revision() + 1);
                entity.setParams(AdStarAlgorithmParams.encode(params));
            }
        } else if (AdOrganicAlgorithmParams.isOrganicType(entity.getAlgoType())) {
            Map<String, Object> params = AdOrganicAlgorithmParams.read(entity.getParams());
            AdOrganicAlgorithmParams.Metadata metadata = AdOrganicAlgorithmParams.metadata(params);
            if (metadata.versioned()) {
                params.put("revision", metadata.revision() + 1);
                entity.setParams(AdOrganicAlgorithmParams.encode(params));
            }
        }
        entity.setStatus(status);
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        algorithmMapper.updateById(entity);
        // 停用时级联删除引用该算法的瀑布流坑位
        if (status == 2) {
            cascadeDeleteSlots(entity.getAlgoCode());
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void delete(Long id) {
        AdAlgorithm entity = requireLocked(id);
        // 场景绑定引用保护：被瀑布流相似推荐引用的算法禁止删除（不级联删绑定）
        Long bindings = waterfallRecommendationMapper.selectCount(new LambdaQueryWrapper<AdWaterfallRecommendation>()
                .eq(AdWaterfallRecommendation::getAlgorithmId, id));
        if (bindings != null && bindings > 0) {
            throw new BusinessException("算法已被瀑布流相似推薦綁定引用，不能刪除");
        }
        // 删除不再反查定价：算法删除只影响"能不能被新选"与"已停用定价能否重新启用"，
        // 已启用定价继续可售（购买链路会回查含删除的算法快照）。
        // 删除时级联删除引用该算法的瀑布流坑位
        cascadeDeleteSlots(entity.getAlgoCode());
        algorithmMapper.deleteById(id);
    }

    /** 级联删除引用指定算法编码的瀑布流坑位记录 */
    private void cascadeDeleteSlots(String algoCode) {
        if (algoCode == null) return;
        waterfallSlotMapper.delete(new LambdaQueryWrapper<AdWaterfallSlot>()
                .eq(AdWaterfallSlot::getAlgoId, algoCode));
    }

    @Override
    public List<Map<String, Object>> findWaterfallReferences(Long algoId) {
        AdAlgorithm algo = algorithmMapper.selectById(algoId);
        if (algo == null || algo.getAlgoCode() == null) {
            return List.of();
        }
        String algoCode = algo.getAlgoCode();
        List<Map<String, Object>> result = new ArrayList<>();

        // 1. 查询坑位引用（biz_ad_waterfall_slot）
        List<AdWaterfallSlot> slots = waterfallSlotMapper.selectList(
                new LambdaQueryWrapper<AdWaterfallSlot>()
                        .eq(AdWaterfallSlot::getAlgoId, algoCode));
        if (!slots.isEmpty()) {
            List<Long> waterfallIds = slots.stream()
                    .map(AdWaterfallSlot::getWaterfallId)
                    .distinct()
                    .toList();
            Map<Long, AdWaterfall> waterfallMap = waterfallMapper.selectBatchIds(waterfallIds).stream()
                    .collect(java.util.stream.Collectors.toMap(AdWaterfall::getId, Function.identity()));
            for (AdWaterfallSlot slot : slots) {
                AdWaterfall w = waterfallMap.get(slot.getWaterfallId());
                if (w != null) {
                    Map<String, Object> ref = new HashMap<>();
                    ref.put("strategyCode", w.getStrategyCode());
                    ref.put("strategyName", w.getStrategyName());
                    ref.put("slotPosition", slot.getSlotPosition());
                    ref.put("refType", "slot");
                    result.add(ref);
                }
            }
        }

        // 2. 查询相似推荐场景绑定引用（biz_ad_waterfall_recommendation）
        List<AdWaterfallRecommendation> similarRefs = waterfallRecommendationMapper.selectList(
                new LambdaQueryWrapper<AdWaterfallRecommendation>()
                        .eq(AdWaterfallRecommendation::getAlgorithmId, algoId));
        if (!similarRefs.isEmpty()) {
            Map<Long, AdWaterfall> similarWaterfalls = waterfallMapper.selectBatchIds(
                    similarRefs.stream().map(AdWaterfallRecommendation::getWaterfallId).distinct().toList())
                    .stream().collect(java.util.stream.Collectors.toMap(AdWaterfall::getId, Function.identity()));
            for (AdWaterfallRecommendation binding : similarRefs) {
                AdWaterfall w = similarWaterfalls.get(binding.getWaterfallId());
                if (w == null) continue;
                Map<String, Object> ref = new HashMap<>();
                ref.put("strategyCode", w.getStrategyCode());
                ref.put("strategyName", w.getStrategyName());
                ref.put("slotPosition", null);
                ref.put("refType", "similar");
                result.add(ref);
            }
        }

        // 3. 查询自然流量兜底引用（biz_ad_waterfall.natural_algo_id）
        List<AdWaterfall> naturalRefs = waterfallMapper.selectList(
                new LambdaQueryWrapper<AdWaterfall>()
                        .eq(AdWaterfall::getNaturalAlgoId, algoCode));
        for (AdWaterfall w : naturalRefs) {
            Map<String, Object> ref = new HashMap<>();
            ref.put("strategyCode", w.getStrategyCode());
            ref.put("strategyName", w.getStrategyName());
            ref.put("slotPosition", null);
            ref.put("refType", "natural");
            result.add(ref);
        }

        return result;
    }

    private AdAlgorithm require(Long id) {
        AdAlgorithm entity = algorithmMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException("算法不存在");
        }
        return entity;
    }

    /** 所有配置更新、启停、删除在同一行锁内串行，版本判定不能与写入分离。 */
    private AdAlgorithm requireLocked(Long id) {
        AdAlgorithm entity = algorithmMapper.selectOne(new LambdaQueryWrapper<AdAlgorithm>()
                .eq(AdAlgorithm::getId, id).last("FOR UPDATE"));
        if (entity == null) throw new BusinessException("算法不存在");
        return entity;
    }

    private void applyRequest(AdAlgorithm entity, AdAlgorithmRequest request, Map<String, Object> params) {
        entity.setAlgoName(request.getAlgoName());
        entity.setAlgoType(request.getAlgoType());
        entity.setBrand(request.getBrand());
        entity.setChannel(resolveLegacyChannel(request.getChannel(), params));
        entity.setPlacementInterface(request.getPlacementInterface());
        entity.setSlotCount(request.getSlotCount());
        entity.setParams(params == null ? null : AdStarAlgorithmParams.encode(params));
        if (request.getStatus() != null) {
            entity.setStatus(request.getStatus());
        }
        entity.setRemark(request.getRemark());
    }

    private static final int LEGACY_GROUP_BUY_CHANNEL = 4;
    private static final int LEGACY_DELIVERY_CHANNEL = 1;

    /** 版本化 params 声明业务线时，channel 遗留列镜像该真值（团购=4，外卖=1）：
     *  算法库团购/外卖 Tab 的存量列表仍按 channel 划分，不镜像会让新建记录在团购 Tab 静默消失、
     *  并泄漏进外卖 Tab；未声明业务线的扁平记录保持前端传值。 */
    static Integer resolveLegacyChannel(Integer requested, Map<String, Object> params) {
        if (params != null && params.get("applicableBusinessTypes") instanceof java.util.Collection<?> businesses
                && !businesses.isEmpty()) {
            if (businesses.contains(2)) return LEGACY_GROUP_BUY_CHANNEL;
            if (businesses.contains(1)) return LEGACY_DELIVERY_CHANNEL;
        }
        return requested;
    }

    /**
     * 生成算法ID：优先按「编号生成规则」(algo_* 规则，如 SFWD + YYYYMMDD + 3位序号)；
     * 未配置规则的算法类型退回旧规则：拼音首字母前缀 + 5位自增序号（每个算法模块独立排序）
     * <p>
     * 旧规则：
     * 1. 取算法名称前2个汉字的拼音首字母作为前缀（如「无敌星星」→ WD）
     * 2. 若不同 algoType 模块前缀冲突，追加第3个字的首字母（如 WDG）
     * 3. 仍冲突则追加 algoType 数字（如 WD1）
     * 4. 序号取同前缀下最大序号 +1，格式 %05d
     * 5. 若名称非中文导致无法提取字母前缀，则按 algoType 使用固定兜底前缀
     */
    private String generateCode(String algoName, Integer algoType) {
        String ruleKey = BizSeqService.algoRuleKey(algoType);
        if (ruleKey != null) {
            return bizSeqService.next(ruleKey);
        }
        String prefix = buildPrefix(algoName, algoType);
        int maxSeq = maxSeqForPrefix(prefix);
        return prefix + String.format("%05d", maxSeq + 1);
    }

    /** algoType → 固定兜底前缀（当名称无法提取合法字母前缀时使用） */
    private static final Map<Integer, String> TYPE_FALLBACK_PREFIX = Map.of(
            1, "WD",   // 无敌星星
            2, "XD",   // 新店广告
            3, "PH",   // 盘活复苏
            4, "LL",   // 流量广告
            5, "RQ"    // 人气商家
    );

    /** 根据算法名称构建编码前缀 */
    private String buildPrefix(String algoName, Integer algoType) {
        if (!StringUtils.hasText(algoName) || algoName.length() < 2) {
            return fallbackPrefix(algoType);
        }
        String two = PinyinUtil.getFirstLetter(algoName.substring(0, 2), "").toUpperCase();
        // 校验：前缀必须为纯英文字母，非中文名称（数字/符号等）无法产生合法前缀
        if (!two.matches("[A-Z]+")) {
            return fallbackPrefix(algoType);
        }
        // 检查是否与不同 algoType 模块冲突
        List<AdAlgorithm> existing = algorithmMapper.selectList(
                new LambdaQueryWrapper<AdAlgorithm>()
                        .select(AdAlgorithm::getAlgoCode, AdAlgorithm::getAlgoType)
                        .likeRight(AdAlgorithm::getAlgoCode, two)
                        .ne(AdAlgorithm::getAlgoType, algoType)
                        .last("LIMIT 1"));
        if (existing.isEmpty()) {
            return two;
        }
        // 冲突 → 追加第3个字符的首字母
        if (algoName.length() >= 3) {
            String third = PinyinUtil.getFirstLetter(algoName.substring(2, 3), "").toUpperCase();
            String three = two + third;
            List<AdAlgorithm> existing3 = algorithmMapper.selectList(
                    new LambdaQueryWrapper<AdAlgorithm>()
                            .select(AdAlgorithm::getAlgoCode, AdAlgorithm::getAlgoType)
                            .likeRight(AdAlgorithm::getAlgoCode, three)
                            .ne(AdAlgorithm::getAlgoType, algoType)
                            .last("LIMIT 1"));
            if (existing3.isEmpty()) {
                return three;
            }
        }
        // 仍冲突 → 追加 algoType 数字
        return two + algoType;
    }

    /** 按 algoType 取兜底前缀，未知类型默认 ALG */
    private String fallbackPrefix(Integer algoType) {
        return TYPE_FALLBACK_PREFIX.getOrDefault(algoType, "ALG");
    }

    /** 查询指定前缀下的最大序号 */
    private int maxSeqForPrefix(String prefix) {
        List<AdAlgorithm> all = algorithmMapper.selectList(
                new LambdaQueryWrapper<AdAlgorithm>()
                        .select(AdAlgorithm::getAlgoCode)
                        .likeRight(AdAlgorithm::getAlgoCode, prefix));
        int maxSeq = 0;
        for (AdAlgorithm algo : all) {
            if (!StringUtils.hasText(algo.getAlgoCode())) continue;
            String suffix = algo.getAlgoCode().substring(prefix.length());
            try {
                maxSeq = Math.max(maxSeq, Integer.parseInt(suffix));
            } catch (NumberFormatException ignored) {
            }
        }
        return maxSeq;
    }
}
