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

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * 團購積分抵扣模板
 * <p>商品挂模板外键而不是复制比例/上限：模板调数值时已挂商品自动跟随，
 * 复制会在每次调整后留下几十个各自漂移的旧值。
 */
@Data
@TableName("biz_groupbuy_points_template")
public class GroupbuyPointsTemplate {

    @TableId
    private Long id;

    /** 模板名稱 */
    private String templateName;

    /** 每份積分抵扣比例（百分比，如 30.00 表示可抵扣 30%） */
    private BigDecimal deductRatio;

    /** 每份補貼上限（MOP） */
    private BigDecimal subsidyCap;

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
