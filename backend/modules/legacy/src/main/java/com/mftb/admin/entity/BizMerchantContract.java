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
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * 商家合同台账实体（商家中台 · 商戶集團管理）
 * <p>本期为台账口径（登记 + 状态），不做审核流；历史活动与审核记录各存子表。
 */
@Data
@TableName("biz_merchant_contract")
public class BizMerchantContract {

    @TableId
    private Long id;

    /** 合同编号（HT + yyyyMM + 4 位序号，系统生成） */
    private String contractNo;

    /** 集团主键（关联 biz_merchant_group.id） */
    private Long groupId;

    /** 门店主键（关联 biz_store.id；集团级合同可空） */
    private Long storeId;

    /** 所属品牌 */
    private String brand;

    /** 业务类型（多值逗号分隔） */
    private String bizType;

    /** 结算方式 */
    private String settlement;

    /** 货币：MOP / HKD / CNY */
    private String currency;

    /** 对账周期 */
    private String reconcileCycle;

    /** 佣金方案名称 */
    private String commissionPlan;

    /** 是否使用模板参数：1=是 0=否 */
    private Integer useTemplate;

    /** 审核节点 */
    private String auditNode;

    /** 合同状态：1=生效中 2=已过期 3=已终止 */
    private Integer status;

    /** 合同期开始 */
    private LocalDate periodStart;

    /** 合同期结束 */
    private LocalDate periodEnd;

    /** 最后更新人 */
    private String updatedBy;

    /** 逻辑删除 */
    @TableLogic
    private Integer deleted;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
