/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.security;

import com.mftb.admin.common.BusinessException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.util.StringUtils;

import java.util.List;

/**
 * 商家数据范围校验（S4）。
 * <p>规则只有一条：商家只能看到、只能操作**自己账号关联门店**的数据。
 * 平台会话（details 不是 {@link MerchantPrincipal}）一律直接放行——平台侧有自己的一套数据权限，
 * 这里不介入。
 * <p>「放行」的方向必须偏保守：门店编码为空、关联门店为空、编码不在关联列表里，一律 403；
 * 宁可让商家页面报错，也不能退化成「全部可见」。
 */
public final class MerchantDataScope {

    private MerchantDataScope() {
    }

    /** 当前请求的商家主体；平台会话或未登录返回 null */
    public static MerchantPrincipal current() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        Object details = authentication == null ? null : authentication.getDetails();
        return details instanceof MerchantPrincipal principal ? principal : null;
    }

    /** 商家会话下校验门店归属；平台会话放行 */
    public static void assertStoreAllowed(String storeCode) {
        MerchantPrincipal principal = current();
        if (principal == null) {
            return;
        }
        if (!StringUtils.hasText(storeCode) || !principal.storeCodes().contains(storeCode.trim())) {
            throw new BusinessException(403, "無權操作非本帳號關聯的門店");
        }
    }

    /** 商家会话下校验集团归属；平台会话放行。集团编码为空时不拦（由门店校验兜底） */
    public static void assertGroupAllowed(String groupCode) {
        MerchantPrincipal principal = current();
        if (principal == null || !StringUtils.hasText(groupCode)) {
            return;
        }
        if (!groupCode.trim().equals(principal.groupCode())) {
            throw new BusinessException(403, "無權操作其它集團的數據");
        }
    }

    /** 商家会话下校验品牌归属；平台会话放行。商家必须指定品牌且必须是关联门店的品牌 */
    public static void assertBrandAllowed(String brand) {
        MerchantPrincipal principal = current();
        if (principal == null) {
            return;
        }
        if (!StringUtils.hasText(brand) || principal.brands().stream().noneMatch(b -> b.equals(brand.trim()))) {
            throw new BusinessException(403, "無權查看非本帳號關聯門店的品牌數據");
        }
    }

    /** 商家会话下返回关联门店 id（用于列表查询收敛）；平台会话返回 null 表示不限制 */
    public static List<Long> allowedStoreIds() {
        MerchantPrincipal principal = current();
        return principal == null ? null : principal.storeIds();
    }

    /** 商家会话下返回关联门店编码；平台会话返回 null 表示不限制 */
    public static List<String> allowedStoreCodes() {
        MerchantPrincipal principal = current();
        return principal == null ? null : principal.storeCodes();
    }
}
