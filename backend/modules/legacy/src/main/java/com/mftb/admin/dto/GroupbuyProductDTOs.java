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
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 团购商品主数据 DTO（商品管理菜单：列表/新增/编辑/适用门店绑定）
 * <p>
 * 商品编码（productCode）由服务端 BizSeqService 发号（TG+日期+流水），请求体不接收；
 * 集团/品牌归属由可售门店绑定反推，同样不在请求体中。
 */
public final class GroupbuyProductDTOs {

    private GroupbuyProductDTOs() {
    }

    /** 商品列表/详情视图 */
    @Data
    public static class ProductVO {
        private Long id;
        private String productCode;
        private String productName;
        /** 品牌（可售门店反推，逗号分隔；未绑定为 null） */
        private String brand;
        private String groupCode;
        private String groupName;
        private String categoryCode;
        private String categoryName;
        private String productType;
        /** 上架状态: 1=上架 0=下架 */
        private Integer enabled;
        private LocalDate saleStartDate;
        private LocalDate saleEndDate;
        private Integer specCount;
        private Integer totalStock;
        /** 剩余库存（对应表列 stock） */
        private Integer remainingStock;
        private Integer dailyStock;
        private Integer remainingDailyStock;
        /** 用户侧可售状态: 1=可购买 0=不可购买 */
        private Integer userSellable;
        /** 销售状态: not_started/on/off */
        private String saleStatus;
        private BigDecimal originPrice;
        private BigDecimal costPrice;
        private BigDecimal price;
        private String pointsConfig;
        private String commissionConfig;
        private String image;
        /** 積分抵扣模板ID 与名称（名称由服务层批量回填，不在商品行存两份数值） */
        private Long pointsTemplateId;
        private String pointsTemplateName;
        /** 商品標籤ID 与名称 */
        private java.util.List<Long> tagIds;
        private java.util.List<String> tagNames;
        private Integer monthlySales;
        /** 可售（适用）门店列表 */
        private List<StoreVO> stores;
        private String updatedBy;
        private LocalDateTime updatedAt;
    }

    /** 商品可售门店行 */
    @Data
    public static class StoreVO {
        private Long storeId;
        private String storeCode;
        private String storeName;

        public StoreVO() {
        }

        public StoreVO(Long storeId, String storeCode, String storeName) {
            this.storeId = storeId;
            this.storeCode = storeCode;
            this.storeName = storeName;
        }
    }

    /** 新增/编辑请求（不含 productCode/brand/groupCode，均由服务端裁决） */
    @Data
    public static class ProductRequest {
        private String productName;
        private String categoryCode;
        private String categoryName;
        private String productType;
        private Integer enabled;
        private LocalDate saleStartDate;
        private LocalDate saleEndDate;
        private Integer specCount;
        private Integer totalStock;
        private Integer remainingStock;
        private Integer dailyStock;
        private Integer remainingDailyStock;
        private Integer userSellable;
        private String saleStatus;
        private BigDecimal originPrice;
        private BigDecimal costPrice;
        private BigDecimal price;
        private String pointsConfig;
        private String commissionConfig;
        private String image;
        /** 積分抵扣模板ID（商家中台批次3；必须存在且启用） */
        private Long pointsTemplateId;
        /** 商品標籤ID（商家中台批次3；均必须存在于 biz_groupbuy_tag） */
        private java.util.List<Long> tagIds;
    }

    /** 适用门店绑定请求（整批替换语义） */
    @Data
    public static class StoreBindRequest {
        private List<Long> storeIds;
    }

    /** 商品类目树节点（商品管理级联真源，前端按 parentId 建树） */
    @Data
    public static class GroupbuyCategoryVO {
        private Long id;
        private String categoryCode;
        private String categoryName;
        /** 父类目ID（0=顶层） */
        private Long parentId;
        /** 层级 1..3 */
        private Integer level;
        private Integer sortOrder;
        /** 1=启用 0=停用（接口只返回启用行） */
        private Integer status;
    }
}
