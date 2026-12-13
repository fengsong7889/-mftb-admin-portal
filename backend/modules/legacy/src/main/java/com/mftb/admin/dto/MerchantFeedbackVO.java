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
 * 商家意見视图对象（面向人的列表/详情视图）
 * <p>时间统一输出 {@code yyyy-MM-dd HH:mm:ss}（见 {@link DateTimeFormats} 的取舍说明），
 * 品牌与业务类型输出码值，由前端按当前语言渲染。
 */
@Getter
@Setter
public class MerchantFeedbackVO {

    private Long id;

    private Long groupId;
    /** 集團ID（集团编码） */
    private String groupCode;
    /** 集團名稱 */
    private String groupName;

    private Long storeId;
    /** 門店ID（门店编码） */
    private String storeCode;
    /** 門店名稱 */
    private String storeName;

    /** 所屬品牌码值快照 */
    private String brand;
    /** 業務類型码值快照 */
    private String bizType;

    /** 問題類型 */
    private String issueType;
    /** 問題描述 */
    private String description;

    /** 登錄端口：1=商家端 App 2=商家端 Web */
    private Integer loginPort;
    /** app版本 */
    private String appVersion;

    /** 聯繫人 */
    private String contactName;
    /** 用户電話 */
    private String userPhone;

    /** 狀態：1=待处理 2=已处理 */
    private Integer status;
    /** 反饋時間 */
    private String feedbackAt;
    /** 處理人 */
    private String handledBy;
    /** 處理時間 */
    private String handledAt;
}
