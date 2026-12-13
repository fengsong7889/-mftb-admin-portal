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
 * 團購門店分類（主管級設置）
 * <p>三级树，按到店业态分层（美食/休閒娛樂/美體綜合/生活服務），与外卖「門店營業品類」按菜系分类是两套字典。
 */
@Data
@TableName("biz_groupbuy_store_category")
public class GroupbuyStoreCategory {

    @TableId
    private Long id;

    /** 父分类ID（顶级为 null） */
    private Long parentId;

    /** 层级：1/2/3 */
    private Integer level;

    /** 分类名称（中文） */
    private String nameZh;

    /** 分类名称（英文） */
    private String nameEn;

    /** 地图模式 Icon（营业态） */
    private String mapIcon;

    /** 地图模式 Icon（休息态） */
    private String mapRestIcon;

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
