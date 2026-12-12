/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import com.mftb.admin.entity.BizBrand;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 品牌库视图对象
 */
@Data
public class BrandVO {

    private Long id;
    private String brandCode;
    private String brandName;
    private String brandNameEn;
    /** 状态：1=启用 2=停用 */
    private Integer status;
    /** 关联门店数（按 biz_store.brand 逗号分隔码值匹配） */
    private Long storeCount;
    private String updatedBy;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static BrandVO from(BizBrand brand, Long storeCount) {
        BrandVO vo = new BrandVO();
        vo.setId(brand.getId());
        vo.setBrandCode(brand.getBrandCode());
        vo.setBrandName(brand.getBrandName());
        vo.setBrandNameEn(brand.getBrandNameEn());
        vo.setStatus(brand.getStatus());
        vo.setStoreCount(storeCount != null ? storeCount : 0L);
        vo.setUpdatedBy(brand.getUpdatedBy());
        vo.setCreatedAt(brand.getCreatedAt());
        vo.setUpdatedAt(brand.getUpdatedAt());
        return vo;
    }
}
