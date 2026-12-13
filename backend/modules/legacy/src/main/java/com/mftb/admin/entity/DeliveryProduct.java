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
 * 外卖到家商品（商家中台批次2，门店级 SKU）
 * <p>一条 = 某门店的一个菜品/可售品；与团购「商品池（一条可绑多个集团多门店）」模型不对称，故分表。
 * 售罄状态与可售状态由 stock / shelf_status / audit_status / 销售时段派生，
 * 不落冗余列，避免同一事实出现两处真值。
 */
@Data
@TableName("biz_delivery_product")
public class DeliveryProduct {

    @TableId
    private Long id;

    /** 门店主键 */
    private Long storeId;

    /** 集团主键 */
    private Long groupId;

    /** 业务频道：1=美食外送 2=超市百货 */
    private Integer channel;

    /** 商品名称 */
    private String productName;

    /** 商品英文名称 */
    private String productNameEn;

    /** 商品类型：1=单品 2=组合 */
    private Integer productType;

    /** 平台分类ID（须为 scope=1 的分类） */
    private Long categoryId;

    /** 售价（金额禁 float） */
    private BigDecimal price;

    /** 餐盒费 */
    private BigDecimal mealFee;

    /** 库存 */
    private Integer stock;

    /** 上下架：1=上架 2=下架 */
    private Integer shelfStatus;

    /** 上下架方式：1=手动 2=自动 */
    private Integer shelfMode;

    /** 审核状态：1=待审核 2=审核通过 3=审核驳回 */
    private Integer auditStatus;

    /** 销售开始时间（HH:mm:ss） */
    private String saleStartTime;

    /** 销售结束时间（HH:mm:ss） */
    private String saleEndTime;

    /** 标签ID集合（CSV） */
    private String tagIds;

    /** 规格/属性 JSON 数组 [{kind,name,values[]}] */
    private String specs;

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
