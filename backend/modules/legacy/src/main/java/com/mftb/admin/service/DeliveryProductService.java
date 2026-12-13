/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.DeliveryProductDTOs.ProductQuery;
import com.mftb.admin.dto.DeliveryProductDTOs.ProductRequest;
import com.mftb.admin.dto.DeliveryProductDTOs.ProductVO;
import com.mftb.admin.dto.PageResult;

/**
 * 外卖到家商品服务（门店级 SKU）
 */
public interface DeliveryProductService {

    /** 分页查询商品 */
    PageResult<ProductVO> list(ProductQuery query);

    /** 商品详情 */
    ProductVO get(Long id);

    /** 新增商品：集团归属由门店反推 */
    ProductVO create(ProductRequest request);

    /** 编辑商品 */
    ProductVO update(Long id, ProductRequest request);

    /** 上架/下架：1=上架 2=下架 */
    ProductVO updateShelf(Long id, Integer shelfStatus);

    /** 审核：2=通过 3=驳回（只有待审核状态可审） */
    ProductVO audit(Long id, Integer auditStatus);

    /** 删除（逻辑删除） */
    void delete(Long id);
}
