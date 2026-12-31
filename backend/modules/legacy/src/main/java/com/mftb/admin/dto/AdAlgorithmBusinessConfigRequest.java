/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.Map;

/** 交互式推荐按业务保存配置；服务端只替换当前记录的唯一业务块。 */
@Data
public class AdAlgorithmBusinessConfigRequest {
    @NotNull(message = "業務類型不能為空")
    @Min(1) @Max(2)
    private Integer businessType;
    /** 并发保护；前端传详情页 updatedAt，服务端在行锁内比较。 */
    private LocalDateTime expectedUpdatedAt;
    @NotNull(message = "業務配置不能為空")
    private Map<String, Object> config;
}
