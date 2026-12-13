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
 * 集團權限角色视图对象（对应源系统「集團權限(運營主管)」列表列）
 */
@Getter
@Setter
public class MerchantRoleVO {

    private Long id;
    /** 角色名稱 */
    private String name;
    /** 角色编码（本入口自动生成，只读回显） */
    private String code;
    /** 描述 */
    private String description;
    /** 狀態：1=啓用 0=停用 */
    private Integer status;
    /** 創建時間（yyyy-MM-dd HH:mm:ss） */
    private String createdAt;
    /** 關聯人數（sys_user.function_roles 命中该角色的账号数） */
    private Long userCount;
    /** 默認授權（商家中台系统内的菜单与动作） */
    private List<AuthMenu> authMenus;

    /** 单个已授权菜单 */
    @Getter
    @Setter
    public static class AuthMenu {
        /** 菜单标识，前端按当前语言渲染名称 */
        private String menuKey;
        /** 菜单名（sys_menu 存储名，作前端缺翻译时的兜底） */
        private String menuName;
        /** 菜单归属系统（merchant / seller），前端按系统分区展示已授权明细 */
        private String systemCode;
        /** 已授动作 */
        private List<String> actions;
    }
}
