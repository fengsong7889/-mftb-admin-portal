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
 * 外卖到家分类树节点（商家中台批次2）
 * <p>scope=1 商品平台分类（被商品引用）、scope=2 门店营业品类（被门店引用）；两者列结构、
 * 层级与操作集完全一致故合表存储，绑定时必须按 scope 校验，避免跨域引用。
 * channel 区分美食外送 / 超市百货两条频道（超市复用同一棵树，不再建一套）。
 */
@Data
@TableName("biz_delivery_category")
public class DeliveryCategory {

    @TableId
    private Long id;

    /** 分类域：1=商品平台分类 2=门店营业品类 */
    private Integer scope;

    /** 业务频道：1=美食外送 2=超市百货 */
    private Integer channel;

    /** 父级ID（NULL=一级） */
    private Long parentId;

    /** 层级：1/2/3 */
    private Integer level;

    /** 分类名称 */
    private String name;

    /** 英文名称 */
    private String nameEn;

    /** 分类图标 */
    private String icon;

    /** 排序值 */
    private Integer sortOrder;

    /** 状态：1=显示 2=隐藏 */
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
