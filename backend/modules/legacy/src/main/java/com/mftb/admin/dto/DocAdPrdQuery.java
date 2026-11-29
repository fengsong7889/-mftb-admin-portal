/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;
import org.springframework.format.annotation.DateTimeFormat;

import java.time.LocalDate;

/** 需求文档库查询条件（与 DocSystemPlanQuery 同构：日期收 LocalDate，服务层展开起止时刻）。 */
@Data
public class DocAdPrdQuery {

    /** 标题关键字：同时匹配文档标题、广告名称与文档编号。 */
    private String title;

    /** 广告类型（AlgorithmType 同值），null=全部。 */
    private Integer adType;

    /** 同步状态：0=已同步、1=待同步、null=全部。 */
    private Integer syncStatus;

    /** 状态：1=生效、0=归档、null=全部。 */
    private Integer status;

    @DateTimeFormat(iso = DateTimeFormat.ISO.DATE)
    private LocalDate updatedFrom;

    @DateTimeFormat(iso = DateTimeFormat.ISO.DATE)
    private LocalDate updatedTo;

    private int page = 1;

    private int size = 20;
}