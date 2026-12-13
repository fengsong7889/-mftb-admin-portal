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
 * 團購退款原因配置
 * <p>与外卖「退款理由」刻意分表：外卖侧带责任归属/退款类型/到账方式，团购侧只用品类维度，
 * 共用一表会逼出一堆互相矛盾的可空列与判空分支。
 */
@Data
@TableName("biz_groupbuy_refund_reason")
public class GroupbuyRefundReason {

    @TableId
    private Long id;

    /** 退款原因（中文） */
    private String nameZh;

    /** 退款原因（英文） */
    private String nameEn;

    /** 適用一級品類（null=全品类通用） */
    private String category;

    /** 排序值 */
    private Integer sortOrder;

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
