/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

import java.util.List;

/** 商品售卖标签（独立词库）读写契约。 */
public final class SaleTagDTOs {

    private SaleTagDTOs() {
    }

    /** 字典新增/编辑请求：频道由路径决定，不在请求体接收，避免前端跨频道写。 */
    @Data
    public static class TagRequest {
        private String nameZh;
        private String nameEn;
        private String bgColor;
        private String textColor;
        private Integer sortOrder;
        private Integer status;
    }

    /** 字典行（带被商品引用计数，供删除守卫与运营展示）。 */
    @Data
    public static class TagVO {
        private Long id;
        private Integer bizChannel;
        private String nameZh;
        private String nameEn;
        private String bgColor;
        private String textColor;
        private Integer sortOrder;
        private Integer status;
        private Long productCount;
    }

    /** 选标下拉项（仅启用词条）。 */
    @Data
    public static class OptionVO {
        private Long id;
        private String nameZh;
        private String nameEn;
        private String bgColor;
        private String textColor;
    }

    /** 商品售卖标签整批替换请求。 */
    @Data
    public static class AssignRequest {
        private List<Long> tagIds;
    }

    /** 商品当前售卖标签（id 列表 + 已解析展示项）。 */
    @Data
    public static class AssignVO {
        private List<Long> tagIds;
        private List<OptionVO> tags;
    }
}
