/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * 星星区域限制的大区分组口径（规则8）：与前端 AREA_TO_REGIONS 同源——
 * 1-5=澳門、6-11=氹仔（含路环/大学/酒店区）、其余及未维护=0 不参与限制。
 */
class AdSalesStarAreaGroupTest {

    @Test
    @DisplayName("澳門/氹仔分组与商圈枚举一致，珠海与空值不参与限制")
    void areaGroupsMatchRegionContract() {
        assertEquals(1, AdSalesStarServiceImpl.areaGroupOfRegion(1));
        assertEquals(1, AdSalesStarServiceImpl.areaGroupOfRegion(5));
        assertEquals(2, AdSalesStarServiceImpl.areaGroupOfRegion(6));
        assertEquals(2, AdSalesStarServiceImpl.areaGroupOfRegion(11));
        assertEquals(0, AdSalesStarServiceImpl.areaGroupOfRegion(12));
        assertEquals(0, AdSalesStarServiceImpl.areaGroupOfRegion(13));
        assertEquals(0, AdSalesStarServiceImpl.areaGroupOfRegion(null));
    }
}
