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
 * 外卖商品参数（商家中台批次2 平台侧字典）
 * <p>候选值以 JSON 数组存 TEXT，与 sys_role.permissions 同风格；
 * required/searchable 对应源系统「輸入控制 / 搜索控制」两个开关。
 */
@Data
@TableName("biz_delivery_param")
public class DeliveryParam {

    @TableId
    private Long id;

    /** 参数名称 */
    private String name;

    /** 候选值 JSON 数组 */
    private String options;

    /** 排序 */
    private Integer sortOrder;

    /** 输入控制（必填）：1=是 0=否 */
    private Integer required;

    /** 搜索控制（可搜索）：1=是 0=否 */
    private Integer searchable;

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
