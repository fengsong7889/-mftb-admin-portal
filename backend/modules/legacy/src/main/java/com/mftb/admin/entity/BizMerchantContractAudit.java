/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.entity;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 合同审核记录实体（本期台账不做审核流，仅登记终止审核等节点留痕）
 */
@Data
@TableName("biz_merchant_contract_audit")
public class BizMerchantContractAudit {

    @TableId
    private Long id;

    /** 合同主键 */
    private Long contractId;

    /** 审核节点 */
    private String node;

    /** 审核人 */
    private String auditor;

    /** 审核结果 */
    private String result;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;
}
