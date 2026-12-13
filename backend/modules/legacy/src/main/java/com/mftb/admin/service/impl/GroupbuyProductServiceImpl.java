/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.CategoryNode;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.CategoryRequest;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.PointsTemplateRequest;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.PointsTemplateVO;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.ProductRow;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.TagRequest;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.TagVO;
import com.mftb.admin.dto.GroupbuyProductDTOs.ProductRequest;
import com.mftb.admin.dto.GroupbuyProductDTOs.ProductVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.GroupbuyCategory;
import com.mftb.admin.entity.GroupbuyPointsTemplate;
import com.mftb.admin.entity.GroupbuyProduct;
import com.mftb.admin.entity.GroupbuyTag;
import com.mftb.admin.mapper.GroupbuyCategoryMapper;
import com.mftb.admin.mapper.GroupbuyPointsTemplateMapper;
import com.mftb.admin.mapper.GroupbuyProductMapper;
import com.mftb.admin.mapper.GroupbuyTagMapper;
import com.mftb.admin.service.GroupbuyProductAdminService;
import com.mftb.admin.service.GroupbuyProductService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDate;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 團購到店「商品管理域」实现
 * <p>商品读写全部委托 {@link GroupbuyProductAdminService}，本类只做两件事：
 * 给列表行补标签名/模板名（一次批量取数，不按行查），以及维护团购侧三套字典。
 */
@Service
@RequiredArgsConstructor
public class GroupbuyProductServiceImpl implements GroupbuyProductService {

    /** 类目层级封顶（存量表有 CHECK 约束兜底，这里提前给出可读错误） */
    private static final int MAX_CATEGORY_LEVEL = 3;
    /** 存量类目树用 0 表示顶级，与本批新建表的 NULL 不同，必须按现状兼容 */
    private static final long ROOT_PARENT = 0L;
    private static final Set<Integer> CATEGORY_STATUSES = Set.of(0, 1);
    private static final Set<Integer> DICT_STATUSES = Set.of(1, 2);

    private final GroupbuyProductAdminService productAdminService;
    private final GroupbuyProductMapper productMapper;
    private final GroupbuyCategoryMapper categoryMapper;
    private final GroupbuyTagMapper tagMapper;
    private final GroupbuyPointsTemplateMapper templateMapper;
    private final OperatorResolver operatorResolver;

    /* ==================== 商品列表视图 ==================== */

    @Override
    public PageResult<ProductRow> listProducts(String brand, String groupCode, String storeCode, String keyword,
                                               String categoryCode, Integer listed, String saleStatus,
                                               LocalDate saleDateFrom, LocalDate saleDateTo, long page, long size) {
        PageResult<ProductVO> source = productAdminService.list(brand, groupCode, storeCode, keyword,
                categoryCode, listed, saleStatus, saleDateFrom, saleDateTo, page, size);
        return new PageResult<>(decorate(source.getRecords()), source.getTotal());
    }

    @Override
    public ProductRow getProduct(Long id) {
        return decorateOne(productAdminService.get(id));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public ProductRow createProduct(ProductRequest request) {
        return decorateOne(productAdminService.create(request));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public ProductRow updateProduct(Long id, ProductRequest request) {
        return decorateOne(productAdminService.update(id, request));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public ProductRow setListed(Long id, Integer enabled) {
        return decorateOne(productAdminService.setListed(id, enabled));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public ProductRow copyProduct(Long id) {
        return decorateOne(productAdminService.copy(id));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteProduct(Long id) {
        productAdminService.delete(id);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public ProductRow bindStores(Long id, List<Long> storeIds) {
        return decorateOne(productAdminService.updateStores(id, storeIds));
    }

    /** 批量补名：字典整张取回（标签/模板都是小表），逐行反查会变成 N+1 */
    private List<ProductRow> decorate(List<ProductVO> products) {
        if (products.isEmpty()) {
            return List.of();
        }
        Map<Long, String> tagNames = allTagNames();
        Map<Long, String> templateNames = allTemplateNames();
        List<ProductRow> rows = new ArrayList<>(products.size());
        for (ProductVO product : products) {
            ProductRow row = new ProductRow();
            row.setProduct(product);
            row.setTagNames(product.getTagIds() == null ? List.of() : product.getTagIds().stream()
                    .map(tagNames::get).filter(Objects::nonNull).toList());
            row.setPointsTemplateName(product.getPointsTemplateId() == null
                    ? null : templateNames.get(product.getPointsTemplateId()));
            rows.add(row);
        }
        return rows;
    }

    private ProductRow decorateOne(ProductVO product) {
        return decorate(List.of(product)).get(0);
    }

    private Map<Long, String> allTagNames() {
        Map<Long, String> names = new HashMap<>();
        tagMapper.selectList(null).forEach(tag -> names.put(tag.getId(), tag.getNameZh()));
        return names;
    }

    private Map<Long, String> allTemplateNames() {
        Map<Long, String> names = new HashMap<>();
        templateMapper.selectList(null).forEach(template -> names.put(template.getId(), template.getTemplateName()));
        return names;
    }

    /* ==================== 商品分类 ==================== */

    @Override
    public List<CategoryNode> listCategories(boolean includeDisabled, String keyword) {
        LambdaQueryWrapper<GroupbuyCategory> wrapper = new LambdaQueryWrapper<GroupbuyCategory>()
                .orderByAsc(GroupbuyCategory::getLevel)
                .orderByAsc(GroupbuyCategory::getSortOrder)
                .orderByAsc(GroupbuyCategory::getId);
        if (!includeDisabled) {
            wrapper.eq(GroupbuyCategory::getStatus, 1);
        }
        if (StringUtils.hasText(keyword)) {
            wrapper.like(GroupbuyCategory::getCategoryName, keyword.trim());
        }
        List<GroupbuyCategory> rows = categoryMapper.selectList(wrapper);
        if (rows.isEmpty()) {
            return List.of();
        }
        // 子分类数按 parentId 分组统计，一次查完全表父链（不逐节点 count）
        Map<Long, Integer> childCounts = countChildrenByParent();
        if (StringUtils.hasText(keyword)) {
            return rows.stream().map(row -> toNode(row, childCounts.getOrDefault(row.getId(), 0))).toList();
        }
        Map<Long, CategoryNode> index = new LinkedHashMap<>();
        // 子分类数以「本行 id」为键查分组计数（子行的 parentId），不查父级
        for (GroupbuyCategory row : rows) {
            index.put(row.getId(), toNode(row, childCounts.getOrDefault(row.getId(), 0)));
        }
        List<CategoryNode> roots = new ArrayList<>();
        for (CategoryNode node : index.values()) {
            CategoryNode parent = node.getParentId() == null ? null : index.get(node.getParentId());
            if (parent == null) {
                roots.add(node);
            } else {
                parent.getChildren().add(node);
            }
        }
        return roots;
    }

    /** 0 与 NULL 都视为顶级，避免两种写法各建一棵树 */
    private static Long normalizeParent(Long parentId) {
        return parentId == null || parentId == ROOT_PARENT ? null : parentId;
    }

    private Map<Long, Integer> countChildrenByParent() {
        Map<Long, Long> raw = categoryMapper.selectList(new LambdaQueryWrapper<GroupbuyCategory>()
                        .select(GroupbuyCategory::getParentId)
                        .ne(GroupbuyCategory::getParentId, ROOT_PARENT))
                .stream().map(GroupbuyCategory::getParentId).filter(Objects::nonNull)
                .collect(Collectors.groupingBy(id -> id, Collectors.counting()));
        Map<Long, Integer> counts = new HashMap<>();
        raw.forEach((id, count) -> counts.put(id, count.intValue()));
        return counts;
    }

    private CategoryNode toNode(GroupbuyCategory row, int childCount) {
        CategoryNode node = new CategoryNode();
        node.setId(row.getId());
        node.setCategoryCode(row.getCategoryCode());
        node.setCategoryName(row.getCategoryName());
        node.setParentId(normalizeParent(row.getParentId()));
        node.setLevel(row.getLevel());
        node.setSortOrder(row.getSortOrder());
        node.setStatus(row.getStatus());
        node.setImageZh(row.getImageZh());
        node.setImageEn(row.getImageEn());
        node.setChildCount(childCount);
        node.setCreatedAt(row.getCreatedAt());
        node.setUpdatedAt(row.getUpdatedAt());
        node.setChildren(new ArrayList<>());
        return node;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public CategoryNode createCategory(CategoryRequest request) {
        String name = requireText(request.getCategoryName(), "分類名稱");
        Long parentId = normalizeParent(request.getParentId());
        int level = 1;
        if (parentId != null) {
            GroupbuyCategory parent = requireCategory(parentId);
            level = parent.getLevel() + 1;
            if (level > MAX_CATEGORY_LEVEL) {
                throw new BusinessException(422, "分類最多支援 " + MAX_CATEGORY_LEVEL + " 級");
            }
        }
        requireUniqueCategoryName(parentId, name, null);
        GroupbuyCategory entity = new GroupbuyCategory();
        entity.setParentId(parentId == null ? ROOT_PARENT : parentId);
        entity.setCategoryCode(nextCategoryCode(parentId));
        entity.setCategoryName(name);
        entity.setLevel(level);
        entity.setSortOrder(request.getSortOrder() == null
                ? nextCategorySort(parentId) : request.getSortOrder());
        entity.setStatus(resolveStatus(request.getStatus(), 1, CATEGORY_STATUSES));
        entity.setImageZh(trimToNull(request.getImageZh()));
        entity.setImageEn(trimToNull(request.getImageEn()));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        categoryMapper.insert(entity);
        return toNode(entity, 0);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public CategoryNode updateCategory(Long id, CategoryRequest request) {
        GroupbuyCategory entity = requireCategory(id);
        String name = requireText(request.getCategoryName(), "分類名稱");
        Long parentId = normalizeParent(request.getParentId());
        if (parentId != null && parentId.equals(id)) {
            throw new BusinessException(422, "不能把分類設為自己的子級");
        }
        int level = 1;
        if (parentId != null) {
            GroupbuyCategory parent = requireCategory(parentId);
            level = parent.getLevel() + 1;
            if (level + maxDescendantDepth(entity.getId()) - 1 > MAX_CATEGORY_LEVEL) {
                throw new BusinessException(422, "移動後分類層級將超過 " + MAX_CATEGORY_LEVEL + " 級");
            }
        }
        requireUniqueCategoryName(parentId, name, id);
        entity.setParentId(parentId == null ? ROOT_PARENT : parentId);
        entity.setLevel(level);
        entity.setCategoryName(name);
        if (request.getSortOrder() != null) {
            entity.setSortOrder(request.getSortOrder());
        }
        entity.setStatus(resolveStatus(request.getStatus(), entity.getStatus(), CATEGORY_STATUSES));
        entity.setImageZh(trimToNull(request.getImageZh()));
        entity.setImageEn(trimToNull(request.getImageEn()));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        categoryMapper.updateById(entity);
        return toNode(entity, countChildrenByParent().getOrDefault(id, 0));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public CategoryNode toggleCategory(Long id, Integer status) {
        GroupbuyCategory entity = requireCategory(id);
        if (status == null || !CATEGORY_STATUSES.contains(status)) {
            throw new BusinessException(422, "非法的狀態: " + status);
        }
        // 幂等：已是目标状态直接返回，避免重复刷 updatedBy 造成「谁改了分类」的噪声
        if (status.equals(entity.getStatus())) {
            return toNode(entity, countChildrenByParent().getOrDefault(id, 0));
        }
        entity.setStatus(status);
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        categoryMapper.updateById(entity);
        return toNode(entity, countChildrenByParent().getOrDefault(id, 0));
    }

    private GroupbuyCategory requireCategory(Long id) {
        GroupbuyCategory row = id == null ? null : categoryMapper.selectById(id);
        if (row == null) {
            throw new BusinessException(404, "分類不存在");
        }
        return row;
    }

    private void requireUniqueCategoryName(Long parentId, String name, Long excludeId) {
        Long exists = categoryMapper.selectCount(new LambdaQueryWrapper<GroupbuyCategory>()
                .eq(GroupbuyCategory::getParentId, parentId == null ? ROOT_PARENT : parentId)
                .eq(GroupbuyCategory::getCategoryName, name)
                .ne(excludeId != null, GroupbuyCategory::getId, excludeId));
        if (exists != null && exists > 0) {
            throw new BusinessException(422, "同一上級下已存在同名分類");
        }
    }

    /**
     * 生成类目编码：顶级 gcNN，子级 = 父编码 + NN。
     * <p>沿用存量编码形态（商品行按 categoryCode 关联，改协议会让存量商品全部失联），
     * 冲突时顺延重试，最多 50 次后明确报错而不是插一个随机码。
     */
    private String nextCategoryCode(Long parentId) {
        String prefix = parentId == null ? "gc" : requireCategory(parentId).getCategoryCode();
        int taken = Math.toIntExact(categoryMapper.selectCount(new LambdaQueryWrapper<GroupbuyCategory>()
                .likeRight(GroupbuyCategory::getCategoryCode, prefix)));
        for (int seq = taken + 1; seq <= taken + 50; seq++) {
            String code = prefix + String.format("%02d", seq);
            Long exists = categoryMapper.selectCount(new LambdaQueryWrapper<GroupbuyCategory>()
                    .eq(GroupbuyCategory::getCategoryCode, code));
            if (exists == null || exists == 0) {
                return code;
            }
        }
        throw new BusinessException(500, "分類編號已用尽，請聯繫管理員檢查編號規則");
    }

    private int nextCategorySort(Long parentId) {
        return categoryMapper.selectList(new LambdaQueryWrapper<GroupbuyCategory>()
                        .select(GroupbuyCategory::getSortOrder)
                        .eq(GroupbuyCategory::getParentId, parentId == null ? ROOT_PARENT : parentId)).stream()
                .map(GroupbuyCategory::getSortOrder).filter(Objects::nonNull)
                .mapToInt(Integer::intValue).max().orElse(0) + 1;
    }

    /** 子树最大相对深度（自身算 1）：换父级要按整棵子树判超限，只看自己会把三级子树挂成四级 */
    private int maxDescendantDepth(Long id) {
        Map<Long, List<Long>> childrenOf = new HashMap<>();
        categoryMapper.selectList(new LambdaQueryWrapper<GroupbuyCategory>()
                        .select(GroupbuyCategory::getId, GroupbuyCategory::getParentId))
                .stream().filter(row -> row.getParentId() != null && row.getParentId() != ROOT_PARENT)
                .forEach(row -> childrenOf.computeIfAbsent(row.getParentId(), k -> new ArrayList<>()).add(row.getId()));
        int depth = 1;
        Deque<long[]> stack = new ArrayDeque<>();
        childrenOf.getOrDefault(id, List.of()).forEach(child -> stack.push(new long[]{child, 2}));
        while (!stack.isEmpty()) {
            long[] frame = stack.pop();
            depth = Math.max(depth, (int) frame[1]);
            childrenOf.getOrDefault(frame[0], List.of()).forEach(child -> stack.push(new long[]{child, frame[1] + 1}));
        }
        return depth;
    }

    /* ==================== 商品標籤 ==================== */

    @Override
    public List<TagVO> listTags(String keyword) {
        LambdaQueryWrapper<GroupbuyTag> wrapper = new LambdaQueryWrapper<GroupbuyTag>()
                .orderByAsc(GroupbuyTag::getSortOrder)
                .orderByAsc(GroupbuyTag::getId);
        if (StringUtils.hasText(keyword)) {
            String kw = keyword.trim();
            wrapper.and(w -> w.like(GroupbuyTag::getNameZh, kw).or().like(GroupbuyTag::getNameEn, kw));
        }
        List<GroupbuyTag> tags = tagMapper.selectList(wrapper);
        if (tags.isEmpty()) {
            return List.of();
        }
        Map<Long, Long> counts = countProductsByTag();
        return tags.stream().map(tag -> toTagVO(tag, counts.getOrDefault(tag.getId(), 0L))).toList();
    }

    private TagVO toTagVO(GroupbuyTag tag, Long productCount) {
        TagVO vo = new TagVO();
        vo.setId(tag.getId());
        vo.setNameZh(tag.getNameZh());
        vo.setNameEn(tag.getNameEn());
        vo.setBgColor(tag.getBgColor());
        vo.setTextColor(tag.getTextColor());
        vo.setSortOrder(tag.getSortOrder());
        vo.setStatus(tag.getStatus());
        vo.setProductCount(productCount);
        vo.setUpdatedAt(tag.getUpdatedAt());
        return vo;
    }

    /**
     * 标签关联商品数：商品侧存的是 CSV，SQL 的 LIKE 会把 id=1 命中 12，
     * 因此在 Java 里拆分计数。商品表当前规模有限（千级以内）；若商品量上去，
     * 应改为中间表或 SQL 侧 FIND_IN_SET 聚合，而不是留着全表扫。
     */
    private Map<Long, Long> countProductsByTag() {
        List<GroupbuyProduct> products = productMapper.selectList(new LambdaQueryWrapper<GroupbuyProduct>()
                .select(GroupbuyProduct::getTagIds)
                .isNotNull(GroupbuyProduct::getTagIds));
        Map<Long, Long> counts = new HashMap<>();
        for (GroupbuyProduct product : products) {
            for (Long tagId : GroupbuyProductAdminServiceImpl.parseTagIds(product.getTagIds())) {
                counts.merge(tagId, 1L, Long::sum);
            }
        }
        return counts;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public TagVO createTag(TagRequest request) {
        String name = requireText(request.getNameZh(), "標籤名稱");
        requireUniqueTagName(name, null);
        GroupbuyTag entity = new GroupbuyTag();
        entity.setNameZh(name);
        entity.setNameEn(trimToNull(request.getNameEn()));
        entity.setBgColor(trimToNull(request.getBgColor()));
        entity.setTextColor(trimToNull(request.getTextColor()));
        entity.setSortOrder(request.getSortOrder() == null ? nextTagSort() : request.getSortOrder());
        entity.setStatus(resolveStatus(request.getStatus(), 1, DICT_STATUSES));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        tagMapper.insert(entity);
        return toTagVO(entity, 0L);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public TagVO updateTag(Long id, TagRequest request) {
        GroupbuyTag entity = requireTag(id);
        String name = requireText(request.getNameZh(), "標籤名稱");
        requireUniqueTagName(name, id);
        entity.setNameZh(name);
        entity.setNameEn(trimToNull(request.getNameEn()));
        entity.setBgColor(trimToNull(request.getBgColor()));
        entity.setTextColor(trimToNull(request.getTextColor()));
        if (request.getSortOrder() != null) {
            entity.setSortOrder(request.getSortOrder());
        }
        entity.setStatus(resolveStatus(request.getStatus(), entity.getStatus(), DICT_STATUSES));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        tagMapper.updateById(entity);
        return toTagVO(entity, countProductsByTag().getOrDefault(id, 0L));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteTag(Long id) {
        requireTag(id);
        Long bound = countProductsByTag().get(id);
        if (bound != null && bound > 0) {
            throw new BusinessException(422, "該標籤仍被 " + bound + " 个商品使用，無法刪除");
        }
        tagMapper.deleteById(id);
    }

    private GroupbuyTag requireTag(Long id) {
        GroupbuyTag row = id == null ? null : tagMapper.selectById(id);
        if (row == null) {
            throw new BusinessException(404, "標籤不存在");
        }
        return row;
    }

    private void requireUniqueTagName(String name, Long excludeId) {
        Long exists = tagMapper.selectCount(new LambdaQueryWrapper<GroupbuyTag>()
                .eq(GroupbuyTag::getNameZh, name)
                .ne(excludeId != null, GroupbuyTag::getId, excludeId));
        if (exists != null && exists > 0) {
            throw new BusinessException(422, "已存在同名標籤");
        }
    }

    private int nextTagSort() {
        return tagMapper.selectList(new LambdaQueryWrapper<GroupbuyTag>().select(GroupbuyTag::getSortOrder)).stream()
                .map(GroupbuyTag::getSortOrder).filter(Objects::nonNull)
                .mapToInt(Integer::intValue).max().orElse(0) + 1;
    }

    /* ==================== 積分抵扣模板 ==================== */

    @Override
    public List<PointsTemplateVO> listTemplates(String keyword, Integer status) {
        LambdaQueryWrapper<GroupbuyPointsTemplate> wrapper = new LambdaQueryWrapper<GroupbuyPointsTemplate>()
                .orderByDesc(GroupbuyPointsTemplate::getId);
        if (StringUtils.hasText(keyword)) {
            wrapper.like(GroupbuyPointsTemplate::getTemplateName, keyword.trim());
        }
        if (status != null) {
            wrapper.eq(GroupbuyPointsTemplate::getStatus, status);
        }
        List<GroupbuyPointsTemplate> templates = templateMapper.selectList(wrapper);
        if (templates.isEmpty()) {
            return List.of();
        }
        Map<Long, Long> counts = countProductsByTemplate(templates.stream()
                .map(GroupbuyPointsTemplate::getId).collect(Collectors.toSet()));
        return templates.stream().map(template -> toTemplateVO(template, counts.getOrDefault(template.getId(), 0L))).toList();
    }

    private PointsTemplateVO toTemplateVO(GroupbuyPointsTemplate template, Long productCount) {
        PointsTemplateVO vo = new PointsTemplateVO();
        vo.setId(template.getId());
        vo.setTemplateName(template.getTemplateName());
        vo.setDeductRatio(template.getDeductRatio());
        vo.setSubsidyCap(template.getSubsidyCap());
        vo.setStatus(template.getStatus());
        vo.setProductCount(productCount);
        vo.setCreatedAt(template.getCreatedAt());
        vo.setUpdatedAt(template.getUpdatedAt());
        return vo;
    }

    private Map<Long, Long> countProductsByTemplate(Set<Long> templateIds) {
        if (templateIds.isEmpty()) {
            return java.util.Collections.emptyMap();
        }
        List<GroupbuyProduct> products = productMapper.selectList(new LambdaQueryWrapper<GroupbuyProduct>()
                .select(GroupbuyProduct::getPointsTemplateId)
                .in(GroupbuyProduct::getPointsTemplateId, templateIds));
        return products.stream().map(GroupbuyProduct::getPointsTemplateId).filter(Objects::nonNull)
                .collect(Collectors.groupingBy(id -> id, Collectors.counting()));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public PointsTemplateVO createTemplate(PointsTemplateRequest request) {
        String name = requireText(request.getTemplateName(), "模板名稱");
        requireUniqueTemplateName(name, null);
        GroupbuyPointsTemplate entity = new GroupbuyPointsTemplate();
        entity.setTemplateName(name);
        entity.setDeductRatio(request.getDeductRatio());
        entity.setSubsidyCap(request.getSubsidyCap());
        entity.setStatus(resolveStatus(request.getStatus(), 1, DICT_STATUSES));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        templateMapper.insert(entity);
        return toTemplateVO(entity, 0L);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public PointsTemplateVO updateTemplate(Long id, PointsTemplateRequest request) {
        GroupbuyPointsTemplate entity = requireTemplate(id);
        String name = requireText(request.getTemplateName(), "模板名稱");
        requireUniqueTemplateName(name, id);
        entity.setTemplateName(name);
        entity.setDeductRatio(request.getDeductRatio());
        entity.setSubsidyCap(request.getSubsidyCap());
        entity.setStatus(resolveStatus(request.getStatus(), entity.getStatus(), DICT_STATUSES));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        templateMapper.updateById(entity);
        // 模板数值改了，已挂商品的 pointsConfig 快照必须一起刷：
        // 否则广告侧读到的还是旧比例，团购侧读到的是新模板，同一商品两个说法
        List<GroupbuyProduct> bound = productMapper.selectList(new LambdaQueryWrapper<GroupbuyProduct>()
                .eq(GroupbuyProduct::getPointsTemplateId, id));
        for (GroupbuyProduct product : bound) {
            product.setPointsConfig(name);
            productMapper.updateById(product);
        }
        return toTemplateVO(entity, (long) bound.size());
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteTemplate(Long id) {
        requireTemplate(id);
        Long bound = countProductsByTemplate(Set.of(id)).get(id);
        if (bound != null && bound > 0) {
            throw new BusinessException(422, "該模板仍被 " + bound + " 个商品使用，無法刪除");
        }
        templateMapper.deleteById(id);
    }

    private GroupbuyPointsTemplate requireTemplate(Long id) {
        GroupbuyPointsTemplate row = id == null ? null : templateMapper.selectById(id);
        if (row == null) {
            throw new BusinessException(404, "積分抵扣模板不存在");
        }
        return row;
    }

    private void requireUniqueTemplateName(String name, Long excludeId) {
        Long exists = templateMapper.selectCount(new LambdaQueryWrapper<GroupbuyPointsTemplate>()
                .eq(GroupbuyPointsTemplate::getTemplateName, name)
                .ne(excludeId != null, GroupbuyPointsTemplate::getId, excludeId));
        if (exists != null && exists > 0) {
            throw new BusinessException(422, "已存在同名模板");
        }
    }

    /* ==================== 公共校验 ==================== */

    private static Integer resolveStatus(Integer requested, Integer fallback, Set<Integer> allowed) {
        if (requested == null) {
            return fallback;
        }
        if (!allowed.contains(requested)) {
            throw new BusinessException(422, "非法的狀態: " + requested);
        }
        return requested;
    }

    private static String requireText(String value, String label) {
        if (!StringUtils.hasText(value)) {
            throw new BusinessException(422, label + "不能為空");
        }
        return value.trim();
    }

    private static String trimToNull(String value) {
        return StringUtils.hasText(value) ? value.trim() : null;
    }
}
