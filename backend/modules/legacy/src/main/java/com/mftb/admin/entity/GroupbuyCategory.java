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

import java.time.LocalDateTime;

/**
 * 团购商品类目树实体（商品管理级联选择真源，最多三级）
 * <p>
 * 商品表 category_code 参照本表编码；子树过滤在后端按本表展开，不信任前端拼码。
 */
@Data
@TableName("biz_groupbuy_category")
public class GroupbuyCategory {

    @TableId
    private Long id;

    /** 类目编码（商品 category_code 参照本码） */
    private String categoryCode;

    /** 类目名称 */
    private String categoryName;

    /** 父类目ID（0=顶层） */
    private Long parentId;

    /** 层级，最多三级（CHECK 约束兜底） */
    private Integer level;

    /** 同层排序 */
    private Integer sortOrder;

    /** 1=启用 0=停用 */
    private Integer status;

    /** 分類圖片（中文）：采集档案同一类目按语言各配一张图（商家中台批次3） */
    private String imageZh;

    /** 分類圖片（英文） */
    private String imageEn;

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
