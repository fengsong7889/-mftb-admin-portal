/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.GroupbuyProductDTOs;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.GroupbuyCategory;
import com.mftb.admin.entity.GroupbuyProduct;
import com.mftb.admin.entity.GroupbuyProductStore;
import com.mftb.admin.entity.GroupbuyPointsTemplate;
import com.mftb.admin.entity.GroupbuyTag;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.GroupbuyCategoryMapper;
import com.mftb.admin.mapper.GroupbuyPointsTemplateMapper;
import com.mftb.admin.mapper.GroupbuyProductMapper;
import com.mftb.admin.mapper.GroupbuyProductStoreMapper;
import com.mftb.admin.mapper.GroupbuyTagMapper;
import com.mftb.admin.service.GroupbuyProductAdminService;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDate;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 团购商品主数据服务实现（商品管理菜单真源，与商品推广 /groupbuy/catalog 共表）。
 * <p>
 * 安全边界：商品编码由服务端 BizSeqService 发号（TG+YYYYMMDD+8位），请求体不接收；
 * 集团/品牌归属由可售门店绑定反推覆盖（支持跨集团多值，与 brand 同口径），不信任前端传值；
 * 枚举/金额/库存白名单校验后落库。
 */
@Service
@RequiredArgsConstructor
public class GroupbuyProductAdminServiceImpl implements GroupbuyProductAdminService {

    private static final String CHANNEL_GROUP_BUY = "groupBuy";
    private static final Set<String> PRODUCT_TYPES = Set.of("meal", "physical", "times_card", "voucher", "reservation");
    private static final Set<String> SALE_STATUSES = Set.of("not_started", "on", "off");

    private final GroupbuyProductMapper productMapper;
    private final GroupbuyProductStoreMapper storeBindMapper;
    private final BizStoreMapper storeMapper;
    private final BizMerchantGroupMapper groupMapper;
    private final GroupbuyCategoryMapper categoryMapper;
    private final GroupbuyTagMapper tagMapper;
    private final GroupbuyPointsTemplateMapper pointsTemplateMapper;
    private final BizSeqService bizSeqService;
    private final OperatorResolver operatorResolver;

    @Override
    public PageResult<GroupbuyProductDTOs.ProductVO> list(String brand, String groupCode, String storeCode,
                                                          String keyword, String categoryCode, Integer listed,
                                                          String saleStatus, LocalDate saleDateFrom, LocalDate saleDateTo,
                                                          long page, long size) {
        LambdaQueryWrapper<GroupbuyProduct> wrapper = new LambdaQueryWrapper<GroupbuyProduct>()
                .eq(GroupbuyProduct::getChannel, CHANNEL_GROUP_BUY);
        // 品牌列是逗号分隔多值（可售门店反推），等值比较会漏掉双品牌商品
        if (StringUtils.hasText(brand)) {
            wrapper.apply("FIND_IN_SET({0}, brand)", brand.trim());
        }
        if (StringUtils.hasText(groupCode)) {
            wrapper.eq(GroupbuyProduct::getGroupCode, groupCode.trim());
        }
        if (StringUtils.hasText(storeCode)) {
            BizStore store = storeMapper.selectOne(new LambdaQueryWrapper<BizStore>()
                    .eq(BizStore::getStoreCode, storeCode.trim()).last("LIMIT 1"));
            if (store == null) {
                return new PageResult<>(List.of(), 0L);
            }
            List<Long> productIds = storeBindMapper.selectList(new LambdaQueryWrapper<GroupbuyProductStore>()
                            .eq(GroupbuyProductStore::getStoreId, store.getId()))
                    .stream().map(GroupbuyProductStore::getProductId).toList();
            if (productIds.isEmpty()) {
                return new PageResult<>(List.of(), 0L);
            }
            wrapper.in(GroupbuyProduct::getId, productIds);
        }
        if (StringUtils.hasText(keyword)) {
            String kw = keyword.trim();
            wrapper.and(w -> w.like(GroupbuyProduct::getProductCode, kw)
                    .or().like(GroupbuyProduct::getProductName, kw));
        }
        if (StringUtils.hasText(categoryCode)) {
            // 类目按真源树展开子树：选一级/二级时连带命中其下全部层级的商品，不信任前端拼码
            List<String> codes = expandCategorySubtree(categoryMapper.selectList(new LambdaQueryWrapper<GroupbuyCategory>()
                    .eq(GroupbuyCategory::getStatus, 1)), categoryCode.trim());
            wrapper.in(GroupbuyProduct::getCategoryCode, codes);
        }
        if (listed != null) {
            wrapper.eq(GroupbuyProduct::getEnabled, listed);
        }
        if (StringUtils.hasText(saleStatus)) {
            wrapper.eq(GroupbuyProduct::getSaleStatus, saleStatus.trim());
        }
        // 销售日期按区间重叠过滤：未填起止视为不限
        if (saleDateFrom != null) {
            wrapper.and(w -> w.isNull(GroupbuyProduct::getSaleEndDate)
                    .or().ge(GroupbuyProduct::getSaleEndDate, saleDateFrom));
        }
        if (saleDateTo != null) {
            wrapper.and(w -> w.isNull(GroupbuyProduct::getSaleStartDate)
                    .or().le(GroupbuyProduct::getSaleStartDate, saleDateTo));
        }
        wrapper.orderByDesc(GroupbuyProduct::getId);
        Page<GroupbuyProduct> p = productMapper.selectPage(
                new Page<>(PageResult.normalizePage(page), PageResult.normalizeSize(size)), wrapper);

        Map<Long, List<GroupbuyProductDTOs.StoreVO>> storeMap = loadStoresMap(p.getRecords());
        List<GroupbuyProductDTOs.ProductVO> vos = p.getRecords().stream()
                .map(r -> toVO(r, storeMap.getOrDefault(r.getId(), List.of())))
                .toList();
        return new PageResult<>(vos, p.getTotal());
    }

    @Override
    public GroupbuyProductDTOs.ProductVO get(Long id) {
        GroupbuyProduct entity = requireProduct(id);
        return toVO(entity, loadStores(id));
    }

    @Override
    @Transactional
    public GroupbuyProductDTOs.ProductVO create(GroupbuyProductDTOs.ProductRequest request) {
        validate(request);
        GroupbuyProduct entity = new GroupbuyProduct();
        applyRequest(entity, request);
        // 商品ID服务端发号：前端传什么都会被忽略，唯一键 uk_groupbuy_product_code 兜底防重
        entity.setProductCode(bizSeqService.next(BizSeqService.RULE_GROUPBUY_PRODUCT));
        entity.setChannel(CHANNEL_GROUP_BUY);
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        productMapper.insert(entity);
        return toVO(entity, List.of());
    }

    @Override
    @Transactional
    public GroupbuyProductDTOs.ProductVO update(Long id, GroupbuyProductDTOs.ProductRequest request) {
        GroupbuyProduct entity = requireProduct(id);
        validate(request);
        applyRequest(entity, request);
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        productMapper.updateById(entity);
        return toVO(entity, loadStores(id));
    }

    @Override
    @Transactional
    public void delete(Long id) {
        requireProduct(id);
        productMapper.deleteById(id);
        storeBindMapper.delete(new LambdaQueryWrapper<GroupbuyProductStore>()
                .eq(GroupbuyProductStore::getProductId, id));
    }

    /**
     * 可售门店绑定（2026-12-02 裁定）：允许跨集团多选，集团/品牌快照由门店主数据反推为逗号多值；
     * 清空绑定保留最后一次反推的归属快照，推广归属不漂移。
     */
    @Override
    @Transactional
    public GroupbuyProductDTOs.ProductVO updateStores(Long id, List<Long> storeIds) {
        GroupbuyProduct entity = requireProduct(id);
        String operator = operatorResolver.currentOperatorName();
        entity.setUpdatedBy(operator);
        List<Long> distinctIds = storeIds == null ? List.of()
                : storeIds.stream().filter(Objects::nonNull).distinct().toList();
        if (distinctIds.isEmpty()) {
            // 清空绑定保留最后一次反推的集团/品牌快照：商品可继续编辑，但推广归属不漂移
            storeBindMapper.delete(new LambdaQueryWrapper<GroupbuyProductStore>()
                    .eq(GroupbuyProductStore::getProductId, id));
            productMapper.updateById(entity);
            return toVO(entity, List.of());
        }
        // 先全量校验再替换绑定：避免非法请求在事务回滚前留下半截状态
        List<BizStore> stores = storeMapper.selectBatchIds(distinctIds);
        if (stores.size() != distinctIds.size()) {
            throw new BusinessException(422, "存在無效門店ID，請重新選擇");
        }
        Set<Long> groupIds = stores.stream().map(BizStore::getGroupId)
                .filter(Objects::nonNull).collect(Collectors.toCollection(TreeSet::new));
        if (groupIds.isEmpty()) {
            throw new BusinessException(422, "所選門店缺少集團歸屬，請先在門店管理維護所屬集團");
        }
        // 跨集团可选（2026-12-02 裁定）：集团快照=门店所属集团的编码/名称并集，按编码排序保证稳定
        List<BizMerchantGroup> groups = groupMapper.selectBatchIds(groupIds);
        if (groups.size() != groupIds.size()) {
            throw new BusinessException(422, "門店所屬集團不存在");
        }
        // 不原地 sort：selectBatchIds 的返回列表可变性不作保证，流式排序避开不可变列表陷阱
        List<BizMerchantGroup> sortedGroups = groups.stream()
                .sorted(Comparator.comparing(BizMerchantGroup::getGroupCode))
                .toList();
        // 品牌快照=门店品牌的并集（逗号分隔）；集团快照取门店主数据，均不信任前端
        String brands = stores.stream().map(BizStore::getBrand)
                .filter(StringUtils::hasText)
                .flatMap(b -> Arrays.stream(b.split(",")))
                .map(String::trim).filter(StringUtils::hasText).distinct().sorted()
                .collect(Collectors.joining(","));
        entity.setGroupCode(sortedGroups.stream().map(BizMerchantGroup::getGroupCode)
                .filter(StringUtils::hasText).collect(Collectors.joining(",")));
        entity.setGroupName(sortedGroups.stream().map(BizMerchantGroup::getGroupName)
                .filter(StringUtils::hasText).collect(Collectors.joining(",")));
        entity.setBrand(brands.isEmpty() ? null : brands);
        storeBindMapper.delete(new LambdaQueryWrapper<GroupbuyProductStore>()
                .eq(GroupbuyProductStore::getProductId, id));
        for (BizStore store : stores) {
            GroupbuyProductStore bind = new GroupbuyProductStore();
            bind.setProductId(id);
            bind.setStoreId(store.getId());
            bind.setCreatedBy(operator);
            storeBindMapper.insert(bind);
        }
        productMapper.updateById(entity);
        return toVO(entity, stores.stream()
                .map(s -> new GroupbuyProductDTOs.StoreVO(s.getId(), s.getStoreCode(), s.getStoreName()))
                .toList());
    }

    @Override
    public List<GroupbuyProductDTOs.GroupbuyCategoryVO> listCategories() {
        return categoryMapper.selectList(new LambdaQueryWrapper<GroupbuyCategory>()
                        .eq(GroupbuyCategory::getStatus, 1)
                        .orderByAsc(GroupbuyCategory::getLevel)
                        .orderByAsc(GroupbuyCategory::getSortOrder)
                        .orderByAsc(GroupbuyCategory::getId))
                .stream().map(c -> {
                    GroupbuyProductDTOs.GroupbuyCategoryVO vo = new GroupbuyProductDTOs.GroupbuyCategoryVO();
                    vo.setId(c.getId());
                    vo.setCategoryCode(c.getCategoryCode());
                    vo.setCategoryName(c.getCategoryName());
                    vo.setParentId(c.getParentId());
                    vo.setLevel(c.getLevel());
                    vo.setSortOrder(c.getSortOrder());
                    vo.setStatus(c.getStatus());
                    return vo;
                }).toList();
    }

    /* ==================== 校验与装配 ==================== */

    /**
     * 类目子树展开：从根编码出发收集自身 + 全部子孙编码（BFS，层级受 level CHECK 最多三级约束）。
     * 根编码不在启用树内时回落单码查询，保持与存量脏数据兼容而不是静默清空。
     */
    public static List<String> expandCategorySubtree(List<GroupbuyCategory> activeCategories, String rootCode) {
        GroupbuyCategory root = activeCategories.stream()
                .filter(c -> rootCode.equals(c.getCategoryCode())).findFirst().orElse(null);
        if (root == null) {
            return List.of(rootCode);
        }
        Map<Long, List<GroupbuyCategory>> byParent = activeCategories.stream()
                .filter(c -> c.getParentId() != null)
                .collect(Collectors.groupingBy(GroupbuyCategory::getParentId));
        List<String> codes = new ArrayList<>();
        Deque<GroupbuyCategory> queue = new ArrayDeque<>();
        queue.add(root);
        while (!queue.isEmpty()) {
            GroupbuyCategory current = queue.poll();
            codes.add(current.getCategoryCode());
            queue.addAll(byParent.getOrDefault(current.getId(), List.of()));
        }
        return codes;
    }

    private GroupbuyProduct requireProduct(Long id) {
        GroupbuyProduct entity = productMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException(422, "商品不存在: " + id);
        }
        return entity;
    }

    /** 后端安全边界：枚举白名单、金额/库存非负、日期区间、长度上限（前端校验只是 UX） */
    private void validate(GroupbuyProductDTOs.ProductRequest request) {
        if (request == null || !StringUtils.hasText(request.getProductName())) {
            throw new BusinessException(422, "商品名稱必填");
        }
        if (request.getProductName().trim().length() > 128) {
            throw new BusinessException(422, "商品名稱不得超過128字");
        }
        if (request.getPrice() == null) {
            throw new BusinessException(422, "銷售價必填");
        }
        if (request.getPrice().signum() < 0) {
            throw new BusinessException(422, "銷售價不得為負");
        }
        if (request.getOriginPrice() != null && request.getOriginPrice().signum() < 0) {
            throw new BusinessException(422, "原價不得為負");
        }
        if (request.getCostPrice() != null && request.getCostPrice().signum() < 0) {
            throw new BusinessException(422, "供貨成本價不得為負");
        }
        if (request.getProductType() != null && !PRODUCT_TYPES.contains(request.getProductType())) {
            throw new BusinessException(422, "商品類型非法: " + request.getProductType());
        }
        if (request.getSaleStatus() != null && !request.getSaleStatus().isBlank()
                && !SALE_STATUSES.contains(request.getSaleStatus())) {
            throw new BusinessException(422, "銷售狀態非法: " + request.getSaleStatus());
        }
        requireFlag(request.getEnabled(), "上架狀態");
        requireFlag(request.getUserSellable(), "用戶側可售狀態");
        if (request.getSpecCount() != null && request.getSpecCount() < 1) {
            throw new BusinessException(422, "規格數量至少為1");
        }
        requireNonNegative(request.getTotalStock(), "總庫存");
        requireNonNegative(request.getRemainingStock(), "剩餘庫存");
        requireNonNegative(request.getDailyStock(), "每日庫存");
        requireNonNegative(request.getRemainingDailyStock(), "剩餘每日庫存");
        if (request.getSaleStartDate() != null && request.getSaleEndDate() != null
                && request.getSaleEndDate().isBefore(request.getSaleStartDate())) {
            throw new BusinessException(422, "銷售結束日期不得早於開始日期");
        }
        requireMaxLength(request.getPointsConfig(), 255, "積分抵扣配置");
        requireMaxLength(request.getCommissionConfig(), 255, "商品佣金配置");
        requireMaxLength(request.getImage(), 255, "商品圖片");
        requireMaxLength(request.getCategoryCode(), 32, "商品類目編碼");
        requireMaxLength(request.getCategoryName(), 64, "商品類目名稱");
    }

    private void applyRequest(GroupbuyProduct entity, GroupbuyProductDTOs.ProductRequest request) {
        entity.setProductName(request.getProductName().trim());
        entity.setCategoryCode(trimToNull(request.getCategoryCode()));
        entity.setCategoryName(trimToNull(request.getCategoryName()));
        entity.setProductType(trimToNull(request.getProductType()));
        entity.setEnabled(request.getEnabled() == null ? 1 : request.getEnabled());
        entity.setSaleStartDate(request.getSaleStartDate());
        entity.setSaleEndDate(request.getSaleEndDate());
        entity.setSpecCount(request.getSpecCount() == null ? 1 : request.getSpecCount());
        entity.setTotalStock(request.getTotalStock());
        entity.setStock(request.getRemainingStock());
        entity.setDailyStock(request.getDailyStock());
        entity.setRemainingDailyStock(request.getRemainingDailyStock());
        entity.setUserSellable(request.getUserSellable() == null ? 1 : request.getUserSellable());
        entity.setSaleStatus(defaultIfBlank(request.getSaleStatus(), "on"));
        entity.setOriginPrice(request.getOriginPrice());
        entity.setCostPrice(request.getCostPrice());
        entity.setPrice(request.getPrice());
        entity.setPointsConfig(trimToNull(request.getPointsConfig()));
        entity.setCommissionConfig(trimToNull(request.getCommissionConfig()));
        entity.setImage(trimToNull(request.getImage()));
        // 商家中台批次3：团购侧标签多选与積分模板。模板以 template_id 为真值，
        // 同时把模板名刷进 pointsConfig 作为展示快照（广告侧读的是文本列，不能让它空着）。
        entity.setTagIds(resolveTagIds(request.getTagIds()));
        Long templateId = request.getPointsTemplateId();
        if (templateId != null) {
            GroupbuyPointsTemplate template = pointsTemplateMapper.selectById(templateId);
            if (template == null) {
                throw new BusinessException(422, "所選積分抵扣模板不存在");
            }
            if (template.getStatus() != null && template.getStatus() != 1) {
                throw new BusinessException(422, "所選積分抵扣模板已停用，請重新選擇");
            }
            entity.setPointsTemplateId(template.getId());
            entity.setPointsConfig(template.getTemplateName());
        } else {
            entity.setPointsTemplateId(null);
        }
    }

    /** 标签去重后拼 CSV；传了不存在的 ID 直接拒，不让列表回填时静默丢项 */
    private String resolveTagIds(java.util.List<Long> tagIds) {
        if (tagIds == null || tagIds.isEmpty()) {
            return null;
        }
        java.util.List<Long> distinct = tagIds.stream().filter(java.util.Objects::nonNull).distinct().toList();
        if (distinct.size() != tagIds.size()) {
            throw new BusinessException(422, "商品標籤不能重複選擇");
        }
        long found = tagMapper.selectCount(new LambdaQueryWrapper<GroupbuyTag>()
                .in(GroupbuyTag::getId, distinct)).longValue();
        if (found != distinct.size()) {
            throw new BusinessException(422, "存在無效的商品標籤選項");
        }
        return distinct.stream().map(String::valueOf).collect(Collectors.joining(","));
    }

    private void requireFlag(Integer value, String label) {
        if (value != null && value != 0 && value != 1) {
            throw new BusinessException(422, label + "非法: " + value);
        }
    }

    private void requireNonNegative(Integer value, String label) {
        if (value != null && value < 0) {
            throw new BusinessException(422, label + "不得為負");
        }
    }

    private void requireMaxLength(String value, int max, String label) {
        if (value != null && value.length() > max) {
            throw new BusinessException(422, label + "不得超過" + max + "字");
        }
    }

    private static String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static String defaultIfBlank(String value, String fallback) {
        return value == null || value.isBlank() ? fallback : value.trim();
    }

    /* ==================== 视图装配 ==================== */

    private GroupbuyProductDTOs.ProductVO toVO(GroupbuyProduct entity, List<GroupbuyProductDTOs.StoreVO> stores) {
        GroupbuyProductDTOs.ProductVO vo = new GroupbuyProductDTOs.ProductVO();
        vo.setId(entity.getId());
        vo.setProductCode(entity.getProductCode());
        vo.setProductName(entity.getProductName());
        vo.setBrand(entity.getBrand());
        vo.setGroupCode(entity.getGroupCode());
        vo.setGroupName(entity.getGroupName());
        vo.setCategoryCode(entity.getCategoryCode());
        vo.setCategoryName(entity.getCategoryName());
        vo.setProductType(entity.getProductType());
        vo.setEnabled(entity.getEnabled());
        vo.setSaleStartDate(entity.getSaleStartDate());
        vo.setSaleEndDate(entity.getSaleEndDate());
        vo.setSpecCount(entity.getSpecCount());
        vo.setTotalStock(entity.getTotalStock());
        vo.setRemainingStock(entity.getStock());
        vo.setDailyStock(entity.getDailyStock());
        vo.setRemainingDailyStock(entity.getRemainingDailyStock());
        vo.setUserSellable(entity.getUserSellable());
        vo.setSaleStatus(entity.getSaleStatus());
        vo.setOriginPrice(entity.getOriginPrice());
        vo.setCostPrice(entity.getCostPrice());
        vo.setPrice(entity.getPrice());
        vo.setPointsConfig(entity.getPointsConfig());
        vo.setCommissionConfig(entity.getCommissionConfig());
        vo.setImage(entity.getImage());
        vo.setPointsTemplateId(entity.getPointsTemplateId());
        vo.setTagIds(parseTagIds(entity.getTagIds()));
        vo.setMonthlySales(entity.getMonthlySales());
        vo.setStores(stores);
        vo.setUpdatedBy(entity.getUpdatedBy());
        vo.setUpdatedAt(entity.getUpdatedAt());
        return vo;
    }

    /** 标签 CSV → 列表；脏值跳过，与类目多值列同一口径 */
    static java.util.List<Long> parseTagIds(String csv) {
        if (!StringUtils.hasText(csv)) {
            return List.of();
        }
        java.util.List<Long> ids = new java.util.ArrayList<>();
        for (String part : csv.split(",")) {
            String trimmed = part.trim();
            if (trimmed.isEmpty()) {
                continue;
            }
            try {
                ids.add(Long.parseLong(trimmed));
            } catch (NumberFormatException ignored) {
                // 脏值跳过，不让一行坏数据把整个列表打挂
            }
        }
        return ids;
    }

    @Override
    @Transactional
    public GroupbuyProductDTOs.ProductVO setListed(Long id, Integer enabled) {
        GroupbuyProduct entity = requireProduct(id);
        requireFlag(enabled, "上架狀態");
        if (enabled == null) {
            throw new BusinessException(422, "上架狀態不能為空");
        }
        entity.setEnabled(enabled);
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        productMapper.updateById(entity);
        return toVO(entity, loadStores(id));
    }

    /**
     * 复制商品。
     * <p>用 BeanUtils 整体拷贝而不用手写字段清单：手拼一旦漏列（如今批新加的 tag_ids）
     * 会静默丢数据且很难发现。拷完逐个重置身份/时间/上下架位，并连可售门店绑定一并复制。
     */
    @Override
    @Transactional
    public GroupbuyProductDTOs.ProductVO copy(Long id) {
        GroupbuyProduct source = requireProduct(id);
        List<GroupbuyProductDTOs.StoreVO> stores =
                loadStoresMap(List.of(source)).getOrDefault(id, List.of());
        GroupbuyProduct clone = new GroupbuyProduct();
        org.springframework.beans.BeanUtils.copyProperties(source, clone);
        clone.setId(null);
        clone.setProductCode(bizSeqService.next(BizSeqService.RULE_GROUPBUY_PRODUCT));
        // 复制品默认下架：避免未核价未对库存的副本直接对用户开售
        clone.setEnabled(0);
        clone.setMonthlySales(0);
        clone.setDeleted(0);
        clone.setCreatedAt(null);
        clone.setUpdatedAt(null);
        clone.setUpdatedBy(operatorResolver.currentOperatorName());
        clone.setProductName(source.getProductName() + "（副本）");
        productMapper.insert(clone);
        for (GroupbuyProductDTOs.StoreVO store : stores) {
            GroupbuyProductStore bind = new GroupbuyProductStore();
            bind.setProductId(clone.getId());
            bind.setStoreId(store.getStoreId());
            bind.setCreatedBy(operatorResolver.currentOperatorName());
            storeBindMapper.insert(bind);
        }
        return toVO(clone, stores);
    }

    private List<GroupbuyProductDTOs.StoreVO> loadStores(Long productId) {
        return loadStoresMap(List.of(productMapper.selectById(productId)))
                .getOrDefault(productId, List.of());
    }

    /** 批量装配商品→可售门店，避免逐行查询的 N+1 */
    private Map<Long, List<GroupbuyProductDTOs.StoreVO>> loadStoresMap(List<GroupbuyProduct> records) {
        if (records.isEmpty()) {
            return Map.of();
        }
        List<Long> productIds = records.stream().map(GroupbuyProduct::getId).toList();
        List<GroupbuyProductStore> binds = storeBindMapper.selectList(
                new LambdaQueryWrapper<GroupbuyProductStore>().in(GroupbuyProductStore::getProductId, productIds));
        if (binds.isEmpty()) {
            return Map.of();
        }
        Set<Long> storeIds = binds.stream().map(GroupbuyProductStore::getStoreId).collect(Collectors.toSet());
        Map<Long, BizStore> storeById = storeMapper.selectBatchIds(storeIds).stream()
                .collect(Collectors.toMap(BizStore::getId, Function.identity()));
        return binds.stream()
                .filter(b -> storeById.containsKey(b.getStoreId()))
                .collect(Collectors.groupingBy(GroupbuyProductStore::getProductId,
                        Collectors.mapping(b -> {
                            BizStore s = storeById.get(b.getStoreId());
                            return new GroupbuyProductDTOs.StoreVO(s.getId(), s.getStoreCode(), s.getStoreName());
                        }, Collectors.toList())));
    }
}
