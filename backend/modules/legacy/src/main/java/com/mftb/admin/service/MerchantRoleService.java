/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.MerchantRoleGrantDTO;
import com.mftb.admin.dto.MerchantRoleRequest;
import com.mftb.admin.dto.MerchantRoleVO;

import java.util.List;

/**
 * 集團權限（運營主管）服务（商家中台 · 復用 sys_role）
 * <p>作用域 {@code role_scope=2} 是本入口的可见与可写边界：平台角色（含内置 admin）
 * 一律不在此列，也不得被本入口改名、改授权或停用——否则商家侧管理员就能治理平台角色。
 */
public interface MerchantRoleService {

    /** 按角色名称模糊查询集團側角色 */
    List<MerchantRoleVO> list(String keyword);

    /** 商家授权中心的角色下拉：只含启用中的集團側角色基本信息 */
    List<MerchantRoleVO> options();

    /** 查询单个集團側角色（含授权明细） */
    MerchantRoleVO get(Long id);

    /** 新增集團側角色：授权限商家中台菜单，并自动补商家中台系统准入 */
    MerchantRoleVO create(MerchantRoleRequest request);

    /** 编辑角色基础信息与商家中台侧授权（不动其他系统的授权区段） */
    MerchantRoleVO update(Long id, MerchantRoleRequest request);

    /** 启用/停用（状态只认 1/0） */
    MerchantRoleVO updateStatus(Long id, Integer status);

    /**
     * 保存角色的菜单授权（商家授权中心专用）。
     * <p>与 update() 分开是权限拆分：角色管理只能改角色本身，授权中心才能改可见菜单。
     */
    MerchantRoleVO saveGrants(Long id, List<MerchantRoleGrantDTO> grants);
}
