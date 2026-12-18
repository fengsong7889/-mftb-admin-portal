/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

/**
 * 广告展示配置视图对象
 * <p>
 * 图片字段是对象存储的 object_key，由前端拼成受控读取接口取字节；
 * 不下发任何可直接访问的存储地址，避免把桶地址写进业务数据。
 */
@Data
public class AdDisplayConfigVO {

    /** 广告类型 */
    private Integer algoType;

    /** 业务频道：1=外卖到家 2=团购到店 */
    private Integer channel;

    /** 品牌；NULL 表示全品牌兜底配置 */
    private String brand;

    /** 销售总开关；无记录时按 true 下发 */
    private Boolean salesEnabled;

    /** 广告封面图 object_key */
    private String coverImg;

    /** 广告介绍图 object_key */
    private String introImg;

    /** 广告示例图 object_key */
    private String exampleImg;

    /** 广告宣传语 */
    private String slogan;

    /** 最后修改人 */
    private String updatedBy;

    /** 最后修改时间（yyyy-MM-dd HH:mm:ss） */
    private String updatedAt;
}
