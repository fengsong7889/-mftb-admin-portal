/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.GroupbuyProductVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.GroupbuyProduct;

import java.util.List;
import java.util.Map;

/**
 * 团购商品目录服务：商品推广购买链路的集团/商品候选与归属校验真源。
 */
public interface GroupbuyCatalogService {

    /** 集团候选：集团管理真实数据（biz_merchant_group）；传品牌时按有该品牌门店的集团过滤 */
    List<Map<String, String>> groups(String brand, String channel);

    /** 商品分页搜索：按品牌/集团/关键词过滤；返回含下架项（enabled 标记），由购买链路拒绝下架商品 */
    PageResult<GroupbuyProductVO> products(String brand, String groupCode, String keyword, long page, long size);

    /**
     * 归属校验（下单/加购安全边界，不信任前端）：每个商品编码必须存在于目录、
     * 属于该集团+品牌且在售，否则 422。返回 编码→实体，供服务端覆盖名称快照。
     */
    Map<String, GroupbuyProduct> requireOwned(String groupCode, String brand, List<String> productCodes);

    /**
     * 商品编码 → 可售（核销）门店全量，供订单详情/列表展示推广商品的核销范围。
     * <p>
     * 返回的是<b>当前</b>商品-门店绑定，不是成交时的范围快照：绑定变更会改变展示与按门店筛单
     * 的结果，但不改变订单的商品、金额与退款依据（那些走成交快照）。
     * <p>
     * 与购买页同一真源与同一口径（含其它集团门店，不按查看者集团收窄），否则列表与详情两处
     * 「适用门店」会漂移。目录里已不存在的编码（商品被删除）不占位，由调用方降级展示编码。
     */
    Map<String, List<GroupbuyProductVO.StoreRef>> storesByProductCodes(List<String> productCodes);
}
