/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import com.mftb.admin.entity.SysDataAuthorizationStore;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 门店粒度数据授权视图对象
 */
@Data
public class DataAuthorizationStoreVO {

    private Long id;
    /** 授权对象类型: role / department */
    private String targetType;
    /** 角色/部门ID */
    private Long targetId;
    /** 角色/部门名称(展示用) */
    private String targetName;
    /** 授权门店编码 */
    private String storeCode;
    /** 门店名称(展示用) */
    private String storeName;
    /** 门店所属集团编码(展示用) */
    private String groupCode;
    /** 门店所属集团名称(展示用) */
    private String groupName;
    /** 状态 */
    private Integer status;
    private String createdBy;
    private String updatedBy;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static DataAuthorizationStoreVO from(SysDataAuthorizationStore entity) {
        DataAuthorizationStoreVO vo = new DataAuthorizationStoreVO();
        vo.setId(entity.getId());
        vo.setTargetType(entity.getTargetType());
        vo.setTargetId(entity.getTargetId());
        vo.setStoreCode(entity.getStoreCode());
        vo.setStatus(entity.getStatus());
        vo.setCreatedBy(entity.getCreatedBy());
        vo.setUpdatedBy(entity.getUpdatedBy());
        vo.setCreatedAt(entity.getCreatedAt());
        vo.setUpdatedAt(entity.getUpdatedAt());
        return vo;
    }
}
