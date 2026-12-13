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
 * 外卖商品标签（商家中台批次2 字典表）
 * <p>商品通过 {@code biz_delivery_product.tag_ids} 以 CSV 引用本表，与 biz_store.brand 同风格，
 * 避免为标签再建一张关系表。
 */
@Data
@TableName("biz_delivery_tag")
public class DeliveryTag {

    @TableId
    private Long id;

    /** 中文标签名称 */
    private String nameZh;

    /** 英文标签名称 */
    private String nameEn;

    /** 边框颜色 */
    private String borderColor;

    /** 文字颜色 */
    private String textColor;

    /** 排序值 */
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
