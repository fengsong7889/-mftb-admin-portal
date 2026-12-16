/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.security;

import java.util.List;

/**
 * 商家令牌可访问的接口路径白名单（批次6 第二步 S3b）。
 * <p>为什么需要它：平台侧有一批接口只要求「已登录」而不带 {@code @RequirePermission}，
 * 商家令牌一旦通过鉴权就能碰到它们。白名单把商家令牌的可达面钉死在业务系统接口上，
 * 其余一律 403——这是「商家与平台双向隔离」里商家这一侧的硬边界。
 * <p>新增商家可用系统时必须在这里补前缀；漏了表现为商家页面整片 403，属于可发现的失败。
 * <p>2026-12-14 用户定版：员工账号只登录店鋪經營，外賣/團購/超市三个业务系统的接口不再对商家令牌开放；
 * 放行的前缀是「买广告」链路实际用到的那几组，逐条列出而不是整段放开。
 */
public final class MerchantPathGuard {

    private static final List<String> ALLOWED_PREFIXES = List.of(
            "/api/merchant-auth/",
            "/api/menus/",
            // 店鋪經營（買廣告）鏈路實際調用的接口：廣告銷售/定價、門店、贈送天數、賬戶餘額，
            // 以及團購商品目錄分組（只放行這一個只讀子路徑，不放開整個團購業務）
            "/api/ad/",
            "/api/stores/",
            "/api/gifts/",
            "/api/fin/",
            "/api/groupbuy/catalog/",
            // 顶栏语言切换只需要两条只读接口：已启用语言清单 + 语言包。
            // 不整段放开 /api/translations/：翻译列表、导入、机翻、覆盖率这些写接口与运营接口
            // 靠 @RequirePermission(translation-manage) 拦，商家角色未授 → 切面照样 403。
            // 2026-12-16 商家端补顶栏时发现：漏这两条会让语言下拉整片空白，用户当成故障。
            "/api/translations/languages",
            "/api/translations/bundle"
    );

    /** 精确放行的路径：门店列表本身就是 /api/stores，没有子路径 */
    private static final List<String> ALLOWED_EXACT_PATHS = List.of("/api/stores");

    private MerchantPathGuard() {
    }

    public static boolean isAllowed(String requestUri) {
        if (requestUri == null) {
            return false;
        }
        return ALLOWED_EXACT_PATHS.contains(requestUri)
                || ALLOWED_PREFIXES.stream().anyMatch(requestUri::startsWith);
    }

    public static List<String> allowedPrefixes() {
        return ALLOWED_PREFIXES;
    }
}
