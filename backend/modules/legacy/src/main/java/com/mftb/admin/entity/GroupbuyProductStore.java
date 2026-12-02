/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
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
 * 团购商品可售门店绑定实体（商品管理「适用门店」真源，操作列弹窗维护）
 * <p>
 * 绑定关系决定商品的可售集团与品牌归属：同批绑定的门店必须属于同一商户集团，
 * 集团/品牌快照由服务端从门店主数据反推，不信任前端传值。
 */
@Data
@TableName("biz_groupbuy_product_store")
public class GroupbuyProductStore {

    @TableId
    private Long id;

    /** 商品主键（biz_groupbuy_product.id） */
    private Long productId;

    /** 门店主键（biz_store.id） */
    private Long storeId;

    /** 创建人 */
    private String createdBy;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;
}
