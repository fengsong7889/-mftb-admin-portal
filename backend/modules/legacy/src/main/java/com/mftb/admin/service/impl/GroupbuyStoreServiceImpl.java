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
import com.mftb.admin.dto.GroupbuyStoreDTOs.CategoryNode;
import com.mftb.admin.dto.GroupbuyStoreDTOs.CategoryRequest;
import com.mftb.admin.dto.GroupbuyStoreDTOs.DistrictRequest;
import com.mftb.admin.dto.GroupbuyStoreDTOs.DistrictVO;
import com.mftb.admin.dto.GroupbuyStoreDTOs.FacilityRequest;
import com.mftb.admin.dto.GroupbuyStoreDTOs.FacilityVO;
import com.mftb.admin.dto.GroupbuyStoreDTOs.RefundReasonRequest;
import com.mftb.admin.dto.GroupbuyStoreDTOs.RefundReasonVO;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.GroupbuyDistrict;
import com.mftb.admin.entity.GroupbuyFacility;
import com.mftb.admin.entity.GroupbuyRefundReason;
import com.mftb.admin.entity.GroupbuyStoreCategory;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.GroupbuyDistrictMapper;
import com.mftb.admin.mapper.GroupbuyFacilityMapper;
import com.mftb.admin.mapper.GroupbuyRefundReasonMapper;
import com.mftb.admin.mapper.GroupbuyStoreCategoryMapper;
import com.mftb.admin.service.GroupbuyStoreService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 團購到店「門店管理域」实现
 * <p>四套字典都是平台级主数据：不分集团、不做租户过滤，但删除一律要判「是否仍被门店引用」，
 * 否则门店列表会出现指向已不存在字典项的悬空值。
 */
@Service
@RequiredArgsConstructor
public class GroupbuyStoreServiceImpl implements GroupbuyStoreService {

    /** 源系统限制三级分类，超过即拒绝，避免无限层树把列表页拖垮 */
    private static final int MAX_CATEGORY_LEVEL = 3;
    private static final Set<Integer> STATUSES = Set.of(1, 2);

    private final GroupbuyStoreCategoryMapper categoryMapper;
    private final GroupbuyDistrictMapper districtMapper;
    private final GroupbuyFacilityMapper facilityMapper;
    private final GroupbuyRefundReasonMapper refundReasonMapper;
    private final BizStoreMapper storeMapper;
    private final OperatorResolver operatorResolver;

    @Override
    public List<CategoryNode> listCategories(Long parentId, String keyword) {
        LambdaQueryWrapper<GroupbuyStoreCategory> wrapper = new LambdaQueryWrapper<GroupbuyStoreCategory>()
                .orderByAsc(GroupbuyStoreCategory::getSortOrder)
                .orderByAsc(GroupbuyStoreCategory::getId);
        if (parentId != null) {
            wrapper.eq(GroupbuyStoreCategory::getParentId, parentId);
        }
        if (StringUtils.hasText(keyword)) {
            wrapper.like(GroupbuyStoreCategory::getNameZh, keyword.trim());
        }
        List<GroupbuyStoreCategory> rows = categoryMapper.selectList(wrapper);
        if (parentId != null || StringUtils.hasText(keyword)) {
            // 下钻/搜索场景直接平铺返回，前端自行分组；整棵树才做嵌套
            return rows.stream().map(row -> toNode(row, countChildren(row.getId()))).toList();
        }
        return buildTree(rows);
    }

    /** 按 parentId 组装三级树（一次遍历建索引，不递归查库） */
    private List<CategoryNode> buildTree(List<GroupbuyStoreCategory> rows) {
        Map<Long, Integer> childCounts = countAllChildren();
        Map<Long, CategoryNode> index = new LinkedHashMap<>();
        for (GroupbuyStoreCategory row : rows) {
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

    private CategoryNode toNode(GroupbuyStoreCategory row, int childCount) {
        CategoryNode node = new CategoryNode();
        node.setId(row.getId());
        node.setParentId(row.getParentId());
        node.setLevel(row.getLevel());
        node.setNameZh(row.getNameZh());
        node.setNameEn(row.getNameEn());
        node.setMapIcon(row.getMapIcon());
        node.setMapRestIcon(row.getMapRestIcon());
        node.setSortOrder(row.getSortOrder());
        node.setStatus(row.getStatus());
        node.setChildCount(childCount);
        node.setCreatedAt(row.getCreatedAt());
        node.setUpdatedAt(row.getUpdatedAt());
        node.setChildren(new ArrayList<>());
        return node;
    }

    /** 子分类数一次分组统计：分类树整页返回，逐节点 count 会按节点数放大查询 */
    private Map<Long, Integer> countAllChildren() {
        Map<Long, Long> counts = categoryMapper.selectList(new LambdaQueryWrapper<GroupbuyStoreCategory>()
                        .select(GroupbuyStoreCategory::getParentId)
                        .isNotNull(GroupbuyStoreCategory::getParentId))
                .stream().map(GroupbuyStoreCategory::getParentId).filter(Objects::nonNull)
                .collect(Collectors.groupingBy(id -> id, Collectors.counting()));
        Map<Long, Integer> result = new HashMap<>();
        counts.forEach((id, count) -> result.put(id, count.intValue()));
        return result;
    }

    private int countChildren(Long id) {
        Long count = categoryMapper.selectCount(new LambdaQueryWrapper<GroupbuyStoreCategory>()
                .eq(GroupbuyStoreCategory::getParentId, id));
        return count == null ? 0 : count.intValue();
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public CategoryNode createCategory(CategoryRequest request) {
        String name = requireText(request.getNameZh(), "分類名稱");
        int level = 1;
        if (request.getParentId() != null) {
            GroupbuyStoreCategory parent = requireCategory(request.getParentId());
            level = parent.getLevel() + 1;
            if (level > MAX_CATEGORY_LEVEL) {
                throw new BusinessException(422, "分類最多支援 " + MAX_CATEGORY_LEVEL + " 級");
            }
        }
        requireUniqueCategoryName(request.getParentId(), name, null);
        GroupbuyStoreCategory entity = new GroupbuyStoreCategory();
        entity.setParentId(request.getParentId());
        entity.setLevel(level);
        entity.setNameZh(name);
        entity.setNameEn(trimToNull(request.getNameEn()));
        entity.setMapIcon(trimToNull(request.getMapIcon()));
        entity.setMapRestIcon(trimToNull(request.getMapRestIcon()));
        entity.setSortOrder(request.getSortOrder() == null ? nextCategorySort(request.getParentId()) : request.getSortOrder());
        entity.setStatus(resolveStatus(request.getStatus(), 1));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        categoryMapper.insert(entity);
        return toNode(entity, 0);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public CategoryNode updateCategory(Long id, CategoryRequest request) {
        GroupbuyStoreCategory entity = requireCategory(id);
        String name = requireText(request.getNameZh(), "分類名稱");
        Long parentId = request.getParentId();
        if (parentId != null && parentId.equals(id)) {
            throw new BusinessException(422, "不能把分類設為自己的子級");
        }
        int level = 1;
        if (parentId != null) {
            GroupbuyStoreCategory parent = requireCategory(parentId);
            level = parent.getLevel() + 1;
            // 换父级时整棵子树一起下沉，深度可能超限，必须按最大后代高度校验而不是只看自己
            if (level + maxDescendantDepth(entity.getId()) - 1 > MAX_CATEGORY_LEVEL) {
                throw new BusinessException(422, "移動後分類層級將超過 " + MAX_CATEGORY_LEVEL + " 級");
            }
        }
        requireUniqueCategoryName(parentId, name, id);
        entity.setParentId(parentId);
        entity.setLevel(level);
        entity.setNameZh(name);
        entity.setNameEn(trimToNull(request.getNameEn()));
        entity.setMapIcon(trimToNull(request.getMapIcon()));
        entity.setMapRestIcon(trimToNull(request.getMapRestIcon()));
        if (request.getSortOrder() != null) {
            entity.setSortOrder(request.getSortOrder());
        }
        entity.setStatus(resolveStatus(request.getStatus(), entity.getStatus()));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        categoryMapper.updateById(entity);
        // 层级变更后同步刷新子级 level（最多两级，直接按父链重算，不引入闭包表）
        if (parentId != null && !Objects.equals(parentId, levelOf(id))) {
            refreshChildLevels(entity.getId(), entity.getLevel() + 1);
        }
        return toNode(entity, countChildren(entity.getId()));
    }

    private Long levelOf(Long id) {
        GroupbuyStoreCategory row = categoryMapper.selectById(id);
        return row == null ? null : row.getParentId();
    }

    /** 该节点子树的最大相对深度（自身算 1） */
    private int maxDescendantDepth(Long id) {
        List<GroupbuyStoreCategory> all = categoryMapper.selectList(null);
        Map<Long, List<Long>> childrenOf = new HashMap<>();
        for (GroupbuyStoreCategory row : all) {
            if (row.getParentId() != null) {
                childrenOf.computeIfAbsent(row.getParentId(), k -> new ArrayList<>()).add(row.getId());
            }
        }
        int depth = 1;
        Deque<long[]> stack = new ArrayDeque<>();
        for (Long child : childrenOf.getOrDefault(id, List.of())) {
            stack.push(new long[]{child, 2});
        }
        while (!stack.isEmpty()) {
            long[] frame = stack.pop();
            depth = Math.max(depth, (int) frame[1]);
            for (Long child : childrenOf.getOrDefault(frame[0], List.of())) {
                stack.push(new long[]{child, frame[1] + 1});
            }
        }
        return depth;
    }

    /** 父级变更后把子孙 level 逐层下推（三级封顶，一次全表取数即可） */
    private void refreshChildLevels(Long parentId, int childLevel) {
        List<GroupbuyStoreCategory> all = categoryMapper.selectList(null);
        Map<Long, List<GroupbuyStoreCategory>> childrenOf = all.stream()
                .filter(row -> row.getParentId() != null)
                .collect(Collectors.groupingBy(GroupbuyStoreCategory::getParentId));
        Deque<Object[]> stack = new ArrayDeque<>();
        childrenOf.getOrDefault(parentId, List.of()).forEach(row -> stack.push(new Object[]{row, childLevel}));
        Set<Long> visited = new HashSet<>();
        while (!stack.isEmpty()) {
            Object[] frame = stack.pop();
            GroupbuyStoreCategory row = (GroupbuyStoreCategory) frame[0];
            int level = (Integer) frame[1];
            if (!visited.add(row.getId())) {
                continue;
            }
            row.setLevel(level);
            categoryMapper.updateById(row);
            childrenOf.getOrDefault(row.getId(), List.of()).forEach(child -> stack.push(new Object[]{child, level + 1}));
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public CategoryNode toggleCategory(Long id, Integer status) {
        GroupbuyStoreCategory entity = requireCategory(id);
        if (status == null || !STATUSES.contains(status)) {
            throw new BusinessException(422, "非法的狀態: " + status);
        }
        entity.setStatus(status);
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        categoryMapper.updateById(entity);
        return toNode(entity, countChildren(entity.getId()));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteCategory(Long id) {
        requireCategory(id);
        if (countChildren(id) > 0) {
            throw new BusinessException(422, "該分類下仍有子分類，請先刪除子分類");
        }
        Long bound = storeMapper.selectCount(new LambdaQueryWrapper<BizStore>()
                .eq(BizStore::getGroupbuyCategoryId, id));
        if (bound != null && bound > 0) {
            throw new BusinessException(422, "該分類仍被 " + bound + " 家門店使用，無法刪除");
        }
        categoryMapper.deleteById(id);
    }

    private GroupbuyStoreCategory requireCategory(Long id) {
        GroupbuyStoreCategory row = id == null ? null : categoryMapper.selectById(id);
        if (row == null) {
            throw new BusinessException(404, "分類不存在");
        }
        return row;
    }

    private void requireUniqueCategoryName(Long parentId, String name, Long excludeId) {
        Long exists = categoryMapper.selectCount(new LambdaQueryWrapper<GroupbuyStoreCategory>()
                .eq(parentId == null, GroupbuyStoreCategory::getParentId, null)
                .eq(parentId != null, GroupbuyStoreCategory::getParentId, parentId)
                .eq(GroupbuyStoreCategory::getNameZh, name)
                .ne(excludeId != null, GroupbuyStoreCategory::getId, excludeId));
        if (exists != null && exists > 0) {
            throw new BusinessException(422, "同一父級下已存在同名分類");
        }
    }

    private int nextCategorySort(Long parentId) {
        List<GroupbuyStoreCategory> siblings = categoryMapper.selectList(new LambdaQueryWrapper<GroupbuyStoreCategory>()
                .eq(parentId == null, GroupbuyStoreCategory::getParentId, null)
                .eq(parentId != null, GroupbuyStoreCategory::getParentId, parentId));
        return siblings.stream().map(GroupbuyStoreCategory::getSortOrder).filter(Objects::nonNull)
                .mapToInt(Integer::intValue).max().orElse(0) + 1;
    }

    @Override
    public List<DistrictVO> listDistricts(String keyword, Boolean status) {
        LambdaQueryWrapper<GroupbuyDistrict> wrapper = new LambdaQueryWrapper<GroupbuyDistrict>()
                .orderByAsc(GroupbuyDistrict::getSortOrder)
                .orderByAsc(GroupbuyDistrict::getId);
        if (StringUtils.hasText(keyword)) {
            String kw = keyword.trim();
            wrapper.and(w -> w.like(GroupbuyDistrict::getNameZh, kw).or().like(GroupbuyDistrict::getNameEn, kw)
                    .or().like(GroupbuyDistrict::getCity, kw));
        }
        if (status != null) {
            wrapper.eq(GroupbuyDistrict::getStatus, status);
        }
        List<GroupbuyDistrict> rows = districtMapper.selectList(wrapper);
        if (rows.isEmpty()) {
            return List.of();
        }
        Map<Long, Long> storeCounts = countStoresByDistrict(rows.stream().map(GroupbuyDistrict::getId)
                .collect(Collectors.toSet()));
        return rows.stream().map(row -> toDistrictVO(row, storeCounts.getOrDefault(row.getId(), 0L))).toList();
    }

    private DistrictVO toDistrictVO(GroupbuyDistrict row, Long storeCount) {
        DistrictVO vo = new DistrictVO();
        vo.setId(row.getId());
        vo.setCity(row.getCity());
        vo.setNameZh(row.getNameZh());
        vo.setNameEn(row.getNameEn());
        vo.setFloors(row.getFloors());
        vo.setMapRange(row.getMapRange());
        vo.setSortOrder(row.getSortOrder());
        vo.setStatus(row.getStatus());
        vo.setStoreCount(storeCount);
        vo.setCreatedAt(row.getCreatedAt());
        vo.setUpdatedAt(row.getUpdatedAt());
        return vo;
    }

    /** 空集合分支必须用 Collections.emptyMap()：不可变 Map.of() 对 get(null) 直接抛 NPE */
    private Map<Long, Long> countStoresByDistrict(Set<Long> districtIds) {
        if (districtIds.isEmpty()) {
            return java.util.Collections.emptyMap();
        }
        List<BizStore> stores = storeMapper.selectList(new LambdaQueryWrapper<BizStore>()
                .select(BizStore::getCustomDistrictId)
                .in(BizStore::getCustomDistrictId, districtIds));
        return stores.stream().map(BizStore::getCustomDistrictId).filter(Objects::nonNull)
                .collect(Collectors.groupingBy(id -> id, Collectors.counting()));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public DistrictVO createDistrict(DistrictRequest request) {
        String city = requireText(request.getCity(), "城市名稱");
        String name = requireText(request.getNameZh(), "商圈名稱");
        requireUniqueDistrict(city, name, null);
        GroupbuyDistrict entity = new GroupbuyDistrict();
        entity.setCity(city);
        entity.setNameZh(name);
        entity.setNameEn(trimToNull(request.getNameEn()));
        entity.setFloors(normalizeFloors(request.getFloors()));
        entity.setMapRange(trimToNull(request.getMapRange()));
        entity.setSortOrder(request.getSortOrder() == null ? nextDistrictSort() : request.getSortOrder());
        entity.setStatus(resolveStatus(request.getStatus(), 1));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        districtMapper.insert(entity);
        return toDistrictVO(entity, 0L);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public DistrictVO updateDistrict(Long id, DistrictRequest request) {
        GroupbuyDistrict entity = requireDistrict(id);
        String city = requireText(request.getCity(), "城市名稱");
        String name = requireText(request.getNameZh(), "商圈名稱");
        requireUniqueDistrict(city, name, id);
        entity.setCity(city);
        entity.setNameZh(name);
        entity.setNameEn(trimToNull(request.getNameEn()));
        entity.setFloors(normalizeFloors(request.getFloors()));
        entity.setMapRange(trimToNull(request.getMapRange()));
        if (request.getSortOrder() != null) {
            entity.setSortOrder(request.getSortOrder());
        }
        entity.setStatus(resolveStatus(request.getStatus(), entity.getStatus()));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        districtMapper.updateById(entity);
        return toDistrictVO(entity, countStoresByDistrict(Set.of(entity.getId())).getOrDefault(entity.getId(), 0L));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public DistrictVO toggleDistrict(Long id, Integer status) {
        GroupbuyDistrict entity = requireDistrict(id);
        if (status == null || !STATUSES.contains(status)) {
            throw new BusinessException(422, "非法的狀態: " + status);
        }
        // 幂等：已是目标状态直接返回，避免重复刷新 updatedBy 造成「谁改了商圈」的噪声
        if (status.equals(entity.getStatus())) {
            return toDistrictVO(entity, countStoresByDistrict(Set.of(id)).getOrDefault(id, 0L));
        }
        entity.setStatus(status);
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        districtMapper.updateById(entity);
        return toDistrictVO(entity, countStoresByDistrict(Set.of(id)).getOrDefault(id, 0L));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteDistrict(Long id) {
        requireDistrict(id);
        Long bound = storeMapper.selectCount(new LambdaQueryWrapper<BizStore>()
                .eq(BizStore::getCustomDistrictId, id));
        if (bound != null && bound > 0) {
            throw new BusinessException(422, "該商圈仍被 " + bound + " 家門店使用，無法刪除");
        }
        districtMapper.deleteById(id);
    }

    private GroupbuyDistrict requireDistrict(Long id) {
        GroupbuyDistrict row = id == null ? null : districtMapper.selectById(id);
        if (row == null) {
            throw new BusinessException(404, "商圈不存在");
        }
        return row;
    }

    private void requireUniqueDistrict(String city, String name, Long excludeId) {
        Long exists = districtMapper.selectCount(new LambdaQueryWrapper<GroupbuyDistrict>()
                .eq(GroupbuyDistrict::getCity, city)
                .eq(GroupbuyDistrict::getNameZh, name)
                .ne(excludeId != null, GroupbuyDistrict::getId, excludeId));
        if (exists != null && exists > 0) {
            throw new BusinessException(422, "同一城市下已存在同名商圈");
        }
    }

    private int nextDistrictSort() {
        return districtMapper.selectList(new LambdaQueryWrapper<GroupbuyDistrict>()
                        .select(GroupbuyDistrict::getSortOrder)).stream()
                .map(GroupbuyDistrict::getSortOrder).filter(Objects::nonNull)
                .mapToInt(Integer::intValue).max().orElse(0) + 1;
    }

    /** 楼层只允许字母数字组合（B1/F1/F2），挡掉把整段说明写进字典的脏值 */
    private static String normalizeFloors(String raw) {
        if (!StringUtils.hasText(raw)) {
            return null;
        }
        List<String> parts = new ArrayList<>();
        for (String part : raw.split("[,，]")) {
            String trimmed = part.trim();
            if (trimmed.isEmpty()) {
                continue;
            }
            if (!trimmed.matches("[A-Za-z0-9-]{1,8}")) {
                throw new BusinessException(422, "樓層格式非法：" + trimmed);
            }
            parts.add(trimmed.toUpperCase());
        }
        return parts.isEmpty() ? null : String.join(",", parts);
    }

    @Override
    public List<FacilityVO> listFacilities(String keyword) {
        LambdaQueryWrapper<GroupbuyFacility> wrapper = new LambdaQueryWrapper<GroupbuyFacility>()
                .orderByAsc(GroupbuyFacility::getSortOrder)
                .orderByAsc(GroupbuyFacility::getId);
        if (StringUtils.hasText(keyword)) {
            String kw = keyword.trim();
            wrapper.and(w -> w.like(GroupbuyFacility::getNameZh, kw).or().like(GroupbuyFacility::getNameEn, kw));
        }
        List<GroupbuyFacility> rows = facilityMapper.selectList(wrapper);
        if (rows.isEmpty()) {
            return List.of();
        }
        Map<Long, Long> counts = countStoresByFacility();
        return rows.stream().map(row -> toFacilityVO(row, counts.getOrDefault(row.getId(), 0L))).toList();
    }

    private FacilityVO toFacilityVO(GroupbuyFacility row, Long storeCount) {
        FacilityVO vo = new FacilityVO();
        vo.setId(row.getId());
        vo.setNameZh(row.getNameZh());
        vo.setNameEn(row.getNameEn());
        vo.setIcon(row.getIcon());
        vo.setSortOrder(row.getSortOrder());
        vo.setStatus(row.getStatus());
        vo.setStoreCount(storeCount);
        vo.setUpdatedAt(row.getUpdatedAt());
        return vo;
    }

    /**
     * 设施关联门店数：门店的 facility_ids 是 CSV，SQL 侧 LIKE 会把 id=1 匹配到 12，
     * 因此在 Java 里拆分计数。字典项与门店数都有限，成本可控。
     */
    private Map<Long, Long> countStoresByFacility() {
        List<BizStore> stores = storeMapper.selectList(new LambdaQueryWrapper<BizStore>()
                .select(BizStore::getFacilityIds)
                .isNotNull(BizStore::getFacilityIds));
        Map<Long, Long> counts = new HashMap<>();
        for (BizStore store : stores) {
            for (Long facilityId : parseIds(store.getFacilityIds())) {
                counts.merge(facilityId, 1L, Long::sum);
            }
        }
        return counts;
    }

    static List<Long> parseIds(String csv) {
        if (!StringUtils.hasText(csv)) {
            return List.of();
        }
        List<Long> ids = new ArrayList<>();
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
    @Transactional(rollbackFor = Exception.class)
    public FacilityVO createFacility(FacilityRequest request) {
        String name = requireText(request.getNameZh(), "設施名稱");
        requireUniqueFacility(name, null);
        GroupbuyFacility entity = new GroupbuyFacility();
        entity.setNameZh(name);
        entity.setNameEn(trimToNull(request.getNameEn()));
        entity.setIcon(trimToNull(request.getIcon()));
        entity.setSortOrder(request.getSortOrder() == null ? nextFacilitySort() : request.getSortOrder());
        entity.setStatus(resolveStatus(request.getStatus(), 1));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        facilityMapper.insert(entity);
        return toFacilityVO(entity, 0L);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public FacilityVO updateFacility(Long id, FacilityRequest request) {
        GroupbuyFacility entity = requireFacility(id);
        String name = requireText(request.getNameZh(), "設施名稱");
        requireUniqueFacility(name, id);
        entity.setNameZh(name);
        entity.setNameEn(trimToNull(request.getNameEn()));
        entity.setIcon(trimToNull(request.getIcon()));
        if (request.getSortOrder() != null) {
            entity.setSortOrder(request.getSortOrder());
        }
        entity.setStatus(resolveStatus(request.getStatus(), entity.getStatus()));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        facilityMapper.updateById(entity);
        return toFacilityVO(entity, countStoresByFacility().getOrDefault(id, 0L));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteFacility(Long id) {
        requireFacility(id);
        Long bound = countStoresByFacility().get(id);
        if (bound != null && bound > 0) {
            throw new BusinessException(422, "該設施仍被 " + bound + " 家門店使用，無法刪除");
        }
        facilityMapper.deleteById(id);
    }

    @Override
    public Map<Long, String> facilityNames() {
        Map<Long, String> names = new HashMap<>();
        facilityMapper.selectList(null).forEach(facility -> names.put(facility.getId(), facility.getNameZh()));
        return names;
    }

    private GroupbuyFacility requireFacility(Long id) {
        GroupbuyFacility row = id == null ? null : facilityMapper.selectById(id);
        if (row == null) {
            throw new BusinessException(404, "設施不存在");
        }
        return row;
    }

    private void requireUniqueFacility(String name, Long excludeId) {
        Long exists = facilityMapper.selectCount(new LambdaQueryWrapper<GroupbuyFacility>()
                .eq(GroupbuyFacility::getNameZh, name)
                .ne(excludeId != null, GroupbuyFacility::getId, excludeId));
        if (exists != null && exists > 0) {
            throw new BusinessException(422, "已存在同名設施");
        }
    }

    private int nextFacilitySort() {
        return facilityMapper.selectList(new LambdaQueryWrapper<GroupbuyFacility>()
                        .select(GroupbuyFacility::getSortOrder)).stream()
                .map(GroupbuyFacility::getSortOrder).filter(Objects::nonNull)
                .mapToInt(Integer::intValue).max().orElse(0) + 1;
    }

    @Override
    public List<RefundReasonVO> listRefundReasons(String keyword) {
        LambdaQueryWrapper<GroupbuyRefundReason> wrapper = new LambdaQueryWrapper<GroupbuyRefundReason>()
                .orderByAsc(GroupbuyRefundReason::getSortOrder)
                .orderByDesc(GroupbuyRefundReason::getId);
        if (StringUtils.hasText(keyword)) {
            String kw = keyword.trim();
            wrapper.and(w -> w.like(GroupbuyRefundReason::getNameZh, kw)
                    .or().like(GroupbuyRefundReason::getNameEn, kw));
        }
        return refundReasonMapper.selectList(wrapper).stream().map(GroupbuyStoreServiceImpl::toRefundVO).toList();
    }

    private static RefundReasonVO toRefundVO(GroupbuyRefundReason row) {
        RefundReasonVO vo = new RefundReasonVO();
        vo.setId(row.getId());
        vo.setNameZh(row.getNameZh());
        vo.setNameEn(row.getNameEn());
        vo.setCategory(row.getCategory());
        vo.setSortOrder(row.getSortOrder());
        vo.setCreatedAt(row.getCreatedAt());
        vo.setUpdatedAt(row.getUpdatedAt());
        return vo;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public RefundReasonVO createRefundReason(RefundReasonRequest request) {
        String name = requireText(request.getNameZh(), "退款原因");
        requireUniqueRefundReason(name, null);
        GroupbuyRefundReason entity = new GroupbuyRefundReason();
        entity.setNameZh(name);
        entity.setNameEn(trimToNull(request.getNameEn()));
        entity.setCategory(trimToNull(request.getCategory()));
        entity.setSortOrder(request.getSortOrder() == null ? 0 : request.getSortOrder());
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        refundReasonMapper.insert(entity);
        return toRefundVO(entity);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public RefundReasonVO updateRefundReason(Long id, RefundReasonRequest request) {
        GroupbuyRefundReason entity = requireRefundReason(id);
        String name = requireText(request.getNameZh(), "退款原因");
        requireUniqueRefundReason(name, id);
        entity.setNameZh(name);
        entity.setNameEn(trimToNull(request.getNameEn()));
        entity.setCategory(trimToNull(request.getCategory()));
        if (request.getSortOrder() != null) {
            entity.setSortOrder(request.getSortOrder());
        }
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        refundReasonMapper.updateById(entity);
        return toRefundVO(entity);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteRefundReason(Long id) {
        requireRefundReason(id);
        refundReasonMapper.deleteById(id);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteRefundReasons(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            throw new BusinessException(422, "請選擇要刪除的退款原因");
        }
        // 先逐条确认存在再批量删：删到一半才发现不存在会留下半成功状态
        Set<Long> distinct = new HashSet<>(ids);
        for (Long id : distinct) {
            requireRefundReason(id);
        }
        refundReasonMapper.deleteByIds(distinct);
    }

    private GroupbuyRefundReason requireRefundReason(Long id) {
        GroupbuyRefundReason row = id == null ? null : refundReasonMapper.selectById(id);
        if (row == null) {
            throw new BusinessException(404, "退款原因不存在");
        }
        return row;
    }

    private void requireUniqueRefundReason(String name, Long excludeId) {
        Long exists = refundReasonMapper.selectCount(new LambdaQueryWrapper<GroupbuyRefundReason>()
                .eq(GroupbuyRefundReason::getNameZh, name)
                .ne(excludeId != null, GroupbuyRefundReason::getId, excludeId));
        if (exists != null && exists > 0) {
            throw new BusinessException(422, "已存在同名退款原因");
        }
    }

    private static int resolveStatus(Integer requested, Integer fallback) {
        if (requested == null) {
            return fallback == null ? 1 : fallback;
        }
        if (!STATUSES.contains(requested)) {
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
