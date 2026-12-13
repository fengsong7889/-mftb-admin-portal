/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 團購到店「商品管理域」DTO（商品列表视图 / 商品分類 / 商品標籤 / 積分抵扣模板）
 * <p>商品本体的读写走 {@link GroupbuyProductDTOs}（与廣告推薦系統共用同一张表与同一套校验），
 * 本类只承载团购侧新增的字典与视图字段，不重复定义商品请求体。
 */
public final class GroupbuyCatalogDTOs {

    private GroupbuyCatalogDTOs() {
    }

    /** 商品列表行（在 ProductVO 之上补标签名与模板名，名称由服务层一次批量回填） */
    @Data
    public static class ProductRow {
        private GroupbuyProductDTOs.ProductVO product;
        private List<String> tagNames;
        private String pointsTemplateName;
    }

    /** 商品分類节点（沿用存量 biz_groupbuy_category 的 status：1=启用 0=停用） */
    @Data
    public static class CategoryNode {
        private Long id;
        private String categoryCode;
        private String categoryName;
        private Long parentId;
        private Integer level;
        private Integer sortOrder;
        private Integer status;
        private String imageZh;
        private String imageEn;
        private Integer childCount;
        private LocalDateTime createdAt;
        private LocalDateTime updatedAt;
        private List<CategoryNode> children;
    }

    /** 商品分類新增/编辑请求 */
    @Data
    public static class CategoryRequest {
        /** 父级ID；为空或 0 表示一级类目 */
        private Long parentId;
        @NotBlank(message = "分類名稱不能為空")
        @Size(max = 64, message = "分類名稱不能超過 64 個字符")
        private String categoryName;
        @Size(max = 255, message = "分類圖片位址不能超過 255 個字符")
        private String imageZh;
        @Size(max = 255, message = "分類圖片位址不能超過 255 個字符")
        private String imageEn;
        private Integer sortOrder;
        /** 1=启用 0=停用（沿用存量语义，不引入本批新建表的 1/2） */
        @Min(value = 0, message = "狀態取值非法")
        @Max(value = 1, message = "狀態取值非法")
        private Integer status;
    }

    /** 商品標籤视图 */
    @Data
    public static class TagVO {
        private Long id;
        private String nameZh;
        private String nameEn;
        private String bgColor;
        private String textColor;
        private Integer sortOrder;
        private Integer status;
        /** 關聯商品數（源系统该列即「關聯商品」） */
        private Long productCount;
        private LocalDateTime updatedAt;
    }

    /** 商品標籤新增/编辑请求 */
    @Data
    public static class TagRequest {
        @NotBlank(message = "標籤名稱不能為空")
        @Size(max = 64, message = "標籤名稱不能超過 64 個字符")
        private String nameZh;
        @Size(max = 64, message = "英文名稱不能超過 64 個字符")
        private String nameEn;
        @Pattern(regexp = "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$", message = "背景顏色需為 #RGB 或 #RRGGBB")
        private String bgColor;
        @Pattern(regexp = "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$", message = "文字顏色需為 #RGB 或 #RRGGBB")
        private String textColor;
        private Integer sortOrder;
        @Min(value = 1, message = "狀態取值非法")
        @Max(value = 2, message = "狀態取值非法")
        private Integer status;
    }

    /** 積分抵扣模板视图 */
    @Data
    public static class PointsTemplateVO {
        private Long id;
        private String templateName;
        private BigDecimal deductRatio;
        private BigDecimal subsidyCap;
        private Integer status;
        /** 使用中的商品数：删除前用于提示影响面 */
        private Long productCount;
        private LocalDateTime createdAt;
        private LocalDateTime updatedAt;
    }

    /** 積分抵扣模板新增/编辑请求 */
    @Data
    public static class PointsTemplateRequest {
        @NotBlank(message = "模板名稱不能為空")
        @Size(max = 64, message = "模板名稱不能超過 64 個字符")
        private String templateName;
        @NotNull(message = "積分抵扣比例不能為空")
        @DecimalMin(value = "0.00", message = "積分抵扣比例不能小於 0")
        @DecimalMax(value = "100.00", message = "積分抵扣比例不能超過 100")
        private BigDecimal deductRatio;
        @NotNull(message = "每份補貼上限不能為空")
        @DecimalMin(value = "0.00", message = "每份補貼上限不能小於 0")
        @DecimalMax(value = "999999.99", message = "每份補貼上限過大")
        private BigDecimal subsidyCap;
        @Min(value = 1, message = "狀態取值非法")
        @Max(value = 2, message = "狀態取值非法")
        private Integer status;
    }
}
