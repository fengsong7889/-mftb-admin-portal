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
 * 集团门店品牌库实体（商家中台 · 商戶集團管理）
 * <p>brand_code 与 {@code biz_store.brand}（逗号分隔码值）对应，用于统计品牌关联门店数。
 */
@Data
@TableName("biz_brand")
public class BizBrand {

    @TableId
    private Long id;

    /** 品牌码值（如 flashBee / mFood；与门店 brand 字段一致） */
    private String brandCode;

    /** 品牌名称 */
    private String brandName;

    /** 品牌英文名称 */
    private String brandNameEn;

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
