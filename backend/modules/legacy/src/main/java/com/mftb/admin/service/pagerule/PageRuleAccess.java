/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.pagerule;

import com.mftb.admin.entity.SysUser;
import com.mftb.admin.service.PermissionService;

/**
 * 页面级规则说明的读权限裁决——主链路与协作层共用一份判定。
 *
 * <p>抽成独立类而不是各写一遍：主链路（{@link PageRuleService}）与批注/进度/浏览
 * （{@link PageRuleCollabService}）必须同进同退，两处口径一旦分叉，就会出现
 * 「能打开说明却加载不了批注」这类只有一半能用的界面。
 */
final class PageRuleAccess {

    private PageRuleAccess() {}

    /**
     * 有归属菜单时按菜单 {@code view} 判：能看这个菜单，就能看它的规则说明。
     *
     * <p>无归属菜单时回落到平台权限点 {@code page-rule-note:view}。触发场景是兄弟子路由
     * （/gift-add、/order-detail、/promotion-algorithm-add）——它们在 sys_menu 里没有对应行，
     * 而规则说明的目标受众本来就是研发与测试，不该为了读一个新增页的说明先去开一个不存在的菜单。
     *
     * <p>这里不接受前端自报 menuKey：归属一律由 {@link PageRuleStore#menuKeyOf(String)} 反查后
     * 落库，读时取库里的值。
     */
    static boolean canRead(PermissionService permissions, SysUser user, String menuKey) {
        String anchor = menuKey == null || menuKey.isBlank() ? PageRuleService.EDIT_MENU_KEY : menuKey;
        return permissions.hasPermission(user, anchor, PageRuleService.VIEW_ACTION);
    }
}
