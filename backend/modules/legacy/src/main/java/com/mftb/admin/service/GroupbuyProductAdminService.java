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

    /** 编辑表单回显：按ID取单个商品（不靠列表翻页或路由 state 传记录，刷新与直链进页仍能加载） */
    GroupbuyProductDTOs.ProductVO get(Long id);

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

    /**
     * 上架/下架（商家中台批次3 团购到店菜单使用）。
     * <p>单独开一个入口而不让前端走整量 update：上下架是高频动作，
     * 拼完整商品体会把价格/库存意外写回，也会把并发编辑的字段拉回旧值。
     */
    GroupbuyProductDTOs.ProductVO setListed(Long id, Integer enabled);

    /** 复制商品：沿用源商品内容，重发商品ID 且默认下架，避免复制品直接上线 */
    GroupbuyProductDTOs.ProductVO copy(Long id);
}
