/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

import java.math.BigDecimal;
import java.util.List;

/**
 * 团购商品目录项 VO（购买链路商品候选 / 集团候选回显）
 */
@Data
public class GroupbuyProductVO {

    /** 团购商品编码（前端目录 item.id） */
    private String productCode;
    /** 商品名称 */
    private String productName;
    /** 品牌: flashBee/mFood */
    private String brand;
    /** 归属集团编码 */
    private String groupCode;
    /** 归属集团名称快照 */
    private String groupName;
    /** 商品分类编码 */
    private String categoryCode;
    /** 商品分类名称快照 */
    private String categoryName;
    /** 团购价（MOP） */
    private BigDecimal price;
    /** 原价快照 */
    private BigDecimal originPrice;
    /** 月销量（展示辅助） */
    private Integer monthlySales;
    /** 商品剩余库存（NULL=不限） */
    private Integer stock;
    /** 缩略图标（emoji） */
    private String image;
    /** 1=在售 0=已下架 */
    private Integer enabled;
    /**
     * 可售（核销）门店全量列表，真源 biz_groupbuy_product_store。
     * 跨集团商品的门店分属多个集团，本字段不按当前操作集团过滤——购买页据此展示完整核销范围。
     */
    private List<StoreRef> stores;

    /** 商品可售门店引用：带集团归属，供前端判定「跨集团」并按集团分组展示 */
    @Data
    public static class StoreRef {
        /** 门店编码 */
        private String storeCode;
        /** 门店名称 */
        private String storeName;
        /** 门店所属集团编码（跨集团判定依据；门店主数据缺失归属时为 null） */
        private String groupCode;
        /** 门店所属集团名称（面板分组标题） */
        private String groupName;
    }
}
