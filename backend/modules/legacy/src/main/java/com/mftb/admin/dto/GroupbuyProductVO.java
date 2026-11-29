/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

import java.math.BigDecimal;

/**
 * 团购商品目录项 VO（购买链路商品候选 / 集团候选回显）
 */
@Data
public class GroupbuyProductVO {

    /** 团购商品编码（前端目录 item.id） */
    private String productCode;
    /** 商品名称 */
    private String productName;
    /** 品牌: flashBee/mFood */
    private String brand;
    /** 归属集团编码 */
    private String groupCode;
    /** 归属集团名称快照 */
    private String groupName;
    /** 商品分类编码 */
    private String categoryCode;
    /** 商品分类名称快照 */
    private String categoryName;
    /** 团购价（MOP） */
    private BigDecimal price;
    /** 原价快照 */
    private BigDecimal originPrice;
    /** 月销量（展示辅助） */
    private Integer monthlySales;
    /** 商品剩余库存（NULL=不限） */
    private Integer stock;
    /** 缩略图标（emoji） */
    private String image;
    /** 1=在售 0=已下架 */
    private Integer enabled;
}
