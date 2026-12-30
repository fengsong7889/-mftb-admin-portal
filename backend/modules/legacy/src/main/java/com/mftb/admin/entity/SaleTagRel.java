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
 * 商品售卖标签赋值关系
 * <p>整批替换语义（无逻辑删除）：每次保存先按 (bizChannel, productId) 清空再按序插入。
 * bizChannel 同时充当商品来源表判定：1/2→biz_delivery_product，3→biz_groupbuy_product。
 */
@Data
@TableName("biz_sale_tag_rel")
public class SaleTagRel {

    @TableId
    private Long id;

    /** 业务频道：1=美食外卖 2=超市百货 3=团购到店 */
    private Integer bizChannel;

    /** 商品ID（频道决定归属表） */
    private Long productId;

    /** 售卖标签ID（关联 biz_sale_tag.id） */
    private Long tagId;

    /** 展示排序值 */
    private Integer sortOrder;

    /** 最后更新人 */
    private String updatedBy;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
