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
import com.mftb.admin.dto.DateTimeFormats;
import com.mftb.admin.dto.DeliveryCatalogDTOs.CategoryQuery;
import com.mftb.admin.dto.DeliveryCatalogDTOs.CategoryRequest;
import com.mftb.admin.dto.DeliveryCatalogDTOs.CategoryVO;
import com.mftb.admin.dto.DeliveryCatalogDTOs.ParamRequest;
import com.mftb.admin.dto.DeliveryCatalogDTOs.ParamVO;
import com.mftb.admin.dto.DeliveryCatalogDTOs.TagRequest;
import com.mftb.admin.dto.DeliveryCatalogDTOs.TagVO;
import com.mftb.admin.entity.DeliveryCategory;
import com.mftb.admin.entity.DeliveryParam;
import com.mftb.admin.entity.DeliveryProduct;
import com.mftb.admin.entity.DeliveryTag;
import com.mftb.admin.mapper.DeliveryCategoryMapper;
import com.mftb.admin.mapper.DeliveryParamMapper;
import com.mftb.admin.mapper.DeliveryProductMapper;
import com.mftb.admin.mapper.DeliveryTagMapper;
import com.mftb.admin.service.DeliveryCatalogService;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 外卖到家分类配置服务实现
 * <p>分类树一次性按 scope+channel 全量读出（平台字典规模有限），父子关系、子分类数、
 * 环检测都在内存里算，避免每行一次 count 查询。
 */
@Service
@RequiredArgsConstructor
public class DeliveryCatalogServiceImpl implements DeliveryCatalogService {

    /** 频道：1=美食外送 2=超市百货 */
    private static final Set<Integer> CHANNELS = Set.of(1, 2);
    /** 状态：1=显示/启用 2=隐藏/停用 */
    private static final Set<Integer> STATUSES = Set.of(1, 2);
    /** 分类最多三级（源系统即一/二/三级树） */
    private static final int MAX_LEVEL = 3;

    private final DeliveryCategoryMapper categoryMapper;
    private final DeliveryTagMapper tagMapper;
    private final DeliveryParamMapper paramMapper;
    private final DeliveryProductMapper productMapper;
    private final OperatorResolver operatorResolver;

    @Override
    public List<CategoryVO> listCategories(int scope, CategoryQuery query) {
        int channel = normalizeChannel(query == null ? null : query.getChannel());
        List<DeliveryCategory> all = categoryMapper.selectList(new LambdaQueryWrapper<DeliveryCategory>()
                .eq(DeliveryCategory::getScope, scope)
                .eq(DeliveryCategory::getChannel, channel)
                .orderByAsc(DeliveryCategory::getSortOrder)
                .orderByAsc(DeliveryCategory::getId));
        if (all.isEmpty()) {
            return List.of();
        }
        Map<Long, Long> productCounts = productCountsByCategory(all.stream().map(DeliveryCategory::getId).toList());
        Map<Long, String> nameById = all.stream().collect(Collectors.toMap(DeliveryCategory::getId, DeliveryCategory::getName));
        String keyword = query == null || query.getKeyword() == null ? "" : query.getKeyword().trim();
        Long parentIdFilter = query == null ? null : query.getParentId();
        List<CategoryVO> result = new ArrayList<>();
        for (DeliveryCategory node : all) {
            if (parentIdFilter != null && !parentIdFilter.equals(node.getParentId())) {
                continue;
            }
            if (!keyword.isEmpty() && !contains(node.getName(), keyword) && !contains(node.getNameEn(), keyword)) {
                continue;
            }
            long childCount = all.stream().filter(child -> node.getId().equals(child.getParentId())).count();
            result.add(toCategoryVO(node, nameById.get(node.getParentId()), childCount,
                    productCounts.getOrDefault(node.getId(), 0L)));
        }
        return result;
    }

    @Override
    public CategoryVO createCategory(int scope, CategoryRequest request) {
        int channel = normalizeChannel(request.getChannel());
        DeliveryCategory parent = requireParent(scope, channel, request.getParentId(), null);
        int level = parent == null ? 1 : parent.getLevel() + 1;
        if (level > MAX_LEVEL) {
            throw new BusinessException(422, "分類最多支援三級");
        }
        assertCategoryNameUnique(scope, channel, request.getParentId(), request.getName(), null);
        DeliveryCategory node = new DeliveryCategory();
        node.setScope(scope);
        node.setChannel(channel);
        node.setParentId(request.getParentId());
        node.setLevel(level);
        node.setName(request.getName().trim());
        node.setNameEn(trimToNull(request.getNameEn()));
        node.setIcon(trimToNull(request.getIcon()));
        node.setSortOrder(request.getSortOrder() == null ? 0 : request.getSortOrder());
        node.setStatus(normalizeStatus(request.getStatus()));
        node.setUpdatedBy(operatorResolver.currentOperatorName());
        categoryMapper.insert(node);
        return toCategoryVO(node, parent == null ? null : parent.getName(), 0L, 0L);
    }

    @Override
    public CategoryVO updateCategory(int scope, Long id, CategoryRequest request) {
        DeliveryCategory node = requireCategory(scope, id);
        int channel = normalizeChannel(request.getChannel() == null ? node.getChannel() : request.getChannel());
        Long targetParent = request.getParentId();
        DeliveryCategory parent = requireParent(scope, channel, targetParent, id);
        int level = parent == null ? 1 : parent.getLevel() + 1;
        if (level > MAX_LEVEL) {
            throw new BusinessException(422, "分類最多支援三級");
        }
        // 改父级时先断环：新父级不能是自身或自身的后代，否则子树自引用、列表再也数不出来
        if (targetParent != null && !targetParent.equals(node.getParentId())) {
            assertNoCycle(scope, channel, id, targetParent);
        }
        assertCategoryNameUnique(scope, channel, targetParent, request.getName(), id);
        node.setChannel(channel);
        node.setParentId(targetParent);
        node.setLevel(level);
        node.setName(request.getName().trim());
        node.setNameEn(trimToNull(request.getNameEn()));
        node.setIcon(trimToNull(request.getIcon()));
        if (request.getSortOrder() != null) {
            node.setSortOrder(request.getSortOrder());
        }
        node.setStatus(normalizeStatus(request.getStatus()));
        node.setUpdatedBy(operatorResolver.currentOperatorName());
        categoryMapper.updateById(node);
        long childCount = categoryMapper.selectCount(new LambdaQueryWrapper<DeliveryCategory>()
                .eq(DeliveryCategory::getParentId, id));
        return toCategoryVO(node, parent == null ? null : parent.getName(), childCount, 0L);
    }

    @Override
    public void deleteCategory(int scope, Long id) {
        DeliveryCategory node = requireCategory(scope, id);
        long children = categoryMapper.selectCount(new LambdaQueryWrapper<DeliveryCategory>()
                .eq(DeliveryCategory::getParentId, id));
        if (children > 0) {
            throw new BusinessException(422, "該分類還有 " + children + " 個子分類，請先刪除子分類");
        }
        long products = productMapper.selectCount(new LambdaQueryWrapper<DeliveryProduct>()
                .eq(DeliveryProduct::getCategoryId, id));
        if (products > 0) {
            throw new BusinessException(422, "該分類下已有 " + products + " 個商品，不可刪除");
        }
        node.setUpdatedBy(operatorResolver.currentOperatorName());
        categoryMapper.deleteById(id);
    }

    @Override
    public List<TagVO> listTags(String keyword) {
        LambdaQueryWrapper<DeliveryTag> wrapper = new LambdaQueryWrapper<DeliveryTag>()
                .orderByAsc(DeliveryTag::getSortOrder)
                .orderByDesc(DeliveryTag::getId);
        if (StringUtils.hasText(keyword)) {
            String kw = keyword.trim();
            wrapper.and(w -> w.like(DeliveryTag::getNameZh, kw).or().like(DeliveryTag::getNameEn, kw));
        }
        List<DeliveryTag> tags = tagMapper.selectList(wrapper);
        if (tags.isEmpty()) {
            return List.of();
        }
        // 关联商品数：商品的 tag_ids 是 CSV，一次读出在内存里计数，避免每标签一次 LIKE 全表扫
        Map<Long, Long> counts = tagReferenceCounts(tags.stream().map(DeliveryTag::getId).collect(Collectors.toSet()));
        return tags.stream().map(tag -> toTagVO(tag, counts.getOrDefault(tag.getId(), 0L))).toList();
    }

    @Override
    public TagVO createTag(TagRequest request) {
        assertTagNameUnique(request.getNameZh(), null);
        DeliveryTag tag = new DeliveryTag();
        tag.setNameZh(request.getNameZh().trim());
        tag.setNameEn(trimToNull(request.getNameEn()));
        tag.setBorderColor(normalizeColor(request.getBorderColor(), "邊框顏色"));
        tag.setTextColor(normalizeColor(request.getTextColor(), "文字顏色"));
        tag.setSortOrder(request.getSortOrder() == null ? 0 : request.getSortOrder());
        tag.setStatus(normalizeStatus(request.getStatus()));
        tag.setUpdatedBy(operatorResolver.currentOperatorName());
        tagMapper.insert(tag);
        return toTagVO(tag, 0L);
    }

    @Override
    public TagVO updateTag(Long id, TagRequest request) {
        DeliveryTag tag = requireTag(id);
        assertTagNameUnique(request.getNameZh(), id);
        tag.setNameZh(request.getNameZh().trim());
        tag.setNameEn(trimToNull(request.getNameEn()));
        tag.setBorderColor(normalizeColor(request.getBorderColor(), "邊框顏色"));
        tag.setTextColor(normalizeColor(request.getTextColor(), "文字顏色"));
        if (request.getSortOrder() != null) {
            tag.setSortOrder(request.getSortOrder());
        }
        tag.setStatus(normalizeStatus(request.getStatus()));
        tag.setUpdatedBy(operatorResolver.currentOperatorName());
        tagMapper.updateById(tag);
        return toTagVO(tag, tagReferenceCounts(Set.of(id)).getOrDefault(id, 0L));
    }

    @Override
    public void deleteTag(Long id) {
        requireTag(id);
        long referenced = productMapper.selectCount(new LambdaQueryWrapper<DeliveryProduct>()
                .apply("FIND_IN_SET({0}, tag_ids) > 0", id));
        if (referenced > 0) {
            throw new BusinessException(422, "該標籤已被 " + referenced + " 個商品使用，請先解除關聯");
        }
        tagMapper.deleteById(id);
    }

    @Override
    public List<ParamVO> listParams(String keyword) {
        LambdaQueryWrapper<DeliveryParam> wrapper = new LambdaQueryWrapper<DeliveryParam>()
                .orderByAsc(DeliveryParam::getSortOrder)
                .orderByDesc(DeliveryParam::getId);
        if (StringUtils.hasText(keyword)) {
            wrapper.like(DeliveryParam::getName, keyword.trim());
        }
        return paramMapper.selectList(wrapper).stream().map(this::toParamVO).toList();
    }

    @Override
    public ParamVO createParam(ParamRequest request) {
        assertParamNameUnique(request.getName(), null);
        DeliveryParam param = new DeliveryParam();
        applyParam(param, request);
        param.setUpdatedBy(operatorResolver.currentOperatorName());
        paramMapper.insert(param);
        return toParamVO(param);
    }

    @Override
    public ParamVO updateParam(Long id, ParamRequest request) {
        DeliveryParam param = requireParam(id);
        assertParamNameUnique(request.getName(), id);
        applyParam(param, request);
        param.setUpdatedBy(operatorResolver.currentOperatorName());
        paramMapper.updateById(param);
        return toParamVO(param);
    }

    @Override
    public void deleteParam(Long id) {
        requireParam(id);
        paramMapper.deleteById(id);
    }

    private void applyParam(DeliveryParam param, ParamRequest request) {
        param.setName(request.getName().trim());
        List<String> options = request.getOptions() == null ? List.of() : request.getOptions().stream()
                .filter(StringUtils::hasText).map(String::trim).distinct().toList();
        if (options.size() > 50) {
            throw new BusinessException(422, "候選值最多 50 項");
        }
        param.setOptions(JsonUtils.toJson(options));
        param.setSortOrder(request.getSortOrder() == null ? 0 : request.getSortOrder());
        param.setRequired(request.getRequired() != null && request.getRequired() == 1 ? 1 : 0);
        param.setSearchable(request.getSearchable() != null && request.getSearchable() == 1 ? 1 : 0);
        param.setStatus(normalizeStatus(request.getStatus()));
    }

    /** 父级存在性 + 同域同频道校验（跨域挂父级会让一棵树里混进两种语义） */
    private DeliveryCategory requireParent(int scope, int channel, Long parentId, Long selfId) {
        if (parentId == null) {
            return null;
        }
        if (parentId.equals(selfId)) {
            throw new BusinessException(422, "不能將自身設為父級分類");
        }
        DeliveryCategory parent = categoryMapper.selectById(parentId);
        if (parent == null) {
            throw new BusinessException(404, "父級分類不存在");
        }
        if (parent.getScope() == null || parent.getScope() != scope
                || parent.getChannel() == null || parent.getChannel() != channel) {
            throw new BusinessException(422, "父級分類與當前分類域或頻道不一致");
        }
        return parent;
    }

    /** 新父级若位于自身子树内，改完就成环，此后任何一次取树都会漏掉整支子树 */
    private void assertNoCycle(int scope, int channel, Long id, Long targetParent) {
        List<DeliveryCategory> all = categoryMapper.selectList(new LambdaQueryWrapper<DeliveryCategory>()
                .eq(DeliveryCategory::getScope, scope)
                .eq(DeliveryCategory::getChannel, channel));
        Map<Long, Long> parentOf = all.stream()
                .filter(node -> node.getParentId() != null)
                .collect(Collectors.toMap(DeliveryCategory::getId, DeliveryCategory::getParentId, (a, b) -> a));
        Set<Long> visited = new HashSet<>();
        Deque<Long> cursor = new ArrayDeque<>();
        cursor.push(targetParent);
        while (!cursor.isEmpty()) {
            Long current = cursor.pop();
            if (current == null) {
                return;
            }
            if (current.equals(id)) {
                throw new BusinessException(422, "不能將分類移到自己的子分類下");
            }
            if (!visited.add(current)) {
                return;
            }
            cursor.push(parentOf.get(current));
        }
    }

    private Map<Long, Long> productCountsByCategory(List<Long> categoryIds) {
        if (categoryIds.isEmpty()) {
            return Map.of();
        }
        List<DeliveryProduct> products = productMapper.selectList(new LambdaQueryWrapper<DeliveryProduct>()
                .select(DeliveryProduct::getCategoryId)
                .in(DeliveryProduct::getCategoryId, categoryIds));
        return products.stream().collect(Collectors.groupingBy(DeliveryProduct::getCategoryId, Collectors.counting()));
    }

    private Map<Long, Long> tagReferenceCounts(Set<Long> tagIds) {
        List<DeliveryProduct> products = productMapper.selectList(new LambdaQueryWrapper<DeliveryProduct>()
                .select(DeliveryProduct::getTagIds)
                .isNotNull(DeliveryProduct::getTagIds));
        Map<Long, Long> counts = new java.util.HashMap<>();
        for (DeliveryProduct product : products) {
            for (String part : String.valueOf(product.getTagIds()).split(",")) {
                if (part.isBlank()) {
                    continue;
                }
                try {
                    Long tagId = Long.valueOf(part.trim());
                    if (tagIds.contains(tagId)) {
                        counts.merge(tagId, 1L, Long::sum);
                    }
                } catch (NumberFormatException ignored) {
                    // 脏数据只影响计数列，不能让列表整页报错
                }
            }
        }
        return counts;
    }

    private DeliveryCategory requireCategory(int scope, Long id) {
        DeliveryCategory node = id == null ? null : categoryMapper.selectById(id);
        if (node == null || node.getScope() == null || node.getScope() != scope) {
            throw new BusinessException(404, "分類不存在");
        }
        return node;
    }

    private void assertCategoryNameUnique(int scope, int channel, Long parentId, String name, Long excludeId) {
        LambdaQueryWrapper<DeliveryCategory> wrapper = new LambdaQueryWrapper<DeliveryCategory>()
                .eq(DeliveryCategory::getScope, scope)
                .eq(DeliveryCategory::getChannel, channel)
                .eq(DeliveryCategory::getName, name.trim());
        // 同级同名才判重：跨父级重名在源系统里是允许的（不同一级下都有「其他」）
        if (parentId == null) {
            wrapper.isNull(DeliveryCategory::getParentId);
        } else {
            wrapper.eq(DeliveryCategory::getParentId, parentId);
        }
        if (excludeId != null) {
            wrapper.ne(DeliveryCategory::getId, excludeId);
        }
        if (categoryMapper.selectCount(wrapper) > 0) {
            throw new BusinessException(422, "同一層級下已存在同名分類：" + name.trim());
        }
    }

    private DeliveryTag requireTag(Long id) {
        DeliveryTag tag = id == null ? null : tagMapper.selectById(id);
        if (tag == null) {
            throw new BusinessException(404, "標籤不存在");
        }
        return tag;
    }

    private void assertTagNameUnique(String name, Long excludeId) {
        LambdaQueryWrapper<DeliveryTag> wrapper = new LambdaQueryWrapper<DeliveryTag>()
                .eq(DeliveryTag::getNameZh, name.trim());
        if (excludeId != null) {
            wrapper.ne(DeliveryTag::getId, excludeId);
        }
        if (tagMapper.selectCount(wrapper) > 0) {
            throw new BusinessException(422, "標籤名稱已存在：" + name.trim());
        }
    }

    private DeliveryParam requireParam(Long id) {
        DeliveryParam param = id == null ? null : paramMapper.selectById(id);
        if (param == null) {
            throw new BusinessException(404, "參數不存在");
        }
        return param;
    }

    private void assertParamNameUnique(String name, Long excludeId) {
        LambdaQueryWrapper<DeliveryParam> wrapper = new LambdaQueryWrapper<DeliveryParam>()
                .eq(DeliveryParam::getName, name.trim());
        if (excludeId != null) {
            wrapper.ne(DeliveryParam::getId, excludeId);
        }
        if (paramMapper.selectCount(wrapper) > 0) {
            throw new BusinessException(422, "參數名稱已存在：" + name.trim());
        }
    }

    /** 颜色只接受 #RGB / #RRGGBB：这两列会直接写进内联样式，放开格式等于开 XSS 面 */
    private static String normalizeColor(String value, String label) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        String color = value.trim();
        if (!color.matches("^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")) {
            throw new BusinessException(422, label + "必須是 #RGB 或 #RRGGBB 十六進制顏色");
        }
        return color;
    }

    private static int normalizeChannel(Integer channel) {
        // 频道缺省取外卖：列表页不传频道时看的是外卖树，不是把两种频道混在一起
        return channel == null ? 1 : requireIn(channel, CHANNELS, "頻道");
    }

    private static int normalizeStatus(Integer status) {
        return status == null ? 1 : requireIn(status, STATUSES, "狀態");
    }

    private static int requireIn(Integer value, Set<Integer> allowed, String label) {
        if (value == null || !allowed.contains(value)) {
            throw new BusinessException(422, label + "取值非法");
        }
        return value;
    }

    private static boolean contains(String source, String keyword) {
        return source != null && source.contains(keyword);
    }

    private static String trimToNull(String text) {
        return StringUtils.hasText(text) ? text.trim() : null;
    }

    private static CategoryVO toCategoryVO(DeliveryCategory node, String parentName, long childCount, long productCount) {
        CategoryVO vo = new CategoryVO();
        vo.setId(node.getId());
        vo.setScope(node.getScope());
        vo.setChannel(node.getChannel());
        vo.setParentId(node.getParentId());
        vo.setParentName(parentName);
        vo.setLevel(node.getLevel());
        vo.setName(node.getName());
        vo.setNameEn(node.getNameEn());
        vo.setIcon(node.getIcon());
        vo.setSortOrder(node.getSortOrder());
        vo.setStatus(node.getStatus());
        vo.setChildCount(childCount);
        vo.setProductCount(productCount);
        vo.setUpdatedAt(DateTimeFormats.of(node.getUpdatedAt()));
        return vo;
    }

    private static TagVO toTagVO(DeliveryTag tag, long productCount) {
        TagVO vo = new TagVO();
        vo.setId(tag.getId());
        vo.setNameZh(tag.getNameZh());
        vo.setNameEn(tag.getNameEn());
        vo.setBorderColor(tag.getBorderColor());
        vo.setTextColor(tag.getTextColor());
        vo.setSortOrder(tag.getSortOrder());
        vo.setStatus(tag.getStatus());
        vo.setProductCount(productCount);
        vo.setUpdatedAt(DateTimeFormats.of(tag.getUpdatedAt()));
        return vo;
    }

    private ParamVO toParamVO(DeliveryParam param) {
        ParamVO vo = new ParamVO();
        vo.setId(param.getId());
        vo.setName(param.getName());
        vo.setOptions(JsonUtils.parseStringList(param.getOptions()));
        vo.setSortOrder(param.getSortOrder());
        vo.setRequired(param.getRequired());
        vo.setSearchable(param.getSearchable());
        vo.setStatus(param.getStatus());
        vo.setUpdatedAt(DateTimeFormats.of(param.getUpdatedAt()));
        return vo;
    }
}
