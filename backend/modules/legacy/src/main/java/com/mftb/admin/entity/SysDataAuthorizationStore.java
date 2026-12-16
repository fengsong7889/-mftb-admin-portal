/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.entity;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 门店粒度数据授权实体: 角色/部门 → 可见门店范围。
 * <p>与 {@link SysDataAuthorization} 并列而非加列：集团授权唯一键是
 * (target_type, target_id, group_code)，加 store_code 列会让「授权多个集团」与
 * 「授权多个门店」互相污染唯一键语义。
 * <p>口径（与 DataScopeServiceImpl 一致）：门店授权非空 → 只认门店（收窄，忽略集团授权）；
 * 为空 → 回退到已授权集团下的全部门店，存量行为不变。
 */
@Data
@TableName("sys_data_authorization_store")
public class SysDataAuthorizationStore {

    @TableId
    private Long id;

    /** 授权对象类型: role / department */
    private String targetType;

    /** 角色ID 或 部门ID */
    private Long targetId;

    /** 授权门店编码 (biz_store.store_code) */
    private String storeCode;

    /** 状态: 1=启用 0=停用 */
    private Integer status;

    /** 创建人 */
    private String createdBy;

    /** 最后更新人 */
    private String updatedBy;

    /** 逻辑删除 */
    @TableLogic
    private Integer deleted;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
