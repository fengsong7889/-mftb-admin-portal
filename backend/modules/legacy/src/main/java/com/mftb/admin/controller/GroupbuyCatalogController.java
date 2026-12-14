/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.GroupbuyProductVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.service.GroupbuyCatalogService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 团购商品目录接口（商品推广购买链路的集团/商品候选真源）
 * <p>
 * 前端 waterfallCatalog 适配层商品分支切换至此；权限沿用广告销售菜单，
 * 目录只读，上下架走数据变更，不在本接口开放写入口。
 */
@RestController
@RequestMapping("/api/groupbuy/catalog")
@RequiredArgsConstructor
public class GroupbuyCatalogController {

    private final GroupbuyCatalogService catalogService;

    /** 集团候选：集团管理真实数据；传品牌时按有该品牌门店的集团过滤 */
    @GetMapping("/groups")
    @RequirePermission(menu = "ad-sales", anyOf = "promotion-sales-config")
    public Result<List<Map<String, String>>> groups(@RequestParam(required = false) String brand,
                                                    @RequestParam(required = false, defaultValue = "groupBuy") String channel) {
        // 商家会话只能按自己门店所属品牌查候选集团
        com.mftb.admin.security.MerchantDataScope.assertBrandAllowed(brand);
        return Result.success(catalogService.groups(brand, channel));
    }

    /**
     * 商品分页搜索：按品牌/集团/关键词过滤，返回含下架项（enabled 标记）。
     * <p>只读候选，除廣告銷售外还被「推廣訂單管理」的商品筛选下拉使用，
     * 故对 ad-sales 权限不足时回退校验 promotion-sales-config（OR 语义，默认仍拒绝），
     * 否则会出现页面能看订单、商品筛选项永远空白的口径分裂。
     */
    @GetMapping("/products")
    @RequirePermission(menu = "ad-sales", anyOf = "promotion-sales-config")
    public Result<PageResult<GroupbuyProductVO>> products(@RequestParam(required = false) String brand,
                                                          @RequestParam(required = false) String groupCode,
                                                          @RequestParam(required = false) String keyword,
                                                          @RequestParam(defaultValue = "1") long page,
                                                          @RequestParam(defaultValue = "20") long size) {
        return Result.success(catalogService.products(brand, groupCode, keyword, page, size));
    }
}
