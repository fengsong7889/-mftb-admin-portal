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

import java.util.List;

/**
 * 外卖到家分类配置域 DTO（門店營業品類 / 商品平台分類 / 商品標籤 / 商品參數）
 * <p>四类都是「平台运营侧维护」的字典/树，不属于任何集团，故请求体一律不接受
 * groupId 之类的归属字段；层级与父级由服务端按 parentId 反查推导，前端传的 level 不作数。
 */
public final class DeliveryCatalogDTOs {

    private DeliveryCatalogDTOs() {
    }

    /** 分类树查询条件 */
    @Data
    public static class CategoryQuery {
        /** 分类域：1=商品平台分类 2=门店营业品类 */
        @Min(value = 1, message = "分類域取值非法")
        @Max(value = 2, message = "分類域取值非法")
        private Integer scope;
        /** 业务频道：1=美食外送 2=超市百货 */
        @Min(value = 1, message = "頻道取值非法")
        @Max(value = 2, message = "頻道取值非法")
        private Integer channel;
        /** 父级ID（按层级下钻时传，NULL=只取一级） */
        private Long parentId;
        /** 分类名称模糊匹配 */
        private String keyword;
    }

    /** 分类新增/编辑请求 */
    @Data
    public static class CategoryRequest {
        @Min(value = 1, message = "分類域取值非法")
        @Max(value = 2, message = "分類域取值非法")
        private Integer scope;
        @Min(value = 1, message = "頻道取值非法")
        @Max(value = 2, message = "頻道取值非法")
        private Integer channel;
        /** 父级ID；为空表示一级分类 */
        private Long parentId;
        @NotBlank(message = "分類名稱不能為空")
        @Size(max = 64, message = "分類名稱不能超過 64 個字符")
        private String name;
        @Size(max = 64, message = "英文名稱不能超過 64 個字符")
        private String nameEn;
        @Size(max = 255, message = "圖標不能超過 255 個字符")
        private String icon;
        private Integer sortOrder;
        /** 状态：1=显示 2=隐藏 */
        private Integer status;
    }

    /** 分类树节点视图（含子分类数与商品数，跟随当前筛选口径） */
    @Data
    public static class CategoryVO {
        private Long id;
        private Integer scope;
        private Integer channel;
        private Long parentId;
        /** 父级名称（列表页「上級」列） */
        private String parentName;
        private Integer level;
        private String name;
        private String nameEn;
        private String icon;
        private Integer sortOrder;
        private Integer status;
        /** 子分類數 */
        private Long childCount;
        /** 掛在該分類下的商品數（僅 scope=1 有意義） */
        private Long productCount;
        private String updatedAt;
    }

    /** 商品标签新增/编辑请求 */
    @Data
    public static class TagRequest {
        @NotBlank(message = "標籤名稱不能為空")
        @Size(max = 64, message = "標籤名稱不能超過 64 個字符")
        private String nameZh;
        @Size(max = 64, message = "英文名稱不能超過 64 個字符")
        private String nameEn;
        /** 边框颜色：#RGB 或 #RRGGBB */
        @Size(max = 16, message = "顏色值過長")
        private String borderColor;
        @Size(max = 16, message = "顏色值過長")
        private String textColor;
        private Integer sortOrder;
        private Integer status;
    }

    /** 商品标签视图 */
    @Data
    public static class TagVO {
        private Long id;
        private String nameZh;
        private String nameEn;
        private String borderColor;
        private String textColor;
        private Integer sortOrder;
        private Integer status;
        /** 關聯商品數 */
        private Long productCount;
        private String updatedAt;
    }

    /** 商品参数新增/编辑请求 */
    @Data
    public static class ParamRequest {
        @NotBlank(message = "參數名稱不能為空")
        @Size(max = 64, message = "參數名稱不能超過 64 個字符")
        private String name;
        /** 候选值，落库为 JSON 数组 */
        @Size(max = 50, message = "候選值最多 50 項")
        private List<@Size(max = 64, message = "候選值單項不能超過 64 個字符") String> options;
        private Integer sortOrder;
        /** 输入控制（必填）：1=是 0=否 */
        private Integer required;
        /** 搜索控制（可搜索）：1=是 0=否 */
        private Integer searchable;
        private Integer status;
    }

    /** 商品参数视图 */
    @Data
    public static class ParamVO {
        private Long id;
        private String name;
        private List<String> options;
        private Integer sortOrder;
        private Integer required;
        private Integer searchable;
        private Integer status;
        private String updatedAt;
    }
}
