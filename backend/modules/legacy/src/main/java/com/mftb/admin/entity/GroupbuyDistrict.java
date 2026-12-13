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
 * 團購自定義商圈（平台运营自建的门店归属商圈）
 * <p>与平台既有行政商圈（biz_store.region）并存：团购门店列表同时展示「行政商圈」与「自定義商圈」两列，
 * 合并成一份就没法同时显示，两者口径也不同（一个是行政区划，一个是运营圈层）。
 */
@Data
@TableName("biz_groupbuy_district")
public class GroupbuyDistrict {

    @TableId
    private Long id;

    /** 城市名稱 */
    private String city;

    /** 商圈名稱（中文） */
    private String nameZh;

    /** 商圈名稱（英文） */
    private String nameEn;

    /** 樓層配置（逗号分隔，如 B1,F1,F2） */
    private String floors;

    /** 地圖範圍（JSON：中心点 + 半径/多边形顶点） */
    private String mapRange;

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
