/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.constant;

import java.util.Set;

/**
 * 角色作用域常量。
 * <p>
 * sys_role.role_scope 的唯一真值来源，落库为 TINYINT，严禁在业务代码里散落魔法数字。
 * 参考 SQL: backend/sql/378_merchant_role_scope.sql。
 * <p>
 * 两条取向：
 * ① 作用域<b>不是权限开关</b>，只决定哪个后台入口负责治理该角色（列表范围与可写范围），
 *    鉴权链路仍统一走 sys_role_menu / sys_role_system；
 * ② 缺省必须是 {@link #PLATFORM}——新列对存量角色一律按平台角色处理，
 *    不得让商家中台入口凭空拿到平台角色的可写句柄。
 */
public final class RoleScopes {

    private RoleScopes() {
    }

    /** 平台角色：由权限管理系统的角色管理/授权中心治理 */
    public static final int PLATFORM = 1;
    /** 商戶集團角色：由商家中台·集團權限入口治理（授权范围限 {@link #MERCHANT_GRANTABLE_SYSTEMS}） */
    public static final int MERCHANT_GROUP = 2;

    /** 全部合法取值 */
    public static final Set<Integer> ALL_SCOPES = Set.of(PLATFORM, MERCHANT_GROUP);

    /**
     * 商家侧入口（商家权限配置）可授菜单所属的系统白名单。
     * <p>2026-12-13 批次6 第二步定版：可授面为**外賣到家 / 團購到店 / 超市百貨 / 店鋪經營**四个系统，
     * 商家中台（merchant）移出——它是平台维护商家档案的主数据治理面（集团/门店/合同/品牌），
     * 授给商家员工等于把平台侧治理权发出去。
     * <p>为什么仍必须是显式白名单而不是「除平台系统外全部」：ads/search/finance/iam 等含平台运营与
     * 治理面，反向匹配一旦漏配就是提权面；新增商家可用系统必须显式登记在此。
     */
    public static final Set<String> MERCHANT_GRANTABLE_SYSTEMS =
            Set.of("delivery", "groupbuy", "supermarket", "seller");

    /** 缺省档位（未显式配置时按平台角色） */
    public static int orDefault(Integer scope) {
        return scope != null && ALL_SCOPES.contains(scope) ? scope : PLATFORM;
    }
}
