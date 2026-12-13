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
 * 團購商品標籤
 * <p>与外卖 biz_delivery_tag 刻意分表：源系统两条业务各自维护标签列表，共用会让团购标签出现在外卖选标下拉里。
 */
@Data
@TableName("biz_groupbuy_tag")
public class GroupbuyTag {

    @TableId
    private Long id;

    /** 標籤名稱（中文） */
    private String nameZh;

    /** 標籤名稱（英文） */
    private String nameEn;

    /** 背景顏色（hex） */
    private String bgColor;

    /** 文字顏色（hex） */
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
