/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.time.LocalDate;

/**
 * 合同新增请求（合同编号由系统生成，不可提交）
 */
@Data
public class MerchantContractRequest {

    @NotNull(message = "所屬集團不能為空")
    private Long groupId;

    /** 门店主键（集团级合同可空；传入时必须属于所选集团） */
    private Long storeId;

    @Size(max = 64, message = "所屬品牌最多 64 個字符")
    private String brand;

    @Size(max = 128, message = "業務類型最多 128 個字符")
    private String bizType;

    @Size(max = 32, message = "結算方式最多 32 個字符")
    private String settlement;

    @Size(max = 8, message = "貨幣最多 8 個字符")
    private String currency;

    @Size(max = 32, message = "對賬周期最多 32 個字符")
    private String reconcileCycle;

    @Size(max = 128, message = "佣金方案名稱最多 128 個字符")
    private String commissionPlan;

    /** 是否使用模板参数 */
    private Boolean useTemplate;

    @Size(max = 64, message = "審核節點最多 64 個字符")
    private String auditNode;

    @NotNull(message = "合同期開始不能為空")
    private LocalDate periodStart;

    @NotNull(message = "合同期結束不能為空")
    private LocalDate periodEnd;
}
