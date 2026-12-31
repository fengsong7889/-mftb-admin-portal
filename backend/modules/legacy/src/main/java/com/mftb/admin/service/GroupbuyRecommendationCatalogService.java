/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.entity.GroupbuyProduct;

import java.time.LocalDate;
import java.util.List;

/** 团购交互式推荐候选目录：同品类商品与适用门店资格的统一查询入口。 */
public interface GroupbuyRecommendationCatalogService {
    /**
     * 按锚点商品的类目层级筛选同品类可售商品。
     *
     * @param brand              品牌
     * @param anchorProductCode  被点击商品编码
     * @param categoryMatchLevel primary/secondary/tertiary
     * @param regionAreas        macau/taipa 非空子集
     * @param businessDate       业务日期，便于测试与跨时区调用
     */
    List<GroupbuyProduct> sameCategoryProducts(String brand, String anchorProductCode,
                                               String categoryMatchLevel, List<String> regionAreas,
                                               LocalDate businessDate);
}
