/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.security.MerchantPrincipal;

/**
 * 商家侧权限判定（批次6 第二步 S3b）。
 * <p>与平台侧 {@code PermissionService} 分开：商家账号没有 sys_user，也不该继承平台那套
 * 「角色 ∪ 部门」的合并口径——商家权限只来自它绑定的那个集團側角色。
 */
public interface MerchantPermissionService {

    /** 菜单动作判定：菜单必须在商家可授系统白名单内、角色必须有该菜单授权、系统准入必须存在 */
    boolean hasPermission(MerchantPrincipal principal, String menuKey, String action);

    /** 系统准入判定：只认商家可授系统白名单内的系统 */
    boolean hasSystemAccess(MerchantPrincipal principal, String systemCode);
}
