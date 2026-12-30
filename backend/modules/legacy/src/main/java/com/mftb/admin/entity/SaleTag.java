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
 * 商品售卖标签独立字典
 * <p>与「瀑布流计分词库」prom_word_library、「门店身份标签」biz_store.store_group 刻意分离，
 * 命名与配置都区分开；按 biz_channel（1外卖/2超市/3团购）分片，服务端逐读路径强制频道过滤。
 */
@Data
@TableName("biz_sale_tag")
public class SaleTag {

    @TableId
    private Long id;

    /** 业务频道：1=美食外卖 2=超市百货 3=团购到店 */
    private Integer bizChannel;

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
