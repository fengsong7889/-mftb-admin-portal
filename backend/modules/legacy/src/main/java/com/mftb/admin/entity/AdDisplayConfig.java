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
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 广告展示配置（卡片级：广告类型 × 业务频道）
 * <p>
 * 销售定价卡片的「广告设置」面板落库真源：销售总开关 + 三张展示图 + 宣传语。
 * 未登记记录一律按「可售」处理，因此老广告无需补种子。
 */
@Data
@TableName("biz_ad_display_config")
public class AdDisplayConfig {

    @TableId
    private Long id;

    /** 广告类型（与前端 AlgorithmType 一致） */
    private Integer algoType;

    /** 业务频道：1=外卖到家 2=团购到店（与销售定价 Tab、APP channel 同口径） */
    private Integer channel;

    /** 品牌：NULL=全品牌兜底配置，flashBee/mFood=品牌覆盖配置 */
    private String brand;

    /** 销售总开关：1=可售 0=停售 */
    private Integer salesEnabled;

    /** 广告封面图 object_key */
    private String coverImg;

    /** 广告介绍图 object_key */
    private String introImg;

    /** 广告示例图 object_key */
    private String exampleImg;

    /** 广告宣传语（≤20 字） */
    private String slogan;

    /** 最后修改人 */
    private String updatedBy;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
