/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 團購到店「門店管理域」DTO（門店分類 / 自定義商圈 / 服務設施 / 退款原因）
 * <p>四类都是平台运营维护的字典，不属于任何集团，请求体一律不接受 groupId 之类的归属字段；
 * 分类层级由服务端按 parentId 反查推导，前端传的 level 不作数。
 */
public final class GroupbuyStoreDTOs {

    private GroupbuyStoreDTOs() {
    }

    /** 門店分類树节点 */
    @Data
    public static class CategoryNode {
        private Long id;
        private Long parentId;
        private Integer level;
        private String nameZh;
        private String nameEn;
        private String mapIcon;
        private String mapRestIcon;
        private Integer sortOrder;
        /** 狀態：1=显示 2=隐藏 */
        private Integer status;
        /** 子分類數（派生值，不落列：落列就要维护一致性） */
        private Integer childCount;
        private LocalDateTime createdAt;
        private LocalDateTime updatedAt;
        private List<CategoryNode> children;
    }

    /** 門店分類新增/编辑请求 */
    @Data
    public static class CategoryRequest {
        /** 父级ID；为空表示一级分类 */
        private Long parentId;
        @NotBlank(message = "分類名稱不能為空")
        @Size(max = 64, message = "分類名稱不能超過 64 個字符")
        private String nameZh;
        @Size(max = 64, message = "英文名稱不能超過 64 個字符")
        private String nameEn;
        @Size(max = 64, message = "地圖 Icon 不能超過 64 個字符")
        private String mapIcon;
        @Size(max = 64, message = "休息態 Icon 不能超過 64 個字符")
        private String mapRestIcon;
        private Integer sortOrder;
        @Min(value = 1, message = "狀態取值非法")
        @Max(value = 2, message = "狀態取值非法")
        private Integer status;
    }

    /** 自定義商圈视图 */
    @Data
    public static class DistrictVO {
        private Long id;
        private String city;
        private String nameZh;
        private String nameEn;
        private String floors;
        private String mapRange;
        private Integer sortOrder;
        private Integer status;
        /** 關聯門店數：停用时用于提示「还有几家门店挂在该商圈」 */
        private Long storeCount;
        private LocalDateTime createdAt;
        private LocalDateTime updatedAt;
    }

    /** 自定義商圈新增/编辑请求 */
    @Data
    public static class DistrictRequest {
        @NotBlank(message = "城市名稱不能為空")
        @Size(max = 64, message = "城市名稱不能超過 64 個字符")
        private String city;
        @NotBlank(message = "商圈名稱不能為空")
        @Size(max = 64, message = "商圈名稱不能超過 64 個字符")
        private String nameZh;
        @Size(max = 64, message = "英文名稱不能超過 64 個字符")
        private String nameEn;
        @Size(max = 255, message = "樓層配置不能超過 255 個字符")
        private String floors;
        @Size(max = 2000, message = "地圖範圍配置過長")
        private String mapRange;
        private Integer sortOrder;
        @Min(value = 1, message = "狀態取值非法")
        @Max(value = 2, message = "狀態取值非法")
        private Integer status;
    }

    /** 服務設施视图 */
    @Data
    public static class FacilityVO {
        private Long id;
        private String nameZh;
        private String nameEn;
        private String icon;
        private Integer sortOrder;
        private Integer status;
        /** 關聯門店數（设施被多少门店勾选） */
        private Long storeCount;
        private LocalDateTime updatedAt;
    }

    /** 服務設施新增/编辑请求 */
    @Data
    public static class FacilityRequest {
        @NotBlank(message = "設施名稱不能為空")
        @Size(max = 64, message = "設施名稱不能超過 64 個字符")
        private String nameZh;
        @Size(max = 64, message = "英文名稱不能超過 64 個字符")
        private String nameEn;
        @Size(max = 64, message = "圖標不能超過 64 個字符")
        private String icon;
        private Integer sortOrder;
        @Min(value = 1, message = "狀態取值非法")
        @Max(value = 2, message = "狀態取值非法")
        private Integer status;
    }

    /** 團購退款原因视图 */
    @Data
    public static class RefundReasonVO {
        private Long id;
        private String nameZh;
        private String nameEn;
        /** 適用一級品類（null=全品类通用） */
        private String category;
        private Integer sortOrder;
        private LocalDateTime createdAt;
        private LocalDateTime updatedAt;
    }

    /** 團購退款原因新增/编辑请求 */
    @Data
    public static class RefundReasonRequest {
        @NotBlank(message = "退款原因不能為空")
        @Size(max = 128, message = "退款原因不能超過 128 個字符")
        private String nameZh;
        @Size(max = 128, message = "英文名稱不能超過 128 個字符")
        private String nameEn;
        @Size(max = 64, message = "一級品類不能超過 64 個字符")
        private String category;
        private Integer sortOrder;
    }
}
