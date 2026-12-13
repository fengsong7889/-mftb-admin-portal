/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Getter;
import lombok.Setter;

/**
 * 商家意見列表查询条件（筛选项与源系统一一对应，不额外造控件）
 */
@Getter
@Setter
public class MerchantFeedbackQuery {

    /** 页码，从 1 开始 */
    private long page = 1;

    /** 每页条数 */
    private long size = 10;

    /** 反饋時間起（yyyy-MM-dd，含当日） */
    private String feedbackFrom;

    /** 反饋時間迄（yyyy-MM-dd，含当日） */
    private String feedbackTo;

    /** 門店ID（模糊匹配门店编码） */
    private String storeCode;

    /** 門店名稱（模糊） */
    private String storeName;

    /** 所屬集團（模糊匹配集团名称/集团编码） */
    private String groupKeyword;

    /** 关键字：问题描述 / 问题类型 / 联系人 / 用户电话 */
    private String keyword;

    /** 登錄端口：1=商家端 App 2=商家端 Web */
    private Integer loginPort;

    /** 狀態：1=待处理 2=已处理（源系统列表无此项筛选，供状态参数化复用的详情/统计取用） */
    private Integer status;
}
