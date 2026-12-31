/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.support;

import com.mftb.admin.entity.GroupbuyCategory;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/** 团购商品类目树公共计算：推荐候选与商品管理共用同一套子树口径。 */
public final class GroupbuyCategorySupport {
    private GroupbuyCategorySupport() { }

    /**
     * 从根编码展开自身及全部子孙；根编码不在启用树时回落单码，兼容存量脏数据。
     * 层级由数据库 CHECK 限制为最多三级，这里只按 parentId 广度遍历。
     */
    public static List<String> expandSubtree(List<GroupbuyCategory> activeCategories, String rootCode) {
        GroupbuyCategory root = activeCategories.stream()
                .filter(c -> rootCode.equals(c.getCategoryCode())).findFirst().orElse(null);
        if (root == null) return List.of(rootCode);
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

    /**
     * 取锚点类目在目标层级上的祖先编码；锚点本身比目标层级更粗时回落锚点精确编码，
     * 避免把“二级匹配”静默扩大成整棵一级类目树。
     */
    public static String resolveCategoryAtLevel(List<GroupbuyCategory> activeCategories,
                                                String categoryCode, int targetLevel) {
        Map<String, GroupbuyCategory> byCode = activeCategories.stream()
                .collect(Collectors.toMap(GroupbuyCategory::getCategoryCode, Function.identity(), (a, b) -> a));
        Map<Long, GroupbuyCategory> byId = activeCategories.stream()
                .filter(c -> c.getId() != null)
                .collect(Collectors.toMap(GroupbuyCategory::getId, Function.identity(), (a, b) -> a));
        GroupbuyCategory current = byCode.get(categoryCode);
        if (current == null) return categoryCode;
        while (current != null && current.getLevel() != null && current.getLevel() > targetLevel) {
            current = current.getParentId() == null ? null : byId.get(current.getParentId());
        }
        if (current == null || current.getLevel() == null || current.getLevel() < targetLevel) return categoryCode;
        return current.getCategoryCode();
    }
}
