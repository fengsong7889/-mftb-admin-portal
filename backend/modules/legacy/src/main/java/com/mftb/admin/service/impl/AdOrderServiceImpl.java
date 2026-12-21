package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdOrderDetailVO;
import com.mftb.admin.dto.AdOrderProductOptionVO;
import com.mftb.admin.dto.AdOrderSummaryVO;
import com.mftb.admin.dto.AdOrderVO;
import com.mftb.admin.dto.GroupbuyProductVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdOrderItemHot;
import com.mftb.admin.entity.AdOrderItemNewStore;
import com.mftb.admin.entity.AdOrderItemRevive;
import com.mftb.admin.entity.AdOrderItemSignboard;
import com.mftb.admin.entity.AdOrderItemTimeSlot;
import com.mftb.admin.entity.AdOrderItemStar;
import com.mftb.admin.entity.AdOrderItemTraffic;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.entity.AdPricingHot;
import com.mftb.admin.entity.AdPricingHotSkin;
import com.mftb.admin.entity.AdPricingSignboard;
import com.mftb.admin.entity.AdPricingTraffic;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.FinAccount;
import com.mftb.admin.entity.FinDetail;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdOrderItemHotMapper;
import com.mftb.admin.mapper.AdOrderItemNewStoreMapper;
import com.mftb.admin.mapper.AdOrderItemReviveMapper;
import com.mftb.admin.mapper.AdOrderItemSignboardMapper;
import com.mftb.admin.mapper.AdOrderItemTimeSlotMapper;
import com.mftb.admin.mapper.AdOrderItemStarMapper;
import com.mftb.admin.mapper.AdOrderItemTrafficMapper;
import com.mftb.admin.mapper.AdOrderMapper;
import com.mftb.admin.mapper.AdPricingHotMapper;
import com.mftb.admin.mapper.AdPricingHotSkinMapper;
import com.mftb.admin.mapper.AdPricingSignboardMapper;
import com.mftb.admin.mapper.AdPricingTrafficMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.FinDetailMapper;
import com.mftb.admin.service.AdCellQuotaService;
import com.mftb.admin.service.AdOrderService;
import com.mftb.admin.service.GroupbuyCatalogService;
import com.mftb.admin.service.SysConfigService;
import com.mftb.admin.service.support.AdOrderPricingSnapshot;
import com.mftb.admin.service.support.MealSlotWindow;
import com.mftb.admin.service.DataScopeService;
import com.mftb.admin.service.FinAccountService;
import com.mftb.admin.service.FinWriteChainService;
import com.mftb.admin.util.AdAlgoTypeNames;
import com.mftb.admin.util.AdCalcUtils;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.FinExtras;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 推广广告订单服务实现（订单查询 + 退款）
 */
@Service
@RequiredArgsConstructor
public class AdOrderServiceImpl implements AdOrderService {

    /** 業務頻道：美食外賣（频道为空的存量单也归此频道，与前端 mapAdChannel 缺省一致） */
    private static final int CHANNEL_DELIVERY = 2;

    /**
     * 商品适用门店命中子查询（团购到店商品订单不选门店，核销范围挂在商品-门店绑定表上）。
     * <p>表名/列名均为常量，门店编码走 {0} 参数绑定；绑定表无逻辑删除列，商品与门店自身要过滤已删除。
     */
    private static final String APPLIED_STORE_SQL =
            "SELECT 1 FROM biz_ad_order_item_star gi"
                    + " JOIN biz_groupbuy_product gp ON gp.product_code = gi.product_id AND gp.deleted = 0"
                    + " JOIN biz_groupbuy_product_store ps ON ps.product_id = gp.id"
                    + " JOIN biz_store st ON st.id = ps.store_id AND st.deleted = 0"
                    + " WHERE gi.order_id = biz_ad_order.id AND gi.deleted = 0 AND st.store_code = {0}";

    /** 订单含该商品（主表快照以外的明细行归属），商品筛选与联合筛选共用 */
    private static final String ITEM_PRODUCT_SQL =
            "SELECT 1 FROM biz_ad_order_item_star gi WHERE gi.order_id = biz_ad_order.id"
                    + " AND gi.product_id = {0} AND gi.deleted = 0";

    /**
     * 商品当前绑定了该门店（纯目录侧条件，商品编码与门店编码都是入参）。
     * <p>与 {@link #APPLIED_STORE_SQL} 的区分：后者回答「本单有没有任一商品适用该店」，
     * 商品＋門店同时筛选时必须把商品锁定到同一个，否则会用同单另一商品的门店算命中。
     * 不关联明细行，存量单明细无商品归属时仍能回退主表快照命中。
     */
    private static final String PRODUCT_STORE_BOUND_SQL =
            "SELECT 1 FROM biz_groupbuy_product gp"
                    + " JOIN biz_groupbuy_product_store ps ON ps.product_id = gp.id"
                    + " JOIN biz_store st ON st.id = ps.store_id AND st.deleted = 0"
                    + " WHERE gp.product_code = {0} AND gp.deleted = 0 AND st.store_code = {1}";

    private final AdOrderMapper orderMapper;
    private final AdOrderItemStarMapper itemMapper;
    private final AdCellQuotaService cellQuotaService;
    private final AdOrderItemReviveMapper reviveItemMapper;
    private final AdOrderItemNewStoreMapper newStoreItemMapper;
    private final AdOrderItemHotMapper hotItemMapper;
    private final AdOrderItemSignboardMapper signboardItemMapper;
    private final AdOrderItemTimeSlotMapper timeSlotItemMapper;
    private final AdOrderItemTrafficMapper trafficItemMapper;
    private final AdAlgorithmMapper algorithmMapper;
    private final AdPricingHotMapper hotPricingMapper;
    private final AdPricingHotSkinMapper hotSkinMapper;
    private final AdPricingSignboardMapper signboardPricingMapper;
    private final AdPricingTrafficMapper trafficPricingMapper;
    private final FinDetailMapper finDetailMapper;
    private final FinAccountService accountService;
    private final FinWriteChainService finWriteChainService;
    private final BizSeqService bizSeqService;
    private final OperatorResolver operatorResolver;
    private final DataScopeService dataScopeService;
    private final BizStoreMapper storeMapper;
    /** 商品适用门店真源（团购商品-门店绑定表），订单详情的推广商品核销范围依赖它 */
    private final GroupbuyCatalogService groupbuyCatalogService;
    /** 餐段時段時間窗真源（規則中心》時段配置），订单状态判定与购买页共用同一份配置 */
    private final SysConfigService sysConfigService;

    @Override
    public PageResult<AdOrderVO> page(long page, long size, String orderNo, Integer algoType,
                                      String groupCode, String storeCode, Integer status,
                                      String startDate, String endDate, Integer targetType, String productId,
                                      List<Integer> channels, String brand, String promotionPhase) {
        page = PageResult.normalizePage(page);
        size = PageResult.normalizeSize(size);
        LambdaQueryWrapper<AdOrder> wrapper = buildListWrapper(orderNo, algoType, groupCode, storeCode,
                startDate, endDate, targetType, productId, channels, brand);
        boolean dynamicStatusFilter = status != null || StringUtils.hasText(promotionPhase);
        if (!dynamicStatusFilter) {
            if (status != null) wrapper.eq(AdOrder::getStatus, status);
            wrapper.orderByDesc(AdOrder::getId);
            Page<AdOrder> result = orderMapper.selectPage(new Page<>(page, size), wrapper);
            List<AdOrderVO> records = result.getRecords().stream()
                    .map(AdOrderVO::from)
                    .toList();
            fillSummaries(records, true);
            for (AdOrderVO vo : records) {
                vo.setStatus(computeEffectiveStatus(vo));
            }
            return new PageResult<>(records, result.getTotal());
        }

        // 动态有效状态只能在补齐明细后判定，不能直接用 SQL 分页后的 status 字段筛选；
        // 先按集团/门店/品牌/日期/频道收窄，再批量计算状态并内存分页。
        wrapper.orderByDesc(AdOrder::getId);
        List<AdOrderVO> candidates = orderMapper.selectList(wrapper).stream()
                .map(AdOrderVO::from)
                .toList();
        fillSummaries(candidates, true);
        List<AdOrderVO> filtered = candidates.stream()
                .peek(vo -> vo.setStatus(computeEffectiveStatus(vo)))
                .filter(vo -> matchesEffectiveStatus(vo, status, promotionPhase))
                .toList();
        int from = (int) Math.min((page - 1) * size, filtered.size());
        int to = (int) Math.min(from + size, filtered.size());
        return new PageResult<>(filtered.subList(from, to), (long) filtered.size());
    }

    @Override
    public AdOrderSummaryVO summary(String groupCode, String storeCode, String brand, Integer algoType,
                                    List<Integer> channels, String startDate, String endDate) {
        LambdaQueryWrapper<AdOrder> wrapper = buildListWrapper(null, algoType, groupCode, storeCode,
                startDate, endDate, null, null, channels, brand);
        List<AdOrderVO> candidates = orderMapper.selectList(wrapper).stream()
                .map(AdOrderVO::from)
                .toList();
        fillSummaries(candidates, false);
        AdOrderSummaryVO summary = new AdOrderSummaryVO();
        for (AdOrderVO vo : candidates) {
            int effective = computeEffectiveStatus(vo);
            vo.setStatus(effective);
            if (effective == 1) {
                summary.setPending(summary.getPending() + 1);
                summary.setActive(summary.getActive() + 1);
            } else if (effective == 2) {
                summary.setPromoting(summary.getPromoting() + 1);
                summary.setActive(summary.getActive() + 1);
            } else if (effective == 3) {
                summary.setCompleted(summary.getCompleted() + 1);
                summary.setHistory(summary.getHistory() + 1);
            } else {
                summary.setRefunded(summary.getRefunded() + 1);
                summary.setHistory(summary.getHistory() + 1);
            }
        }
        return summary;
    }

    private LambdaQueryWrapper<AdOrder> buildListWrapper(String orderNo, Integer algoType,
                                                         String groupCode, String storeCode,
                                                         String startDate, String endDate,
                                                         Integer targetType, String productId,
                                                         List<Integer> channels, String brand) {
        LambdaQueryWrapper<AdOrder> wrapper = new LambdaQueryWrapper<>();
        // 数据范围过滤: 非超管只能看到已授权的商家数据
        Set<String> authorizedGroups = dataScopeService.resolveAuthorizedGroupCodes();
        if (authorizedGroups != null) {
            if (authorizedGroups.isEmpty()) {
                wrapper.apply("1 = 0");
                return wrapper;
            }
            wrapper.in(AdOrder::getGroupCode, authorizedGroups);
        }
        // 门店级收敛：员工只能看到被授权门店的订单（店鋪随心推口径）。
        // store_code 为空的团购商品单无法定位门店，由上面的集团级收敛兜底，不在此处排除。
        List<Long> authorizedStoreIds = dataScopeService.resolveAuthorizedStoreIds();
        if (authorizedStoreIds != null) {
            if (authorizedStoreIds.isEmpty()) {
                wrapper.apply("1 = 0");
                return wrapper;
            }
            List<String> authorizedStoreCodes = storeMapper.selectList(
                            new LambdaQueryWrapper<BizStore>().in(BizStore::getId, authorizedStoreIds))
                    .stream().map(BizStore::getStoreCode).filter(java.util.Objects::nonNull).toList();
            if (authorizedStoreCodes.isEmpty()) {
                wrapper.apply("1 = 0");
                return wrapper;
            }
            wrapper.and(w -> w.in(AdOrder::getStoreCode, authorizedStoreCodes)
                    .or().isNull(AdOrder::getStoreCode));
        }
        if (StringUtils.hasText(orderNo)) wrapper.like(AdOrder::getOrderNo, orderNo);
        if (algoType != null) wrapper.eq(AdOrder::getAlgoType, algoType);
        if (StringUtils.hasText(groupCode)) wrapper.eq(AdOrder::getGroupCode, groupCode);
        if (StringUtils.hasText(brand)) wrapper.eq(AdOrder::getBrand, brand);
        // 門店筛选口径：订单自身门店 OR 商品适用门店。团购到店商品订单不选门店（开发库 2 笔
        // channel=4 商品单的 store_code 全空），只比 store_code 会使「按門店找订单」在商品单上永远为空。
        boolean hasStore = StringUtils.hasText(storeCode);
        boolean hasProduct = StringUtils.hasText(productId);
        String shopCode = hasStore ? storeCode.trim() : null;
        String productCode = hasProduct ? productId.trim() : null;
        if (hasStore && hasProduct) {
            // 两个条件必须落在同一个商品上：先要求本单含该商品（主表快照或明细归属），
            // 再要求「该商品」绑定该门店；分成两条独立 EXISTS 会拼出「商品A + 商品B的门店」假命中
            wrapper.and(w -> w.eq(AdOrder::getProductId, productCode).or().exists(ITEM_PRODUCT_SQL, productCode));
            wrapper.exists(PRODUCT_STORE_BOUND_SQL, productCode, shopCode);
        } else if (hasStore) {
            wrapper.and(w -> w.eq(AdOrder::getStoreCode, shopCode).or().exists(APPLIED_STORE_SQL, shopCode));
        } else if (hasProduct) {
            // 多商品订单主表商品列为空，商品筛选必须同时匹配明细行商品归属列（EXISTS 参数化，不拼接）
            wrapper.and(w -> w.eq(AdOrder::getProductId, productCode).or().exists(ITEM_PRODUCT_SQL, productCode));
        }
        // 業務頻道分流：广告销售两个 Tab 进入的订单列表只看本 Tab 的频道。
        // 频道为空的存量单（早期入库未写 channel）按「美食外賣」归属，与前端 mapAdChannel 缺省一致，
        // 否则这些单在两个 Tab 都会消失。
        if (channels != null && !channels.isEmpty()) {
            List<Integer> scope = channels;
            wrapper.and(w -> {
                w.in(AdOrder::getChannel, scope);
                if (scope.contains(CHANNEL_DELIVERY)) {
                    w.or().isNull(AdOrder::getChannel);
                }
            });
        }
        // 推广对象/商品筛选在 SQL 分页前进行。
        // target_type 为 NULL 的存量单在展示上已归为 1=門店推廣（AdOrderVO.from），筛选必须同样
        // 放行 NULL，否则列表显示「門店推廣」的单反而筛不出来。
        if (Integer.valueOf(1).equals(targetType)) {
            wrapper.and(w -> w.eq(AdOrder::getTargetType, 1).or().isNull(AdOrder::getTargetType));
        } else if (targetType != null) {
            wrapper.eq(AdOrder::getTargetType, targetType);
        }
        if (StringUtils.hasText(startDate)) wrapper.ge(AdOrder::getOrderTime, LocalDate.parse(startDate).atStartOfDay());
        if (StringUtils.hasText(endDate)) wrapper.le(AdOrder::getOrderTime, LocalDate.parse(endDate).atTime(23, 59, 59));
        return wrapper;
    }

    private static boolean matchesEffectiveStatus(AdOrderVO vo, Integer status, String promotionPhase) {
        int effective = vo.getStatus() == null ? 1 : vo.getStatus();
        if (status != null && effective != status && !(status == 4 && effective == 5)) {
            return false;
        }
        if ("active".equals(promotionPhase)) {
            return effective == 1 || effective == 2;
        }
        if ("history".equals(promotionPhase)) {
            return effective >= 3;
        }
        return true;
    }

    @Override
    public AdOrderDetailVO detail(String orderNo) {
        AdOrder order = require(orderNo);
        assertOrderInScope(order);
        AdOrderDetailVO vo = AdOrderDetailVO.from(AdOrderVO.from(order));
        fillSummaries(List.of(vo));
        // 动态计算订单真实状态
        vo.setStatus(computeEffectiveStatus(vo));
        if (isNewStore(order)) {
            List<AdOrderItemNewStore> items = newStoreItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemNewStore>()
                            .eq(AdOrderItemNewStore::getOrderId, order.getId())
                            .orderByAsc(AdOrderItemNewStore::getBizDate));
            items.forEach(item -> vo.getItems().add(AdOrderDetailVO.Item.from(item)));
        } else if (isRevive(order)) {
            List<AdOrderItemRevive> items = reviveItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemRevive>()
                            .eq(AdOrderItemRevive::getOrderId, order.getId())
                            .orderByAsc(AdOrderItemRevive::getBizDate)
                            .orderByAsc(AdOrderItemRevive::getRegion));
            items.forEach(item -> vo.getItems().add(AdOrderDetailVO.Item.from(item)));
        } else if (isHot(order)) {
            List<AdOrderItemHot> items = hotItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemHot>()
                            .eq(AdOrderItemHot::getOrderId, order.getId())
                            .orderByAsc(AdOrderItemHot::getBizDate)
                            .orderByAsc(AdOrderItemHot::getSkinName));
            items.forEach(item -> vo.getItems().add(AdOrderDetailVO.Item.from(item)));
        } else if (isSignboard(order)) {
            List<AdOrderItemSignboard> items = signboardItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemSignboard>()
                            .eq(AdOrderItemSignboard::getOrderId, order.getId())
                            .orderByAsc(AdOrderItemSignboard::getBizDate)
                            .orderByAsc(AdOrderItemSignboard::getLabelType));
            items.forEach(item -> vo.getItems().add(AdOrderDetailVO.Item.from(item)));
        } else if (isTimeSlot(order)) {
            List<AdOrderItemTimeSlot> items = timeSlotItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemTimeSlot>()
                            .eq(AdOrderItemTimeSlot::getOrderId, order.getId())
                            .orderByAsc(AdOrderItemTimeSlot::getBizDate)
                            .orderByAsc(AdOrderItemTimeSlot::getSlotKey));
            items.forEach(item -> vo.getItems().add(AdOrderDetailVO.Item.from(item)));
        } else if (isTraffic(order)) {
            // 投流广告：一单一条流量包明细，展示字段已由 fillSummaries 回填
            List<AdOrderItemTraffic> items = trafficItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemTraffic>()
                            .eq(AdOrderItemTraffic::getOrderId, order.getId())
                            .orderByAsc(AdOrderItemTraffic::getId));
            items.forEach(item -> vo.getItems().add(AdOrderDetailVO.Item.from(item)));
            vo.setTrafficRefundPreview(trafficRefundPreview(order, items, vo.getStatus()));
        } else {
            List<AdOrderItemStar> items = itemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemStar>()
                            .eq(AdOrderItemStar::getOrderId, order.getId())
                            .orderByAsc(AdOrderItemStar::getBizDate)
                            .orderByAsc(AdOrderItemStar::getRegion));
            items.forEach(item -> {
                AdOrderDetailVO.Item vi = AdOrderDetailVO.Item.from(item);
                // 存量/单商品订单明细商品列为空：回退主表商品快照
                if (vi.getProductId() == null) {
                    vi.setProductId(order.getProductId());
                    vi.setProductName(order.getProductName());
                }
                vo.getItems().add(vi);
            });
        }
        fillProductLines(order, vo);
        return vo;
    }

    /**
     * 商品订单（target_type=2）的商品行聚合：商品名/格子数/实付金额取明细成交快照
     * （目录改名不影响），可售门店取商品-门店绑定表全量（含跨集团）。
     * <p>目录里已删除的商品仍保留行、门店留空：否则用户会以为本单没推这个商品。
     */
    private void fillProductLines(AdOrder order, AdOrderDetailVO vo) {
        if (!Integer.valueOf(2).equals(order.getTargetType()) || vo.getItems().isEmpty()) {
            return;
        }
        Map<String, AdOrderDetailVO.ProductLine> lines = new LinkedHashMap<>();
        for (AdOrderDetailVO.Item item : vo.getItems()) {
            String pid = item.getProductId();
            if (!StringUtils.hasText(pid)) {
                continue;
            }
            AdOrderDetailVO.ProductLine line = lines.computeIfAbsent(pid, key -> {
                AdOrderDetailVO.ProductLine fresh = new AdOrderDetailVO.ProductLine();
                fresh.setProductId(key);
                fresh.setProductName(item.getProductName());
                return fresh;
            });
            line.setCellCount(line.getCellCount() + 1);
            if (!Integer.valueOf(3).equals(item.getDeliveryStatus())) {
                line.setActiveCount(line.getActiveCount() + 1);
            }
        }
        if (lines.isEmpty()) {
            return;
        }
        Map<String, List<GroupbuyProductVO.StoreRef>> storesByCode =
                groupbuyCatalogService.storesByProductCodes(List.copyOf(lines.keySet()));
        Map<String, BigDecimal> amountByCode = new LinkedHashMap<>();
        for (AdOrderDetailVO.Item item : vo.getItems()) {
            if (StringUtils.hasText(item.getProductId())) {
                amountByCode.merge(item.getProductId(), safe(item.getSalePrice()), BigDecimal::add);
            }
        }
        lines.values().forEach(line -> {
            line.setStores(storesByCode.getOrDefault(line.getProductId(), List.of()));
            line.setAmount(AdCalcUtils.round2(amountByCode.getOrDefault(line.getProductId(), BigDecimal.ZERO)));
        });
        vo.getProducts().addAll(lines.values());
    }

    /** 商品候选每页上限：下拉是搜索式取数，给太大只会把去重结果整页灌进浏览器 */
    private static final long PRODUCT_OPTION_MAX_SIZE = 50;

    @Override
    public PageResult<AdOrderProductOptionVO> productOptions(String keyword, long page, long size,
                                                            Integer algoType, String groupCode,
                                                            String storeCode, List<Integer> channels) {
        page = PageResult.normalizePage(page);
        size = Math.min(PageResult.normalizeSize(size), PRODUCT_OPTION_MAX_SIZE);
        // 与列表同一数据范围：无权看任何集团时直接空页，不得退化成「不过滤」
        Set<String> authorizedGroups = dataScopeService.resolveAuthorizedGroupCodes();
        if (authorizedGroups != null && authorizedGroups.isEmpty()) {
            return new PageResult<>(List.of(), 0L);
        }
        String kw = StringUtils.hasText(keyword) ? keyword.trim() : null;
        String shopCode = StringUtils.hasText(storeCode) ? storeCode.trim() : null;
        // 频道为空的存量单归美食外賣，与 page() 保持同一口径
        boolean allowNullChannel = channels != null && channels.contains(CHANNEL_DELIVERY);
        long total = orderMapper.countProductOptions(kw, algoType, groupCode, shopCode,
                channels, allowNullChannel, authorizedGroups);
        if (total == 0) {
            return new PageResult<>(List.of(), 0L);
        }
        List<String> codes = orderMapper.selectProductOptionIds(kw, algoType, groupCode, shopCode,
                channels, allowNullChannel, authorizedGroups, size, (page - 1) * size);
        if (codes.isEmpty()) {
            return new PageResult<>(List.of(), total);
        }
        // 同编码取最新一单的名称快照：明细已按主键倒序，第一条非空名称即最近成交时写的名字
        Map<String, String> nameByCode = new LinkedHashMap<>();
        for (AdOrderProductOptionVO row : orderMapper.selectProductOptionNames(codes, kw, algoType,
                groupCode, shopCode, channels, allowNullChannel, authorizedGroups)) {
            if (StringUtils.hasText(row.getProductName())) {
                nameByCode.putIfAbsent(row.getProductId(), row.getProductName());
            }
        }
        List<AdOrderProductOptionVO> records = codes.stream().map(code -> {
            AdOrderProductOptionVO vo = new AdOrderProductOptionVO();
            vo.setProductId(code);
            vo.setProductName(nameByCode.get(code));
            return vo;
        }).toList();
        return new PageResult<>(records, total);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AdOrderDetailVO refund(String orderNo) {
        // 悲观锁: SELECT ... FOR UPDATE 防止并发退款
        AdOrder order = orderMapper.selectOne(
                new LambdaQueryWrapper<AdOrder>()
                        .eq(AdOrder::getOrderNo, orderNo)
                        .last("FOR UPDATE"));
        if (order == null) {
            throw new BusinessException("訂單不存在");
        }
        if (order.getStatus() == null || order.getStatus() > 2) {
            throw new BusinessException("當前訂單狀態不可退款");
        }

        // 新店广告退款: 仅标记明细 deliveryStatus=3，无推广金回补（实付为 0）
        if (isNewStore(order)) {
            List<AdOrderItemNewStore> items = newStoreItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemNewStore>()
                            .eq(AdOrderItemNewStore::getOrderId, order.getId())
                            .in(AdOrderItemNewStore::getDeliveryStatus, 1, 2));
            if (items.isEmpty()) {
                throw new BusinessException("訂單沒有可退款的明細");
            }
            for (AdOrderItemNewStore item : items) {
                item.setDeliveryStatus(3);
                newStoreItemMapper.updateById(item);
            }
            order.setStatus(4);
            order.setUpdatedBy(operatorResolver.currentOperatorName());
            orderMapper.updateById(order);
            return detail(orderNo);
        }

        // 退款开关与扣费梯度一律读成交定价快照：主表 refundEnabled 为空时才用快照兜底判断
        RefundConfig refundConfig = resolveRefundConfig(order);
        if (refundConfig.refundEnabled() != null && refundConfig.refundEnabled() == 2) {
            throw new BusinessException("該訂單不允許退款");
        }
        String cancelFeeTiersJson = refundConfig.cancelFeeTiersJson();

        FinAccount account = accountService.find(order.getGroupCode(), order.getBrand());
        if (account == null) {
            throw new BusinessException("推廣金賬戶不存在，無法退款");
        }

        // 按取消扣费梯度逐格计算应退金额（剩余天数 = 投放日 - 今天），退款只退实付分摊价
        LocalDate today = LocalDate.now();
        BigDecimal refundTotal = BigDecimal.ZERO;
        if (isRevive(order)) {
            List<AdOrderItemRevive> items = reviveItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemRevive>()
                            .eq(AdOrderItemRevive::getOrderId, order.getId())
                            .in(AdOrderItemRevive::getDeliveryStatus, 1, 2));
            if (items.isEmpty()) {
                throw new BusinessException("訂單沒有可退款的明細");
            }
            for (AdOrderItemRevive item : items) {
                BigDecimal refundPrice = calcRefundPrice(item.getSalePrice(), cancelFeeTiersJson, today, item.getBizDate());
                item.setRefundPrice(refundPrice);
                item.setDeliveryStatus(3); // 已退款 → 释放库存（仅统计活跃明细）
                reviveItemMapper.updateById(item);
                // 同步释放计数器占用（防超卖计数与明细保持一致）
                cellQuotaService.releaseCell(AdCellQuotaService.MODULE_REVIVE, item.getBizDate(), item.getRegion(), "");
                refundTotal = refundTotal.add(refundPrice);
            }
        } else if (isHot(order)) {
            List<AdOrderItemHot> items = hotItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemHot>()
                            .eq(AdOrderItemHot::getOrderId, order.getId())
                            .in(AdOrderItemHot::getDeliveryStatus, 1, 2));
            if (items.isEmpty()) {
                throw new BusinessException("訂單沒有可退款的明細");
            }
            for (AdOrderItemHot item : items) {
                BigDecimal refundPrice = calcRefundPrice(item.getSalePrice(), cancelFeeTiersJson, today, item.getBizDate());
                item.setRefundPrice(refundPrice);
                item.setDeliveryStatus(3); // 已退款 → 释放格子（退款后可再购）
                hotItemMapper.updateById(item);
                refundTotal = refundTotal.add(refundPrice);
            }
        } else if (isSignboard(order)) {
            List<AdOrderItemSignboard> items = signboardItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemSignboard>()
                            .eq(AdOrderItemSignboard::getOrderId, order.getId())
                            .in(AdOrderItemSignboard::getDeliveryStatus, 1, 2));
            if (items.isEmpty()) {
                throw new BusinessException("訂單沒有可退款的明細");
            }
            for (AdOrderItemSignboard item : items) {
                BigDecimal refundPrice = calcRefundPrice(item.getSalePrice(), cancelFeeTiersJson, today, item.getBizDate());
                item.setRefundPrice(refundPrice);
                item.setDeliveryStatus(3);
                signboardItemMapper.updateById(item);
                refundTotal = refundTotal.add(refundPrice);
            }
        } else if (isTraffic(order)) {
            // 投流广告退款: 剩余未消耗曝光 × 实际单价 × (1 − 手续费%)，手续费比例取明细快照
            List<AdOrderItemTraffic> items = trafficItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemTraffic>()
                            .eq(AdOrderItemTraffic::getOrderId, order.getId())
                            .in(AdOrderItemTraffic::getDeliveryStatus, 1, 2));
            if (items.isEmpty()) {
                throw new BusinessException("訂單沒有可退款的明細");
            }
            for (AdOrderItemTraffic item : items) {
                BigDecimal refundPrice = calcTrafficRefundPrice(item);
                item.setRefundPrice(refundPrice);
                item.setDeliveryStatus(3);
                trafficItemMapper.updateById(item);
                refundTotal = refundTotal.add(refundPrice);
            }
        } else if (isTimeSlot(order)) {
            // 時段推薦退款：逐格（時段x日期）按取消扣費梯度退實付分攤價；無 cellQuota 占用，退款後該時段日期可再購
            List<AdOrderItemTimeSlot> tsItems = timeSlotItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemTimeSlot>()
                            .eq(AdOrderItemTimeSlot::getOrderId, order.getId())
                            .in(AdOrderItemTimeSlot::getDeliveryStatus, 1, 2));
            if (tsItems.isEmpty()) {
                throw new BusinessException("訂單沒有可退款的明細");
            }
            for (AdOrderItemTimeSlot item : tsItems) {
                BigDecimal refundPrice = calcRefundPrice(item.getSalePrice(), cancelFeeTiersJson, today, item.getBizDate());
                item.setRefundPrice(refundPrice);
                item.setDeliveryStatus(3);
                timeSlotItemMapper.updateById(item);
                refundTotal = refundTotal.add(refundPrice);
            }
        } else {
            List<AdOrderItemStar> items = itemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemStar>()
                            .eq(AdOrderItemStar::getOrderId, order.getId())
                            .in(AdOrderItemStar::getDeliveryStatus, 1, 2));
            if (items.isEmpty()) {
                throw new BusinessException("訂單沒有可退款的明細");
            }
            for (AdOrderItemStar item : items) {
                BigDecimal refundPrice = calcRefundPrice(item.getSalePrice(), cancelFeeTiersJson, today, item.getBizDate());
                item.setRefundPrice(refundPrice);
                item.setDeliveryStatus(3); // 已退款 → 释放格子（库存仅统计活跃明细）
                itemMapper.updateById(item);
                // 同步释放计数器占用（防超卖计数与明细保持一致）
                cellQuotaService.releaseCell(AdCellQuotaService.MODULE_STAR, item.getBizDate(), item.getRegion(), item.getMealSlot());
                refundTotal = refundTotal.add(refundPrice);
            }
        }

        // 退款上限: 不超过订单实付金额减去已退款金额
        BigDecimal maxRefundable = safe(order.getActualAmount()).subtract(safe(order.getRefundAmount()));
        if (refundTotal.compareTo(maxRefundable) > 0) {
            refundTotal = maxRefundable;
        }
        if (refundTotal.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessException("可退款金額為 0，無法退款");
        }

        // 回补推广金账户 + 写退款明细（财务写入链: 回退原批次, 实收按批次比例等比例回补）
        LocalDateTime now = LocalDateTime.now();
        String changeType = AdAlgoTypeNames.of(order.getAlgoType());
        String finChannel = order.getChannel() != null && order.getChannel() == 4 ? "團購" : "外賣";
        finWriteChainService.writeAdRefund(
                order.getGroupCode(), order.getGroupName(), order.getBrand(), order.getCurrencyCode(), order.getBillingTerritoryCode(),
                order.getStoreCode(), order.getStoreName(), finChannel,
                refundTotal, changeType, order.getBdEmpId(),
                changeType + "廣告退款 訂單" + order.getOrderNo(), order.getOrderNo(), now);

        order.setRefundAmount(AdCalcUtils.round2(safe(order.getRefundAmount()).add(refundTotal)));
        order.setStatus(4); // 已退款
        order.setUpdatedBy(operatorResolver.currentOperatorName());
        orderMapper.updateById(order);
        return detail(orderNo);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AdOrderDetailVO refundProduct(String orderNo, String productId) {
        if (!StringUtils.hasText(productId)) {
            throw new BusinessException("商品編碼不能為空");
        }
        // 悲观锁: 与整单退款/取消互斥，防并发双重退款
        AdOrder order = orderMapper.selectOne(
                new LambdaQueryWrapper<AdOrder>()
                        .eq(AdOrder::getOrderNo, orderNo)
                        .last("FOR UPDATE"));
        if (order == null) {
            throw new BusinessException("訂單不存在");
        }
        if (order.getStatus() == null || order.getStatus() > 2) {
            throw new BusinessException("當前訂單狀態不可退款");
        }
        if (order.getTargetType() == null || order.getTargetType() != 2) {
            throw new BusinessException("僅商品訂單支持按商品行退款");
        }
        RefundConfig refundConfig = resolveRefundConfig(order);
        if (refundConfig.refundEnabled() != null && refundConfig.refundEnabled() == 2) {
            throw new BusinessException("該訂單不允許退款");
        }
        FinAccount account = accountService.find(order.getGroupCode(), order.getBrand());
        if (account == null) {
            throw new BusinessException("推廣金賬戶不存在，無法退款");
        }
        String pid = productId.trim();
        List<AdOrderItemStar> activeItems = itemMapper.selectList(new LambdaQueryWrapper<AdOrderItemStar>()
                .eq(AdOrderItemStar::getOrderId, order.getId())
                .in(AdOrderItemStar::getDeliveryStatus, 1, 2));
        List<AdOrderItemStar> target = activeItems.stream().filter(i -> pid.equals(itemProductId(i, order))).toList();
        if (target.isEmpty()) {
            throw new BusinessException("訂單沒有該商品的明細");
        }
        List<AdOrderItemStar> rest = activeItems.stream().filter(i -> !pid.equals(itemProductId(i, order))).toList();

        // 退款基数 = 退款前剩余应付 − 退款后剩余应付（跌档/全天失效回退由退款方承担，telescoping 求和=实付永不超退）
        // 折扣档位与时段折扣一律取成交快照：改定价梯度不得改写旧单的部分退款基数
        AdOrderPricingSnapshot snapshot = requireSnapshot(order);
        BigDecimal sBefore = recalcStarPayable(order, activeItems, snapshot);
        BigDecimal sAfter = recalcStarPayable(order, rest, snapshot);
        BigDecimal base = sBefore.subtract(sAfter).max(BigDecimal.ZERO);
        BigDecimal lineOriginal = target.stream().map(i -> safe(i.getOriginalPrice())).reduce(BigDecimal.ZERO, BigDecimal::add);
        String cancelFeeTiersJson = refundConfig.cancelFeeTiersJson();
        LocalDate today = LocalDate.now();
        BigDecimal refundTotal = BigDecimal.ZERO;
        BigDecimal allocated = BigDecimal.ZERO;
        for (int idx = 0; idx < target.size(); idx++) {
            AdOrderItemStar item = target.get(idx);
            // 末行吃分摊余数，防逐格舍入漂移破坏守恒
            BigDecimal share = idx == target.size() - 1
                    ? base.subtract(allocated)
                    : (lineOriginal.signum() > 0
                            ? AdCalcUtils.round2(base.multiply(safe(item.getOriginalPrice())).divide(lineOriginal, RoundingMode.HALF_UP))
                            : BigDecimal.ZERO);
            allocated = allocated.add(share);
            BigDecimal refundPrice = calcRefundPrice(share, cancelFeeTiersJson, today, item.getBizDate());
            item.setRefundPrice(refundPrice);
            item.setDeliveryStatus(3); // 已退款 → 释放格子（库存仅统计活跃明细）
            itemMapper.updateById(item);
            cellQuotaService.releaseCell(AdCellQuotaService.MODULE_STAR, item.getBizDate(), item.getRegion(), item.getMealSlot());
            refundTotal = refundTotal.add(refundPrice);
        }
        // 退款上限: 不超过订单实付金额减去已退款金额（防御性兜底）
        BigDecimal maxRefundable = safe(order.getActualAmount()).subtract(safe(order.getRefundAmount()));
        if (refundTotal.compareTo(maxRefundable) > 0) {
            refundTotal = maxRefundable;
        }
        if (refundTotal.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessException("該商品行折扣回退與取消扣費後可退金額為 0，無法退款");
        }

        // 回补推广金账户 + 写退款明细（财务写入链，备注携带商品行便于对账）
        LocalDateTime now = LocalDateTime.now();
        String changeType = AdAlgoTypeNames.of(order.getAlgoType());
        String finChannel = order.getChannel() != null && order.getChannel() == 4 ? "團購" : "外賣";
        finWriteChainService.writeAdRefund(
                order.getGroupCode(), order.getGroupName(), order.getBrand(), order.getCurrencyCode(), order.getBillingTerritoryCode(),
                order.getStoreCode(), order.getStoreName(), finChannel,
                refundTotal, changeType, order.getBdEmpId(),
                changeType + "廣告退款(商品行) 訂單" + order.getOrderNo() + " 商品" + pid, order.getOrderNo(), now);

        order.setRefundAmount(AdCalcUtils.round2(safe(order.getRefundAmount()).add(refundTotal)));
        // 仍有活跃明细 → 剩余子行继续投放不改主单状态；全部退完 → 已退款
        boolean allRefunded = itemMapper.selectCount(new LambdaQueryWrapper<AdOrderItemStar>()
                .eq(AdOrderItemStar::getOrderId, order.getId())
                .in(AdOrderItemStar::getDeliveryStatus, 1, 2)) == 0;
        if (allRefunded) {
            order.setStatus(4);
        }
        order.setUpdatedBy(operatorResolver.currentOperatorName());
        orderMapper.updateById(order);
        return detail(orderNo);
    }

    /** 明细行商品归属：多商品订单取明细列，存量/单商品订单回退主表快照 */
    private static String itemProductId(AdOrderItemStar item, AdOrder order) {
        if (StringUtils.hasText(item.getProductId())) {
            return item.getProductId();
        }
        return order.getProductId() != null ? order.getProductId() : "";
    }

    /**
     * 重算星星订单剩余格子的当前应付（与下单同源口径，但配置取成交快照而非当前定价）：
     * 时段折扣按「商品×商圈×日期集齐5段」判定全天（存量 fullDay 明细视同全天），
     * 梯度按剩余总格子数取档。快照缺失时回退明细实付分摊价求和（不回退跌档，保守不超退）——
     * 正常路径已由 {@code requireSnapshot} 拦住，此处仅作防御。
     */
    private BigDecimal recalcStarPayable(AdOrder order, List<AdOrderItemStar> items, AdOrderPricingSnapshot snapshot) {
        if (items.isEmpty()) {
            return BigDecimal.ZERO;
        }
        if (snapshot == null) {
            return AdCalcUtils.round2(items.stream().map(i -> safe(i.getSalePrice())).reduce(BigDecimal.ZERO, BigDecimal::add));
        }
        boolean product = order.getTargetType() != null && order.getTargetType() == 2;
        Map<Integer, Map<String, Object>> slotDiscountByRegion = AdCalcUtils.parseSlotDiscounts(snapshot.slotDiscounts());
        Map<String, Set<String>> coveredByKey = new LinkedHashMap<>();
        for (AdOrderItemStar item : items) {
            String coverKey = (product ? itemProductId(item, order) + "|" : "") + item.getBizDate() + "|" + item.getRegion();
            coveredByKey.computeIfAbsent(coverKey, k -> new HashSet<>()).add(item.getMealSlot());
        }
        BigDecimal slotDiscounted = BigDecimal.ZERO;
        for (AdOrderItemStar item : items) {
            String coverKey = (product ? itemProductId(item, order) + "|" : "") + item.getBizDate() + "|" + item.getRegion();
            Set<String> covered = coveredByKey.get(coverKey);
            boolean fullDayCovered = (covered != null && covered.containsAll(AdSalesStarServiceImpl.MEAL_SLOTS))
                    || "fullDay".equals(item.getMealSlot());
            BigDecimal factor = AdCalcUtils.slotDiscountFactor(
                    slotDiscountByRegion.get(item.getRegion()), item.getMealSlot(), fullDayCovered);
            slotDiscounted = slotDiscounted.add(AdCalcUtils.round2(
                    safe(item.getOriginalPrice()).multiply(factor).divide(BigDecimal.valueOf(100), RoundingMode.HALF_UP)));
        }
        BigDecimal percent = AdCalcUtils.matchDiscountTier(snapshot.discountTiers(), "minSlots", items.size());
        return AdCalcUtils.round2(slotDiscounted.multiply(percent).divide(BigDecimal.valueOf(100), RoundingMode.HALF_UP));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AdOrderDetailVO cancel(String orderNo) {
        // 悲观锁: SELECT ... FOR UPDATE 防止并发取消
        AdOrder order = orderMapper.selectOne(
                new LambdaQueryWrapper<AdOrder>()
                        .eq(AdOrder::getOrderNo, orderNo)
                        .last("FOR UPDATE"));
        if (order == null) {
            throw new BusinessException("訂單不存在");
        }
        if (order.getStatus() == null || order.getStatus() > 2) {
            throw new BusinessException("當前訂單狀態不可取消");
        }

        // 新店广告取消: 标记明细 deliveryStatus=3，无推广金回补
        if (isNewStore(order)) {
            List<AdOrderItemNewStore> items = newStoreItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemNewStore>()
                            .eq(AdOrderItemNewStore::getOrderId, order.getId())
                            .in(AdOrderItemNewStore::getDeliveryStatus, 1, 2));
            if (items.isEmpty()) {
                throw new BusinessException("訂單沒有可取消的明細");
            }
            for (AdOrderItemNewStore item : items) {
                item.setDeliveryStatus(3);
                newStoreItemMapper.updateById(item);
            }
            order.setStatus(5); // 已取消
            order.setUpdatedBy(operatorResolver.currentOperatorName());
            orderMapper.updateById(order);
            return detail(orderNo);
        }

        // 取消扣费梯度配置（读成交快照，不跟当前定价变）
        String cancelFeeTiersJson = resolveRefundConfig(order).cancelFeeTiersJson();

        FinAccount account = accountService.find(order.getGroupCode(), order.getBrand());
        if (account == null) {
            throw new BusinessException("推廣金賬戶不存在，無法取消");
        }

        // 按取消扣费梯度逐格计算应退金额
        LocalDate today = LocalDate.now();
        BigDecimal refundTotal = BigDecimal.ZERO;
        if (isRevive(order)) {
            List<AdOrderItemRevive> items = reviveItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemRevive>()
                            .eq(AdOrderItemRevive::getOrderId, order.getId())
                            .in(AdOrderItemRevive::getDeliveryStatus, 1, 2));
            if (items.isEmpty()) throw new BusinessException("訂單沒有可取消的明細");
            for (AdOrderItemRevive item : items) {
                BigDecimal refundPrice = calcRefundPrice(item.getSalePrice(), cancelFeeTiersJson, today, item.getBizDate());
                item.setRefundPrice(refundPrice);
                item.setDeliveryStatus(3);
                reviveItemMapper.updateById(item);
                cellQuotaService.releaseCell(AdCellQuotaService.MODULE_REVIVE, item.getBizDate(), item.getRegion(), "");
                refundTotal = refundTotal.add(refundPrice);
            }
        } else if (isHot(order)) {
            List<AdOrderItemHot> items = hotItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemHot>()
                            .eq(AdOrderItemHot::getOrderId, order.getId())
                            .in(AdOrderItemHot::getDeliveryStatus, 1, 2));
            if (items.isEmpty()) throw new BusinessException("訂單沒有可取消的明細");
            for (AdOrderItemHot item : items) {
                BigDecimal refundPrice = calcRefundPrice(item.getSalePrice(), cancelFeeTiersJson, today, item.getBizDate());
                item.setRefundPrice(refundPrice);
                item.setDeliveryStatus(3);
                hotItemMapper.updateById(item);
                refundTotal = refundTotal.add(refundPrice);
            }
        } else if (isSignboard(order)) {
            List<AdOrderItemSignboard> items = signboardItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemSignboard>()
                            .eq(AdOrderItemSignboard::getOrderId, order.getId())
                            .in(AdOrderItemSignboard::getDeliveryStatus, 1, 2));
            if (items.isEmpty()) throw new BusinessException("訂單沒有可取消的明細");
            for (AdOrderItemSignboard item : items) {
                BigDecimal refundPrice = calcRefundPrice(item.getSalePrice(), cancelFeeTiersJson, today, item.getBizDate());
                item.setRefundPrice(refundPrice);
                item.setDeliveryStatus(3);
                signboardItemMapper.updateById(item);
                refundTotal = refundTotal.add(refundPrice);
            }
        } else if (isTraffic(order)) {
            // 投流广告取消: 与退款同公式（剩余未消耗曝光折算）
            List<AdOrderItemTraffic> items = trafficItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemTraffic>()
                            .eq(AdOrderItemTraffic::getOrderId, order.getId())
                            .in(AdOrderItemTraffic::getDeliveryStatus, 1, 2));
            if (items.isEmpty()) throw new BusinessException("訂單沒有可取消的明細");
            for (AdOrderItemTraffic item : items) {
                BigDecimal refundPrice = calcTrafficRefundPrice(item);
                item.setRefundPrice(refundPrice);
                item.setDeliveryStatus(3);
                trafficItemMapper.updateById(item);
                refundTotal = refundTotal.add(refundPrice);
            }
        } else if (isTimeSlot(order)) {
            // 時段推薦取消：逐格按取消扣費梯度退實付分攤價；無 cellQuota 占用
            List<AdOrderItemTimeSlot> tsItems = timeSlotItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemTimeSlot>()
                            .eq(AdOrderItemTimeSlot::getOrderId, order.getId())
                            .in(AdOrderItemTimeSlot::getDeliveryStatus, 1, 2));
            if (tsItems.isEmpty()) throw new BusinessException("訂單沒有可取消的明細");
            for (AdOrderItemTimeSlot item : tsItems) {
                BigDecimal refundPrice = calcRefundPrice(item.getSalePrice(), cancelFeeTiersJson, today, item.getBizDate());
                item.setRefundPrice(refundPrice);
                item.setDeliveryStatus(3);
                timeSlotItemMapper.updateById(item);
                refundTotal = refundTotal.add(refundPrice);
            }
        } else {
            List<AdOrderItemStar> items = itemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemStar>()
                            .eq(AdOrderItemStar::getOrderId, order.getId())
                            .in(AdOrderItemStar::getDeliveryStatus, 1, 2));
            if (items.isEmpty()) throw new BusinessException("訂單沒有可取消的明細");
            for (AdOrderItemStar item : items) {
                BigDecimal refundPrice = calcRefundPrice(item.getSalePrice(), cancelFeeTiersJson, today, item.getBizDate());
                item.setRefundPrice(refundPrice);
                item.setDeliveryStatus(3);
                itemMapper.updateById(item);
                cellQuotaService.releaseCell(AdCellQuotaService.MODULE_STAR, item.getBizDate(), item.getRegion(), item.getMealSlot());
                refundTotal = refundTotal.add(refundPrice);
            }
        }

        BigDecimal maxRefundable = safe(order.getActualAmount()).subtract(safe(order.getRefundAmount()));
        if (refundTotal.compareTo(maxRefundable) > 0) refundTotal = maxRefundable;
        if (refundTotal.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessException("可退款金額為 0，無法取消");
        }

        LocalDateTime now = LocalDateTime.now();
        String changeType = AdAlgoTypeNames.of(order.getAlgoType());
        String finChannel = order.getChannel() != null && order.getChannel() == 4 ? "團購" : "外賣";
        finWriteChainService.writeAdRefund(
                order.getGroupCode(), order.getGroupName(), order.getBrand(), order.getCurrencyCode(), order.getBillingTerritoryCode(),
                order.getStoreCode(), order.getStoreName(), finChannel,
                refundTotal, changeType, order.getBdEmpId(),
                changeType + "廣告取消 訂單" + order.getOrderNo(), order.getOrderNo(), now);

        order.setRefundAmount(AdCalcUtils.round2(safe(order.getRefundAmount()).add(refundTotal)));
        order.setStatus(5); // 已取消
        order.setUpdatedBy(operatorResolver.currentOperatorName());
        orderMapper.updateById(order);
        return detail(orderNo);
    }

    /* ==================== 订单状态动态计算 ==================== */

    /**
     * 根据当前时间和订单明细动态计算订单真实状态。
     * <p>
     * 规则:
     * - 终态(已退款/已取消)直接返回;
     * - 无敌星星(按时段): 最早时段开始时间到达 → 推广中; 最晚时段结束时间已过 → 已推广;
     * - 按天(盘活复苏/新店广告/人气商家): 首日00:00到达 → 推广中; 末日结束 → 已推广。
     */
    private Integer computeEffectiveStatus(AdOrderVO vo) {
        Integer status = vo.getStatus();
        if (status == null) return 1;
        // 终态: 已退款(4) / 已取消(5) 直接返回
        if (status >= 4) return status;

        LocalDate today = LocalDate.now();
        LocalDateTime now = LocalDateTime.now();

        if (isStarType(vo.getAlgoType())) {
            // 无敌星星: 按时段判定
            List<AdOrderItemStar> items = itemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemStar>()
                            .eq(AdOrderItemStar::getOrderId, vo.getId()));
            return computeStarEffectiveStatus(items, today, now, status);
        } else if (isReviveType(vo.getAlgoType())) {
            List<AdOrderItemRevive> items = reviveItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemRevive>()
                            .eq(AdOrderItemRevive::getOrderId, vo.getId()));
            return computeDayBasedEffectiveStatus(items.stream().map(AdOrderItemRevive::getBizDate).toList(), today, status);
        } else if (isNewStoreType(vo.getAlgoType())) {
            List<AdOrderItemNewStore> items = newStoreItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemNewStore>()
                            .eq(AdOrderItemNewStore::getOrderId, vo.getId()));
            return computeDayBasedEffectiveStatus(items.stream().map(AdOrderItemNewStore::getBizDate).toList(), today, status);
        } else if (isHotType(vo.getAlgoType())) {
            List<AdOrderItemHot> items = hotItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemHot>()
                            .eq(AdOrderItemHot::getOrderId, vo.getId()));
            return computeDayBasedEffectiveStatus(items.stream().map(AdOrderItemHot::getBizDate).toList(), today, status);
        } else if (isSignboardType(vo.getAlgoType())) {
            List<AdOrderItemSignboard> items = signboardItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemSignboard>()
                            .eq(AdOrderItemSignboard::getOrderId, vo.getId()));
            return computeDayBasedEffectiveStatus(items.stream().map(AdOrderItemSignboard::getBizDate).toList(), today, status);
        } else if (isTimeSlotType(vo.getAlgoType())) {
            // 時段推薦: 按投放日期集合判定（起投日當天/之前 → 推廣中，全部過期 → 已推廣）
            List<AdOrderItemTimeSlot> items = timeSlotItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemTimeSlot>()
                            .eq(AdOrderItemTimeSlot::getOrderId, vo.getId()));
            return computeDayBasedEffectiveStatus(items.stream().map(AdOrderItemTimeSlot::getBizDate).toList(), today, status);
        } else if (isTrafficType(vo.getAlgoType())) {
            // 投流广告: 未到起投日 → 待推广；起投后仍有投放中明细 → 推广中，否则 → 已推广（曝光消耗完毕或已退款）
            List<AdOrderItemTraffic> trafficItems = trafficItemMapper.selectList(
                    new LambdaQueryWrapper<AdOrderItemTraffic>().eq(AdOrderItemTraffic::getOrderId, vo.getId()));
            return computeTrafficEffectiveStatus(trafficItems, LocalDateTime.now(java.time.ZoneId.of("Asia/Macau")));
        }
        return status;
    }

    /** 精确时刻优先于日期；到时动态生效，不需要任务改状态，也不提前消耗曝光。 */
    private static int computeTrafficEffectiveStatus(List<AdOrderItemTraffic> items, LocalDateTime now) {
        boolean pending = false;
        for (AdOrderItemTraffic item : items) {
            if (!Integer.valueOf(1).equals(item.getDeliveryStatus())) continue;
            if (trafficNotStarted(item, now)) pending = true;
            else return 2;
        }
        return pending ? 1 : 3;
    }

    private static boolean trafficNotStarted(AdOrderItemTraffic item, LocalDateTime now) {
        return item.getStartAt() != null ? now.isBefore(item.getStartAt())
                : item.getStartDate() != null && now.toLocalDate().isBefore(item.getStartDate());
    }

    /**
     * 无敌星星(按时段)订单状态计算:
     * - 当前时间 < 最早时段开始时间 → 待推广(1)
     * - 当前时间 > 最晚时段结束时间 → 已推广(3)
     * - 否则 → 推广中(2)
     * <p>时段时间窗读规则中心》时段配置（sys_config），与前端订单详情的逐格判定同口径；
     * 之前这里硬编码整点小时，运营改时段后会造成购买页显示与订单状态各算一套。
     */
    private int computeStarEffectiveStatus(List<AdOrderItemStar> items, LocalDate today, LocalDateTime now, int currentStatus) {
        if (items.isEmpty()) return currentStatus;

        // 找最早的推广开始时间和最晚的推广结束时间（分钟口径，支持 06:30 这类非整点配置）
        LocalDate minDate = items.stream().map(AdOrderItemStar::getBizDate).min(LocalDate::compareTo).orElse(null);
        LocalDate maxDate = items.stream().map(AdOrderItemStar::getBizDate).max(LocalDate::compareTo).orElse(null);
        if (minDate == null || maxDate == null) return currentStatus;

        // 最早日期上的最早时段
        int earliestStart = items.stream()
                .filter(i -> i.getBizDate().equals(minDate))
                .mapToInt(i -> slotRange(i.getMealSlot())[0])
                .min().orElse(6 * 60);
        // 最晚日期上的最晚时段
        int latestEnd = items.stream()
                .filter(i -> i.getBizDate().equals(maxDate))
                .mapToInt(i -> slotRange(i.getMealSlot())[1])
                .max().orElse(24 * 60);

        LocalDateTime promoStart = minDate.atStartOfDay().plusMinutes(earliestStart);
        LocalDateTime promoEnd = maxDate.atStartOfDay().plusMinutes(latestEnd);

        if (now.isBefore(promoStart)) return 1; // 待推广
        if (now.isAfter(promoEnd)) return 3;    // 已推广
        return 2;                                // 推广中
    }

    /** 餐段时间窗（规则中心优先）；识别不了的时段（如存量 fullDay 格）按全天处理 */
    private int[] slotRange(String slotKey) {
        int[] range = MealSlotWindow.resolve(sysConfigService::getConfigValueCached, slotKey);
        return range != null ? range : new int[]{0, 24 * 60};
    }

    /**
     * 按天订单(盘活复苏/新店广告/人气商家)状态计算:
     * - 今天 < 最早日期 → 待推广(1)
     * - 今天 > 最晚日期 → 已推广(3)
     * - 否则 → 推广中(2)
     */
    private static int computeDayBasedEffectiveStatus(List<LocalDate> dates, LocalDate today, int currentStatus) {
        if (dates.isEmpty()) return currentStatus;
        LocalDate minDate = dates.stream().min(LocalDate::compareTo).orElse(null);
        LocalDate maxDate = dates.stream().max(LocalDate::compareTo).orElse(null);
        if (minDate == null || maxDate == null) return currentStatus;

        if (today.isBefore(minDate)) return 1; // 待推广
        if (today.isAfter(maxDate)) return 3;   // 已推广
        return 2;                                // 推广中
    }

    /* ==================== 内部方法 ==================== */

    /**
     * 列表/详情补充展示字段:
     * 1) 商圈/时段由订单明细去重聚合（盘活复苏无时段维度）;
     * 2) 存量订单无算法ID快照时回查算法表填充
     */
    private void fillSummaries(List<AdOrderVO> records) {
        fillSummaries(records, false);
    }

    /**
     * @param withProductSummaries 是否额外装配逐商品摘要（只订单列表需要；详情另有 products）。
     *                             门店绑定不参与详情以外的展示，默认不开，避免列表与详情两套取数成本。
     */
    private void fillSummaries(List<AdOrderVO> records, boolean withProductSummaries) {
        if (records.isEmpty()) {
            return;
        }
        List<Long> starOrderIds = records.stream()
                .filter(r -> !isReviveType(r.getAlgoType()) && !isNewStoreType(r.getAlgoType())
                        && !isHotType(r.getAlgoType()) && !isSignboardType(r.getAlgoType())
                        && !isTrafficType(r.getAlgoType()) && !isTimeSlotType(r.getAlgoType()))
                .map(AdOrderVO::getId).filter(java.util.Objects::nonNull).toList();
        List<Long> reviveOrderIds = records.stream().filter(r -> isReviveType(r.getAlgoType()))
                .map(AdOrderVO::getId).filter(java.util.Objects::nonNull).toList();
        List<Long> newStoreOrderIds = records.stream().filter(r -> isNewStoreType(r.getAlgoType()))
                .map(AdOrderVO::getId).filter(java.util.Objects::nonNull).toList();
        List<Long> hotOrderIds = records.stream().filter(r -> isHotType(r.getAlgoType()))
                .map(AdOrderVO::getId).filter(java.util.Objects::nonNull).toList();
        List<Long> signboardOrderIds = records.stream().filter(r -> isSignboardType(r.getAlgoType()))
                .map(AdOrderVO::getId).filter(java.util.Objects::nonNull).toList();
        List<Long> trafficOrderIds = records.stream().filter(r -> isTrafficType(r.getAlgoType()))
                .map(AdOrderVO::getId).filter(java.util.Objects::nonNull).toList();
        List<Long> timeSlotOrderIds = records.stream().filter(r -> isTimeSlotType(r.getAlgoType()))
                .map(AdOrderVO::getId).filter(java.util.Objects::nonNull).toList();
        Map<Long, List<AdOrderItemStar>> byOrder = starOrderIds.isEmpty() ? Map.of()
                : itemMapper.selectList(new LambdaQueryWrapper<AdOrderItemStar>()
                        .in(AdOrderItemStar::getOrderId, starOrderIds))
                .stream().collect(Collectors.groupingBy(AdOrderItemStar::getOrderId));
        // 商品订单的逐商品快照（订单ID -> 商品编码/名称，按明细出现顺序去重）
        Map<Long, Map<String, String>> productSnapshots = new LinkedHashMap<>();
        Map<Long, List<AdOrderItemRevive>> reviveByOrder = reviveOrderIds.isEmpty() ? Map.of()
                : reviveItemMapper.selectList(new LambdaQueryWrapper<AdOrderItemRevive>()
                        .in(AdOrderItemRevive::getOrderId, reviveOrderIds))
                .stream().collect(Collectors.groupingBy(AdOrderItemRevive::getOrderId));
        Map<Long, List<AdOrderItemNewStore>> newStoreByOrder = newStoreOrderIds.isEmpty() ? Map.of()
                : newStoreItemMapper.selectList(new LambdaQueryWrapper<AdOrderItemNewStore>()
                        .in(AdOrderItemNewStore::getOrderId, newStoreOrderIds))
                .stream().collect(Collectors.groupingBy(AdOrderItemNewStore::getOrderId));
        Map<Long, List<AdOrderItemHot>> hotByOrder = hotOrderIds.isEmpty() ? Map.of()
                : hotItemMapper.selectList(new LambdaQueryWrapper<AdOrderItemHot>()
                        .in(AdOrderItemHot::getOrderId, hotOrderIds))
                .stream().collect(Collectors.groupingBy(AdOrderItemHot::getOrderId));
        Map<Long, List<AdOrderItemSignboard>> signboardByOrder = signboardOrderIds.isEmpty() ? Map.of()
                : signboardItemMapper.selectList(new LambdaQueryWrapper<AdOrderItemSignboard>()
                        .in(AdOrderItemSignboard::getOrderId, signboardOrderIds))
                .stream().collect(Collectors.groupingBy(AdOrderItemSignboard::getOrderId));
        Map<Long, List<AdOrderItemTraffic>> trafficByOrder = trafficOrderIds.isEmpty() ? Map.of()
                : trafficItemMapper.selectList(new LambdaQueryWrapper<AdOrderItemTraffic>()
                        .in(AdOrderItemTraffic::getOrderId, trafficOrderIds))
                .stream().collect(Collectors.groupingBy(AdOrderItemTraffic::getOrderId));
        Map<Long, List<AdOrderItemTimeSlot>> timeSlotByOrder = timeSlotOrderIds.isEmpty() ? Map.of()
                : timeSlotItemMapper.selectList(new LambdaQueryWrapper<AdOrderItemTimeSlot>()
                        .in(AdOrderItemTimeSlot::getOrderId, timeSlotOrderIds))
                .stream().collect(Collectors.groupingBy(AdOrderItemTimeSlot::getOrderId));
        // 人气商家：构建 skinName → tier 映射（从定价配置表查皮肤等级）
        Map<String, String> skinTierMap = hotOrderIds.isEmpty() ? Map.of()
                : hotSkinMapper.selectList(new LambdaQueryWrapper<AdPricingHotSkin>().isNotNull(AdPricingHotSkin::getTier))
                .stream().collect(Collectors.toMap(
                        AdPricingHotSkin::getSkinName, AdPricingHotSkin::getTier,
                        (a, b) -> a));
        for (AdOrderVO vo : records) {
            if (isNewStoreType(vo.getAlgoType())) {
                List<AdOrderItemNewStore> items = newStoreByOrder.getOrDefault(vo.getId(), List.of());
                // 新店广告无明细商圈 → 回查门店绑定的所在区域
                vo.setMealSlots(new ArrayList<>()); // 新店广告无餐段
                vo.setPurchaseDays(items.stream().map(AdOrderItemNewStore::getBizDate)
                        .filter(java.util.Objects::nonNull).distinct().sorted()
                        .map(Object::toString).toList());
                continue;
            }
            if (isReviveType(vo.getAlgoType())) {
                List<AdOrderItemRevive> items = reviveByOrder.getOrDefault(vo.getId(), List.of());
                vo.setRegions(items.stream().map(AdOrderItemRevive::getRegion)
                        .filter(java.util.Objects::nonNull).distinct().sorted().toList());
                vo.setMealSlots(new ArrayList<>()); // 盘活复苏按天售卖，无时段维度
                // 购买日期列表：明细 biz_date 去重排序，供列表「推广天数」面板展示
                vo.setPurchaseDays(items.stream().map(AdOrderItemRevive::getBizDate)
                        .filter(java.util.Objects::nonNull).distinct().sorted()
                        .map(Object::toString).toList());
                continue;
            }
            if (isHotType(vo.getAlgoType())) {
                List<AdOrderItemHot> items = hotByOrder.getOrDefault(vo.getId(), List.of());
                vo.setRegions(new ArrayList<>());   // 人气商家无商圈
                vo.setMealSlots(new ArrayList<>()); // 人气商家无餐段
                // 购买日期/皮肤列表：明细去重排序，供列表展示
                vo.setPurchaseDays(items.stream().map(AdOrderItemHot::getBizDate)
                        .filter(java.util.Objects::nonNull).distinct().sorted()
                        .map(Object::toString).toList());
                List<String> skinNames = items.stream().map(AdOrderItemHot::getSkinName)
                        .filter(java.util.Objects::nonNull).distinct().sorted().toList();
                vo.setSkinNames(skinNames);
                // 皮肤等级：根据 skinName 查定价配置的 tier
                vo.setSkinTiers(skinNames.stream()
                        .map(skinTierMap::get)
                        .filter(java.util.Objects::nonNull)
                        .distinct().sorted().toList());
                continue;
            }
            if (isSignboardType(vo.getAlgoType())) {
                List<AdOrderItemSignboard> items = signboardByOrder.getOrDefault(vo.getId(), List.of());
                vo.setRegions(new ArrayList<>());   // 金字招牌无明细商圈，后续从门店回填
                vo.setMealSlots(new ArrayList<>()); // 金字招牌无餐段
                // 购买日期列表：明细去重排序
                vo.setPurchaseDays(items.stream().map(AdOrderItemSignboard::getBizDate)
                        .filter(java.util.Objects::nonNull).distinct().sorted()
                        .map(Object::toString).toList());
                // 标签类型列表：明细去重排序
                vo.setSkinNames(items.stream().map(AdOrderItemSignboard::getLabelType)
                        .filter(java.util.Objects::nonNull).distinct().sorted().toList());
                // 按标签+场景分组日期：供列表页展示「标签(场景) + 日期」
                Map<String, List<String>> labelDateMap = new LinkedHashMap<>();
                items.stream()
                        .filter(i -> i.getLabelType() != null && i.getBizDate() != null)
                        .sorted(java.util.Comparator.comparing(AdOrderItemSignboard::getBizDate))
                        .forEach(i -> {
                            String key = i.getLabelType() + "|" + (i.getScenario() != null ? i.getScenario() : "");
                            labelDateMap.computeIfAbsent(key, k -> new ArrayList<>())
                                    .add(i.getBizDate().toString());
                        });
                // 去重日期
                List<AdOrderVO.LabelDateGroup> labelDates = new ArrayList<>();
                labelDateMap.forEach((key, dates) -> {
                    String[] parts = key.split("\\|", -1);
                    String label = parts[0];
                    String scenario = parts.length > 1 && !parts[1].isEmpty() ? parts[1] : null;
                    labelDates.add(new AdOrderVO.LabelDateGroup(label, scenario, dates.stream().distinct().sorted().toList()));
                });
                vo.setLabelDates(labelDates);
                continue;
            }
            if (isTrafficType(vo.getAlgoType())) {
                // 投流广告：一单一条流量包明细，回填购买方式/套餐名/曝光/投流时段（业务频道在循环后按定价配置回填）
                List<AdOrderItemTraffic> items = trafficByOrder.getOrDefault(vo.getId(), List.of());
                vo.setRegions(new ArrayList<>());   // 投流广告无商圈
                vo.setMealSlots(new ArrayList<>()); // 投流广告无餐段
                AdOrderItemTraffic first = items.isEmpty() ? null : items.get(0);
                if (first != null) {
                    vo.setTrafficMode(first.getMode());
                    vo.setTrafficPackageName(first.getPackageName());
                    vo.setTrafficImpressions(first.getImpressions() == null ? null : first.getImpressions().longValue());
                    vo.setDeliverySlot(first.getDeliverySlot());
                }
                continue;
            }
            if (isTimeSlotType(vo.getAlgoType())) {
                List<AdOrderItemTimeSlot> items = timeSlotByOrder.getOrDefault(vo.getId(), List.of());
                vo.setRegions(new ArrayList<>());   // 時段推薦無商圈
                // 已選時段名稱（去重，供列表 mealSlots 降級展示）
                vo.setMealSlots(items.stream().map(AdOrderItemTimeSlot::getSlotName)
                        .filter(java.util.Objects::nonNull).distinct().toList());
                // 購買日期列表（去重排序，供列表「推廣天數」面板展示）
                vo.setPurchaseDays(items.stream().map(AdOrderItemTimeSlot::getBizDate)
                        .filter(java.util.Objects::nonNull).distinct().sorted()
                        .map(Object::toString).toList());
                continue;
            }
            List<AdOrderItemStar> items = byOrder.getOrDefault(vo.getId(), List.of());
            if (withProductSummaries && Integer.valueOf(2).equals(vo.getTargetType())) {
                productSnapshots.put(vo.getId(), collectProductSnapshots(items, vo));
            }
            vo.setRegions(items.stream().map(AdOrderItemStar::getRegion)
                    .filter(java.util.Objects::nonNull).distinct().sorted().toList());
            List<String> slots = new ArrayList<>();
            for (String slot : AdSalesStarServiceImpl.MEAL_SLOTS) {
                if (items.stream().anyMatch(i -> slot.equals(i.getMealSlot()))) {
                    slots.add(slot);
                }
            }
            vo.setMealSlots(slots);
            // 按(商圈,日期)分组时段：供列表页展示每个商圈每个日期对应的购买时段
            Map<String, List<String>> regionDateSlotMap = new LinkedHashMap<>();
            items.stream()
                    .filter(i -> i.getBizDate() != null && i.getMealSlot() != null && i.getRegion() != null)
                    .sorted(java.util.Comparator.comparing(AdOrderItemStar::getRegion)
                            .thenComparing(AdOrderItemStar::getBizDate)
                            .thenComparing(i -> AdSalesStarServiceImpl.MEAL_SLOTS.indexOf(i.getMealSlot())))
                    .forEach(i -> {
                        String key = i.getRegion() + "|" + i.getBizDate().toString();
                        regionDateSlotMap.computeIfAbsent(key, k -> new ArrayList<>()).add(i.getMealSlot());
                    });
            List<AdOrderVO.DateSlotGroup> dateSlots = new ArrayList<>();
            regionDateSlotMap.forEach((key, slotList) -> {
                String[] parts = key.split("\\|");
                dateSlots.add(new AdOrderVO.DateSlotGroup(Integer.parseInt(parts[0]), parts[1], slotList));
            });
            vo.setDateSlots(dateSlots);
        }
        // 逐商品摘要：整页商品编码汇总后一次批量查门店，禁止逐单回查（列表一页就把绑定表打穿）
        if (!productSnapshots.isEmpty()) {
            List<String> allProductCodes = productSnapshots.values().stream()
                    .flatMap(codes -> codes.keySet().stream()).distinct().toList();
            Map<String, List<GroupbuyProductVO.StoreRef>> storesByCode =
                    groupbuyCatalogService.storesByProductCodes(allProductCodes);
            for (AdOrderVO vo : records) {
                Map<String, String> codes = productSnapshots.get(vo.getId());
                if (codes == null || codes.isEmpty()) {
                    continue;
                }
                List<AdOrderVO.ProductSummary> summaries = new ArrayList<>();
                codes.forEach((code, name) -> {
                    AdOrderVO.ProductSummary summary = new AdOrderVO.ProductSummary();
                    summary.setProductId(code);
                    summary.setProductName(name);
                    // 目录已查不到（商品被删）→ null=範圍不可用；查到但无绑定→空列表=未配置
                    summary.setStores(storesByCode.get(code));
                    summaries.add(summary);
                });
                vo.setProductSummaries(summaries);
            }
        }
        // 投流广告订单: algoId 指向定价配置表，从 biz_ad_pricing_traffic 回填业务频道（前端退款公式按频道取手续费配置）
        List<Long> trafficPricingIds = records.stream()
                .filter(r -> isTrafficType(r.getAlgoType()) && r.getAlgoId() != null)
                .map(AdOrderVO::getAlgoId).distinct().toList();
        if (!trafficPricingIds.isEmpty()) {
            Map<Long, Integer> bizChannelMap = trafficPricingMapper.selectBatchIds(trafficPricingIds)
                    .stream().filter(p -> p.getBizChannel() != null)
                    .collect(Collectors.toMap(AdPricingTraffic::getId, AdPricingTraffic::getBizChannel, (a, b) -> a));
            records.stream()
                    .filter(r -> isTrafficType(r.getAlgoType()) && r.getAlgoId() != null)
                    .forEach(r -> r.setBizChannel(bizChannelMap.get(r.getAlgoId())));
        }
        // 新店广告 + 金字招牌：从门店绑定区域回填商圈
        List<String> newStoreCodes = records.stream()
                .filter(r -> (isNewStoreType(r.getAlgoType()) || isSignboardType(r.getAlgoType())) && StringUtils.hasText(r.getStoreCode()))
                .map(AdOrderVO::getStoreCode).distinct().toList();
        if (!newStoreCodes.isEmpty()) {
            Map<String, Integer> storeRegionMap = storeMapper.selectList(
                    new LambdaQueryWrapper<BizStore>()
                            .in(BizStore::getStoreCode, newStoreCodes)
                            .select(BizStore::getStoreCode, BizStore::getRegion))
                    .stream()
                    .filter(s -> s.getRegion() != null)
                    .collect(Collectors.toMap(BizStore::getStoreCode, BizStore::getRegion, (a, b) -> a));
            records.stream()
                    .filter(r -> (isNewStoreType(r.getAlgoType()) || isSignboardType(r.getAlgoType())) && StringUtils.hasText(r.getStoreCode()))
                    .forEach(vo -> {
                        Integer region = storeRegionMap.get(vo.getStoreCode());
                        vo.setRegions(region != null ? List.of(region) : new ArrayList<>());
                    });
        }
        // 所有订单类型：从门店地址回填 storeAddress（门店自身地址，与购买商圈区分）
        List<String> allStoreCodes = records.stream()
                .filter(r -> StringUtils.hasText(r.getStoreCode()))
                .map(AdOrderVO::getStoreCode).distinct().toList();
        if (!allStoreCodes.isEmpty()) {
            Map<String, String> allStoreAddressMap = storeMapper.selectList(
                    new LambdaQueryWrapper<BizStore>()
                            .in(BizStore::getStoreCode, allStoreCodes)
                            .select(BizStore::getStoreCode, BizStore::getAddress))
                    .stream()
                    .filter(s -> StringUtils.hasText(s.getAddress()))
                    .collect(Collectors.toMap(BizStore::getStoreCode, BizStore::getAddress, (a, b) -> a));
            records.forEach(vo -> {
                if (StringUtils.hasText(vo.getStoreCode())) {
                    vo.setStoreAddress(allStoreAddressMap.get(vo.getStoreCode()));
                }
            });
        }
        // 存量订单无 algo_code 快照 → 回查算法表补齐
        // 人气商家(5)/金字招牌(13)/投流(15) 的 algo_id 存的是定价配置ID，与算法表主键空间重叠，
        // 必须排除，否则会拿到无关算法的编号（下方各自按定价表回填）
        List<Long> missingAlgoIds = records.stream()
                .filter(r -> !StringUtils.hasText(r.getAlgoCode()) && r.getAlgoId() != null && !storesPricingId(r.getAlgoType()))
                .map(AdOrderVO::getAlgoId).distinct().toList();
        if (!missingAlgoIds.isEmpty()) {
            Map<Long, String> codeMap = algorithmMapper.selectList(
                    new LambdaQueryWrapper<AdAlgorithm>().in(AdAlgorithm::getId, missingAlgoIds))
                    .stream().filter(a -> StringUtils.hasText(a.getAlgoCode()))
                    .collect(Collectors.toMap(AdAlgorithm::getId, AdAlgorithm::getAlgoCode, (a, b) -> a));
            records.forEach(r -> {
                if (!StringUtils.hasText(r.getAlgoCode()) && r.getAlgoId() != null) {
                    r.setAlgoCode(codeMap.get(r.getAlgoId()));
                }
            });
        }
        // 人气商家订单(algoType=5): algoId指向定价配置表，从biz_ad_pricing_hot回填pricingNo
        List<Long> hotMissingIds = records.stream()
                .filter(r -> !StringUtils.hasText(r.getAlgoCode()) && r.getAlgoId() != null && r.getAlgoType() != null && r.getAlgoType() == 5)
                .map(AdOrderVO::getAlgoId).distinct().toList();
        if (!hotMissingIds.isEmpty()) {
            Map<Long, String> hotCodeMap = hotPricingMapper.selectBatchIds(hotMissingIds)
                    .stream().filter(a -> StringUtils.hasText(a.getPricingNo()))
                    .collect(Collectors.toMap(AdPricingHot::getId, AdPricingHot::getPricingNo, (a, b) -> a));
            records.forEach(r -> {
                if (!StringUtils.hasText(r.getAlgoCode()) && r.getAlgoId() != null && r.getAlgoType() != null && r.getAlgoType() == 5) {
                    r.setAlgoCode(hotCodeMap.get(r.getAlgoId()));
                }
            });
        }
        // 金字招牌订单(algoType=13): algoId指向定价配置表，从 biz_ad_pricing_signboard 回填pricingNo
        List<Long> signMissingIds = records.stream()
                .filter(r -> !StringUtils.hasText(r.getAlgoCode()) && r.getAlgoId() != null && isSignboardType(r.getAlgoType()))
                .map(AdOrderVO::getAlgoId).distinct().toList();
        if (!signMissingIds.isEmpty()) {
            Map<Long, String> signCodeMap = signboardPricingMapper.selectBatchIds(signMissingIds)
                    .stream().filter(p -> StringUtils.hasText(p.getPricingNo()))
                    .collect(Collectors.toMap(AdPricingSignboard::getId, AdPricingSignboard::getPricingNo, (a, b) -> a));
            records.forEach(r -> {
                if (!StringUtils.hasText(r.getAlgoCode()) && r.getAlgoId() != null && isSignboardType(r.getAlgoType())) {
                    r.setAlgoCode(signCodeMap.get(r.getAlgoId()));
                }
            });
        }
    }

    /**
     * 订单行内的商品编码→名称快照（按明细主键顺序去重，避免取数顺序影响列表展示）。
     * <p>多商品订单主表商品列为空，只能从明细行取归属；存量/单商品订单明细行没有商品列，
     * 回退主表快照。已退款明细仍属本单购买内容，不按投放状态剔除。
     */
    private static Map<String, String> collectProductSnapshots(List<AdOrderItemStar> items, AdOrderVO vo) {
        Map<String, String> snapshots = new LinkedHashMap<>();
        items.stream()
                .filter(item -> StringUtils.hasText(item.getProductId()))
                .sorted(Comparator.comparing(AdOrderItemStar::getId,
                        Comparator.nullsLast(Comparator.naturalOrder())))
                .forEach(item -> snapshots.putIfAbsent(item.getProductId(), item.getProductName()));
        if (StringUtils.hasText(vo.getProductId())) {
            snapshots.putIfAbsent(vo.getProductId(), vo.getProductName());
        }
        return snapshots;
    }

    /** 该算法类型的订单 algo_id 存的是定价配置ID（而非算法表主键）：人气商家/金字招牌/投流广告/时段推荐 */
    private static boolean storesPricingId(Integer algoType) {
        return algoType != null && (algoType == 5 || algoType == 13 || algoType == 15 || algoType == 16);
    }

    private AdOrder require(String orderNo) {
        AdOrder order = orderMapper.selectOne(
                new LambdaQueryWrapper<AdOrder>()
                        .eq(AdOrder::getOrderNo, orderNo)
                        .last("LIMIT 1"));
        if (order == null) {
            throw new BusinessException("訂單不存在");
        }
        return order;
    }

    /**
     * 订单归属校验（与列表口径一致）：集团 + 门店。
     * <p>避免凭 orderNo 读取他人订单（IDOR）。store_code 为空的团购商品单无法定位门店，
     * 由集团级收敛兜底；超管不限制。
     */
    private void assertOrderInScope(AdOrder order) {
        Set<String> groups = dataScopeService.resolveAuthorizedGroupCodes();
        if (groups != null && !groups.contains(order.getGroupCode())) {
            throw new BusinessException(403, "無權操作其它集團的訂單");
        }
        List<Long> storeIds = dataScopeService.resolveAuthorizedStoreIds();
        if (storeIds == null) {
            return;
        }
        String storeCode = order.getStoreCode();
        if (storeCode == null || storeCode.isBlank()) {
            return;
        }
        List<String> codes = storeMapper.selectList(
                        new LambdaQueryWrapper<BizStore>().in(BizStore::getId, storeIds))
                .stream().map(BizStore::getStoreCode).filter(java.util.Objects::nonNull).toList();
        if (!codes.contains(storeCode)) {
            throw new BusinessException(403, "無權操作非本帳號授權門店的訂單");
        }
    }

    /** 盘活复苏订单（algo_type=3） */
    private static boolean isRevive(AdOrder order) {
        return isReviveType(order.getAlgoType());
    }

    private static boolean isReviveType(Integer algoType) {
        return algoType != null && algoType == 3;
    }

    /** 新店广告订单（algo_type=2） */
    private static boolean isNewStore(AdOrder order) {
        return isNewStoreType(order.getAlgoType());
    }

    private static boolean isNewStoreType(Integer algoType) {
        return algoType != null && algoType == 2;
    }

    /** 人气商家订单（algo_type=5） */
    private static boolean isHot(AdOrder order) {
        return isHotType(order.getAlgoType());
    }

    private static boolean isHotType(Integer algoType) {
        return algoType != null && algoType == 5;
    }

    /** 金字招牌订单（algo_type=13） */
    private static boolean isSignboard(AdOrder order) {
        return isSignboardType(order.getAlgoType());
    }

    private static boolean isSignboardType(Integer algoType) {
        return algoType != null && algoType == 13;
    }

    /** 投流广告订单（algo_type=15） */
    private static boolean isTraffic(AdOrder order) {
        return isTrafficType(order.getAlgoType());
    }

    private static boolean isTrafficType(Integer algoType) {
        return algoType != null && algoType == 15;
    }

    /** 時段推薦訂單（algo_type=16） */
    private static boolean isTimeSlot(AdOrder order) {
        return isTimeSlotType(order.getAlgoType());
    }

    private static boolean isTimeSlotType(Integer algoType) {
        return algoType != null && algoType == 16;
    }

    /** 无敌星星订单（algo_type=1） */
    private static boolean isStarType(Integer algoType) {
        return algoType != null && algoType == 1;
    }

    /**
     * 解析退款配置：只读订单成交定价快照，<b>不</b>回查当前定价配置。
     * <p>扣费梯度与折扣档位是可变的配置，跟着它走会让“管理员改一次定价”连带改写所有历史订单的
     * 应退金额；定价被逻辑删除后更会查不到梯度，{@code matchCancelFeeRate} 按 0 手续费全额退。
     * 快照缺失、不可解析或标为待核验的订单一律拒绝自动资金处理，宁可转人工也不按默认值退钱。
     */
    private RefundConfig resolveRefundConfig(AdOrder order) {
        AdOrderPricingSnapshot snapshot = requireSnapshot(order);
        // 主表 refundEnabled 列是成交时写入的快速判断位；为空（存量回填前旧单）时以快照为准
        Integer refundEnabled = order.getRefundEnabled() != null ? order.getRefundEnabled() : snapshot.refundEnabled();
        return new RefundConfig(refundEnabled, snapshot.cancelFeeTiers());
    }

    /**
     * 取订单成交定价快照。待核验标记、空快照、非法 JSON、缺必需键或快照版本高于当前
     * 可读版本，均拒绝自动退款/取消并提示人工复核。
     */
    private static AdOrderPricingSnapshot requireSnapshot(AdOrder order) {
        if (Integer.valueOf(AdOrderPricingSnapshot.SOURCE_UNVERIFIED).equals(order.getSnapshotSource())) {
            throw new BusinessException("訂單成交快照待人工核驗，請先在訂單詳情複核成交定價後再退款/取消");
        }
        return AdOrderPricingSnapshot.parse(order.getPricingSnapshot())
                .orElseThrow(() -> new BusinessException(
                        "訂單成交定價快照缺失或不可解析，已停止自動退款/取消，請人工核驗成交定價"));
    }

    /** 退款配置快照: refundEnabled 可能为 null（历史订单且无生效计价） */
    private record RefundConfig(Integer refundEnabled, String cancelFeeTiersJson) {
    }

    /** 单格应退金额 = 实付分摊价 × (100 - 扣费比例) / 100，按剩余天数匹配扣费梯度 */
    private static BigDecimal calcRefundPrice(BigDecimal salePrice, String cancelFeeTiersJson,
                                              LocalDate today, LocalDate bizDate) {
        long remainDays = ChronoUnit.DAYS.between(today, bizDate);
        BigDecimal feeRate = matchCancelFeeRate(cancelFeeTiersJson, remainDays);
        return AdCalcUtils.round2(salePrice
                .multiply(BigDecimal.valueOf(100).subtract(feeRate))
                .divide(BigDecimal.valueOf(100), RoundingMode.HALF_UP));
    }

    /**
     * 投流广告应退金额。
     * <p>未起投（预约起投日未到）或尚未消耗任何曝光：平台没有提供任何投放，全额退不收手续费
     * （抖+/巨量/腾讯等投流产品均无「未投放还收手续费」的做法，手续费只对已投放部分收）。
     * <p>已起投：剩余未消耗曝光 × 实际单价 × (100 − 手续费比例) / 100。
     */
    private static AdOrderDetailVO.TrafficRefundPreview trafficRefundPreview(AdOrder order,
            List<AdOrderItemTraffic> items, Integer status) {
        AdOrderDetailVO.TrafficRefundPreview preview = new AdOrderDetailVO.TrafficRefundPreview();
        BigDecimal gross = BigDecimal.ZERO, refund = BigDecimal.ZERO;
        LocalDateTime now = LocalDateTime.now(java.time.ZoneId.of("Asia/Macau"));
        for (AdOrderItemTraffic item : items) {
            long purchased = item.getImpressions() == null ? 0 : item.getImpressions();
            long consumed = item.getConsumedImpressions() == null ? 0 : item.getConsumedImpressions();
            long remaining = Math.max(0, purchased - consumed);
            preview.setPurchased(preview.getPurchased() + purchased);
            preview.setConsumed(preview.getConsumed() + consumed);
            preview.setRemaining(preview.getRemaining() + remaining);
            BigDecimal unit = item.getUnitPrice() == null ? BigDecimal.ZERO : item.getUnitPrice();
            preview.setUnitPrice(unit);
            preview.setFeePercent(trafficNotStarted(item, now) || consumed <= 0 ? 0
                    : (item.getRefundFeePercent() == null ? 0 : item.getRefundFeePercent()));
            if (Integer.valueOf(1).equals(item.getDeliveryStatus()) || Integer.valueOf(2).equals(item.getDeliveryStatus())) {
                gross = gross.add(AdCalcUtils.round2(unit.multiply(BigDecimal.valueOf(remaining))));
                refund = refund.add(calcTrafficRefundPrice(item));
            }
        }
        preview.setGrossRefund(gross); preview.setRefundAmount(refund); preview.setFeeAmount(gross.subtract(refund));
        preview.setAllowRefund(Integer.valueOf(1).equals(order.getRefundEnabled())
                && (Integer.valueOf(1).equals(status) || Integer.valueOf(2).equals(status)));
        return preview;
    }

    private static BigDecimal calcTrafficRefundPrice(AdOrderItemTraffic item) {
        int purchased = item.getImpressions() == null ? 0 : item.getImpressions();
        int consumed = item.getConsumedImpressions() == null ? 0 : item.getConsumedImpressions();
        int remaining = Math.max(0, purchased - consumed);
        BigDecimal unitPrice = item.getUnitPrice() == null ? BigDecimal.ZERO : item.getUnitPrice();
        BigDecimal gross = unitPrice.multiply(BigDecimal.valueOf(remaining));
        boolean notStarted = trafficNotStarted(item, LocalDateTime.now(java.time.ZoneId.of("Asia/Macau")));
        if (notStarted || consumed <= 0) {
            return AdCalcUtils.round2(gross);
        }
        BigDecimal feePercent = item.getRefundFeePercent() == null
                ? BigDecimal.ZERO : BigDecimal.valueOf(item.getRefundFeePercent());
        return AdCalcUtils.round2(gross
                .multiply(BigDecimal.valueOf(100).subtract(feePercent))
                .divide(BigDecimal.valueOf(100), RoundingMode.HALF_UP));
    }

    /**
     * 匹配取消扣费梯度: 按 remainDays 升序取第一个满足「实际剩余天数 <= 梯度天数」的扣费比例
     *
     * @return 扣费比例（0-100）, 无匹配返回 0（全额退）
     */
    private static BigDecimal matchCancelFeeRate(String cancelFeeTiersJson, long remainDays) {
        List<Map<String, Object>> tiers = JsonUtils.parseMapList(cancelFeeTiersJson);
        tiers.sort(Comparator.comparingInt(t -> FinExtras.intOf(t, "remainDays")));
        for (Map<String, Object> tier : tiers) {
            if (remainDays <= FinExtras.intOf(tier, "remainDays")) {
                BigDecimal ratio = FinExtras.decimalOf(tier, "ratio");
                if (ratio != null) {
                    return ratio.min(BigDecimal.valueOf(100)).max(BigDecimal.ZERO);
                }
            }
        }
        return BigDecimal.ZERO;
    }

    private static BigDecimal safe(BigDecimal value) {
        return value == null ? BigDecimal.ZERO : value;
    }
}
