/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 商家入驻视图对象（商家入駐 / 未入駐商家 两个菜单共用一套字段，按 settleStatus 分流）
 */
@Data
public class MerchantSettlementVO {

    /** 门店主键 */
    private Long storeId;
    /** 門店ID（业务编号，如 MD00001） */
    private String storeCode;
    /** 門店名稱 */
    private String storeName;
    private Long groupId;
    /** 集團ID（业务编号，如 JT000001） */
    private String groupCode;
    /** 集團名稱 */
    private String groupName;
    /** 所属品牌码值（逗号分隔，前端按品牌库渲染） */
    private String brand;
    /** 业务频道码值（逗号分隔） */
    private String bizChannel;
    /** 聯繫人 */
    private String contact;
    /** 聯繫電話（复用门店老闆聯繫電話） */
    private String contactPhone;
    /** 門店地址 */
    private String address;
    /** 入驻状态：1=已入驻 2=未入驻 */
    private Integer settleStatus;
    /** 備註 / 跟进记录 */
    private String remark;
    /** 操作人 */
    private String operator;
    /** 操作時間 */
    private LocalDateTime operatedAt;
}
