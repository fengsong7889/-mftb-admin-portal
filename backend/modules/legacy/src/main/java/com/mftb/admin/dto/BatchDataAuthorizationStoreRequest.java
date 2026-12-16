/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import lombok.Data;

import java.util.List;

/**
 * 门店粒度数据授权批量新增请求
 */
@Data
public class BatchDataAuthorizationStoreRequest {

    /** 授权对象类型: role / department */
    @NotBlank(message = "授權對象類型不能為空")
    @Pattern(regexp = "role|department", message = "授權對象類型僅支持 role 或 department")
    private String targetType;

    /** 角色ID 或 部门ID */
    @NotNull(message = "授權對象不能為空")
    private Long targetId;

    /** 授权门店编码列表（门店必须属于该对象当前已授权的集团） */
    @NotEmpty(message = "授權門店編碼列表不能為空")
    private List<String> storeCodes;

    /** 状态: 1=启用 0=停用 (默认启用) */
    private Integer status;
}
