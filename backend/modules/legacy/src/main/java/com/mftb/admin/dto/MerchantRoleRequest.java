/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Getter;
import lombok.Setter;

import java.util.List;

/**
 * 集團權限角色新增/编辑请求
 * <p>刻意不含 code/dataScope/selfServiceRequestable/跨系统授权：这些是平台治理面，
 * 由本入口写死（code 自动生成、数据范围仅本人、不进门户自助目录、准入只给商家中台），
 * 否则一个商家侧入口就能把角色开放给全公司数据或塞进自助申请目录。
 */
@Getter
@Setter
public class MerchantRoleRequest {

    @NotBlank(message = "角色名稱不能為空")
    @Size(max = 64, message = "角色名稱不能超過 64 個字符")
    private String name;

    @Size(max = 200, message = "角色描述不能超過 200 個字符")
    private String description;

    /** 狀態：1=啓用 0=停用（缺省按啓用创建） */
    private Integer status;

    /**
     * 默认授权（可选）。
     * <p>批次6 第二步拆锚点后不再强制非空：商家角色管理只建角色基本信息，
     * 「能看哪些菜单」由商家授权中心配。旧约束会把两件事绑回一个表单。
     */
    @Valid
    private List<MerchantRoleGrantDTO> grants;
}
