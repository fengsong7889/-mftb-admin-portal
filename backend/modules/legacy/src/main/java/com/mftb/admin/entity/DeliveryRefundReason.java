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

import java.time.LocalDateTime;

/**
 * 外卖退款理由配置（商家中台批次2）
 * <p>源系统本页有新增/编辑/停用/删除，属配置项而非台账，故与退款单分开建表。
 */
@Data
@TableName("biz_delivery_refund_reason")
public class DeliveryRefundReason {

    @TableId
    private Long id;

    /** 退款理由（中文） */
    private String reasonZh;

    /** 退款理由（英文） */
    private String reasonEn;

    /** 责任归属：1=商家 2=平台 3=用户 */
    private Integer liability;

    /** 适用退款类型：1=全额退款 2=部分退款 */
    private Integer refundType;

    /** 排序编号 */
    private Integer sortOrder;

    /** 状态：1=启用 2=停用 */
    private Integer status;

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
