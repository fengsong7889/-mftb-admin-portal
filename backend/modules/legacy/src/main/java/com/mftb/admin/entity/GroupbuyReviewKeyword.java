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
 * 團購評價高頻詞（本批唯一可写的订单域配置）
 * <p>命中数由后端从评价内容重新统计，不接受前端提交（源系统列表就是统计结果列）。
 * 状态 1=啟用 2=停用：停用词不再参与统计，但历史命中数保留供追溯。
 */
@Data
@TableName("biz_groupbuy_review_keyword")
public class GroupbuyReviewKeyword {

    @TableId
    private Long id;

    /** 高頻詞（表内唯一） */
    private String keyword;

    /** 命中差数（后端统计写入） */
    private Integer hitCount;

    /** 狀態：1=啟用 2=停用 */
    private Integer status;

    /** 最后更新人 */
    private String updatedBy;

    @TableLogic
    private Integer deleted;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
