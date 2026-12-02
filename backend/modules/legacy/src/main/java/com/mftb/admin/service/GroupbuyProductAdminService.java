/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.GroupbuyProductDTOs;
import com.mftb.admin.dto.PageResult;

import java.time.LocalDate;
import java.util.List;

/**
 * 团购商品主数据服务（商品管理菜单真源）：
 * 商品ID服务端发号、字段白名单校验、可售门店绑定并反推集团/品牌归属。
 * 商品推广（/groupbuy/catalog）与本服务读写同一张 biz_groupbuy_product 表。
 */
public interface GroupbuyProductAdminService {

    /** 分页列表：品牌/集团/门店/关键词/类目/上架/销售状态/销售日期区间过滤 */
    PageResult<GroupbuyProductDTOs.ProductVO> list(String brand, String groupCode, String storeCode, String keyword,
                                                   String categoryCode, Integer listed, String saleStatus,
                                                   LocalDate saleDateFrom, LocalDate saleDateTo, long page, long size);

    /** 新增商品：服务端发号 productCode，忽略前端任何编码/集团/品牌传值 */
    GroupbuyProductDTOs.ProductVO create(GroupbuyProductDTOs.ProductRequest request);

    /** 编辑商品：productCode 不可变，其余字段白名单校验后覆盖 */
    GroupbuyProductDTOs.ProductVO update(Long id, GroupbuyProductDTOs.ProductRequest request);

    /** 逻辑删除商品并清理可售门店绑定 */
    void delete(Long id);

    /** 整批替换可售门店绑定：允许跨集团，集团/品牌快照由门店主数据反推 */
    GroupbuyProductDTOs.ProductVO updateStores(Long id, List<Long> storeIds);

    /** 启用中的类目树（扁平返回，前端按 parentId 建树；最多三级） */
    List<GroupbuyProductDTOs.GroupbuyCategoryVO> listCategories();
}
