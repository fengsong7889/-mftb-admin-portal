/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.DateTimeFormats;
import com.mftb.admin.dto.DeliveryCatalogDTOs.TagVO;
import com.mftb.admin.dto.DeliveryProductDTOs.ProductQuery;
import com.mftb.admin.dto.DeliveryProductDTOs.ProductRequest;
import com.mftb.admin.dto.DeliveryProductDTOs.ProductVO;
import com.mftb.admin.dto.DeliveryProductDTOs.SpecItem;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.DeliveryCategory;
import com.mftb.admin.entity.DeliveryProduct;
import com.mftb.admin.entity.DeliveryTag;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.DeliveryCategoryMapper;
import com.mftb.admin.mapper.DeliveryProductMapper;
import com.mftb.admin.mapper.DeliveryTagMapper;
import com.mftb.admin.service.DeliveryCatalogService;
import com.mftb.admin.service.DeliveryProductService;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 外卖到家商品服务实现（门店级 SKU）
 * <p>三条不容让步的归属规则：集团由门店反推（不接受前端传 groupId）；
 * 商品频道必须是该门店已开通的业务频道；分类必须是同频道的商品平台分类。
 * 少一条就会造出「商品挂 A 集团、门店挂 B 集团」或「超市商品挂到外卖分类」这类脏数据。
 */
@Service
@RequiredArgsConstructor
public class DeliveryProductServiceImpl implements DeliveryProductService {

    /** 上下架：1=上架 2=下架 */
    private static final int SHELF_ON = 1;
    private static final int SHELF_OFF = 2;
    /** 审核状态：1=待审核 2=通过 3=驳回 */
    private static final int AUDIT_PENDING = 1;
    private static final int AUDIT_PASSED = 2;
    private static final int AUDIT_REJECTED = 3;
    /** 频道：1=美食外送 2=超市百货 */
    private static final Set<Integer> CHANNELS = Set.of(1, 2);
    /** 门店名反查时最多取多少个门店 ID（防止全表 IN） */
    private static final int STORE_MATCH_LIMIT = 200;
    /** 上下架方式：1=手动 2=自动 */
    private static final int SHELF_MODE_MANUAL = 1;

    private final DeliveryProductMapper productMapper;
    private final DeliveryCategoryMapper categoryMapper;
    private final DeliveryTagMapper tagMapper;
    private final BizStoreMapper storeMapper;
    private final BizMerchantGroupMapper groupMapper;
    private final OperatorResolver operatorResolver;

    @Override
    public PageResult<ProductVO> list(ProductQuery query) {
        LambdaQueryWrapper<DeliveryProduct> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(query.getChannel() != null, DeliveryProduct::getChannel, query.getChannel());
        if (StringUtils.hasText(query.getKeyword())) {
            String kw = query.getKeyword().trim();
            wrapper.and(w -> w.like(DeliveryProduct::getProductName, kw)
                    .or().like(DeliveryProduct::getProductNameEn, kw));
        }
        if (query.getCategoryId() != null) {
            wrapper.eq(DeliveryProduct::getCategoryId, query.getCategoryId());
        }
        wrapper.eq(query.getShelfStatus() != null, DeliveryProduct::getShelfStatus, query.getShelfStatus());
        wrapper.eq(query.getAuditStatus() != null, DeliveryProduct::getAuditStatus, query.getAuditStatus());
        // 規格/屬性名稱是 specs JSON 里的 name，按 "name":"值" 片段匹配（参数化，不拼 SQL）
        if (StringUtils.hasText(query.getSpecName())) {
            wrapper.like(DeliveryProduct::getSpecs, "\"name\":\"" + query.getSpecName().trim() + "\"");
        }
        if (StringUtils.hasText(query.getAttributeName())) {
            wrapper.like(DeliveryProduct::getSpecs, "\"name\":\"" + query.getAttributeName().trim() + "\"");
        }
        if (StringUtils.hasText(query.getStoreKeyword())) {
            Set<Long> storeIds = resolveStoreIds(query.getStoreKeyword().trim());
            if (storeIds.isEmpty()) {
                return new PageResult<>(List.of(), 0L);
            }
            wrapper.in(DeliveryProduct::getStoreId, storeIds);
        }
        wrapper.orderByDesc(DeliveryProduct::getId);

        Page<DeliveryProduct> page = new Page<>(PageResult.normalizePage(query.getPage()),
                PageResult.normalizeSize(query.getSize()));
        Page<DeliveryProduct> result = productMapper.selectPage(page, wrapper);
        return new PageResult<>(toVOs(result.getRecords()), result.getTotal());
    }

    @Override
    public ProductVO get(Long id) {
        return toVOs(List.of(requireProduct(id))).get(0);
    }

    @Override
    public ProductVO create(ProductRequest request) {
        BizStore store = requireStore(request.getStoreId());
        int channel = normalizeChannel(request.getChannel());
        assertStoreOpenedChannel(store, channel);
        validateCategory(request.getCategoryId(), channel);
        List<DeliveryTag> tags = validateTags(request.getTagIds());

        DeliveryProduct product = new DeliveryProduct();
        product.setStoreId(store.getId());
        product.setGroupId(store.getGroupId());
        product.setChannel(channel);
        product.setShelfStatus(SHELF_ON);
        // 后台创建的商品由创建人负责，直接视为已审核；待审核队列留给商家端提交的 SKU
        product.setAuditStatus(AUDIT_PASSED);
        product.setUpdatedBy(operatorResolver.currentOperatorName());
        applyRequest(product, request, tags);
        productMapper.insert(product);
        return get(product.getId());
    }

    @Override
    public ProductVO update(Long id, ProductRequest request) {
        DeliveryProduct product = requireProduct(id);
        BizStore store = requireStore(request.getStoreId());
        int channel = normalizeChannel(request.getChannel());
        assertStoreOpenedChannel(store, channel);
        validateCategory(request.getCategoryId(), channel);
        List<DeliveryTag> tags = validateTags(request.getTagIds());
        product.setChannel(channel);
        product.setUpdatedBy(operatorResolver.currentOperatorName());
        applyRequest(product, request, tags);
        // 门店改挂时集团跟着门店走，不允许二者不一致
        product.setGroupId(store.getGroupId());
        productMapper.updateById(product);
        return get(id);
    }

    @Override
    public ProductVO updateShelf(Long id, Integer shelfStatus) {
        DeliveryProduct product = requireProduct(id);
        if (shelfStatus == null || (shelfStatus != SHELF_ON && shelfStatus != SHELF_OFF)) {
            throw new BusinessException(422, "上下架狀態僅支持 1=上架、2=下架");
        }
        if (shelfStatus == SHELF_ON && product.getAuditStatus() != null && product.getAuditStatus() == AUDIT_REJECTED) {
            throw new BusinessException(422, "審核駁回的商品需先重新審核通過才能上架");
        }
        product.setShelfStatus(shelfStatus);
        product.setShelfMode(SHELF_MODE_MANUAL);   // 人工操作过即为手动方式，避免被自动时段策略覆盖
        product.setUpdatedBy(operatorResolver.currentOperatorName());
        productMapper.updateById(product);
        return get(id);
    }

    @Override
    public ProductVO audit(Long id, Integer auditStatus) {
        DeliveryProduct product = requireProduct(id);
        if (auditStatus == null || (auditStatus != AUDIT_PASSED && auditStatus != AUDIT_REJECTED)) {
            throw new BusinessException(422, "審核結果僅支持 2=通過、3=駁回");
        }
        if (product.getAuditStatus() != null && product.getAuditStatus() != AUDIT_PENDING) {
            throw new BusinessException(422, "該商品已審核，不能重複審核");
        }
        product.setAuditStatus(auditStatus);
        product.setUpdatedBy(operatorResolver.currentOperatorName());
        productMapper.updateById(product);
        return get(id);
    }

    @Override
    public void delete(Long id) {
        requireProduct(id);
        productMapper.deleteById(id);
    }

    private void applyRequest(DeliveryProduct product, ProductRequest request, List<DeliveryTag> tags) {
        product.setProductName(request.getProductName().trim());
        product.setProductNameEn(StringUtils.hasText(request.getProductNameEn()) ? request.getProductNameEn().trim() : null);
        product.setProductType(request.getProductType() == null ? 1 : request.getProductType());
        product.setCategoryId(request.getCategoryId());
        product.setPrice(request.getPrice());
        product.setMealFee(request.getMealFee());
        product.setStock(request.getStock() == null ? 0 : request.getStock());
        product.setShelfMode(request.getShelfMode() == null ? SHELF_MODE_MANUAL
                : requireIn(request.getShelfMode(), Set.of(1, 2), "上下架方式"));
        product.setSaleStartTime(normalizeClock(request.getSaleStartTime(), "銷售開始時間"));
        product.setSaleEndTime(normalizeClock(request.getSaleEndTime(), "銷售結束時間"));
        assertSaleWindow(product.getSaleStartTime(), product.getSaleEndTime());
        product.setTagIds(tags.stream().map(DeliveryTag::getId).map(String::valueOf).collect(Collectors.joining(",")));
        product.setSpecs(JsonUtils.toJson(normalizeSpecs(request.getSpecs())));
    }

    /** 规格/属性去空去重，并限制条数：JSON 会被整份读回列表页，无上限会变成大字段 */
    private static List<SpecItem> normalizeSpecs(List<SpecItem> specs) {
        if (specs == null || specs.isEmpty()) {
            return List.of();
        }
        if (specs.size() > 20) {
            throw new BusinessException(422, "規格與屬性合計最多 20 組");
        }
        List<SpecItem> result = new ArrayList<>();
        for (SpecItem spec : specs) {
            if (spec == null || !StringUtils.hasText(spec.getName())) {
                continue;
            }
            requireIn(spec.getKind(), Set.of(1, 2), "規格類別");
            List<String> values = spec.getValues() == null ? List.of() : spec.getValues().stream()
                    .filter(StringUtils::hasText).map(String::trim).distinct().toList();
            if (values.size() > 30) {
                throw new BusinessException(422, "單個規格的候選值最多 30 項");
            }
            SpecItem clean = new SpecItem();
            clean.setKind(spec.getKind());
            clean.setName(spec.getName().trim());
            clean.setValues(values);
            result.add(clean);
        }
        return result;
    }

    private void validateCategory(Long categoryId, int channel) {
        if (categoryId == null) {
            return;
        }
        DeliveryCategory category = categoryMapper.selectById(categoryId);
        if (category == null) {
            throw new BusinessException(422, "所選平台分類不存在");
        }
        if (category.getScope() == null || category.getScope() != DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY) {
            throw new BusinessException(422, "商品只能綁定「商品平台分類」，不能綁定門店營業品類");
        }
        if (category.getChannel() != null && category.getChannel() != channel) {
            throw new BusinessException(422, "所選平台分類與商品頻道不一致");
        }
    }

    private List<DeliveryTag> validateTags(List<Long> tagIds) {
        if (tagIds == null || tagIds.isEmpty()) {
            return List.of();
        }
        Set<Long> distinct = new LinkedHashSet<>(tagIds);
        if (distinct.size() > 20) {
            throw new BusinessException(422, "單個商品最多綁定 20 個標籤");
        }
        List<DeliveryTag> tags = tagMapper.selectBatchIds(distinct);
        if (tags.size() != distinct.size()) {
            throw new BusinessException(422, "存在已失效的標籤，請重新選擇");
        }
        return tags;
    }

    /** 商品频道必须是门店已开通的业务频道，否则会出现「门店没开超市却有超市商品」 */
    private static void assertStoreOpenedChannel(BizStore store, int channel) {
        Set<String> opened = store.getBizChannel() == null ? Set.of()
                : Arrays.stream(store.getBizChannel().split(",")).map(String::trim)
                        .filter(StringUtils::hasText).collect(Collectors.toSet());
        if (!opened.contains(String.valueOf(channel))) {
            throw new BusinessException(422, "該門店未開通所選業務頻道，請先到門店基礎信息管理開通");
        }
    }

    private Set<Long> resolveStoreIds(String keyword) {
        List<BizStore> stores = storeMapper.selectList(new LambdaQueryWrapper<BizStore>()
                .select(BizStore::getId)
                .and(w -> w.like(BizStore::getStoreName, keyword).or().like(BizStore::getStoreCode, keyword))
                .last("LIMIT " + STORE_MATCH_LIMIT));
        return stores.stream().map(BizStore::getId).collect(Collectors.toSet());
    }

    /**
     * 批量回填门店/集团/分类/标签，避免每行一次查询。
     * <p>空集合分支必须用 {@code Collections.emptyMap()}：不可变 {@code Map.of()}
     * 对 {@code get(null)} 直接抛 NPE，而无分类/无集团快照的行恰恰会传 null。
     */
    private List<ProductVO> toVOs(List<DeliveryProduct> products) {
        if (products.isEmpty()) {
            return List.of();
        }
        Set<Long> storeIds = products.stream().map(DeliveryProduct::getStoreId).filter(Objects::nonNull)
                .collect(Collectors.toSet());
        Set<Long> groupIds = products.stream().map(DeliveryProduct::getGroupId).filter(Objects::nonNull)
                .collect(Collectors.toSet());
        Set<Long> categoryIds = products.stream().map(DeliveryProduct::getCategoryId).filter(Objects::nonNull)
                .collect(Collectors.toSet());
        Set<Long> tagIds = products.stream()
                .flatMap(product -> splitIds(product.getTagIds()).stream())
                .collect(Collectors.toSet());
        Map<Long, BizStore> storeMap = storeIds.isEmpty() ? java.util.Collections.emptyMap()
                : storeMapper.selectBatchIds(storeIds).stream().collect(Collectors.toMap(BizStore::getId, Function.identity()));
        Map<Long, BizMerchantGroup> groupMap = groupIds.isEmpty() ? java.util.Collections.emptyMap()
                : groupMapper.selectBatchIds(groupIds).stream()
                        .collect(Collectors.toMap(BizMerchantGroup::getId, Function.identity()));
        Map<Long, DeliveryCategory> categoryMap = categoryIds.isEmpty() ? java.util.Collections.emptyMap()
                : categoryMapper.selectBatchIds(categoryIds).stream()
                        .collect(Collectors.toMap(DeliveryCategory::getId, Function.identity()));
        Map<Long, DeliveryTag> tagMap = tagIds.isEmpty() ? java.util.Collections.emptyMap()
                : tagMapper.selectBatchIds(tagIds).stream().collect(Collectors.toMap(DeliveryTag::getId, Function.identity()));
        List<ProductVO> result = new ArrayList<>(products.size());
        for (DeliveryProduct product : products) {
            result.add(toVO(product, storeMap.get(product.getStoreId()), groupMap.get(product.getGroupId()),
                    categoryMap.get(product.getCategoryId()), tagMap, tagIds));
        }
        return result;
    }

    private static ProductVO toVO(DeliveryProduct product, BizStore store, BizMerchantGroup group,
                                  DeliveryCategory category, Map<Long, DeliveryTag> tagMap, Set<Long> knownTagIds) {
        ProductVO vo = new ProductVO();
        vo.setId(product.getId());
        vo.setStoreId(product.getStoreId());
        vo.setStoreCode(store != null ? store.getStoreCode() : null);
        vo.setStoreName(store != null ? store.getStoreName() : null);
        vo.setGroupId(product.getGroupId());
        vo.setGroupCode(group != null ? group.getGroupCode() : null);
        vo.setGroupName(group != null ? group.getGroupName() : null);
        vo.setChannel(product.getChannel());
        vo.setProductName(product.getProductName());
        vo.setProductNameEn(product.getProductNameEn());
        vo.setProductType(product.getProductType());
        vo.setCategoryId(product.getCategoryId());
        vo.setCategoryName(category != null ? category.getName() : null);
        vo.setPrice(product.getPrice());
        vo.setMealFee(product.getMealFee());
        vo.setStock(product.getStock());
        vo.setShelfStatus(product.getShelfStatus());
        vo.setShelfMode(product.getShelfMode());
        vo.setAuditStatus(product.getAuditStatus());
        vo.setSaleStartTime(product.getSaleStartTime());
        vo.setSaleEndTime(product.getSaleEndTime());
        int stock = product.getStock() == null ? 0 : product.getStock();
        boolean shelvedOn = product.getShelfStatus() != null && product.getShelfStatus() == SHELF_ON;
        boolean passed = product.getAuditStatus() != null && product.getAuditStatus() == AUDIT_PASSED;
        vo.setSoldOut(stock <= 0);
        vo.setSellable(shelvedOn && passed && stock > 0);
        vo.setTags(splitIds(product.getTagIds()).stream().map(tagMap::get).filter(Objects::nonNull)
                .map(tag -> toTagVO(tag)).toList());
        vo.setSpecs(JsonUtils.parseList(product.getSpecs(), SpecItem.class));
        vo.setUpdatedBy(product.getUpdatedBy());
        vo.setUpdatedAt(DateTimeFormats.of(product.getUpdatedAt()));
        return vo;
    }

    private static TagVO toTagVO(DeliveryTag tag) {
        TagVO vo = new TagVO();
        vo.setId(tag.getId());
        vo.setNameZh(tag.getNameZh());
        vo.setNameEn(tag.getNameEn());
        vo.setBorderColor(tag.getBorderColor());
        vo.setTextColor(tag.getTextColor());
        vo.setSortOrder(tag.getSortOrder());
        vo.setStatus(tag.getStatus());
        vo.setUpdatedAt(DateTimeFormats.of(tag.getUpdatedAt()));
        return vo;
    }

    private static List<Long> splitIds(String csv) {
        if (!StringUtils.hasText(csv)) {
            return List.of();
        }
        return Arrays.stream(csv.split(",")).map(String::trim).filter(StringUtils::hasText)
                .map(value -> {
                    try {
                        return Long.valueOf(value);
                    } catch (NumberFormatException e) {
                        return null;
                    }
                }).filter(Objects::nonNull).toList();
    }

    private DeliveryProduct requireProduct(Long id) {
        DeliveryProduct product = id == null ? null : productMapper.selectById(id);
        if (product == null) {
            throw new BusinessException(404, "商品不存在");
        }
        return product;
    }

    private BizStore requireStore(Long storeId) {
        BizStore store = storeId == null ? null : storeMapper.selectById(storeId);
        if (store == null) {
            throw new BusinessException(404, "門店不存在");
        }
        return store;
    }

    /** 销售时段接受 HH:mm 与 HH:mm:ss，统一补齐到秒，便于前端直接展示与比较 */
    private static String normalizeClock(String value, String label) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        String text = value.trim();
        if (text.matches("^([01]\\d|2[0-3]):[0-5]\\d$")) {
            return text + ":00";
        }
        if (text.matches("^([01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d$")) {
            return text;
        }
        throw new BusinessException(422, label + "格式應為 HH:mm");
    }

    private static void assertSaleWindow(String start, String end) {
        if (start == null || end == null) {
            return;
        }
        if (start.compareTo(end) >= 0) {
            throw new BusinessException(422, "銷售開始時間必須早於結束時間");
        }
    }

    private static int normalizeChannel(Integer channel) {
        return channel == null ? 1 : requireIn(channel, CHANNELS, "頻道");
    }

    private static int requireIn(Integer value, Set<Integer> allowed, String label) {
        if (value == null || !allowed.contains(value)) {
            throw new BusinessException(422, label + "取值非法");
        }
        return value;
    }
}
