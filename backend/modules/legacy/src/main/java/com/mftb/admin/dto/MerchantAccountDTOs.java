/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 商家員工帳號传输对象（批次6 第二步 S3a）。
 * <p>出参一律不含口令散列：VO 里根本没有该字段，而不是靠前端不显示。
 */
public final class MerchantAccountDTOs {

    private MerchantAccountDTOs() {
    }

    @Data
    public static class AccountQuery {
        /** 姓名（模糊） */
        private String name;
        /** 登錄帳號（模糊） */
        private String loginAccount;
        /** 門店名稱（模糊，先收敛成门店 id 集合） */
        private String storeName;
        /** 角色名稱（模糊，先收敛成角色 id 集合） */
        private String roleName;
        /** 狀態：1=啟用 2=凍結 */
        private Integer status;
        private Long groupId;
        private long page = 1;
        private long pageSize = 20;
    }

    @Data
    public static class AccountVO {
        private Long id;
        private Long groupId;
        private String groupName;
        private String name;
        private String phone;
        private String loginAccount;
        private Long roleId;
        private String roleName;
        /** 狀態：1=啟用 2=凍結登錄 */
        private Integer status;
        private List<Long> storeIds;
        /** 關聯門店名稱（列表一格內逗號展示） */
        private List<String> storeNames;
        private String remark;
        private LocalDateTime lastLoginAt;
        private LocalDateTime createdAt;
    }

    @Data
    public static class AccountRequest {
        private Long groupId;
        private String name;
        private String phone;
        private String loginAccount;
        /** 初始口令：仅新增必填；编辑留空表示不改口令 */
        private String password;
        private Long roleId;
        private List<Long> storeIds;
        private Integer status;
        private String remark;
    }
}
