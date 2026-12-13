/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.math.BigDecimal;
import java.util.List;

/**
 * 外卖到家商品 DTO（商品列表菜单）
 * <p>groupId 由所属门店反推（门店→集团是唯一真值），请求体不接收前端传的 groupId，
 * 避免造出「商品挂 A 集团、门店挂 B 集团」的脏归属。
 */
public final class DeliveryProductDTOs {

    private DeliveryProductDTOs() {
    }

    /** 商品列表查询条件（筛选项对齐源系统：商品名稱 / 屬性名稱 / 規格名稱 + 门店/状态） */
    @Data
    public static class ProductQuery {
        private long page = 1;
        private long size = 10;
        /** 业务频道：1=美食外送 2=超市百货 */
        @Min(value = 1, message = "頻道取值非法")
        @Max(value = 2, message = "頻道取值非法")
        private Integer channel;
        /** 商品名稱（模糊） */
        private String keyword;
        /** 門店名稱 / 門店ID（模糊） */
        private String storeKeyword;
        /** 屬性名稱（specs 里 kind=2 的名称） */
        private String attributeName;
        /** 規格名稱（specs 里 kind=1 的名称） */
        private String specName;
        private Long categoryId;
        /** 上下架：1=上架 2=下架 */
        private Integer shelfStatus;
        /** 审核状态：1=待审核 2=通过 3=驳回 */
        private Integer auditStatus;
    }

    /** 商品新增/编辑请求 */
    @Data
    public static class ProductRequest {
        @NotNull(message = "所屬門店不能為空")
        private Long storeId;
        @Min(value = 1, message = "頻道取值非法")
        @Max(value = 2, message = "頻道取值非法")
        private Integer channel;
        @NotBlank(message = "商品名稱不能為空")
        @Size(max = 128, message = "商品名稱不能超過 128 個字符")
        private String productName;
        @Size(max = 128, message = "英文名稱不能超過 128 個字符")
        private String productNameEn;
        @Min(value = 1, message = "商品類型取值非法")
        @Max(value = 2, message = "商品類型取值非法")
        private Integer productType;
        private Long categoryId;
        @NotNull(message = "售價不能為空")
        @DecimalMin(value = "0.00", message = "售價不能為負數")
        private BigDecimal price;
        @DecimalMin(value = "0.00", message = "餐盒費不能為負數")
        private BigDecimal mealFee;
        @Min(value = 0, message = "庫存不能為負數")
        private Integer stock;
        @Min(value = 1, message = "上下架方式取值非法")
        @Max(value = 2, message = "上下架方式取值非法")
        private Integer shelfMode;
        /** 销售开始/结束时间（HH:mm） */
        private String saleStartTime;
        private String saleEndTime;
        private List<Long> tagIds;
        private List<SpecItem> specs;
    }

    /** 规格/属性项 */
    @Data
    public static class SpecItem {
        /** 类别：1=規格 2=屬性 */
        @Min(value = 1, message = "規格類別取值非法")
        @Max(value = 2, message = "規格類別取值非法")
        private Integer kind;
        @Size(max = 64, message = "規格名稱不能超過 64 個字符")
        private String name;
        @Size(max = 30, message = "規格值最多 30 項")
        private List<@Size(max = 64, message = "規格值單項不能超過 64 個字符") String> values;
    }

    /** 商品列表/详情视图 */
    @Data
    public static class ProductVO {
        private Long id;
        private Long storeId;
        private String storeCode;
        private String storeName;
        private Long groupId;
        private String groupCode;
        private String groupName;
        private Integer channel;
        private String productName;
        private String productNameEn;
        private Integer productType;
        private Long categoryId;
        private String categoryName;
        private BigDecimal price;
        private BigDecimal mealFee;
        private Integer stock;
        private Integer shelfStatus;
        private Integer shelfMode;
        private Integer auditStatus;
        private String saleStartTime;
        private String saleEndTime;
        /** 售罄状态：由库存派生，不落冗余列 */
        private Boolean soldOut;
        /** 可售状态：上架 + 审核通过 + 有库存 */
        private Boolean sellable;
        private List<DeliveryCatalogDTOs.TagVO> tags;
        private List<SpecItem> specs;
        private String updatedBy;
        private String updatedAt;
    }
}
