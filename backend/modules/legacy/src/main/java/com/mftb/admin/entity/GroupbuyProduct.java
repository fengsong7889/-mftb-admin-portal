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
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * 团购商品目录实体（商品推广售卖资格与归属校验真源，对应「团购商品目录」表）
 * <p>
 * enabled=0 表示已下架：目录候选仍可回显，但下单/加购一律拒绝。
 * stock 是团购商品自身库存，与广告格子配额（dailySalesLimit）无关。
 */
@Data
@TableName("biz_groupbuy_product")
public class GroupbuyProduct {

    @TableId
    private Long id;

    /** 团购商品编码（外部目录ID，下单快照锚点） */
    private String productCode;

    /** 商品名称（下单快照真源，服务端覆盖前端传值） */
    private String productName;

    /** 品牌: flashBee/mFood */
    private String brand;

    /** 归属集团编码（关联推广金账户与屏蔽主体） */
    private String groupCode;

    /** 归属集团名称快照 */
    private String groupName;

    /** 商品分类编码（pc_set 等目录分类） */
    private String categoryCode;

    /** 商品分类名称快照 */
    private String categoryName;

    /** 商品类型: meal/physical/times_card/voucher/reservation（未配置为 NULL） */
    private String productType;

    /** 销售开始日期 */
    private LocalDate saleStartDate;

    /** 销售结束日期（NULL=长期有效） */
    private LocalDate saleEndDate;

    /** 规格数量（1=单规格） */
    private Integer specCount;

    /** 总库存（NULL=不限） */
    private Integer totalStock;

    /** 每日库存（NULL=不限） */
    private Integer dailyStock;

    /** 剩余每日库存（NULL=不限） */
    private Integer remainingDailyStock;

    /** 供货成本价(MOP) */
    private BigDecimal costPrice;

    /** 积分抵扣配置（广告侧自由文本；团购侧优先挂模板，本列作为展示快照保留） */
    private String pointsConfig;

    /** 積分抵扣模板（关联 biz_groupbuy_points_template.id；商家中台批次3） */
    private Long pointsTemplateId;

    /** 商品標籤ID（逗号分隔，关联 biz_groupbuy_tag.id；商家中台批次3） */
    private String tagIds;

    /** 商品佣金配置 */
    private String commissionConfig;

    /** 用户侧可售状态: 1=可购买 0=不可购买 */
    private Integer userSellable;

    /** 销售状态: not_started/on/off */
    private String saleStatus;

    /** 目录频道: groupBuy=团购到店 */
    private String channel;

    /** 团购价（MOP） */
    private BigDecimal price;

    /** 原价快照 */
    private BigDecimal originPrice;

    /** 月销量（展示辅助） */
    private Integer monthlySales;

    /** 商品剩余库存（NULL=不限；非广告格子配额） */
    private Integer stock;

    /** 缩略图标（emoji） */
    private String image;

    /** 1=在售 0=已下架 */
    private Integer enabled;

    /** 备注 */
    private String remark;

    /** 更新人 */
    private String updatedBy;

    /** 逻辑删除 */
    @TableLogic
    private Integer deleted;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
