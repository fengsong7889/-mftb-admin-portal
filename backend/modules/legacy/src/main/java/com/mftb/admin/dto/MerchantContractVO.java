/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 合同台账视图对象
 */
@Data
public class MerchantContractVO {

    private Long id;
    private String contractNo;
    private Long groupId;
    private String groupCode;
    private String groupName;
    private Long storeId;
    private String storeCode;
    private String storeName;
    private String brand;
    private String bizType;
    private String settlement;
    private String currency;
    private String reconcileCycle;
    private String commissionPlan;
    /** 是否使用模板参数 */
    private Boolean useTemplate;
    private String auditNode;
    /** 合同状态：1=生效中 2=已过期 3=已终止 */
    private Integer status;
    private LocalDate periodStart;
    private LocalDate periodEnd;
    private String updatedBy;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
    /** 历史活动（仅详情接口返回） */
    private List<ActivityVO> history;
    /** 审核记录（仅详情接口返回） */
    private List<AuditVO> auditRecords;

    /** 历史活动条目 */
    @Data
    public static class ActivityVO {
        private Long id;
        private String actor;
        private String action;
        private String note;
        private LocalDateTime createdAt;
    }

    /** 审核记录条目 */
    @Data
    public static class AuditVO {
        private Long id;
        private String node;
        private String auditor;
        private String result;
        private LocalDateTime createdAt;
    }
}
