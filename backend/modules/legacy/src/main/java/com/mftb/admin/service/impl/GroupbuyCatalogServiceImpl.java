/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.GroupbuyProductVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.GroupbuyProduct;
import com.mftb.admin.mapper.GroupbuyProductMapper;
import com.mftb.admin.service.GroupbuyCatalogService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 团购商品目录服务实现。
 * <p>
 * 目录表 biz_groupbuy_product 是商品推广售卖资格与归属校验的真源：
 * 下单/加购必须经 requireOwned 裁决商品存在、属于该集团+品牌且在售，
 * 商品名称快照一律以目录为准覆盖前端传值（前端不可信）。
 */
@Service
@RequiredArgsConstructor
public class GroupbuyCatalogServiceImpl implements GroupbuyCatalogService {

    private static final String DEFAULT_CHANNEL = "groupBuy";

    private final GroupbuyProductMapper productMapper;

    @Override
    public List<Map<String, String>> groups(String brand, String channel) {
        LambdaQueryWrapper<GroupbuyProduct> wrapper = new LambdaQueryWrapper<GroupbuyProduct>()
                .eq(GroupbuyProduct::getEnabled, 1)
                .eq(GroupbuyProduct::getChannel, StringUtils.hasText(channel) ? channel : DEFAULT_CHANNEL);
        if (StringUtils.hasText(brand)) {
            wrapper.eq(GroupbuyProduct::getBrand, brand);
        }
        Map<String, String> distinct = new LinkedHashMap<>();
        for (GroupbuyProduct product : productMapper.selectList(wrapper)) {
            if (StringUtils.hasText(product.getGroupCode())) {
                distinct.putIfAbsent(product.getGroupCode(),
                        StringUtils.hasText(product.getGroupName()) ? product.getGroupName() : product.getGroupCode());
            }
        }
        List<Map<String, String>> groups = new ArrayList<>();
        distinct.forEach((code, name) -> groups.add(Map.of("groupCode", code, "groupName", name)));
        return groups;
    }

    @Override
    public PageResult<GroupbuyProductVO> products(String brand, String groupCode, String keyword, long page, long size) {
        page = PageResult.normalizePage(page);
        size = PageResult.normalizeSize(size);
        LambdaQueryWrapper<GroupbuyProduct> wrapper = new LambdaQueryWrapper<GroupbuyProduct>()
                .eq(GroupbuyProduct::getChannel, DEFAULT_CHANNEL);
        if (StringUtils.hasText(brand)) wrapper.eq(GroupbuyProduct::getBrand, brand);
        if (StringUtils.hasText(groupCode)) wrapper.eq(GroupbuyProduct::getGroupCode, groupCode);
        if (StringUtils.hasText(keyword)) wrapper.like(GroupbuyProduct::getProductName, keyword.trim());
        wrapper.orderByDesc(GroupbuyProduct::getEnabled).orderByAsc(GroupbuyProduct::getId);
        Page<GroupbuyProduct> result = productMapper.selectPage(new Page<>(page, size), wrapper);
        return new PageResult<>(result.getRecords().stream().map(GroupbuyCatalogServiceImpl::toVO).toList(),
                result.getTotal());
    }

    @Override
    public Map<String, GroupbuyProduct> requireOwned(String groupCode, String brand, List<String> productCodes) {
        if (productCodes.isEmpty()) {
            return Map.of();
        }
        Map<String, GroupbuyProduct> byCode = new LinkedHashMap<>();
        for (GroupbuyProduct product : productMapper.selectList(new LambdaQueryWrapper<GroupbuyProduct>()
                .in(GroupbuyProduct::getProductCode, productCodes))) {
            byCode.put(product.getProductCode(), product);
        }
        for (String code : productCodes) {
            GroupbuyProduct product = byCode.get(code);
            if (product == null) {
                throw new BusinessException(422, "商品不存在於团购目录: " + code);
            }
            if (!product.getGroupCode().equals(groupCode) || !product.getBrand().equals(brand)) {
                throw new BusinessException(422, "商品不屬於所選集團/品牌: " + code);
            }
            if (product.getEnabled() == null || product.getEnabled() != 1) {
                throw new BusinessException(422, "商品已下架，無法投放: " + code);
            }
        }
        return byCode;
    }

    private static GroupbuyProductVO toVO(GroupbuyProduct entity) {
        GroupbuyProductVO vo = new GroupbuyProductVO();
        vo.setProductCode(entity.getProductCode());
        vo.setProductName(entity.getProductName());
        vo.setBrand(entity.getBrand());
        vo.setGroupCode(entity.getGroupCode());
        vo.setGroupName(entity.getGroupName());
        vo.setCategoryCode(entity.getCategoryCode());
        vo.setCategoryName(entity.getCategoryName());
        vo.setPrice(entity.getPrice());
        vo.setOriginPrice(entity.getOriginPrice());
        vo.setMonthlySales(entity.getMonthlySales());
        vo.setStock(entity.getStock());
        vo.setImage(entity.getImage());
        vo.setEnabled(entity.getEnabled());
        return vo;
    }
}
