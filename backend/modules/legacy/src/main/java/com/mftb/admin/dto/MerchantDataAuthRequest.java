/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

import java.util.List;

/**
 * 商家数据授权保存请求（整集合替换：集团只保留所选一个，门店只保留所选集合）
 */
@Data
public class MerchantDataAuthRequest {

    /** 授权集团编码（商家员工账号已绑定集团，门店只能来自该集团） */
    @NotBlank(message = "授權集團不能為空")
    private String groupCode;

    /** 授权门店编码；为空表示该集团下全部门店（与平台侧 392 口径一致） */
    private List<String> storeCodes;
}
