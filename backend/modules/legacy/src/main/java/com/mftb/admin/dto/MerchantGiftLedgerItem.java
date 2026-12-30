/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

/** 商家赠送账本行：到账与消费使用同一展示契约。 */
@Data
public class MerchantGiftLedgerItem {
    private long id;
    private String kind;
    private String date;
    private String adType;
    private String unit;
    private int change;
    private Integer remaining;
    private String giftId;
    private String orderNo;
    private String tradeType;
    private String remark;
    /** 商家端列表展示字段：集團編碼/名稱、門店編碼/名稱（雙行单元格）與品牌（BrandTag） */
    private String groupCode;
    private String groupName;
    private String storeCode;
    private String storeName;
    private String brand;
}
