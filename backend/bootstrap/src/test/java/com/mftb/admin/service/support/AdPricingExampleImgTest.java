/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
package com.mftb.admin.service.support;

import com.mftb.admin.common.BusinessException;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class AdPricingExampleImgTest {

    @Test
    void acceptsOnlyGeneratedObjectKeys() {
        String key = "ad-display/" + "a".repeat(64) + ".png";
        assertEquals(key, AdPricingExampleImg.normalize("  " + key + "  "));
        assertNull(AdPricingExampleImg.normalize("   "));
        assertThrows(BusinessException.class, () -> AdPricingExampleImg.normalize("https://example.com/image.png"));
        assertThrows(BusinessException.class, () -> AdPricingExampleImg.normalize("doc/other.png"));
    }
}
