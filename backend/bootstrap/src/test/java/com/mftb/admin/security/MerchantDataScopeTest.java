/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.security;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.entity.SysUser;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * 商家数据范围（S4）。
 * <p>两个方向都要钉住：商家会话下越界必须 403；平台会话必须完全不受影响——
 * 这条链路一旦误伤平台侧，广告销售与门店管理会整片报错。
 */
class MerchantDataScopeTest {

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    private void loginAs(Object details) {
        UsernamePasswordAuthenticationToken authentication =
                new UsernamePasswordAuthenticationToken("someone", null, List.of());
        authentication.setDetails(details);
        SecurityContextHolder.getContext().setAuthentication(authentication);
    }

    private static MerchantPrincipal merchant(List<String> storeCodes, List<String> brands) {
        return new MerchantPrincipal(7L, "mg_user", "張三", 3L, "G001", 9L,
                List.of(11L), storeCodes, brands);
    }

    @Test
    @DisplayName("平台会话一律放行，列表收敛返回 null 表示不过滤")
    void platformSessionIsUntouched() {
        loginAs(new SysUser());

        assertDoesNotThrow(() -> MerchantDataScope.assertStoreAllowed("MD000999"));
        assertDoesNotThrow(() -> MerchantDataScope.assertGroupAllowed("G999"));
        assertDoesNotThrow(() -> MerchantDataScope.assertBrandAllowed("任意品牌"));
        assertNull(MerchantDataScope.allowedStoreIds());
        assertNull(MerchantDataScope.allowedStoreCodes());
    }

    @Test
    @DisplayName("商家只能操作关联门店：别的门店、空值、空白一律 403")
    void merchantCannotTouchOtherStores() {
        loginAs(merchant(List.of("MD000001"), List.of("品牌A")));

        assertDoesNotThrow(() -> MerchantDataScope.assertStoreAllowed("MD000001"));
        assertEquals(403, assertThrows(BusinessException.class,
                () -> MerchantDataScope.assertStoreAllowed("MD000002")).getCode());
        assertEquals(403, assertThrows(BusinessException.class,
                () -> MerchantDataScope.assertStoreAllowed(null)).getCode());
        assertEquals(403, assertThrows(BusinessException.class,
                () -> MerchantDataScope.assertStoreAllowed("  ")).getCode());
    }

    @Test
    @DisplayName("没有任何关联门店时一律拒绝，而不是退化成全部可见")
    void merchantWithoutStoresSeesNothing() {
        // 关联门店为空：门店 id、编码、品牌三个列表都为空
        loginAs(new MerchantPrincipal(7L, "mg_user", "張三", 3L, "G001", 9L,
                List.of(), List.of(), List.of()));

        assertEquals(403, assertThrows(BusinessException.class,
                () -> MerchantDataScope.assertStoreAllowed("MD000001")).getCode());
        assertEquals(403, assertThrows(BusinessException.class,
                () -> MerchantDataScope.assertBrandAllowed("品牌A")).getCode());
        assertEquals(List.of(), MerchantDataScope.allowedStoreIds());
        assertEquals(List.of(), MerchantDataScope.allowedStoreCodes());
    }

    @Test
    @DisplayName("跨集团与跨品牌一律 403；集团为空时不拦，由门店校验兜底")
    void merchantCannotCrossGroupOrBrand() {
        loginAs(merchant(List.of("MD000001"), List.of("品牌A")));

        assertDoesNotThrow(() -> MerchantDataScope.assertGroupAllowed("G001"));
        assertDoesNotThrow(() -> MerchantDataScope.assertGroupAllowed(null));
        assertEquals(403, assertThrows(BusinessException.class,
                () -> MerchantDataScope.assertGroupAllowed("G002")).getCode());
        assertDoesNotThrow(() -> MerchantDataScope.assertBrandAllowed("品牌A"));
        assertEquals(403, assertThrows(BusinessException.class,
                () -> MerchantDataScope.assertBrandAllowed("品牌B")).getCode());
        assertEquals(403, assertThrows(BusinessException.class,
                () -> MerchantDataScope.assertBrandAllowed(null)).getCode());
    }
}
