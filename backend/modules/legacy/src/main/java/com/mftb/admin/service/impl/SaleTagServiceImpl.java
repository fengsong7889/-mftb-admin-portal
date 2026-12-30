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
import com.mftb.admin.dto.SaleTagDTOs.AssignVO;
import com.mftb.admin.dto.SaleTagDTOs.OptionVO;
import com.mftb.admin.dto.SaleTagDTOs.TagRequest;
import com.mftb.admin.dto.SaleTagDTOs.TagVO;
import com.mftb.admin.entity.DeliveryProduct;
import com.mftb.admin.entity.GroupbuyProduct;
import com.mftb.admin.entity.SaleTag;
import com.mftb.admin.entity.SaleTagRel;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.DeliveryProductMapper;
import com.mftb.admin.mapper.GroupbuyProductMapper;
import com.mftb.admin.mapper.SaleTagMapper;
import com.mftb.admin.mapper.SaleTagRelMapper;
import com.mftb.admin.security.MerchantPrincipal;
import com.mftb.admin.service.MerchantPermissionService;
import com.mftb.admin.service.PermissionService;
import com.mftb.admin.service.SaleTagService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 商品售卖标签（独立词库）实现。
 * <p>安全边界：所有查询/写入强制按 bizChannel 过滤，赋值只接受本频道启用词条，上限 10、去重、
 * 存在性、商品归属均由服务端裁决；权限按「频道→业务线菜单」在 {@link #assertLine} 内复刻切面的
 * 平台/商家双路判定，越频道操作直接 403。
 */
@Service
@RequiredArgsConstructor
public class SaleTagServiceImpl implements SaleTagService {

    /** 单商品每频道最多绑定的售卖标签数（服务端裁决）。 */
    private static final int MAX_TAGS_PER_PRODUCT = 10;
    private static final Set<Integer> CHANNELS = Set.of(1, 2, 3);
    private static final Set<Integer> DICT_STATUSES = Set.of(1, 2);
    private static final int CHANNEL_DELIVERY = 1;
    private static final int CHANNEL_SUPERMARKET = 2;
    private static final int CHANNEL_GROUPBUY = 3;

    private final SaleTagMapper tagMapper;
    private final SaleTagRelMapper relMapper;
    private final DeliveryProductMapper deliveryProductMapper;
    private final GroupbuyProductMapper groupbuyProductMapper;
    private final OperatorResolver operatorResolver;
    private final PermissionService permissionService;

    /** 商家判定服务与切面一样按可选注入：缺它时商家分支一律拒绝（保守），平台分支不受影响。 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private MerchantPermissionService merchantPermissionService;

    /* ==================== 字典 ==================== */

    @Override
    public List<TagVO> listTags(int channel, String keyword) {
        assertChannel(channel);
        assertLine(channel, "view");
        List<SaleTag> tags = queryTags(channel, keyword, false);
        if (tags.isEmpty()) {
            return List.of();
        }
        Map<Long, Long> counts = referenceCounts(channel);
        return tags.stream().map(tag -> toTagVO(tag, counts.getOrDefault(tag.getId(), 0L))).toList();
    }

    @Override
    public List<OptionVO> listOptions(int channel, boolean includeDisabled, String keyword) {
        assertChannel(channel);
        assertLine(channel, "view");
        return queryTags(channel, keyword, includeDisabled).stream().map(this::toOption).toList();
    }

    private List<SaleTag> queryTags(int channel, String keyword, boolean includeDisabled) {
        LambdaQueryWrapper<SaleTag> wrapper = new LambdaQueryWrapper<SaleTag>()
                .eq(SaleTag::getBizChannel, channel)
                .orderByAsc(SaleTag::getSortOrder)
                .orderByAsc(SaleTag::getId);
        if (!includeDisabled) {
            wrapper.eq(SaleTag::getStatus, 1);
        }
        if (StringUtils.hasText(keyword)) {
            wrapper.like(SaleTag::getNameZh, keyword.trim());
        }
        return tagMapper.selectList(wrapper);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public TagVO createTag(int channel, TagRequest request) {
        assertChannel(channel);
        assertLine(channel, "create");
        String name = requireText(request == null ? null : request.getNameZh(), "標籤名稱");
        requireUniqueName(channel, name, null);
        SaleTag entity = new SaleTag();
        entity.setBizChannel(channel);
        entity.setNameZh(name);
        entity.setNameEn(trimToNull(request.getNameEn()));
        entity.setBgColor(trimToNull(request.getBgColor()));
        entity.setTextColor(trimToNull(request.getTextColor()));
        entity.setSortOrder(request.getSortOrder() == null ? 0 : request.getSortOrder());
        entity.setStatus(resolveStatus(request.getStatus(), 1));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        tagMapper.insert(entity);
        return toTagVO(entity, 0L);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public TagVO updateTag(Long id, TagRequest request) {
        SaleTag entity = requireTag(id);
        assertLine(entity.getBizChannel(), "edit");
        String name = requireText(request == null ? null : request.getNameZh(), "標籤名稱");
        requireUniqueName(entity.getBizChannel(), name, id);
        // 频道不可变：词条归属固定，改频道等于换业务线，须删后重建，避免存量赋值串线
        entity.setNameZh(name);
        entity.setNameEn(trimToNull(request.getNameEn()));
        entity.setBgColor(trimToNull(request.getBgColor()));
        entity.setTextColor(trimToNull(request.getTextColor()));
        if (request.getSortOrder() != null) {
            entity.setSortOrder(request.getSortOrder());
        }
        entity.setStatus(resolveStatus(request.getStatus(), entity.getStatus()));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        tagMapper.updateById(entity);
        long count = relMapper.selectCount(new LambdaQueryWrapper<SaleTagRel>().eq(SaleTagRel::getTagId, id));
        return toTagVO(entity, count);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteTag(Long id) {
        SaleTag entity = requireTag(id);
        assertLine(entity.getBizChannel(), "delete");
        long count = relMapper.selectCount(new LambdaQueryWrapper<SaleTagRel>().eq(SaleTagRel::getTagId, id));
        if (count > 0) {
            throw new BusinessException(422, "該標籤仍被 " + count + " 個商品綁定，請先解除綁定後再刪除");
        }
        tagMapper.deleteById(id);
    }

    /* ==================== 赋值 ==================== */

    @Override
    public AssignVO getAssignment(int channel, Long productId) {
        assertChannel(channel);
        assertLine(channel, "view");
        assertProductInChannel(channel, productId);
        return loadAssignment(channel, productId);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AssignVO replaceAssignment(int channel, Long productId, List<Long> tagIds) {
        assertChannel(channel);
        assertLine(channel, "edit");
        assertProductInChannel(channel, productId);
        List<Long> raw = tagIds == null ? List.of() : tagIds;
        if (raw.stream().anyMatch(Objects::isNull)) {
            throw new BusinessException(422, "商品標籤不能包含空值");
        }
        List<Long> distinct = raw.stream().distinct().toList();
        if (distinct.size() != raw.size()) {
            throw new BusinessException(422, "商品標籤不能重複選擇");
        }
        if (distinct.size() > MAX_TAGS_PER_PRODUCT) {
            throw new BusinessException(422, "單個商品最多綁定 " + MAX_TAGS_PER_PRODUCT + " 個售賣標籤");
        }
        if (!distinct.isEmpty()) {
            Map<Long, SaleTag> byId = tagMapper.selectBatchIds(distinct).stream()
                    .collect(Collectors.toMap(SaleTag::getId, t -> t));
            for (Long tagId : distinct) {
                SaleTag tag = byId.get(tagId);
                if (tag == null) {
                    throw new BusinessException(422, "售賣標籤不存在或已刪除: " + tagId);
                }
                if (!Objects.equals(tag.getBizChannel(), channel)) {
                    throw new BusinessException(422, "售賣標籤不屬於當前業務頻道: " + tagId);
                }
                if (!Integer.valueOf(1).equals(tag.getStatus())) {
                    throw new BusinessException(422, "售賣標籤已停用，不可綁定: " + tagId);
                }
            }
        }
        relMapper.delete(new LambdaQueryWrapper<SaleTagRel>()
                .eq(SaleTagRel::getBizChannel, channel)
                .eq(SaleTagRel::getProductId, productId));
        String operator = operatorResolver.currentOperatorName();
        int order = 0;
        for (Long tagId : distinct) {
            SaleTagRel rel = new SaleTagRel();
            rel.setBizChannel(channel);
            rel.setProductId(productId);
            rel.setTagId(tagId);
            rel.setSortOrder(order++);
            rel.setUpdatedBy(operator);
            relMapper.insert(rel);
        }
        return loadAssignment(channel, productId);
    }

    private AssignVO loadAssignment(int channel, Long productId) {
        List<SaleTagRel> rels = relMapper.selectList(new LambdaQueryWrapper<SaleTagRel>()
                .eq(SaleTagRel::getBizChannel, channel)
                .eq(SaleTagRel::getProductId, productId)
                .orderByAsc(SaleTagRel::getSortOrder)
                .orderByAsc(SaleTagRel::getId));
        AssignVO vo = new AssignVO();
        if (rels.isEmpty()) {
            vo.setTagIds(List.of());
            vo.setTags(List.of());
            return vo;
        }
        List<Long> tagIds = rels.stream().map(SaleTagRel::getTagId).toList();
        Map<Long, SaleTag> byId = tagMapper.selectBatchIds(tagIds).stream()
                .collect(Collectors.toMap(SaleTag::getId, t -> t));
        List<OptionVO> options = new ArrayList<>(tagIds.size());
        for (Long tagId : tagIds) {
            SaleTag tag = byId.get(tagId);
            if (tag != null) {
                options.add(toOption(tag));
            }
        }
        vo.setTagIds(tagIds);
        vo.setTags(options);
        return vo;
    }

    /* ==================== 校验与工具 ==================== */

    private void assertChannel(int channel) {
        if (!CHANNELS.contains(channel)) {
            throw new BusinessException(422, "業務頻道無效（僅支持 1=外賣 2=超市 3=團購）");
        }
    }

    /** 按「频道→业务线菜单」精确裁决，复刻 PermissionAspect 的平台/商家双路判定，越频道直接 403。 */
    private void assertLine(int channel, String action) {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        Object details = authentication == null ? null : authentication.getDetails();
        String menu = lineMenu(channel);
        if (details instanceof SysUser user) {
            if (!permissionService.hasPermission(user, menu, action)) {
                throw new BusinessException(403, "無該業務線商品標籤的操作權限");
            }
        } else if (details instanceof MerchantPrincipal merchant) {
            if (merchantPermissionService == null || !merchantPermissionService.hasPermission(merchant, menu, action)) {
                throw new BusinessException(403, "無該業務線商品標籤的操作權限");
            }
        } else {
            throw new BusinessException(403, "未獲取到登錄用戶");
        }
    }

    private static String lineMenu(int channel) {
        return switch (channel) {
            case CHANNEL_DELIVERY -> "delivery-product-list";
            case CHANNEL_SUPERMARKET -> "supermarket-product-list";
            case CHANNEL_GROUPBUY -> "groupbuy-product-list";
            default -> throw new BusinessException(422, "業務頻道無效");
        };
    }

    private void assertProductInChannel(int channel, Long productId) {
        if (productId == null) {
            throw new BusinessException(422, "商品ID不能為空");
        }
        boolean exists;
        if (channel == CHANNEL_GROUPBUY) {
            GroupbuyProduct product = groupbuyProductMapper.selectById(productId);
            exists = product != null;
        } else {
            exists = deliveryProductMapper.selectCount(new LambdaQueryWrapper<DeliveryProduct>()
                    .eq(DeliveryProduct::getId, productId)
                    .eq(DeliveryProduct::getChannel, channel)) > 0;
        }
        if (!exists) {
            throw new BusinessException(422, "商品不存在或不屬於當前業務頻道");
        }
    }

    private SaleTag requireTag(Long id) {
        SaleTag tag = id == null ? null : tagMapper.selectById(id);
        if (tag == null) {
            throw new BusinessException(404, "售賣標籤不存在");
        }
        return tag;
    }

    private void requireUniqueName(int channel, String name, Long excludeId) {
        LambdaQueryWrapper<SaleTag> wrapper = new LambdaQueryWrapper<SaleTag>()
                .eq(SaleTag::getBizChannel, channel)
                .eq(SaleTag::getNameZh, name);
        if (excludeId != null) {
            wrapper.ne(SaleTag::getId, excludeId);
        }
        if (tagMapper.selectCount(wrapper) > 0) {
            throw new BusinessException(422, "同一業務頻道下標籤名稱已存在");
        }
    }

    /** 引用计数按频道一次性取回分组，避免逐标签 count 的 N+1。 */
    private Map<Long, Long> referenceCounts(int channel) {
        Map<Long, Long> counts = new HashMap<>();
        relMapper.selectList(new LambdaQueryWrapper<SaleTagRel>()
                        .select(SaleTagRel::getTagId)
                        .eq(SaleTagRel::getBizChannel, channel))
                .forEach(rel -> counts.merge(rel.getTagId(), 1L, Long::sum));
        return counts;
    }

    private TagVO toTagVO(SaleTag tag, Long productCount) {
        TagVO vo = new TagVO();
        vo.setId(tag.getId());
        vo.setBizChannel(tag.getBizChannel());
        vo.setNameZh(tag.getNameZh());
        vo.setNameEn(tag.getNameEn());
        vo.setBgColor(tag.getBgColor());
        vo.setTextColor(tag.getTextColor());
        vo.setSortOrder(tag.getSortOrder());
        vo.setStatus(tag.getStatus());
        vo.setProductCount(productCount);
        return vo;
    }

    private OptionVO toOption(SaleTag tag) {
        OptionVO vo = new OptionVO();
        vo.setId(tag.getId());
        vo.setNameZh(tag.getNameZh());
        vo.setNameEn(tag.getNameEn());
        vo.setBgColor(tag.getBgColor());
        vo.setTextColor(tag.getTextColor());
        return vo;
    }

    private static String requireText(String value, String field) {
        if (!StringUtils.hasText(value)) {
            throw new BusinessException(422, field + "不能為空");
        }
        return value.trim();
    }

    private static String trimToNull(String value) {
        return StringUtils.hasText(value) ? value.trim() : null;
    }

    private static int resolveStatus(Integer requested, int fallback) {
        int status = requested == null ? fallback : requested;
        if (!DICT_STATUSES.contains(status)) {
            throw new BusinessException(422, "標籤狀態無效（僅支持 1=啟用 2=停用）");
        }
        return status;
    }
}
