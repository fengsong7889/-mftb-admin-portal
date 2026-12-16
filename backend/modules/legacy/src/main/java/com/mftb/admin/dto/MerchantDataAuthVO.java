/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

import java.util.List;

/**
 * 商家数据授权视图对象（商家角色 → 集团 → 门店）
 */
@Data
public class MerchantDataAuthVO {

    /** 商家角色 ID（sys_role.id，role_scope=2） */
    private Long roleId;
    /** 角色名称 */
    private String roleName;
    /** 角色描述 */
    private String description;
    /** 绑定该角色的商家员工账号数 */
    private Integer userCount;
    /** 最后更新人（该角色数据授权最近一次变更的操作人） */
    private String updatedBy;
    /** 最后更新时间（yyyy-MM-dd HH:mm:ss） */
    private String updatedAt;
    /** 当前已授权的全部集团编码 */
    private List<String> groupCodes;
    /** 当前已授权的全部集团名称 */
    private List<String> groupNames;
    /** 当前已授权的门店编码（为空表示回退为已授权集团下的全部门店） */
    private List<String> storeCodes;
    /** 当前已授权的门店名称 */
    private List<String> storeNames;
}
