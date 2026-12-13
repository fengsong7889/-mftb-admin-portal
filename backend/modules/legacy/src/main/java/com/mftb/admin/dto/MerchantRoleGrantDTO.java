/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Getter;
import lombok.Setter;

import java.util.List;

/**
 * 集團權限的单个菜单授权项（源系统「默認授權」的落库形态）
 */
@Getter
@Setter
public class MerchantRoleGrantDTO {

    /** 菜单标识（sys_menu.menu_key），只接受商家中台系统内的菜单 */
    private String menuKey;

    /** 授予的动作，须落在该菜单 sys_menu.actions 集合内 */
    private List<String> actions;
}
